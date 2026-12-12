'use strict';
const {routeRankBonus} = require('./command10-route-rank.cjs');
const {modelKey} = require('./command11-learn.cjs');
const {planRoleContext,disruptionValue} = require('./command10-purpose.cjs');
const {learnedPreparation} = require('./command12-learned.cjs');
const {purposeOfPlan,counterPreparation} = require('./command12-combination.cjs');

function developAttacker(input, selected, runtime, expired, margin, rankRoute = routeRankBonus) {
  const {observation, legalActions} = input;
  if (selected?.type !== 'attach_energy' || !legalActions.includes(selected) ||
      observation.pendingReferenceChoice || observation.pendingPrizeSelection ||
      legalActions.some(action => action.type === 'attack_turn') || expired()) return selected;
  const own = observation.players.find(p => p.id === observation.turnPlayer);
  const rival = observation.players.find(p => p !== own);
  if (own?.prizes <= 1 || rival?.prizes <= 1) return selected;
  const after = runtime.previewAITransition(observation, own.id, selected, {tactical:true});
  if (!after || expired() || runtime.previewAIOptions(after, own.id, {attacks:8, preparations:0}).moves.length) {
    return selected;
  }
  let best = selected;
  let score = rankRoute(observation, own, rival, selected) + margin;
  for (const action of legalActions) {
    if (expired()) return selected;
    if (action.type !== 'attach_energy' || action.cardIndex !== selected.cardIndex ||
        action.target === selected.target) continue;
    const rank = rankRoute(observation, own, rival, action);
    if (rank > score && rank >= margin) {
      score = rank;
      best = action;
    }
  }
  if (best === selected || expired()) return selected;
  const revised = runtime.previewAITransition(observation, own.id, best, {tactical:true});
  return revised && !expired() ? best : selected;
}

// This candidate is loaded only by the research harness. The v259 policy
// still owns the first decision, including its terminal handling.
function predecessorInformation(input, selected, runtime, expired) {
  const {observation, legalActions} = input;
  if (selected?.type !== 'evolve' || expired() || observation.pendingReferenceChoice ||
      observation.pendingPrizeSelection || !legalActions.includes(selected)) return selected;

  const own = observation.players.find(p => p.id === observation.turnPlayer);
  if (own.deckCount < 5 || own.hand.length > 7) return selected;
  const predecessor = [own.active, ...own.bench].find(card =>
    (card?.id || card?.cardId) === selected.targetInstanceId);
  if (!predecessor) return selected;

  const abilities = runtime.record(predecessor)?.abilities || [];
  for (const action of legalActions) {
    if (action.type !== 'use_ability' || action.sourceInstanceId !== selected.targetInstanceId ||
        action.referenceTrainerCoinStart || Object.keys(action.selections || {}).length) continue;
    const plan = abilities.find(ability => ability.effectId === action.abilityId)?.plan;
    if (!plan || plan.selfKnockout) continue;
    const commands = plan.commands?.join(',');
    const draw = commands === 'DRAW';
    const amount = draw && (plan.mechanic === 'ABILITY_DRAW_CARDS' ? plan.amount :
      plan.mechanic === 'HAND_LIMIT_DRAW_ABILITY' ? plan.limit - own.hand.length :
      plan.mechanic === 'DASH' ? 2 : 0);
    const chooseTop = plan.mechanic === 'RECON' && commands === 'SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK';
    if (chooseTop || (Number.isInteger(amount) && amount > 0 && own.deckCount - amount >= 3)) {
      return action;
    }
  }
  return selected;
}

function instrumentStrategy(source) {
  function replace(before, after) {
    if (source.split(before).length !== 2) throw new Error('Unexpected v259 boundary: ' + before);
    source = source.replace(before, () => after);
  }
  const choose = 'function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate})';
  const horizon = require('node:fs').readFileSync(require('node:path').join(__dirname,'command10-horizon.insert.cjs'),'utf8');
  const learner = "const features=['continuation','immediate','counter','survival','position','resources'];\n" +
    [modelKey,planRoleContext,disruptionValue,learnedPreparation,purposeOfPlan,counterPreparation].map(fn=>fn.toString()).join('\n');
  replace(choose, horizon + '\n' + learner + '\n' + routeRankBonus.toString() + '\n' + developAttacker.toString() + '\n' + predecessorInformation.toString() + '\n' +
    'function chooseTeacherProV259(input,{expired,evaluate,onProgress,onEvaluate,onSearch})');

  // Keep search execution separate from whether its result was selected.
  replace('onProgress=()=>{},onEvaluate=null\n}={}){',
    'onProgress=()=>{},onEvaluate=null,onSearch=()=>{}\n}={}){');
  const gate = `g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return normal;
  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  if(!own?.active||!enemy?.active)return normal;`;
  const treeStart = source.indexOf('function chooseTreeCandidate(');
  const treeEnd = source.indexOf('const opts={evaluateKnockout:true,publicEnergyMove:true};',treeStart);
  if (treeStart < 0 || treeEnd < 0) throw new Error('Missing tree eligibility guard');
  const guard = source.slice(treeStart,treeEnd);
  replace(guard, guard.replace(gate, gate
    .replace('))return normal;',")){onSearch('ineligible_observation');return normal;}")
    .replace('if(!own?.active||!enemy?.active)return normal;',
      "if(!own?.active||!enemy?.active){onSearch('missing_active');return normal;}")));
  replace('if(original&&(!original.exact||!Number.isFinite(original.damage)))return normal;',
    "if(original&&(!original.exact||!Number.isFinite(original.damage))){onSearch('unresolved_incumbent_attack');return normal;}");
  replace('const root=make(g,null,0,0);', "const root=make(g,null,0,0);\n  onSearch(root.untried.length?'tree_root':'no_previewable_root_candidate');");
  replace('const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});',
    "const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});\n    onSearch(state?'preview_completed':'preview_unavailable');");
  replace('if(onEvaluate&&bestLeaf.first)onEvaluate(bestLeaf.first,bestLeaf.score,bestLeaf.state,bestLeaf.depth);',
    "if(bestLeaf.first){onSearch('route_evaluated');if(onEvaluate)onEvaluate(bestLeaf.first,bestLeaf.score,bestLeaf.state,bestLeaf.depth);}");
  replace("onProgress(normal,{reason:'public_strategy',transitions:0,depth:0});\n  if(expired())return normal;",
    "onProgress(normal,{reason:'public_strategy',transitions:0,depth:0});\n  if(expired()){onSearch('budget_before_tree');return normal;}");
  replace("onProgress(information,{reason:'free_information_before_spending',transitions:0,depth:0});",
    "onSearch('free_information_first');\n    onProgress(information,{reason:'free_information_before_spending',transitions:0,depth:0});");
  const last = 'return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});\n}';
  replace(last, `return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate,onSearch});
}

function chooseTeacherProCandidate(input,options){
  const {onSearch=()=>{},onProgress,expired,order=false,developmentMargin=0,learning=null,combo=false,step}=options;
  let lastReason;
  const selected=chooseTeacherProV259(input,{...options,onSearch,onProgress:(action,receipt)=>{
    lastReason=receipt.reason;
    onProgress(action,receipt);
  }});
  if(combo&&lastReason==='public_strategy'){
    const runtime=require('./pokeca_reference_effect_runtime');
    const match=counterPreparation(input,selected,runtime,expired,routeRankBonus);
    if(match){
      onProgress(match.action,{reason:'visible_counter_transfer_route',depth:match.depth,
        counters:match.counters,followup:match.followup});
      return match.action;
    }
  }
  if(learning&&lastReason==='public_strategy'){
    const runtime=require('./pokeca_reference_effect_runtime');
    const match=learnedPreparation(input,selected,runtime,options.evaluate,expired,learning,step);
    if(match){
      onProgress(match.route.action,{reason:'contextual_preparation',depth:match.route.depth,context:match.context,
        before:match.base.features,after:match.route.features});
      return match.route.action;
    }
  }
  if(!order&&!developmentMargin)return selected;
  if(developmentMargin&&lastReason==='public_strategy'){
    const runtime=require('./pokeca_reference_effect_runtime');
    const action=developAttacker(input,selected,runtime,expired,developmentMargin);
    if(action!==selected){
      onProgress(action,{reason:'known_attacker_development',transitions:2,depth:1});
      return action;
    }
  }
  if(!order||developmentMargin&&lastReason!=='public_strategy')return selected;
  const runtime=require('./pokeca_reference_effect_runtime');
  const action=predecessorInformation(input,selected,runtime,expired);
  if(action!==selected)onProgress(action,{reason:'predecessor_information',transitions:0,depth:0});
  return action;
}`);
  return source;
}

module.exports = {instrumentStrategy, predecessorInformation, developAttacker};
