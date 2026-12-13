'use strict';
// Research only. Do not weaken the general committed-route tree veto.
// Examine an exact single-retreat alternative when an ordinary attack
// would take fewer prizes; retain the existing public exchange safety score.
function choosePrizeRetreat(input,normal,runtime,{expired=()=>false,exchange,maxPreviews=8}={}){
 const g=input?.observation,actions=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||typeof exchange!=='function'||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
  normal?.type!=='attack_turn'||!actions?.includes(normal)||Object.hasOwn(g,'referenceRngState')||
  g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1)return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const initial=runtime.previewAITerminal(g,actor,normal),hit=runtime.previewAIAttack(g,actor,normal,opts);
 if(!initial||initial.outcome||initial.taken!==0||!hit.exact||!Number.isFinite(hit.damage))return normal;
 for(const a of actions){
  if(expired())return normal;
  if(a.type==='attack_turn'){
   const p=runtime.previewAITerminal(g,actor,a);
   if(p?.outcome==='win'||p?.taken>0)return normal;
  }
 }
 const base=exchange(g,actor,hit,runtime,{probes:6,terminalThreats:true});
 if(!Number.isFinite(base)||expired())return normal;
 const retreats=actions.filter(a=>a.type==='retreat');
 if(!retreats.length||retreats.length>maxPreviews)return normal;
 let chosen=normal,best=base+40;
 for(const a of retreats){
  if(expired())return normal;
  const after=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!after)continue;
  for(const move of runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
   if(expired())return normal;
   const p=runtime.previewAITerminal(after,actor,move),v=runtime.previewAIAttack(after,actor,move,opts);
   // This deliberately excludes unknown, simultaneous or one-prize
   // speculative trades, and keeps terminal handling with the existing gate.
   if(!p||p.outcome||p.taken<2||!v.exact||!Number.isFinite(v.damage)||v.damage<opp.active.hp-opp.active.damage)continue;
   const trade=exchange(after,actor,v,runtime,{probes:6,terminalThreats:true});
   const cost=8+(a.energyIds?.length||0)*24;
   if(!Number.isFinite(trade)||trade<0||trade-cost<=best||expired())continue;
   best=trade-cost;chosen=a;
  }
 }
 return expired()?normal:chosen;
}
module.exports={choosePrizeRetreat};
