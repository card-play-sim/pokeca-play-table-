'use strict';
// Research evaluator: used only as a delta within the same actor's tree.
// Preserve prize, survival and HP terms; never replace terminal proof.
// The attack route is a bounded static heuristic, not a simulated win.
const {describePrizePlans}=require('./v260-prize-plan.cjs');
const {rankPrizeRoutes}=require('./v260-prize-route.cjs');
function createPrizePlanEvaluator(runtime,legacy,{expired=()=>false}={}){
 const cache=new WeakMap();
 return (g,actor)=>{
  const old=legacy(g,actor);
  if(expired())return old;
  if(g.turnPlayer!==actor)return old;
  if(cache.has(g))return cache.get(g);
  const plan=describePrizePlans(g,actor,runtime);
  if(!plan||expired())return old;
  // Zero known lines is not the same as a switch back to a different
  // scoring scale. Missing lines remain unknown, with no invented power.
  const route=rankPrizeRoutes(plan);
  if(expired())return old;
  const norm=x=>Math.min(1,Math.max(0,(x?.score||0)/300));
  const terms={prize:old.terms.prize,survival:old.terms.survival,hp:old.terms.hp,
   primary:.14*norm(plan.primary),reserve:.10*norm(plan.reserve),
   objective:.08*(route?.primary?.score||0)};
  const result={value:Math.max(-.95,Math.min(.95,Object.values(terms).reduce((a,b)=>a+b,0))),
   terms,route,knownPrimary:Boolean(plan.primary),nominalOnly:true,legacyComplete:old.readinessComplete};
  cache.set(g,result);return result;
 };
}
module.exports={createPrizePlanEvaluator};
