'use strict';
// Conservative public-board approximation. No guessed draws or actual RNG.
// Unsupported attacks contribute no evidence, not a claim of zero strength.
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=t=>t==='無色'||t==='C';
const ordinary=e=>e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&types.has(e.energyType);
function estimate(card){
 if(!card||!Array.isArray(card.attacks)||!Array.isArray(card.energyCards))return null;
 const energies=card.energyCards.filter(ordinary).map(e=>e.energyType);
 // Special energy units are unknown: count only known ordinary units.
 // If the known units cannot pay an attack, do not estimate its deficit
 // while an unsupported attached energy could change it.
 const unknownEnergy=energies.length!==card.energyCards.length;
 let best=null;
 for(const a of card.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless(t))||!/^\d+$/.test(String(a.damage)))continue;
  const pool=[...energies];let missing=0;
  for(const t of a.cost.filter(t=>!colorless(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(colorless).length-pool.length);
  if(unknownEnergy&&missing>0)continue;
  const v=Math.min(1,Number(a.damage)/300)/(1+missing)**2;
  best=best===null?v:Math.max(best,v);
 }
 return best;
}
function difference(a,b){return a===null||b===null?0:a-b;}
function reserveScore(p){
 const known=(p.bench||[]).filter(c=>c&&c.damage<c.hp).map(estimate).filter(v=>v!==null).sort((a,b)=>b-a);
 return known.length?Math.min(1,known[0]+.35*(known[1]||0)):p.bench.length===0?0:null;
}
function visibleEvolution(p){
 let best=0,known=0;
 for(const c of [p.active,...p.bench].filter(x=>x&&x.damage<x.hp)){
  const before=estimate(c);if(before===null)continue;
  for(const e of p.hand||[]){
   if(e.kind!=='pokemon'||!e.evolvesFrom||e.evolvesFrom!==(c.species||c.name))continue;
   const after=estimate({...e,energyCards:c.energyCards});
   if(after===null)continue;known++;best=Math.max(best,after-before);
  }
 }
 return {best:best*.5,known};
}
function evaluatePartial(state,id){
 const base=evaluateTeacherBoard(state,id);
 const own=state.players.find(p=>p.id===id),opp=state.players.find(p=>p.id!==id);
 const a=estimate(own.active),b=estimate(opp.active),ar=reserveScore(own),br=reserveScore(opp);
 const evo=visibleEvolution(own);
 // A public player only knows its own hand; do not manufacture opposing
 // evolution cards. Own visible evolution is a preparation potential,
 // not a legal or immediate evolution claim.
 const terms={...base.terms,active:.14*difference(a,b),reserves:.14*difference(ar,br),evolution:.04*evo.best};
 const value=Math.max(-.95,Math.min(.95,Object.values(terms).reduce((s,v)=>s+v,0)));
 return {value,terms,coverage:{active:a!==null&&b!==null,reserves:ar!==null&&br!==null,evolution:evo.known>0},readinessComplete:base.readinessComplete};
}
module.exports={estimate,evaluatePartial};
