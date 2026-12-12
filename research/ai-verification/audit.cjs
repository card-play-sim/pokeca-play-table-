'use strict';
const {actor}=require('./policy.cjs');
const key=JSON.stringify;
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...p.bench].filter(Boolean);
const canAct=c=>c.hp>(c.damage||0);
const note=(type,certainty,details={})=>({type,certainty,...details});
const exactMechanics=new Set(['VANILLA_DAMAGE','BENCH_COUNT_DAMAGE','SELF_COUNTER_DAMAGE','MOON_RONDO',
 'EX_COUNT_DAMAGE','ATTACK_TAKEN_PRIZES_DAMAGE','SCALED_ATTACK_DAMAGE']);

function terminalPreview(observation,playerId,action,runtime){
 // Require an exact attack with no secondary effect. The public preview
 // models damage and prizes, but cannot prove every attack continuation.
 if(action.type!=='attack_turn'||action.toolAttackId||action.evolutionAttackId||action.selections||
    observation.pendingReferenceChoice||observation.pendingPrizeSelection)return null;
 const side=observation.players.find(p=>p.id===playerId);
 const record=runtime.record(side.active)?.attacks?.[action.attackIndex];
 if(!exactMechanics.has(record?.plan?.mechanic)||record.plan.commands?.some(c=>c!=='DAMAGE'))return null;
 return runtime.previewAIAttack(observation,playerId,action,{evaluateKnockout:true});
}

function inspectDecision({observation,action,candidates,after,result},runtime){
 if(!action||!after||!result?.ok)return [];
 const who=actor(observation);
 const own=observation.players.find(p=>p.id===who),other=observation.players.find(p=>p.id!==who);
 const ownAfter=after.players.find(p=>p.id===who),otherAfter=after.players.find(p=>p.id!==who);
 if(!own||!other||!ownAfter||!otherAfter)return [];
 const output=[];
 const attacks=candidates.filter(a=>a.type==='attack_turn');
 if(after.winner!==who&&attacks.length){
  const choice=terminalPreview(observation,who,action,runtime);
  if(!(choice?.exact&&choice?.win)){
   const winning=attacks.filter(a=>{const hit=terminalPreview(observation,who,a,runtime);return hit?.exact&&hit.win===true;});
   if(winning.length&&!winning.some(a=>key(a)===key(action))){
    output.push(note('missed_immediate_win','exact_public_preview',{witness:winning[0]}));
   }
  }
 }
 const events=after.history.slice(observation.history.length);
 const knockouts=events.filter(e=>e.type==='knockout').map(e=>({
  recipient:e.details.playerId,target:e.details.targetPlayerId,cardId:e.details.cardId,prizeValue:e.details.prizeCount
 }));
 if(knockouts.length>1)output.push(note('multiple_knockouts','observed',{knockouts}));
 const prizeGain=own.prizes-ownAfter.prizes,prizesConceded=other.prizes-otherAfter.prizes;
 if(prizeGain||prizesConceded||knockouts.length)output.push(note('prize_exchange','observed',{
  prizeGain,prizesConceded,net:prizeGain-prizesConceded,knockouts,awaitingPrizes:Boolean(after.pendingPrizeSelection)
 }));
 if(after.status==='finished'&&after.winner&&after.winner!==who){
  const voluntary=candidates.some(a=>a.type==='end_turn');
  const holder=field(own).find(c=>id(c)===action.sourceInstanceId);
  const plan=holder&&runtime.record(holder)?.abilities?.find(a=>a.effectId===action.abilityId)?.plan;
  const proved=action.type==='use_ability'&&plan?.selfKnockout===true&&field(own).filter(canAct).length===1&&voluntary;
  output.push(note(proved?'last_pokemon_self_knockout':'immediate_loss',proved?'observed_avoidable':'observed_causality_unrated',{voluntary}));
 }
 if(action.type==='attach_energy'){
  const card=own.hand[action.cardIndex],target=action.target==='active'?own.active:own.bench[action.target];
  const moves=target?.attacks||[];
  if(card?.energyType&&!card.isSpecial&&!card.special&&card.cardType!=='SPECIAL_ENERGY'&&moves.length&&
     moves.every(m=>Array.isArray(m.cost)&&!m.cost.some(t=>[card.energyType,'無色','C'].includes(t)))){
   output.push(note('off_type_attachment','review',{target:id(target),energy:card.energyType,
    reason:'Printed attack costs do not use this type; check retreat, evolution and ability uses.'}));
  }
 }
 if(action.type==='retreat'&&action.energyIds?.length&&after.status==='active'&&after.turnPlayer===who&&
    !after.pendingPrizeSelection&&!after.pendingReferenceChoice){
  const before=attacks.map(a=>terminalPreview(observation,who,a,runtime)).filter(x=>x?.exact);
  // The after-state has the same actor. Count visible attacks only.
  const options=runtime.previewAIOptions(after,who,{attacks:8,preparations:0,publicEnergyMove:true});
  if(before.some(a=>a.damage>0)&&!options.moves.length){
   output.push(note('paid_retreat_removed_attack','review',{energySpent:action.energyIds.length,
    reason:'A payable attack was lost after a paid retreat; check survival and follow-up.'}));
  }
 }
 if(action.type==='play_supporter'&&after.status==='active'&&after.turnPlayer===who&&
    !after.pendingPrizeSelection&&!after.pendingReferenceChoice){
  const withoutPlayed=p=>p.hand.map(id).filter(x=>x!==action.cardId);
  const state=(a,b)=>[field(a),field(b),a.deckCount,b.deckCount,a.prizes,b.prizes,a.handCount-a.hand.length,b.handCount,a.lostZone,b.lostZone];
  const effects=events.filter(e=>e.type==='effect_command').map(e=>e.details);
  const effectEvents=effects.map(e=>e?.command);
  const isInert=e=>e?.command==='SHUFFLE_DECK'||e?.command==='SEARCH_DECK'&&e.selectedCount===0;
  const noEffect=effects.every(isInert)&&key(state(own,other))===key(state(ownAfter,otherAfter))&&
   key(withoutPlayed(own))===key(withoutPlayed(ownAfter))&&observation.stadium?.id===after.stadium?.id;
  if(noEffect)output.push(note('supporter_without_visible_gain','review',{effectEvents,
   reason:'Check any persistent effects and hidden-zone changes before labeling a misplay.'}));
 }
 return output;
}

function knockoutClass(finding,who){
 if(finding.type==='last_pokemon_self_knockout')return 'optional_last_pokemon_self_knockout';
 if(finding.type!=='multiple_knockouts')return null;
 const targets=new Set(finding.knockouts.map(ko=>ko.target));
 if(targets.size>1)return 'both_sides';
 return targets.has(who)?'own_side_only':'opponent_only';
}

function classifyWinConversion(log,finished){
 const wonOnTurn=new Set();
 for(const row of log){
  if(row.after?.status==='finished'&&row.after.winner===row.actor){
   wonOnTurn.add(row.actor+':'+row.observation.turnNumber);
  }
 }
 for(const row of log){
  for(const finding of row.findings||[]){
   if(finding.type!=='missed_immediate_win')continue;
   if(wonOnTurn.has(row.actor+':'+row.observation.turnNumber)){
    finding.type='immediate_win_deferred_and_converted';
   }else if(!finished)finding.type='immediate_win_conversion_unresolved';
  }
 }
}

function hiddenVariants(state,who){
 if(state.pendingReferenceChoice||state.pendingPrizeSelection||state.referenceLateCopyWindow||
    state.players.some(p=>Object.keys(p.referenceFaceUpPrizes||{}).length))return [];
 const mutations=[
  ['own_deck_order',g=>{g.players.find(p=>p.id===who).deck.reverse();}],
  ['opponent_hand_and_deck',g=>{
   const p=g.players.find(p=>p.id!==who);p.deck.reverse();
   if(p.hand.length&&p.deck.length)[p.hand[0],p.deck[0]]=[p.deck[0],p.hand[0]];
  }],
  ['face_down_prizes',g=>{
   for(const p of g.players){
    p.prizeCards.reverse();
    if(p.prizeSlots){
     const ids=p.prizeSlots.filter(Boolean).reverse();
     p.prizeSlots=p.prizeSlots.map(x=>x?ids.shift():null);
    }
   }
  }],
  ['live_rng',g=>{g.referenceRngState=((g.referenceRngState||0)^0x5a5a5a5a)>>>0;}]
 ];
 return mutations.map(([label,mutate])=>{const copy=structuredClone(state);mutate(copy);return [label,copy];})
  .filter(([,copy])=>key(state)!==key(copy));
}
function privacyAudit(state,who,engine,policies,decisionSeed){
 const q=engine.getAIPolicyOptions(state,who);
 const inputs={decisionSeed,ignoreDeadline:true,trace:false};
 const base=policies.map(p=>key(p.choose(maskForDecision(q,who),inputs).action));
 return hiddenVariants(state,who).map(([label,variant])=>{
  const changed=engine.getAIPolicyOptions(variant,who);
  return {label,observation:key(q.observation)===key(changed.observation),menu:key(q.legalActions)===key(changed.legalActions),
   decisions:base.map((a,i)=>a===key(policies[i].choose(changed,inputs).action))};
 });
}
function auditHistoricalIdentifiers(observation,who=actor(observation)){
 const paths=[];
 for(const [index,event] of observation.history.entries()){
  const d=event.details;
  if(event.type==='knockout'&&d?.playerId&&d.playerId!==who&&
     (d.prizeCardId||d.prizeCardIds?.length)){
   paths.push({path:'history['+index+'].details.prizeCardIds',recipient:d.playerId,turn:event.turnNumber});
  }
 }
 return paths;
}
function stripPrizeIdentifiers(observation,who=actor(observation)){
 const leaks=auditHistoricalIdentifiers(observation,who);
 if(!leaks.length)return {observation,leaks};
 const projected=structuredClone(observation);
 for(const event of projected.history){
  if(event.type==='knockout'&&event.details?.playerId!==who&&event.details){
   delete event.details.prizeCardId;
   delete event.details.prizeCardIds;
  }
 }
 return {observation:projected,leaks};
}
function maskForDecision(input,who){
 return {...input,observation:stripPrizeIdentifiers(input.observation,who).observation};
}
module.exports={inspectDecision,knockoutClass,classifyWinConversion,privacyAudit,hiddenVariants,auditHistoricalIdentifiers,stripPrizeIdentifiers};
