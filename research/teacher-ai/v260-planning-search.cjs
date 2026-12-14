'use strict';

const {stadiumImpact} = require('./v260-stadium-evaluation.cjs');
const {rolePayment} = require('./v260-dynamic-roles.cjs');

const id = c => c?.id ?? c?.cardId;
const field = p => [p.active, ...p.bench].filter(Boolean);

function visibleEnergySpend(runtime, state, actor, action) {
  const own = state.players.find(p => p.id === actor);
  if (action.type === 'attach_energy') {
    const plan = runtime.record(own.hand[action.cardIndex])?.mainPlan;
    return plan?.mechanic === 'ENERGY_HAND_ATTACH_DRAW' ? plan.amount : 0;
  }
  if (action.type === 'use_stadium') {
    const plan = runtime.record(state.stadium)?.mainPlan;
    if (plan?.mode === 'rocketDraw' || plan?.mode === 'discardDraw') return plan.amount;
    if (['greatTree', 'basicBench', 'marnieSearch', 'fossilBench'].includes(plan?.mode)) return plan.amount ?? 2;
    if (plan?.mode === 'psychicDraw') return 6;
  }
  if (action.type === 'use_ability') {
    const holder = field(own).find(c => id(c) === action.sourceInstanceId);
    const plan = runtime.record(holder)?.abilities.find(a => a.effectId === action.abilityId)?.plan;
    if (plan?.mechanic === 'DASH') return 2;
    if (['RECON', 'ABILITY_DRAW_CARDS'].includes(plan?.mechanic)) return plan.amount ?? 1;
  }
  return 0;
}

function conserveDeck(input, runtime, actor) {
  const {observation, legalActions} = input;
  const own = observation.players.find(p => p.id === actor);
  if (!legalActions.some(a => ['end_turn', 'attack_turn'].includes(a.type)) || own.deckCount > 7) {
    return {input, declined: []};
  }
  // Reserve the next two opening draws when an attack or a pass is still
  // legal. Only filter spending with a known count or conservative bound.
  const declined = legalActions.flatMap(action => {
    const spend = visibleEnergySpend(runtime, observation, actor, action);
    return spend > 0 && own.deckCount - spend < 2 ? [{action, spend, reason: 'opening_draw_reserve'}] : [];
  });
  const excluded = new Set(declined.map(row => row.action));
  return {input: {...input, legalActions: legalActions.filter(a => !excluded.has(a))}, declined};
}

function createPlanningSearch(runtime, input, actor, expired, metrics) {
  const stadiumCache = new WeakMap();
  const touches = action => {
    if (!metrics.opportunities.some(option => option.action === action)) {
      metrics.opportunities.push({action, reason: action.type === 'play_stadium' ? 'stadium_replacement'
        : action.selections?.stageTarget ? 'stage_skip' : 'energy_acceleration'});
    }
  };
  const stadium = (state, action) => {
    let cache = stadiumCache.get(state);
    if (!cache) {cache = new Map(); stadiumCache.set(state, cache);}
    const key = JSON.stringify(action);
    if (!cache.has(key)) cache.set(key, stadiumImpact(state, actor, action, runtime));
    return cache.get(key);
  };
  return {
    nodes: 26,
    stadium,
    preparations(state, actions, root) {
      if (expired()) return [];
      const own = state.players.find(p => p.id === actor);
      const carried = new Set(actions.map(a => JSON.stringify(a)));
      const extra = [];
      if (!root) {
        // Deepening can discover a visible skip-evolution, including after
        // attachment or a stadium placement. Never resolve a search here.
        for (const c of own.hand) {
          if (expired() || extra.length >= 4) break;
          const plan = runtime.record(c)?.mainPlan;
          if (plan?.mechanic !== 'TRAINER_STAGE_CHANGE' || plan.mode !== 'skip') continue;
          for (const option of runtime.handOptions(state, actor, id(c))) {
            if (extra.length >= 4 || option.requests?.some(r => r.hiddenUntilActivation)) break;
            const action = runtime.completeAction(state, actor, option);
            if (action.selections?.stageTarget?.length && !runtime.preflight(state, actor, action).errors.length
              && !carried.has(JSON.stringify(action))) extra.push(action);
          }
        }
      }
      return [...actions, ...extra].filter(action => {
        if (expired()) return false;
        if (action.type === 'play_stadium') {
          const impact = stadium(state, action);
          if (!impact || impact.net < 10 || impact.changes.find(c => c.id === actor).knockouts.length) return false;
          if (root) touches(action);
        } else if (action.selections?.stageTarget?.length) {
          if (root) touches(action);
        } else if (root && ['play_item', 'play_supporter', 'use_ability'].includes(action.type)) {
          const source = [...own.hand, ...field(own)].find(c => id(c) === (action.cardId ?? action.sourceInstanceId));
          const record = runtime.record(source);
          const plan = record?.mainPlan ?? record?.abilities?.find(a => a.effectId === action.abilityId)?.plan;
          if (plan?.commands?.includes('ATTACH_ENERGY') && !plan.commands.includes('SEARCH_DECK')) touches(action);
        }
        return visibleEnergySpend(runtime, state, actor, action) === 0
          || own.deckCount - visibleEnergySpend(runtime, state, actor, action) >= 2;
      });
    },
    rank(state, action) {
      if (action.type === 'play_stadium') return Math.min(95, stadium(state, action)?.net ?? 0);
      if (action.selections?.stageTarget?.length) return 58;
      if (action.type !== 'attach_energy') return 0;
      const side = state.players.find(p => p.id === actor);
      const holder = action.target === 'active' ? side.active : side.bench[action.target];
      const energy = side.hand[action.cardIndex];
      if (!holder || !energy) return 0;
      const before = runtime.energyUnits(holder);
      const after = runtime.energyUnits({...holder, energyCards: [...holder.energyCards ?? [], energy]});
      const bestGain = Math.max(0, ...(runtime.record(holder)?.attacks ?? []).map(attack =>
        (rolePayment(attack.cost, before)?.total ?? 0) - (rolePayment(attack.cost, after)?.total ?? 0)));
      return Math.min(45, bestGain * 25);
    },
    proof(state, attack, first) {
      if (expired() || !first?.selections?.stageTarget?.length) return null;
      const proof = runtime.previewAITerminal(state, actor, attack);
      return proof && proof.outcome !== 'loss' ? {prizes: proof.taken, win: proof.outcome === 'win'} : null;
    },
  };
}

module.exports = {conserveDeck, createPlanningSearch};
