// Management terminal only, no app/worker endpoint. Reuses the existing D1
// connection and exact existing learning cycle. This is an opt-in replacement
// for a transient polling script, not a second learning/approval route.
import {randomUUID} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {reviewId,assertResearchSourcesCurrent} from './cycle-source-version.mjs';
import {isPartialReview,verificationProgress} from './review-progress.mjs';
const hex=s=>createHash('sha256').update(s).digest('hex');
const terminalPro=new Set(['insufficient','already-checked','rejected','eligible','installed']);
const terminalStandard=new Set(['no-candidate','no-compatible-candidate','already-checked','rejected','eligible','installed']);
const leasePredicate="EXISTS(SELECT 1 FROM learning_cycle_control WHERE regulation=? AND owner=? AND paused=0 AND lease_until>unixepoch())";
const approvalInsert='INSERT INTO approved_learning_policy(regulation,engine_version,policy_version,evidence_sha,approved) VALUES(?,?,?,?,1) ON CONFLICT(regulation,engine_version) DO NOTHING';
const approvalUpdate='UPDATE approved_learning_policy SET policy_version=?,evidence_sha=? WHERE regulation=? AND engine_version=? AND approved=1 AND policy_version=?';

// Both Pro and Standard stores use these identical CAS statements. Fence the
// actual approval write atomically in SQL; a check performed only before the
// write would permit an expired worker to approve after its replacement starts.
export function fencedQuery(query,regulation,owner){
 return async(sql,params=[])=>{
  if(sql===approvalInsert||sql===approvalUpdate)assertResearchSourcesCurrent();
  if(sql===approvalInsert)return query(sql.replace('VALUES(?,?,?,?,1)','SELECT ?,?,?,?,1 WHERE '+leasePredicate),[...params,regulation,owner]);
  if(sql===approvalUpdate)return query(sql+' AND '+leasePredicate,[...params,regulation,owner]);
  if(/approved_learning_policy/i.test(sql)&&!/^\s*SELECT\s/i.test(sql))
   throw Error('unrecognized approval write');
  return query(sql,params);
 };
}
export function checkpoint(query,{regulation,engineVersion,mode='live',leaseSeconds=1800}){
 if(!['dry','live'].includes(mode)||!Number.isInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>3600)throw Error('invalid management checkpoint configuration');
 const control=async()=> (await query('SELECT paused,owner,lease_until,unixepoch() AS now FROM learning_cycle_control WHERE regulation=?',[regulation]))[0]||null;
 const cursor=async(extra='')=>{
  // Match records are append-only under the existing API. Digest distinguishes
  // rowid reuse after an authorized administrative retirement. A changed local
  // standard candidate/anchor signature also requests a fresh verification.
  const [r]=await query('SELECT rowid AS pos,digest FROM learning_matches WHERE regulation=? ORDER BY rowid DESC LIMIT 1',[regulation]);
  const [schema]=await query("SELECT COUNT(*) AS n FROM sqlite_master WHERE (type='table' AND name='learning_exact_supplements') OR (type='trigger' AND name IN ('learning_exact_before_insert','learning_exact_after_insert'))",[]);
  const [supplement]=schema?.n===3?await query('SELECT rowid AS pos,digest FROM learning_exact_supplements WHERE regulation=? ORDER BY rowid DESC LIMIT 1',[regulation]):[];
  return hex(JSON.stringify([r?.pos??0,r?.digest??'',extra,...(supplement?[supplement.pos,supplement.digest]:[])]));
 };
 const progress=async()=> (await query('SELECT watermark,result_state,checked_at FROM learning_cycle_progress WHERE regulation=? AND mode=? AND engine_version=?',[regulation,mode,engineVersion]))[0]||null;
 const owns=async(owner)=>{
  const r=await control();
  return !!r&&!r.paused&&r.owner===owner&&r.lease_until>r.now;
 };
 const acquire=async(owner)=>{
  await query(`INSERT INTO learning_cycle_control(regulation,owner,lease_until) VALUES(?,?,unixepoch()+?)
   ON CONFLICT(regulation) DO UPDATE SET owner=excluded.owner,lease_until=excluded.lease_until
   WHERE learning_cycle_control.paused=0 AND learning_cycle_control.lease_until<=unixepoch()`,[regulation,owner,leaseSeconds]);
  return owns(owner);
 };
 const renew=async(owner)=>{
  await query('UPDATE learning_cycle_control SET lease_until=unixepoch()+? WHERE regulation=? AND owner=? AND paused=0 AND lease_until>unixepoch()',[leaseSeconds,regulation,owner]);
  return owns(owner);
 };
 const release=async(owner)=>{
  await query("UPDATE learning_cycle_control SET owner='',lease_until=0 WHERE regulation=? AND owner=?",[regulation,owner]);
 };
 const finish=async(owner,watermark,state)=>{
  await query(`INSERT INTO learning_cycle_progress(regulation,mode,engine_version,watermark,checked_at,result_state)
    SELECT ?,?,?,?,unixepoch(),? WHERE ${leasePredicate}
    ON CONFLICT(regulation,mode,engine_version) DO UPDATE SET watermark=excluded.watermark,checked_at=excluded.checked_at,result_state=excluded.result_state`,
    [regulation,mode,engineVersion,watermark,state,regulation,owner]);
  const readback=await progress();
  return readback?.watermark===watermark&&readback.result_state===state&&await owns(owner);
 };
 return {control,cursor,progress,acquire,renew,owns,release,finish};
}

export async function runDurableCycle(query,options,run){
 const {regulation,engineVersion,mode='live',leaseSeconds=1800,heartbeatMs=60000,
  extra=()=>'',owner=randomUUID(),localPaused=()=>false,checkpointSecret=null}=options;
 if(!Number.isInteger(heartbeatMs)||heartbeatMs<1000||heartbeatMs>=leaseSeconds*1000)throw Error('invalid lease heartbeat');
 const store=checkpoint(query,{regulation,engineVersion,mode,leaseSeconds});
 const completed=async watermark=>{const p=await store.progress();return p?.watermark===watermark&&!isPartialReview(p.result_state);};
 if(localPaused()||(await store.control())?.paused)return {state:'paused'};
 let watermark=await store.cursor(await extra());
 if(await completed(watermark))return {state:'unchanged'};
 if(!await store.acquire(owner))return {state:'busy'};
 let lost=false, renewing=null;
 const heartbeat=setInterval(()=>{
  if(renewing||lost)return;
  renewing=store.renew(owner).then(ok=>{if(!ok)lost=true;}).catch(()=>{lost=true;}).finally(()=>{renewing=null;});
 },heartbeatMs);
 heartbeat.unref?.();
 try{
  if(localPaused()||!await store.owns(owner))return {state:'paused'};
  // Another host could have completed between the idle check and lease.
  watermark=await store.cursor(await extra());
  if(await completed(watermark))return {state:'unchanged'};
  const previous=await store.progress();
  const verification=checkpointSecret?verificationProgress(checkpointSecret,{regulation,engineVersion,mode},previous?.result_state,async payload=>{
   if(lost||localPaused()||!await store.owns(owner))return false;
   return store.finish(owner,watermark,payload);
  }):null;
  const result=await run(fencedQuery(query,regulation,owner),{owner,watermark,verification});
  if(lost||localPaused()||!await store.owns(owner))return {state:'lease-lost',result};
  // Store the watermark of the input at the beginning, never that of a new
  // match which arrived during the benchmark. Next poll picks up that match.
  if(!terminalPro.has(result?.state)||!terminalStandard.has(result?.standard?.state))
   return {state:'retry',result};
  if(!await store.finish(owner,watermark,result.state+'/'+result.standard.state))return {state:'lease-lost',result};
  return {state:'checked',result};
 }finally{
  clearInterval(heartbeat);
  if(renewing)await renewing;
  await store.release(owner);
 }
}

// Detect changes in Standard's existing private candidate input without
// uploading candidate files, notes or metadata. It retains its own anchor gate.
// An approval changes the incumbent against which the same recorded
// games are analyzed. Carry-over restoration is not completion of fresh
// candidate analysis: reopen exactly once for a new approved version.
// This is only an input cursor; the approval/evidence gate is unchanged.
export async function approvedVersionCursor(query,regulation,engineVersion){
 const [r]=await query('SELECT policy_version FROM approved_learning_policy WHERE regulation=? AND engine_version=? AND approved=1',[regulation,engineVersion]);
 if(!r)return '';
 if(!/^[a-f0-9]{64}$/.test(r.policy_version||''))throw Error('invalid active approval cursor');
 return r.policy_version;
}
async function extraSignature(dir,query,regulation,engineVersion,hasSelfplay){
 const std=process.env.POKECA_STANDARD_CANDIDATE_DIR||join(dir,'standard-candidates');
 let files=[];
 try{files=readdirSync(std).filter(f=>f.endsWith('.json')).sort();}catch(e){if(e.code!=='ENOENT')throw e;}
 const signature=files.map(f=>[f,hex(readFileSync(join(std,f)))]);
 const anchor=process.env.POKECA_ANCHOR_DIR||'';
 const selfplayGames=Number(process.env.POKECA_SELFPLAY_GAMES??0);
 const selfplayDay=Math.floor((Date.now()+9*3600000)/86400000);
 // Include the durable batch progress, not the machine's temporary files.
 // This lets another bounded run continue on the same day, and ensures a
 // zero-new-games run can verify already recorded compatible evidence.
 const [batch]=hasSelfplay?await query("SELECT batch_id,json_array_length(payload,'$.rows') AS games FROM learning_selfplay_checkpoint WHERE regulation=?",[regulation]):[];
 const approved=await approvedVersionCursor(query,regulation,engineVersion);
 return reviewId({signature,approved,selfplay:hasSelfplay?{games:selfplayGames,day:selfplayGames>0?selfplayDay:null,batch:batch?.batch_id??'',completed:batch?.games??0}:null,anchor:anchor&&existsSync(join(anchor,'ui/engine.bundle.js'))?hex(readFileSync(join(anchor,'ui/engine.bundle.js'))):null});
}
async function main(){
 const {d1Query,storage}=await import('./pro-store.mjs');
 const {compat,onlineKey}=await import('./pro-match.mjs');
 const {cycle}=await import('./pro-cycle.mjs');
 const env=process.env,dir=env.POKECA_EVIDENCE_DIR;
 if(!dir||!dir.startsWith('/'))throw Error('private absolute evidence directory required');
 const watch=process.argv.includes('--watch'),activate=process.argv.includes('--activate');
 if(activate&&env.POKECA_PRO_APPROVAL!=='enabled')throw Error('approval disabled');
 const sec=Number(env.POKECA_MATCH_POLL_SECONDS??60);
 if(!Number.isInteger(sec)||sec<60||sec>86400)throw Error('poll interval must be 60..86400 seconds');
 const query=await d1Query(env);
 const selfplayGames=Number(env.POKECA_SELFPLAY_GAMES??0);
 if(!Number.isInteger(selfplayGames)||selfplayGames<0||selfplayGames>12)throw Error('selfplay quota must be 0..12 games per cycle');
 const [selfplaySchema]=await query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='learning_selfplay_checkpoint'",[]);
 const hasSelfplay=selfplaySchema?.n===1;
 if(selfplayGames&&!hasSelfplay)throw Error('selfplay checkpoint migration required');
 // Missing migration is a setup error, not a reason to silently poll or
 // fall back to an unprotected approval route.
 const schema=checkpoint(query,{regulation:compat.regulation,engineVersion:compat.engineVersion,mode:activate?'live':'dry'});
 await schema.control();await schema.progress();
 do{
  // Node caches imports. Never tag a run from cached old code as a new
  // version after files are replaced in place. The existing supervisor
  // must start a fresh process against the updated checkout.
  assertResearchSourcesCurrent();
  try{
   const r=await runDurableCycle(query,{regulation:compat.regulation,engineVersion:compat.engineVersion,
    mode:activate?'live':'dry',checkpointSecret:env.CLOUDFLARE_API_TOKEN,extra:()=>extraSignature(dir,query,compat.regulation,compat.engineVersion,hasSelfplay),localPaused:()=>existsSync(join(dir,'PAUSE'))},
    async (q,{owner,verification})=>{
     const db=storage(q,compat,onlineKey);
     db.verification=verification;
     if(hasSelfplay){
      const {collectSelfplayBatch,databaseSelfplayCheckpoint}=await import('./selfplay-training.mjs');
      const checkpoints=databaseSelfplayCheckpoint(q,{regulation:compat.regulation,owner});
      // A bounded rolling research batch, never a chargeable model call.
      // Day-group rotation gives new independent seeds; no repeat of a
      // game within the same batch after a management-machine replacement.
      const day=Math.floor((Date.now()+9*3600000)/86400000),period=Math.floor(day/16);
      const start=1000000+parseInt(reviewId({selfplayPeriod:period,engine:compat.engineVersion}).slice(0,6),16);
      const last=selfplayGames===0?await checkpoints.latestIdentity():null;
      // Reading older generations cannot silently turn into new training
      // or relabel an old proof. collectSelfplayBatch checks exact identity.
      const batch=await collectSelfplayBatch({directory:dir,start:last?.start??start,games:last?.games??96,maxNewGames:selfplayGames,
       checkpointStore:checkpoints});
      db.selfplay=async()=>({candidate:batch.summary.candidate,targetCandidate:batch.summary.targetCandidate,digest:batch.digest});
     }
     const r=await cycle(db,dir,activate);assertResearchSourcesCurrent();return r;
    });
   if(!watch||!['unchanged','busy','paused'].includes(r.state))console.log(JSON.stringify(r));
  }catch(e){
   if(!watch)throw e;
   console.error('durable learning stopped this iteration without marking it complete:',String(e.message).split('\n')[0]);
  }
  if(watch)await sleep(sec*1000);
 }while(watch);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(e=>{console.error('durable learning not completed:',String(e.message).split('\n')[0]);process.exitCode=1;});
