'use strict';
const Adapter=require('./pokeca_mobile_adapter');
const clone=x=>JSON.parse(JSON.stringify(x));
const idOf=c=>c?.id || c?.cardId;
const unrevealedRequests=new WeakMap();
function getLegalActions(game,playerId,{maxCandidates=2000}={}){
 if(!Number.isInteger(maxCandidates)||maxCandidates<1)throw Error('maxCandidates must be positive');
 const p=game.players.find(p=>p.id===playerId),actions=[],seen=new Set();let truncated=false;
 if(!p)return {actions,complete:false,truncated:false,coverage:'implemented actions only'};
 // No actions may be proposed for a player whose turn has not started or a finished game.
 if(game.status!=='active'||(game.turnPlayer!==playerId&&game.pendingPrizeSelection?.playerId!==playerId&&game.pendingReferenceChoice?.playerId!==playerId))return {actions,complete:false,truncated:false,coverage:'implemented actions only',playerId};
 const add=(action,requests=[])=>{
  const serialized=JSON.stringify(action);
  if(seen.has(serialized))return;
  seen.add(serialized);
  if(actions.length>=maxCandidates){truncated=true;return;}
  if(!Adapter.accepts(game,playerId,action))return;
  const selection=clone(action),hidden=new Set();
  for(const request of requests)if(request.hiddenUntilActivation||
    request.dependencies?.some(dep=>hidden.has(dep.key)))hidden.add(request.key);
  if(hidden.size)unrevealedRequests.set(selection,hidden);
  actions.push(selection);
 };
 if(game.pendingPrizeSelection){
  if(game.pendingPrizeSelection.playerId===playerId){
   const count=game.pendingPrizeSelection.count;
   const slots=(p.prizeSlots||[]).map((id,i)=>id?i:null).filter(i=>i!==null);
   const choose=(start,picked)=>{if(picked.length===count){add({type:'take_prizes',slots:picked});return;}for(let i=start;i<slots.length;i++)choose(i+1,[...picked,slots[i]]);};
   choose(0,[]);
  }
  return {actions,complete:false,truncated,coverage:'pending prize selection',playerId};
 }
 if(game.referenceEffectValidation&&game.pendingReferenceChoice){for(const value of game.pendingReferenceChoice.playerId===playerId?game.pendingReferenceChoice.options:[])add(require('./pokeca_reference_effect_runtime').referenceChoiceAction(game.pendingReferenceChoice,value));return {actions,complete:false,truncated,coverage:'pending reference choice',playerId};}
 const publicBench=new Set(game.players.flatMap(side=>side.bench.map(idOf)));
 const ownField=[p.active,...p.bench].filter(Boolean);
 const ownTargets=new Set(ownField.map(idOf));
 const ownEnergy=new Set(ownField.flatMap(card=>(card.energyCards||[]).map(idOf)));

 for(const card of p.hand){
  for(const option of Adapter.handOptions(game,playerId,idOf(card))){
   const action=option.action;
   if(option.ok)add(action,option.requests);
   const [request]=option.requests||[];
   // Add a bounded set of visible hand-cost alternatives without inspecting
   // or reordering the private search result. The original action is first.
   if(game.referenceEffectValidation&&option.ok&&action.type==='play_item'&&
      require('./pokeca_reference_effect_runtime').record(card)?.mainPlan?.mechanic==='ULTRA_BALL'&&
      option.requests?.length===2&&request.key==='discard'&&request.min===2&&request.max===2&&
      !request.hiddenUntilActivation&&!request.dependencies?.length&&
      option.requests[1].key==='cards'&&option.requests[1].hiddenUntilActivation&&
      !option.requests[1].dependencies?.length&&request.candidates.every(c=>p.hand.some(h=>idOf(h)===idOf(c)))){
     const own={...p,hand:p.hand.map(c=>{
       const r=require('./pokeca_reference_effect_runtime').record(c);
       return r?.category==='pokemon'?{...c,...r.facts}:c;
     })};
     const cost=require('./pokeca_ai_strategy').handDiscardCost;
     const candidates=request.candidates.map(idOf),pairs=[];
     for(let i=0;i<candidates.length;i++)for(let j=i+1;j<candidates.length;j++){
       const discard=[candidates[i],candidates[j]];
       pairs.push({discard,cost:cost(own,idOf(card),discard)});
     }
     pairs.sort((a,b)=>a.cost-b.cost||JSON.stringify(a.discard).localeCompare(JSON.stringify(b.discard)));
     for(const pair of pairs.slice(0,6)){
       if(truncated)break;
       add({...action,selections:{...action.selections,discard:pair.discard}},option.requests);
     }
   }
   // Enumerate only directly visible targets. Leave the existing first action
   // and all private search/composite selections with the regular gateway.
   if(game.referenceEffectValidation&&['play_supporter','play_item'].includes(action.type)&&
      option.requests?.length===1&&request.key==='bench'&&request.min===1&&request.max===1&&
      request.candidates.every(c=>publicBench.has(idOf(c)))){
    for(const card of request.candidates){
     add({...action,selections:{...action.selections,bench:[idOf(card)]}});
    }
   }

   const destination=option.requests?.find(r=>r.key==='attachTo');
   const source=option.requests?.find(r=>r.key==='energy');
   if(game.referenceEffectValidation&&action.type==='play_item'&&option.requests?.length===2&&
      source?.min===1&&source.max===1&&destination?.min===1&&destination.max===1&&
      !source.hiddenUntilActivation&&!destination.hiddenUntilActivation&&
      source.candidates.every(c=>ownEnergy.has(idOf(c)))&&destination.candidates.every(c=>ownTargets.has(idOf(c)))){
    let expanded=0;
    for(const energy of source.candidates){
     for(const target of destination.candidates){
      if(truncated||expanded>=8)break;
      if(energy.containerId===idOf(target))continue;
      add({...action,selections:{...action.selections,energy:[idOf(energy)],attachTo:[idOf(target)]}},option.requests);
      expanded++;
     }
     if(truncated||expanded>=8)break;
    }
   }
  }
  if(card.cardType==='SUPPORTER')add({type:'play_supporter',cardId:idOf(card)});
 }
 for(const pokemon of [p.active,...p.bench].filter(Boolean))for(const option of Adapter.pokemonActions(game,playerId,idOf(pokemon))){
  if(!option.enabled)continue;
  if(game.referenceEffectValidation){
   add(option.action,option.requests);
   if(option.action.type==='attack_turn'&&option.referenceEffect?.plan?.mechanic==='ATTACK_DISCARD_FIELD_BASIC'){
    for(const candidate of require('./pokeca_reference_effect_runtime').publicFieldEnergyPayments(game,playerId,option.action))add(candidate,option.requests);
   }
   // Enumerate visible single-energy moves instead of only the gateway's
   // default selection. Every choice still passes canonical Adapter.accepts.
   const plan=option.referenceEffect?.plan;
   if(option.action.type==='use_ability'&&plan?.mechanic==='ADRENA_BRAIN'&&!plan.ownRocket){
    const source=option.requests?.find(r=>r.key==='source'),target=option.requests?.find(r=>r.key==='target');
    const enemies=game.players.filter(s=>s.id!==playerId).flatMap(s=>[s.active,...s.bench]).filter(Boolean);
    let expanded=0;
    if(source&&!source.hiddenUntilActivation&&target&&!target.hiddenUntilActivation&&source.candidates.every(c=>ownTargets.has(idOf(c)))&&target.candidates.every(c=>enemies.some(e=>idOf(e)===idOf(c)))){
     for(const from of source.candidates)for(const to of target.candidates){
      if(truncated||expanded>=12)break;
      const count=Math.min(3,Math.floor((from.damage||0)/10)),victim=enemies.find(e=>idOf(e)===idOf(to));
      if(count<1||!victim||(victim.damage||0)+10*count>=victim.hp)continue;
      add({...option.action,selections:{source:[idOf(from)],target:[idOf(to)],count}},option.requests);
      expanded++;
     }
    }
   }
   if(option.action.type==='use_ability'&&plan?.mechanic==='MASS_ATTACHED_ENERGY_MOVE'&&plan.repeated&&plan.count===1&&
      ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.source)&&
      ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.target)){
    const req=option.requests?.find(r=>r.key==='energy');
    const dest=option.requests?.find(r=>r.key==='moveTo0');
    if(req&&!req.hiddenUntilActivation&&req.candidates.every(c=>ownEnergy.has(idOf(c)))&&
       (!dest||!dest.hiddenUntilActivation&&dest.candidates.every(c=>ownTargets.has(idOf(c))))){
     const destinations=dest?.candidates||[plan.target==='self'?pokemon:p.active];
     let expanded=0;
     for(const energy of req.candidates){
      for(const target of destinations){
       if(truncated||expanded>=48)break;
       if(!target||energy.containerId===idOf(target))continue;
       add({...option.action,selections:{...option.action.selections,energy:[idOf(energy)],...(dest?{moveTo0:[idOf(target)]}:{})}},option.requests);
       expanded++;
      }
      if(truncated||expanded>=48)break;
     }
    }
   }
   if(option.referenceEffect?.plan?.mechanic==='ABILITY_EVOLVE_MULTI_COUNTERS'&&option.referenceEffect.plan.count===1){
    const request=option.requests?.find(r=>r.key==='target'&&r.min===1&&r.max===1);
    for(const candidate of request?.candidates||[]){
     if(truncated)break;
     add({...option.action,selections:{...option.action.selections,target:[idOf(candidate)]}},option.requests);
    }
   }
   continue;
  }
  if(option.targets)for(const id of option.targets)add({...option.action,targetIds:[id]});
  else if(option.energyRequest){
   const ids=option.energyRequest.candidates.map(idOf),cost=option.energyRequest.min;
   const choose=(start,current)=>{if(truncated)return;if(current.length===cost){add({...option.action,energyIds:current});return;}for(let i=start;i<ids.length;i++)choose(i+1,[...current,ids[i]]);};choose(0,[]);
  }else if(option.requests?.length){
   let candidates=[option.action];
   for(const request of option.requests){
    if(request.max!==1){truncated=true;candidates=[];break;}
    const ids=request.candidates.map(c=>c.instanceId || idOf(c));const choices=ids.map(id=>[id]);if(request.min===0)choices.unshift([]);
    const next=[];
    for(const action of candidates)for(const ids of choices){if(next.length>=maxCandidates){truncated=true;break;}next.push(request.kind==='POKEMON'?{...action,targetIds:ids}:{...action,selections:{...action.selections,[request.key]:ids}});}
    candidates=next;
   }
   for(const candidate of candidates)add(candidate);
  }else add(option.action);
 }
 add({type:'end_turn'});
 // Manual draw is a practice control, not an AI strategy's free extra draw in a match.
 if(game.mode==='practice')add({type:'draw',count:1});
 return {actions,complete:false,truncated,coverage:'implemented actions only; no claim of complete official rules',playerId};
}
// Keep execution-only selection IDs inside the gateway. A search or
// blind choice is ranked as its declaration, then resolved by the Rules Port.
// Public copy choices must prefer a concrete move over a same-scope copy
// which would reopen the identical menu. Keep all human/legal choices intact.
// Both historical and candidate AI policies receive this common ordering.
function prioritizePublicCopyOptions(observation,playerId,actions){
 const choice=observation?.pendingReferenceChoice;
 const runtime=require('./pokeca_reference_effect_runtime');
 if(choice?.kind==='ATTACK_DEFERRED_COPY_CHOICE'&&choice.stage==='pick'&&choice.scope==='publicCopy'&&choice.playerId===playerId){
  const rows=actions.map((a,i)=>({a,i,d:runtime.publicCopyAIDistance(observation,playerId,a)}));
  const finite=rows.filter(r=>Number.isFinite(r.d));
  // Preserve all human legal actions. Only the AI policy menu avoids closed
  // cycles when a provably terminating choice exists.
  if(!finite.length)return actions;
  return rows.filter(r=>r.d!==Infinity).sort((a,b)=>(a.d??1e6)-(b.d??1e6)||a.i-b.i).map(r=>r.a);
 }
 if(choice||observation?.pendingPrizeSelection||observation?.turnPlayer!==playerId)return actions;
 // Never begin a provably closed copy cycle when another legal move exists.
 const safe=actions.filter(a=>a.type!=='attack_turn'||runtime.publicCopyAIDistance(observation,playerId,a)!==Infinity);
 return safe.length?safe:actions;
}
function policyCandidates(game, playerId, observation, actions) {
 const concealed=new Set();
 const permitted=new Set();
 const addPermitted=value=>{
  if(typeof value==='string')permitted.add(value);
  else if(value&&typeof value==='object')Object.values(value).forEach(addPermitted);
 };
 const choice=observation.pendingReferenceChoice;
 if(choice?.playerId===playerId)addPermitted(choice);
 for(const p of observation.players)addPermitted(p.faceUpPrizes);
 for(const p of game.players){
  const hidden=[...p.deck,...p.prizeCards,...(p.id===playerId?[]:p.hand)];
  for(const card of hidden){const key=idOf(card);if(key&&!permitted.has(key))concealed.add(key);}
 }
 const leaks=value=>{
  if(typeof value==='string')return concealed.has(value)||concealed.has(value.split(':',1)[0]);
  return Boolean(value&&typeof value==='object'&&Object.entries(value).some(([key,item])=>concealed.has(key)||leaks(item)));
 };
 const result=new Map();
 for(const action of prioritizePublicCopyOptions(observation,playerId,actions)){
  // The existence of a mandatory private evolution target is itself private.
  if(game.referenceEffectValidation&&action.type==='use_ability'){
   const owner=observation.players.find(p=>p.id===playerId);
   const source=[owner?.active,...(owner?.bench||[]),...(owner?.hand||[])].find(c=>idOf(c)===action.sourceInstanceId);
   const plan=source&&require('./pokeca_reference_effect_runtime').record(source)?.abilities?.find(a=>a.effectId===action.abilityId)?.plan;
   if(plan?.mechanic==='ABILITY_SELF_EVOLUTION'&&plan.zone==='deck')continue;
  }
  const shown=clone(action);
  if(shown.selections){
   const hidden=unrevealedRequests.get(action);
   for(const [key,value] of Object.entries(shown.selections)){
    if(hidden?.has(key)||leaks(value))delete shown.selections[key];
   }
   if(!Object.keys(shown.selections).length)delete shown.selections;
  }
  for(const key of Object.keys(shown))if(leaks(shown[key]))delete shown[key];
  const key=JSON.stringify(shown);
  if(!result.has(key))result.set(key,{shown,action});
 }
 return result;
}
function getAIPolicyOptions(game,playerId,options){
 const legal=getLegalActions(game,playerId,options),observation=Adapter.view(game,playerId);
 return {observation,legalActions:[...policyCandidates(game,playerId,observation,legal.actions).values()].map(x=>x.shown),
  coverage:legal.coverage,truncated:legal.truncated};
}
async function chooseAndDispatch(port,playerId,policy,options){
 const start=performance.now();
 const before=port.getSnapshot(),legal=getLegalActions(before,playerId,options);
 const searchMs=performance.now()-start;
 const observation=port.getView(playerId),choices=policyCandidates(before,playerId,observation,legal.actions);
 const chosen=await policy({observation,legalActions:[...choices.values()].map(x=>x.shown),coverage:legal.coverage});
 if(JSON.stringify(port.getSnapshot())!==JSON.stringify(before))return {ok:false,stage:'stale',errors:['AI選択中に状態が更新されました']};
 // Serialize the chosen action once, not once for every candidate.
 // Preserve exact JSON equality and the existing invalid-selection gateway.
 const chosenKey=JSON.stringify(chosen);
 const legalChoice=choices.get(chosenKey)?.action;
 const decisionMs=performance.now()-start-searchMs;
 const dispatched=legalChoice?port.dispatch(playerId,legalChoice,{origin:'AI'}):port.dispatch(playerId,{type:'invalid_ai_selection',requestedAction:chosen ?? null},{origin:'AI'});
 return {...dispatched,aiDiagnostic:{searchMs,decisionMs,dispatchMs:performance.now()-start-searchMs-decisionMs,candidateCount:legal.actions.length,truncated:legal.truncated,actionType:typeof chosen?.type==='string'?chosen.type:'unknown'}};
}
module.exports={getLegalActions,getAIPolicyOptions,chooseAndDispatch};
