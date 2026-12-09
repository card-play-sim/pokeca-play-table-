'use strict';
// Validate observations obtained via commit-specific Actions lookup and job log.
// No network, authorization, deployment, or execution effects. Caller must obtain genuine API responses.
function verifyUnitReceipt(state, runs, jobs, log, expected) {
  const fail = reason => ({ok:false,reason});
  if(!state || state.candidate !== expected.candidate || state.baseline !== expected.baseline) return fail("version mismatch");
  if(!Number.isSafeInteger(expected.runId) || expected.runId <= 0 || !Number.isSafeInteger(expected.workflowId)) return fail("invalid expected run");
  const matches = runs.filter(r=>r.id===expected.runId);
  if(matches.length!==1) return fail("run not uniquely associated with candidate commit");
  const run=matches[0];
  if(run.workflow_id!==expected.workflowId || run.status!=="completed" || run.conclusion!=="success") return fail("workflow not completed successfully");
  if(jobs.some(j=>j.run_id!==run.id || j.status!=="completed" || !["success","skipped"].includes(j.conclusion))) return fail("failed or incomplete workflow job");
  const target=jobs.filter(j=>j.name===expected.jobName);
  if(target.length!==1 || target[0].conclusion!=="success" || !Number.isSafeInteger(target[0].id)) return fail("required job not successful");
  if(!target[0].steps?.length || target[0].steps.some(s=>s.status!=="completed"||!["success","skipped"].includes(s.conclusion))) return fail("incomplete job steps");
  if(!target[0].steps.some(s=>s.name===expected.stepName&&s.conclusion==="success")) return fail("required test step missing");
  if(typeof log!=="string") return fail("job log missing");
  const markers=expected.markers;
  if(!Array.isArray(markers)||!markers.length||new Set(markers).size!==markers.length||markers.some(m=>typeof m!=="string"||!/^[A-Z_]+_PASS$/.test(m))) return fail("invalid test markers");
  for(const marker of markers){
    if(!log.split(/\r?\n/).some(l=>l.trim()===marker||/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z /.test(l)&&l.replace(/^\S+ /,"").trim()===marker)) return fail("missing output: "+marker);
  }
  return {ok:true,stage:"unit",baseline:state.baseline,candidate:state.candidate,runId:run.id,workflowId:run.workflow_id,jobId:target[0].id,markers:[...markers],result:"pass",scope:"unit-tests-only",publicationAuthorized:false};
}
module.exports={verifyUnitReceipt};
