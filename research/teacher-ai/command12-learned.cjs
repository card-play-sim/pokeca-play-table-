'use strict';

function learnedPreparation(input, selected, runtime, evaluate, expired, evidence, step) {
  const {observation, legalActions} = input;
  const preparatory = ['attach_energy', 'evolve', 'retreat', 'bench_basic'];
  if (!Number.isInteger(step) || !preparatory.includes(selected?.type) ||
      !legalActions.includes(selected) || expired()) return null;
  const deadline = performance.now() + 80;
  const done = () => expired() || performance.now() >= deadline;
  let compared;
  command10Plan(input, selected, runtime, evaluate, done, undefined, rows => {compared = rows;},
    planRoleContext, undefined, false, true);
  if (!compared || done()) return null;

  const base = compared.find(row => row.action === selected);
  if (!base || base.value >= 10000 || !base.features) return null;
  let best = null;
  for (const route of compared) {
    if (done()) return null;
    if (route.action === selected || !preparatory.includes(route.action.type) ||
        !legalActions.includes(route.action) || !route.features || route.value >= 10000 ||
        route.value < base.value || !['continuation','resources'].some(name => route.features[name] > base.features[name])) continue;
    if (['immediate', 'counter', 'survival', 'resources', 'continuation', 'position'].some(name =>
      !Number.isFinite(route.features[name]) || route.features[name] < base.features[name])) continue;
    const context = modelKey({step, original:base, alternate:route});
    const rule = evidence[context];
    if (rule?.direction !== 1 || rule.seeds < 4 || rule.positive < .75 * rule.seeds) continue;
    if (!best || route.value > best.route.value) best = {route, base, context};
  }
  return best;
}

module.exports = {learnedPreparation};
