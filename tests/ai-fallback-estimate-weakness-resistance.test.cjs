'use strict';
// Regression: the two fallback printed-damage estimates in the strategy AI
// (opponent reply estimate in bestReplyHit, and the promoted-attacker
// estimate in preserveItemLockAttack) must apply weakness/resistance from
// the catalog shape { types: [...], value: '×2' | '－30' }, exactly like
// the canonical preview and the baseline policy reader. They previously
// read a singular `.type` field that real data never has, so both
// estimates silently used face-value damage.
const assert = require('node:assert/strict');
const { applyWeaknessResistance, bestReplyHit, preserveItemLockAttack } = require('../engine/pokeca_ai_strategy.cjs');

let checks = 0;

// --- Helper: weakness, resistance, order, clamps, non-matches ---
assert.equal(applyWeaknessResistance(50, { weakness: { types: ['闘'], value: '×2' } }, ['闘']), 100); checks++;
assert.equal(applyWeaknessResistance(50, { resistance: { types: ['闘'], value: '－30' } }, ['闘']), 20); checks++;
// Engine order: weakness first, then resistance (50 -> 100 -> 70).
assert.equal(applyWeaknessResistance(50, { weakness: { types: ['闘'], value: '×2' }, resistance: { types: ['闘'], value: '－30' } }, ['闘']), 70); checks++;
assert.equal(applyWeaknessResistance(20, { resistance: { types: ['闘'], value: '－30' } }, ['闘']), 0); checks++;
assert.equal(applyWeaknessResistance(50, { weakness: { types: ['炎'], value: '×2' } }, ['闘']), 50); checks++;
assert.equal(applyWeaknessResistance(50, {}, ['闘']), 50); checks++;
assert.equal(applyWeaknessResistance(50, null, ['闘']), 50); checks++;

// --- bestReplyHit: an attack the preview omits (selection attack) is
// estimated from printed damage; weakness/resistance must be applied and
// must agree with the canonical preview path for the same attack. ---
const e = t => ({ kind: 'energy', energyType: t });
const attacker = { id: 'atk', types: ['闘'], hp: 200, damage: 0, energyCards: [e('闘')], attacks: [{ damage: '50', cost: ['闘'], text: '' }] };
const replyRuntime = {
  energyUnits: c => (c.energyCards || []).map(x => [x.energyType]),
  record: c => c,
  pokemonActions: () => [{ kind: 'attack', action: { type: 'attack_turn', attackIndex: 0 }, requests: [{ key: 'select' }] }],
  preflight: () => ({ errors: [] }),
};
const replyState = defender => ({ turnPlayer: 'you', turnNumber: 3, players: [
  { id: 'opp', prizes: 6, active: attacker, bench: [], hand: [] },
  { id: 'you', prizes: 6, active: defender, bench: [], hand: [] },
] });
const baseDefender = { id: 'def', hp: 200, damage: 0, prizeCount: 1 };

// Fallback path (preview omits the attack entirely).
const omitRuntime = { ...replyRuntime, previewAIOptions: () => ({ moves: [] }), previewAIAttack: () => null };
assert.equal(bestReplyHit(replyState(baseDefender), 'opp', { ...baseDefender, weakness: { types: ['闘'], value: '×2' } }, omitRuntime).damage, 100); checks++;
assert.equal(bestReplyHit(replyState(baseDefender), 'opp', { ...baseDefender, resistance: { types: ['闘'], value: '－30' } }, omitRuntime).damage, 20); checks++;
assert.equal(bestReplyHit(replyState(baseDefender), 'opp', baseDefender, omitRuntime).damage, 50); checks++;

// Canonical preview path for the same attacks: the fallback numbers above
// must match what previewAIAttack (engine calculation) reports.
const canonical = dmg => ({ ...replyRuntime,
  previewAIOptions: () => ({ moves: [{ attackIndex: 0 }] }),
  previewAIAttack: () => ({ damage: dmg, exact: true, prizes: 0 }) });
assert.equal(bestReplyHit(replyState(baseDefender), 'opp', { ...baseDefender, weakness: { types: ['闘'], value: '×2' } }, canonical(100)).damage, 100); checks++;
assert.equal(bestReplyHit(replyState(baseDefender), 'opp', { ...baseDefender, resistance: { types: ['闘'], value: '－30' } }, canonical(20)).damage, 20); checks++;

// --- preserveItemLockAttack: the promoted attacker's selection attack is
// estimated from printed damage. A weakness KO must beat the lock, the
// same printed damage without weakness must not, and resistance must be
// able to take a KO back below the lock. ---
const lockCard = { id: 'lock', name: 'lock', species: 'lock', kind: 'pokemon', basic: true, hp: 250, damage: 0, energyCards: [], attacks: [{ damage: 10, cost: [], plan: { mechanic: 'ITEM_LOCK' } }] };
const promoted = dmg => ({ id: 'main', name: 'main', species: 'main', kind: 'pokemon', basic: true, types: ['超'], hp: 250, damage: 0, energyCards: [e('超')], attacks: [{ damage: dmg, cost: ['超'], plan: { mechanic: 'VANILLA_DAMAGE' } }] });
const lockState = (enemyActive, promotedCard) => ({ status: 'active', turnPlayer: 'a', turnNumber: 2, referenceEffectValidation: true, players: [
  { id: 'a', active: lockCard, bench: [promotedCard], prizes: 6, hand: [], discard: [] },
  { id: 'b', active: enemyActive, bench: [], prizes: 6, hand: [], discard: [] },
] });
const retreatAction = { type: 'retreat', energyIds: [], benchInstanceId: 'main' };
const lockAction = { type: 'attack_turn', attackIndex: 0 };
function lockChoice(enemyActive, promotedCard) {
  const observation = lockState(enemyActive, promotedCard);
  const next = lockState(enemyActive, promotedCard);
  next.players[0] = { ...next.players[0], active: promotedCard };
  const stub = {
    energyUnits: c => (c.energyCards || []).map(x => [x.energyType]),
    record: c => c,
    previewAITransition: () => next,
    pokemonActions: () => [{ kind: 'attack', action: { type: 'attack_turn', attackIndex: 0 }, requests: [{ key: 'select' }] }],
    preflight: () => ({ errors: [] }),
    previewAIAttack: g => g === observation ? { exact: true, damage: 10 } : { exact: false, damage: 0 },
    previewAITerminal: g => g === observation
      ? { outcome: 'continue', taken: 0, reply: { turnNumber: 3, referenceItemLock: [{ playerId: 'b', turnNumber: 3 }] } }
      : { outcome: 'continue', taken: 0 },
    previewAIReplyThreat: () => 'no_direct_win_found',
  };
  return preserveItemLockAttack({ observation, legalActions: [retreatAction, lockAction] }, retreatAction, stub, () => false);
}
const enemyBase = { id: 'enemy', name: 'enemy', species: 'enemy', kind: 'pokemon', basic: true, hp: 90, damage: 0, prizeCount: 1, energyCards: [], attacks: [{ damage: 10, cost: [] }] };
// 30 printed, no weakness: too small to repay losing the lock.
assert.equal(lockChoice(enemyBase, promoted(30)), lockAction); checks++;
// 30 printed with weakness counts as 60: enough to abandon the lock.
assert.equal(lockChoice({ ...enemyBase, weakness: { types: ['超'], value: '×2' } }, promoted(30)), retreatAction); checks++;
// 40 printed KOs a 35 HP target, but resistance -30 leaves only 10 -> keep the lock.
const frailEnemy = { ...enemyBase, hp: 35 };
assert.equal(lockChoice({ ...frailEnemy, resistance: { types: ['超'], value: '－30' } }, promoted(40)), lockAction); checks++;
// The same 40 printed without resistance KOs -> abandon the lock.
assert.equal(lockChoice(frailEnemy, promoted(40)), retreatAction); checks++;

console.log('AI fallback estimate weakness/resistance tests passed:', checks, 'assertions');
