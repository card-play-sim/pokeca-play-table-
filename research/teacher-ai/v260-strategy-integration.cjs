'use strict';

const {chooseUsefulStadiumBeforeEnd} = require('./v260-stadium-purpose.cjs');
const {chooseTreeBeforeLock} = require('./v260-tree-before-lock.cjs');
const {chooseLockContinuity} = require('./v260-lock-continuity.cjs');
const {chooseLockRelease} = require('./v260-lock-release.cjs');
const {planSharedDevelopment} = require('./v260-shared-development.cjs');

function chooseIntegratedPreparation(input, normal, runtime, options) {
  if (options.expired() || options.reason !== 'public_strategy') return {action: normal};

  // Each rule evaluates the original incumbent. Replan from the gateway's
  // resulting observation after every committed action.
  const rules = [
    ['stadium_before_pass', chooseUsefulStadiumBeforeEnd],
    ['tree_before_lock', chooseTreeBeforeLock],
    ['keep_lock', chooseLockContinuity],
    ['release_lock', chooseLockRelease],
  ];
  for (const [reason, choose] of rules) {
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
