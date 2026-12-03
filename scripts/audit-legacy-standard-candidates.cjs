'use strict';
// Diagnostic intake selection only: no card becomes legal or playable here.
// Current standard rules apply latest effect wording, not arbitrary old text.
const fs=require('node:fs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function reconcile(manifest,discovery,plans,extensions,verifiedPrints,fixedScope) {
  const seen=new Set(), output=[], byId=new Map(discovery.unclassified.map(r=>[String(r.officialCardId),r]));
  const compiled=new Map([...plans.records,...extensions.records].map(r=>[String(r.officialCardId),r]));
  const proofs=new Map(verifiedPrints.records.map(r=>[String(r.officialCardId),r]));
  const fixed=new Set(fixedScope.officialCardIds.map(String));
  for(const group of manifest.groups)for(const id of group.officialCardIds){
    if(!/^[1-9][0-9]{0,7}$/.test(id)||seen.has(id))throw Error('INVALID_OR_DUPLICATE_LEGACY_ID:'+id);
    seen.add(id);
    const row=byId.get(id);
    if(!row||row.name!==group.name||!/^https:\/\/www\.pokemon-card\.com\/assets\/images\/card_images\/large\//.test(row.imageSourceUrl||''))throw Error('DISCOVERY_IDENTITY_MISMATCH:'+id);
    const plan=compiled.get(id),proof=proofs.get(id);
    const identityEvidencePresent=Boolean(proof&&proof.verified===true&&proof.name===row.name&&proof.imageSourceUrl===row.imageSourceUrl&&proof.exceptionEvidence?.ruleName===row.name&&proof.exceptionEvidence?.rulePageUrl===manifest.ruleUrl&&/^[a-f0-9]{64}$/.test(proof.exceptionEvidence?.rulePageSha256||'')&&/^[a-f0-9]{64}$/.test(proof.source?.sha256||'')&&/^[a-f0-9]{64}$/.test(proof.markEvidence?.imageSha256||''));
    const exactPlanPresent=Boolean(plan&&plan.name===row.name&&plan.imageSourceUrl===row.imageSourceUrl&&plan.mainPlan);
    const referenceCandidates=[...compiled.values()].filter(p=>p.name===row.name&&p.mainPlan&&String(p.officialCardId)!==id).map(p=>String(p.officialCardId));
    output.push({id,name:row.name,identityEvidencePresent,exactPlanPresent,referenceCandidates,
      fixedScope:fixed.has(id),state:'REQUIRES_CURRENT_OFFICIAL_RULE_EFFECT_AND_BATTLE_VERIFICATION'});
  }
  if(seen.size!==manifest.candidateCount)throw Error('LEGACY_CANDIDATE_COUNT_MISMATCH');
  return {state:'DIAGNOSTIC_ONLY',candidateCount:output.length,missingIdentityEvidence:output.filter(r=>!r.identityEvidencePresent).length,missingExactPlan:output.filter(r=>!r.exactPlanPresent).length,withExistingReferenceCandidates:output.filter(r=>r.referenceCandidates.length).length,overlapFixedScope:output.filter(r=>r.fixedScope).length,rows:output};
}
if(require.main===module){
  const root='reports/official-effect-continuation/';
  const result=reconcile(read(root+'legacy-standard-candidates.json'),read(root+'discovery.json'),read('data/reference-effects/plans.json'),read('data/effect-extensions/compiled.json'),read('data/deck-building/official-import-verified-extension.json'),read(root+'fixed-2775-scope.json'));
  if(!process.argv[2])throw Error('OUTPUT_FILE_REQUIRED');
  fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({...result,rows:undefined}));
}
module.exports={reconcile};
