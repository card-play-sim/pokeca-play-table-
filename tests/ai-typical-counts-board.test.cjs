'use strict';
// Scene tests for board-actual damage estimates (2026-12-28 base audit H6).
//
// printedDamageEstimate priced every count-scaled print ("50x", "70x")
// from fixed midgame typicals (TYPICAL_COUNTS): own Bench 3, both
// teams' Energy 8, hand 4, damage counters 2 for self-counter prints,
// and so on — even when the quantity is physically countable from the
// live board. An opening board with one Bench Pokemon was priced like
// a developed one, and a counter attack on an undamaged attacker like
// a damaged one. Callers that know the board now pass the actual
// counts (boardScaledCounts / boardDamageEstimate); metrics that live
// in a hidden zone's contents keep the typicals in the public path.
//
// Invariant: printedDamageEstimate without counts behaves exactly as
// before, so every unwired path and print-level evaluation (deck
// analysis, attackPotential) is untouched.
//
// Each scene reports PASS/FAIL independently; the process exits
// non-zero when any scene fails.
const assert = require('node:assert/strict');
const fs = require('node:fs');

let checks = 0, failures = 0;
function scene(name, fn) {
  const done = () => console.log('PASS', name);
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.then(done, e => { failures++; console.error('FAIL', name, '-', e.message); });
    done();
  } catch (e) { failures++; console.error('FAIL', name, '-', e.message); }
}

const strategy = require('../engine/pokeca_ai_strategy.cjs');
const { printedDamageEstimate, boardScaledCounts, boardDamageEstimate } = strategy;
const e = t => ({ kind: 'energy', energyType: t, isSpecial: false });
const mon = (id, o = {}) => ({
  id, species: id, name: id, hp: o.hp ?? 200, damage: o.damage ?? 0,
  stage: o.stage, prizeCount: o.prizeCount ?? 1,
  energyCards: o.energyCards || [], attacks: o.attacks || [], bench: undefined,
});
const side = (active, bench = [], o = {}) => ({
  id: o.id || 'ai', prizes: o.prizes ?? 6, active, bench,
  hand: o.hand || [], discard: o.discard || [],
  ...(o.handCount !== undefined ? { handCount: o.handCount } : {}),
});

// ------------------------------------------------------------ unit level
// U1: bench-count print follows the actual Bench size; with two
// Benched Pokemon the actual equals the historical typical outcome.
scene('U1 bench-count follows the actual bench', () => {
  const atk = { damage: '50×', cost: ['無色'], plan: { mechanic: 'BENCH_COUNT_DAMAGE', side: 'own', unit: 50, commands: ['DAMAGE'] } };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(atk).damage, 100); // historical: unit x default 2
  assert.equal(boardDamageEstimate(side(attacker, []), side(mon('x')), attacker, atk, null).damage, 0);
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1')]), side(mon('x')), attacker, atk, null).damage, 50);
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1'), mon('b2')]), side(mon('x')), attacker, atk, null).damage, 100);
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1'), mon('b2'), mon('b3'), mon('b4')]), side(mon('x')), attacker, atk, null).damage, 200);
  checks++;
});
// U2: bench-count bonus ("+") reads the opponent's actual Bench.
scene('U2 bench-count bonus follows the opponent bench', () => {
  const atk = { damage: '30+', cost: ['無色'], plan: { mechanic: 'BENCH_COUNT_DAMAGE', side: 'opponent', unit: 20, commands: ['DAMAGE'] } };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(atk).damage, 90); // 30 + 20 x typical 3
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x'), []), attacker, atk, null).damage, 30);
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x'), [mon('b1'), mon('b2'), mon('b3'), mon('b4'), mon('b5')]), attacker, atk, null).damage, 130);
  checks++;
});
// U3: text-only bench prints (no parsed metric) follow the board too,
// and a board matching the typical leaves the estimate unchanged.
scene('U3 text bench prints follow the actual bench', () => {
  const own = { damage: '70×', cost: ['雷'], text: '自分のベンチポケモンの数×70ダメージ。' };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(own).damage, 210);
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1')]), side(mon('x')), attacker, own, null).damage, 70);
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1'), mon('b2'), mon('b3')]), side(mon('x')), attacker, own, null).damage, 210);
  const both = { damage: '40×', cost: ['雷'], text: 'おたがいのベンチポケモンの数×40ダメージ。' };
  assert.equal(boardDamageEstimate(side(attacker, [mon('b1'), mon('b2')]), side(mon('x'), [mon('y1')]), attacker, both, null).damage, 120);
  checks++;
});
// U4: self-counter prints scale with the attacker's real damage
// counters instead of the fixed two.
scene('U4 self-counter prints follow the attacker counters', () => {
  const atk = { damage: '30×', cost: ['闘'], plan: { mechanic: 'SELF_COUNTER_DAMAGE', perCounter: 30, commands: ['DAMAGE'] } };
  assert.equal(printedDamageEstimate(atk).damage, 60); // fixed two counters
  const fresh = mon('a', { damage: 0 }), hurt = mon('a', { damage: 90 });
  assert.equal(boardDamageEstimate(side(fresh), side(mon('x')), fresh, atk, null).damage, 0);
  assert.equal(boardDamageEstimate(side(hurt), side(mon('x')), hurt, atk, null).damage, 270);
  const plus = { damage: '20+', cost: ['闘'], plan: { mechanic: 'SELF_COUNTER_DAMAGE', perCounter: 10, commands: ['DAMAGE'] } };
  assert.equal(boardDamageEstimate(side(hurt), side(mon('x')), hurt, plus, null).damage, 110);
  checks++;
});
// U5: typed team-Energy prints count the Energy actually attached.
scene('U5 team-energy prints follow attached energy', () => {
  const atk = { damage: '20×', cost: ['雷'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'ownTeamEnergy', type: '雷', unit: 20, commands: ['DAMAGE'] } };
  const attacker = mon('a', { energyCards: [e('雷'), e('雷')] });
  const own = side(attacker, [mon('b1', { energyCards: [e('雷'), e('炎')] })]);
  assert.equal(printedDamageEstimate(atk).damage, 100); // typical teamEnergy 5
  assert.equal(boardDamageEstimate(own, side(mon('x')), attacker, atk, null).damage, 60);
  checks++;
});
// U6: opponent-counter prints count the counters actually on the
// opposing Active.
scene('U6 opponent-counter prints follow the active counters', () => {
  const atk = { damage: '10×', cost: ['超'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'opponentCounters', unit: 10, commands: ['DAMAGE'] } };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(atk).damage, 30); // typical counters 3
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x', { damage: 130 })), attacker, atk, null).damage, 130);
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x', { damage: 0 })), attacker, atk, null).damage, 0);
  checks++;
});
// U7: Prizes-taken prints count the Prizes actually taken.
scene('U7 prizes-taken prints follow the prize count', () => {
  const atk = { damage: '50+', cost: ['無色'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'opponentPrizesTaken', unit: 30, commands: ['DAMAGE'] } };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(atk).damage, 110); // typical prizesTaken 2
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x'), [], { prizes: 2 }), attacker, atk, null).damage, 170);
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x'), [], { prizes: 6 }), attacker, atk, null).damage, 50);
  checks++;
});
// U8: the field-basic print (タケルライコex きょくらいごう shape)
// counts the basic Energy actually attached to the field — the
// ceiling of what the attack can discard — not the typical three.
scene('U8 field-basic prints follow attached basic energy', () => {
  const atk = { damage: '70×', cost: ['雷', '闘'], plan: { mechanic: 'ATTACK_DISCARD_FIELD_BASIC', unit: 70, commands: ['DISCARD', 'DAMAGE'] } };
  const attacker = mon('a', { energyCards: [e('雷')] });
  assert.equal(printedDamageEstimate(atk).damage, 210); // typical fieldBasic 3
  assert.equal(boardDamageEstimate(side(attacker), side(mon('x')), attacker, atk, null).damage, 70);
  const loaded = mon('a', { energyCards: [e('雷'), e('闘')] });
  assert.equal(boardDamageEstimate(side(loaded, [mon('b1', { energyCards: [e('雷'), e('雷')] })]), side(mon('x')), loaded, atk, null).damage, 280);
  checks++;
});
// U9: the opponent's hand subsets are NOT counted in the public path
// (contents are not public information); a full-information caller
// counts them.
scene('U9 opponent hand subsets stay typical in public', () => {
  const atk = { damage: '30×', cost: ['超'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'opponentHandTrainerCount', unit: 30, commands: ['REVEAL', 'DAMAGE'] } };
  const attacker = mon('a');
  const opp = side(mon('x'), [], { hand: [
    { kind: 'trainer' }, { kind: 'trainer' }, { kind: 'trainer' }, { kind: 'trainer' }, { kind: 'energy' },
  ] });
  assert.equal(boardDamageEstimate(side(attacker), opp, attacker, atk, null).damage, 60); // typical subset 2
  const counts = boardScaledCounts(side(attacker), opp, attacker, atk, null, { fullInfo: true });
  assert.equal(counts.opponentHandTrainerCount, 4);
  assert.equal(printedDamageEstimate(atk, { counts }).damage, 120);
  checks++;
});
// U10: own hand size is public to the owner and counted exactly.
scene('U10 own-hand prints follow the actual hand size', () => {
  const atk = { damage: '10×', cost: ['無色'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'ownHand', unit: 10, commands: ['DAMAGE'] } };
  const attacker = mon('a');
  assert.equal(printedDamageEstimate(atk).damage, 40); // typical hand 4
  const own = side(attacker, [], { hand: Array.from({ length: 7 }, () => ({ kind: 'trainer' })) });
  assert.equal(boardDamageEstimate(own, side(mon('x')), attacker, atk, null).damage, 70);
  checks++;
});
// U11: minus prints subtract the attacker's real counters.
scene('U11 minus prints subtract the actual counters', () => {
  const atk = { damage: '120-', cost: ['闘'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', metric: 'ownCounters', unit: 10, commands: ['DAMAGE'] } };
  assert.equal(printedDamageEstimate(atk).damage, 100); // subtracts the fixed two
  const hurt = mon('a', { damage: 50 });
  assert.equal(boardDamageEstimate(side(hurt), side(mon('x')), hurt, atk, null).damage, 70);
  const fresh = mon('a', { damage: 0 });
  assert.equal(boardDamageEstimate(side(fresh), side(mon('x')), fresh, atk, null).damage, 120);
  checks++;
});

// -------------------------------------------------------- decision level
const { chooseBaseline } = require('../engine/pokeca_ai_baseline_policy.cjs');
const attackAction = i => ({ type: 'attack_turn', attackIndex: i });
const board = (active, bench, defender) => ({
  turnPlayer: 'ai', turnNumber: 4,
  players: [
    { id: 'ai', prizes: 3, active, bench, hand: [] },
    { id: 'you', prizes: 6, active: defender, bench: [{ id: 'y' }], hand: [] },
  ],
});
const wall = () => ({ id: 'x', hp: 1000, damage: 0, prizeCount: 1, types: ['無色'], energyCards: [] });

// D1: the baseline attack choice follows the actual Bench size.
// One Bench Pokemon: the bench print is worth 50 and the plain 120
// wins. Four: the print is worth 200 and wins. Pre-fix the print was
// always priced 100, so the plain 120 won on both boards.
scene('D1 baseline choice follows the actual bench', () => {
  const scaled = { damage: '50×', cost: ['無色'], plan: { mechanic: 'BENCH_COUNT_DAMAGE', side: 'own', unit: 50, commands: ['DAMAGE'] } };
  const plain = { damage: '120', cost: ['無色'] };
  const mk = bench => board(
    { id: 'a', hp: 200, damage: 0, types: ['無色'], energyCards: [], attacks: [scaled, plain] },
    bench, wall());
  const one = mk([mon('b1')]);
  assert.equal(chooseBaseline({ observation: one, legalActions: [attackAction(0), attackAction(1)] }).attackIndex, 1); checks++;
  const four = mk([mon('b1'), mon('b2'), mon('b3'), mon('b4')]);
  assert.equal(chooseBaseline({ observation: four, legalActions: [attackAction(0), attackAction(1)] }).attackIndex, 0); checks++;
});
// D2: the baseline attack choice follows the attacker's real damage
// counters. Undamaged: the counter print is worth 0 and the plain
// 100 wins. Nine counters: it is worth 270 and wins. Pre-fix the
// print was always priced at two counters (60).
scene('D2 baseline choice follows the actual counters', () => {
  const counter = { damage: '30×', cost: ['闘'], plan: { mechanic: 'SELF_COUNTER_DAMAGE', perCounter: 30, commands: ['DAMAGE'] } };
  const plain = { damage: '100', cost: ['闘'] };
  const mk = damage => board(
    { id: 'a', hp: 300, damage, types: ['闘'], energyCards: [], attacks: [counter, plain] },
    [], wall());
  assert.equal(chooseBaseline({ observation: mk(0), legalActions: [attackAction(0), attackAction(1)] }).attackIndex, 1); checks++;
  assert.equal(chooseBaseline({ observation: mk(90), legalActions: [attackAction(0), attackAction(1)] }).attackIndex, 0); checks++;
});

// D3: the Pro worker's finisher check prices the incumbent attack
// with the real board: five Benched Pokemon make the bench print a
// 250 finisher against 240 remaining HP; one Benched Pokemon does
// not finish and the turn is passed. Pre-fix the print was priced
// from the fixed typical on both boards.
(async () => {
  const code = fs.readFileSync('ui/teacher-pro-worker.js', 'utf8');
  const { proPrivateChoice } = Function('self', code + ';return {proPrivateChoice};')({});
  const E = {
    getReferenceEffectRecord: () => null,
    printedDamageEstimate: strategy.printedDamageEstimate,
    boardScaledCounts: strategy.boardScaledCounts,
  };
  const M = (id, o = {}) => ({
    id, species: id, name: id, hp: o.hp ?? 200, damage: o.damage ?? 0,
    prizeCount: o.prizeCount ?? 1, attacks: o.attacks || [], energyCards: o.energyCards || [],
  });
  const root = (me, opp) => ({
    status: 'active', turnNumber: 5, turnPlayer: 'ai',
    players: [
      { id: 'ai', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...me },
      { id: 'you', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...opp },
    ],
  });
  const deadline = () => performance.now() + 5000;
  await scene('D3 pro finisher follows the actual bench', async () => {
    const scaled = { damage: '50×', cost: ['無色'], plan: { mechanic: 'BENCH_COUNT_DAMAGE', side: 'own', unit: 50, commands: ['DAMAGE'] } };
    const END = { type: 'end_turn' }, ATK = { type: 'attack_turn', attackIndex: 0 };
    const opp = { active: M('oa', { hp: 240, attacks: [{ cost: [], damage: '10' }] }) };
    const five = { active: M('ma', { hp: 300, attacks: [scaled] }), bench: [M('b1'), M('b2'), M('b3'), M('b4'), M('b5')] };
    const got = await proPrivateChoice(root(five, opp), [END, ATK], END, deadline(), 1, E);
    assert.equal(got?.action, ATK); assert.equal(got?.reason, 'private_finish'); checks++;
    const one = { active: M('ma', { hp: 300, attacks: [scaled] }), bench: [M('b1')] };
    const none = await proPrivateChoice(root(one, opp), [END, ATK], END, deadline(), 1, E);
    assert.equal(none, null); checks++;
  });

  console.log('AI typical-count board tests:', checks, 'assertions,', failures, 'failed scenes');
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
