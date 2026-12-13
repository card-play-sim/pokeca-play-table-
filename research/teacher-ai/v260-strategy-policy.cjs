'use strict';

const assert = require('node:assert/strict');
const {evaluateTeacherBoard} = require('./teacher-board-value.cjs');
const {describePrizePlans} = require('./v260-prize-plan.cjs');
const {rankPrizeRoutes} = require('./v260-prize-route.cjs');
const {chooseIntegratedPreparation, sharedDevelopment} = require('./v260-strategy-integration.cjs');

function assertVisible(input, actor) {
  const {observation} = input;
  assert(!Object.hasOwn(observation, 'referenceRngState'));
  for (const side of observation.players) {
    assert(!side.deck?.length && !side.prizeCards?.length);
    if (side.id !== actor) assert(!side.hand?.length && !side.strategyDeckProfile);
  }
}

function scoreLegacy(state, actor) {
  try {
    return evaluateTeacherBoard(state, actor).value;
  } catch {
    return 0;
  }
}

function createEvaluation(runtime, expired, metrics) {
  const cache = new WeakMap();
  return (state, actor) => {
    if (cache.has(state)) return cache.get(state);
    const legacy = scoreLegacy(state, actor);
    if (expired()) return legacy;
    const development = sharedDevelopment(state, actor, runtime, expired);
    if (!development || expired()) return legacy;
    const readiness = route => route
      ? Math.min(1, route.value / 300) / (1 + route.initialDeficit * 0.4 + route.depth * 0.25)
      : 0;
    const prize = rankPrizeRoutes(describePrizePlans(state, actor, runtime));
    if (expired()) return legacy;
    // Progress toward a jointly funded attack and a visible prize route.
    // Keep the shipped survival and exchange values and the terminal scale.
    const value = Math.max(-0.95, Math.min(0.95, legacy
      + 0.12 * readiness(development.primary)
      + 0.06 * readiness(development.reserve)
      + 0.06 * (prize?.primary?.score ?? 0)));
    cache.set(state, value);
    metrics.planned++;
    if (value !== legacy) metrics.reweighted++;
    return value;
  };
}

function selectStrategy(engineContext, input, {
  candidate, expired, gateExpired, tacticalExpired,
}) {
  const {engine, runtime, publicExchange, filterRepeatedEnergyMoves} = engineContext;
  const {observation, legalActions} = input;
  const actor = observation.pendingPrizeSelection?.playerId
    ?? observation.pendingReferenceChoice?.playerId ?? observation.turnPlayer;
  assertVisible(input, actor);
  const withoutDraw = legalActions.filter(action => action.type !== 'draw');
  const legal = withoutDraw.length ? withoutDraw : legalActions;
  const gate = engine.publicTerminalSafety(observation, actor, legal, {expired: gateExpired});
  let safeInput = {observation, legalActions: gate.actions};
  const metrics = {planned: 0, reweighted: 0, treeEvaluations: 0, energyMovesFiltered: 0};
  const branches = new Map();
  const report = (action, reason, extra = {}) => ({
    action, reason, ...extra, ...metrics, branchScores: [...branches.values()],
  });
  if (gate.win) return report(gate.win, 'terminal_gate');
  if (candidate && !expired()) {
    const filtered = filterRepeatedEnergyMoves(safeInput, runtime);
    if (!expired()) {
      metrics.energyMovesFiltered = safeInput.legalActions.length - filtered.legalActions.length;
      safeInput = filtered;
    }
  }

  let action = safeInput.legalActions.find(a => a.type === 'attack_turn')
    ?? safeInput.legalActions.find(a => a.type === 'end_turn') ?? safeInput.legalActions[0];
  assert(action);
  let receipt = {reason: 'safe_legal_action'};
  let progressed = action;
  if (safeInput.legalActions.length > 1 && !expired()) {
    const selected = engine.chooseTeacherProCandidate(safeInput, {
      expired,
      evaluate: candidate ? createEvaluation(runtime, expired, metrics) : scoreLegacy,
      onProgress(next, why) {
        if (expired() || !safeInput.legalActions.includes(next)) return;
        action = next;
        progressed = next;
        receipt = why;
      },
      onEvaluate(first, score, _state, depth) {
        if (expired()) return;
        metrics.treeEvaluations++;
        if ((branches.get(first)?.score ?? -Infinity) < score) {
          branches.set(first, {action: first, score, depth});
        }
      },
    });
    if (!expired() && safeInput.legalActions.includes(selected)) {
      action = selected;
      if (action !== progressed) receipt = {reason: 'public_tree_choice'};
    }
  }
  const incumbent = action;
  if (candidate && !expired()) {
    const proposal = chooseIntegratedPreparation(safeInput, incumbent, runtime, {
      expired: tacticalExpired, reason: receipt.reason, exchange: publicExchange,
    });
    if (proposal.action !== incumbent && !tacticalExpired()) {
      const proof = runtime.previewAITerminal(observation, actor, proposal.action);
      if (!tacticalExpired() && proof?.outcome !== 'loss') {
        return report(proposal.action, proposal.reason, {incumbent, receipt});
      }
    }
  }
  return report(action, receipt.reason, {incumbent, receipt});
}

module.exports = {assertVisible, selectStrategy};
