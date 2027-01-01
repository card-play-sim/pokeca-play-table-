// Only the offline operator has this adapter. No administrator route in the game.
import {assess, assessRule} from './pro-evidence.mjs';
import {assessLearnedQuality} from './pro-action-quality.mjs';
import {ruleKey} from './learning-rules.mjs';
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
 // Offline only. A staged profile is never proof of approval.
 async function history(){
  const rows=await query(`SELECT a.engine_version,a.policy_version,a.evidence_sha,p.base_policy,p.model_json
   FROM approved_learning_policy a JOIN learning_policy_profiles p
   ON p.policy_version=a.policy_version AND p.regulation=a.regulation AND p.engine_version=a.engine_version
   WHERE a.regulation=? AND a.approved=1 AND a.engine_version<>?
   ORDER BY a.rowid DESC LIMIT 16`,[regulation,engineVersion]);
  const verified=[];
  for(const r of rows){
   const old=r.engine_version;
   if(r.base_policy!==sha('pro:'+old))continue;
   const active=await verifyApprovedProfile({approved:true,regulation,engineVersion:old,
    policyVersion:r.policy_version,evidenceSha:r.evidence_sha,modelJSON:r.model_json},
    {regulation,engineVersion:old,basePolicy:r.base_policy,teacher:true});
   if(active)verified.push({model:active.model,version:r.policy_version,aiVersion:sha('pro:'+old+':'+r.policy_version)});
  }
  return verified;
 }
 async function recent(){
  // Read across engine generations: records stay usable as analysis input
  // after the app moves on, because analyze() re-validates every payload
  // against the current validator and checks pro lineage per record.
  // Filtering by the runner's own engine/ai version here froze the input
  // at one generation and orphaned every newer record. The online read
  // stays keyed by the online contract, which is not an engine generation.
  // Independent bounded reads keep a high-volume source from starving the other.
  const rows=[];
  rows.push(...await query('SELECT payload FROM learning_matches WHERE regulation=? ORDER BY rowid DESC LIMIT 96',[regulation]));
  rows.push(...await query('SELECT payload FROM learning_matches WHERE regulation=? AND engine_version=? AND ai_version=? ORDER BY rowid DESC LIMIT 48',[regulation,onlineKey,sha('human-online-v1')]));
  return rows;
 }
 async function supplements(){
  const [r]=await query("SELECT COUNT(*) AS n FROM sqlite_master WHERE (type='table' AND name='learning_exact_supplements') OR (type='trigger' AND name IN ('learning_exact_before_insert','learning_exact_after_insert'))",[]);
  if(r?.n!==3)return [];
  return query('SELECT s.digest,s.payload,m.payload AS source_payload FROM learning_exact_supplements s JOIN learning_matches m ON m.client_id=s.client_id AND m.match_id=s.match_id WHERE s.regulation=? ORDER BY s.rowid DESC LIMIT 96',[regulation]);
 }
 async function install(candidate,expected,report){
  // Partial adoption (learning-rules.mjs): the bundle failed its
  // safety check, but a subset of its new rules passed their own
  // per-rule checks. The installed model must then be exactly the
  // recorded candidate minus the recorded dropped rules, and every
  // kept rule's recorded variant games are re-judged here — the
  // store trusts no verdict it cannot recompute.
  if(report?.qualityGate!=='required-v1')throw Error('benchmark rejected: quality evidence required');
  const partial=report?.partial??null;
  if(partial){
   const orig=report.analysis?.candidate;
   const kept=partial.keptKeys,dropped=partial.dropped;
   if(!orig||!Array.isArray(kept)||!kept.length||!Array.isArray(dropped)||!partial.variants||
     report.incumbent!==expected)throw Error('benchmark rejected');
   const origKeys=new Set((orig.rules||[]).map(ruleKey));
   const droppedKeys=new Set(dropped.map(d=>d?.key));
   const recomposed={...orig,rules:(orig.rules||[]).filter(r=>!droppedKeys.has(ruleKey(r)))};
   if(JSON.stringify(recomposed)!==JSON.stringify(candidate)||
     kept.some(k=>!origKeys.has(k)||droppedKeys.has(k)))throw Error('benchmark rejected');
   for(const key of kept){
    const games=partial.variants[key];
    if(!games)throw Error('benchmark rejected');
    const safety=assessRule(games,report.trainingIds,report.bases??[report.start],key);
    if(!safety.adopt||!assessLearnedQuality(games,{safety,rule:key}).wouldAdopt)throw Error('benchmark rejected: rule quality');
   }
   const safety=assess(partial.composedGames,report.trainingIds,report.bases??[report.start],'safety');
   if(!safety.adopt||!assessLearnedQuality(partial.composedGames,{safety}).wouldAdopt)
    throw Error('benchmark rejected: composed quality');
  }else{
   // Re-judge the evidence under the same gate that produced it: a
   // safety report (dual-delivery pro install: floors only, no
   // win/loss condition) is re-assessed as 'safety', a legacy quick
   // report (10 games, clean sweep) as 'quick', anything else under
   // the staged 'final' rules, as before.
   const stage=report?.decision?.stage==='safety'?'safety':report?.decision?.stage==='quick'?'quick':'final';
   if(!report||report.incumbent!==expected||!report.decision?.adopt||
     JSON.stringify(report.analysis?.candidate)!==JSON.stringify(candidate)||
     !assess(report.games,report.trainingIds,report.bases??[report.start],stage).adopt)throw Error('benchmark rejected');
   const safety=assess(report.games,report.trainingIds,report.bases??[report.start],stage);
   if(!assessLearnedQuality(report.games.filter(g=>g.mode==='pro'),{safety}).wouldAdopt)throw Error('benchmark rejected: quality');
  }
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
 // `query` is exposed so the standard side's store (standard-store.mjs)
 // can share the same guarded D1 channel; it writes only to the same
 // two policy tables, under the standard side's own engine-version key.
 return {current,history,recent,supplements,install,query};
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
