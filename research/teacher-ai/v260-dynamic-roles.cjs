'use strict';
// Research-only role descriptors. No hidden data, no invented attack legality.
// Printed payment distance is a heuristic, not a legal-action or damage proof.
const roleId=c=>c?.id||c?.cardId;
const roleField=p=>[p.active,...(p.bench||[])].filter(Boolean);
function roleInformation(record){
 const repeatable=new Set(['RECON','DASH','ABILITY_DRAW_CARDS','HAND_LIMIT_DRAW_ABILITY']);
 return (record?.abilities||[]).some(a=>{
  const p=a.plan;
  return repeatable.has(p?.mechanic)&&!p.selfKnockout&&
    (p.commands?.join(',')==='DRAW'||p.mechanic==='RECON'&&p.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK');
 });
}
function rolePayment(cost,units){
 if(!Array.isArray(cost)||!Array.isArray(units)||!cost.every(t=>['草','炎','水','雷','超','闘','悪','鋼','無色','C'].includes(t)))return null;
 const typed=cost.filter(t=>t!=='無色'&&t!=='C'),assign=Array(units.length).fill(-1);
 const place=(i,seen)=>units.some((u,j)=>{
  if(seen.has(j)||!u.includes(typed[i]))return false;
  seen.add(j);
  if(assign[j]>=0&&!place(assign[j],seen))return false;
  assign[j]=i;return true;
 });
 let matched=0;for(let i=0;i<typed.length;i++)if(place(i,new Set()))matched++;
 const colored=typed.length-matched,generic=Math.max(0,cost.length-typed.length-(units.length-matched));
 return {colored,generic,total:colored+generic};
}
function describeRoles(observation,actor,runtime){
 if(!observation?.referenceEffectValidation||observation.status!=='active'||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=observation.players.find(p=>p.id===actor);if(!own)return null;
 const rows=roleField(own).filter(c=>c.hp>c.damage).map(c=>{
  const r=runtime.record(c),units=runtime.energyUnits(c);
  const attacks=(r?.attacks||[]).map(a=>{
   const payment=rolePayment(a.cost,units);
   const damage=/^\d+$/.test(String(a.damage))?Number(a.damage):null;
   return {name:a.name,payment,printedDamage:damage,mechanic:a.plan?.mechanic??null};
  });
  const disruption=attacks.some(a=>a.mechanic==='ITEM_LOCK');
  const ranked=attacks.filter(a=>a.payment&&a.printedDamage!==null&&a.printedDamage>0)
   .sort((a,b)=>b.printedDamage/(1+b.payment.total)-a.printedDamage/(1+a.payment.total));
  const best=ranked[0]||null;
  const abilities=r?.abilities||[];
  return {id:roleId(c),active:c===own.active,remainingHP:c.hp-c.damage,information:roleInformation(r),
   itemLock:disruption,lockPayment:attacks.find(a=>a.mechanic==='ITEM_LOCK')?.payment??null,
   counterControl:abilities.some(a=>a.plan?.commands?.some(x=>['MOVE_DAMAGE_COUNTERS','PLACE_DAMAGE_COUNTERS'].includes(x))),
   selfSacrifice:abilities.some(a=>a.plan?.selfKnockout===true),
   knownEvolutions:own.hand.filter(h=>h.kind==='pokemon'&&h.evolvesFrom===(c.species||c.name)).length,
   best,attacks};
 });
 // Rank independently of card names. A future attacker is not a proven legal attacker.
 const candidates=rows.filter(x=>x.best).sort((a,b)=>b.best.printedDamage/(1+b.best.payment.total)-a.best.printedDamage/(1+a.best.payment.total)||b.remainingHP-a.remainingHP||Number(b.active)-Number(a.active));
 return {rows,primary:candidates[0]?.id??null,reserve:candidates[1]?.id??null,
   informationSources:rows.filter(x=>x.information).map(x=>x.id),
   itemLockSources:rows.filter(x=>x.itemLock).map(x=>x.id)};
}
module.exports={roleInformation,rolePayment,describeRoles};
