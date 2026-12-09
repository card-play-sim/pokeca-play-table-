'use strict';
const assert=require('node:assert/strict');
const {next}=require('./standard-ai-cycle-coordinator.cjs');
const base='a'.repeat(40),candidate='b'.repeat(40),release='c'.repeat(40);
const verified={baseline:base,candidate,verified:true,runId:1,result:'pass'};
function fixture(stage='adopt'){
 return {version:1,baseline:base,candidate,stage,history:[],jobs:[],evidence:{
  revise:{...verified},unit:{...verified,testsPassed:true},
  development:{...verified,changedDecisions:4,legal:true,privacy:true,regression:true,improvement:true,fullCoverage:true},
  independent:{...verified,fresh:true,disjoint:true,legal:true,privacy:true,regression:true,fullCoverage:true,matches:1000,pairedLower95:0.51,existingRequiredChecksPassed:true},
  integration:{...verified,ownerApproved:true,requiredChecksPassed:true,integratedSha:release,currentBaseVerified:true},
  public:{...verified,ownerApproved:true,pagesShaMatched:true,chromiumPassed:true,independentAuditPassed:true,publishedSha:release},
  adopt:{...verified,releaseVerified:true,rollbackRecorded:true,rollbackSha:base,publishedSha:release,monitoringConfigured:true}
 }};
}
let n=0;function test(name,fn){fn();n++;console.log('PASS '+name);}
for(const [stage,action] of [['revise','unit'],['unit','development'],['development','independent'],['independent','integration'],['integration','public'],['public','adopt'],['adopt','next_cycle']])test(stage+' valid transition',()=>{const r=next(fixture(stage));assert.equal(r.action,action);assert.equal(r.publicationAuthorized,false);if(stage==='adopt')assert.equal(r.nextBaseline,release);});
for(const [name,mutate,action] of [
 ['paused',s=>s.paused=true,'hold'],['active job',s=>s.jobs.push({runId:1,status:'in_progress'}),'observe'],['unknown job',s=>s.jobs.push({runId:1,status:'unknown'}),'observe'],['blocked',s=>s.blocker='approval needed','hold'],['failed candidate',s=>s.history.push({candidate,stage:'development',result:'fail'}),'revise'],['missing earlier stage',s=>delete s.evidence.unit,'request_evidence'],['mismatched version',s=>s.evidence.unit.candidate=release,'hold'],['unverified evidence',s=>s.evidence.unit.verified=false,'hold'],['zero run ID',s=>s.evidence.unit.runId=0,'hold'],['failed stage',s=>s.evidence.development.result='fail','revise'],['missing change count',s=>delete s.evidence.development.changedDecisions,'revise'],['zero change',s=>s.evidence.development.changedDecisions=0,'revise'],['privacy failure',s=>s.evidence.development.privacy=false,'revise'],['holdout reused',s=>s.evidence.independent.fresh=false,'hold'],['999 matches',s=>s.evidence.independent.matches=999,'hold'],['confidence at 50 percent',s=>s.evidence.independent.pairedLower95=0.5,'hold'],['required checks missing',s=>delete s.evidence.independent.existingRequiredChecksPassed,'hold'],['owner not approved',s=>s.evidence.integration.ownerApproved=false,'hold'],['public SHA mismatch',s=>s.evidence.public.publishedSha=base,'hold'],['Chromium not passed',s=>s.evidence.public.chromiumPassed=false,'hold'],['rollback mismatch',s=>s.evidence.adopt.rollbackSha=candidate,'hold'],['monitoring not configured',s=>s.evidence.adopt.monitoringConfigured=false,'hold']
])test(name,()=>{const s=fixture();mutate(s);const r=next(s);assert.equal(r.action,action);assert.equal(r.publicationAuthorized,false);assert(!r.nextBaseline);});
test('same candidate as baseline rejected',()=>{const s=fixture();s.candidate=base;assert.throws(()=>next(s));});
console.log('TOTAL '+n);
