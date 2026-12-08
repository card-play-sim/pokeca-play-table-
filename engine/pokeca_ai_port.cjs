'use strict';
const Adapter=require('./pokeca_mobile_adapter');
const clone=x=>JSON.parse(JSON.stringify(x));
const idOf=c=>c?.id || c?.cardId;
const unrevealedRequests=new WeakMap();
const authorizedSearchRequests=new WeakMap();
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
  // Keep the private inspection request on the rules side. No candidate
  // identity, count or deck order is exposed to the decision policy.
  if(game.referenceEffectValidation&&selection.type==='play_item'){
   const source=p.hand.find(c=>idOf(c)===selection.cardId);
   const mechanic=source&&require('./pokeca_reference_effect_runtime').record(source)?.mainPlan?.mechanic;
   const req=requests.find(q=>q.key==='cards'&&q.hiddenUntilActivation&&q.unorderedDeckSearch);
   if(['ULTRA_BALL','POFFIN'].includes(mechanic)&&req&&req.min===0&&req.max<=2&&
      !req.dependencies?.length&&!req.constraints?.length&&requests.every(q=>q===req||q.key==='discard'&&!q.hiddenUntilActivation&&!q.dependencies?.length))
     authorizedSearchRequests.set(selection,{mechanic,req});
  }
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

 // This evaluator is invoked only after the AI commits to a legal search.
 // It uses the selected cost and the *authorized* search pool, not the
 // rest of the deck, hidden prizes, opponent hand or RNG.
function searchDevelopmentSelection(own,action,mechanic,request,runtime){
 const enrich=c=>{const r=runtime.record(c);return r?.category==='pokemon'?{...c,...r.facts,name:r.name,attacks:r.attacks}:c;};
 const used=new Set([action.cardId,...(action.selections?.discard||[])]);
 const hand=own.hand.filter(c=>!used.has(idOf(c))).map(enrich);
 const board=[own.active,...own.bench].filter(Boolean).map(enrich);
 const name=c=>c?.name||c?.species;
 const eligible=request.candidates.map(enrich).filter(c=>c.kind==='pokemon'&&(mechanic!=='POFFIN'||c.basic));
 const potential=c=>Math.max(0,...(c.attacks||[]).map(a=>{
  if(!Array.isArray(a.cost))return 0;
  const demand=a.cost.filter(t=>t!=='無色'&&t!=='C');
  const supply=hand.filter(x=>x.kind==='energy').map(x=>x.energyType);
  let matched=0;for(const t of demand){const i=supply.indexOf(t);if(i>=0){supply.splice(i,1);matched++;}}
  const damage=Number(a.damage)||20;
  return Math.min(300,damage)/(1+0.7*Math.max(0,a.cost.length-1)+0.3*(demand.length-matched));
 }));
 const score=selected=>{
  const known=[...board,...hand,...selected],names=new Set(known.map(name));
  const baseNames=new Set(board.map(name)),seen=new Set();
  let total=0;
  for(const c of selected){
   const n=name(c),copies=board.concat(hand).filter(x=>name(x)===n).length;
   if(c.basic){
    total+=(board.length===1?55:24)+(copies? -18:22)+potential(c)*0.18;
    if(hand.some(x=>x.evolvesFrom===n))total+=55;
    if(mechanic==='POFFIN'&&!baseNames.has(n))total+=12;
   }else{
    const onBoard=baseNames.has(c.evolvesFrom),inHand=hand.some(x=>name(x)===c.evolvesFrom);
    total+=(onBoard?95:inHand?48:0)+potential(c)*0.20-(copies?60:0);
    if(!names.has(c.evolvesFrom))total-=35;
    if(hand.some(x=>x.evolvesFrom===n))total+=22;
   }
   if(seen.has(n))total-=42;
   seen.add(n);
  }
  return total;
 };
 // Evaluate a bounded tree of selected cards; combinations share the same
 // post-cost hand. Stable identity breaks ties, independent of deck order.
 const key=c=>String(c.officialCardId||'')+'|'+name(c)+'|'+idOf(c);
 const shortlist=eligible.slice().sort((a,b)=>score([b])-score([a])||key(a).localeCompare(key(b))).slice(0,12);
 const n=Math.min(request.max,shortlist.length),rows=[{cards:[],value:0}];
 if(n>=1)for(const c of shortlist)rows.push({cards:[c],value:score([c])});
 if(n>=2)for(let i=0;i<shortlist.length;i++)for(let j=i+1;j<shortlist.length;j++){
  const cards=[shortlist[i],shortlist[j]];
  rows.push({cards,value:score(cards)});
 }
 // Prefer filling the legal search quota, then compare development value.
 rows.sort((a,b)=>b.cards.length-a.cards.length||b.value-a.value||
  a.cards.map(key).sort().join(';').localeCompare(b.cards.map(key).sort().join(';')));
 return rows[0].cards.map(idOf);
}


 // Conditional post-search continuation: only after a legal Ultra Ball
 // declaration. Hypothetical hands contain one authorized search result.
 // Never simulate a shuffle, draw, hidden card, or actual search dispatch.
function searchAttackContinuation(observation,actor,action,inspection,fallback,runtime,{nodeBudget=24}={}){
 if(inspection?.mechanic!=='ULTRA_BALL'||fallback.length!==1||!observation?.referenceEffectValidation||
    observation.turnPlayer!==actor||observation.pendingReferenceChoice||observation.pendingPrizeSelection||
    Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return fallback;
 const own=observation.players.find(p=>p.id===actor),enemy=observation.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||own.deckCount<2||own.hand.length<3)return fallback;
 const paid=new Set([action.cardId,...(action.selections?.discard||[])]);
 if(paid.size!==3||[...paid].some(i=>!own.hand.some(c=>idOf(c)===i)))return fallback;
 const eligible=inspection.req.candidates.filter(c=>c.kind==='pokemon');
 const chosen=eligible.find(c=>idOf(c)===fallback[0]);if(!chosen)return fallback;
 const key=c=>String(c.validationReference?.officialCardId||'')+'|'+c.name+'|'+idOf(c);
 // Rank only search results that complete a visible evolution line; keep
 // the original heuristic for unrelated or opaque search situations.
 const field=[own.active,...own.bench].filter(Boolean);
 const ready=c=>{const r=runtime.record(c);return r?.category==='pokemon'&&!r.facts.basic&&field.some(m=>r.facts.evolvesFrom===(m.species||m.name));};
 const candidates=[chosen,...eligible.filter(c=>idOf(c)!==idOf(chosen)&&ready(c)).sort((a,b)=>key(a).localeCompare(key(b))).slice(0,7)];
 if(candidates.length===1)return fallback;
 const project=c=>{
  const g=clone(observation),p=g.players.find(x=>x.id===actor),r=runtime.record(c);
  if(r?.category!=='pokemon')return null;
  const spent=p.hand.filter(x=>paid.has(idOf(x)));
  p.hand=p.hand.filter(x=>!paid.has(idOf(x)));
  p.hand.push({...clone(c),...clone(r.facts),name:c.name,attacks:clone(r.attacks||[]),abilities:clone(r.abilities||[])});
  p.discard=[...(p.discard||[]),...spent];p.handCount=p.hand.length;p.deckCount--;
  return g;
 };
 let nodes=0;
 const attackScore=g=>{
  const o=g.players.find(p=>p.id!==actor);
  let best=0;
  for(const a of runtime.previewAIOptions(g,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
   const h=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
   if(!h.exact||!Number.isFinite(h.damage))continue;
   if(h.win)return 10000;
   if(h.damage>=Math.max(0,o.active.hp-(o.active.damage||0))&&h.prizes>0)best=Math.max(best,1000+h.prizes*100+Math.min(h.damage,300));
  }
  return best;
 };
 const evaluate=(card,cap)=>{
  const g=project(card);if(!g)return null;
  let best=attackScore(g),used=0;
  const queue=[{g,depth:0}],seen=new Set();
  while(queue.length&&used<cap&&nodes<nodeBudget&&best<10000){
   const {g:state,depth}=queue.shift();if(depth>=2)continue;
   const options=runtime.previewAIOptions(state,actor,{attacks:0,preparations:12,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true}).next
    .filter(a=>['evolve','attach_energy','retreat'].includes(a.type));
   // Interleave evolution, attachment and retreat; same depth budget for
   // each search card. Canonical preview rejects illegal or private effects.
   const rows=[];for(const type of ['evolve','attach_energy','retreat'])rows.push(...options.filter(a=>a.type===type).slice(0,2));
   for(const a of rows){
    if(used>=cap||nodes>=nodeBudget)break;
    used++;nodes++;
    const next=runtime.previewAITransition(state,actor,a,{tactical:true});if(!next)continue;
    const k=JSON.stringify(next.players.find(p=>p.id===actor));if(seen.has(k))continue;seen.add(k);
    best=Math.max(best,attackScore(next));if(best>=10000)break;
    queue.push({g:next,depth:depth+1});
   }
  }
  return best;
 };
 const cap=Math.max(1,Math.floor(nodeBudget/candidates.length));
 try{
  const initial=evaluate(chosen,cap);if(initial===null||initial>=10000)return fallback;
  let best=initial,result=fallback;
  for(const c of candidates.slice(1)){
   const score=evaluate(c,cap);
   // Only override for a proven conditional terminal win, or a KO when
   // the original search has no such route. Do not claim unknown draws.
   if(score!==null&&(score>=10000||initial===0&&score>=1100)&&score>best){best=score;result=[idOf(c)];}
   if(best>=10000)break;
  }
  return result;
 }catch(_){return fallback;}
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
 const result=new Map(),searchVariants=[];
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
  if(!result.has(key)){
   result.set(key,{shown,action});
   const inspection=authorizedSearchRequests.get(action);
   if(inspection){const variant={...shown,aiSearchStrategy:'develop'};searchVariants.push([JSON.stringify(variant),{shown:variant,action,inspection}]);}
  }
 }
 for(const [key,variant] of searchVariants)result.set(key,variant);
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
 const entry=choices.get(chosenKey);
 let legalChoice=entry?.action;
 if(entry?.inspection){
  const own=before.players.find(p=>p.id===playerId),runtime=require('./pokeca_reference_effect_runtime');
  const fallback=searchDevelopmentSelection(own,legalChoice,entry.inspection.mechanic,entry.inspection.req,runtime);
  const selected=searchAttackContinuation(observation,playerId,legalChoice,entry.inspection,fallback,runtime);
  const candidate={...legalChoice,selections:{...legalChoice.selections,cards:selected}};
  if(Adapter.accepts(before,playerId,candidate))legalChoice=candidate;
 }
 const decisionMs=performance.now()-start-searchMs;
 const dispatched=legalChoice?port.dispatch(playerId,legalChoice,{origin:'AI'}):port.dispatch(playerId,{type:'invalid_ai_selection',requestedAction:chosen ?? null},{origin:'AI'});
 return {...dispatched,aiDiagnostic:{searchMs,decisionMs,dispatchMs:performance.now()-start-searchMs-decisionMs,candidateCount:legal.actions.length,truncated:legal.truncated,actionType:typeof chosen?.type==='string'?chosen.type:'unknown'}};
}
module.exports={getLegalActions,getAIPolicyOptions,chooseAndDispatch,searchDevelopmentSelection,searchAttackContinuation};
