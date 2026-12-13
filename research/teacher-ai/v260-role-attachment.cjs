'use strict';
// Research-only: compare visible energy preparation of distinct attack lines.
// A printed cost distance is not a proof of legal attack or future draw.
const {describeRoles,rolePayment}=require('./v260-dynamic-roles.cjs');
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...p.bench].filter(Boolean);
function attackLines(p,runtime){
 const result=[];
 for(const mon of field(p)){
  if(mon.damage>=mon.hp)continue;
  const ownRecord=runtime.record(mon);
  const evolutions=p.hand.filter(c=>c.kind==='pokemon'&&c.evolvesFrom&&(c.evolvesFrom===(mon.species||mon.name)));
  const options=[{card:mon,steps:0},...evolutions.map(c=>({card:{...c,energyCards:mon.energyCards||[]},steps:1}))];
  for(const {card,steps} of options){
   for(const a of runtime.record(card)?.attacks||[]){
    if(!/^\d+$/.test(String(a.damage))||Number(a.damage)<90||a.plan?.costOverride)continue;
    const d=rolePayment(a.cost,runtime.energyUnits(card));
    if(!d)continue;
    // Remaining attachments are a cost-unit heuristic, not a turn count.
    result.push({holder:id(mon),name:a.name,steps,missing:d.total,colored:d.colored,
     value:Math.min(300,Number(a.damage))/(1+d.total+steps*.8)**1.5});
   }
  }
 }
 return result;
}
function preparationValue(state,actor,runtime){
 const p=state.players.find(x=>x.id===actor),lines=attackLines(p,runtime);
 const per=new Map();
 for(const x of lines)if(!per.has(x.holder)||per.get(x.holder).value<x.value)per.set(x.holder,x);
 const ranked=[...per.values()].sort((a,b)=>b.value-a.value);
 return {primary:ranked[0]||null,reserve:ranked[1]||null,value:(ranked[0]?.value||0)+.45*(ranked[1]?.value||0)};
}
function chooseRoleAttachment(input,normal,runtime,{expired=()=>false,maxPreviews=10}={}){
 const g=input?.observation,actions=input?.legalActions,actor=g?.turnPlayer;
 const roles=describeRoles(g,actor,runtime);
 if(!roles||expired()||normal?.type!=='attach_energy'||!actions.includes(normal)||g.pendingPrizeSelection||g.pendingReferenceChoice)return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(own.prizes<=1||opp.prizes<=1||!own.active||!opp.active)return normal;
 // Never replace an attachment when the normal path enables a proven
 // immediate KO, or when the original card funds an available counter role.
 const target=a=>a.target==='active'?own.active:own.bench[a.target];
 const baseTarget=target(normal),baseEnergy=own.hand[normal.cardIndex];
 if(!baseTarget||baseEnergy?.isSpecial||baseEnergy?.special||!baseEnergy?.energyType)return normal;
 if(roles.rows.find(x=>x.id===id(baseTarget))?.counterControl)return normal;
 const candidates=actions.filter(a=>a.type==='attach_energy'&&own.hand[a.cardIndex]?.energyType===baseEnergy.energyType&&
 !own.hand[a.cardIndex]?.isSpecial&&!own.hand[a.cardIndex]?.special);
 const unique=new Map();
 for(const a of candidates)if(!unique.has(id(target(a))))unique.set(id(target(a)),a);
 unique.set(id(baseTarget),normal);
 if(unique.size<2||unique.size>maxPreviews)return normal;
 const score=a=>{
  if(expired())return null;
  const next=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!next)return null;
  const ownAfter=next.players.find(p=>p.id===actor);
  const hits=runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.map(m=>runtime.previewAIAttack(next,actor,m,{evaluateKnockout:true,publicEnergyMove:true}));
  const immediate=Math.max(0,...hits.filter(h=>h.exact&&Number.isFinite(h.damage)).map(h=>h.damage));
  const win=hits.some(h=>h.exact&&h.win);
  const ko=win||immediate>=opp.active.hp-opp.active.damage;
  const prep=preparationValue(next,actor,runtime);
  return {...prep,immediate,ko,win,active:ownAfter.active?.hp-ownAfter.active?.damage};
 };
 const base=score(normal);if(!base||base.ko||base.win)return normal;
 let best=normal,bestScore=base.value;
 for(const a of unique.values()){
  if(a===normal)continue;
  const v=score(a);if(!v||expired())return normal;
  if(v.immediate<base.immediate||v.active<base.active)continue;
  // Do not trade away the normal attachment's current primary line.
  if(base.primary?.missing===0&&v.primary?.missing!==0)continue;
  if(v.value>bestScore+12){best=a;bestScore=v.value;}
 }
 return best;
}
module.exports={attackLines,preparationValue,chooseRoleAttachment};
