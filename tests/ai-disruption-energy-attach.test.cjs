'use strict';
// Regression tests for the 2026-12-21 playtest report: Energy kept landing
// on the zero-cost item-lock Active (its attack and retreat both cost 0),
// most often through the energy-search supporter whose default selection
// always attached to the Active spot. Attachment by effect and by hand
// must go to a Pokemon that still needs it for an attack or evolution.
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
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2), entry(byName('キチキギスex'), 1), entry(byName('ニャースex'), 1),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 6), entry(energyId('超'), 10), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ふしぎなアメ'), 2),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 2),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7),
]};
const oid = c => c.validationReference?.officialCardId;
const nameOf = c => c?.name || records.find(r => String(r.officialCardId) === String(oid(c)))?.deckName;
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
const asField = c => ({ ...c, damage: 0, energyCards: [], energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}

// Screenshot scene: turn 3, zero-cost lock Active, developing Bench.
async function playScene(seed, handSpec, policy) {
  const game = build(seed);
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  own.active = asField(take(own, 'スボミー'));
  own.bench = ['サマヨール', 'キチキギスex', 'ドロンチ', 'ヨマワル'].map(n => asField(take(own, n)));
  own.hand = handSpec(own);
  opp.active = asField(take(opp, 'ピカチュウex'));
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  game.turnNumber = 3;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let step = 0; step < 20; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = await policy(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.status !== 'active') break;
  }
  return { own, actions };
}

const proPolicy = async input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {}, onEvaluate: null });
const standardPolicy = async input => engine.chooseTacticalCandidate(input);

(async () => {
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    // Energy-search supporter: the attached Energy must develop the Bench,
    // not land on the zero-cost lock Active.
    {
      const { own, actions } = await playScene(777, o => [takeEnergy(o, '悪'), take(o, 'アカマツ')], policy);
      assert(actions.some(a => a?.type === 'play_supporter'), label + ': supporter is played');
      assert.equal(nameOf(own.active), 'スボミー', label + ': lock Active stays');
      assert.equal((own.active.energyCards || []).length, 0,
        label + ': no Energy wasted on the zero-cost lock Active');
      assert(own.bench.some(c => (c.energyCards || []).length > 0),
        label + ': Bench line receives the Energy');
      assert(actions.some(a => a?.type === 'attack_turn' && a.attackIndex === 0),
        label + ': item-lock attack is still used');
    }
    // Manual attachment with only an off-type Energy in hand: develop the
    // Bench instead of parking it on the lock Active.
    {
      const { own } = await playScene(111, o => [takeEnergy(o, '悪')], policy);
      assert.equal((own.active.energyCards || []).length, 0,
        label + ': manual attachment avoids the zero-cost lock Active');
      assert(own.bench.some(c => (c.energyCards || []).length > 0),
        label + ': manual attachment develops the Bench');
    }
  }
  console.log('PASS ai disruption energy-attach regression scenes');
})().catch(error => { console.error(error); process.exit(1); });
