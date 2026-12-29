// Standard-side policy store: the delivery half of the dual-delivery
// wiring (ホタさん, 2026-12-28 13:03 JST). Mirrors pro-store.mjs, but
// under the standard side's own identity, which the app computes
// independently of the pro side (ui/mobile.js warmLearningProfile):
//   engineVersion = sha256 of the served ui/engine.bundle.js
//   basePolicy    = sha256 of JSON.stringify({engineVersion,
//                    policy:'chooseTacticalCandidate'})
// approved_learning_policy is keyed by (regulation, engine_version),
// so the standard row lives under the standard engine version and
// never collides with the pro row (whose engine version is the
// 'pro-cycle-v1' composite). The gate serves each side by joining on
// base_policy, so both profiles can be live at once.
// Only the offline operator has this adapter. No administrator route
// in the game.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {assessStandardCheck} from './standard-evidence.mjs';
import {validModel,verifyApprovedProfile} from '../../ui/learning-policy-runtime.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
export function standardCompat(bundleText){
 const text=bundleText??readFileSync('ui/engine.bundle.js','utf8');
 const engineVersion=sha(text);
 return {regulation:'H/I/J',engineVersion,basePolicy:sha(JSON.stringify({engineVersion,policy:'chooseTacticalCandidate'}))};
}
export function standardStorage(query,compat=standardCompat()){
 const {regulation,engineVersion,basePolicy}=compat;
 async function current(){
  const [r]=await query('SELECT a.approved,a.policy_version,a.evidence_sha,p.model_json FROM approved_learning_policy a LEFT JOIN learning_policy_profiles p ON p.policy_version=a.policy_version AND p.engine_version=a.engine_version AND p.regulation=a.regulation AND p.base_policy=? WHERE a.regulation=? AND a.engine_version=?',[basePolicy,regulation,engineVersion]);
  if(!r)return {version:basePolicy,model:null,aiVersion:sha('standard:'+engineVersion)};
  if(!r.approved)throw Error('Standard learning paused by administrator');
  const active=await verifyApprovedProfile({approved:true,regulation,engineVersion,policyVersion:r.policy_version,evidenceSha:r.evidence_sha,modelJSON:r.model_json},{...compat});
  if(!active)throw Error('incompatible current standard profile');
  return {version:r.policy_version,model:active.model,aiVersion:sha('standard:'+engineVersion+':'+r.policy_version)};
 }
 async function install(candidate,expected,report){
  // Re-judge the anchor evidence under the same gate that produced
  // it: install is not a second opinion, it is the same 10-0 sweep
  // requirement applied to the recorded games.
  if(!report||report.incumbent!==expected||!report.decision?.adopt||
    JSON.stringify(report.analysis?.candidate)!==JSON.stringify(candidate)||
    !assessStandardCheck(report.games,report.trainingIds,report.bases??[report.start]).adopt)throw Error('anchor benchmark rejected');
  const evidenceSha=sha(JSON.stringify(report));
  if(!validModel(candidate,compat)||!/^[a-f0-9]{64}$/.test(evidenceSha))throw Error('invalid standard profile');
  const json=JSON.stringify(candidate),version=sha(json);
  if(version===expected||Buffer.byteLength(json)>32768)throw Error('unchanged or oversized');
  // Immutable staging, then a single compare-and-swap on the standard
  // side's own approved row. A failed second statement never changes
  // the incumbent and leaves no visible candidate.
  await query('INSERT INTO learning_policy_profiles(policy_version,regulation,engine_version,base_policy,model_json) VALUES(?,?,?,?,?) ON CONFLICT(policy_version) DO NOTHING',[version,regulation,engineVersion,basePolicy,json]);
  const [profile]=await query('SELECT model_json FROM learning_policy_profiles WHERE policy_version=? AND regulation=? AND engine_version=? AND base_policy=?',[version,regulation,engineVersion,basePolicy]);
  if(profile?.model_json!==json)throw Error('standard profile verification failed');
  if(expected===basePolicy){
   await query('INSERT INTO approved_learning_policy(regulation,engine_version,policy_version,evidence_sha,approved) VALUES(?,?,?,?,1) ON CONFLICT(regulation,engine_version) DO NOTHING',[regulation,engineVersion,version,evidenceSha]);
  }else{
   await query('UPDATE approved_learning_policy SET policy_version=?,evidence_sha=? WHERE regulation=? AND engine_version=? AND approved=1 AND policy_version=?',[version,evidenceSha,regulation,engineVersion,expected]);
  }
  if((await current()).version!==version)throw Error('standard approval changed concurrently');
  return version;
 }
 return {current,install,compat};
}
