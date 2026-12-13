'use strict';
// Offline teacher heuristic for engine snapshot-shaped data. Not an engine
// transition adapter. Printed readiness is not a legal attack or actual damage.
const assert=require('node:assert/strict');
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=new Set(['無色','C']);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const number=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
function readiness(c){
 if(!Array.isArray(c.attacks)||!c.attacks.length||!Array.isArray(c.energyCards))return null;
 if(c.energyCards.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!types.has(e.energyType)))return null;
 let best=0;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless.has(t))||!/^\d+$/.test(String(a.damage)))return null;
  const pool=c.energyCards.map(e=>e.energyType);let missing=0;
  for(const t of a.cost.filter(t=>!colorless.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(t=>colorless.has(t)).length-pool.length);
  best=Math.max(best,clamp(Number(a.damage)/300,0,1)/(1+missing)**2);
 }
 return best;
}
function side(p){
 assert(number(p.prizes,0,6)&&Array.isArray(p.bench)&&Array.isArray(p.hand),'invalid player snapshot');
 const roster=[p.active,...p.bench].filter(Boolean);
 assert(roster.length>0&&roster.every(c=>number(c.hp,1,1000)&&number(c.damage,0,10000)),'invalid field snapshot');
 const live=roster.filter(c=>c.damage<c.hp);
 const ready=live.map(c=>readiness(c));
 const evolved=live.map((c,i)=>{
  const routes=p.hand.filter(e=>e.kind==='pokemon'&&e.evolvesFrom&&e.evolvesFrom===(c.species||c.name));
  if(!routes.length)return 0;
  const values=routes.map(e=>readiness({...e,energyCards:c.energyCards}));
  if(values.some(v=>v===null)||ready[i]===null)return null;
  // Potential only; does not claim legal or immediate evolution.
  return Math.max(0,...values.map(v=>v-ready[i]))*.5;
 });
 const complete=ready.every(v=>v!==null)&&evolved.every(v=>v!==null);
 const reserves=live.filter(c=>c!==p.active).map(c=>ready[live.indexOf(c)]).sort((a,b)=>(b??0)-(a??0));
 return {prizes:p.prizes,survival:Math.min(1,live.length/3),hp:live.length?live.reduce((sum,c)=>sum+(c.hp-c.damage)/c.hp,0)/live.length:0,
  active:live.includes(p.active)?ready[live.indexOf(p.active)]:0,
  reserves:complete?Math.min(1,(reserves[0]||0)+.35*(reserves[1]||0)):null,
  evolution:complete?Math.max(0,...evolved):null,complete};
}
function evaluateTeacherBoard(state,teacherId){
 assert(state?.status==='active'&&!state.pendingPrizeSelection&&!state.pendingReferenceChoice,'unresolved or nonactive position');
 assert(Array.isArray(state.players)&&state.players.length===2,'two players required');
 const a=state.players.find(p=>p.id===teacherId),b=state.players.find(p=>p.id!==teacherId);assert(a&&b,'teacher perspective missing');
 const own=side(a),opp=side(b),complete=own.complete&&opp.complete;
 const terms={prize:.45*(opp.prizes-own.prizes)/6,survival:.15*(own.survival-opp.survival),hp:.08*(own.hp-opp.hp),active:0,reserves:0,evolution:0};
 // If either side has unmodeled attack costs, omit readiness for BOTH sides.
 if(complete){terms.active=.14*(own.active-opp.active);terms.reserves=.14*(own.reserves-opp.reserves);terms.evolution=.04*(own.evolution-opp.evolution);}
 return {value:clamp(Object.values(terms).reduce((a,b)=>a+b,0),-.95,.95),terms,readinessComplete:complete,annotationApproved:false,adoptionApproved:false};
}
module.exports={evaluateTeacherBoard};


// Public per-card readiness for the research candidate. Legacy callers retain
// their frozen evaluator until they explicitly supply the canonical runtime.
function unpaidUnits(cost, available) {
  const typed = cost.filter(t => !colorless.has(t));
  const assignment = Array(available.length).fill(-1);
  function place(i, seen) {
   return available.some((unit,j)=>{
    if (seen.has(j)||!unit.includes(typed[i])) return false;
    seen.add(j);
    if (assignment[j]>=0&&!place(assignment[j],seen)) return false;
    assignment[j]=i;
    return true;
   });
  }
  const matched=typed.reduce((n,_,i)=>n+Number(place(i,new Set())),0);
  return {typed:typed.length-matched, colorless:Math.max(0,cost.length-typed.length-(available.length-matched))};
 }

function createPublicBoardEvaluator(runtime, {expired = () => false} = {}) {
 const cache = new WeakMap(), potentialCache = new WeakMap();
 const id = card => card?.instanceId ?? card?.id;
 const field = side => [side.active, ...side.bench].filter(Boolean);
 const units = new WeakMap();
 function supplied(card) {
  if (!units.has(card)) units.set(card, runtime.energyUnits(card));
  return units.get(card);
 }
 function cardValue(state, actor, card, exact = false) {
  if (!card || card.damage>=card.hp) return {score:0, damage:null, known:false, threat:0};
  let estimates = potentialCache.get(state);
  if (!estimates) potentialCache.set(state, estimates = new Map());
  const key = JSON.stringify([actor,id(card),card.damage,card.hp,card.statusCondition,card.energyCards?.map(id),card.tools?.map(id),exact]);
  if (estimates.has(key)) return estimates.get(key);
  if (expired()) return null;
  const rows = runtime.publicReadiness(state,actor,card,exact);
  let best = null;
  for (const row of rows) {
   if (!Array.isArray(row.cost)) continue;
   const need = row.paid ? {typed:0,colorless:0} : unpaidUnits(row.cost,supplied(card));
   const distance = need.typed*1.35+need.colorless;
   const readiness = 1/(1+distance)**1.65;
   const known = Number.isFinite(row.amount), damage = known?row.amount:null;
   const power = known ? clamp(damage/300,0,1) : null;
   // Unknown damage retains energy-readiness credit and a separate null
   // damage value. Support is useful without masquerading as a main attack.
   const capacity = power===null ? .33 : power>0 ? .16+.84*power : row.support ? .16 : 0;
   const score = clamp(readiness*capacity-.018*(row.payment||0),0,1);
   const threat = row.hit?.exact ? clamp((row.hit.damage/300)*.45+(row.hit.prizes||0)*.25,0,1) : 0;
   if (!best || score>best.score || score===best.score && known && !best.known) best = {score,damage,known,threat,need,paid:row.paid};
  }
  best ??= {score:.12,damage:null,known:false,threat:0};
  estimates.set(key,best);
  return best;
 }
 function inspect(state, side) {
  const live = field(side).filter(card=>card.hp>card.damage);
  const ownView = side.id===state.turnPlayer;
  const active = live.includes(side.active)?cardValue(state,side.id,side.active,ownView):null;
  const bench = live.filter(card=>card!==side.active).map(card=>cardValue(state,side.id,card)).filter(Boolean);
  const reserves = bench.map(value=>value.score).sort((a,b)=>b-a);
  let evolution = 0;
  if (ownView) for (const card of live) {
   const before = cardValue(state,side.id,card);
   for (const next of side.hand.filter(c=>c.kind==='pokemon'&&c.evolvesFrom&&(c.evolvesFrom===(card.species||card.name)))) {
    const potential = cardValue(state,side.id,{...next,energyCards:card.energyCards,damage:card.damage});
    if (before && potential) evolution = Math.max(evolution, Math.max(0,potential.score-before.score)*.5);
   }
  }
  return {active,bench,reserves:Math.min(1,(reserves[0]||0)+.35*(reserves[1]||0)),evolution,
   handCount:side.handCount??side.hand.length};
 }
 function evaluate(state, actor) {
  let byActor=cache.get(state);
  if (!byActor) cache.set(state,byActor=new Map());
  if (byActor.has(actor)) return byActor.get(actor);
  const fallback = evaluateTeacherBoard(state,actor);
  if (expired()||Object.hasOwn(state,'referenceRngState')||state.players.some(side =>
     side.deck?.length||side.prizeCards?.length||side.id!==state.turnPlayer&&(side.hand?.length||side.strategyDeckProfile))) return fallback;
  const own=inspect(state,state.players.find(side=>side.id===actor));
  const rival=inspect(state,state.players.find(side=>side.id!==actor));
  if (expired()) return fallback;
  const threat = side => side.active?.threat || 0;
  const terms={...fallback.terms,
   active:.14*((own.active?.score||0)-(rival.active?.score||0)),
   reserves:.14*(own.reserves-rival.reserves),
   evolution:.04*(own.evolution-rival.evolution),
   hand:.035*(Math.min(own.handCount,8)-Math.min(rival.handCount,8))/8,
   exchange:.045*(threat(own)-threat(rival))};
  const result={...fallback,value:clamp(Object.values(terms).reduce((a,b)=>a+b,0),-.95,.95),terms,
   readinessComplete:[own,rival].every(side=>[side.active,...side.bench].every(v=>!v||v.known)),
   readiness:{own,rival}};
  byActor.set(actor,result);
  return result;
 }
 return {evaluate,cardValue};
}
module.exports.createPublicBoardEvaluator=createPublicBoardEvaluator;
module.exports.unpaidUnits=unpaidUnits;
