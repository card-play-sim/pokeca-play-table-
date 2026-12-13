'use strict';
// Research-only target combination planner. Scores hypothetical routes,
// never legal attack proofs. No assumed future draw or opponent pass.
function rankPrizeRoutes(plan){
 if(!plan||!Number.isInteger(plan.remainingPrizes)||plan.remainingPrizes<1||plan.remainingPrizes>6)return null;
 const remaining=plan.remainingPrizes,ranked=[];
 for(const line of plan.lines){
  // Each distinct target can be credited once. This is a static planning
  // heuristic: opponent promotion, resistance, effects and retaliation
  // can change the route. Bench access is charged separately.
  const seen=new Set(),targets=line.targets.filter(t=>{
   if(!t.target||seen.has(t.target)||!Number.isInteger(t.prizeCredit)||t.prizeCredit<1||
      !Number.isFinite(t.nominalHits)||t.nominalHits<1)return false;
   seen.add(t.target);return true;
  });
  const states=new Map([[0,{effort:0,targets:[]}]]);
  for(const t of targets){
   for(const [n,old] of [...states]){
    const next=Math.min(remaining,n+t.prizeCredit);
    if(next===n)continue;
    const effort=old.effort+t.nominalHits+(t.requiresAccess?1.5:0);
    if(!states.has(next)||effort<states.get(next).effort)
     states.set(next,{effort,targets:[...old.targets,t]});
   }
  }
  const credit=Math.max(...states.keys());if(!credit)continue;
  const result=states.get(credit),effort=result.effort+line.prepLowerBound+.65*line.missingAfterKnownHand;
  const score=Math.min(1,credit/Math.max(1,effort))*(credit/remaining);
  ranked.push({holder:line.holder,attacker:line.attacker,attack:line.attack,credit,
   complete:credit===remaining,effort,score,targets:result.targets});
 }
 ranked.sort((a,b)=>b.score-a.score||b.credit-a.credit||a.effort-b.effort);
 return {remaining,primary:ranked[0]||null,reserve:ranked.find(r=>r.holder!==ranked[0]?.holder)||null};
}
module.exports={rankPrizeRoutes};
