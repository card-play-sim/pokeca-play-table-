'use strict';
const roles=['candidate','control'];
const compareFailures=new Set(['missed_immediate_win','last_pokemon_self_knockout']);
const ratio=(count,total)=>({count,total,rate:total?count/total:null});

function matchMetrics(log){
 const byRole=Object.fromEntries(roles.map(role=>[role,{
  legalDecisions:0,confirmedMisplayDecisions:0,reviewDecisions:0,
  attackOpportunityTurns:0,attackTurnsConverted:0,attackContinuations:0,attackContinuationOpportunities:0
 }]));
 const ownTurns=Object.fromEntries(roles.map(role=>[role,new Map()]));
 for(const row of log){
  if(!row.result?.ok||row.result.diagnostic?.truncated)continue;
  const metrics=byRole[row.role];
  metrics.legalDecisions++;
  const findings=row.findings||[];
  if(findings.some(f=>compareFailures.has(f.type)))metrics.confirmedMisplayDecisions++;
  if(findings.some(f=>f.certainty==='review'))metrics.reviewDecisions++;
  const g=row.observation;
  if(g.turnPlayer!==row.actor||g.pendingPrizeSelection||g.pendingReferenceChoice)continue;
  const turns=ownTurns[row.role];
  const turn=turns.get(g.turnNumber)||{attack:false,option:false};
  turn.option||=row.candidates.some(a=>a.type==='attack_turn');
  turn.attack||=row.action?.type==='attack_turn';
  turns.set(g.turnNumber,turn);
 }
 for(const role of roles){
  const metrics=byRole[role];
  const turns=ownTurns[role];
  for(const [number,turn] of turns){
   if(turn.option)metrics.attackOpportunityTurns++;
   if(turn.attack&&turn.option)metrics.attackTurnsConverted++;
   const next=turns.get(number+2);
   if(!turn.attack||!next)continue;
   metrics.attackContinuationOpportunities++;
   if(next.attack)metrics.attackContinuations++;
  }
 }
 return byRole;
}
function summarizeMetrics(matches){
 return Object.fromEntries(roles.map(role=>{
  const sum={};
  for(const m of matches)for(const [k,v] of Object.entries(m[role]))sum[k]=(sum[k]||0)+v;
  return [role,{
   confirmedMisplays:ratio(sum.confirmedMisplayDecisions||0,sum.legalDecisions||0),
   strategicReviewFlags:ratio(sum.reviewDecisions||0,sum.legalDecisions||0),
   attacksWhenOffered:ratio(sum.attackTurnsConverted||0,sum.attackOpportunityTurns||0),
   attackContinuation:ratio(sum.attackContinuations||0,sum.attackContinuationOpportunities||0)
  }];
 }));
}
module.exports={matchMetrics,summarizeMetrics};
