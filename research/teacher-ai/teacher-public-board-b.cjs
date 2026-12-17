'use strict';
// Research-only public board evaluator B. Same weights as A; the only
// intentional change is isolating incomplete readiness per attack / Pokemon.
// Printed readiness remains a heuristic, not an attack-legality or win proof.
const assert=require('node:assert/strict');
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=t=>t==='無色'||t==='C';
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const numeric=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
const special=e=>e?.isSpecial||e?.special||e?.cardType==='SPECIAL_ENERGY';
function energy(c,resolveUnits){
 const cards=c.energyCards;
 if(!Array.isArray(cards))return {units:[],unknown:true};
 if(resolveUnits){
  const resolved=resolveUnits(c);
  const units=resolved?.units;
  // An empty unit list cannot distinguish unsupported special energy from
  // confirmed inactive energy; caller must explicitly certify coverage.
  if(resolved?.complete===true&&Array.isArray(units)&&units.every(u=>Array.isArray(u)&&u.length&&u.every(t=>types.has(t)||colorless(t))))
   return {units,unknown:false};
 }
 return {units:cards.filter(e=>e&&!special(e)&&types.has(e.energyType)).map(e=>[e.energyType]),
  unknown:cards.some(e=>!e||special(e)||!types.has(e.energyType))};
}
function deficit(cost,units){
 const typed=cost.filter(t=>!colorless(t));
 const assignment=Array(units.length).fill(-1);
 const place=(i,seen)=>units.some((u,j)=>{
  if(seen.has(j)||!u.includes(typed[i]))return false;
  seen.add(j);
  if(assignment[j]!==-1&&!place(assignment[j],seen))return false;
  assignment[j]=i;return true;
 });
 let match=0;
 for(let i=0;i<typed.length;i++)if(place(i,new Set()))match++;
 return typed.length-match+Math.max(0,cost.length-typed.length-(units.length-match));
}
function readiness(c,resolveUnits){
 if(!Array.isArray(c.attacks))return {value:0,unknown:true,ready:false};
 const e=energy(c,resolveUnits);
 let value=0,unknown=e.unknown,ready=false;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless(t))||
     !/^\d+$/.test(String(a.damage))||a.plan?.costOverride){unknown=true;continue;}
  const missing=deficit(a.cost,e.units),power=clamp(Number(a.damage)/300,0,1);
  value=Math.max(value,power/(1+missing)**2);
  if(!missing&&power>0)ready=true;
 }
 return {value,unknown,ready};
}
function side(p,own,resolveUnits){
 assert(numeric(p.prizes,0,6)&&Array.isArray(p.bench)&&Array.isArray(p.hand),'invalid player snapshot');
 const roster=[p.active,...p.bench].filter(Boolean);
 assert(roster.length&&roster.every(c=>numeric(c.hp,1,1000)&&numeric(c.damage,0,10000)),'invalid field snapshot');
 const live=roster.filter(c=>c.damage<c.hp);
 const entries=live.map(c=>({c,...readiness(c,resolveUnits)}));
 // Unknown enemy hand never counts as proof that no evolution exists.
 // Evolution is the observable own-hand option only; this is not legality.
 let evolution=0,evolutionUnknown=!own;
 if(own)for(const row of entries){
  for(const hand of p.hand.filter(h=>h.kind==='pokemon'&&h.evolvesFrom===(row.c.species||row.c.name))){
   const next=readiness({...hand,energyCards:row.c.energyCards},resolveUnits);
   evolutionUnknown||=next.unknown||row.unknown;
   if(!next.unknown&&!row.unknown)evolution=Math.max(evolution,Math.max(0,next.value-row.value)*.5);
  }
 }
 const reserve=entries.filter(r=>r.c!==p.active).map(r=>r.value).sort((a,b)=>b-a);
 return {prizes:p.prizes,survival:Math.min(1,live.length/3),
  hp:live.length?live.reduce((s,c)=>s+(c.hp-c.damage)/c.hp,0)/live.length:0,
  active:entries.find(r=>r.c===p.active)?.value||0,
  reserves:Math.min(1,(reserve[0]||0)+.35*(reserve[1]||0)),evolution,
  unknownPokemon:entries.filter(r=>r.unknown).length,evolutionUnknown};
}
function evaluatePublicBoardB(state,actor,{resolveUnits}={}){
 assert(state?.status==='active'&&!state.pendingPrizeSelection&&!state.pendingReferenceChoice,'unresolved or nonactive position');
 assert(Array.isArray(state.players)&&state.players.length===2,'two players required');
 assert(!Object.hasOwn(state,'referenceRngState')&&!state.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)),'private policy observation');
 const a=state.players.find(p=>p.id===actor),b=state.players.find(p=>p.id!==actor);assert(a&&b,'player missing');
 const own=side(a,true,resolveUnits),opp=side(b,false,resolveUnits);
 const terms={prize:.45*(opp.prizes-own.prizes)/6,survival:.15*(own.survival-opp.survival),hp:.08*(own.hp-opp.hp),
  active:.14*(own.active-opp.active),reserves:.14*(own.reserves-opp.reserves),evolution:.04*own.evolution};
 return {value:clamp(Object.values(terms).reduce((x,y)=>x+y,0),-.95,.95),terms,
  coverage:{ownUnknownPokemon:own.unknownPokemon,opponentUnknownPokemon:opp.unknownPokemon,ownEvolutionUnknown:own.evolutionUnknown,opponentEvolutionUnknown:true},
  annotationApproved:false,adoptionApproved:false};
}
// C1: stage-sensitive weights for the six measured terms only.
// Unimplemented control and future-win terms are not fabricated.
const stageWeights={early:[5,6,4,25,25,25],middle:[10,9,6,25,15,10],late:[15,6,4,20,5,5]};
function evaluatePublicBoardC(state,actor,options={}){
 const base=evaluatePublicBoardB(state,actor,options);
 const own=side(state.players.find(p=>p.id===actor),true,options.resolveUnits);
 const opp=side(state.players.find(p=>p.id!==actor),false,options.resolveUnits);
 const stage=options.stage|| (Math.min(own.prizes,opp.prizes)<=2?'late':Math.min(own.prizes,opp.prizes)<=4||Math.max(own.active,opp.active)>=.6?'middle':'early');
 const keys=['prize','survival','hp','active','reserves','evolution'],old=[.45,.15,.08,.14,.14,.04],weights=stageWeights[stage];
 const terms=Object.fromEntries(keys.map((k,i)=>[k,base.terms[k]/old[i]*weights[i]/100]));
 return {...base,stage,terms,value:clamp(Object.values(terms).reduce((a,b)=>a+b,0),-.95,.95),unimplementedWeight:100-weights.reduce((a,b)=>a+b,0)};
}
module.exports={evaluatePublicBoardB,evaluatePublicBoardC};
