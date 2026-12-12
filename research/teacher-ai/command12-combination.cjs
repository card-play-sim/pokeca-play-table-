'use strict';

function purposeOfPlan(plan) {
  const commands = plan?.commands || [];
  if (commands.includes('MOVE_DAMAGE_COUNTERS')) return 'counter_transfer';
  if (commands.includes('SEARCH_DECK') && commands.includes('ADD_TO_HAND')) return 'find_resources';
  if (commands.includes('ATTACH_ENERGY') || commands.includes('MOVE_ENERGY')) return 'energy_support';
  if (plan?.mechanic === 'BOSS') return 'opponent_switch';
  if (commands.includes('HEAL_DAMAGE')) return 'defense';
  return null;
}

function counterPreparation(input, selected, runtime, expired, rankRoute) {
  const {observation:g, legalActions} = input;
  if (!['end_turn','attach_energy','bench_basic'].includes(selected?.type) ||
      !legalActions.includes(selected) || expired() || g.pendingReferenceChoice ||
      g.pendingPrizeSelection || legalActions.some(a => a.type === 'attack_turn')) return null;
  const ours = g.players.find(side => side.id === g.turnPlayer);
  const theirs = g.players.find(side => side.id !== g.turnPlayer);
  if (!ours?.active || !theirs?.active || ours.prizes <= 1 || theirs.prizes <= 1) return null;
  if (selected.type === 'attach_energy') {
    const prepared = runtime.previewAITransition(g, ours.id, selected, {tactical:true});
    if (!prepared || expired() || runtime.previewAIOptions(prepared, ours.id, {attacks:4,preparations:0}).moves.length) return null;
  }

  const deadline = performance.now() + 50;
  const done = () => expired() || performance.now() >= deadline;
  function inspect(state, menu) {
    const own = state.players.find(p => p.id === ours.id);
    const enemy = state.players.find(p => p.id !== ours.id);
    const roster = [own.active, ...own.bench];
    const opposing = [enemy.active, ...enemy.bench];
    let best = null;
    for (const move of menu) {
      if (done()) return null;
      if (move.type !== 'use_ability') continue;
      const holder = roster.find(card => (card?.id || card?.cardId) === move.sourceInstanceId);
      if (!holder) continue;
      const plan = runtime.record(holder)?.abilities.find(a => a.effectId === move.abilityId)?.plan;
      if (purposeOfPlan(plan) !== 'counter_transfer') continue;
      const after = runtime.previewAITransition(state, ours.id, move, {tactical:true});
      if (!after) continue;
      const friendly = after.players.find(p => p.id === ours.id);
      const rival = after.players.find(p => p.id !== ours.id);
      const ownReduction = roster.reduce((sum, card, i) =>
        sum + ((card?.damage || 0) - ([friendly.active,...friendly.bench][i]?.damage || 0)), 0);
      const rivalIncrease = opposing.reduce((sum, card, i) =>
        sum + (([rival.active,...rival.bench][i]?.damage || 0) - (card?.damage || 0)), 0);
      if (ownReduction < 20 || rivalIncrease !== ownReduction) continue;
      if (!best || ownReduction > best.counters) best = {action:move, counters:ownReduction};
    }
    return best;
  }
  const now = inspect(g, legalActions);
  if (now && !done()) return {...now, depth:1};
  if (selected.type !== 'attach_energy' || done()) return null;
  const normalRank = rankRoute(g, ours, theirs, selected);
  let best = null;
  const attachments = legalActions.filter(a => a.type === 'attach_energy' && a.cardIndex === selected.cardIndex);
  for (const a of attachments) {
    if (done()) return null;
    const rank = rankRoute(g, ours, theirs, a);
    if (rank < normalRank) continue;
    const next = runtime.previewAITransition(g, ours.id, a, {tactical:true});
    if (!next) continue;
    const transfers = runtime.previewAICounterTransferMoves(next, ours.id, 6);
    const candidate = inspect(next, transfers);
    if (candidate && (!best || candidate.counters > best.counters)) {
      best = {action:a, followup:candidate.action, counters:candidate.counters, depth:2};
    }
  }
  return !done() && best?.action !== selected ? best : null;
}
module.exports = {purposeOfPlan,counterPreparation};
