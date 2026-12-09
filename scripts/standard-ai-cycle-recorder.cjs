'use strict';
// Record verified observations, never launch jobs or grant approval.
const assert=require('node:assert/strict');
const {next}=require('./standard-ai-cycle-coordinator.cjs');
const copy=x=>JSON.parse(JSON.stringify(x));
const stages=['unit','development','independent','integration','public','adopt'];
function record(s,event){
 const before=next(s); // validate the checkpoint before making any change
 assert(before.action==='request_evidence'&&before.reason===s.stage+': evidence missing','checkpoint not ready for new evidence');
 assert(event.baseline===s.baseline&&event.candidate===s.candidate&&event.stage===s.stage,'stale event');
 assert(s.paused!==true&&!s.blocker,'checkpoint paused or blocked');
 assert(stages.includes(s.stage),'unsupported stage');
 const n=copy(s),e=copy(event.evidence);
 assert(e.baseline===s.baseline&&e.candidate===s.candidate&&e.verified===true,'unverified or wrong-version evidence');
 assert(Number.isSafeInteger(e.runId)&&e.runId>0&&['pass','fail'].includes(e.result),'invalid run evidence');
 assert(s.jobs.every(j=>j.status==='completed'),'job still active');
 assert(s.jobs.some(j=>j.runId===e.runId&&j.status==='completed'),'untracked completed job');
 assert(!s.history.some(h=>h.candidate===s.candidate&&h.stage===s.stage),'stage already recorded');
 assert(!s.evidence?.[s.stage],'existing evidence cannot be overwritten');
 n.evidence={...n.evidence,[s.stage]:e};
 const decision=next(n);
 const failed=e.result==='fail'||decision.action==='revise';
 if(failed){
  n.history.push({candidate:s.candidate,stage:s.stage,result:'fail',runId:e.runId,reason:decision.reason});
  n.stage='revise';
 }else if(decision.action===(stages[stages.indexOf(s.stage)+1]||'next_cycle')){
  n.history.push({candidate:s.candidate,stage:s.stage,result:'pass',runId:e.runId,reason:decision.reason});
  // Release adoption must be handled by the existing owner procedure.
  if(decision.action!=='next_cycle')n.stage=decision.action;
 }else throw Error('stage evidence incomplete: '+decision.reason);
 return {state:n,decision,publicationAuthorized:false};
}
function register(s,candidate){
 assert(next(s).action==='revise'||s.stage==='revise','not ready for revision');
 assert(s.stage==='revise'&&!s.blocker&&!s.paused&&s.jobs.every(j=>j.status==='completed'),'revision blocked');
 assert(/^[a-f0-9]{40}$/.test(candidate)&&candidate!==s.baseline&&candidate!==s.candidate&&!s.history.some(h=>h.candidate===candidate),'candidate must be new');
 // Prior evidence stays in the failed-candidate history; never reuse it as a pass.
 const n=copy(s);
 n.archivedEvidence=[...(n.archivedEvidence||[]),{candidate:s.candidate,evidence:n.evidence}];
 n.candidate=candidate;n.stage='unit';n.evidence={};n.jobs=[];
 return n;
}
module.exports={record,register};
