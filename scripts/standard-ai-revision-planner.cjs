'use strict';
// Prioritize hypotheses from completed development evidence; never generate or approve a deployed policy.
function planRevision(groups,promising){
 const check=(cond,msg)=>{if(!cond)throw Error(msg)};
 const seen=new Set(),ids=new Set();
 const totals={positions:0,better:0,worse:0,equal:0,candidates:0};
 const buckets=new Map();
 function issue([old,next,axis]){
  if(axis==="resource_cost"&&["bench_basic","evolve"].includes(old))return {id:"development-before-resource-cost",hypothesis:"The value of developing multiple attackers or completing evolution may be undercounted when compared with hand and bench cost.",experiment:"Compare reserve depth, evolution progress, bench slot opportunity cost and preservation of useful preparation."};
  if(axis==="resource_cost"&&old==="play_supporter")return {id:"supporter-opportunity-value",hypothesis:"Resource-cost ties may omit benefits of using the once-per-turn supporter.",experiment:"Compare supporter use with retention using legal public previews; retain the baseline for unknown benefits."};
  if(old==="attach_energy"||next==="attach_energy")return {id:"attachment-and-readiness",hypothesis:"Visible attack readiness and longer-term attachment value may disagree.",experiment:"Compare useful attachment and holding energy using legal attack/evolution routes."};
  if(old==="retreat"||next==="retreat")return {id:"wall-and-return-route",hypothesis:"Retreat cost and future attacker availability may be incompletely represented.",experiment:"Compare survival, payment, future readiness and return paths."};
  return {id:"other-public-plan",hypothesis:"Public-only continuation evaluation may omit an action's later value.",experiment:"Inspect deterministic legal continuations and preserve baseline when uncertain."};
 }
 check(Array.isArray(groups)&&Array.isArray(promising)&&groups.length>0,"missing evidence");
 for(const g of groups){
  check(Array.isArray(g.family)&&g.family.length===3&&g.family.every(x=>typeof x==="string"&&x),"invalid family");
  const k=JSON.stringify(g.family);check(!seen.has(k),"duplicate family");seen.add(k);
  for(const key of Object.keys(totals)){check(Number.isSafeInteger(g[key])&&g[key]>=0,"invalid counts");totals[key]+=g[key];}
  check(g.positions>0&&g.better+g.worse+g.equal===8*g.positions&&g.candidates<=g.positions,"inconsistent paired coverage");
  check(Number.isSafeInteger(g.matches)&&g.matches>0&&g.matches<=g.positions&&Number.isSafeInteger(g.decks)&&g.decks>0&&g.decks<=g.matches,"invalid diversity");
  const i=issue(g.family),b=buckets.get(i.id)||{...i,positions:0,better:0,worse:0,equal:0,families:[]};
  for(const key of ["positions","better","worse","equal"])b[key]+=g[key];
  b.families.push({family:g.family,positions:g.positions,better:g.better,worse:g.worse,equal:g.equal});
  buckets.set(i.id,b);
 }
 const matchSet=new Set();
 for(const p of promising){
  check(typeof p.matchId==="string"&&typeof p.decisionId==="string"&&!ids.has(p.decisionId),"duplicate promising decision");ids.add(p.decisionId);matchSet.add(p.matchId);
  check(p.better>=4&&p.worse===0&&p.better<=8,"invalid promising outcome");
  check(seen.has(JSON.stringify([p.oldType,p.nextType,p.dimension])),"unknown promising family");
 }
 check(promising.length===totals.candidates,"candidate coverage mismatch");
 const proposals=[...buckets.values()].filter(b=>b.worse>0).sort((a,b)=>b.worse-a.worse||a.id.localeCompare(b.id)).map(b=>({...b,status:"hypothesis_only",next:"validate_common_rule_in_development"}));
 return {version:1,scope:"development_only",totals,distinctPromisingMatches:matchSet.size,proposals,adoptionApproved:false,publicationAuthorized:false};
}
module.exports={planRevision};
