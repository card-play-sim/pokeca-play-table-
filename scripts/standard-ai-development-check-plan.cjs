'use strict';
// Read-only development replay partition. Caller must verify artifact provenance.
// Reuse is valid only for identical saved checkpoint, root actions and frozen continuation.
// Never reuse these outcomes as independent full-policy strength evidence.
function partitionDevelopmentChecks(input){
 const assert=(c,m)=>{if(!c)throw Error(m)};
 const hex=(s,n)=>typeof s==="string"&&s.length===n&&/^[0-9a-f]+$/.test(s);
 const actionKey=x=>JSON.stringify(x);
 const seeds=[17,29,43,71,101,137,179,223];
 const {ledger,replay,baselineSha256,comparisonRun,candidateSha}=input;
 assert(hex(candidateSha,40)&&hex(baselineSha256,64),"missing version");
 assert(comparisonRun===48215744162,"unexpected comparison run");
 assert(ledger.split==="development"&&ledger.adoptionApproved===false&&ledger.publicationApproved===false,"development only");
 assert(ledger.sourceRun===48189794119&&ledger.baselineSha256===baselineSha256,"baseline or source mismatch");
 assert(ledger.positions===104&&ledger.complete===104&&ledger.rows.length===104,"incomplete prior evidence");
 assert(replay.split==="development"&&replay.sourceRun===48089233641&&replay.candidateSha===candidateSha&&replay.baselineSha256===baselineSha256,"replay identity mismatch");
 assert(replay.errors===0&&replay.illegal===0&&replay.recordedDifferent===0&&replay.examined===584&&replay.rows.length===584,"incomplete or invalid new replay");
 const id=r=>JSON.stringify([r.matchId,r.decisionId]);
 const previous=new Map();
 for(const r of ledger.rows){
  assert(!previous.has(id(r))&&r.complete===true&&r.old&&r.next&&actionKey(r.old)!==actionKey(r.next),"invalid prior row");
  assert([r.better,r.worse,r.equal].every(n=>Number.isSafeInteger(n)&&n>=0)&&r.better+r.worse+r.equal===8,"invalid prior counts");
  previous.set(id(r),r);
 }
 const seen=new Set(),reuse=[],newChecks=[],reverted=[],unchanged=[];
 for(const r of replay.rows){
  const k=id(r);
  assert(typeof r.matchId==="string"&&typeof r.decisionId==="string"&&!seen.has(k),"duplicate or invalid replay row");seen.add(k);
  assert(r.old&&r.next&&actionKey(r.old)===actionKey(r.recorded),"baseline differs from record");
  const changed=actionKey(r.old)!==actionKey(r.next);
  assert(r.changed===changed,"changed flag mismatch");
  const p=previous.get(k);
  if(p)assert(actionKey(p.old)===actionKey(r.old),"prior baseline action differs");
  const item={matchId:r.matchId,decisionId:r.decisionId,old:r.old,next:r.next};
  if(!changed){(p?reverted:unchanged).push(item);continue;}
  if(p&&actionKey(p.next)===actionKey(r.next)){
   reuse.push({...item,comparisonRun,better:p.better,worse:p.worse,equal:p.equal});
  }else newChecks.push({...item,seeds:[...seeds],continuationBundleSha256:baselineSha256});
 }
 assert([...previous.keys()].every(k=>seen.has(k)),"prior decision missing from replay");
 return {candidateSha,baselineSha256,comparisonRun,scope:"development_root_only",counts:{reuse:reuse.length,newChecks:newChecks.length,reverted:reverted.length,unchanged:unchanged.length},reuse,newChecks,reverted,unchanged,independentEvaluationRequired:true,adoptionApproved:false,publicationAuthorized:false,executionAuthorized:false};
}
module.exports={partitionDevelopmentChecks};
