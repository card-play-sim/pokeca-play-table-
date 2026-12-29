'use strict';
// Scene tests for the counter-return discount in chooseCounterAllocation
// (2026-12-28 base audit H10). #542 introduced the discount for one
// Ability family only: an opposing counter-transfer holder (an Ability
// that moves damage counters from its side onto ours) was recognised by
// family name, and counters that arrive through Pokemon Checkup (a
// passive engine that places counters on a whole class of Pokemon) were
// not counted in this function at all. The fix derives the pressure
// from the effect classification of the Pokemon in play — transfer
// plans by their MOVE_DAMAGE_COUNTERS commands and cross-side routing,
// checkup engines by their PLACE_DAMAGE_COUNTERS commands and class
// target — never from a family or card name.
//
// The discriminating scenes call chooseCounterAllocation directly:
// downstream stages (the candidate search's reply simulation and the
// next-turn safety pass) can mask the gap end to end, because they run
// the real engine through the checkup. This function's own re-ranking
// is the stage under test. Two full-policy scenes at the end guard the
// end-to-end behaviour.
//
// Scenes (function level):
//  (1) checkup pressure: the opponent's Bench holds a checkup engine
//      at 60 HP left next to a 50-HP-left target; two of our own
//      Ability holders (a 2-prize ex at 120 HP left and a 1-prize
//      Basic-stage holder at 90 HP left) each take a checkup counter
//      while the engine lives. The exposure is priced below a
//      knockout on purpose: a checkup knockout would already show up
//      in the terminal preview's knockout count and the allocation
//      variants would be discarded by the consistency check before
//      this function's own scoring ever runs. The safe pick (all six
//      counters on the engine) is passed in as `normal`; before the
//      fix the function re-ranked the harmful split (five for the
//      Bench knockout plus one of progress) above it, after the fix
//      the forecast harm keeps the engine knockout ahead.
//  (2) checkup control: same Bench, nothing of ours is exposed to the
//      checkup, so the conventional split stands.
//  (3) transfer ready (#542 preservation): a cross-side counter
//      transfer holder with its declared Energy attached discounts
//      the split, so the clean Bench knockout (all six) wins.
//  (4) transfer gate (judgment revised 2026-12-29, match B4): the same
//      holder without its Energy attached yet. #542/#558 read this as
//      "cannot move counters, so the split stands", but the reply this
//      function prices is the opponent's next turn, and one ordinary
//      hand attachment readies the holder for it — so the discount now
//      applies and the clean knockout wins, exactly as in scene (3).
//  (5) own-side routing: a counter mover whose plan routes counters
//      inside its owner's own side never reaches our Pokemon, so it
//      triggers no discount and the split stands.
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
// damage counters on the opponent's Bench in any distribution).
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('アチャモ'), 4), entry(byName('ワカシャモ'), 4), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 12), entry(energyId('超'), 10), entry(energyId('雷'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ドラメシヤ'), 3), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('マシマシラ'), 4), entry(byName('ユキワラシ'), 2), entry(byName('ユキメノコ'), 2),
  entry(byName('ロケット団のイオルブ'), 2),
  entry(energyId('悪'), 10), entry(energyId('炎'), 6), entry(energyId('超'), 7),
  entry(byName('ハイパーボール'), 4), entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 3),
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
// opponent's Bench. Bench specs: [{deckName, damage, energy}] where
// energy lists basic Energy types attached to that Bench Pokemon.
async function captureInput(oppBenchSpecs, ownBenchSpecs, turn = 7) {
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
  own.bench = ownBenchSpecs.map(spec => {
    const mon = asField(take(own, spec.deckName), (spec.energy || []).map(t => takeEnergy(own, t)));
    mon.damage = spec.damage;
    return mon;
  });
  opp.deck.push(...opp.hand, opp.active, ...opp.bench);
  opp.hand = []; opp.bench = [];
  opp.active = asField(take(opp, 'ドラパルトex'));
  const bench = oppBenchSpecs.map(spec => {
    const mon = asField(take(opp, spec.deckName), (spec.energy || []).map(t => takeEnergy(opp, t)));
    mon.damage = spec.damage;
    return mon;
  });
  opp.bench = bench;
  opp.hand = [];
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
const chooseAllocation = async (oppBenchSpecs, ownBenchSpecs, normalSpec) => {
  const { input, nameById } = await captureInput(oppBenchSpecs, ownBenchSpecs);
  const normal = variantByAlloc(input, nameById, normalSpec);
  const chosen = strategy.chooseCounterAllocation(input, normal, runtime, () => false);
  return allocByName(chosen, nameById);
};
(async () => {
  // (1) Checkup pressure: the function must keep the engine knockout.
  const pressured = await chooseAllocation([
    { deckName: 'ドロンチ', damage: 40 },   // 50 HP left, 1 prize
    { deckName: 'ユキメノコ', damage: 30 }, // 60 HP left, checkup engine
  ], [
    { deckName: 'バシャーモex', damage: 200 }, // 120 HP left, Ability holder, 2 prizes
    { deckName: 'ドロンチ', damage: 0 },       // 90 HP left, Ability holder, 1 prize
  ], { 'ユキメノコ': 6 });
  assert.deepEqual(pressured, { 'ユキメノコ': 6 },
    'checkup pressure: expected the engine knockout to stand, got ' + JSON.stringify(pressured));

  // (2) Checkup control: nothing of ours is exposed, the split stands.
  const control = await chooseAllocation([
    { deckName: 'ドロンチ', damage: 40 },
    { deckName: 'ユキメノコ', damage: 30 },
  ], [], { 'ドロンチ': 5, 'ユキメノコ': 1 });
  assert.deepEqual(control, { 'ドロンチ': 5, 'ユキメノコ': 1 },
    'checkup control: expected the conventional split, got ' + JSON.stringify(control));

  // (3) Transfer ready: the discount makes the clean knockout win.
  const ready = await chooseAllocation([
    { deckName: 'マシマシラ', damage: 0, energy: ['悪'] },
    { deckName: 'ドロンチ', damage: 40 },
  ], [], { 'マシマシラ': 6 });
  assert.deepEqual(ready, { 'ドロンチ': 6 },
    'transfer ready: expected the clean knockout, got ' + JSON.stringify(ready));

  // (4) Transfer gate pending: one attachment away on the reply turn,
  // so the discount applies and the clean knockout wins (see header).
  const gated = await chooseAllocation([
    { deckName: 'マシマシラ', damage: 0 },
    { deckName: 'ドロンチ', damage: 40 },
  ], [], { 'ドロンチ': 6 });
  assert.deepEqual(gated, { 'ドロンチ': 6 },
    'transfer gate: expected the clean knockout, got ' + JSON.stringify(gated));

  // (5) Own-side routing never reaches our Pokemon: split stands.
  const ownSide = await chooseAllocation([
    { deckName: 'ロケット団のイオルブ', damage: 0 },
    { deckName: 'ドロンチ', damage: 40 },
  ], [], { 'ドロンチ': 6 });
  assert.deepEqual(ownSide, { 'ドロンチ': 5, 'ロケット団のイオルブ': 1 },
    'own-side routing: expected the split, got ' + JSON.stringify(ownSide));

  console.log('counter return general scenarios passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
