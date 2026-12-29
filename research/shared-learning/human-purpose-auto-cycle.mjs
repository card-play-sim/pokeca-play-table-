// Offline research only: capture natural incumbent decisions, compare EVERY
// legal alternative, promote only fully reviewed good alternatives, then
// test the frozen hypotheses on other genuine tournament lists. No DB or
// production policy access. Exact roots/checkpoints stay outside the repo.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {play,compat} from './pro-match.mjs';
import {reviewPosition,replayPolicyOptions,makePurposeModel,validateTrial} from '../../ui/human-exact-review.mjs';
import {strategicLearningGuard,STRATEGIC_LEARNING_VERSION,validProModel} from '../../ui/learning-policy-runtime.mjs';
import {qualifiedPurposeModel,modelDigest} from './human-purpose-qualification.mjs';

const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),hash=x=>createHash('sha256').update(x).digest('hex');
const clone=x=>JSON.parse(JSON.stringify(x));
const ops=new Set(['attach_energy','evolve','attack_turn','use_ability','play_item','play_supporter','bench_basic','end_turn','retreat','play_stadium']);
const atomic=(file,value)=>{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600});fs.renameSync(tmp,file);};
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const count=(o,k)=>o[k]=(o[k]??0)+1;
const fingerprint=d=>hash(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()));
export function splitPlan(pair,train,holdout,next){
 assert([0,1].includes(pair));assert(train.length>=2&&holdout.length>=2);
 const all=[...train,...holdout,next];assert(all.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0xffffffff));
 assert.equal(new Set(all).size,all.length,'train, holdout, next seeds must be disjoint');
 return {pair,train,holdout,next};
}
// Select a fixed, diverse sample BEFORE judging outcomes. Missing or
// timed-out choices are not labels; do not cherry pick a favorable result.
export function selectTrainingRows(rows,limit,types=null){
 const seen=new Set(),out=[];
 for(const [index,a] of rows.entries()){
  const t=a.before?.type;
  if(a.timedOut||!ops.has(t)||types&&!types.includes(t)||seen.has(t))continue;
  seen.add(t);out.push(index);if(out.length===limit)break;
 }
 return out;
}
async function stepFor(E,a,chosen){
 const q=await replayPolicyOptions(E,a.root,a.actor);
 if(q.truncated)return null;
 const i=q.legalActions.findIndex(x=>eq(x,chosen)),action=q.representatives[i];
 if(!action)return null;
 let g=clone(a.root);const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v}});
 if(!port.loadGame(g).ok||!port.dispatch(a.actor,clone(action)).ok)return null;
 return {sequence:1,beforeState:a.root,afterState:g,playerId:a.actor,action,result:{ok:true},legality:'LEGAL'};
}
// Resume only at complete comparison chunks on the exact immutable root.
// No inferred labels and no one-alternative discovery masquerading as a
// full good move. The order of chosen alternatives is fixed by the engine.
export async function reviewRecordedDecision(E,a,checkpoint,save,{maxAlternatives=3,maxSteps=36}={}){
 const key=hash(JSON.stringify({strategyVersion:STRATEGIC_LEARNING_VERSION,position:a}));
 let state=checkpoint??{key,stage:'base',base:null,options:[],index:0,attempts:[],result:null};
 assert.equal(state.key,key,'checkpoint root mismatch');
 // A fully compared, not-proven-worse alternative can be a research
 // hypothesis when it beat the incumbent, even if its tradeoffs prevent an
 // absolute good label. It MUST NOT count as a confirmed good move or skip
 // the independent all-legal qualification gate. Keep the two lanes separate.
 const hypotheses=()=>state.attempts.flatMap((x,i)=>x.allowed&&x.status==='unknown'&&x.reason==='mixed_or_unmodeled'&&x.compared>0&&x.compared===x.alternativeCount&&state.options[i]?.pair?
  [{complete:true,status:'bad',purposePairs:[state.options[i].pair],evidence:'relative_only'}]:[]);
 if(state.result){
  if(!state.result.hypotheses){state.result.hypotheses=state.result.position?[]:hypotheses();save(state);}
  return state.result;
 }
 const baseStep=await stepFor(E,a,a.before);
 const finish=(reason,status,position=null)=>{
  state.result={reason,status,position,base:state.base?.report??null,attempts:state.attempts,hypotheses:position?[]:hypotheses()};save(state);return state.result;
 };
 if(!baseStep)return finish('unmapped_incumbent','unknown');
 const review=async(step,previous,onBetterAlternative)=>{
  const p=await reviewPosition(E,step,{maxAlternatives,maxSteps,previous,onBetterAlternative});
  const {rows,...report}=p;return report;
 };
 if(state.stage==='base'){
  while(!state.base?.report?.complete){
   const p=await review(baseStep,state.base?.progress??null,w=>{
    if(!state.options.some(x=>eq(x.action,w.action)))state.options.push(w);
   });
   state.base={progress:p.progress,report:p};save(state);
  }
  if(state.base.report.status!=='bad')return finish('base_'+state.base.report.status,state.base.report.status);
  state.stage='alternatives';save(state);
 }
 const q=E.getAIPolicyOptions(a.root,a.actor),base=q.legalActions.find(x=>eq(x,a.before));
 while(state.index<state.options.length){
  const w=state.options[state.index],alt=q.legalActions.find(x=>eq(x,w.action));
  if(!base||!alt){state.attempts.push({status:'unknown',reason:'public_action_missing'});state.index++;save(state);continue;}
  const guard=strategicLearningGuard(q,base,alt,a.receipt,E);
  const step=await stepFor(E,a,alt);
  if(!step){state.attempts.push({status:'unknown',reason:'unmapped_alternative'});state.index++;save(state);continue;}
  while(!state.alternative?.complete){
   state.alternative=await review(step,state.alternative?.progress??null);save(state);
  }
  const p=state.alternative;
  state.attempts.push({status:p.status,compared:p.compared,alternativeCount:p.alternativeCount,reason:p.reason,guard:guard.reason,allowed:guard.allow});
  if(p.status==='good'&&p.compared===p.alternativeCount&&p.compared>0&&guard.allow){
   return finish('full_good_alternative','bad',{complete:true,status:'bad',purposePairs:[w.pair],originalCompared:state.base.report.compared,preferredCompared:p.compared});
  }
  state.alternative=null;state.index++;save(state);
 }
 return finish(state.attempts.some(x=>x.status==='good'&&!x.allowed)?'full_good_but_strategically_protected':state.options.length?'no_full_good_alternative':'no_mapped_superior_alternative','bad');
}

async function main(){
 const dir=path.resolve(process.argv[2]??'');assert(process.argv[2]&&dir!==process.cwd()&&!dir.startsWith(process.cwd()+path.sep),'research archive must be outside repository');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
 const pairs=[read('research/prebattle-input.json').decks,read('tests/fixtures/pro-private-tournament-decks.json')];
 const seedList=(name,defaults)=>(process.env[name]??defaults).split(',').map(Number);
 const config={version:3,engineVersion:compat.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,
  ...splitPlan(Number(process.env.TRAIN_PAIR??0),seedList('TRAIN_SEEDS','91231,91232'),seedList('HOLDOUT_SEEDS','95831,95832'),Number(process.env.NEXT_SEED??95833)),
  captureLimit:Number(process.env.CAPTURE_LIMIT??36),sampleLimit:Number(process.env.SAMPLE_LIMIT??3),
  types:(process.env.TRAIN_TYPES??'attach_energy,evolve,attack_turn').split(','),holdoutLimit:Number(process.env.HOLDOUT_LIMIT??0)};
 assert([config.sampleLimit,config.captureLimit,config.holdoutLimit].every(Number.isSafeInteger)&&config.sampleLimit>0&&config.sampleLimit<=10&&config.captureLimit>0&&config.captureLimit<=100&&config.holdoutLimit>=0&&config.holdoutLimit<=100);
 assert(config.types.every(t=>ops.has(t)));
 const configFile=path.join(dir,'config.json');
 if(fs.existsSync(configFile))assert(eq(read(configFile),config),'incompatible existing research configuration');
 else atomic(configFile,config);
 const deckIds=pairs.map(p=>p.map(fingerprint));assert.equal(new Set(deckIds.flat()).size,4);
 let reports=[],hypothesisReports=[],sampled=0,baseCounts={},trainComparisons=0,confirmed=0,relativeHypotheses=0;
 for(const seed of config.train){
  const file=path.join(dir,'capture-'+seed+'.json');
  if(!fs.existsSync(file)){
   const rows=[],journal=path.join(dir,'capture-'+seed+'.pending.jsonl');
   // Retain any interrupted run as a separate archive. Never append a new
   // wall-clock game to the old game or train on an uncommitted capture.
   if(fs.existsSync(journal))fs.renameSync(journal,journal+'.interrupted-'+Date.now());
   fs.writeFileSync(journal,'',{flag:'wx',mode:0o600});
   const r=await play({seed,seat:'you',deckPair:pairs[config.pair],decisionLimit:config.captureLimit,decisionAudit:a=>{
    const record=clone(a);rows.push(record);fs.appendFileSync(journal,JSON.stringify(record)+'\n');
   }});
   atomic(file,{engineVersion:compat.engineVersion,seed,decks:r.decks,rows});fs.unlinkSync(journal);
  }
  const archive=read(file);assert.equal(archive.engineVersion,compat.engineVersion);assert.equal(archive.seed,seed);assert(eq(archive.decks,deckIds[config.pair]));
  const indexes=selectTrainingRows(archive.rows,config.sampleLimit,config.types);
  const report={matchId:'natural-pro-'+seed,positions:[]},relative={matchId:report.matchId,positions:[]};
  console.log('CAPTURE',JSON.stringify({seed,decisions:archive.rows.length,indexes}));
  for(const i of indexes){
   sampled++;
   const checkpointFile=path.join(dir,'review-'+seed+'-'+i+'.json');
   const result=await reviewRecordedDecision(E,archive.rows[i],fs.existsSync(checkpointFile)?read(checkpointFile):null,s=>atomic(checkpointFile,s));
   count(baseCounts,result.status);trainComparisons+=result.base?.compared??0;
   if(result.position){report.positions.push(result.position);confirmed++;}
   relative.positions.push(...result.hypotheses);relativeHypotheses+=result.hypotheses.length;
   console.log('TRAIN',JSON.stringify({seed,index:i,turn:archive.rows[i].root.turnNumber,type:archive.rows[i].before.type,status:result.status,reason:result.reason,baseCompared:result.base?.compared,attempts:result.attempts,learned:!!result.position,hypotheses:result.hypotheses.length}));
  }
  reports.push(report);hypothesisReports.push(relative);
 }
 const strict=makePurposeModel(reports),generated=makePurposeModel([...reports,...hypothesisReports]);assert(!validProModel(generated,{}));
 atomic(path.join(dir,'training.json'),{reports,hypothesisReports,model:generated,sampled,baseCounts,trainComparisons,confirmed,relativeHypotheses,strictRules:strict.rules.length});
 console.log('CANDIDATES',JSON.stringify({sampled,baseCounts,trainComparisons,confirmed,relativeHypotheses,strictRules:strict.rules.length,rules:generated.rules.length,model:generated}));
 const evaluated=[];let pinned=null;
 // Evaluate each rule separately, with fresh disjoint held-out games.
 for(const [index,rule] of generated.rules.entries()){
  const model={schema:'local-purpose-v1',rules:[rule]},digest=modelDigest(model),evidence=[];
  for(const seed of config.holdout){
   const file=path.join(dir,'test-'+index+'-'+seed+'.json');
   if(fs.existsSync(file)){const saved=read(file);assert.equal(saved.digest,digest);evidence.push(saved);continue;}
   const stats={screened:0,changed:0,improved:0,fullGood:0,regressed:0,unknown:0,equal:0,illegal:0,timeout:0,guards:{}};
   const audit=file+'.audit.jsonl',pending=audit+'.pending';
   if(fs.existsSync(pending))fs.renameSync(pending,pending+'.interrupted-'+Date.now());
   fs.writeFileSync(pending,'',{flag:'wx',mode:0o600});
   const r=await play({seed,seat:'you',deckPair:pairs[1-config.pair],candidate:model,decisionLimit:config.holdoutLimit,decisionAudit:async a=>{
    fs.appendFileSync(pending,JSON.stringify(a)+'\n');
    stats.screened++;count(stats.guards,a.screen??'unspecified');if(a.timedOut){stats.timeout++;return;}
    if(eq(a.before,a.after))return;stats.changed++;
    const q=E.getAIPolicyOptions(a.root,a.actor);
    if(!q.legalActions.some(x=>eq(x,a.after))){stats.illegal++;return;}
    const v=await validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before:a.before,after:a.after},{maxSteps:36});
    count(stats,v.status);
    if(v.status==='improved'){
     const step=await stepFor(E,a,a.after);let p=null;
     if(step)do{p=await reviewPosition(E,step,{maxSteps:36,maxAlternatives:4,previous:p?.progress??null});}while(!p.complete);
     if(p?.status==='good'&&p.compared===p.alternativeCount)stats.fullGood++;
    }
   }});
   // The existing qualification helper requires a completed game and all
   // changes positive. Distinct seat/deck fingerprints are pinned via the
   // actual pair/seed used by the tournament match generator.
   stats.timeout=Math.max(stats.timeout,r.timeouts)+r.otherTimeouts;stats.illegal+=r.illegal;
   fs.renameSync(pending,audit);
   const row={...stats,digest,engineVersion:compat.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,heldout:true,completed:r.result!=='partial',match:String(seed),deck:r.decks[(seed>>1)&1]};
   atomic(file,row);evidence.push(row);console.log('HOLDOUT',JSON.stringify({index,seed,...row}));
  }
  const qualified=qualifiedPurposeModel(model,evidence,compat.engineVersion);
  evaluated.push({index,evidence,qualified:!!qualified});
  if(!pinned&&qualified)pinned=qualified;
 }
 // Always run a fresh research match: the failed/empty candidate must not
 // leak through. A qualified model is still NOT a production policy.
 const nextFile=path.join(dir,'next.json');
 let next=fs.existsSync(nextFile)?read(nextFile):null;
 if(!next){
  const r=await play({seed:config.next,seat:'you',deckPair:pairs[1-config.pair],candidate:pinned});
  if(!pinned)assert.equal(r.changes,0);
  next={seed:config.next,qualified:!!pinned,result:r.result,steps:r.steps,changes:r.changes,illegal:r.illegal};
  atomic(nextFile,next);
 }
 const result={sampled,baseCounts,trainComparisons,confirmed,relativeHypotheses,strictRules:strict.rules.length,rules:generated.rules.length,evaluated,next,productionApproved:0};
 atomic(path.join(dir,'result.json'),result);console.log('RESULT',JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(e=>{console.error(e);process.exitCode=1;});
