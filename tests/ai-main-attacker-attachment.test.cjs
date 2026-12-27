'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
// Main attacker: Dragapult ex (Phantom Dive, [Fire, Psychic], 200).
// Bench development target: Wakasyamo one step below Blaziken ex
// (Burning Assault, [Fire, Colorless], 200), whose final stage is in hand.
const aiDeck = { id: 'ai', name: 'dragapult-blaziken', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('アチャモ'), 4), entry(byName('ワカシャモ'), 4), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 12), entry(energyId('超'), 12),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });
async function playScene(setup, policy, turn = 5) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  setup(own, turn);
  opp.active = asField(take(opp, 'ピカチュウex'));
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  game.turnNumber = turn;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let receipt, action;
  const res = await engine.chooseAndDispatch(port, 'ai', input => {
    action = policy(input);
    assert(input.legalActions.includes(action));
    receipt = engine.getStrategicDecisionReceipt(action);
    return action;
  });
  assert(res.ok, JSON.stringify(res.errors));
  return { action, receipt };
}
(async () => {
  for (const policy of [engine.chooseTacticalCandidate, input => engine.chooseTeacherProCandidate(input,
      { expired: () => false, onProgress: () => {} })]) {
    // The valley: the main attacker (Active Dragapult ex) is two Energy
    // short of its 200 attack, while a Bench Wakasyamo one evolution
    // below a held Blaziken ex draws flat development bonuses. The manual
    // attachment must go to the main attacker, not the Bench target.
    const valley = await playScene((p, turn) => {
      p.active = asField(take(p, 'ドラパルトex'));
      const bench = asField(take(p, 'ワカシャモ'));
      bench.enteredTurn = turn; // cannot evolve this turn; attachment is the contested decision
      p.bench = [bench];
      p.hand = [takeEnergy(p, '炎'), take(p, 'バシャーモex')];
    }, policy);
    assert.equal(valley.action.type, 'attach_energy', JSON.stringify(valley.action));
    assert.equal(valley.action.target, 'active', JSON.stringify(valley.receipt));
    assert.equal(valley.receipt.plan.primary.destination, 'ドラパルトex');

    // Completion stays the top priority: at one Energy short, the same
    // attachment completes the main attacker's 200 attack this turn.
    const complete = await playScene((p, turn) => {
      p.active = asField(take(p, 'ドラパルトex'), [takeEnergy(p, '超')]);
      const bench = asField(take(p, 'ワカシャモ'));
      bench.enteredTurn = turn;
      p.bench = [bench];
      p.hand = [takeEnergy(p, '炎'), take(p, 'バシャーモex')];
    }, policy);
    assert.equal(complete.action.type, 'attach_energy', JSON.stringify(complete.action));
    assert.equal(complete.action.target, 'active', JSON.stringify(complete.receipt));
    assert.equal(complete.receipt.attachment.missingAfter, 0, JSON.stringify(complete.receipt));
  }
  console.log('main attacker attachment scenarios passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
