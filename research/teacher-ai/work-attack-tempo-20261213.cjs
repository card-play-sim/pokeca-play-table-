'use strict';

const {deckEffect} = require('./tree-conserve-optional-draw-20261213.cjs');
const {publicRace} = require('./tree-public-race-20261213.cjs');

const id = card => card?.instanceId ?? card?.id;
const field = side => [side.active, ...side.bench].filter(Boolean);
const signature = JSON.stringify;
const hitOptions = {evaluateKnockout: true, publicEnergyMove: true};
const preparation = new Set(['attach_energy', 'retreat', 'evolve', 'use_ability', 'play_item', 'play_supporter', 'bench_basic', 'use_stadium']);
const redraw = new Set(['ATTACK_DISCARD_HAND_DRAW', 'ATTACK_DRAW']);
const paidKinds = new Set(['ATTACK_DISCARD_FIELD_BASIC', 'ATTACK_DISCARD_MULTIPLE_SELF_ENERGY', 'DISCARD_ONE_SELF_ENERGY_ATTACK', 'DISCARD_ALL_SELF_ENERGY_ATTACK']);

function ready(cost, units) {
  if (!Array.isArray(cost) || cost.length > units.length) return false;
  const typed = cost.filter(type => !['C', '無色', 'colorless'].includes(type));
  function match(i, available) {
    if (i === typed.length) return true;
    return available.some((unit, index) => unit.includes(typed[i]) &&
      match(i + 1, available.filter((_, j) => j !== index)));
  }
  return match(0, units);
}

function paymentImpact(side, ids, runtime, attack) {
  const payment = new Set(ids);
  return field(side).reduce((value, mon) => {
    if (!mon.energyCards?.some(card => payment.has(id(card)))) return value;
    const after = {...mon, energyCards: mon.energyCards.filter(card => !payment.has(id(card)))};
    const beforeUnits = runtime.energyUnits(mon);
    const afterUnits = runtime.energyUnits(after);
    const attacks = mon === side.active ? [attack] : (runtime.record(mon)?.attacks || []);
    const losesAttack = attacks.some(effect => effect && !redraw.has(effect.plan?.mechanic) &&
      ready(effect.cost, beforeUnits) && !ready(effect.cost, afterUnits));
    return value + (losesAttack ? mon === side.active ? 4 : 2 : 0);
  }, 0);
}

function prizeClock(state, actor, runtime, best) {
  const own = state.players.find(side => side.id === actor);
  const race = publicRace(state, actor, runtime).own;
  const firstPrize = best?.prizes ? 1 : best?.hits ?? null;
  const visibleRate = best?.prizes || (race?.turns ? Math.max(.5, own.prizes / race.turns) : 0);
  const toRemaining = visibleRate ? Math.max(firstPrize ?? 1, Math.ceil(own.prizes / visibleRate)) : null;
  return {draws: own.deckCount, attackTurns: own.deckCount + 1, firstPrize, toRemaining};
}

function assessAttacks(state, actor, actions, runtime, expired) {
  const own = state.players.find(side => side.id === actor);
  const enemy = state.players.find(side => side.id !== actor);
  const effects = runtime.record(own.active)?.attacks || [];
  const remaining = enemy.active.hp - enemy.active.damage;
  const results = [];
  for (const action of actions) {
    if (expired()) break;
    if (state.turnNumber === 1 && !runtime.openingAttackAllowed?.(state, actor, action)) continue;
    const effect = effects[action.attackIndex];
    if (action.toolAttackId || action.evolutionAttackId) continue;
    const preview = runtime.previewAIAttack(state, actor, action, hitOptions);
    if (!preview?.exact || !Number.isFinite(preview.damage) || preview.damage <= 0) continue;
    const prizes = preview.damage >= remaining ? preview.prizes || 0 : 0;
    const ids = preview.energyAfterAttack?.energyIds || action.selections?.energy || [];
    const repeatable = !ids.length && effect?.plan?.commands?.join(',') === 'DAMAGE';
    const hits = prizes ? 1 : repeatable ? Math.ceil(remaining / preview.damage) : null;
    const impact = ids.length ? paymentImpact(own, ids, runtime, effect) : 0;
    const score = 55 * prizes + .24 * Math.min(preview.damage, remaining) - 4 * ids.length - 8 * impact;
    results.push({action, effect, prizes, damage: preview.damage, ids, impact, hits, score});
  }
  return results.sort((a, b) => b.score - a.score);
}

function attackChoice(input, incumbent, runtime, terminal, expired, diagnostics) {
  const state = input.observation;
  const actor = state.turnPlayer;
  const own = state.players.find(side => side.id === actor);
  const attacks = input.legalActions.filter(action => action.type === 'attack_turn');
  const effect = runtime.record(own.active)?.attacks?.[incumbent.attackIndex];
  const isDraw = incumbent.type === 'attack_turn' && !incumbent.toolAttackId && !incumbent.evolutionAttackId &&
    redraw.has(effect?.plan?.mechanic) && Number(effect.damage) === 0 && Number.isInteger(effect.plan.amount);
  const isPayment = incumbent.type === 'attack_turn' && paidKinds.has(effect?.plan?.mechanic);
  if (!isDraw && !isPayment && incumbent.type !== 'end_turn') return null;
  if (!attacks.length && own.deckCount > 6) return null;
  const choices = assessAttacks(state, actor, attacks, runtime, expired);
  const best = choices[0];
  if (expired()) return null;
  const clock = prizeClock(state, actor, runtime, best);
  diagnostics.clock = clock;
  const cleanKnockout = row => row.prizes > 0 && terminal.get(row.action)?.outcome !== 'draw';
  if (isPayment) {
    const original = choices.find(row => row.action === incumbent);
    if (!original || !cleanKnockout(original)) return null;
    const equivalent = choices.filter(row => row.action.attackIndex === incumbent.attackIndex &&
      cleanKnockout(row) && row.prizes >= original.prizes && row.impact <= original.impact)
      .sort((a, b) => a.ids.length - b.ids.length || a.impact - b.impact)[0];
    return equivalent && (equivalent.ids.length < original.ids.length || equivalent.impact < original.impact)
      ? {action: equivalent.action, reason: 'retain_attack_energy'} : null;
  }
  const useDraw = isDraw ? effect.plan.amount : 0;
  const afterDraw = Math.max(0, own.deckCount - useDraw);
  const pressured = isDraw && afterDraw < Math.max(2, (clock.toRemaining ?? 2) - 1);
  if (own.deckCount <= 8 && (pressured || incumbent.type === 'end_turn')) {
    for (const action of input.legalActions) {
      const refill = deckEffect(input, action, runtime);
      if (refill?.category === 'reset' && refill.remaining >= own.deckCount + 2 && own.hand.length >= 3) {
        return {action, reason: 'extend_prize_runway'};
      }
    }
  }
  if (!isDraw) return null;
  const knockout = choices.find(row => cleanKnockout(row) && (row.impact === 0 || pressured) &&
    row.ids.length <= (pressured ? 6 : row.prizes + 1));
  if (knockout) return {action: knockout.action, reason: 'prize_before_refill'};
  if (pressured && best && !best.ids.length && best.damage >= 30) return {action: best.action, reason: 'damage_before_deckout'};
  if (pressured && afterDraw === 0) {
    const pass = input.legalActions.find(action => action.type === 'end_turn');
    if (pass && own.deckCount > 0) return {action: pass, reason: 'preserve_mandatory_draw'};
  }
  return null;
}

function futureState(state, actor) {
  return {...state, turnNumber: state.turnNumber + 2, referenceTurnOwner: actor, attackUsed: false,
    retreatUsed: false, players: state.players.map(side => side.id === actor ? {...side,
      deckCount: side.deckCount - 1, normalEnergyAttached: false,
      turnLimits: {supporterUsed: false, abilityUses: {}}} : side)};
}

function visibleRetaliation(state, actor, runtime, expired) {
  const other = state.players.find(side => side.id !== actor);
  if (!other.deckCount) return 0;
  const reply = {...state, turnNumber: state.turnNumber + 1, turnPlayer: other.id, referenceTurnOwner: other.id,
    attackUsed: false, retreatUsed: false, players: state.players.map(side => {
      const {strategyDeckProfile, ...visible} = side;
      return {...visible, hand: [], normalEnergyAttached: false, turnLimits: {supporterUsed: false, abilityUses: {}}};
    })};
  const moves = runtime.previewAIOptions(reply, other.id, {attacks: 8, preparations: 0, publicEnergyMove: true}).moves;
  const best = assessAttacks(reply, other.id, moves, runtime, expired)[0];
  return best?.prizes || 0;
}

function selectRoots(actions, limit) {
  const buckets = new Map();
  for (const action of actions) {
    if (!preparation.has(action.type) || action.referenceTrainerCoinStart) continue;
    if (!buckets.has(action.type)) buckets.set(action.type, []);
    buckets.get(action.type).push(action);
  }
  const selected = [];
  while (selected.length < limit) {
    let remaining = false;
    for (const bucket of buckets.values()) {
      const action = bucket.shift();
      if (action) selected.push(action);
      remaining ||= bucket.length > 0;
      if (selected.length >= limit) break;
    }
    if (!remaining) break;
  }
  return selected;
}

function developmentChoice(input, incumbent, runtime, expired, diagnostics) {
  const state = input.observation;
  const actor = state.turnPlayer;
  const own = state.players.find(side => side.id === actor);
  if (!['end_turn', 'attach_energy', 'retreat'].includes(incumbent.type)) return null;
  if (input.legalActions.some(action => action.type === 'attack_turn') || own.deckCount < 1 ||
    state.turnNumber === 1 || !own.active || !state.players.find(side => side.id !== actor).active) return null;
  const roots = selectRoots(input.legalActions.filter(action => action !== incumbent), 10);
  if (!roots.length || expired()) return null;

  const evaluate = (board, nextLimit) => {
    const attacks = game => {
      const moves = runtime.previewAIOptions(game, actor, {attacks: 8, preparations: 0, publicEnergyMove: true}).moves;
      return assessAttacks(game, actor, moves, runtime, expired)[0];
    };
    const now = attacks(board);
    if (expired()) return null;
    if (now?.prizes) return {score: 85 + now.score, timing: 'now', prizes: now.prizes};
    const risk = visibleRetaliation(board, actor, runtime, expired);
    if (expired()) return null;
    let next = null;
    if (!risk) {
      const future = futureState(board, actor);
      next = attacks(future);
      if (!next && nextLimit && !expired()) {
        const options = runtime.previewAIOptions(future, actor, {attacks: 0, preparations: 16,
          tactical: true, includeEffects: true, diverse: true}).next;
        for (const action of selectRoots(options, nextLimit)) {
          if (expired()) break;
          const advanced = runtime.previewAITransition(future, actor, action, {tactical: true});
          if (!advanced) continue;
          const hit = attacks(advanced);
          if (hit && (!next || hit.score > next.score)) next = hit;
        }
      }
    }
    const score = (now?.score || 0) + .6 * (next?.score || 0) - 32 * risk;
    return {score, timing: now ? 'now' : next ? 'next' : null, prizes: now?.prizes || next?.prizes || 0, risk};
  };
  const baseBoard = incumbent.type === 'end_turn' ? state : runtime.previewAITransition(state, actor, incumbent, {tactical: true});
  if (!baseBoard) return null;
  const base = evaluate(baseBoard, 3);
  if (!base || expired()) return null;
  let best = base;
  let selected = null;
  let considered = 0;
  for (const action of roots) {
    if (expired()) break;
    const after = runtime.previewAITransition(state, actor, action, {tactical: true});
    if (!after) continue;
    const value = evaluate(after, 3);
    if (expired() || !value) break;
    considered++;
    const commitment = action.type === 'play_supporter' ? 13 : action.type === 'retreat' ? 4 + 6 * (action.energyIds?.length || 0) : 0;
    const score = value.score - commitment;
    if (value.timing && score > best.score + 12) {
      best = {...value, score};
      selected = action;
    }
  }
  diagnostics.development = {considered, eligible: roots.length, base, best, selected: selected ? signature(selected) : null};
  return selected ? {action: selected, reason: best.timing === 'now' ? 'open_current_attack' : 'prepare_known_followup'} : null;
}

function improve(input, incumbent, runtime, terminal, expired, diagnostics) {
  const state = input.observation;
  if (expired() || state.pendingReferenceChoice || state.pendingPrizeSelection || state.attackUsed ||
      state.phase !== 'main' || !state.players.every(side => side.active)) return null;
  return attackChoice(input, incumbent, runtime, terminal, expired, diagnostics) ||
    developmentChoice(input, incumbent, runtime, expired, diagnostics);
}

module.exports = {improve, attackChoice, developmentChoice, assessAttacks, prizeClock};
