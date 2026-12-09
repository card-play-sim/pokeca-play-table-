'use strict';
// Development diagnostics only. Join saved public search evidence with
// independently checked paired-root results; never turn a correlation into a label.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const key=JSON.stringify;
const dimensions=['terminal_win','avoid_terminal_loss','net_prize_exchange','prizes_preserved','energy_preserved','development_preserved','next_attack_ready','next_attack_damage','future_development','immediate_damage','resource_cost'];
function compare(a,b){for(let i=0;i<Math.min(a.length,b.length);i++){if(a[i]!==b[i])return a[i]-b[i];}return a.length-b.length;}
function best(plans,action){
 return plans.filter(p=>key(p.first)===key(action)&&Array.isArray(p.vector)&&p.vector.length&&p.vector.every(Number.isFinite)).sort((a,b)=>compare(b.vector,a.vector))[0];
}
function analyze(ledger,replayRows){
 assert.equal(ledger.split,'development');assert.equal(ledger.adoptionApproved,false);assert.equal(ledger.publicationApproved,false);
 assert.equal(ledger.sourceRun,48189794119);
 assert.equal(ledger.positions,104);assert.equal(ledger.rows.length,ledger.positions);
 const changed=replayRows.filter(r=>r.changed===true);
 assert.equal(changed.length,ledger.positions);
 const lookup=new Map(changed.map(r=>[key([r.matchId,r.decisionId]),r]));
 assert.equal(lookup.size,changed.length,'duplicate replay position');
 const seen=new Set(),groups={},rows=[];
 for(const outcome of ledger.rows){
  const id=key([outcome.matchId,outcome.decisionId]);
  assert(!seen.has(id),'duplicate ledger position');seen.add(id);
  const r=lookup.get(id);assert(r,'missing search evidence');
  assert.equal(key(r.old),key(outcome.old));assert.equal(key(r.next),key(outcome.next));
  const plans=r.plans||[],old=best(plans,r.old),next=best(plans,r.next);
  let dimension='unresolved_search_evidence',index=null,oldValue=null,newValue=null;
  if(r.reason==='proven immediate win'||r.reason==='proven winning route')dimension='terminal_win';
  else if(old&&next){
   const i=next.vector.findIndex((v,j)=>v!==old.vector[j]);
   if(i>=0&&i<dimensions.length&&Number.isFinite(old.vector[i])&&next.vector[i]>old.vector[i]){
    dimension=dimensions[i];index=i;oldValue=old.vector[i];newValue=next.vector[i];
   }
  }
  const family=key([r.old.type,r.next.type,dimension]);
  const g=groups[family]??={positions:0,complete:0,better:0,worse:0,equal:0,candidates:0,regressions:0,incomplete:0,insufficient:0,matchIds:[],deckGroups:[]};
  g.positions++;g.complete+=Number(outcome.complete);g.better+=outcome.better;g.worse+=outcome.worse;g.equal+=outcome.equal;
  g.candidates+=Number(outcome.status==='candidate_for_independent_validation');
  g.regressions+=Number(outcome.status==='regression_or_tradeoff');
  g.incomplete+=Number(outcome.status==='incomplete');
  g.insufficient+=Number(outcome.status==='insufficient_advantage');
  if(!g.matchIds.includes(r.matchId))g.matchIds.push(r.matchId);
  if(r.deckGroup&&!g.deckGroups.includes(r.deckGroup))g.deckGroups.push(r.deckGroup);
  rows.push({matchId:r.matchId,decisionId:r.decisionId,deckGroup:r.deckGroup,old:r.old,next:r.next,dimension,index,oldValue,newValue,oldPath:old?.path??null,newPath:next?.path??null,searchReason:r.reason,unresolvedReasons:[...new Set((r.unresolved||[]).map(u=>u.why))],outcome:outcome.status,better:outcome.better,worse:outcome.worse,equal:outcome.equal});
 }
 const hypotheses=Object.entries(groups).map(([family,g])=>({family,...g,review:g.incomplete?'repair_or_complete_evidence':g.regressions?'investigate_tradeoffs_before_policy_change':g.candidates?'test_general_rule_on_independent_states':'insufficient_evidence'}));
 return {version:1,sourceRun:ledger.sourceRun,split:'development',positions:rows.length,rows,hypotheses,adoptionApproved:false,publicationApproved:false,limitations:'First decisive public heuristic dimension is a diagnostic, not a proven causal explanation. Correlated positions and fixed hidden checkpoints do not establish independent strength. No policy updates from this report alone.'};
}
if(require.main===module){
 const [,,ledgerPath,replayRoot,out]=process.argv;
 assert(ledgerPath&&replayRoot&&out,'Usage: node scripts/diagnose-common-turn-outcomes.cjs ledger.json replay-root diagnosis.json');
 const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
 const rows=[0,1,2,3].flatMap(i=>read(path.join(replayRoot,'shard-'+i,'rows.json')));
 const report=analyze(read(ledgerPath),rows);
 fs.writeFileSync(out,JSON.stringify(report,null,2),{flag:'wx'});
 console.log('COMMON_TURN_CAUSE_DIAGNOSTICS '+JSON.stringify({positions:report.positions,groups:report.hypotheses.length,adoptionApproved:false}));
}
module.exports={analyze};
