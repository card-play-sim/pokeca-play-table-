'use strict';
// Offline research. Input is a resolved 60-card deck composition, not a shuffled
// deck or a live policy observation. Printed damage and energy fit are proxies,
// not legal attacks, deck strength, or a proven game plan.
const assert=require('node:assert/strict');
const TYPES=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const COLORLESS=new Set(['無色','C']);
const species=c=>c.species||c.name;
const parent=c=>c.evolvesFrom||null;
const basicEnergy=c=>c.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&TYPES.has(c.energyType);
function costGap(cost,supply){
 const pool={...supply};let missing=0;
 for(const t of cost.filter(t=>!COLORLESS.has(t))){if(pool[t]>0)pool[t]--;else missing++;}
 return missing+Math.max(0,cost.filter(t=>COLORLESS.has(t)).length-Object.values(pool).reduce((a,b)=>a+b,0));
}
function attackRows(c,supply){
 if(!Array.isArray(c.attacks))return {known:[],unknown:1};
 const known=[];let unknown=0;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>TYPES.has(t)||COLORLESS.has(t))||!/^\d+$/.test(String(a.damage))||!Number.isSafeInteger(Number(a.damage))){unknown++;continue;}
  known.push({printedDamage:Number(a.damage),energyCost:a.cost.length,missingBasicSupply:costGap(a.cost,supply)});
 }
 return {known,unknown};
}
function profileTeacherDeck(entries){
 assert(Array.isArray(entries)&&entries.length>0&&entries.every(e=>Number.isSafeInteger(e.count)&&e.count>0&&e.card&&typeof e.card.kind==='string'),'invalid resolved deck entries');
 assert.equal(entries.reduce((s,e)=>s+e.count,0),60,'60 cards required');
 const supply=Object.fromEntries([...TYPES].map(t=>[t,0]));let unknownEnergy=0;
 const pokemon=entries.filter(e=>e.card.kind==='pokemon');
 assert(pokemon.length&&pokemon.every(e=>typeof species(e.card)==='string'&&species(e.card).length&&(!parent(e.card)||typeof parent(e.card)==='string')),'invalid pokemon identity');
 for(const {card,count} of entries){if(basicEnergy(card))supply[card.energyType]+=count;else if(card.kind==='energy')unknownEnergy+=count;}
 const bySpecies=new Map();
 for(const e of pokemon){const key=species(e.card);if(!bySpecies.has(key))bySpecies.set(key,[]);bySpecies.get(key).push(e);}
 // Enumerate structural paths. Missing predecessors and cycles are not treated
 // as usable evolution lines. Special evolution effects are not modeled.
 function paths(e,seen=new Set()){
  const s=species(e.card);if(seen.has(s))return [];
  const prev=parent(e.card);if(!prev)return [[s]];
  const next=new Set([...seen,s]);return (bySpecies.get(prev)||[]).flatMap(p=>paths(p,next).map(xs=>[...xs,s]));
 }
 const candidates=pokemon.map(e=>{
  const c=e.card,s=species(c),routes=paths(e),{known,unknown}=attackRows(c,supply);
  const fit=known.filter(a=>a.missingBasicSupply===0);
  // Unknown attacks or special energy do not get invented values.
  const supportedDamage=Math.max(0,...fit.map(a=>a.printedDamage));
  const routeCopies=routes.length?Math.max(...routes.map(route=>Math.min(...route.map(n=>bySpecies.get(n).reduce((z,x)=>z+x.count,0))))):0;
  return {species:s,predecessor:parent(c),copies:e.count,routes,routeCopies,attacks:known,unknownAttacks:unknown,
   supportedPrintedDamage:supportedDamage,role:!routes.length?'unresolved_evolution_line':supportedDamage>0?'attack_candidate':unknown||unknownEnergy||c.ability||c.abilities?.length?'effect_review_required':'no_proven_damage_role'};
 });
 const attackers=candidates.filter(c=>c.role==='attack_candidate').sort((a,b)=>b.supportedPrintedDamage-a.supportedPrintedDamage||b.routeCopies-a.routeCopies||b.copies-a.copies||a.species.localeCompare(b.species));
 return {scope:'offline_deck_composition',basicSupply:supply,unknownEnergy,candidates,attackers,annotationApproved:false,adoptionApproved:false};
}
function planDevelopment(player,profile){
 assert(player&&Array.isArray(player.bench)&&Array.isArray(player.hand)&&Array.isArray(profile?.attackers),'invalid development input');
 const field=[player.active,...player.bench].filter(Boolean);
 return field.map((c,i)=>{
  const s=species(c),energies=c.energyCards;
  const known=Array.isArray(energies)&&energies.every(e=>basicEnergy({...e,kind:e.kind||'energy'}));
  const supply=Object.fromEntries([...TYPES].map(t=>[t,0]));
  if(known)for(const e of energies)supply[e.energyType]++;
  const routes=profile.attackers.flatMap(a=>a.routes.filter(r=>r.includes(s)).map(r=>{
   const rest=r.slice(r.indexOf(s)+1);
   const visible=rest.map((n,j)=>player.hand.some(h=>species(h)===n&&parent(h)===r[r.indexOf(s)+j]));
   const attacks=a.attacks.filter(x=>x.missingBasicSupply===0);
   // Avoid estimating color fit from the aggregate printed cost alone. Current
   // field readiness is measured only from the actual field card's attacks.
   return {target:a.species,remainingEvolutionStages:rest.length,visibleStages:visible.filter(Boolean).length,printedDamage:a.supportedPrintedDamage,routeCopies:a.routeCopies,attackOptions:attacks.length};
  })).sort((a,b)=>b.printedDamage-a.printedDamage||a.remainingEvolutionStages-b.remainingEvolutionStages||b.visibleStages-a.visibleStages);
  const current=known?attackRows(c,supply):null;
  return {location:i===0&&player.active?'active':'bench',species:s,routes,currentAttacks:current?.known??null,unknownCurrentAttacks:current?.unknown??null};
 });
}
module.exports={profileTeacherDeck,planDevelopment};
