'use strict';
const assert=require('node:assert/strict');
const {aggregate}=require('../scripts/aggregate-common-turn-paired.cjs');
const seeds=[17,29,43,71,101,137,179,223],base='0a71b2c50ef2e496db25441004e763411cb686776443208e431297dbf45150e7';
function fixture(allEqual=false){return [21,23,26,34].map((n,i)=>{
 const entries=Array.from({length:n},(_,j)=>{
  const matchId='m'+i,decisionId='d'+j,old={type:'bench_basic'},next={type:'end_turn'},mode=allEqual?2:j%4;
  const pairs=seeds.map((seed,k)=>{
   const comparable=!(mode===3&&k===7),a=mode===1&&k===0?1:-1,b=mode===0&&k<4?1:mode===1&&k===0?-1:a;
   return {seed,old:{root:old,rootExecuted:true,rootActionMatchesRecorded:true,status:'finished',terminalReward:a},next:{root:next,rootExecuted:true,status:comparable?'finished':'active',terminalReward:comparable?b:null},comparable,rewardDelta:comparable?b-a:null};
  });
  const complete=pairs.every(p=>p.comparable),better=pairs.filter(p=>p.comparable&&p.rewardDelta>0).length,worse=pairs.filter(p=>p.comparable&&p.rewardDelta<0).length,equal=pairs.filter(p=>p.comparable&&p.rewardDelta===0).length;
  return {matchId,decisionId,old,next,complete,better,worse,equal,candidate:complete&&better>=4&&worse===0,report:{matchId,decisionId,bundleSha256:base,adoptionApproved:false,completedPairs:pairs.filter(p=>p.comparable).length,pairs}};
 });
 const summary={shard:i,sourceRun:48189794119,split:'development',adoptionApproved:false,changed:n,errors:0,tested:n,complete:entries.filter(r=>r.complete).length,incomplete:entries.filter(r=>!r.complete).length,better:entries.reduce((a,r)=>a+r.better,0),worse:entries.reduce((a,r)=>a+r.worse,0),equal:entries.reduce((a,r)=>a+r.equal,0),candidates:entries.filter(r=>r.candidate).length};return {summary,entries};
});}
let passed=0;function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('mixed statuses and fail-closed adoption',()=>{const a=aggregate(fixture());assert.equal(a.positions,104);assert.equal(new Set(a.rows.map(r=>r.status)).size,4);assert.equal(a.nextStage,'independent_hidden_state_and_fresh_holdout_validation');assert.equal(a.adoptionApproved,false);assert.equal(a.publicationApproved,false);});
test('no candidates returns revision',()=>{const a=aggregate(fixture(true));assert.equal(a.candidates,0);assert.equal(a.nextStage,'revise_common_policy');});
for(const [name,mutate] of [
 ['missing shard',s=>s.pop()],['duplicate ID',s=>{s[0].entries[1].decisionId=s[0].entries[0].decisionId}],['holdout leakage',s=>s[0].summary.split='holdout'],['wrong engine',s=>s[0].entries[0].report.bundleSha256='wrong'],['seed mismatch',s=>s[0].entries[0].report.pairs[0].seed=999],['root mismatch',s=>s[0].entries[0].report.pairs[0].next.root={type:'attack_turn'}],['false candidate',s=>s[0].entries[1].candidate=true],['summary mismatch',s=>s[0].summary.better++],['erroneous comparison',s=>s[0].entries[0].error='failure'],['forged approval',s=>s[0].entries[0].report.adoptionApproved=true],['false comparable',s=>s[0].entries[0].report.pairs[0].old.stopped='dispatch rejected'],['wrong reward',s=>s[0].entries[0].report.pairs[0].rewardDelta=1],['wrong complete count',s=>s[0].entries[0].report.completedPairs--]
])test(name,()=>{const s=fixture();mutate(s);assert.throws(()=>aggregate(s));});
console.log('TOTAL '+passed);
