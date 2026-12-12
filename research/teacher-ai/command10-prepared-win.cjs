'use strict';
// Research only. Find a deterministic same-turn preparation plus an
// ordinary public multi-KO win. No hidden cards or future draws.
function findPreparedWin(input,services,expired=()=>false){
 const g=input?.observation,legal=input?.legalActions,actor=g?.turnPlayer;
 const unknown=(reason,transitions=0,probes=0)=>({known:false,reason,transitions,probes});
 if(!g||!Array.isArray(legal)||!g.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||
 g.pendingPrizeSelection||g.pendingReferenceChoice||Object.hasOwn(g,'referenceRngState')||
 g.players.some(p=>p.deck?.length||p.prizeCards?.length||(p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))))return unknown('nonpublic_or_pending');
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active)return unknown('missing_field');
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const alloc=a=>a.type==='attack_turn'&&a.selections?.allocation;
 let probes=0,transitions=0;
 // If an immediate legal exact winning move exists, use it first.
 for(const move of legal.filter(alloc).slice(0,24)){
  if(expired())return unknown('deadline',transitions,probes);
  let p;try{p=services.project(g,actor,move);}catch{continue;}probes++;
  if(expired())return unknown('deadline',transitions,probes);
  if(p?.known&&p.win&&p.targets?.length>=2)return {known:true,first:move,attack:move,prediction:p,transitions,probes,direct:true};
 }
 // Basic energy attachment and canonical retreat only, never arbitrary
 // supporter/ability or a private chance effect. Bound duplicate energy
 // choices, keep distinct targets and paid retreat cost sets.
 const seen=new Set(),preps=[];
 for(const a of legal){
  if(a.type!=='retreat'&&a.type!=='attach_energy')continue;
  const e=a.type==='attach_energy'?own.hand?.[a.cardIndex]:null;
  if(a.type==='attach_energy'&&(!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.energyType))continue;
  const key=a.type==='attach_energy'?JSON.stringify([a.type,a.target,e.energyType]):JSON.stringify(a);
  if(seen.has(key))continue;seen.add(key);preps.push(a);
 }
 for(const first of preps.slice(0,12)){
  if(expired())return unknown('deadline',transitions,probes);
  let next;try{next=services.transition(g,actor,first);}catch{continue;}
  if(!next||next.turnPlayer!==actor||next.turnNumber!==g.turnNumber||next.status!=='active'||next.phase!=='main'||
   next.pendingPrizeSelection||next.pendingReferenceChoice||Object.hasOwn(next,'referenceRngState')||
   next.players.some(p=>p.deck?.length||p.prizeCards?.length||(p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))))continue;
  // Preparations must leave prize counts and opposing field unchanged.
  const nextEnemy=next.players.find(p=>p.id!==actor),nextOwn=next.players.find(p=>p.id===actor);
  if(!nextOwn||!nextEnemy||nextOwn.prizes!==own.prizes||nextEnemy.prizes!==enemy.prizes||
     !same([nextEnemy.active,nextEnemy.bench],[enemy.active,enemy.bench]))continue;
  transitions++;
  let options;try{options=services.options(next,actor,8);}catch{continue;}
  for(const attack of options.filter(alloc).slice(0,8)){
   if(expired())return unknown('deadline',transitions,probes);
   let prediction;try{prediction=services.project(next,actor,attack);}catch{continue;}
   probes++;
   if(expired())return unknown('deadline',transitions,probes);
   if(prediction?.known&&prediction.win&&prediction.targets?.length>=2)
    return {known:true,first,attack,prediction,transitions,probes,direct:false,qualification:'projected route; canonical continuation verification required'};
  }
 }
 return unknown('no_proven_route_in_bounded_menu',transitions,probes);
}
module.exports={findPreparedWin};
