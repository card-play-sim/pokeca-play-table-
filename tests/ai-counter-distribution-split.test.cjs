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
// Attacker: Dragapult ex using Phantom Dive (200 to the Active, then 6
// damage counters on the opponent's Bench in any distribution). Its own
// attacks hit for 70 and 200, so a Bench target left at 200 or less is
// one Phantom Dive away from a knockout next turn.
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('アチャモ'), 4), entry(byName('ワカシャモ'), 4), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 12), entry(energyId('超'), 10), entry(energyId('雷'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 4),
  entry(byName('マシマシラ'), 4), entry(energyId('悪'), 14), entry(energyId('炎'), 6),
  entry(byName('ハイパーボール'), 4), entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 3),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
  // Prize-card objects are not field-ready instances in this engine, so
  // field pieces are taken from the deck/hand/bench/discard only; the
  // opponent deck carries a fourth Dragapult ex for that reason.
  for (const zone of [side.deck, side.hand, side.bench, side.discard || []]) {
    const i = zone.findIndex(c => String(oid(c)) === String(r.officialCardId));
    if (i >= 0) return zone.splice(i, 1)[0];
  }
  assert.fail('not found ' + deckName);
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });
// benchSpecs: [{deckName, damage}] placed on the opponent's Bench.
async function playScene(policy, benchSpecs, turn = 7) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  own.active = asField(take(own, 'ドラパルトex'), [takeEnergy(own, '炎'), takeEnergy(own, '超')]);
  opp.deck.push(...opp.hand, opp.active, ...opp.bench);
  opp.hand = []; opp.bench = [];
  opp.active = asField(take(opp, 'ドラパルトex'));
  const bench = benchSpecs.map(spec => {
    const mon = asField(take(opp, spec.deckName));
    mon.damage = spec.damage;
    return mon;
  });
  opp.bench = bench;
  opp.hand = [];
  game.turnNumber = turn;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  // Snapshot the Bench ids before dispatch: a knocked-out Bench Pokemon
  // is removed from the shared array while the attack resolves.
  const benchIds = bench.map(b => b.id);
  let action;
  const res = await engine.chooseAndDispatch(port, 'ai', input => {
    action = policy(input);
    assert(input.legalActions.includes(action));
    return action;
  });
  assert(res.ok, JSON.stringify(res.errors));
  return { action, benchIds };
}
(async () => {
  for (const policy of [engine.chooseTacticalCandidate, input => engine.chooseTeacherProCandidate(input,
      { expired: () => false, onProgress: () => {} })]) {
    // Split setup: two 2-prize Bench targets at 210 and 250 HP left.
    // One counter leaves the first at exactly 200 and five leave the
    // second at exactly 200, so BOTH enter one-hit range of the next
    // Phantom Dive. The old candidate set (concentrations plus the
    // lowest-HP knockout fill) cannot express this distribution at all.
    const split = await playScene(policy, [
      { deckName: 'ドラパルトex', damage: 110 }, // 210 HP left
      { deckName: 'ドラパルトex', damage: 70 },  // 250 HP left
    ]);
    assert.equal(split.action.type, 'attack_turn', JSON.stringify(split.action));
    const splitAlloc = split.action.selections?.allocation || {};
    assert.equal(splitAlloc[split.benchIds[0]] || 0, 1,
      'expected exactly 1 counter on the 210-HP target, got ' + JSON.stringify(splitAlloc));
    assert.equal(splitAlloc[split.benchIds[1]] || 0, 5,
      'expected exactly 5 counters on the 250-HP target, got ' + JSON.stringify(splitAlloc));

    // Preservation: an exact knockout by counters still wins outright.
    // A 2-prize target at 60 HP left takes all six counters for the
    // knockout; the 1-prize 300-HP target is not the play.
    const exact = await playScene(policy, [
      { deckName: 'ドラパルトex', damage: 260 }, // 60 HP left, 2 prizes
      { deckName: 'ドロンチ', damage: 0 },       // 90 HP left, 1 prize
    ]);
    assert.equal(exact.action.type, 'attack_turn', JSON.stringify(exact.action));
    const exactAlloc = exact.action.selections?.allocation || {};
    assert.equal(exactAlloc[exact.benchIds[0]] || 0, 6,
      'expected the exact knockout distribution, got ' + JSON.stringify(exactAlloc));

    // Preservation: a counter knockout plus a range setup beats two
    // setups. The 50-HP 1-prize target falls to five counters and the
    // last counter brings the 210-HP 2-prize target into range.
    const mixed = await playScene(policy, [
      { deckName: 'ドロンチ', damage: 40 },       // 50 HP left, 1 prize
      { deckName: 'ドラパルトex', damage: 110 }, // 210 HP left, 2 prizes
      { deckName: 'ドラパルトex', damage: 70 },  // 250 HP left, 2 prizes
    ]);
    assert.equal(mixed.action.type, 'attack_turn', JSON.stringify(mixed.action));
    const mixedAlloc = mixed.action.selections?.allocation || {};
    assert.equal(mixedAlloc[mixed.benchIds[0]] || 0, 5,
      'expected the counter knockout, got ' + JSON.stringify(mixedAlloc));
    assert.equal(mixedAlloc[mixed.benchIds[1]] || 0, 1,
      'expected the range setup with the last counter, got ' + JSON.stringify(mixedAlloc));
  }
  console.log('counter distribution split scenarios passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
