'use strict';
// Independent research: contextual evidence, not a policy override.
function inspectDecision(input,incumbent,services,expired=()=>false){
 const g=input?.observation,legal=input?.legalActions,actor=g?.turnPlayer;
 const out={known:false,reason:'nonpublic_or_pending',gust:[],evolution:[],endTurn:null};
 if(!g?.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||g.pendingPrizeSelection||g.pendingReferenceChoice||
  !Array.isArray(legal)||Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return out;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return out;
 out.known=true;out.reason='bounded_review_only';
 const id=c=>c?.id||c?.cardId,field=p=>[p.active,...p.bench].filter(Boolean),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const plan=c=>services.record(c);
 const source=a=>own.hand.find(c=>id(c)===a.cardId);
 function info(c){
  const abilities=plan(c)?.abilities;if(!Array.isArray(abilities))return null;
  return abilities.filter(a=>{
   const p=a.plan,cmd=p?.commands||[];
   return !p?.selfKnockout&&!p?.origin&&
    (cmd.includes('DRAW')||cmd.includes('SEARCH_DECK')&&cmd.includes('ADD_TO_HAND')&&cmd.includes('RETURN_TO_DECK'))&&
    cmd.every(c=>['DRAW','SEARCH_DECK','ADD_TO_HAND','RETURN_TO_DECK','REVEAL','SHUFFLE_DECK'].includes(c));
  }).map(a=>a.effectId);
 }
 for(const a of legal.filter(a=>a.type==='evolve').slice(0,16)){
  if(expired())break;
  const target=field(own).find(c=>id(c)===a.targetInstanceId),next=source(a);
  if(!target||!next)continue;
  const old=info(target),after=info(next);if(old===null||after===null)continue;
  const available=legal.filter(x=>x.type==='use_ability'&&x.sourceInstanceId===id(target)&&old.includes(x.abilityId));
  const remaining=field(own).filter(c=>c!==target).reduce((n,c)=>n+(info(c)?.length||0),0);
  out.evolution.push({action:a,chosen:same(a,incumbent),priorInformation:old.length,nextInformation:after.length,otherInformation:remaining,
   lostInformation:Math.max(0,old.length-after.length),unusedInformationActions:available,
   qualification:'printed recurring information capacity; actual availability and evolution tradeoff require verification'});
 }
 const original=services.attacks(g,actor);
 for(const a of legal.filter(a=>a.type==='play_supporter'||a.type==='play_item').filter(a=>plan(source(a))?.mainPlan?.mechanic==='BOSS').slice(0,8)){
  if(expired())break;
  let next;try{next=services.transition(g,actor,a);}catch{}
  if(!next){out.gust.push({action:a,chosen:same(a,incumbent),known:false,reason:'unsupported_transition'});continue;}
  const after=services.attacks(next,actor),beforeReply=services.reply(g,actor),afterReply=services.reply(next,actor);
  // No known attack is not equivalent to no legal attack. Completeness
  // is explicitly required before interpreting a zero attack value.
  const complete=original.complete&&after.complete&&beforeReply.complete&&afterReply.complete;
  const pressure=complete&&after.best<=original.best&&afterReply.best>beforeReply.best;
  out.gust.push({action:a,chosen:same(a,incumbent),known:complete,before:original,after,beforeReply,afterReply,
   helpsVisibleReplyWithoutAttackGain:pressure,
   qualification:'current board / known attached energy only; no unseen draw, retreat or followup claim'});
 }
 if(incumbent?.type==='end_turn'){
  const available=legal.filter(a=>['attack_turn','attach_energy','evolve','retreat','use_ability','play_supporter','play_item'].includes(a.type));
  out.endTurn={available:available.length,types:[...new Set(available.map(a=>a.type))],exactAttack:original,qualification:'legal alternatives are not necessarily beneficial'};
 }
 return out;
}
module.exports={inspectDecision};
