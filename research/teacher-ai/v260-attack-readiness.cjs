'use strict';

const {rolePayment} = require('./v260-dynamic-roles.cjs');

const id = card => card?.id ?? card?.cardId;
const field = side => [side.active, ...side.bench].filter(Boolean);
const basic = card => card.kind === 'energy' && !card.isSpecial && !card.special && card.cardType !== 'SPECIAL_ENERGY';
const supportedUtility = new Set([
  'DAMAGE', 'HEAL', 'DRAW', 'SEARCH_DECK', 'ADD_TO_HAND', 'BENCH_FROM_ZONE',
  'ATTACH_ENERGY', 'PLACE_DAMAGE_COUNTERS', 'SWITCH', 'FORCE_SWITCH',
  'STATUS_CONDITION', 'DISCARD', 'RETURN_TO_HAND', 'ADD_STATE', 'RETURN_TO_DECK',
]);

function effectModel(attack) {
  const plan = attack.plan;
  if (!plan || !Array.isArray(attack.cost)) return null;
  const m = plan.mechanic;
  if (['COMBO', 'COIN_UNTIL_TAILS_DAMAGE', 'FIXED_COIN_HITS', 'COIN_FAILURE_DAMAGE', 'COIN_BONUS_DAMAGE'].includes(m)) return 'chance';
  if ([
    'SCALED_ATTACK_DAMAGE', 'MASS_COUNTER_GRAMMAR', 'BENCH_COUNT_DAMAGE', 'SELF_COUNTER_DAMAGE',
    'MOON_RONDO', 'EX_COUNT_DAMAGE', 'ATTACK_TAKEN_PRIZES_DAMAGE', 'CONTEXT_ATTACK_BONUS',
    'FULL_BENCH_REQUIRED_DAMAGE', 'ATTACK_SELECTED_ENERGY_DAMAGE',
  ].includes(m)) return 'public_formula';
  if ([
    'ATTACK_DISCARD_FIELD_BASIC', 'ATTACK_DISCARD_ENERGY_EFFECT', 'DISCARD_ALL_SELF_ENERGY_ATTACK',
    'DISCARD_ONE_SELF_ENERGY_ATTACK', 'ATTACK_DISCARD_MULTIPLE_SELF_ENERGY', 'ATTACK_RETURN_ENERGY_SPREAD',
    'ATTACK_RETURN_SELF_ENERGY', 'ATTACK_OPTIONAL_ENERGY_BONUS',
  ].includes(m)) return 'energy_payment';
  if (['ANY_DAMAGE', 'ATTACK_SPREAD_DAMAGE'].includes(m)) return 'targeted';
  if (/^\d+$/.test(String(attack.damage)) && plan.commands?.some(c => supportedUtility.has(c))) return 'printed_and_effect';
  if (plan.commands?.some(c => c !== 'DAMAGE' && supportedUtility.has(c))) return 'effect_only';
  return null;
}

function amountRange(g, side, rival, mon, attack, runtime, model) {
  const p = attack.plan;
  const m = p.mechanic;
  const fixed = /^\d+$/.test(String(attack.damage)) ? Number(attack.damage) : null;
  const same = amount => Number.isFinite(amount) && amount >= 0 ? [amount, amount] : [null, null];
  switch (m) {
    case 'SCALED_ATTACK_DAMAGE': return same(runtime.publicScaledAttackAmount(g, p, side, rival));
    case 'BENCH_COUNT_DAMAGE': return same(p.base + p.unit * (p.side === 'own' ? side : rival).bench.length);
    case 'SELF_COUNTER_DAMAGE': return same(p.base + (mon.damage || 0) / 10 * p.perCounter);
    case 'MOON_RONDO': return same(Number.parseInt(attack.damage, 10) + 20 * (side.bench.length + rival.bench.length));
    case 'EX_COUNT_DAMAGE': return same(60 * field(rival).filter(c => runtime.record(c)?.facts.prizeCount >= 2).length);
    case 'ATTACK_TAKEN_PRIZES_DAMAGE': return same(p.unit * (6 - rival.prizes));
    case 'FULL_BENCH_REQUIRED_DAMAGE': return same((p.requiresStadium ? g.stadium : side.bench.length >= p.minimum) ? fixed : 0);
    case 'CONTEXT_ATTACK_BONUS': {
      // The engine evaluates known field predicates. For hand size use the
      // public count, never the rival's hand array.
      const enemy = p.predicate === 'opponentHand' ? {...rival, hand: {length: rival.handCount}} : rival;
      return same(p.base + (runtime.publicResearch.contextBonus(g, attack, side, enemy) ? p.bonus : 0));
    }
    case 'MASS_COUNTER_GRAMMAR':
      return p.scope === 'active' && p.mode === 'hand' ? same(side.handCount * p.unit * 10) : [null, null];
    case 'ATTACK_DISCARD_FIELD_BASIC': return [0, p.unit * field(side).flatMap(c => c.energyCards ?? []).filter(basic).length];
    case 'ATTACK_SELECTED_ENERGY_DAMAGE':
      return [0, p.unit * field(side).flatMap(c => c.energyCards ?? []).length];
    case 'ATTACK_DISCARD_ENERGY_EFFECT':
      return p.optional ? [p.base, p.base + (p.bonus ?? 0)] : same(p.base + (p.bonus ?? 0));
    case 'ATTACK_RETURN_ENERGY_SPREAD': return [0, p.amount];
    case 'ANY_DAMAGE': return [0, p.amount ?? 100];
    case 'FIXED_COIN_HITS': return [p.base ?? 0, (p.base ?? 0) + p.flips * p.unit];
    case 'COIN_FAILURE_DAMAGE': return [0, fixed];
    case 'COIN_BONUS_DAMAGE': return [p.base, p.base + p.bonus];
    case 'COMBO': return [Number.parseInt(attack.damage, 10), null];
    case 'COIN_UNTIL_TAILS_DAMAGE': return [p.base, null];
    default: return model === 'effect_only' ? [null, null] : same(fixed);
  }
}

function attackProfile(g, side, rival, card, attack, runtime) {
  const model = effectModel(attack);
  if (!model || !rival.active) return null;
  const p = attack.plan;
  const [lower, upper] = amountRange(g, side, rival, card, attack, runtime, model);
  const current = field(g.players.find(player => player.id === side.id)).includes(card);
  // Only present cards have canonical continuous cost modifiers. A future
  // evolution uses its printed payment for its planning estimate.
  const cost = current ? runtime.publicResearch.cost(g, card, attack) : attack.cost;
  const units = runtime.energyUnits(card);
  const payment = rolePayment(cost, units);
  if (!payment) return null;
  const commands = p.commands ?? [];
  const heal = commands.includes('HEAL') ? Math.min(card.damage || 0, Number(p.amount) || 20) * 0.45 : 0;
  const deck = side.deckCount ?? 0;
  const search = commands.includes('SEARCH_DECK') && deck >= 4 ? 12 : 0;
  const draw = commands.includes('DRAW') && deck >= 5 && side.handCount < 7 ? 14 : 0;
  const disruption = p.mechanic === 'ITEM_LOCK' ? 28
    : commands.some(command => ['STATUS_CONDITION', 'FORCE_SWITCH', 'PLACE_DAMAGE_COUNTERS'].includes(command)) ? 14 : 0;
  const acceleration = commands.includes('ATTACH_ENERGY') && (deck >= 4 || side.discard?.some(basic)) ? 20 : 0;
  const cards = card.energyCards ?? [];
  const energySpent = p.mechanic === 'DISCARD_ALL_SELF_ENERGY_ATTACK' ? cards.length
    : ['ATTACK_DISCARD_ENERGY_EFFECT', 'ATTACK_RETURN_SELF_ENERGY', 'ATTACK_DISCARD_MULTIPLE_SELF_ENERGY',
      'DISCARD_ONE_SELF_ENERGY_ATTACK'].includes(p.mechanic) ? p.count ?? 1 : 0;
  const rangeCredit = upper !== null && lower !== null && upper > lower
    ? Math.min(95, (upper - lower) * (model === 'chance' ? 0.35 : 0.45)) : 0;
  const repeatCost = Math.min(45, energySpent * 12)
    + (p.mechanic === 'NO_NEXT_ATTACK' ? 28 : 0);
  const potential = Math.max(0, Math.min(300,
    (lower ?? 0) + rangeCredit + heal + search + draw + disruption + acceleration - repeatCost));
  return {model, lower, upper, potential, cost, payment, energySpent, acceleration, search, draw, disruption, heal};
}

function attackContext(g, side, card, {removeFromHand = 0} = {}) {
  const retained = field(side).filter(c => id(c) !== id(card));
  // Preserve the number and membership of the visible field while modeling
  // attacks from a would-be active Pokémon or a visible evolution.
  const contextSide = {
    ...side, active: card, bench: retained,
    handCount: Math.max(0, (side.handCount ?? side.hand.length) - removeFromHand),
  };
  const owner = g.players.find(p => p.id === side.id);
  return {state: {...g, players: g.players.map(p => p === owner ? contextSide : p)}, side: contextSide};
}

function routeProfile(g, side, rival, card, attack, runtime, evolutionDepth = 0, holder = card) {
  const visible = id(card) === id(holder) ? card : {...card, id: id(holder), cardId: id(holder), tools: holder.tools ?? []};
  const {state, side: projected} = attackContext(g, side, visible, {removeFromHand: evolutionDepth});
  try {
    const profile = attackProfile(state, projected, rival, visible, attack, runtime);
    if (!profile || evolutionDepth === 0) return profile;
    // An unevolved position may change before a forecast branch reaches it.
    // The projected context exposes potential, with printed payment as its floor.
    return {...profile, cost: attack.cost, payment: rolePayment(attack.cost, runtime.energyUnits(visible))};
  } catch {
    return null;
  }
}

module.exports = {effectModel, routeProfile};
