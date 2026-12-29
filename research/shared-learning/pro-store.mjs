// Only the offline operator has this adapter. No administrator route in the game.
import {assess} from './pro-evidence.mjs';
import {createHash} from 'node:crypto';
import {validProModel,verifyApprovedProfile} from '../../ui/learning-policy-runtime.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
export function storage(query,compat,onlineKey){
 const {regulation,engineVersion,basePolicy}=compat;
 async function current(){
  const [r]=await query('SELECT a.approved,a.policy_version,a.evidence_sha,p.model_json FROM approved_learning_policy a LEFT JOIN learning_policy_profiles p ON p.policy_version=a.policy_version AND p.engine_version=a.engine_version AND p.regulation=a.regulation AND p.base_policy=? WHERE a.regulation=? AND a.engine_version=?',[basePolicy,regulation,engineVersion]);
  if(!r)return {version:basePolicy,model:null,aiVersion:basePolicy};
  if(!r.approved)throw Error('Pro learning paused by administrator');
  const active=await verifyApprovedProfile({approved:true,regulation,engineVersion,policyVersion:r.policy_version,evidenceSha:r.evidence_sha,modelJSON:r.model_json},{...compat,teacher:true});
  if(!active)throw Error('incompatible current profile');
  return {version:r.policy_version,model:active.model,aiVersion:sha('pro:'+engineVersion+':'+r.policy_version)};
 }
 async function recent(aiVersion){
  // Independent bounded reads keep a high-volume source from starving the other.
  const rows=[];
  for(const [engine,version] of [[engineVersion,aiVersion],[onlineKey,sha('human-online-v1')]]){
   const data=await query('SELECT payload FROM learning_matches WHERE regulation=? AND engine_version=? AND ai_version=? ORDER BY rowid DESC LIMIT 48',[regulation,engine,version]);
   rows.push(...data);
  }
  // Older AI versions remain eligible as observations, never as current
  // counterfactual evidence. Independent bounded read prevents starvation.
  rows.push(...await query("SELECT payload FROM learning_matches WHERE regulation=? AND NOT(engine_version=? AND ai_version=?) AND json_extract(payload,'$.schema')=2 AND json_type(payload,'$.humanPublic')='object' ORDER BY rowid DESC LIMIT 48",[regulation,engineVersion,aiVersion]));
  return rows;
 }
 async function install(candidate,expected,report){
  if(!report||report.incumbent!==expected||!report.decision?.adopt||
    JSON.stringify(report.analysis?.candidate)!==JSON.stringify(candidate)||
    !assess(report.games,report.trainingIds,report.start).adopt)throw Error('benchmark rejected');
  const evidenceSha=sha(JSON.stringify(report));
  if(!validProModel(candidate,compat)||!/^[a-f0-9]{64}$/.test(evidenceSha))throw Error('invalid profile');
  const json=JSON.stringify(candidate),version=sha(json);
  if(version===expected||Buffer.byteLength(json)>32768)throw Error('unchanged or oversized');
  // Immutable staging, then a single compare-and-swap. A failed second
  // statement never changes the incumbent and leaves no visible candidate.
  await query('INSERT INTO learning_policy_profiles(policy_version,regulation,engine_version,base_policy,model_json) VALUES(?,?,?,?,?) ON CONFLICT(policy_version) DO NOTHING',[version,regulation,engineVersion,basePolicy,json]);
  const [profile]=await query('SELECT model_json FROM learning_policy_profiles WHERE policy_version=? AND regulation=? AND engine_version=? AND base_policy=?',[version,regulation,engineVersion,basePolicy]);
  if(profile?.model_json!==json)throw Error('profile verification failed');
  if(expected===basePolicy){
   await query('INSERT INTO approved_learning_policy(regulation,engine_version,policy_version,evidence_sha,approved) VALUES(?,?,?,?,1) ON CONFLICT(regulation,engine_version) DO NOTHING',[regulation,engineVersion,version,evidenceSha]);
  }else{
   await query('UPDATE approved_learning_policy SET policy_version=?,evidence_sha=? WHERE regulation=? AND engine_version=? AND approved=1 AND policy_version=?',[version,evidenceSha,regulation,engineVersion,expected]);
  }
  if((await current()).version!==version)throw Error('approval changed concurrently');
  return version;
 }
 return {current,recent,install};
}

// Explicitly enabled private computer only. Never use a production token in a PR job.
export async function d1Query(env){
 const {CLOUDFLARE_ACCOUNT_ID:account,POKECA_D1_ID:id,CLOUDFLARE_API_TOKEN:token}=env;
 if(!/^[0-9a-f]{32}$/.test(account)||!/^[-0-9a-f]{36}$/.test(id)||!token||env.POKECA_FREE_D1!=='1')throw Error('free D1 configuration required');
 const url='https://api.cloudflare.com/client/v4/accounts/'+account+'/d1/database/'+id;
 async function call(path,body){
  const r=await fetch(url+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  if(!r.ok)throw Error('D1 unavailable: '+r.status);
  const j=await r.json();if(!j.success)throw Error('D1 rejected request');return j.result;
 }
 if((await call('')).name!=='pokeca-learning')throw Error('wrong database');
 return async(sql,params)=>{
  const [r]=await call('/query',{sql,params});
  if(!r?.success||!Array.isArray(r.results))throw Error('D1 query failed');
  return r.results;
 };
}
