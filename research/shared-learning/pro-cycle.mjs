// Trusted local process: database input can propose but cannot supply test results.
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {analyze} from './pro-analysis.mjs';
import {replayHuman} from './human-public-replay.mjs';
import {assess} from './pro-evidence.mjs';
import {compat,hash,onlineKey,play,trainingIds} from './pro-match.mjs';
import {storage,d1Query} from './pro-store.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';

export async function proposal(db){
 const baseline=await db.current();
 const rows=await db.recent(baseline.aiVersion);
 const analysis=analyze(rows,compat,baseline.aiVersion,baseline.model);
 const replay=await replayHuman(analysis.audit.humanPublic.observations,compat);
 analysis.humanReplay=replay;
 // Prefer a distinct human-derived proposal; the unchanged existing gate
 // still requires independent paired games before any policy installation.
 if(replay.candidate&&JSON.stringify(replay.candidate.rules)!==JSON.stringify(baseline.model?.rules))analysis.candidate=replay.candidate;
 const {candidate}=analysis;
 if(!candidate)return {state:'insufficient',analysis};
 if(!validProModel(candidate,compat))throw Error('incompatible candidate');
 const id=hash(JSON.stringify({baseline:baseline.version,candidate}));
 return {state:'candidate',baseline,analysis,id};
}
function regressions(){
 for(const args of [['scripts/build-pwa-release.cjs','--check'],['scripts/build-teacher-browser.cjs','--check'],
  ...['ai-pro-private-observation.test.cjs','ai-pro-turn-budget.test.cjs','ai-standard-only.test.cjs',
   'online-learning.test.mjs','learning-client-integration.test.mjs','human-public-analysis.test.mjs','pro-cycle.test.mjs'].map(s=>['tests/'+s])]){
  execFileSync(process.execPath,args,{stdio:'pipe',timeout:180000});
 }
}
function save(file,data){
 writeFileSync(file+'.tmp',JSON.stringify(data,null,2)+'\n',{mode:0o600});
 renameSync(file+'.tmp',file);
}
export async function cycle(db,dir,activate=false){
 const p=await proposal(db);
 if(p.state!=='candidate')return p;
 const {baseline,id,analysis}=p;
 mkdirSync(dir,{recursive:true,mode:0o700});
 const target=join(dir,id+(activate?'.live':'.dry')+'.json');
 if(existsSync(target))return {state:'already-checked',id};
 // One trial per candidate and incumbent. Never retry rejected weights with
 // fresh seeds. Do not accept a cached benchmark file as authority to approve.
 const start=1000000+parseInt(id.slice(0,7),16),games=[];
 const candidate=analysis.candidate;
 regressions();
 for(const mode of ['pro','standard'])for(let i=0;i<24;i++)for(const seat of ['ai','you']){
  if(existsSync(join(dir,'PAUSE')))return {state:'paused'};
  games.push(await play({mode,seat,seed:start+i,matchup:i%2,
   candidate:mode==='pro'?candidate:null,previous:mode==='pro'?baseline.model:null}));
 }
 const decision=assess(games,trainingIds,start);
 const report={id,start,analysis,incumbent:baseline.version,trainingIds,games,decision};
 const evidence=hash(JSON.stringify(report));
 save(target+'.evidence',report);
 let installed=null;
 if(activate&&decision.adopt){
  regressions();
  const latest=await proposal(db);
  if(latest.id!==id||existsSync(join(dir,'PAUSE')))return {state:'stale'};
  installed=await db.install(candidate,baseline.version,report);
 }
 const result={id,evidence,decision,installed,state:installed?'installed':decision.adopt?'eligible':'rejected'};
 save(target,result);
 return result;
}
async function main(){
 const env=process.env,dir=env.POKECA_EVIDENCE_DIR;
 if(!dir||!dir.startsWith('/'))throw Error('private absolute evidence directory required');
 const watch=process.argv.includes('--watch'),activate=process.argv.includes('--activate');
 if(activate&&env.POKECA_PRO_APPROVAL!=='enabled')throw Error('approval disabled');
 do{
  if(!existsSync(join(dir,'PAUSE'))){
   const db=storage(await d1Query(env),compat,onlineKey);
   console.log(JSON.stringify(await cycle(db,dir,activate)));
  }
  if(watch)await sleep(86400000);
 }while(watch);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(e=>{console.error('cycle stopped without further approvals:',e.message.split('\n')[0]);process.exitCode=1;});
