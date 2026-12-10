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
