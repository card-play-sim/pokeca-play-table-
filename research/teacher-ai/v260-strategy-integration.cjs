'use strict';

const {chooseUsefulStadiumBeforeEnd} = require('./v260-stadium-purpose.cjs');
const {chooseTreeBeforeLock} = require('./v260-tree-before-lock.cjs');
const {chooseLockContinuity} = require('./v260-lock-continuity.cjs');
const {chooseLockRelease} = require('./v260-lock-release.cjs');
const {planSharedDevelopment} = require('./v260-shared-development.cjs');

function chooseStageSkipPrize(input, normal, runtime, {expired}) {
  if (normal.type !== 'attack_turn' && normal.type !== 'end_turn') return normal;
  const {observation: state, legalActions} = input;
  const actor = state.turnPlayer;
  if (state.pendingReferenceChoice || state.pendingPrizeSelection) return normal;
  const own = state.players.find(side => side.id === actor);
  const activeId = own?.active?.id ?? own?.active?.cardId;
  if (!activeId) return normal;
  const items = legalActions.filter(action => action.type === 'play_item'
    && action.selections?.stageTarget?.[0] === activeId);
  if (!items.length || items.length > 8) return normal;

  let directPrizes = 0;
  for (const action of legalActions) {
    if (expired()) return normal;
    if (action.type !== 'attack_turn') continue;
    const proof = runtime.previewAITerminal(state, actor, action);
    if (proof?.outcome === 'win') return normal;
    directPrizes = Math.max(directPrizes, proof?.taken ?? 0);
  }

  let selected = normal;
  let prizeGoal = directPrizes;
  for (const action of items) {
    if (expired()) return normal;
    const next = runtime.previewAITransition(state, actor, action, {tactical: true, allowStageSkip: true});
    if (!next || expired()) continue;
    const {moves} = runtime.previewAIOptions(next, actor, {attacks: 8, preparations: 0, publicEnergyMove: true});
    for (const attack of moves) {
      if (expired()) return normal;
      const proof = runtime.previewAITerminal(next, actor, attack);
      if (proof?.outcome === 'win') return expired() ? normal : action;
      if (proof?.outcome || !(proof?.taken > prizeGoal)) continue;
      prizeGoal = proof.taken;
      selected = action;
    }
  }
  return expired() ? normal : selected;
}

function chooseIntegratedPreparation(input, normal, runtime, options) {
  const allowed = options.reason === 'public_strategy'
    || (options.allowSearchReceipt && ['teacher_tree', 'public_tree_choice'].includes(options.reason));
  if (options.expired() || !allowed) return {action: normal};

  // Each rule evaluates the original incumbent. Replan from the gateway's
  // resulting observation after every committed action.
  const rules = [
    ['stage_skip_prize', chooseStageSkipPrize],
    ['stadium_before_pass', chooseUsefulStadiumBeforeEnd],
    ['tree_before_lock', chooseTreeBeforeLock],
    ['keep_lock', chooseLockContinuity],
    ['release_lock', chooseLockRelease],
  ];
  for (const [reason, choose] of rules) {
    if (options.reason !== 'public_strategy' && reason !== 'stage_skip_prize') continue;
    const action = choose(input, normal, runtime, options);
    if (options.expired()) break;
    if (action !== normal) return {action, reason};
  }
  return {action: normal};
}

function sharedDevelopment(observation, actor, runtime, expired) {
  return planSharedDevelopment(observation, actor, runtime, {expired});
}

module.exports = {chooseIntegratedPreparation, sharedDevelopment};
