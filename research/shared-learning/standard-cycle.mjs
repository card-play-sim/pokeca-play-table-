// Standard-side learning delivery: the second half of the
// dual-delivery wiring (ホタさん, 2026-12-28 13:03 JST — candidates
// go to the pro side with no win/loss gate, and to the standard side
// only on a 10-0 sweep against the frozen anchor). Until this module
// existed, the automatic cycle wrote only pro profiles and the
// standard side's receiver (learningRuntime, schema 1) had never
// received a candidate at all.
//
// Candidate source: schema-1 models produced by the repository's
// existing standard learner (research/shared-learning/
// learn-from-experience.cjs, driven offline by run-learning-cycle.mjs
// from trusted paired replays). That learner is candidate-only by
// design and this module is its delivery route: drop a model JSON —
// or the run-learning-cycle report carrying it under
// learned.model / model — into the candidate directory
// (POKECA_STANDARD_CANDIDATE_DIR, default <evidenceDir>/
// standard-candidates). Generating paired replays inside the live
// cycle is deliberately NOT done here; see the design notes in
// fix-learning-dual-delivery-report.md.
//
// A candidate whose engine generation no longer matches the current
// build is skipped (the app's runtime would refuse it anyway); the
// offline learner must regenerate it against the current bundle.
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {hash,trainingIds} from './pro-match.mjs';
import {LEARNING_RULES,standardGateVersion} from './learning-rules.mjs';
import {assessStandardCheck} from './standard-evidence.mjs';
import {standardStorage} from './standard-store.mjs';
import {validModel} from '../../ui/learning-policy-runtime.mjs';
import {reviewId,assertResearchSourcesCurrent} from './cycle-source-version.mjs';

const GATE=standardGateVersion();
function save(file,data){
 writeFileSync(file+'.tmp',JSON.stringify(data,null,2)+'\n',{mode:0o600});
 renameSync(file+'.tmp',file);
}
export async function standardProposal(query,dir){
 assertResearchSourcesCurrent();
 const store=standardStorage(query);
 const current=await store.current();
 const candDir=process.env.POKECA_STANDARD_CANDIDATE_DIR||join(dir,'standard-candidates');
 const skipped=[];
 let files=[];
 try{files=readdirSync(candDir).filter(f=>f.endsWith('.json')).sort();}catch{/* no candidate directory yet */}
 let candidate=null,candidateFile=null;
 const digests=[];
 for(const f of files){
  let parsed=null,text='';
  try{text=readFileSync(join(candDir,f),'utf8');parsed=JSON.parse(text);}catch{skipped.push({file:f,reason:'unreadable'});continue;}
  digests.push(f+':'+hash(text));
  const model=parsed?.learned?.model??parsed?.model??parsed;
  if(!model||model.schema!==1){skipped.push({file:f,reason:'not a schema-1 model'});continue;}
  if(!validModel(model,store.compat)){skipped.push({file:f,reason:'incompatible with current build'});continue;}
  candidate=model;candidateFile=f;break;
 }
 if(!candidate)return {state:files.length?'no-compatible-candidate':'no-candidate',skipped,store,current};
 const input=hash(digests.join(','));
 const anchorDir=process.env.POKECA_ANCHOR_DIR||'';
 const anchorHash=anchorDir&&existsSync(join(anchorDir,'ui/engine.bundle.js'))?hash(readFileSync(join(anchorDir,'ui/engine.bundle.js'))):null;
 const id=reviewId({side:'standard',baseline:current.version,candidate,input,gate:GATE,anchorHash});
 return {state:'candidate',store,current,candidate,candidateFile,id,input,skipped};
}
export async function standardCycle(db,dir,activate=false){
 const query=db?.query;
 if(typeof query!=='function')return {side:'standard',state:'unavailable',error:'policy query channel missing'};
 const p=await standardProposal(query,dir);
 if(p.state!=='candidate')return {side:'standard',state:p.state,skipped:p.skipped};
 const {store,current,candidate,id}=p;
 mkdirSync(dir,{recursive:true,mode:0o700});
 const target=join(dir,'standard-'+id+(activate?'.live':'.dry')+'.json');
 if(existsSync(target))return {side:'standard',state:'already-checked',id};
 const anchorDir=process.env.POKECA_ANCHOR_DIR||'';
 if(!anchorDir||!existsSync(join(anchorDir,'ui/engine.bundle.js')))
  return {side:'standard',state:'anchor-unavailable',id,anchor:LEARNING_RULES.standard.candidateGate.anchor};
 // One trial per (candidate, input set, incumbent): the id
 // fingerprints all three, so a rejected candidate is retried only
 // when something it was judged against actually changed.
 const start=2000000+parseInt(id.slice(0,7),16);
 const {playStandardCheck}=await import('./standard-match.mjs');
 const games=await playStandardCheck({candidate,compat:store.compat,anchorDir,start,dir});
 if(!games)return {side:'standard',state:'paused',id};
 const decision=assessStandardCheck(games,trainingIds,[start]);
 const report={id,start,bases:[start],gate:GATE,analysis:{candidate},incumbent:current.version,trainingIds,games,decision};
 const evidence=hash(JSON.stringify(report));
 save(target+'.evidence',report);
 let installed=null;
 if(activate&&decision.adopt){
  const latest=await standardProposal(query,dir);
  if(latest.id!==id||existsSync(join(dir,'PAUSE')))return {side:'standard',state:'stale',id};
  assertResearchSourcesCurrent();
  installed=await store.install(candidate,current.version,report);
 }
 const result={side:'standard',id,evidence,decision,installed,state:installed?'installed':decision.adopt?'eligible':'rejected'};
 save(target,result);
 return result;
}
