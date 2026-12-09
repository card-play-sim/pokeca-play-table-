'use strict';
// Pure next-stage selector, not an authorization or execution mechanism.
// Evidence is provided only by an independently verified run/owner check.
const assert=require('node:assert/strict');
const stages=['revise','unit','development','independent','integration','public','adopt'];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
function next(s){
 assert(s.version===1&&sha(s.baseline)&&sha(s.candidate)&&s.baseline!==s.candidate,'invalid cycle identity');
 assert(stages.includes(s.stage),'unknown stage');
 assert(Array.isArray(s.history)&&Array.isArray(s.jobs),'missing cycle history');
 assert(s.history.every(x=>sha(x.candidate)&&stages.includes(x.stage)&&['pass','fail'].includes(x.result)),'invalid historical outcome');
 assert(s.jobs.every(x=>Number.isSafeInteger(x.runId)&&x.runId>0&&typeof x.status==='string'),'invalid job record');
 const out=(action,reason)=>({action,reason,baseline:s.baseline,candidate:s.candidate,stage:s.stage,publicationAuthorized:false});
 if(s.paused===true)return out('hold','paused');
 if(s.jobs.some(j=>j.status!=='completed'))return out('observe','existing job active or unknown');
 if(s.blocker)return out('hold',s.blocker);
 if(s.history.some(x=>x.candidate===s.candidate&&x.result==='fail'))return out('revise','failed candidate must not repeat unchanged');
 const required=stages.slice(1,stages.indexOf(s.stage)+1);
 if(s.stage==='revise')required.push('revise');
 for(const stage of required){
  const e=s.evidence?.[stage];
  if(!e)return out('request_evidence',stage+': evidence missing');
  if(e.baseline!==s.baseline||e.candidate!==s.candidate)return out('hold',stage+': evidence version mismatch');
  if(e.verified!==true||!Number.isSafeInteger(e.runId)||e.runId<=0)return out('hold',stage+': unverified evidence');
  if(e.result==='fail')return out('revise',stage+': record failure and retain baseline');
  if(e.result!=='pass')return out('hold',stage+': incomplete evidence');
  if(stage==='unit'&&e.testsPassed!==true)return out('hold','unit evidence incomplete');
  if(stage==='development'&&(!Number.isSafeInteger(e.changedDecisions)||e.changedDecisions<=0||e.legal!==true||e.privacy!==true||e.regression!==true||e.improvement!==true||e.fullCoverage!==true))return out('revise','development criteria not satisfied');
  if(stage==='independent'&&(e.fresh!==true||e.disjoint!==true||e.legal!==true||e.privacy!==true||e.regression!==true||e.fullCoverage!==true||
      !Number.isSafeInteger(e.matches)||e.matches<1000||!Number.isFinite(e.pairedLower95)||e.pairedLower95<=0.5||e.pairedLower95>1||
      e.existingRequiredChecksPassed!==true))return out('hold','existing independent acceptance criteria not proved');
  if(stage==='integration'&&(e.ownerApproved!==true||e.requiredChecksPassed!==true||!sha(e.integratedSha)||e.currentBaseVerified!==true))return out('hold','existing integration gates not proved');
  if(stage==='public'&&(e.ownerApproved!==true||e.pagesShaMatched!==true||e.chromiumPassed!==true||e.independentAuditPassed!==true||e.publishedSha!==s.evidence.integration.integratedSha))return out('hold','public release evidence incomplete or mismatched');
  if(stage==='adopt'&&(e.releaseVerified!==true||e.rollbackRecorded!==true||e.rollbackSha!==s.baseline||e.publishedSha!==s.evidence.public.publishedSha||e.monitoringConfigured!==true))return out('hold','release continuity not proved');
 }
 switch(s.stage){
  case 'revise':return out('unit','new candidate needs unit and regression tests');
  case 'unit':return out('development','compare actual public decisions and outcomes');
  case 'development':return out('independent','freeze candidate before fresh independent evaluation');
  case 'independent':return out('integration','request existing integration owner verification');
  case 'integration':return out('public','request existing publication procedure');
  case 'public':return out('adopt','verify published release as next baseline');
  case 'adopt':return {...out('next_cycle','verified release may become next cycle baseline'),nextBaseline:s.evidence.adopt.publishedSha};
 }
}
if(require.main===module){
 const fs=require('node:fs'),p=process.argv[2];assert(p,'Usage: node scripts/standard-ai-cycle-coordinator.cjs state.json');
 console.log(JSON.stringify(next(JSON.parse(fs.readFileSync(p,'utf8'))),null,2));
}
module.exports={next};
