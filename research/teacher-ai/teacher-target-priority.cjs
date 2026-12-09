'use strict';
// Experimental strategic support proxy, not a claim of legal ability activation.
// Considers demand and redundant providers; the search evaluates actual successor
// states, never fabricates knockout actions or awards imaginary prizes.
const {inspectTeacherSupport}=require('./teacher-support-roles.cjs');
function supportPressure(state,actor,resolveRecord){
 const d=inspectTeacherSupport(state,actor,resolveRecord);
 if(d.candidates.some(c=>!c.recordResolved))return {complete:false,value:null};
 const roles=['draw','search','energy_acceleration'];
 const need={draw:d.demand.draw,search:d.demand.search,energy_acceleration:d.demand.energyAcceleration};
 const counts=Object.fromEntries(roles.map(r=>[r,d.candidates.filter(c=>c.effects.some(e=>e.source==='ability'&&e.roles.includes(r))).length]));
 // A second provider is worth less than the first. A single provider cannot
 // be counted repeatedly for duplicate effects. Unknown demand gets no credit.
 const demand={draw:need.draw==='high'?1:need.draw==='normal'?.25:0,search:need.search==='high'?1:need.search==='normal'?.25:0,energy_acceleration:need.energy_acceleration==='reserve_needs_energy'?1:0};
 const contributions=roles.map(r=>demand[r]*(counts[r]===0?0:counts[r]===1?1:1.25));
 return {complete:true,value:Math.min(1,contributions.reduce((a,b)=>a+b,0)/3.75),counts,scope:'offline_unverified_support_role_proxy',annotationApproved:false,adoptionApproved:false};
}
module.exports={supportPressure};
