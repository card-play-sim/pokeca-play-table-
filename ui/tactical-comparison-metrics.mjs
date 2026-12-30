// Bounded outcome explanation. Never emit raw state, cards or actions.
const axes=new Set(['prizes','readiness','evolution','material','damage','board','lock','enemy_readiness','reply_prize_risk','primary_route_preparation','backup_route_preparation']);
const reasons=new Set(['terminal_outcome','consistent_metric_dominance','equal_measured_outcomes','tradeoff_not_dominated','unsupported_energy_cost','strategic_role_tradeoff','role_outcome_unresolved']);
const phases=new Set(['reply','next']);
export function compactComparison(outcomes,preferredDirection){
 if(!Array.isArray(outcomes)||outcomes.length!==2||![1,-1].includes(preferredDirection))return [];
 return outcomes.map(o=>{
  const v=o.evaluation??o;
  // Order comparison is forward-minus-reversed and target comparison
  // after-minus-before. Orient each result toward the preferred action.
  const changes=[...(v.changes??[]),...(v.strategy?.benefits??[]),...(v.strategy?.costs??[])];
  const metrics=[];
  for(const c of changes){
   if(!axes.has(c.axis)||!phases.has(c.phase)||!Number.isFinite(c.delta)||Math.abs(c.delta)>10000)continue;
   const item={axis:c.axis,phase:c.phase,delta:c.delta*preferredDirection};
   if(!metrics.some(m=>m.axis===item.axis&&m.phase===item.phase&&m.delta===item.delta))metrics.push(item);
  }
  return {reasons:(v.reasons??[]).filter(r=>reasons.has(r)).slice(0,8),metrics:metrics.slice(0,24)};
 });
}
