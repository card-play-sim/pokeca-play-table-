'use strict';
// Public, structural development estimate only. Does not promise draws,
// evolution legality, attack damage, or survival in a future turn.
function routeRankBonus(g,own,rival,action){
 const hand=own.hand||[], roster=[own.active,...(own.bench||[])].filter(Boolean);
 const key=c=>c?.id||c?.cardId, species=c=>c?.species||c?.name;
 const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
 const ordinary=e=>e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&types.has(e.energyType);
 const bound=(x,l,h)=>Math.max(l,Math.min(h,x));
 function route(mon,known=hand){
  if(!mon||mon.damage>=mon.hp)return null;
  const attached=mon.energyCards||[];
  if(attached.some(e=>!ordinary(e)))return null;
  let best=0,observed=false;
  function walk(card,depth,used){
   for(const a of card.attacks||[]){
    if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||t==='無色'||t==='C')||!/^\d+$/.test(String(a.damage)))continue;
    const pool=attached.map(e=>e.energyType),needed=[];
    for(const t of a.cost.filter(t=>types.has(t))){const i=pool.indexOf(t);if(i<0)needed.push(t);else pool.splice(i,1);}
    const any=Math.max(0,a.cost.filter(t=>t==='無色'||t==='C').length-pool.length);
    const available=known.filter(ordinary).map(e=>e.energyType);
    for(const t of needed){const i=available.indexOf(t);if(i>=0)available.splice(i,1);else available.push('missing');}
    const unknown=available.filter(t=>t==='missing').length+Math.max(0,any-available.filter(t=>t!=='missing').length);
    const missing=needed.length+any;
    const turns=Math.max(depth,missing);
    // At most two future own turns are estimated, with no credit for guessed draws.
    const score=Math.min(300,Number(a.damage))*Math.pow(.72,turns)*Math.pow(.45,unknown)*(turns>2?.25:1);
    observed=true;best=Math.max(best,score);
   }
   if(depth===2)return;
   for(const c of known){if(c.kind==='pokemon'&&c.evolvesFrom&&c.evolvesFrom===species(card)&&!used.includes(c))walk(c,depth+1,[...used,c]);}
  }
  walk(mon,0,[]);return observed?best:null;
 }
 const active=own.active, reserves=roster.filter(c=>c!==active);
 const activeValue=route(active), reserveValue=Math.max(0,...reserves.map(c=>route(c)||0));
 const enemyHp=Math.max(0,(rival.active?.hp||0)-(rival.active?.damage||0));
 const activeHp=Math.max(0,(active?.hp||0)-(active?.damage||0));
 // Printed threat is only a coarse risk indicator, not a legal attack preview.
 const threat=Math.max(0,...(rival.active?.attacks||[]).map(a=>Number(a.damage)||0));
 const exposed=threat>=activeHp&&activeHp>0;
 const finishing=own.prizes<=1&&enemyHp>0;
 if(action.type==='attach_energy'){
  const energy=hand[action.cardIndex],target=action.target==='active'?active:own.bench?.[action.target];
  if(!ordinary(energy)||!target)return 0;
  const before=route(target), after=route({...target,energyCards:[...(target.energyCards||[]),energy]},hand.filter((_,i)=>i!==action.cardIndex));
  if(before===null||after===null)return 0;
  const gain=after-before, reserve=target!==active;
  // Do not suppress an attachment merely because printed attacks do not use it:
  // an ability or unsupported effect may be its purpose.
  const risk=reserve&&exposed&&!finishing?1.35:1;
  return bound(gain*.55*risk, -12,36);
 }
 if(action.type==='bench_basic'){
  const card=hand.find(c=>key(c)===action.cardId);if(!card)return 0;
  const potential=route(card);if(potential===null)return 0;
  if(!reserves.length)return 12;
  return bound((potential-reserveValue)*.2,-8,22);
 }
 if(action.type==='evolve'){
  const c=hand.find(x=>key(x)===action.cardId),target=roster.find(x=>key(x)===action.targetInstanceId);
  if(!c||!target)return 0;
  const before=route(target),after=route({...c,energyCards:target.energyCards||[],damage:target.damage},hand.filter(x=>x!==c));
  return before===null||after===null?0:bound((after-before)*.35,-8,25);
 }
 if(action.type==='retreat'){
  const c=reserves.find(x=>key(x)===action.benchInstanceId),v=route(c);
  if(v===null||activeValue===null)return 0;
  return bound((v-activeValue)*.15-(action.energyIds?.length||0)*5,-15,18);
 }
 return 0;
}
module.exports={routeRankBonus};
