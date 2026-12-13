'use strict';
// Separate experimental action-selection ablation. No species-specific scores.
// Restrict to alternative benched targets for the same already-selected evolution.
const {describeRoles,roleInformation,rolePayment}=require('./v260-dynamic-roles.cjs');
function chooseRoleEvolution(input,normal,runtime,{expired=()=>false,maxPreviews=6}={}){
 const g=input?.observation,actions=input?.legalActions;
 if(expired()||normal?.type!=='evolve'||!actions?.includes(normal)||g?.pendingReferenceChoice||g?.pendingPrizeSelection)return normal;
 const actor=g.turnPlayer,roles=describeRoles(g,actor,runtime);
 if(!roles)return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!enemy||own.prizes<=1||enemy.prizes<=1)return normal;
 const source=own.bench.find(c=>(c.id||c.cardId)===normal.targetInstanceId);
 if(!source)return normal;
 const alternatives=actions.filter(a=>a.type==='evolve'&&a.cardId===normal.cardId&&own.bench.some(c=>(c.id||c.cardId)===a.targetInstanceId));
 if(alternatives.length<2||alternatives.length>maxPreviews)return normal;
 const card=own.hand.find(c=>(c.id||c.cardId)===normal.cardId);
 const attacks=runtime.record(card)?.attacks||[];
 // Use a single unambiguous printed high-damage attack to compare payment
 // distance. Modified costs and variable attacks remain outside this ablation.
 const ranked=attacks.filter(a=>/^\d+$/.test(String(a.damage))&&Number(a.damage)>=90&&Array.isArray(a.cost))
  .sort((a,b)=>Number(b.damage)-Number(a.damage));
 if(!ranked.length||ranked[0].plan?.costOverride||ranked[1]&&ranked[0].damage===ranked[1].damage)return normal;
 const move=ranked[0];
 const score=a=>{
  if(expired())return null;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!next)return null;
  const side=next.players.find(p=>p.id===actor);
  const mon=side.bench.find(c=>(c.id||c.cardId)===a.targetInstanceId|| (c.id||c.cardId)===a.cardId);
  if(!mon||runtime.record(mon)?.name!==runtime.record(card)?.name)return null;
  const payment=rolePayment(move.cost,runtime.energyUnits(mon));
  const nextRoles=describeRoles(next,actor,runtime);
  if(!payment||!nextRoles||mon.hp<=mon.damage)return null;
  return {payment:payment.total,information:nextRoles.informationSources.length,hp:mon.hp-mon.damage};
 };
 const baseline=score(normal);
 if(!baseline)return normal;
 let best=normal,bestValue=baseline;
 for(const a of alternatives){
  if(a===normal)continue;
  const value=score(a);
  if(!value||expired())return normal;
  // Never sacrifice the surviving repeatable information role or HP for a
  // smaller printed payment deficit in this first conservative experiment.
  if(value.information<baseline.information||value.hp<baseline.hp)continue;
  const better=value.payment<bestValue.payment||
    value.payment===bestValue.payment&&value.information>bestValue.information;
  if(better){best=a;bestValue=value;}
 }
 return best;
}
module.exports={chooseRoleEvolution};
