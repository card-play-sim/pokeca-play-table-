'use strict';
// Scene tests for the counter-move read in chooseCounterAllocation
// (2026-12-29 real-match analysis B4). #558 taught the function to
// discount counters that a ready counter-transfer holder on the
// opponent's field can move back onto our side. The 2026-12-29 match
// showed the remaining blind spots, all in the same function:
//
//  - The holder does not have to be ready, or even in play, for the
//    reply turn. A holder on the opponent's field without its gate
//    Energy is one ordinary hand attachment away from moving counters
//    on the very next turn, and a Basic holder in the opponent's
//    discard pile (public information) can be recovered, benched and
//    given its gate Energy in one ordinary turn. At T15 of the match
//    the AI parked four counters on the opponent's Bashaamo ex while
//    the only Mashimashira was in the opponent's discard pile; on T16
//    it was recovered, benched, energised and moved three of those
//    counters onto the AI's Subomie for the first prize of a four-
//    prize comeback turn.
//  - The discard-pile route is priced only in its concrete shape:
//    the revived holder's per-use bound must be enough to finish one
//    of our Pokemon outright. Otherwise the conversion is progress
//    damage, and parking counters keeps its value.
//
// Scenes (function level, same harness shape as
// ai-counter-return-general.test.cjs):
//  (A) the match's T15: the feeding distribution passed in as
//      `normal` must be replaced by the non-feeding one (the spare
//      counters go onto the target already being knocked out).
//  (B) control: same board, no holder anywhere — the feeding
//      distribution is the best progress play and stands.
//  (C) control: holder in the discard pile, but nothing of ours can
//      be finished by the movable amount — the distribution stands.
//  (D) fielded holder without its gate Energy: the discount now
//      applies (one attachment away), so the clean knockout beats
//      the split that leaves a counter on the holder itself.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const strategy = ctx.window.strategy;
const runtime = ctx.window.runtime;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
// Attacker: Dragapult ex using Phantom Dive (200 to the Active, then 6
// damage counters on the opponent's Bench in any distribution) — the
// same deck family as the analysed match on both sides.
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('アチャモ'), 2), entry(byName('ワカシャモ'), 2), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 12), entry(energyId('超'), 12), entry(energyId('雷'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ドラメシヤ'), 3), entry(byName('ドロンチ'), 3), entry(byName('ドラパルトex'), 3),
  entry(byName('アチャモ'), 3), entry(byName('ワカシャモ'), 3), entry(byName('バシャーモex'), 2),
  entry(byName('キチキギスex'), 2), entry(byName('マシマシラ'), 4),
  entry(energyId('悪'), 8), entry(energyId('炎'), 5), entry(energyId('超'), 6),
  entry(byName('ハイパーボール'), 4), entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 2), entry(byName('夜のタンカ'), 2),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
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
// Builds the scene, captures the policy input for the attacking
// decision, and returns it together with an id->deckName map for the
// opponent's Bench. Specs mirror ai-counter-return-general.test.cjs,
// plus the opponent's discard pile and both Actives' damage.
async function captureInput({ oppBenchSpecs, ownBenchSpecs, oppDiscardNames = [], ownActiveDamage = 0, oppActiveDamage = 0, turn = 15 }) {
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
  own.active.damage = ownActiveDamage;
  own.bench = ownBenchSpecs.map(spec => {
    const mon = asField(take(own, spec.deckName), (spec.energy || []).map(t => takeEnergy(own, t)));
    mon.damage = spec.damage;
    return mon;
  });
  opp.deck.push(...opp.hand, opp.active, ...opp.bench);
  opp.hand = []; opp.bench = [];
  opp.active = asField(take(opp, 'ドラパルトex'));
  opp.active.damage = oppActiveDamage;
  const bench = oppBenchSpecs.map(spec => {
    const mon = asField(take(opp, spec.deckName), (spec.energy || []).map(t => takeEnergy(opp, t)));
    mon.damage = spec.damage;
    return mon;
  });
  opp.bench = bench;
  opp.hand = [];
  opp.discard = oppDiscardNames.map(name => take(opp, name));
  game.turnNumber = turn;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const nameById = new Map(bench.map((b, i) => [b.id, oppBenchSpecs[i].deckName]));
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let captured = null;
  const res = await engine.chooseAndDispatch(port, 'ai', input => {
    if (!captured && input.legalActions.some(a => a.type === 'attack_turn' && a.selections?.allocation)) captured = input;
    return engine.chooseTacticalCandidate(input);
  });
  assert(res.ok, JSON.stringify(res.errors));
  assert(captured, 'no attacking input captured');
  return { input: captured, nameById };
}
const allocByName = (action, nameById) => {
  const out = {};
  for (const [targetId, count] of Object.entries(action.selections?.allocation || {})) {
    if (count > 0) out[nameById.get(targetId) || targetId] = count;
  }
  return out;
};
const variantByAlloc = (input, nameById, spec) => {
  const wanted = new Map();
  for (const [name, count] of Object.entries(spec)) {
    const idForName = [...nameById.entries()].find(([, n]) => n === name)?.[0];
    assert(idForName, 'bench id missing for ' + name);
    wanted.set(idForName, count);
  }
  const found = input.legalActions.filter(a => a.type === 'attack_turn' && a.selections?.allocation)
    .find(a => {
      const alloc = a.selections.allocation;
      const keys = Object.keys(alloc).filter(k => alloc[k] > 0);
      return keys.length === wanted.size && keys.every(k => wanted.get(k) === alloc[k]);
    });
  assert(found, 'allocation variant not enumerated: ' + JSON.stringify(spec));
  return found;
};
const chooseAllocation = async (scene, normalSpec) => {
  const { input, nameById } = await captureInput(scene);
  const normal = variantByAlloc(input, nameById, normalSpec);
  const chosen = strategy.chooseCounterAllocation(input, normal, runtime, () => false);
  return allocByName(chosen, nameById);
};
// The match's T15 board: the opponent's Bashaamo ex (320 HP) already
// carries 200 damage on the Bench, Achamo (60 HP printing) carries 50
// (one counter knocks it out), Kichikigisu ex carries 10; our Dragapult
// ex is at 120 HP left and our Bench holds a full-HP Subomie (30 HP).
// The distribution passed in as `normal` is the menu's analogue of the
// one the AI actually chose: the minimum that knocks out Achamo, with
// every remaining counter parked on Bashaamo ex.
const t15Bench = [
  { deckName: 'バシャーモex', damage: 200 },
  { deckName: 'アチャモ', damage: 50 },
  { deckName: 'キチキギスex', damage: 10 },
];
const t15Normal = { 'アチャモ': 1, 'バシャーモex': 5 };
(async () => {
  // (A) The holder waits in the opponent's discard pile: the four
  // counters parked on Bashaamo ex are next turn's ammunition against
  // our Subomie, so the spare counters go onto the Achamo already
  // being knocked out instead.
  const revived = await chooseAllocation({
    oppBenchSpecs: t15Bench, ownBenchSpecs: [{ deckName: 'スボミー', damage: 0 }],
    oppDiscardNames: ['マシマシラ'], ownActiveDamage: 200,
  }, t15Normal);
  assert.deepEqual(revived, { 'アチャモ': 6 },
    'discard-pile holder: expected the non-feeding distribution, got ' + JSON.stringify(revived));

  // (B) No holder anywhere: parking the counters is the best progress
  // play and stands.
  const noHolder = await chooseAllocation({
    oppBenchSpecs: t15Bench, ownBenchSpecs: [{ deckName: 'スボミー', damage: 0 }],
    ownActiveDamage: 200,
  }, t15Normal);
  assert.deepEqual(noHolder, t15Normal,
    'no holder: expected the progress distribution to stand, got ' + JSON.stringify(noHolder));

  // (C) Holder in the discard pile, but the movable amount cannot
  // finish anything of ours (Dragapult ex at 120 HP left, Doronchi at
  // 90): the distribution stands.
  const notLethal = await chooseAllocation({
    oppBenchSpecs: t15Bench, ownBenchSpecs: [{ deckName: 'ドロンチ', damage: 0 }],
    oppDiscardNames: ['マシマシラ'], ownActiveDamage: 200,
  }, t15Normal);
  assert.deepEqual(notLethal, t15Normal,
    'discard-pile holder without a finishable target: expected the distribution to stand, got ' + JSON.stringify(notLethal));

  // (D) A fielded holder whose gate Energy is not attached yet is one
  // attachment away on the reply turn: the split that leaves a counter
  // on the holder itself no longer beats the clean knockout.
  const gatePending = await chooseAllocation({
    oppBenchSpecs: [
      { deckName: 'マシマシラ', damage: 0 },
      { deckName: 'ドロンチ', damage: 40 },
    ],
    ownBenchSpecs: [{ deckName: 'スボミー', damage: 0 }],
    turn: 7,
  }, { 'ドロンチ': 5, 'マシマシラ': 1 });
  assert.deepEqual(gatePending, { 'ドロンチ': 6 },
    'gate-pending holder: expected the clean knockout, got ' + JSON.stringify(gatePending));

  console.log('counter move read scenarios passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
