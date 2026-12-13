'use strict';
// Research-only planning descriptors, not a legal action generator.
// No deck order, unknown hand contents, guessed draws, or assumed acceleration.
const {rolePayment}=require('./v260-dynamic-roles.cjs');
const planId=c=>c?.id||c?.cardId||c?.instanceId;
const planField=p=>[p.active,...(p.bench||[])].filter(c=>c&&c.hp>c.damage);
const planTypes=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const planBasic=c=>c?.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&planTypes.has(c.energyType);
function describePrizePlans(g,actor,runtime){
 if(!g?.referenceEffectValidation||g.status!=='active'||g.turnPlayer!==actor||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active)return null;
 const hand=own.hand,handEnergy=hand.filter(planBasic).map(e=>[e.energyType]),targets=planField(opp);
 const lines=[],unknown=[];
 const name=c=>c.species||c.name;
 const visibleRoutes=(c,used=[],depth=0)=>{
  const routes=[{card:c,used,depth}];
  if(depth>=2)return routes;
  for(let i=0;i<hand.length;i++){
   const h=hand[i];
   if(used.includes(i)||h.kind!=='pokemon'||!h.evolvesFrom||h.evolvesFrom!==name(c))continue;
   routes.push(...visibleRoutes(h,[...used,i],depth+1));
  }
  return routes;
 };
 for(const holder of planField(own)){
  const key=planId(holder);
  for(const route of visibleRoutes(holder)){
   const mon=route.depth?{...route.card,energyCards:holder.energyCards||[],damage:holder.damage}:holder;
   if(Number.isFinite(mon.hp)&&mon.hp<=holder.damage)continue;
   const r=runtime.record(mon);
   const units=runtime.energyUnits(mon);
   for(const a of r?.attacks||[]){
    const need=rolePayment(a.cost,units);
    if(!need||a.plan?.costOverride||!/^\d+$/.test(String(a.damage))){
     unknown.push({holder:key,card:r.name,attack:a.name,depth:route.depth});continue;
    }
    const power=Number(a.damage);if(power<=0)continue;
    const funded=rolePayment(a.cost,[...units,...handEnergy]);
    if(!funded)continue;
    // Optimistic lower bound on preparation turns, assuming one hand
    // attachment/turn, no acceleration and no evolution shortcut. Current
    // turn attachment/evolution availability is not inferred from this.
    const prepLowerBound=Math.max(need.total,route.depth);
    const outcomes=targets.map(t=>({
     target:planId(t),name:t.name,active:t===opp.active,
     nominalHits:Math.ceil((t.hp-t.damage)/power),
     // Printed prize class is not a canonical prize proof; omit if unknown.
     prizeClass:Number.isInteger(runtime.record(t)?.facts?.prizeCount)?runtime.record(t).facts.prizeCount:null
    }));
    const active=outcomes.find(x=>x.active);if(!active)continue;
    // Rank distinct targets as hypothetical routes only; bench access is not proved.
    const prizeRoutes=outcomes.filter(x=>x.prizeClass>0).map(x=>({...x,prizeCredit:Math.min(own.prizes,x.prizeClass),requiresAccess:!x.active,nominalEffort:prepLowerBound+x.nominalHits}));
    const score= Math.min(power,300)/(1+prepLowerBound+funded.total*.65)/(1+.18*Math.max(0,active.nominalHits-1));
    lines.push({holder:key,holderName:holder.name,attacker:r.name,attack:a.name,depth:route.depth,
     energyMissing:need.total,coloredMissing:need.colored,missingAfterKnownHand:funded.total,
     prepLowerBound,nominalDamage:power,activeHits:active.nominalHits,score,targets:prizeRoutes});
   }
  }
 }
 const per=new Map();
 for(const line of lines)if(!per.has(line.holder)||per.get(line.holder).score<line.score)per.set(line.holder,line);
 const ranked=[...per.values()].sort((a,b)=>b.score-a.score);
 return {remainingPrizes:own.prizes,opponentRemainingPrizes:opp.prizes,primary:ranked[0]||null,reserve:ranked[1]||null,
  lines,unknown,knownHandEnergy:handEnergy.length,fieldCount:planField(own).length};
}
module.exports={describePrizePlans};
