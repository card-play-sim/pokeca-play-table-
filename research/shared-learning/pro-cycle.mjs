// Trusted local process: database input can propose but cannot supply test results.
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {analyze,refineOperations} from './pro-analysis.mjs';
import {assess, assessRule} from './pro-evidence.mjs';
import {LEARNING_RULES, gateMode, gateVersion, ruleKey} from './learning-rules.mjs';
import {compat,hash,onlineKey,play,trainingIds,validationIds,trainingDecks} from './pro-match.mjs';
import {storage,d1Query} from './pro-store.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';

// Gate semantics are versioned into the candidate id: changing the gate
// re-verifies existing candidates instead of trusting an old verdict.
//
// Gate mode (2026-12-28, ホタさん's decision): the staged verification
// (96 games + a second 96 on fresh seeds, ~2h measured) is suspended as
// a temporary measure. The loop now runs short: verify over 10 games,
// reflect only what passes, then verify the next candidate the same way.
// Set POKECA_GATE_MODE=staged to restore the staged gate ('staged-v2')
// exactly as it was; any other value, including unset, selects quick.
// The rule itself lives in learning-rules.mjs (single source of
// truth); gateMode()/gateVersion() there resolve the mode and the
// candidate-id gate label from it.
//
// Dual delivery (2026-12-28 13:03 JST, ホタさん: "候補はプロへ門なし・
// 標準へは10戦全勝で反映"): in quick mode the PRO candidate is no
// longer judged on wins at all. Its 10 games against the incumbent
// are a safety check (stage 'safety' in pro-evidence.mjs): schema
// validity plus structural floors — zero illegal actions, bounded
// latency — remain necessary. As of 2026-12-30, the quick runner also
// requires reasoned same-board decision improvement, not a win gate. The 10-0 sweep requirement moved to the standard side,
// whose delivery (standard-cycle.mjs) runs as part of every cycle()
// below and installs only on a clean sweep against the frozen
// anchor. The staged mode is unchanged and remains a pro-only
// escape hatch.
//
// Partial adoption (ホタさん, 2026-12-24 / 2026-12-28: "全体が落ちて
// も良い部分は捨てない"): when the bundle fails its safety check,
// the cycle does not stop at 'rejected'. Each NEW rule of the
// candidate (one the incumbent does not already carry, same schema)
// is re-checked on its own — the same safety games played with a
// variant carrying only that new rule, judged by assessRule — and
// the rules that pass are installed as the candidate minus the
// dropped ones. Generation in pro-analysis still bundles the
// top-supported rules; what changed is that the bundle is no longer
// the unit of adoption. Candidate ids are untouched (baseline,
// candidate, input, gate): already-checked candidates keep their
// meaning, and per-game input changes re-enter a rejected candidate
// under this path on the next recorded match.
const GATE_MODE=gateMode(process.env);
const GATE=gateVersion(GATE_MODE);
// A runtime/evaluator change must not reuse a verdict or game archive from
// a different policy implementation even when the engine bundle is unchanged.
const QUALITY_CODE=hash(['research/shared-learning/pro-cycle.mjs','research/shared-learning/pro-analysis.mjs','research/shared-learning/pro-match.mjs','research/shared-learning/pro-evidence.mjs','ui/human-exact-review.mjs','ui/learning-policy-runtime.mjs'].map(f=>hash(readFileSync(f,'utf8'))).join(':'));
export async function proposal(db){
 const baseline=await db.current();
 const rows=await db.recent();
 const analysis=analyze(rows,compat,baseline.aiVersion,baseline.model,{purposeBound:GATE_MODE==='quick'});
 analysis.humanReplay={status:'local_exact_archive_required',reason:'shared rows do not contain canonical pre-action states'};
 const {candidate}=analysis;
 if(!candidate)return {state:'insufficient',analysis};
 if(!validProModel(candidate,compat))throw Error('incompatible candidate');
 // The id fingerprints the input record set as well as the candidate, so
 // new records re-verify even a previously rejected candidate. The old id
 // depended only on (baseline, candidate); with the input frozen by the
 // generation filter it never changed and every run short-circuited to
 // 'already-checked'.
 const input=hash(rows.map(r=>{
  try{const p=typeof r==='string'?JSON.parse(r):JSON.parse(r?.payload??'{}');return p.matchId||'';}catch{return '';}
 }).sort().join(','));
 const id=hash(JSON.stringify({baseline:baseline.version,candidate,input,gate:GATE,...(GATE_MODE==='quick'?{qualityCode:QUALITY_CODE}:{})}));
 return {state:'candidate',baseline,analysis,id,input};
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
export async function runQualityGames({base,expected,identity,file,paused,run}){
 const plan=Array.from({length:expected},(_,i)=>({seed:base+Math.floor(i/2),seat:i%2?'you':'ai',matchup:Math.floor(i/2)%2}));
 let games=[];
 if(existsSync(file)){
  const p=JSON.parse(readFileSync(file,'utf8'));
  if(p.identity!==identity||!Array.isArray(p.games)||p.games.length>plan.length||
   p.games.some((g,i)=>g.seed!==plan[i].seed||g.seat!==plan[i].seat||g.mode!=='pro'||!['W','L','D'].includes(g.result)||g.quality?.version!==1))
   throw Error('incompatible quality checkpoint');
  games=p.games;
 }
 for(let i=games.length;i<plan.length;i++){
  if(paused())return null;
  const spec=plan[i],g=await run(spec.seed,spec.seat,spec.matchup);
  if(g.seed!==spec.seed||g.seat!==spec.seat||g.mode!=='pro'||!['W','L','D'].includes(g.result)||g.quality?.version!==1)
   throw Error('incomplete quality game');
  games.push(g);
  save(file,{identity,games});
 }
 return games;
}
async function proCycle(db,dir,activate=false){
 const p=await proposal(db);
 if(p.state!=='candidate')return p;
 const {baseline,id,analysis}=p;
 mkdirSync(dir,{recursive:true,mode:0o700});
 const target=join(dir,id+(activate?'.live':'.dry')+'.json');
 if(existsSync(target))return {state:'already-checked',id};
 // One trial per (candidate, input set): the id fingerprints the records
 // the candidate was built from, so a rejected candidate is retried only
 // when the input actually changed. A private checkpoint resumes completed
 // games only; every approval still needs a recomputed decision and store check.
 const start=1000000+parseInt(id.slice(0,7),16);
 const candidate=analysis.candidate;
 regressions();
 const play96=async base=>{
  const out=[];
  for(const mode of ['pro','standard'])for(let i=0;i<24;i++)for(const seat of ['ai','you']){
   if(existsSync(join(dir,'PAUSE')))return null;
   out.push(await play({mode,seat,seed:base+i,matchup:i%2,
    candidate:mode==='pro'?candidate:null,previous:mode==='pro'?baseline.model:null}));
  }
  return out;
 };
 // Safety verification (dual delivery): the rules' game count of pro
 // games (seed pairs x 2 seats) against the incumbent on the standard
 // matchups. The win/loss record is recorded, never judged. Each changed
 // move is independently compared against the incumbent on the same root.
 // A mere legal change is no longer evidence of improvement. The count comes from learning-rules.mjs
 // (pro.candidateInstall.safetyCheck).
 // Checkpoint one completed game at a time under the private evidence
 // directory. Neither a DB row nor an unfinished game can set a verdict.
 // The exact candidate, incumbent, engine, gate and seeds are bound to the
 // checkpoint; after resuming the full fresh assessment is still required.
 const playQuick=async(base,cand=candidate,refined=false)=>{
  const expected=LEARNING_RULES.pro.candidateInstall.safetyCheck.games;
  const identity=hash(JSON.stringify({id,gate:GATE,engine:compat.engineVersion,base,incumbent:baseline.version,cand,expected,refined}));
  const file=join(dir,'quick-'+identity+'.progress.json');
  return runQualityGames({base,expected,identity,file,paused:()=>existsSync(join(dir,'PAUSE')),
   run:(seed,seat,matchup)=>play({mode:'pro',seat,seed,matchup,candidate:cand,previous:baseline.model,verifyQuality:true,discoverLimit:cand===candidate||refined?2:0,...(refined?{deckPair:matchup?[trainingDecks[0],trainingDecks[0]]:trainingDecks}:{})})});
 };
 // Partial adoption: split a bundle that failed its safety check
 // into its new rules and judge each one alone. Returns
 // {record, composed} — the evidence record for the report and the
 // model to install (the candidate minus the dropped rules) — or
 // null when no new rule passes, or 'paused'.
 const verifyPartial=async start=>{
  if(!LEARNING_RULES.pro.partialAdoption?.enabled)return null;
  const baseRules=baseline.model&&baseline.model.schema===candidate.schema?baseline.model.rules:[];
  const baseKeys=new Set(baseRules.map(ruleKey));
  const delta=candidate.rules.filter(r=>!baseKeys.has(ruleKey(r)));
  if(!delta.length)return null;
  const deltaKeys=new Set(delta.map(ruleKey));
  const keptKeys=[],dropped=[],variants={},ruleDecisions={};
  for(const rule of delta){
   const key=ruleKey(rule);
   const variant={...candidate,rules:candidate.rules.filter(r=>ruleKey(r)===key||!deltaKeys.has(ruleKey(r)))};
   const games=await playQuick(start,variant);
   if(!games)return 'paused';
   const d=assessRule(games,trainingIds,[start],key,true);
   variants[key]=games;ruleDecisions[key]=d;
   if(d.adopt)keptKeys.push(key);else dropped.push({key,failures:d.failures});
  }
  if(!keptKeys.length)return null;
  const droppedKeys=new Set(dropped.map(d=>d.key));
  const composed={...candidate,rules:candidate.rules.filter(r=>!droppedKeys.has(ruleKey(r)))};
  if(!composed.rules.length||!validProModel(composed,compat))return null;
  // Individually safe rules may interact. Re-test the exact composed
  // model, using another seed range; never install an untested bundle.
  const composedStart=start+100000;
  const composedGames=await playQuick(composedStart,composed);
  if(!composedGames)return 'paused';
  const composedDecision=assess(composedGames,trainingIds,[composedStart],'decision-quality');
  if(!composedDecision.adopt)return {record:{keptKeys,dropped,ruleDecisions,variants,composedStart,composedGames,composedDecision},composed:null};
  return {record:{keptKeys,dropped,ruleDecisions,variants,composedStart,composedGames,composedDecision},composed};
 };
 let report,installModel=candidate;
 if(GATE_MODE==='quick'){
  const games=await playQuick(start);
  if(!games)return {state:'paused'};
  const decision=assess(games,trainingIds,[start],'decision-quality');
  if(baseline.model?.schema===6&&candidate.schema!==6){decision.adopt=false;decision.failures.push('pro: retain existing purpose rules');}
  report={id,start,bases:[start],gate:GATE,analysis,incumbent:baseline.version,trainingIds,games,decision};
  {
   // Do not endlessly retry broad feature votes. Recover explicit operation
   // hypotheses from the good moves observed in this exact replay, then
   // freeze and test the refined model on the OTHER tournament deck pair.
   const refinement=refineOperations(games,compat,baseline.model);
   if(refinement&&JSON.stringify(refinement.model)!==JSON.stringify(candidate)&&JSON.stringify(refinement.model)!==JSON.stringify(baseline.model)){
    const refinedStart=start+200000;
    const refinedGames=await playQuick(refinedStart,refinement.model,true);
    if(!refinedGames)return {state:'paused'};
    const refinedDecision=assess(refinedGames,validationIds,[refinedStart],'decision-quality');
    const record={...refinement,start:refinedStart,games:refinedGames,decision:refinedDecision};
    if(refinedDecision.adopt){
     installModel=refinement.model;
     report={...report,initial:{analysis,games,decision},analysis:{...analysis,candidate:installModel},
      start:refinedStart,bases:[refinedStart],trainingIds:validationIds,games:refinedGames,decision:refinedDecision,refinement:record};
    }else {
     report.refinementRejected=record;
     // New-deck discovery is a different training set. Try once on the
     // original independent fixture pair rather than replaying the same
     // model forever when its conditions never matched.
     const again=refineOperations(refinedGames,compat,baseline.model);
     if(again&&JSON.stringify(again.model)!==JSON.stringify(refinement.model)&&JSON.stringify(again.model)!==JSON.stringify(baseline.model)){
      const retryStart=start+300000, retryGames=await playQuick(retryStart,again.model);
      if(!retryGames)return {state:'paused'};
      const retryDecision=assess(retryGames,trainingIds,[retryStart],'decision-quality');
      const retry={...again,start:retryStart,games:retryGames,decision:retryDecision};
      if(retryDecision.adopt){
       installModel=again.model;
       report={...report,initial:{analysis,games,decision},analysis:{...analysis,candidate:installModel},
        start:retryStart,bases:[retryStart],trainingIds,games:retryGames,decision:retryDecision,refinement:retry};
      }else report.secondRefinementRejected=retry;
     }
    }
   }
  }
  if(!report.decision.adopt&&baseline.model?.schema!==6){
   const partial=await verifyPartial(start);
   if(partial==='paused')return {state:'paused'};
   if(partial){if(partial.composed){report.partial=partial.record;installModel=partial.composed;}else report.partialRejected=partial.record;}
  }
 }else{
  // Staged verification: 96 games screen out clear regressions, then a
  // second 96 on fresh seeds decides adoption on the combined record.
  const first=await play96(start);
  if(!first)return {state:'paused'};
  const screen=assess(first,trainingIds,[start],'screen');
  let games=first,decision=screen,start2=null;
  if(screen.adopt){
   start2=start+500000;
   const second=await play96(start2);
   if(!second)return {state:'paused'};
   games=[...first,...second];
   decision=assess(games,trainingIds,[start,start2],'final');
  }
  report={id,start,start2,bases:start2?[start,start2]:[start],gate:GATE,analysis,incumbent:baseline.version,trainingIds,games,decision,screen};
 }
 const evidence=hash(JSON.stringify(report));
 save(target+'.evidence',report);
 let installed=null;
 if(activate&&(report.decision.adopt||report.partial)){
  regressions();
  const latest=await proposal(db);
  if(latest.state!=='candidate'||latest.baseline.version!==baseline.version||
    JSON.stringify(latest.analysis.candidate)!==JSON.stringify(candidate)||existsSync(join(dir,'PAUSE')))return {state:'stale'};
  installed=await db.install(installModel,baseline.version,report);
 }
 const result={id,evidence,decision:report.decision,installed,
  partial:report.partial?{kept:report.partial.keptKeys,dropped:report.partial.dropped.map(d=>d.key)}:null,
  state:installed?'installed':(report.decision.adopt||report.partial)?'eligible':'rejected'};
 save(target,result);
 return result;
}
// One cycle is both deliveries (ホタさん's dual-delivery decision):
// the pro candidate above, then the standard side's route
// (standard-cycle.mjs), which has its own candidate source, its own
// anchor gate and its own store. A failure inside the standard route
// is reported in the result, never allowed to kill the pro result —
// and never swallowed silently either: the runner prints it and the
// evidence directory keeps its files.
export async function cycle(db,dir,activate=false){
 const result=await proCycle(db,dir,activate);
 let standard=null;
 try{
  const {standardCycle}=await import('./standard-cycle.mjs');
  standard=await standardCycle(db,dir,activate);
 }catch(e){
  standard={side:'standard',state:'error',error:String(e?.message||e).split('\n')[0]};
 }
 return {...result,standard};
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
