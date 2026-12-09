'use strict';
// Development-only evidence ledger. This never approves a policy or publishes an app.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const key=JSON.stringify;
const SEEDS=[17,29,43,71,101,137,179,223];
const EXPECTED=[21,23,26,34];
const BASE='0a71b2c50ef2e496db25441004e763411cb686776443208e431297dbf45150e7';
function aggregate(shards){
 assert.equal(shards.length,4,'four shards required');
 const seen=new Set(),rows=[],groups={};
 for(const [i,shard] of shards.entries()){
  const {summary,entries}=shard;
  assert.equal(summary.shard,i);
  assert.equal(summary.sourceRun,48189794119);
  assert.equal(summary.split,'development');
  assert.equal(summary.adoptionApproved,false);
  assert.equal(summary.changed,EXPECTED[i]);
  assert.equal(summary.errors,0);
  assert.equal(summary.tested,EXPECTED[i]);
  assert.equal(entries.length,EXPECTED[i]);
  const counts={complete:0,incomplete:0,better:0,worse:0,equal:0,candidates:0};
  for(const row of entries){
   const id=key([row.matchId,row.decisionId]);
   assert(!seen.has(id),'duplicate decision');seen.add(id);
   assert(row.old&&row.next&&key(row.old)!==key(row.next),'distinct actions required');
   assert(!row.error,'failed comparison');
   const r=row.report;
   assert.equal(r.matchId,row.matchId);assert.equal(r.decisionId,row.decisionId);
   assert.equal(r.bundleSha256,BASE);assert.equal(r.adoptionApproved,false);
   assert.equal(r.pairs.length,SEEDS.length);
   assert.equal(r.completedPairs,r.pairs.filter(p=>p.comparable===true).length,'completed pair count mismatch');
   assert(r.pairs.every((p,j)=>p.seed===SEEDS[j]&&key(p.old.root)===key(row.old)&&key(p.next.root)===key(row.next)),'paired root or seed mismatch');
   for(const p of r.pairs){
    const valid=p.old.rootExecuted===true&&p.old.rootActionMatchesRecorded===true&&p.next.rootExecuted===true&&!p.old.stopped&&!p.next.stopped&&p.old.status==='finished'&&p.next.status==='finished'&&[-1,0,1].includes(p.old.terminalReward)&&[-1,0,1].includes(p.next.terminalReward);
    assert.equal(p.comparable,valid,'comparable flag inconsistent with execution');
    assert.equal(p.rewardDelta,valid?p.next.terminalReward-p.old.terminalReward:null,'reward delta mismatch');
   }
   const complete=r.pairs.every(p=>p.comparable===true);
   const better=r.pairs.filter(p=>p.comparable&&p.rewardDelta>0).length;
   const worse=r.pairs.filter(p=>p.comparable&&p.rewardDelta<0).length;
   const equal=r.pairs.filter(p=>p.comparable&&p.rewardDelta===0).length;
   const candidate=complete&&better>=4&&worse===0;
   assert.equal(row.complete,complete);assert.equal(row.better,better);assert.equal(row.worse,worse);assert.equal(row.equal,equal);assert.equal(row.candidate,candidate);
   const status=!complete?'incomplete':worse?'regression_or_tradeoff':candidate?'candidate_for_independent_validation':'insufficient_advantage';
   const entry={id,matchId:row.matchId,decisionId:row.decisionId,deckGroup:row.deckGroup,old:row.old,next:row.next,reason:row.reason,oldReason:row.oldReason,complete,better,worse,equal,status};
   rows.push(entry);
   counts[complete?'complete':'incomplete']++;counts.better+=better;counts.worse+=worse;counts.equal+=equal;counts.candidates+=Number(candidate);
   const group=key([row.old.type,row.next.type]);groups[group]??={positions:0,complete:0,better:0,worse:0,equal:0,candidates:0};
   const g=groups[group];g.positions++;g.complete+=Number(complete);g.better+=better;g.worse+=worse;g.equal+=equal;g.candidates+=Number(candidate);
  }
  for(const [k,v] of Object.entries(counts))assert.equal(summary[k],v,'summary mismatch '+i+':'+k);
 }
 assert.equal(rows.length,104);
 const candidates=rows.filter(r=>r.status==='candidate_for_independent_validation');
 return {version:1,sourceRun:48189794119,split:'development',baselineSha256:BASE,positions:rows.length,complete:rows.filter(r=>r.complete).length,candidates:candidates.length,groups,rows,nextStage:candidates.length?'independent_hidden_state_and_fresh_holdout_validation':'revise_common_policy',adoptionApproved:false,publicationApproved:false,limitations:'Fixed observed hidden checkpoint and paired seeds, frozen continuation policy. No final adoption or independent strength claim.'};
}
if(require.main===module){
 const [,,root,out]=process.argv;
 assert(root&&out,'Usage: node scripts/aggregate-common-turn-paired.cjs <artifact-root> <ledger.json>');
 const shards=EXPECTED.map((_,i)=>{const dir=path.join(root,'shard-'+i);return {summary:JSON.parse(fs.readFileSync(path.join(dir,'summary.json'),'utf8')),entries:JSON.parse(fs.readFileSync(path.join(dir,'rows.json'),'utf8'))};});
 const ledger=aggregate(shards);
 fs.writeFileSync(out,JSON.stringify(ledger,null,2),{flag:'wx'});
 console.log(JSON.stringify({positions:ledger.positions,complete:ledger.complete,candidates:ledger.candidates,nextStage:ledger.nextStage,adoptionApproved:false}));
}
module.exports={aggregate};
