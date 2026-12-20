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
   // END-MXO7: preserve each legal, visible single bench splash target.
   // The default completed action alone cannot express an alternative.
   if(option.action.type==='attack_turn'&&['ATTACK_SPLASH_DAMAGE','ACTIVE_AND_BENCH_DAMAGE'].includes(plan?.mechanic)&&option.requests?.length===1){
    const req=option.requests[0];
    if(req.kind==='POKEMON'&&req.key==='targetIds'&&req.min===1&&req.max===1&&!req.hiddenUntilActivation&&
       req.candidates.every(c=>game.players.some(side=>side.id!==playerId&&side.bench.some(mon=>idOf(mon)===(c.instanceId||idOf(c)))))){
     for(const target of req.candidates){
      if(truncated)break;
      add({...option.action,targetIds:[target.instanceId||idOf(target)]},option.requests);
     }
    }
   }
   if(option.action.type==='use_ability'&&plan?.selfKnockout){
    const target=option.requests?.find(r=>r.key==='target'&&r.min===1&&r.max===1&&!r.hiddenUntilActivation);
    if(target){
     const opponent=game.players.find(s=>s.id!==playerId);
     const visible=new Set([opponent.active,...opponent.bench].filter(Boolean).map(idOf));
     for(const c of target.candidates)if(visible.has(idOf(c)))
      add({...option.action,selections:{...option.action.selections,target:[idOf(c)]}},option.requests);
    }
   }
   if(option.action.type==='use_ability'&&plan?.mechanic==='ADRENA_BRAIN'&&!plan.ownRocket){
    const source=option.requests?.find(r=>r.key==='source'),target=option.requests?.find(r=>r.key==='target');
    const enemies=game.players.filter(s=>s.id!==playerId).flatMap(s=>[s.active,...s.bench]).filter(Boolean);
    let expanded=0;
    if(source&&!source.hiddenUntilActivation&&target&&!target.hiddenUntilActivation&&source.candidates.every(c=>ownTargets.has(idOf(c)))&&target.candidates.every(c=>enemies.some(e=>idOf(e)===idOf(c)))){
     const routes=source.candidates.flatMap(from=>target.candidates.map(to=>({from,to,count:Math.min(3,Math.floor((from.damage||0)/10)),victim:enemies.find(e=>idOf(e)===idOf(to))}))).filter(x=>x.count>0&&x.victim);
     routes.sort((a,b)=>Number((b.victim.damage||0)+10*b.count>=b.victim.hp)-Number((a.victim.damage||0)+10*a.count>=a.victim.hp)||b.count-a.count);
     for(const {from,to,count,victim} of routes){
      if(truncated||expanded>=12)break;
      if(count<1||!victim)continue;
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
// Public-only energy allocation cycle guard. Reset at any other action or
// effect. Do not constrain the rules engine or the human's legal moves.
function repeatedOwnMove(plan){
 return plan?.mechanic==='MASS_ATTACHED_ENERGY_MOVE'&&plan.repeated&&plan.count===1&&!plan.switchBeforeMove&&
  ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.source)&&
  ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.target)&&
  Array.isArray(plan.commands)&&plan.commands.length>0&&plan.commands.every(c=>c==='MOVE_ENERGY');
}
function avoidRepeatedEnergyCycles(observation,playerId,actions,history,runtime){
 if(!observation?.referenceEffectValidation||observation.turnPlayer!==playerId||observation.pendingReferenceChoice||observation.pendingPrizeSelection||
    Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==playerId&&p.hand?.length)||
    !actions.some(a=>a.type==='end_turn'))return actions;
 const own=observation.players.find(p=>p.id===playerId);
 const field=[own?.active,...(own?.bench||[])].filter(Boolean);
 const effects=new Map(),allocation=new Map(),cards=new Set(field.map(idOf));
 for(const c of field){
  for(const a of runtime.record(c)?.abilities||[])if(repeatedOwnMove(a.plan))effects.set(a.effectId,a.plan);
  for(const e of c.energyCards||[])allocation.set(idOf(e),idOf(c));
 }
 if(!effects.size)return actions;
 const signature=m=>JSON.stringify([...m].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 const prior=new Set([signature(allocation)]),reversed=new Map(allocation);
 // Only inspect the consecutive, fully public move receipts immediately
 // before this decision. Any non-move operation resets the cycle window.
 let i=history.length-1,groups=0;
 while(i>=0&&groups<64){
  const end=history[i];
  if(end.turnNumber!==observation.turnNumber||end.player!==playerId||end.type!=='ability_used'||!effects.has(end.details?.effectId))break;
  let j=i-1,move=null,valid=true;
  while(j>=0&&history[j].turnNumber===observation.turnNumber&&history[j].player===playerId&&history[j].type==='effect_command'){
   const d=history[j].details;
   if(d?.command!=='MOVE_ENERGY')break;
   if(!d.reference){if(move){valid=false;break;}move=d;}
   j--;
  }
  if(!valid||!move||!cards.has(move.sourceInstanceId)||!cards.has(move.targetInstanceId)||reversed.get(move.energyId)!==move.targetInstanceId)break;
  reversed.set(move.energyId,move.sourceInstanceId);prior.add(signature(reversed));i=j;groups++;
 }
 const filtered=actions.filter(a=>{
  if(a.type!=='use_ability')return true;
  const holder=field.find(c=>idOf(c)===a.sourceInstanceId);
  const plan=runtime.record(holder)?.abilities?.find(x=>x.effectId===a.abilityId)?.plan;
  if(!repeatedOwnMove(plan))return true;
  const energy=a.selections?.energy;
  if(!Array.isArray(energy))return true;
  if(!energy.length)return false;
  if(energy.length!==1||!allocation.has(energy[0]))return true;
  const dest=plan.target==='self'?idOf(holder):plan.target==='ownActive'?idOf(own.active):a.selections?.moveTo0?.[0];
  if(!cards.has(dest))return true;
  const moved=new Map(allocation);moved.set(energy[0],dest);
  return !prior.has(signature(moved));
 });
 return filtered;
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
 for(const action of prioritizePublicCopyOptions(observation,playerId,avoidRepeatedEnergyCycles(observation,playerId,actions,game.history||[],require('./pokeca_reference_effect_runtime')))){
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
// Only public, deterministic terminal proofs can alter the AI menu. This
// opt-in is used by the live application, not by human or replay dispatch.
function publicTerminalSafety(observation,playerId,actions,{expired=()=>false}={}){
 if(!observation?.referenceEffectValidation||observation.status!=='active'||observation.pendingPrizeSelection||observation.pendingReferenceChoice||observation.turnPlayer!==playerId||
    Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==playerId&&(p.hand?.length||p.strategyDeckProfile)))return {actions,win:null};
 const runtime=require('./pokeca_reference_effect_runtime');
 const losses=new Set();
 for(const a of actions){
  if(expired())break;
  if(!['attack_turn','use_ability','discard_fossil','end_turn'].includes(a.type))continue;
  try{
   const result=runtime.previewAITerminal(observation,playerId,a);
   if(result?.outcome==='win')return {actions:[a],win:a};
   if(result?.outcome==='loss')losses.add(a);
  }catch(_){/* Unknown does not imply either win or loss. */}
 }
 const safe=actions.filter(a=>!losses.has(a));
 return {actions:safe.length?safe:actions,win:null};
}
function getAIPolicyOptions(game,playerId,options){
 const legal=getLegalActions(game,playerId,options),observation=Adapter.view(game,playerId);
 return {observation,legalActions:[...policyCandidates(game,playerId,observation,legal.actions).values()].map(x=>x.shown),
  coverage:legal.coverage,truncated:legal.truncated};
}
// Resolve a declared whole-deck search at the gateway, never in the
// public evaluator. Re-score after each pick so a line can be completed.
function rankSupporterPool(own,request,held,allows){
 const team=[own.active,...own.bench].filter(Boolean);
 const species=c=>c.species||c.name;
 const profile=own.strategyDeckProfile||{};
 const routes=profile.planningRoutes||profile.attackRoutes||[];
 const chosen=[],pool=[...request.candidates].sort((a,b)=>String(idOf(a)).localeCompare(String(idOf(b))));
 const draws=c=>c.abilities?.some(a=>['DASH','RECON','ABILITY_DRAW_CARDS','HAND_LIMIT_DRAW_ABILITY'].includes(a.plan?.mechanic));
 const locks=c=>c.attacks?.some(a=>['ITEM_LOCK','RETREAT_LOCK_ATTACK','ATTACK_SUPPORTER_LOCK'].includes(a.plan?.mechanic));
 const wantsDraw=!team.some(draws);
 const wantsLock=!team.some(locks)&&!team.some(c=>c.attacks?.some(a=>Number(a.damage)>=120&&a.cost?.length<=(c.energyCards?.length||0)));
 const lines=routes.filter(r=>team.some(c=>species(c)===r.name||species(c)===r.from||
   routes.some(m=>m.from===species(c)&&m.name===r.from)));
 const main=new Set(lines.filter(r=>r.attacks?.some(a=>Number(a.damage)>=120)).flatMap(r=>[r.name,r.from]));
 function score(c){
  const hand=held.concat(chosen);
  if(c.kind==='energy'){
   const have=hand.filter(h=>h.kind==='energy'&&h.energyType===c.energyType).length;
   let value=0;
   for(const mon of team){
    const attached=(mon.energyCards||[]).filter(e=>e.energyType===c.energyType).length;
    for(const route of lines){
     if(route.name!==species(mon)&&route.from!==species(mon)&&!routes.some(m=>m.from===species(mon)&&m.name===route.from))continue;
     for(const a of route.attacks||[]){
      const need=(a.cost||[]).filter(t=>t===c.energyType).length-attached-have;
      if(need>0)value=Math.max(value,80+Math.min(30,Number(a.damage||0)/10)+(mon===own.active?10:0));
     }
    }
   }
   return value||Math.max(0,18-18*have);
  }
  if(c.kind!=='pokemon')return c.mainPlan?.commands?.includes('DRAW')&&wantsDraw?55:15;
  const name=species(c),copies=hand.filter(h=>species(h)===name).length;
  const live=c.evolvesFrom?team.filter(m=>species(m)===c.evolvesFrom):[];
  const linked=c.evolvesFrom&&hand.some(h=>species(h)===c.evolvesFrom&&
    (h.basic||team.some(m=>species(m)===h.evolvesFrom)));
  const basic=c.basic&&own.bench.length<5;
  if(!(live.length>copies||linked||basic))return 0;
  if(copies&&copies>=live.length)return 0;
  let value=live.length?95:linked?75:30;
  if(main.has(name))value+=22;
  if(live.some(m=>m.energyCards?.length))value+=18;
  if(draws(c)&&wantsDraw&&!hand.some(draws))value+=35;
  if(locks(c)&&wantsLock&&!hand.some(locks))value+=26;
  if(basic){
   value+=Math.min(4,profile.evolutionLines?.[name]||0)*4;
   if(hand.some(h=>h.evolvesFrom===name))value+=30;
   if(team.some(m=>species(m)===name))value-=25;
  }
  return value;
 }
 while(chosen.length<request.max){
  let pick=null,best=chosen.length<request.min?-Infinity:0;
  for(const c of pool){
   if(chosen.includes(c)||!allows(pool,[...chosen,c].map(idOf),request.constraints))continue;
   const value=score(c);
   if(value>best){best=value;pick=c;}
  }
  if(!pick)break;
  chosen.push(pick);
 }
 return chosen.map(idOf);
}

function resolveSupporterSearch(game,actor,action){
 if(action?.type!=='play_supporter'||action.referenceTrainerCoinStart||!game.referenceEffectValidation)return action;
 const own=game.players.find(p=>p.id===actor);
 const source=own.hand.find(c=>idOf(c)===action.cardId);
 const runtime=require('./pokeca_reference_effect_runtime');
 const commands=runtime.record(source)?.mainPlan?.commands||[];
 if(!commands.includes('SEARCH_DECK')||!commands.includes('ADD_TO_HAND'))return action;
 const option=runtime.handOptions(game,actor,action.cardId).find(o=>o.action.type===action.type);
 const request=option?.requests?.find(r=>r.unorderedDeckSearch&&r.hiddenUntilActivation&&r.kind==='CARD');
 if(!request||request.dependencies?.length||!request.max||option.requests.some(r=>r.dependencies?.length))return action;
 const spent=new Set([action.cardId,...(action.selections?.discard||[]),...(action.selections?.discardCost||[])]);
 const ids=rankSupporterPool(own,request,own.hand.filter(c=>!spent.has(idOf(c))),require('./pokeca_selection_constraints').allows);
 if(ids.length<request.min)return action;
 const revised={...action,selections:{...action.selections,[request.key]:ids}};
 return Adapter.accepts(game,actor,revised)?revised:action;
}

async function chooseAndDispatch(port,playerId,policy,options){
 const start=performance.now();
 const before=port.getSnapshot(),legal=getLegalActions(before,playerId,options);
 const searchMs=performance.now()-start;
 const observation=port.getView(playerId),choices=policyCandidates(before,playerId,observation,legal.actions);
 const chosen=await policy({observation,legalActions:[...choices.values()].map(x=>x.shown),coverage:legal.coverage,menuMs:performance.now()-start});
 if(JSON.stringify(port.getSnapshot())!==JSON.stringify(before))return {ok:false,stage:'stale',errors:['AI選択中に状態が更新されました']};
 // Serialize the chosen action once, not once for every candidate.
 // Preserve exact JSON equality and the existing invalid-selection gateway.
 const chosenKey=JSON.stringify(chosen);
 const legalChoice=resolveSupporterSearch(before,playerId,choices.get(chosenKey)?.action);
 const decisionMs=performance.now()-start-searchMs;
 const dispatched=legalChoice?port.dispatch(playerId,legalChoice,{origin:'AI'}):port.dispatch(playerId,{type:'invalid_ai_selection',requestedAction:chosen ?? null},{origin:'AI'});
 return {...dispatched,aiDiagnostic:{searchMs,decisionMs,dispatchMs:performance.now()-start-searchMs-decisionMs,candidateCount:legal.actions.length,truncated:legal.truncated,actionType:typeof chosen?.type==='string'?chosen.type:'unknown'}};
}
module.exports={publicTerminalSafety,getLegalActions,getAIPolicyOptions,chooseAndDispatch,avoidRepeatedEnergyCycles};
