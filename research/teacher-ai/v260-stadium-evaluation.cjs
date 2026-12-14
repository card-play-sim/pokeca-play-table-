'use strict';

const conditional = new Set([
  'STADIUM_GRASS_EVOLUTION', 'STADIUM_ENERGY_STATUS_GUARD',
  'STADIUM_BENCH_COUNTER_GUARD', 'STADIUM_CONFUSION_RETENTION', 'STADIUM_ZERO_AREA', 'RUINS',
]);
const id = card => card?.id ?? card?.cardId;
const field = side => [side.active, ...side.bench].filter(Boolean);

function stadiumType(plan) {
  return !plan ? null : plan.mechanic === 'STADIUM_ACTIVE' ? 'optional'
    : conditional.has(plan.mechanic) ? 'triggered' : 'continuous';
}

function optionalPotential(state, side, runtime) {
  const plan = runtime.record(state.stadium)?.mainPlan;
  if (stadiumType(plan) !== 'optional' || side.deckCount < 4 || plan.endTurn) return 0;
  const hand = side.handCount ?? 0;
  switch (plan.mode) {
    case 'greatTree':
      return Math.min(30, field(side).filter(mon => mon.basic && (mon.enteredTurn ?? state.turnNumber) < state.turnNumber).length * 12);
    case 'basicBench': case 'fossilBench': return side.bench.length === 0 ? 20 : 0;
    case 'marnieSearch': {
      // A visible matching line establishes a use for the card, without
      // implying that the deck contains another matching card right now.
      const matching = field(side).some(mon => runtime.record(mon)?.name.startsWith('マリィの'));
      return matching && hand <= 4 ? 18 : 0;
    }
    case 'lightningRecover':
      return side.discard.some(card => card.kind === 'energy' && !card.isSpecial && card.energyType === '雷') ? 12 : 0;
    case 'nonRuleHeal':
      return Math.min(20, field(side).filter(mon => !runtime.record(mon)?.facts.rulePokemon)
        .reduce((sum, mon) => sum + Math.min(mon.damage, plan.amount), 0) * 0.3);
    default: return 0;
  }
}

function stadiumImpact(before, actor, action, runtime) {
  const own = before.players.find(side => side.id === actor);
  const card = own.hand.find(c => id(c) === action.cardId);
  const plan = runtime.record(card)?.mainPlan;
  if (!plan || plan.paired || action.referenceTrainerCoinStart) return null;

  // Refresh uses the canonical HP, ability, tool and bench-capacity rules.
  // Knockouts and compulsory discards are reported separately from the score.
  const after = JSON.parse(JSON.stringify(before));
  after.stadium = card;
  after.stadiumOwner = actor;
  delete after.referenceStadiumPair;
  delete after.referenceZeroOwner;
  try { runtime.refresh(after); } catch { return null; }
  const forSide = (side, next) => {
    const original = field(side);
    const now = field(next);
    const capacity = runtime.benchLimit(after, next) - runtime.benchLimit(before, side);
    const overflow = Math.max(0, next.bench.length - runtime.benchLimit(after, next));
    const hp = now.reduce((sum, mon, index) => sum + mon.hp - original[index].hp, 0);
    const knockouts = now.filter((mon, index) => mon.damage >= mon.hp && original[index].damage < original[index].hp);
    const abilities = now.reduce((sum, mon, index) => sum
      + runtime.publicResearch.enabledAbilities(after, mon).length
      - runtime.publicResearch.enabledAbilities(before, original[index]).length, 0);
    const tools = original.reduce((sum, mon) => sum + (mon.tools?.length ?? 0), 0)
      * (Number(runtime.publicResearch.toolEnabled(after)) - Number(runtime.publicResearch.toolEnabled(before)));
    const overflowCost = [...next.bench].map(mon => 18 + runtime.energyUnits(mon).length * 11
      + (mon.evolutionCards?.length ?? 0) * 8).sort((a, b) => a - b).slice(0, overflow).reduce((a, b) => a + b, 0);

    // The opposing hand is outside the view. Visible grass lines contribute
    // to positional benefit, while exact same-turn timing is checked for ours.
    const grass = state => runtime.record(state.stadium)?.mainPlan?.mechanic === 'STADIUM_GRASS_EVOLUTION';
    const grassLines = now.filter(mon => mon.types?.includes('草') && runtime.record(mon)?.facts.stage < 2).length;
    const expectedEvolution = (Number(grass(after)) - Number(grass(before))) * Math.min(3, grassLines) * 5;
    const forestPlans = side.id === actor && grass(after)
      ? own.hand.filter(c => original.some(mon => runtime.publicResearch.forestEvolutionAllowed(after, actor, {
        type: 'evolve', targetInstanceId: id(mon), cardId: id(c),
      }) && c.evolvesFrom === (mon.species || mon.name))).length : 0;
    const opponent = before.players.find(p => p.id !== side.id);
    const threat = command => field(opponent).some(mon => runtime.record(mon)?.attacks.some(a => a.plan?.commands?.includes(command))
      || runtime.publicResearch.enabledAbilities(before, mon).some(a => a.plan?.commands?.includes(command)));
    const mechanic = state => runtime.record(state.stadium)?.mainPlan?.mechanic;
    const changed = name => Number(mechanic(after) === name) - Number(mechanic(before) === name);
    const statusGuard = threat('STATUS_CONDITION') && side.active?.energyCards?.length
      ? 12 * changed('STADIUM_ENERGY_STATUS_GUARD') : 0;
    const countersGuard = threat('PLACE_DAMAGE_COUNTERS') || threat('MOVE_DAMAGE_COUNTERS')
      ? Math.min(30, side.bench.length * 8) * changed('STADIUM_BENCH_COUNTER_GUARD') : 0;
    const optional = optionalPotential(after, next, runtime) - optionalPotential(before, side, runtime);
    const score = hp * 0.16 + abilities * 14 + tools * 13 + capacity * 3 + expectedEvolution
      + forestPlans * 12 + statusGuard + countersGuard + optional - overflowCost
      - knockouts.reduce((sum, mon) => sum + 70 + 25 * mon.prizeCount, 0);
    return {hp, abilities, tools, capacity, overflow, forestPlans, statusGuard, countersGuard, optional, knockouts: knockouts.map(id), score};
  };

  const changes = before.players.map((side, index) => ({id: side.id, ...forSide(side, after.players[index])}));
  const {score: gain} = changes.find(side => side.id === actor);
  const {score: rivalGain} = changes.find(side => side.id !== actor);
  return {type: stadiumType(plan), replaced: stadiumType(runtime.record(before.stadium)?.mainPlan),
    changes, net: gain - rivalGain};
}

function optionalStadiumAction(input, normal, runtime) {
  const {observation, legalActions} = input;
  const plan = runtime.record(observation.stadium)?.mainPlan;
  if (normal.type !== 'end_turn' || stadiumType(plan) !== 'optional' || plan.endTurn
    || observation.pendingReferenceChoice || observation.pendingPrizeSelection
    || legalActions.some(action => action.type === 'attack_turn')) return null;
  const actions = legalActions.filter(action => action.type === 'use_stadium');
  if (!actions.length) return null;
  const own = observation.players.find(p => p.id === observation.turnPlayer);
  const rival = observation.players.find(p => p.id !== own.id);
  // A search declaration stays opaque until legal execution. Prefer it when
  // it improves a small hand or provides a missing reserve, with time to use it.
  if (own.prizes <= 1 || rival.prizes <= 1 || own.deckCount < 5) return null;
  if (plan.mode === 'marnieSearch' && own.handCount <= 4) return actions[0];
  if (plan.mode === 'basicBench' && own.bench.length === 0) return actions[0];
  if (plan.mode === 'lightningRecover' && !own.hand.some(card => card.kind === 'energy')) return actions[0];
  if (plan.mode === 'rocketDraw' && own.handCount <= 4 && own.deckCount - plan.amount >= 2) return actions[0];
  if (['nonRuleHeal', 'supporterHeal'].includes(plan.mode)
    && field(own).some(mon => mon.damage >= plan.amount)) return actions[0];
  return null;
}

module.exports = {stadiumType, stadiumImpact, optionalStadiumAction};
