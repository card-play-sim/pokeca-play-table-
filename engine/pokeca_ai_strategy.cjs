'use strict';

const id = card => card?.id || card?.cardId;
const hp = card => Math.max(0, (card?.hp || 0) - (card?.damage || 0));
const prizes = card => card?.prizeCount ?? 1;
const colorless = type => type === '無色' || type === 'C';
const field = side => [side.active, ...side.bench].filter(Boolean);

function deckProfile(cards) {
  const profile = { size: cards.length, basics: 0, evolutions: 0, fastBasics: 0, energyCount: 0, energy: {}, evolutionLines: {} };
  for (const card of cards) {
    if (card.kind === 'energy') {
      profile.energyCount++;
      if (card.energyType) profile.energy[card.energyType] = (profile.energy[card.energyType] || 0) + 1;
    }
    if (card.kind !== 'pokemon') continue;
    if (card.basic) {
      profile.basics++;
      if (card.attacks?.some(a => Array.isArray(a.cost) && a.cost.length <= 1 && Number(a.damage) > 0)) profile.fastBasics++;
    } else if (card.evolvesFrom) {
      profile.evolutions++;
      profile.evolutionLines[card.evolvesFrom] = (profile.evolutionLines[card.evolvesFrom] || 0) + 1;
    }
  }
  return profile;
}

function strategyFor(g, own, opponent) {
  const profile = own.strategyDeckProfile?.size === 60 && own.strategyDeckProfile.energy && own.strategyDeckProfile.evolutionLines
    ? own.strategyDeckProfile : deckProfile([...field(own), ...own.hand, ...own.discard]);
  const phase = Math.min(own.prizes, opponent.prizes) <= 2 ? 'finish' :
    g.turnNumber <= 4 && own.prizes + opponent.prizes >= 10 ? 'setup' : 'exchange';
  const deck = profile.evolutions >= 3 && profile.evolutions * 2 >= profile.basics ? 'evolution' :
    profile.fastBasics >= 3 && profile.fastBasics * 2 >= profile.basics ? 'pressure' : 'balanced';
  return { phase, deck, profile, behind: own.prizes > opponent.prizes };
}

function attackPotential(card, added = [], energySupply = {}) {
  if (!card) return 0;
  const types = [...(card.energyCards || []).filter(e => !e.isSpecial && e.energyType).map(e => e.energyType), ...added];
  let best = 0;
  for (const move of card.attacks || []) {
    if (!Array.isArray(move.cost)) continue;
    const reserve = types.slice();
    let missing = 0;
    let scarcity = 0;
    for (const type of move.cost.filter(t => !colorless(t))) {
      const at = reserve.indexOf(type);
      if (at >= 0) reserve.splice(at, 1);
      else {
        missing++;
        scarcity += energySupply[type] ? 2 / Math.sqrt(energySupply[type]) : 1.5;
      }
    }
    missing += Math.max(0, move.cost.filter(colorless).length - reserve.length);
    const damage = Number(move.damage) || (move.plan ? 20 : 0);
    best = Math.max(best, Math.min(damage, 300) / (1 + missing * 0.7 + scarcity * 0.1));
  }
  return best;
}

function attackReward(hit, target, remainingPrizes) {
  if (hit.win) return 10000;
  if (!Number.isFinite(hit.damage)) return 0;
  const damage = Math.min(hp(target), hit.damage);
  const ko = hit.exact && hp(target) > 0 && damage >= hp(target);
  return damage * (hit.exact ? 0.45 : 0.18) +
    (ko ? 28 + 52 * Math.min(remainingPrizes, hit.prizes ?? prizes(target)) : 0);
}

function futureTurn(g, actor, turns) {
  return { ...g, turnPlayer: actor, referenceTurnOwner: actor, turnNumber: g.turnNumber + turns, attackUsed: false,
    players: g.players.map(side => side.id === actor ?
      { ...side, turnLimits: { supporterUsed: false, abilityUses: {} }, normalEnergyAttached: false } : side) };
}

function afterDamage(g, actor, hit, promotes) {
  const defender = g.players.find(side => side.id !== actor);
  if (!hit.exact || !Number.isFinite(hit.damage)) return g;
  const knockedOut = hit.damage >= hp(defender.active);
  const damage = (defender.active.damage || 0) + hit.damage;
  const target = knockedOut ? promotes : { ...defender.active, damage };
  return { ...g, players: g.players.map(side => {
    if (side.id === actor) return knockedOut
      ? { ...side, prizes: Math.max(0, side.prizes - (hit.prizes ?? prizes(defender.active))) }
      : side;
    return { ...side, active: target, bench: knockedOut ? side.bench.filter(card => card !== target) : side.bench };
  }) };
}

function publicExchange(g, actor, hit, runtime, budget) {
  const own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  const initial = attackReward(hit, opponent.active, own.prizes);
  if (hit.win) return initial;
  const ko = hit.exact && hit.damage >= hp(opponent.active);
  const keep = ko ? [...opponent.bench].sort((a, b) => attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];
  if (!keep.length) return initial;
  let worst = Infinity;
  for (const promotion of keep) {
    const reply = futureTurn(afterDamage(g, actor, hit, promotion), opponent.id, 1);
    const other = reply.players.find(side => side.id !== actor);
    if (budget.probes <= 0) return Math.min(worst, initial - 0.4 * attackPotential(other.active));
    let predicted = { damage: 0, exact: true };
    {
      budget.probes--;
      const { moves } = runtime.previewAIOptions(reply, other.id, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        const next = runtime.previewAIAttack(reply, other.id, move, { evaluateKnockout: true });
        if (attackReward(next, own.active, other.prizes) > attackReward(predicted, own.active, other.prizes)) predicted = next;
      }
    }
    const lost = predicted.exact && predicted.damage >= hp(own.active);
    const reserves = lost ? [...own.bench].sort((a, b) => attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];
    let recovery = 0;
    for (const reserve of reserves) {
      if (budget.probes <= 0) break;
      budget.probes--;
      const following = futureTurn(afterDamage(reply, other.id, predicted, reserve), actor, 1);
      const { moves } = runtime.previewAIOptions(following, actor, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        const result = runtime.previewAIAttack(following, actor, move, { evaluateKnockout: true });
        recovery = Math.max(recovery, Math.min(235, attackReward(result, other.active, own.prizes)));
      }
    }
    const threat = Math.min(425, attackReward(predicted, own.active, other.prizes));
    const setupRisk = lost && !own.bench.length ? 210 : 0;
    worst = Math.min(worst, initial - 0.72 * threat - setupRisk + 0.44 * recovery);
  }
  return worst;
}

function effectPlan(own, action, runtime) {
  if (action.type === 'use_ability') {
    const source = field(own).find(card => id(card) === action.sourceInstanceId);
    return runtime.record(source)?.abilities?.find(a => a.effectId === action.abilityId)?.plan;
  }
  return runtime.record(own.hand.find(card => id(card) === action.cardId))?.mainPlan;
}

function preparationRank(g, own, opponent, action, strategy, runtime) {
  const { phase, deck, profile, behind } = strategy;
  const opening = phase === 'setup', finishing = phase === 'finish';
  const supply = profile.energy;
  const reservePower = Math.max(0, ...own.bench.map(card => attackPotential(card, [], supply)));
  if (action.type === 'bench_basic') {
    const card = own.hand.find(c => id(c) === action.cardId);
    if (!card) return 0;
    const evolves = profile.evolutionLines[card.species || card.name] || 0;
    return (!own.bench.length ? 95 : own.bench.length <= 2 ? 22 : -24) +
      (opening ? 12 : 0) + Math.min(24, attackPotential(card, [], supply) * 0.16) +
      (deck === 'evolution' && opening ? Math.min(28, evolves * 6) : 0) - (finishing && own.bench.length ? 30 : 0);
  }
  if (action.type === 'attach_energy') {
    const energy = own.hand[action.cardIndex];
    const active = action.target === 'active';
    const target = active ? own.active : own.bench[action.target];
    if (!energy?.energyType || energy.isSpecial || !target) return 0;
    const gain = attackPotential(target, [energy.energyType], supply) - attackPotential(target, [], supply);
    return Math.min(85, gain * (active ? 2.2 : 1.65)) + (active && finishing ? 12 : 0) +
      (!active && reservePower < 40 ? 22 : 0);
  }
  if (action.type === 'evolve') {
    const evolved = own.hand.find(c => id(c) === action.cardId);
    const target = field(own).find(c => id(c) === action.targetInstanceId);
    if (!target || !evolved) return 0;
    const gain = attackPotential({ ...evolved, energyCards: target.energyCards }, [], supply) - attackPotential(target, [], supply);
    return 31 + Math.max(-26, Math.min(45, gain)) + Math.min(33, Math.max(0, evolved.hp - target.hp) * 0.3) +
      (deck === 'evolution' && opening ? 18 : 0);
  }
  if (action.type === 'retreat') {
    const replacement = own.bench.find(c => id(c) === action.benchInstanceId);
    return replacement ? 18 + (attackPotential(replacement) - attackPotential(own.active)) * 0.28 -
      (action.energyIds?.length || 0) * 24 : 0;
  }
  if (!['play_item', 'play_supporter', 'use_ability', 'use_stadium'].includes(action.type) || action.referenceTrainerCoinStart) return 0;
  const plan = effectPlan(own, action, runtime);
  const commands = plan?.commands || [];
  const hand = own.hand.length;
  const draw = commands.includes('DRAW') && own.deckCount > 2 ? Math.max(0, (opening ? 6 : 4) - hand) * 9 : 0;
  const search = commands.includes('SEARCH_DECK') && own.deckCount > 0 ? (opening ? 30 : 11) : 0;
  const energy = commands.includes('ATTACH_ENERGY') && reservePower < 75 ? 22 : 0;
  const pressure = commands.some(c => ['MOVE_DAMAGE_COUNTERS', 'PLACE_DAMAGE_COUNTERS', 'SWITCH'].includes(c)) ?
    finishing || behind ? 26 : 10 : 0;
  const healing = commands.includes('HEAL_DAMAGE') ? Math.min(26, (own.active.damage || 0) * 0.3) : 0;
  const disruption = behind && finishing && commands.includes('RETURN_TO_DECK') && opponent.handCount >= 4 ? 20 : 0;
  const cost = (action.type === 'play_supporter' ? 18 : 0) +
    (commands.includes('DISCARD') ? (action.selections?.discard?.length || 0) * 7 : 0);
  return Math.max(0, draw + search + energy + pressure + healing + disruption - cost);
}

function chooseStrategicCandidate(input) {
  const { observation: g, legalActions } = input;
  const baseline = require('./pokeca_ai_baseline_policy');
  const normal = baseline.chooseBaseline(input);
  if (!g?.referenceEffectValidation || g.pendingPrizeSelection || g.pendingReferenceChoice ||
      Object.hasOwn(g, 'referenceRngState')) return normal;
  const actor = g.turnPlayer, own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  if (!own?.active || !opponent?.active || g.players.some(side =>
    side.deck?.length || side.prizeCards?.length || (side.id !== actor && side.hand?.length))) return normal;
  const runtime = require('./pokeca_reference_effect_runtime');
  try {
    const immediate = baseline.chooseStandardCandidate(input);
    if (immediate !== normal) return immediate;
    const strategy = strategyFor(g, own, opponent);
    const estimate = { probes: 18 };
    const ranked = legalActions.map((action, index) => ({
      action, index, preparation: preparationRank(g, own, opponent, action, strategy, runtime)
    }));
    const attacks = ranked.filter(x => x.action.type === 'attack_turn').slice(0, 4);
    const preparations = ranked.filter(x => x.preparation > 0).sort((a, b) => b.preparation - a.preparation || a.index - b.index).slice(0, 5);
    let best = { action: normal, score: 24 };
    for (const { action } of attacks) {
      const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
      const score = publicExchange(g, actor, hit, runtime, estimate);
      if (score > best.score) best = { action, score };
    }
    for (const { action, preparation } of preparations) {
      const state = runtime.previewAITransition(g, actor, action);
      let score = preparation;
      if (state && estimate.probes > 0) {
        estimate.probes--;
        const { moves, next } = runtime.previewAIOptions(state, actor, { attacks: 3, preparations: 2, includeEffects: true });
        const positions = [{ state, moves, steps: 1 }];
        for (const followup of next) {
          if (estimate.probes < 4) break;
          estimate.probes--;
          const after = runtime.previewAITransition(state, actor, followup);
          if (after) positions.push({ state: after, moves: runtime.previewAIOptions(after, actor, { attacks: 3, preparations: 0 }).moves, steps: 2 });
        }
        for (const position of positions) for (const move of position.moves) {
          const hit = runtime.previewAIAttack(position.state, actor, move, { evaluateKnockout: true });
          if (hit.win) return action;
          score = Math.max(score, 0.55 * preparation +
            publicExchange(position.state, actor, hit, runtime, estimate) - 14 * position.steps);
        }
      }
      if (strategy.phase === 'finish' && !state && action.type !== 'bench_basic') score *= 0.8;
      if (score > best.score + (strategy.phase === 'finish' ? 15 : 8)) best = { action, score };
    }
    return best.action;
  } catch {
    return normal;
  }
}

module.exports = { deckProfile, strategyFor, attackPotential, publicExchange, chooseStrategicCandidate };
