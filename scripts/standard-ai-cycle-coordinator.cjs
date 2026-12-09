'use strict';
// Pure, fail-closed next-stage coordinator. No network, writes, merge,
// publication or approval side effects. Evidence must be independently verified.
const assert=require('node:assert/strict');
const stages=['revise','unit','development','independent','integration','public','adopt'];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
function next(s){
 assert(s.version===1&&sha(s.baseline)&&sha(s.candidate),'invalid cycle identity');
 assert(stages.includes(s.stage),'unknown stage');
 assert(Array.isArray(s.history)&&Array.isArray(s.jobs),'missing cycle history');
 assert(s.history.every(x=>sha(x.candidate)&&stages.includes(x.stage)&&['pass','fail'].includes(x.result)),'invalid historical outcome');
 const stop=(action,reason)=>({action,reason,baseline:s.baseline,candidate:s.candidate,stage:s.stage,publicationAuthorized:false});
 if(s.paused===true)return stop('hold','paused');
 if(s.jobs.some(j=>['queued','in_progress','waiting','requested','pending'].includes(j.status)))return stop('observe','existing job active');
 if(s.blocker)return stop('hold',s.blocker);
 if(s.history.some(x=>x.candidate===s.candidate&&x.stage===s.stage&&x.result==='fail'))return stop('revise','failed candidate must not repeat unchanged');
 const e=s.evidence?.[s.stage];
 if(!e)return stop('request_evidence','stage evidence missing');
 if(e.baseline!==s.baseline||e.candidate!==s.candidate)return stop('hold','evidence version mismatch');
 if(e.verified!==true||!Number.isSafeInteger(e.runId)||e.runId<=0)return stop('hold','unverified evidence');
 if(e.result==='fail')return stop('revise','record failure and retain baseline');
 if(e.result!=='pass')return stop('hold','incomplete evidence');
 switch(s.stage){
  case 'revise':
   return stop('unit','new candidate needs unit and regression tests');
  case 'unit':
   if(e.testsPassed!==true)return stop('hold','unit evidence incomplete');
   return stop('development','compare actual public decisions and outcomes');
  case 'development':
   if(e.changedDecisions<=0||e.legal!==true||e.privacy!==true||e.regression!==true||e.improvement!==true||e.fullCoverage!==true)return stop('revise','development criteria not satisfied');
   return stop('independent','freeze candidate before fresh independent evaluation');
  case 'independent':
   if(e.fresh!==true||e.disjoint!==true||e.legal!==true||e.privacy!==true||e.regression!==true||e.fullCoverage!==true||
      e.matches<1000||!Number.isSafeInteger(e.matches)||!Number.isFinite(e.pairedLower95)||e.pairedLower95<=0.5||e.pairedLower95>1||
      e.existingRequiredChecksPassed!==true)return stop('hold','existing independent acceptance criteria not proved');
   return stop('integration','request existing integration owner verification');
  case 'integration':
   if(e.ownerApproved!==true||e.requiredChecksPassed!==true||!sha(e.integratedSha)||e.currentBaseVerified!==true)return stop('hold','existing integration gates not proved');
   return stop('public','request existing publication procedure');
  case 'public':
   if(e.ownerApproved!==true||e.pagesShaMatched!==true||e.chromiumPassed!==true||e.independentAuditPassed!==true||!sha(e.publishedSha))return stop('hold','public release evidence incomplete');
   return stop('adopt','verify published release as next baseline');
  case 'adopt':
   if(e.releaseVerified!==true||e.rollbackRecorded!==true||!sha(e.publishedSha)||e.monitoringConfigured!==true)return stop('hold','release continuity not proved');
   return {...stop('next_cycle','verified release may become next cycle baseline'),nextBaseline:e.publishedSha};
 }
}
if(require.main===module){
 const fs=require('node:fs'),p=process.argv[2];assert(p,'Usage: node scripts/standard-ai-cycle-coordinator.cjs state.json');
 console.log(JSON.stringify(next(JSON.parse(fs.readFileSync(p,'utf8'))),null,2));
}
module.exports={next};
