// Offline bounded research cycle. Input is the export of only sanitized rows,
// never the full hidden game records. Output is an UNAPPROVED candidate
// manifest. A private authorized operator must later run the independent
// holdout gate; do not deploy or write approved_learning_policy here.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';import {priorities} from './shared-learning-priority.mjs';
import {humanExperiencePriorities} from './human-experience-priority.mjs';
import learner from './learn-from-experience.cjs';
const [repo,exportFile,outDir,seedArg='730011',budgetArg='3']=process.argv.slice(2);
const budget=Number(budgetArg),startSeed=Number(seedArg);
if(!Number.isInteger(budget)||budget<1||budget>12||!Number.isSafeInteger(startSeed))throw Error('bounded budget 1-12 replay pairs required');
const engineVersion=crypto.createHash('sha256').update(fs.readFileSync(path.join(repo,'ui/engine.bundle.js'))).digest('hex');
const regulation='H/I/J';const aiVersion=crypto.createHash('sha256').update('standard:'+engineVersion).digest('hex');
const basePolicy=learner.hash({engineVersion,policy:'chooseTacticalCandidate'});
const received=JSON.parse(fs.readFileSync(exportFile,'utf8'));
if(!Array.isArray(received)||received.length>1000)throw Error('bounded sanitized export required');
const queue=priorities(received.map(r=>r.payload??r),{regulation,engineVersion,aiVersion});
fs.mkdirSync(outDir,{recursive:true});
const human=humanExperiencePriorities(received.map(r=>r.payload??r),{regulation,engineVersion,aiVersion});
// Human observations alone cannot reconstruct the recorded action-time state.
// Review the device's exact local archive instead of matching unrelated games.
const supported=queue.queue.filter(r=>r.chosenType==='attach_energy'&&r.alternativeType==='attach_energy');
let rows=[],runs=[];
if(supported.length){
 const script=fileURLToPath(new URL('collect-paired-replay.cjs',import.meta.url));
 for(let i=0;i<budget;i++){
  const seed=startSeed+i*7919,pattern=supported[i%supported.length],phase=pattern.phase;
  const filename=path.join(outDir,'pair-'+engineVersion.slice(0,12)+'-'+seed+'-'+phase+'-'+learner.hash({reasonCode:pattern.reasonCode,detail:pattern.detail,human:pattern.human??null}).slice(0,12)+'.json');
  if(!fs.existsSync(filename)){
   const result=spawnSync(process.execPath,[script,repo,filename,String(seed),phase||'',JSON.stringify({reasonCode:pattern.reasonCode,detail:pattern.detail,human:pattern.human??null})],{encoding:'utf8',timeout:180000});
   if(result.status!==0){runs.push({seed,phase,status:'failed'});continue;}
  }
  if(!fs.existsSync(filename)){runs.push({seed,phase,status:'no_eligible_comparison'});continue;}
  const saved=JSON.parse(fs.readFileSync(filename,'utf8'));
  if(saved.row?.engineVersion===engineVersion&&saved.row?.basePolicy===basePolicy&&saved.seed===seed&&(!phase||saved.row?.phase===phase)){rows.push({...saved.row,purpose:saved.row.purpose??saved.reason});runs.push({seed,phase,status:'paired',baseline:saved.row.baseline,alternative:saved.row.alternative});}
 }
}
const learned=learner.learn(rows,{regulation,engineVersion,basePolicy});
const report={version:2,queue,human,supportedPatterns:supported.length,runs,learned,adopted:false,notEvaluated:['other action classes','unseen deck holdout','actual Android p95','live Cloudflare integration']};
fs.writeFileSync(path.join(outDir,'candidate.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({accepted:queue.accepted,humanMatches:human.humanMatches,humanHypotheses:human.queue.length,supportedPatterns:supported.length,paired:rows.length,qualifiedRules:learned.model.rules.length,adopted:false}));
