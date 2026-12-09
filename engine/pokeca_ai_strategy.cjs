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

function attackPotential(card, added = [], energySupply = {}, resolvedUnits) {
  if (!card) return 0;
  const ordinary = (card.energyCards || []).filter(e => !e.isSpecial && e.energyType).map(e => [e.energyType]);
  const units = [...(resolvedUnits || ordinary), ...added.map(type => [type])];
  let best = 0;
  for (const move of card.attacks || []) {
    if (!Array.isArray(move.cost)) continue;
    const typed = move.cost.filter(type => !colorless(type));
    const assigned = Array(units.length).fill(-1);
    // A flexible unit can pay only one cost. Reassign it if a later typed
    // requirement has no other source.
    const place = (index, visited) => units.some((unit, slot) => {
      if (visited.has(slot) || !unit.includes(typed[index])) return false;
      visited.add(slot);
      if (assigned[slot] >= 0 && !place(assigned[slot], visited)) return false;
      assigned[slot] = index;
      return true;
    });
    let matched = 0;
    let scarcity = 0;
    for (const [index, type] of typed.entries()) {
      if (place(index, new Set())) matched++;
      else scarcity += energySupply[type] ? 2 / Math.sqrt(energySupply[type]) : 1.5;
    }
    const missing = typed.length - matched + Math.max(0, move.cost.length - typed.length - (units.length - matched));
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
    players: g.players.map(side => {
      // Counts are public. Placeholders allow count-based conditions without
      // treating any specific unknown card as available to either player.
      const hand = !side.hand.length && Number.isInteger(side.handCount) ?
        Array.from({ length: Math.max(0, Math.min(60, side.handCount)) }, () => ({ kind: 'unknown' })) : side.hand;
      const state = { ...side, hand };
      return side.id === actor ? { ...state, turnLimits: { supporterUsed: false, abilityUses: {} },
        normalEnergyAttached: false } : state;
    }) };
}

// Apply only energy movements explicitly proved by the projected attack.
// The live state is never mutated. Missing or ambiguous IDs get no credit.
function projectAttackEnergy(side,change){
  if(!change||!Array.isArray(change.energyIds)||!change.energyIds.length||
     new Set(change.energyIds).size!==change.energyIds.length)return side;
  const all=field(side);
  if(change.field===true&&!change.toId){
    const moved=change.energyIds.map(ident=>all.flatMap(c=>c.energyCards||[]).find(e=>id(e)===ident));
    if(moved.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.energyType))return side;
    const update=c=>{const energyCards=(c.energyCards||[]).filter(e=>!change.energyIds.includes(id(e)));return {...c,energyCards,energies:energyCards.map(e=>e.energyType)};};
    return {...side,active:update(side.active),bench:side.bench.map(update),discard:[...(side.discard||[]),...moved]};
  }
  const source=all.find(c=>id(c)===change.fromId);
  const target=change.toId?side.bench.find(c=>id(c)===change.toId):null;
  if(!source||source!==side.active||change.toId&&(!target||target===source))return side;
  const moved=change.energyIds.map(ident=>(source.energyCards||[]).find(e=>id(e)===ident));
  if(moved.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.energyType))return side;
  const update=c=>{
    if(c!==source&&c!==target)return c;
    const energyCards=c===source?(c.energyCards||[]).filter(e=>!change.energyIds.includes(id(e))):[...(c.energyCards||[]),...moved];
    return {...c,energyCards,energies:energyCards.map(e=>e.energyType)};
  };
  return {...side,active:update(side.active),bench:side.bench.map(update),
    discard:target?side.discard:[...(side.discard||[]),...moved]};
}
function afterDamage(g, actor, hit, promotes) {
  const defender = g.players.find(side => side.id !== actor);
  if (!hit.exact || !Number.isFinite(hit.damage)) return g;
  const knockedOut = hit.damage >= hp(defender.active);
  const damage = (defender.active.damage || 0) + hit.damage;
  const target = knockedOut ? promotes : { ...defender.active, damage };
  return { ...g, players: g.players.map(side => {
    if (side.id === actor) {
      const prepared=projectAttackEnergy(side,hit.energyAfterAttack);
      return knockedOut?{...prepared,prizes:Math.max(0,side.prizes-(hit.prizes??prizes(defender.active)))}:prepared;
    }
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
    const ownAfter=reply.players.find(side=>side.id===actor);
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
    if (budget.terminalThreats && predicted.win) {
      worst = Math.min(worst, initial - 1000);
      continue;
    }
    const lost = predicted.exact && predicted.damage >= hp(own.active);
    const reserves = lost ? [...ownAfter.bench].sort((a, b) => attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];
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

// Only our known hand can establish an evolution route. Score marginal
// attachment value, not the printed damage of an evolution we cannot pay.
function knownEvolutionAttachmentGain(own,target,energy,power){
  if(!target||!energy||!target.name&&!target.species)return 0;
  const before=target.energyCards||[];
  let gain=0;
  for(const card of own.hand){
    if(card.kind!=='pokemon'||!card.evolvesFrom||card.evolvesFrom!==(target.species||target.name))continue;
    const evolved={...card,energyCards:before};
    const prepared={...evolved,energyCards:[...before,energy]};
    gain=Math.max(gain,power(prepared)-power(evolved));
  }
  return gain;
}
function preparationRank(g, own, opponent, action, strategy, runtime) {
  const { phase, deck, profile, behind } = strategy;
  const opening = phase === 'setup', finishing = phase === 'finish';
  const supply = profile.energy;
  const power = card => card ? attackPotential(card, [], supply, runtime.energyUnits(card)) : 0;
  const reservePower = Math.max(0, ...own.bench.map(power));
  if (action.type === 'bench_basic') {
    const card = own.hand.find(c => id(c) === action.cardId);
    if (!card) return 0;
    const evolves = profile.evolutionLines[card.species || card.name] || 0;
    return (!own.bench.length ? 95 : own.bench.length <= 2 ? 22 : -24) +
      (opening ? 12 : 0) + Math.min(24, power(card) * 0.16) +
      (deck === 'evolution' && opening ? Math.min(28, evolves * 6) : 0) - (finishing && own.bench.length ? 30 : 0);
  }
  if (action.type === 'attach_energy') {
    const energy = own.hand[action.cardIndex];
    const active = action.target === 'active';
    const target = active ? own.active : own.bench[action.target];
    if (energy?.kind !== 'energy' || !target) return 0;
    const prepared = { ...target, energyCards: [...(target.energyCards || []), energy] };
    const gain = power(prepared) - power(target);
    const evolutionGain=finishing?0:knownEvolutionAttachmentGain(own,target,energy,power);
    const growth=Math.min(40,Math.max(0,evolutionGain-Math.max(0,gain))*(opening?1.35:0.9));
    const useful=gain>0.001||evolutionGain>0.001;
    return Math.min(85, gain * (active ? 2.2 : 1.65)) + growth +
      (active && finishing ? 12 : 0) +
      (!active && reservePower < 40 && useful ? 22 : 0);
  }
  if (action.type === 'evolve') {
    const evolved = own.hand.find(c => id(c) === action.cardId);
    const target = field(own).find(c => id(c) === action.targetInstanceId);
    if (!target || !evolved) return 0;
    const gain = power({ ...evolved, energyCards: target.energyCards }) - power(target);
    return 31 + Math.max(-26, Math.min(45, gain)) + Math.min(33, Math.max(0, evolved.hp - target.hp) * 0.3) +
      (deck === 'evolution' && opening ? 18 : 0);
  }
  if (action.type === 'retreat') {
    const replacement = own.bench.find(c => id(c) === action.benchInstanceId);
    return replacement ? 18 + (power(replacement) - power(own.active)) * 0.28 -
      (action.energyIds?.length || 0) * 24 : 0;
  }
  if (!['play_item', 'play_supporter', 'use_ability', 'use_stadium'].includes(action.type) || action.referenceTrainerCoinStart) return 0;
  const plan = effectPlan(own, action, runtime);
  const repeatedGain = repeatedEnergyMoveGain(own,action,runtime);
  if (repeatedGain !== null) return Math.max(0, Math.min(100,repeatedGain*2));
  if (plan?.mechanic === 'ENERGY_SWITCH') {
    const energyId = action.selections?.energy?.[0], destinationId = action.selections?.attachTo?.[0];
    const target = field(own).find(card => id(card) === destinationId);
    const source = field(own).find(card => card.energyCards?.some(energy => id(energy) === energyId));
    if (!source || !target || source === target) return 0;
    const energy = source.energyCards.find(card => id(card) === energyId);
    const gain = power({ ...target, energyCards: [...(target.energyCards || []), energy] }) - power(target);
    const loss = power(source) - power({ ...source, energyCards: source.energyCards.filter(card => id(card) !== energyId) });
    return Math.max(0, Math.min(90, 13 + gain * 1.6 - loss * 0.85));
  }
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

function choosePublicReplacement(g, actor, legalActions, runtime) {
  const own = g.players.find(side => side.id === actor);
  const opponent = g.players.find(side => side.id !== actor);
  const turns = g.turnPlayer !== actor ? 1 : g.attackUsed ? 2 : 0;
  const forecast = futureTurn({ ...g, pendingReferenceChoice: undefined, referenceAttackTurnPending: undefined }, actor, turns);
  const options = legalActions.filter(a => a.type === 'resolve_reference_choice' && a.benchInstanceId).slice(0, 8);
  let best = null;
  for (const action of options) {
    const candidate = own.bench.find(card => id(card) === action.benchInstanceId);
    if (!candidate) continue;
    const next = { ...forecast, players: forecast.players.map(side => side.id === actor ?
      { ...side, active: candidate, bench: side.bench.filter(card => card !== candidate).concat(own.active || []) } : side) };
    let ready = 0;
    if (opponent?.active) {
      const { moves } = runtime.previewAIOptions(next, actor, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        const hit = runtime.previewAIAttack(next, actor, move, { evaluateKnockout: true });
        ready = Math.max(ready, attackReward(hit, opponent.active, own.prizes));
      }
    }
    const power = attackPotential(candidate, [], own.strategyDeckProfile?.energy, runtime.energyUnits(candidate));
    let reply = 0;
    if (opponent?.active && ready < 10000) {
      const response = futureTurn(next, opponent.id, 1);
      const { moves } = runtime.previewAIOptions(response, opponent.id, { attacks: 3, preparations: 0 });
      for (const move of moves) {
        const hit = runtime.previewAIAttack(response, opponent.id, move, { evaluateKnockout: true });
        if (hit.exact && Number.isFinite(hit.damage)) reply = Math.max(reply, hit.damage);
      }
    }
    const exposed = reply >= hp(candidate);
    // Hold back future attackers when there is no attack to use immediately.
    // Sort by public prize exposure, preserving selection order on a tie.
    const score = !ready ? -60 * prizes(candidate) - (exposed ? 15 : 0) :
      ready + 0.36 * power + 0.24 * hp(candidate) - (exposed ? 60 * prizes(candidate) : 0);
    if (!best || score > best.score) best = { score, action };
  }
  return best?.action;
}

function developmentContext(g, own, opponent, strategy, actions, runtime) {
  const roster = field(own);
  const chosenEnergy = own.hand.filter(card => card.kind === 'energy');
  const power = card => attackPotential(card, [], strategy.profile.energy, runtime.energyUnits(card));
  const readyByTarget = new Map();
  for (const pokemon of roster) {
    let best = power(pokemon);
    for (const energy of chosenEnergy) {
      const after = { ...pokemon, energyCards: [...(pokemon.energyCards || []), energy] };
      best = Math.max(best, power(after));
    }
    readyByTarget.set(id(pokemon), best);
  }
  const playableDevelopment = new Set(actions.filter(action => ['evolve', 'bench_basic'].includes(action.type)).map(action => action.cardId));
  const bestField = Math.max(0, ...readyByTarget.values());
  const stalled = !actions.some(action => action.type === 'attack_turn') && bestField < 42 &&
    (!chosenEnergy.length || !own.bench.length || !actions.some(action => action.type === 'attach_energy'));
  let retaliation = { damage: 0, exact: false };
  const next = futureTurn(g, opponent.id, 1);
  for (const move of runtime.previewAIOptions(next, opponent.id, { attacks: 3, preparations: 0 }).moves) {
    const hit = runtime.previewAIAttack(next, opponent.id, move, { evaluateKnockout: true });
    if (hit.exact && hit.damage > retaliation.damage) retaliation = hit;
  }
  return { own, strategy, power, readyByTarget, playableDevelopment, stalled,
    exposed: retaliation.exact && retaliation.damage >= hp(own.active) };
}

function developmentBonus(action, context, runtime) {
  const { own, strategy, power, readyByTarget, playableDevelopment, stalled, exposed } = context;
  const opening = strategy.phase === 'setup';
  const energy = action.type === 'attach_energy' ? own.hand[action.cardIndex] : null;
  if (energy?.kind === 'energy') {
    const active = action.target === 'active';
    const target = active ? own.active : own.bench[action.target];
    if (!target) return 0;
    const prepared = { ...target, energyCards: [...(target.energyCards || []), energy] };
    const gain = power(prepared) - power(target);
    const evolve = own.hand.find(card => card.kind === 'pokemon' && card.evolvesFrom &&
      card.evolvesFrom === (target.species || target.name));
    const growth = evolve ? Math.max(0, power({ ...evolve, energyCards: prepared.energyCards }) -
      power({ ...evolve, energyCards: target.energyCards })) : 0;
    if (active && exposed && power(prepared) < 55) return -30;
    return Math.min(26, growth * (opening ? 0.8 : 0.5)) + (!active && exposed && gain > 0 ? 17 : 0) -
      (gain <= 0 && growth <= 0 ? 24 : 0);
  }
  if (action.type === 'bench_basic') {
    const card = own.hand.find(candidate => id(candidate) === action.cardId);
    if (!card) return 0;
    const line = card.species || card.name;
    const deployed = field(own).some(pokemon => (pokemon.species || pokemon.name) === line);
    const realized = own.hand.some(candidate => candidate.kind === 'pokemon' && candidate.evolvesFrom === line);
    return (opening && realized && !deployed ? 27 : 0) +
      (exposed && !own.bench.length ? 34 : 0) -
      (own.bench.length >= 3 && deployed && !realized ? 18 : 0);
  }
  if (action.type === 'evolve') return opening && playableDevelopment.has(action.cardId) ? 12 : 0;
  if (!['use_ability', 'play_item', 'play_supporter'].includes(action.type) || action.referenceTrainerCoinStart) return 0;
  const plan = effectPlan(own, action, runtime);
  const commands = plan?.commands || [];
  const resetsHand = commands.includes('RETURN_TO_DECK') || commands.includes('DISCARD') && plan?.discardAll;
  const wanted = playableDevelopment.size + Number(own.hand.some(card => card.kind === 'energy'));
  const draws = commands.includes('DRAW') && own.deckCount >= 3;
  const search = commands.includes('SEARCH_DECK') && own.deckCount > 0;
  const acceleration = commands.includes('ATTACH_ENERGY') && Math.max(0, ...readyByTarget.values()) < 90;
  return (stalled && draws ? 34 : 0) + (stalled && search ? 23 : 0) +
    (acceleration ? 18 : 0) - (resetsHand && wanted > 1 ? 24 : 0) +
    (stalled && action.type === 'use_ability' && draws ? 11 : 0);
}

function reserveBeforeAttack(g, actor, action, preparations, runtime) {
  if (action.type !== 'attack_turn' || action.selections) return action;
  const available = preparations.slice(0, 3).filter(({ action: move, preparation }) =>
    move.type === 'attach_energy' && move.target !== 'active' && preparation >= 42);
  if (!available.length) return action;
  const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
  if (!hit.exact || hit.win || !Number.isFinite(hit.damage) || hit.damage <= 0) return action;
  for (const { action: move } of available) {
    const next = runtime.previewAITransition(g, actor, move, { tactical: true });
    if (!next) continue;
    const followup = runtime.previewAIOptions(next, actor, { attacks: 8, preparations: 0 }).moves.find(candidate =>
      candidate.attackIndex === action.attackIndex && candidate.toolAttackId === action.toolAttackId &&
      candidate.evolutionAttackId === action.evolutionAttackId);
    if (!followup) continue;
    const result = runtime.previewAIAttack(next, actor, followup, { evaluateKnockout: true });
    if (result.exact && result.damage === hit.damage && result.prizes === hit.prizes) return move;
  }
  return action;
}

function chooseStrategicCandidate(input, tactical = false) {
  const { observation: g, legalActions } = input;
  const baseline = require('./pokeca_ai_baseline_policy');
  const actor = g?.turnPlayer;
  if (g?.referenceEffectValidation && (Object.hasOwn(g, 'referenceRngState') || g.players.some(side =>
      side.deck?.length || side.prizeCards?.length || (side.id !== (g.pendingPrizeSelection?.playerId ||
        g.pendingReferenceChoice?.playerId || actor) && side.hand?.length)))) {
    // A mistakenly unprojected observation must not reach either evaluator.
    return legalActions.find(action => action.type === 'end_turn') || legalActions[0];
  }
  const normal = baseline.chooseBaseline(input);
  if (!g?.referenceEffectValidation || g.pendingPrizeSelection) return normal;
  const runtime = require('./pokeca_reference_effect_runtime');
  try {
    if (g.pendingReferenceChoice) {
      const choice = g.pendingReferenceChoice;
      if (!['PROMOTE', 'SWITCH'].includes(choice.kind)) return normal;
      return choosePublicReplacement(g, choice.playerId, legalActions, runtime) || normal;
    }
    const own = g.players.find(side => side.id === actor), opponent = g.players.find(side => side.id !== actor);
    if (!own?.active || !opponent?.active) return normal;
    const immediate = baseline.chooseStandardCandidate(input);
    if (immediate !== normal) return immediate;
    const strategy = strategyFor(g, own, opponent);
    const estimate = { probes: 18 };
    const context = tactical && strategy.phase !== 'finish' ?
      developmentContext(g, own, opponent, strategy, legalActions, runtime) : null;
    const preparation = (state, side, rival, action) => preparationRank(state, side, rival, action, strategy, runtime) +
      (context && state === g ? developmentBonus(action, context, runtime) : 0);
    const ranked = legalActions.map((action, index) => ({
      action, index, preparation: preparation(g, own, opponent, action)
    }));
    const attacks = ranked.filter(x => x.action.type === 'attack_turn').slice(0, 4);
    const preparations = ranked.filter(x => x.preparation > 0).sort((a, b) => b.preparation - a.preparation || a.index - b.index).slice(0, 5);
    const exchangeBudget = () => tactical ? { probes: 4, terminalThreats: true } : estimate;
    const attackScores = attacks.map(({ action }) => {
      const hit = runtime.previewAIAttack(g, actor, action, { evaluateKnockout: true });
      return { action, score: publicExchange(g, actor, hit, runtime, exchangeBudget()) };
    });
    let best = (tactical && attackScores.find(row => row.action === normal)) || { action: normal, score: 24 };
    for (const row of attackScores) if (row.score > best.score) best = row;
    for (const { action, preparation } of preparations) {
      const state = runtime.previewAITransition(g, actor, action, { tactical });
      let score = preparation;
      if (state && estimate.probes > 0) {
        estimate.probes--;
        const { moves, next } = runtime.previewAIOptions(state, actor, { attacks: 3, preparations: 8, includeEffects: true, tactical });
        const positions = [{ state, moves, steps: 1 }];
        const current = state.players.find(side => side.id === actor), rival = state.players.find(side => side.id !== actor);
        const ordered = next.map(action => ({ action, score: preparationRank(state, current, rival, action, strategy, runtime) }))
          .sort((a, b) => b.score - a.score).slice(0, 2);
        for (const { action: followup } of ordered) {
          if (estimate.probes < 4) break;
          estimate.probes--;
          const after = runtime.previewAITransition(state, actor, followup, { tactical });
          if (after) positions.push({ state: after, moves: runtime.previewAIOptions(after, actor, { attacks: 3, preparations: 0 }).moves, steps: 2 });
        }
        const plans = [];
        for (const position of positions) for (const move of position.moves) {
          const hit = runtime.previewAIAttack(position.state, actor, move, { evaluateKnockout: true });
          if (hit.win) return action;
          if (tactical) {
            const target = position.state.players.find(side => side.id !== actor).active;
            plans.push({ position, hit, value: attackReward(hit, target, own.prizes) - 14 * position.steps });
          } else score = Math.max(score, 0.55 * preparation +
            publicExchange(position.state, actor, hit, runtime, estimate) - 14 * position.steps);
        }
        if (tactical && (rival.prizes <= 3 || !current.bench.length || best.score < -600)) {
          // A defensive preparation matters even when it leaves no payable
          // attack. Prefer a line that can survive the public reply.
          const passing = publicExchange(state, actor, { damage: 0, exact: true }, runtime, exchangeBudget());
          if (passing < -600) score += passing;
          else if (best.score < -600) score += 22;
        }
        if (plans.length) {
          plans.sort((a, b) => b.value - a.value);
          const { position, hit } = plans[0];
          score = Math.max(score, 0.55 * preparation +
            publicExchange(position.state, actor, hit, runtime, exchangeBudget()) - 14 * position.steps);
        }
      }
      if (strategy.phase === 'finish' && !state && action.type !== 'bench_basic') score *= 0.8;
      if (score > best.score + (strategy.phase === 'finish' ? 15 : 8)) best = { action, score };
    }
    return tactical ? reserveBeforeAttack(g, actor, best.action, preparations, runtime) : best.action;
  } catch {
    return normal;
  }
}

// Search before committing an attack only when a visible bench-dependent
// attack is close to a knockout. Search availability and outcome stay unknown;
// never inspect the deck or fabricate a successful search in the preview.
function chooseBenchSearchOrder(input, normal, runtime) {
  const {observation:g, legalActions}=input;
  if(!g?.referenceEffectValidation || g.pendingReferenceChoice || g.pendingPrizeSelection ||
     !['attack_turn','retreat'].includes(normal?.type) || Object.hasOwn(g,'referenceRngState')) return normal;
  const actor=g.turnPlayer, own=g.players.find(p=>p.id===actor), other=g.players.find(p=>p.id!==actor);
  if(!own?.active || !other?.active || own.deckCount<=0 ||
     g.players.some(p=>p.deck?.length || p.prizeCards?.length || p.id!==actor&&p.hand?.length) ||
     own.bench.length>=runtime.benchLimit(g,own)) return normal;
  const search=legalActions.find(a=>{
    if(a.type!=='play_item'||a.referenceTrainerCoinStart)return false;
    const card=own.hand.find(c=>id(c)===a.cardId), plan=runtime.record(card)?.mainPlan;
    return plan?.mechanic==='SEARCH_BASIC_TO_BENCH_ATTACK' && plan.trainer===true;
  });
  if(!search)return normal;
  // Preserve an available immediate knockout, particularly a final prize.
  for(const a of legalActions.filter(a=>a.type==='attack_turn').slice(0,8)){
    const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true});
    if(hit.win || hit.exact&&hit.damage>=hp(other.active))return normal;
  }
  const position=normal.type==='retreat'?runtime.previewAITransition(g,actor,normal):g;
  if(!position)return normal;
  const source=position.players.find(p=>p.id===actor).active;
  const attacks=normal.type==='retreat'?runtime.previewAIOptions(position,actor,{attacks:4,preparations:0}).moves:[normal];
  for(const move of attacks){
    if(move.toolAttackId||move.evolutionAttackId||move.selections)continue;
    const plan=runtime.record(source)?.attacks?.[move.attackIndex]?.plan;
    if(plan?.mechanic!=='BENCH_COUNT_DAMAGE'||plan.side!=='own'||!(plan.unit>0))continue;
    const hit=runtime.previewAIAttack(position,actor,move,{evaluateKnockout:true});
    const gap=hp(other.active)-hit.damage;
    // One additional bench Pokemon could bridge this gap. This is a
    // heuristic, not a proof of the search result or the final damage.
    if(hit.exact&&Number.isFinite(hit.damage)&&gap>0&&gap<=plan.unit)return search;
  }
  return normal;
}

// Narrow experiment: a free retreat into a publicly legal, fixed-damage
// energy-moving attack that earns a prize instead of a weak non-KO attack.
// Do not forecast a successful deck search or a subsequent private draw.
function chooseEnergyMoveRetreat(input,normal,runtime){
  const {observation:g,legalActions}=input;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||normal?.type!=='attack_turn'||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==g.turnPlayer&&p.hand?.length))return normal;
  const actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
  if(!own?.active||!other?.active)return normal;
  for(const a of legalActions.filter(x=>x.type==='attack_turn').slice(0,8)){
    const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
    if(hit.win||hit.exact&&hit.damage>=hp(other.active))return normal;
  }
  for(const a of legalActions.filter(x=>x.type==='retreat'&&Array.isArray(x.energyIds)&&!x.energyIds.length).slice(0,5)){
    const state=runtime.previewAITransition(g,actor,a);
    if(!state)continue;
    const source=state.players.find(p=>p.id===actor).active;
    const {moves}=runtime.previewAIOptions(state,actor,{preparations:0,attacks:8,publicEnergyMove:true});
    for(const move of moves){
      if(move.toolAttackId||move.evolutionAttackId||runtime.record(source)?.attacks?.[move.attackIndex]?.plan?.mechanic!=='ATTACK_DAMAGE_MOVE_ENERGY')continue;
      const hit=runtime.previewAIAttack(state,actor,move,{evaluateKnockout:true,publicEnergyMove:true});
      if(hit.exact&&(hit.win||hit.damage>=hp(other.active)&&hit.prizes>0))return a;
    }
  }
  return normal;
}
// Bounded Monte Carlo tree search over deterministic, public same-turn
// transitions. Rollout sampling uses a local stream, never the game's RNG.
// The next-turn value is an estimate of public retaliation, not a simulation
// of actual unknown draws or of the opponent's hidden cards.
// Keep the highest ranked candidates while reserving space for distinct
// action categories. The ranking remains deterministic on equal scores.
function diverseTreeBranches(ranked,limit){
  const result=ranked.slice(0,Math.min(3,limit)),used=new Set(result),types=new Set(result.map(x=>x.action.type));
  for(const row of ranked){
    if(result.length>=limit)break;
    if(types.has(row.action.type))continue;
    result.push(row);used.add(row);types.add(row.action.type);
  }
  for(const row of ranked){if(result.length>=limit)break;if(!used.has(row))result.push(row);}
  return result.map(row=>row.action);
}
function chooseTreeCandidate(input,normal,runtime,{iterations=32,nodeBudget=48,maxDepth=3}={}){
  const {observation:g,legalActions}=input;
  const actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     !['attack_turn','end_turn'].includes(normal?.type)||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const direct=legalActions.filter(a=>a.type==='attack_turn').slice(0,8);
  // A proven winning direct attack takes priority over a nonterminal
  // knockout earlier in the menu. Otherwise preserve the old KO guard.
  let directKnockout=false;
  for(const action of direct){
    const hit=runtime.previewAIAttack(g,actor,action,opts);
    if(hit.exact&&hit.win===true)return action;
    if(hit.exact&&hit.damage>=hp(enemy.active))directKnockout=true;
  }
  if(directKnockout)return normal;
  const original=normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,opts):null;
  if(original&&(!original.exact||!Number.isFinite(original.damage)))return normal;
  const baseline=original?publicExchange(g,actor,original,runtime,{probes:6,terminalThreats:true}):0;
  const strategy=strategyFor(g,own,enemy),allowed=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability']);
  let local=(0x83ad721b^(g.turnNumber||0)^own.hand.length)>>>0,used=0;
  const random=()=>{local=(Math.imul(local,1664525)+1013904223)>>>0;return local/4294967296;};
  function make(state,first,depth,cost,committed=false){
    const side=state.players.find(p=>p.id===actor),rival=state.players.find(p=>p.id!==actor);
    const option=depth===0?{moves:direct,next:legalActions}:runtime.previewAIOptions(state,actor,{attacks:8,preparations:16,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true});
    const ranked=option.next.filter(a=>{if(!allowed.has(a.type)||a.referenceTrainerCoinStart)return false;const gain=repeatedEnergyMoveGain(side,a,runtime);return gain===null||gain>0.001;}).map((action,index)=>({action,index,score:preparationRank(state,side,rival,action,strategy,runtime)})).sort((a,b)=>b.score-a.score||a.index-b.index);
    const keys=new Set();
    const unique=ranked.filter(({action:a})=>{
      const e=a.type==='attach_energy'?side.hand[a.cardIndex]:null;
      const key=e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'?JSON.stringify([a.type,a.target,e.energyType]):JSON.stringify(a);
      if(keys.has(key))return false;keys.add(key);return true;
    });
    const actions=diverseTreeBranches(unique,depth===0?8:5);
    let score=-cost,proved=false,win=false;
    for(const move of option.moves){
      const hit=runtime.previewAIAttack(state,actor,move,opts);
      if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;
      const value=(hit.win?10000:publicExchange(state,actor,hit,runtime,{probes:6,terminalThreats:true}))-cost;
      if(value>score){
        score=value;proved=Boolean(hit.win||hit.damage>=hp(rival.active)&&hit.prizes>0);win=Boolean(hit.win);
      }
    }
    return {state,first,depth,cost,score,proved,win,committed,untried:depth<maxDepth&&!win?actions:[],children:[],visits:0,sum:0,best:null};
  }
  function advance(parent,action){
    if(used>=nodeBudget)return null;
    used++;
    const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});
    if(!state)return null;
    const cost=parent.cost+8+(action.energyIds?.length||0)*24+(action.type==='play_supporter'?12:0)+(action.type==='play_item'?5:0);
    const committed=parent.committed||action.type==='play_supporter'||action.type==='retreat';
    return make(state,parent.first||action,parent.depth+1,cost,committed);
  }
  const root=make(g,null,0,0);
  const recordBest=(node,leaf)=>{
    // A nonterminal prize estimate alone cannot justify spending the turn's
    // supporter or retreat when a legal attack is already available. The
    // loss replay demonstrates that this can throw away a winning game.
    if(original&&leaf.committed&&!leaf.win)return;
    if(leaf.first&&(!node.best||leaf.score>node.best.score))node.best={first:leaf.first,score:leaf.score,proved:leaf.proved,win:leaf.win};
  };
  for(let iteration=0;iteration<iterations&&used<nodeBudget;iteration++){
    let node=root;const path=[root];
    // Select already-explored routes by their average result and uncertainty.
    while(!node.untried.length&&node.children.length){
      node=node.children.reduce((best,child)=>{
        const value=x=>x.visits?x.sum/x.visits+1.4*Math.sqrt(Math.log(Math.max(2,node.visits))/x.visits):Infinity;
        return !best||value(child)>value(best)?child:best;
      },null);
      path.push(node);
    }
    // Expand one previously untested legal preparation.
    while(node.untried.length&&used<nodeBudget){
      const index=Math.floor(random()*Math.min(3,node.untried.length));
      const action=node.untried.splice(index,1)[0],child=advance(node,action);
      if(!child)continue;
      node.children.push(child);node=child;path.push(node);break;
    }
    let leaf=node,bestLeaf=node;
    // Sample a short continuation. Any unknown or random transition is
    // rejected by the canonical preview boundary instead of guessed.
    while(leaf.depth<maxDepth&&!leaf.win&&leaf.untried.length&&used<nodeBudget){
      const choices=leaf.untried.slice(0,3);
      const offset=Math.floor(random()*choices.length);
      let child=null;
      for(let i=0;i<choices.length&&!child&&used<nodeBudget;i++)child=advance(leaf,choices[(offset+i)%choices.length]);
      if(!child)break;
      leaf=child;if(leaf.score>bestLeaf.score)bestLeaf=leaf;
    }
    const reward=bestLeaf.win?10:Math.max(-10,Math.min(10,bestLeaf.score/100));
    for(const visited of path){visited.visits++;visited.sum+=reward;recordBest(visited,bestLeaf);}
    if(root.best?.win)return root.best.first;
    if(!root.children.length&&!root.untried.length)break;
  }
  // First experiment: accept only a proven prize-taking route or an exact
  // new attack from a passing position, and require a meaningful advantage.
  const best=root.children.map(child=>child.best).filter(x=>x&&(x.proved||normal.type==='end_turn')&&x.score>baseline+18).sort((a,b)=>b.score-a.score)[0];
  return best?.first||normal;
}
// Repeated voluntary own-field energy moves must have a concrete positive
// visible benefit. Do not filter mandatory choices or uncertain effects.
function repeatedEnergyMoveGain(own,action,runtime){
  if(action.type!=='use_ability')return null;
  const source=field(own).find(c=>id(c)===action.sourceInstanceId);
  const plan=effectPlan(own,action,runtime);
  if(plan?.mechanic!=='MASS_ATTACHED_ENERGY_MOVE'||!plan.repeated||plan.switchBeforeMove||
     !['self','ownBench','ownField','ownOther','ownActive'].includes(plan.source)||
     !['self','ownBench','ownField','ownOther','ownActive'].includes(plan.target))return null;
  const energyIds=action.selections?.energy;
  if(!Array.isArray(energyIds))return null;
  if(!energyIds.length)return 0;
  const cards=field(own).map(c=>({...c,energyCards:[...(c.energyCards||[])]}));
  const score=xs=>xs.reduce((total,c,index)=>total+(index===0?1.5:1)*attackPotential(c,[],{},runtime.energyUnits(c)),0);
  const before=score(cards);
  for(const [i,energyId] of energyIds.entries()){
    const from=cards.find(c=>c.energyCards.some(e=>id(e)===energyId));
    const targetId=plan.target==='self'?id(source):plan.target==='ownActive'?id(own.active):action.selections?.['moveTo'+(plan.multi?i:0)]?.[0];
    const target=cards.find(c=>id(c)===targetId);
    if(!from||!target||from===target)return null;
    target.energyCards.push(from.energyCards.splice(from.energyCards.findIndex(e=>id(e)===energyId),1)[0]);
  }
  return score(cards)-before;
}
function filterRepeatedEnergyMoves(input,runtime){
  const g=input.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
     !input.legalActions.some(a=>a.type==='end_turn')||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return input;
  const own=g.players.find(p=>p.id===actor);
  if(!own?.active)return input;
  const legalActions=input.legalActions.filter(a=>{
    const gain=repeatedEnergyMoveGain(own,a,runtime);
    return gain===null||gain>0.001;
  });
  return legalActions.length===input.legalActions.length?input:{...input,legalActions};
}
// A bounded, deterministic companion search to the existing Monte Carlo
// tree: allow a temporarily inferior routing step only when a complete legal
// line proves a new knockout. Equivalent energy allocations are visited once.
function chooseRepeatedEnergyLookahead(input,runtime,{maxDepth=3,nodeBudget=48}={}){
  const g=input?.observation,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return null;
  const own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
  if(!own?.active||!other?.active)return null;
  const roots=input.legalActions.filter(a=>repeatedEnergyMoveGain(own,a,runtime)!==null);
  if(!roots.length)return null;
  const attackOpts={evaluateKnockout:true,publicEnergyMove:true};
  const targetHP=hp(other.active);
  // Do not displace an immediately available knockout.
  for(const a of input.legalActions.filter(a=>a.type==='attack_turn')){
    const hit=runtime.previewAIAttack(g,actor,a,attackOpts);
    if(hit.exact&&(hit.win||hit.damage>=targetHP))return null;
  }
  const signature=state=>JSON.stringify(state.players.map(p=>field(p).map(c=>[
    id(c),c.hp,c.damage,c.statusCondition,
    (c.energyCards||[]).map(e=>e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'?id(e):e.energyType).sort()
  ])));
  const visited=new Set([signature(g)]);
  let frontier=[{state:g,first:null}],used=0,best=null;
  for(let depth=1;depth<=maxDepth&&frontier.length&&used<nodeBudget;depth++){
    const next=[];
    for(const node of frontier){
      const side=node.state.players.find(p=>p.id===actor);
      const routes=node.first?runtime.previewAIRepeatedEnergyMoves(node.state,actor,48):roots;
      const ranked=routes.map((a,i)=>({a,i,gain:repeatedEnergyMoveGain(side,a,runtime)}))
        .filter(x=>x.gain!==null&&x.a.selections?.energy?.length)
        .sort((a,b)=>b.gain-a.gain||a.i-b.i);
      // Retain a bounded set including some temporarily non-beneficial moves.
      const candidates=[...ranked.slice(0,6),...ranked.filter(x=>x.gain<=0).slice(0,2)];
      for(const {a} of [...new Set(candidates)]){
        if(used>=nodeBudget)break;
        used++;
        const state=runtime.previewAITransition(node.state,actor,a,{tactical:true});
        if(!state)continue;
        const key=signature(state);
        if(visited.has(key))continue;
        visited.add(key);
        const first=node.first||a;
        const options=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true});
        for(const move of options.moves){
          const hit=runtime.previewAIAttack(state,actor,move,attackOpts);
          if(!hit.exact||!Number.isFinite(hit.damage)||!(hit.win||hit.damage>=targetHP&&hit.prizes>0))continue;
          const score=(hit.win?10000:1000+100*(hit.prizes||0))-depth*12;
          if(!best||score>best.score)best={first,score,win:hit.win};
        }
        if(depth<maxDepth)next.push({state,first});
      }
    }
    if(best?.win)return best.first;
    frontier=next;
  }
  return best?.first||null;
}
// Compare deterministic preparation routes before the ordinary policy
// commits an energy, evolution, item or ability. Preserve opaque choices,
// immediate knockouts, and the existing late-turn tree.
function chooseEarlyPreparationCandidate(input,normal,runtime,{nodeBudget=24}={}){
  const {observation:g,legalActions}=input;
  const actor=g?.turnPlayer;
  const allowed=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability']);
  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     !allowed.has(normal?.type)||normal.referenceTrainerCoinStart||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  for(const a of legalActions.filter(a=>a.type==='attack_turn').slice(0,8)){
    const h=runtime.previewAIAttack(g,actor,a,opts);
    if(h.exact&&(h.win||h.damage>=hp(enemy.active)))return normal;
  }
  const strat=strategyFor(g,own,enemy),key=a=>JSON.stringify(a);
  const safe=a=>allowed.has(a.type)&&!a.referenceTrainerCoinStart;
  const rank=(state,actions)=>{
    const p=state.players.find(x=>x.id===actor),o=state.players.find(x=>x.id!==actor);
    return actions.filter(safe).map((action,index)=>({action,index,score:preparationRank(state,p,o,action,strat,runtime)}))
      .sort((a,b)=>b.score-a.score||a.index-b.index);
  };
  let used=0;
  const transition=(state,a)=>{
    if(used>=nodeBudget)return null;
    used++;
    return runtime.previewAITransition(state,actor,a,{tactical:true});
  };
  const cost=a=>8+(a.energyIds?.length||0)*24+(a.type==='play_supporter'?12:0)+(a.type==='play_item'?5:0);
  function value(state,spent){
    const target=state.players.find(p=>p.id!==actor).active;
    let best={score:-spent,proved:false,win:false};
    for(const move of runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
      const h=runtime.previewAIAttack(state,actor,move,opts);
      if(!h.exact||!Number.isFinite(h.damage)||h.damage<=0)continue;
      const score=(h.win?10000:publicExchange(state,actor,h,runtime,{probes:4,terminalThreats:true}))-spent;
      if(score>best.score)best={score,proved:Boolean(h.win||h.damage>=hp(target)&&h.prizes>0),win:Boolean(h.win)};
    }
    return best;
  }
  function evaluate(first,state){
    let best=value(state,cost(first));
    if(best.win)return best;
    const next=runtime.previewAIOptions(state,actor,{attacks:0,preparations:12,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true}).next;
    for(const a of diverseTreeBranches(rank(state,next),3)){
      const after=transition(state,a);
      if(!after)continue;
      const v=value(after,cost(first)+cost(a));
      if(v.score>best.score)best=v;
    }
    return best;
  }
  // If the normal route involves unknown draws/searches, do not invent its outcome.
  const initial=transition(g,normal);
  if(!initial)return normal;
  const baseline=evaluate(normal,initial);
  if(baseline.win)return normal;
  let best=baseline,choice=normal;
  const alternatives=diverseTreeBranches(rank(g,legalActions.filter(a=>key(a)!==key(normal))),5);
  for(const first of alternatives){
    // Leave the supporter's irreversible commitment to the ordinary policy
    // unless the route proves an immediate game win.
    const state=transition(g,first);
    if(!state)continue;
    const v=evaluate(first,state);
    if(v.proved&&v.score>baseline.score+35&&v.score>best.score&&
       (first.type!=='play_supporter'||normal.type==='play_supporter'||v.win)){
      best=v;choice=first;
    }
  }
  return choice;
}
// Value visible development without inventing a draw or an evolution that
// has not happened. A reserve only earns credit for its printed attacks and
// attached energy, and a known evolution in our own hand is a small bonus.
function visibleDevelopmentValue(state,actor,runtime){
  const own=state.players.find(p=>p.id===actor);
  const power=c=>attackPotential(c,[],own.strategyDeckProfile?.energy||{},runtime.energyUnits(c));
  const bench=own.bench.map(c=>{
    const now=power(c);
    const evolution=own.hand.filter(x=>x.kind==='pokemon'&&x.evolvesFrom===(c.species||c.name)&&x.evolvesFrom)
      .map(x=>power({...x,energyCards:c.energyCards||[]}));
    return Math.min(160,now)*0.65+Math.min(70,Math.max(0,...evolution))*0.22;
  }).sort((a,b)=>b-a);
  return Math.min(160,power(own.active))*0.28+(bench[0]||0)+0.35*(bench[1]||0)+
    (own.bench.length?12:0)-(own.bench.length>3?(own.bench.length-3)*10:0);
}
// Compare a quiet preparation or pass against alternative visible setup.
// Preserve opaque effects, terminal attacks and paid retreat decisions.
function chooseDevelopmentRoute(input,normal,runtime,{nodeBudget=12}={}){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  const types=new Set(['bench_basic','evolve','attach_energy','end_turn']);
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    // Seed 4093835116: replacing early bench/evolution with attachment
    // lost two previously won games. Preserve their setup ordering.
    !['attach_energy','end_turn'].includes(normal?.type)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2)return normal;
  const options={evaluateKnockout:true,publicEnergyMove:true};
  // Do not suppress a currently available knockout or an opaque attack.
  for(const a of legalActions.filter(a=>a.type==='attack_turn')){
    const hit=runtime.previewAIAttack(g,actor,a,options);
    if(!hit.exact||hit.win||hit.damage>=hp(enemy.active))return normal;
  }
  const baseDev=visibleDevelopmentValue(g,actor,runtime);
  function evaluate(state,cost){
    const target=state.players.find(p=>p.id!==actor).active;
    const moves=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
    let immediate=publicExchange(state,actor,{damage:0,exact:true},runtime,{probes:4,terminalThreats:true});
    for(const a of moves){
      const hit=runtime.previewAIAttack(state,actor,a,options);
      if(!hit.exact||!Number.isFinite(hit.damage))return null;
      if(hit.win)return {score:10000-cost,immediate:10000,win:true};
      immediate=Math.max(immediate,publicExchange(state,actor,hit,runtime,{probes:4,terminalThreats:true}));
    }
    return {score:immediate+visibleDevelopmentValue(state,actor,runtime)-baseDev-cost,immediate,win:false};
  }
  let used=0;
  const advance=(state,a)=>{
    if(a.type==='end_turn')return state;
    if(used>=nodeBudget)return null;
    used++;
    return runtime.previewAITransition(state,actor,a,{tactical:true});
  };
  const fee=a=>a.type==='end_turn'?0:a.type==='bench_basic'?8:5;
  const initial=advance(g,normal);
  if(!initial)return normal;
  const baseline=evaluate(initial,fee(normal));
  if(!baseline||baseline.win)return normal;
  // Keep the established attachment when it enables a currently usable
  // counter-transfer ability. A speculative weak attack is not enough to
  // trade away that public setup. Proven immediate wins remain eligible.
  const holder=normal.type==='attach_energy'?(normal.target==='active'?own.active:own.bench[normal.target]):null;
  const counterSetup=Boolean(holder&&runtime.publicCounterTransferReady&&
    !runtime.publicCounterTransferReady(g,actor,id(holder))&&runtime.publicCounterTransferReady(initial,actor,id(holder)));
  const strategy=strategyFor(g,own,enemy);
  const ranked=legalActions.filter(a=>types.has(a.type)&&a.type!=='end_turn'&&JSON.stringify(a)!==JSON.stringify(normal))
    .map((action,index)=>({action,index,score:preparationRank(g,own,enemy,action,strategy,runtime)}))
    .sort((a,b)=>b.score-a.score||a.index-b.index);
  let best=baseline,choice=normal;
  for(const action of diverseTreeBranches(ranked,5)){
    const state=advance(g,action);
    if(!state)continue;
    let value=evaluate(state,fee(action));
    if(!value)continue;
    // A quiet setup must not trade away an existing strong attack or walk
    // into a terminal public reply. No speculative supporter or coin action.
    if(counterSetup&&!value.win)continue;
    if((value.win||value.immediate>=baseline.immediate-8)&&value.score>best.score+18){
      best=value;choice=action;
    }
  }
  return choice;
}
function chooseFieldEnergyAttack(input,normal,runtime){
  const g=input.observation,actor=g.turnPlayer;
  if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||normal?.type!=='attack_turn'||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const options={evaluateKnockout:true,publicEnergyMove:true},enemy=g.players.find(p=>p.id!==actor);
  if(!enemy?.active)return normal;
  const rows=input.legalActions.filter(a=>a.type==='attack_turn'&&a.attackIndex===normal.attackIndex&&a.toolAttackId===normal.toolAttackId&&a.evolutionAttackId===normal.evolutionAttackId).map(a=>({a,h:runtime.previewAIAttack(g,actor,a,options)})).filter(x=>x.h.exact&&x.h.energyAfterAttack?.field===true&&Number.isFinite(x.h.damage));
  if(!rows.length)return normal;
  const ko=rows.filter(x=>x.h.damage>=hp(enemy.active)&&x.h.prizes>0);
  if(ko.length)return ko.sort((a,b)=>Number(Boolean(b.h.win))-Number(Boolean(a.h.win))||a.h.energyAfterAttack.energyIds.length-b.h.energyAfterAttack.energyIds.length)[0].a;
  return normal;
}
// Compare only exact, visible copied attacks. Keep the canonical loop-safe
// order when secondary effects cannot be evaluated, unless a win is proven.
function choosePublicCopyCandidate(input,normal,runtime) {
  const g=input.observation,choice=g?.pendingReferenceChoice;
  if(choice?.kind!=='ATTACK_DEFERRED_COPY_CHOICE'||choice.scope!=='publicCopy'||choice.stage!=='pick')return normal;
  if(Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==choice.playerId&&p.hand?.length))return normal;
  const target=g.players.find(p=>p.id!==choice.playerId)?.active;
  if(!target)return normal;
  const rank=hit=>hit?.exact&&Number.isFinite(hit.damage)?[Number(hit.win===true),Number.isInteger(hit.prizes)?hit.prizes:0,Math.min(hit.damage,Math.max(0,target.hp-(target.damage||0)))]:null;
  const better=(a,b)=>a[0]>b[0]||a[0]===b[0]&&(a[1]>b[1]||a[1]===b[1]&&a[2]>b[2]);
  let best=normal,score=rank(runtime.previewAIPublicCopy(g,choice.playerId,normal));
  for(const a of input.legalActions.slice(0,32)){
    if(a===normal||a.type!=='resolve_reference_choice')continue;
    const next=rank(runtime.previewAIPublicCopy(g,choice.playerId,a));
    if(next&&(score?better(next,score):next[0]===1)){best=a;score=next;}
  }
  return best;
}
// Re-evaluate a paid or free retreat against other legal retreat targets.
// All transitions are public deterministic previews; no guessed card draws.
// Only override when the alternative preserves immediate damage/prizes and
// improves the estimated exchange after accounting for the payment.
function chooseRetreatExchange(input,normal,runtime){
  const g=input.observation,actor=g?.turnPlayer;
  if(normal?.type!=='retreat'||!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const evaluate=a=>{
    if(!Array.isArray(a.energyIds))return null;
    const state=runtime.previewAITransition(g,actor,a,{tactical:true});
    if(!state)return null;
    const moves=runtime.previewAIOptions(state,actor,{attacks:8,preparations:0,publicEnergyMove:true});
    if(!moves?.moves?.length)return null;
    let best=null;
    for(const move of moves.moves){
      const hit=runtime.previewAIAttack(state,actor,move,opts);
      if(!hit.exact||!Number.isFinite(hit.damage))return null;
      const ko=hit.damage>=hp(enemy.active);
      const damage=Math.min(hp(enemy.active),hit.damage);
      const prizes=ko?(hit.prizes||0):0;
      const score=hit.win?10000:publicExchange(state,actor,hit,runtime,{probes:5,terminalThreats:true})-12*a.energyIds.length;
      const row={score,damage,prizes,win:hit.win===true};
      if(!best||row.score>best.score)best=row;
    }
    return best;
  };
  const base=evaluate(normal);
  if(!base||base.win)return normal;
  let choice=normal,best=base;
  // At most five distinct targets and two payment choices per target.
  const counts=new Map();
  for(const a of input.legalActions){
    if(a.type!=='retreat'||a===normal)continue;
    const key=a.benchInstanceId;
    if(!key||(!counts.has(key)&&counts.size>=5)||(counts.get(key)||0)>=2)continue;
    counts.set(key,(counts.get(key)||0)+1);
    const row=evaluate(a);
    if(!row)continue;
    if(row.win||row.prizes>=base.prizes&&row.damage>=base.damage&&row.score>best.score+20){
      best=row;choice=a;
      if(row.win)break;
    }
  }
  return choice;
}
// A legal self-attachment-and-draw ability does not spend the normal
// attachment. Preserve that option before consuming its compatible energy.
function chooseSelfAttachDrawOrder(input,normal,runtime){
  const {observation:g,legalActions}=input,actor=g?.turnPlayer;
  if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    normal?.type!=='attach_energy'||!legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active||own.normalEnergyAttached||own.deckCount<3)return normal;
  const energy=own.hand[normal.cardIndex],target=normal.target==='active'?own.active:own.bench[normal.target];
  if(!energy||energy.kind!=='energy'||!energy.energyType||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY'||!target)return normal;
  const candidates=legalActions.filter(a=>{
    if(a.type!=='use_ability'||a.referenceTrainerCoinStart||a.selections?.energy?.length!==1||a.selections.energy[0]!==id(energy))return false;
    const plan=effectPlan(own,a,runtime);
    return plan?.mechanic==='ABILITY_ATTACH_SELF_DRAW'&&plan.type===energy.energyType&&
      plan.amount===1&&plan.commands?.length===2&&plan.commands.includes('ATTACH_ENERGY')&&plan.commands.includes('DRAW');
  });
  const sameTarget=candidates.find(a=>a.sourceInstanceId===id(target));
  if(sameTarget)return sameTarget;
  if(!candidates.length||g.turnNumber>4||own.prizes<=2||enemy.prizes<=2||legalActions.some(a=>a.type==='attack_turn'))return normal;
  // Different target: do not sacrifice an available attack or develop at the
  // expense of a known evolution line. Never preview a hidden draw.
  const after=runtime.previewAITransition(g,actor,normal,{tactical:true});
  if(!after||runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.length)return normal;
  if(own.hand.some(c=>c.kind==='pokemon'&&c.evolvesFrom===(target.species||target.name)))return normal;
  return candidates.find(a=>a.sourceInstanceId===id(own.active))||normal;
}


// Experimental common turn comparison (#414). Only deterministic public
// transitions are scored; unknown draw, random and unmodeled effects remain
// unresolved rather than being assigned a fabricated result. This is a
// bounded public-board estimate, not a prediction of the opponent's hand.
function analyzeCommonTurnPlans(input,normal,runtime,{nodeBudget=16,maxDepth=2,developmentRevision=false}={}){
 const g=input.observation, actor=g?.turnPlayer, legal=input.legalActions||[];
 const key=a=>JSON.stringify(a);
 const fail=reason=>({choice:normal,reason,plans:[],unresolved:[],nodes:0});
 if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||
    Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return fail('not a public free-action position');
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||!legal.some(a=>a.type==='end_turn'))return fail('no legal voluntary pass');
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const allowed=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability','play_stadium','attach_tool']);
 const compare=(a,b)=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]-b[i];}return 0;};
 const simple=(state,who,action)=>{
  const p=state.players.find(x=>x.id===who);
  if(action.toolAttackId||action.evolutionAttackId)return false;
  const move=runtime.record(p.active)?.attacks?.[action.attackIndex];
  return move?.plan?.mechanic==='VANILLA_DAMAGE';
 };
 const clean=(state,who)=>({...state,players:state.players.map(p=>p.id===who?p:{...p,hand:[]})});
 const direct=(state,who,move)=>runtime.previewAIAttack(clean(state,who),who,move,opts);
 const power=(p,c)=>attackPotential(c,[],p.strategyDeckProfile?.energy||{},runtime.energyUnits(c));
 const prepValue=p=>Math.max(0,...field(p).map(c=>{
   const ev=p.hand.filter(x=>x.kind==='pokemon'&&x.evolvesFrom===(c.species||c.name))
      .map(x=>power(p,{...x,energyCards:c.energyCards||[]}));
   return Math.max(power(p,c),...ev);
 }));
 // Experimental revision: value independent reserves and completed evolution
 // stages rather than treating every card below the strongest attacker as waste.
 // Own visible hand and field only; no future draws or opponent private data.
 const developmentValue=p=>{
  if(!developmentRevision)return prepValue(p);
  const roster=field(p),lines=new Map();
  const values=roster.map(c=>{
   const line=c.species||c.name||'unknown',known=p.hand.filter(x=>x.kind==='pokemon'&&x.evolvesFrom===line);
   const ready=Math.max(0,power(p,c),...known.map(x=>power(p,{...x,energyCards:c.energyCards||[]})));
   const survival=Math.max(0,Math.min(1,hp(c)/Math.max(1,c.hp||1)));
   const advanced=c.evolvesFrom?8+Math.min(8,hp(c)/40):0;
   const route=known.length?Math.min(10,ready*0.12):0;
   return {line,value:ready*(0.6+0.4*survival)+advanced+route};
  }).sort((a,b)=>b.value-a.value);
  let score=0;
  for(const [i,x] of values.slice(0,3).entries()){
   const duplicates=lines.get(x.line)||0;
   lines.set(x.line,duplicates+1);
   score+=x.value*[1,0.35,0.12][i]*(duplicates?0.5:1);
  }
  // A crowded bench has a real opportunity cost. Do not reward every basic.
  return Math.max(0,score-8*Math.max(0,p.bench.length-3));
 };
 const results=[],unresolved=[];let nodes=0;
 const uncertain=(path,why)=>{unresolved.push({path:path.map(a=>a.type),first:path[0],why});};
 const end=legal.find(a=>a.type==='end_turn');
 // An exact terminal attack outranks every preparation or pass, even if its
 // nonterminal effects are not modeled by this experimental comparator.
 for(const a of legal.filter(a=>a.type==='attack_turn')){
  const hit=direct(g,actor,a);
  if(hit.exact&&hit.win===true)return {choice:a,reason:'proven immediate win',plans:[{first:a,path:[a.type],win:true}],unresolved,nodes};
 }
 function nextReady(state){
  const side=state.players.find(p=>p.id===actor);
  if(!side.active)return {ready:0,damage:0,development:0,returnCost:0,rawDamage:0};
  const future=clean(futureTurn(state,actor,1),actor);
  let best={ready:0,damage:0,development:developmentValue(side),returnCost:0,rawDamage:0};
  const examine=(s,payment=0)=>{
   const developed=s.players.find(p=>p.id===actor);
   for(const a of runtime.previewAIOptions(s,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
    const hit=direct(s,actor,a);
    if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;
    // Experimental opportunity cost, expressed in damage-equivalent units.
    // Do not value a paid return as if it were free.
    const damage=Math.max(0,hit.damage-30*payment);
    const value={ready:Number(damage>0),damage,development:developmentValue(developed),returnCost:payment,rawDamage:hit.damage};
    if(compare([value.ready,value.damage,value.development,-payment],[best.ready,best.damage,best.development,-best.returnCost])>0)best=value;
   }
  };
  examine(future);
  // Consider next-turn return routes only after a canonical legal preview.
  if(developmentRevision&&typeof runtime.pokemonActions==='function'){
   const reset={...future,retreatUsed:false};
   const actions=runtime.pokemonActions(reset,actor,id(side.active))
    .filter(x=>x.kind==='retreat'&&x.action?.type==='retreat'&&Array.isArray(x.action.energyIds))
    .slice(0,5);
   for(const option of actions){
    const a=option.action,paid=a.energyIds,available=side.active.energyCards||[];
    if(new Set(paid).size!==paid.length||paid.some(e=>!available.some(c=>id(c)===e)))continue;
    const switched=runtime.previewAITransition(reset,actor,a,{tactical:true});
    if(!switched)continue;
    const p=switched.players.find(x=>x.id===actor);
    if(id(p?.active)!==a.benchInstanceId)continue;
    // Confirm all payment cards left the field before crediting the attack.
    if(paid.some(e=>field(p).some(c=>(c.energyCards||[]).some(x=>id(x)===e))))continue;
    examine(switched,paid.length);
   }
  }
  return best;
 }
 function assess(state,path,attack){
  const p=state.players.find(x=>x.id===actor),o=state.players.find(x=>x.id!==actor);
  if(!p?.active||!o?.active){uncertain(path,'unresolved terminal or promotion');return;}
  const hit=attack?direct(state,actor,attack):{damage:0,exact:true};
  if(hit.exact&&hit.win===true){results.push({first:path[0],path:path.map(a=>a.type),win:true,vector:[1,0,0,0,0,0,0,0,0],metrics:{win:true}});return;}
  if(attack&&(!hit.exact||!Number.isFinite(hit.damage)||!simple(state,actor,attack))){uncertain(path,'attack has unmodeled effects');return;}
  const ko=hit.damage>=hp(o.active);
  const gained=ko?(hit.prizes??prizes(o.active)):0;
  const promotions=ko?o.bench:[null];
  if(!promotions.length){uncertain(path,'terminal outcome not proved');return;}
  const usedHand=Math.max(0,own.hand.length-p.hand.length);
  const usedBench=Math.max(0,p.bench.length-own.bench.length);
  const paidRetreat=path.reduce((n,a)=>n+(a.type==='retreat'?(a.energyIds?.length||0):0),0);
  const spentSupporter=path.some(a=>a.type==='play_supporter')?1:0;
  const cost=usedHand+usedBench+paidRetreat+spentSupporter;
  let worst=null;
  for(const promotion of promotions){
   const after=afterDamage(state,actor,hit,promotion);
   const reply=clean(futureTurn(after,o.id,1),o.id);
   const attackOptions=runtime.previewAIOptions(reply,o.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
   // A public pass is a possible reply. Compare it with all visible attacks.
   const replies=[{damage:0,exact:true}];
   for(const a of attackOptions){
    const h=direct(reply,o.id,a);
    if(!h.exact||!Number.isFinite(h.damage)||(!h.win&&!simple(reply,o.id,a))){uncertain(path,'opponent reply has unmodeled effects');return;}
    replies.push(h);
   }
   for(const h of replies){
    const target=after.players.find(x=>x.id===actor).active;
    const lost=h.damage>=hp(target);
    const lostPrizes=lost?(h.prizes??prizes(target)):0;
    const terminal=h.win===true||(lost&&(!p.bench.length||lostPrizes>=o.prizes));
    const lostEnergy=lost?(target.energyCards||[]).length:0;
    const lostDevelopment=lost?power(p,target):0;
    const reserves=lost?p.bench:[null];
    let recovery={ready:0,damage:0,development:0};
    if(!terminal){
     for(const reserve of reserves){
      const following=afterDamage(reply,o.id,h,reserve);
      // Restore only the actor's own previously known hand. Opponent
      // placeholders and all private future draws remain unavailable.
      const known={...following,players:following.players.map(x=>x.id===actor?{...x,hand:p.hand,handCount:p.hand.length}: {...x,hand:[]})};
      const value=nextReady(known);
      if(compare([value.ready,value.damage,value.development],[recovery.ready,recovery.damage,recovery.development])>0)recovery=value;
     }
    }
    const vector=[0,terminal?-1:0,gained-lostPrizes,-lostPrizes,-lostEnergy,-lostDevelopment,
     recovery.ready,recovery.damage,recovery.development,Math.min(hp(o.active),hit.damage),-cost];
    const metrics={win:false,publicReplyLoss:terminal,prizesGained:gained,prizesLost:lostPrizes,lostEnergy,lostDevelopment,
     nextReady:recovery.ready,nextDamage:recovery.damage,nextRawDamage:recovery.rawDamage??recovery.damage,nextReturnCost:recovery.returnCost??0,development:recovery.development,damage:hit.damage,usedHand,usedBench,paidRetreat,spentSupporter};
    if(!worst||compare(vector,worst.vector)<0)worst={vector,metrics};
   }
  }
  if(worst)results.push({first:path[0],path:path.map(a=>a.type),win:false,...worst});
 }
 function explore(state,actions,path,depth){
  const root=depth===0;
  assess(state,[...path,end],null);
  const optsHere=root?{moves:actions.filter(a=>a.type==='attack_turn'),next:actions}:runtime.previewAIOptions(state,actor,{attacks:8,preparations:16,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true});
  for(const a of optsHere.moves)assess(state,[...path,a],a);
  if(depth>=maxDepth||nodes>=nodeBudget||results.some(x=>x.win))return;
  const p=state.players.find(x=>x.id===actor),o=state.players.find(x=>x.id!==actor),strat=strategyFor(state,p,o);
  const ranked=optsHere.next.filter(a=>allowed.has(a.type)&&!a.referenceTrainerCoinStart)
   .map((action,index)=>({action,index,score:preparationRank(state,p,o,action,strat,runtime)}))
   .sort((a,b)=>b.score-a.score||a.index-b.index);
  const unique=new Map();
  for(const x of ranked){
   const a=x.action,e=a.type==='attach_energy'?p.hand[a.cardIndex]:null;
   const k=e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'?JSON.stringify([a.type,a.target,e.energyType]):key(a);
   if(!unique.has(k))unique.set(k,x);
  }
  const first=diverseTreeBranches([...unique.values()],root?8:4);
  if(root&&allowed.has(normal?.type)&&!first.some(a=>key(a)===key(normal)))first.unshift(normal);
  // Probe each selected root before deeper routes, so an early branch cannot
  // consume the whole search budget before pass/attack/preparation compete.
  const children=[];
  for(const a of first){
   if(nodes>=nodeBudget)break;
   nodes++;
   const next=runtime.previewAITransition(state,actor,a,{tactical:true});
   if(!next){uncertain([...path,a],'transition unavailable or private');continue;}
   children.push({next,a});
   assess(next,[...path,a,end],null);
   const options=runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true});
   for(const m of options.moves)assess(next,[...path,a,m],m);
  }
  for(const {next,a} of children){
   if(nodes>=nodeBudget||results.some(x=>x.win))break;
   if(depth+1<maxDepth)explore(next,[],[...path,a],depth+1);
  }
 }
 explore(g,legal,[],0);
 const best=results.slice().sort((a,b)=>compare(b.vector,a.vector))[0];
 const old=results.filter(x=>key(x.first)===key(normal)).sort((a,b)=>compare(b.vector,a.vector))[0];
 const unresolvedOld=unresolved.some(x=>key(x.first)===key(normal));
 if(best?.win)return {choice:best.first,reason:'proven winning route',plans:results,unresolved,nodes};
 // Do not replace an old opaque effect or a partly evaluated route by
 // pretending that its known lower bound is its complete value.
 if(!old||unresolvedOld)return {choice:normal,reason:'old route unresolved',plans:results,unresolved,nodes};
 // A supporter can trade its once-per-turn use for future resources that
 // deterministic public previews cannot fully price. A resource-cost tie
 // alone is insufficient evidence for skipping a supporter or evolution.
 if(developmentRevision&&best&&['evolve','play_supporter'].includes(normal?.type)&&
    best.vector.slice(0,-1).every((v,i)=>v===old.vector[i])&&compare(best.vector,old.vector)>0)
  return {choice:normal,reason:'future preparation value unresolved at resource-only tie',plans:results,unresolved,nodes};
 const changed=best&&compare(best.vector,old.vector)>0;
 return {choice:changed?best.first:normal,reason:changed?'better public reply / continuation / resource route':'no proved public-route improvement',plans:results,unresolved,nodes};
}

function chooseLegacyTacticalCandidate(input) {
  // Proven deterministic winning copy attacks outrank further preparation.
  try{
    const g=input.observation,runtime=require('./pokeca_reference_effect_runtime');
    if(!g.pendingReferenceChoice&&!g.pendingPrizeSelection){
      const win=input.legalActions.find(a=>a.type==='attack_turn'&&runtime.previewAIPublicCopyWin(g,g.turnPlayer,a));
      if(win)return win;
    }
  }catch(_){/* preserve existing legal policy */}
  try{const runtime=require('./pokeca_reference_effect_runtime');const route=chooseRepeatedEnergyLookahead(input,runtime);if(route)return route;}catch(_){/* retain existing policy */}
  try{input=filterRepeatedEnergyMoves(input,require('./pokeca_reference_effect_runtime'));}catch(_){/* fail open to canonical legal choices */}
  const normal=chooseStrategicCandidate(input);
  if(input.observation?.pendingReferenceChoice){
    try{return choosePublicCopyCandidate(input,normal,require('./pokeca_reference_effect_runtime'));}catch(_){return normal;}
  }
  try{
    const runtime=require('./pokeca_reference_effect_runtime');
    // Choose among genuinely useful routing candidates instead of the first
    // legal attachment target. Preserve non-routing decisions for tree search.
    if(repeatedEnergyMoveGain(input.observation.players.find(p=>p.id===input.observation.turnPlayer),normal,runtime)>0){
      const own=input.observation.players.find(p=>p.id===input.observation.turnPlayer);
      const routes=input.legalActions.map(a=>({a,gain:repeatedEnergyMoveGain(own,a,runtime)}))
        .filter(x=>x.gain>0.001).sort((a,b)=>b.gain-a.gain);
      if(routes.length)return routes[0].a;
    }
    const ordered=chooseSelfAttachDrawOrder(input,normal,runtime);
    if(ordered!==normal)return ordered;
    const retreat=chooseRetreatExchange(input,normal,runtime);
    if(retreat!==normal)return retreat;
    const payment=chooseFieldEnergyAttack(input,normal,runtime);
    if(payment!==normal)return payment;
    const recovered=chooseEnergyMoveRetreat(input,normal,runtime);
    if(recovered!==normal)return recovered;
    const early=chooseEarlyPreparationCandidate(input,normal,runtime);
    if(early!==normal)return early;
    const development=chooseDevelopmentRoute(input,normal,runtime);
    return development!==normal?development:chooseTreeCandidate(input,normal,runtime);
  }catch{return normal;}
}

// Candidate branch only. Keep the previous full policy as a fallback and
// expose the comparison report for tests; do not change mandatory choices.
function chooseTacticalCandidate(input){
 const normal=chooseLegacyTacticalCandidate(input);
 try{return analyzeCommonTurnPlans(input,normal,require('./pokeca_reference_effect_runtime')).choice;}
 catch(_){return normal;}
}
module.exports = { analyzeCommonTurnPlans, chooseLegacyTacticalCandidate, deckProfile, strategyFor, attackPotential, knownEvolutionAttachmentGain, preparationRank, publicExchange, choosePublicReplacement,
  chooseStrategicCandidate, chooseTacticalCandidate, choosePublicCopyCandidate, developmentContext, developmentBonus, reserveBeforeAttack, chooseBenchSearchOrder, chooseEnergyMoveRetreat, chooseTreeCandidate, repeatedEnergyMoveGain, filterRepeatedEnergyMoves, chooseRepeatedEnergyLookahead, diverseTreeBranches, chooseEarlyPreparationCandidate, visibleDevelopmentValue, chooseDevelopmentRoute, chooseRetreatExchange, projectAttackEnergy, afterDamage, chooseFieldEnergyAttack };
