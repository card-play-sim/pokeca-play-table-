// Trusted local process: database input can propose but cannot supply test results.
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const runRegression=promisify(execFile);
import {setTimeout as sleep} from 'node:timers/promises';
import {analyze} from './pro-analysis.mjs';
import {assess, assessRule} from './pro-evidence.mjs';
import {assessLearnedQuality} from './pro-action-quality.mjs';
import {LEARNING_RULES, gateMode, gateVersion, ruleKey} from './learning-rules.mjs';
import {compat,hash,onlineKey,play,trainingIds} from './pro-match.mjs';
import {storage,d1Query} from './pro-store.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';
import {reviewId,assertResearchSourcesCurrent} from './cycle-source-version.mjs';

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
// validity plus the structural floors — zero illegal actions, no
// latency degradation, at least one changed decision — and the quality audit below must prove improvement before installation. The 10-0 sweep requirement moved to the standard side,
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
const GATE=gateVersion(GATE_MODE)+':quality-required-v1';
export async function proposal(db,carry=true,family=null){
 assertResearchSourcesCurrent();
 const baseline=await db.current();
 const rows=await db.recent();
 const supplements=await db.supplements?.()??[];
 const history=await db.history();
 const lineage=new Map(history.map(h=>[h.model.engineVersion,h.aiVersion]));
 const incumbent=baseline.model,legacy=incumbent?.schema===7?incumbent.fallback:incumbent;
 const analysis=analyze(rows,compat,baseline.aiVersion,legacy,lineage,supplements);
 const keepTarget=m=>m&&incumbent?.schema===7?{...incumbent,fallback:m}:m;
 if(incumbent?.schema===7){analysis.candidate=keepTarget(analysis.candidate);for(const k of Object.keys(analysis.alternatives??{}))analysis.alternatives[k]=keepTarget(analysis.alternatives[k]);}
 const synthetic=await db.selfplay?.()??null;
 const selfplayModel=keepTarget(synthetic?.candidate),targetBase=synthetic?.targetCandidate;
 const priorTargets=incumbent?.schema===7?incumbent.rules:[];
 const targetModel=targetBase?{...targetBase,rules:[...priorTargets,...targetBase.rules.filter(r=>!priorTargets.some(p=>ruleKey(p)===ruleKey(r)))].slice(0,16),fallback:legacy??null}:null;
 if(targetModel&&validProModel(targetModel,compat)&&JSON.stringify(targetModel)!==JSON.stringify(baseline.model)){analysis.alternatives.selfplayTarget=targetModel;if(!analysis.candidate)analysis.candidate=targetModel;}
 if(selfplayModel&&validProModel(selfplayModel,compat)&&JSON.stringify(selfplayModel)!==JSON.stringify(baseline.model)){
  analysis.alternatives.selfplay=selfplayModel;
  if(!analysis.candidate)analysis.candidate=selfplayModel;
 }
 if(family)analysis.candidate=analysis.alternatives?.[family]??null;
 // Only the proposal changes generation. Baseline, trial and CAS remain current-only.
 if(!family&&carry&&!baseline.model&&history.length){
  const source=history[0];
  analysis.revalidate=source.version;
  analysis.candidate={...source.model,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,...(source.model.schema===7?{fallback:source.model.fallback?{...source.model.fallback,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy}:null}:{})};
 }
 const {candidate}=analysis;
 if(!candidate)return {state:'insufficient',analysis};
 if(!validProModel(candidate,compat))throw Error('incompatible candidate');
 // The id fingerprints the input record set as well as the candidate, so
 // new records re-verify even a previously rejected candidate. The old id
 // depended only on (baseline, candidate); with the input frozen by the
 // generation filter it never changed and every run short-circuited to
 // 'already-checked'.
 const input=hash(rows.map(r=>{
  try{const p=typeof r==='string'?JSON.parse(r):JSON.parse(r?.payload??'{}');
   // A record carrying a bundled exact block is a different input from
   // the same match without it: the block's arrival must re-enter an
   // already-checked candidate, exactly like a new record does.
   return (p.matchId||'')+(p.exact?':'+hash(JSON.stringify(p.exact)).slice(0,16):'');}catch{return '';}
 }).concat(supplements.map(r=>'exact:'+r.digest),synthetic?.digest&&(candidate===selfplayModel||candidate===targetModel)?['selfplay:'+synthetic.digest]:[]).sort().join(','));
 const id=reviewId({baseline:baseline.version,candidate,input,source:analysis.revalidate,gate:GATE});
 return {state:'candidate',baseline,analysis,id,input};
}
async function regressions(){
 for(const args of [['scripts/build-pwa-release.cjs','--check'],['scripts/build-teacher-browser.cjs','--check'],
  ...['ai-pro-private-observation.test.cjs','ai-pro-turn-budget.test.cjs','ai-standard-only.test.cjs',
   'online-learning.test.mjs','learning-client-integration.test.mjs','pro-cycle.test.mjs','pro-action-quality.test.mjs'].map(s=>['tests/'+s])]){
  // Keep the fenced D1 lease heartbeat alive while regression subprocesses run.
  await runRegression(process.execPath,args,{timeout:180000,maxBuffer:1024*1024});
 }
}
function save(file,data){
 writeFileSync(file+'.tmp',JSON.stringify(data,null,2)+'\n',{mode:0o600});
 renameSync(file+'.tmp',file);
}
async function proCycle(db,dir,activate=false,carry=true,family=null){
 const p=await proposal(db,carry,family);
 if(p.state!=='candidate')return p;
 const {baseline,id,analysis}=p;
 mkdirSync(dir,{recursive:true,mode:0o700});
 const target=join(dir,id+(activate?'.live':'.dry')+'.json');
 if(db.verification?.wasRejected(id)||existsSync(target)){
  return {state:'already-checked',id};
 }
 // One trial per (candidate, input set): the id fingerprints the records
 // the candidate was built from, so a rejected candidate is retried only
 // when the input actually changed. Do not accept a cached benchmark file
 // as authority to approve.
 const start=1000000+parseInt(id.slice(0,7),16);
 const candidate=analysis.candidate;
 await regressions();
 // Per-game results are authenticated by the existing durable runner.
 // Every identity includes candidate+input+source (id), exact variant,
 // seed, seat, matchup and incumbent. Re-judge all evidence normally.
 const playVerified=async opts=>{
  const key=hash(JSON.stringify({id,incumbent:baseline.version,mode:opts.mode,seat:opts.seat,seed:opts.seed,matchup:opts.matchup,candidate:opts.candidate,qualityAudit:opts.qualityAudit}));
  const cached=db.verification?.game(id,key);
  if(cached){
   if(cached.seed!==opts.seed||cached.seat!==opts.seat||cached.mode!==opts.mode)throw Error('stale synthetic verification checkpoint');
   return cached;
  }
  const game=await play(opts);
  await db.verification?.saveGame(id,key,game);
  return game;
 };
 const play96=async base=>{
  const out=[];
  for(const mode of ['pro','standard'])for(let i=0;i<24;i++)for(const seat of ['ai','you']){
   if(existsSync(join(dir,'PAUSE')))return null;
   out.push(await playVerified({mode,seat,seed:base+i,matchup:i%2,
    candidate:mode==='pro'?candidate:null,previous:mode==='pro'?baseline.model:null,qualityAudit:mode==='pro'}));
  }
  return out;
 };
 // Safety verification (dual delivery): the rules' game count of pro
 // games (seed pairs x 2 seats) against the incumbent on the standard
 // matchups. One stage only; assessSafety judges the structural
 // floors alone — the win/loss record is recorded, never judged, so
 // a schema-valid candidate that plays legally and changes decisions
 // can install only after the same-board quality gate passes, without a sweep. The count comes from learning-rules.mjs
 // (pro.candidateInstall.safetyCheck).
 const playQuick=async(base,cand=candidate)=>{
  const out=[];
  const pairs=LEARNING_RULES.pro.candidateInstall.safetyCheck.games/2;
  for(let i=0;i<pairs;i++)for(const seat of ['ai','you']){
   if(existsSync(join(dir,'PAUSE')))return null;
   out.push(await playVerified({mode:'pro',seat,seed:base+i,matchup:i%2,
    candidate:cand,previous:baseline.model,qualityAudit:true}));
  }
  return out;
 };
 // Partial adoption: split a bundle that failed its safety check
 // into its new rules and judge each one alone. Returns
 // {record, composed} — the evidence record for the report and the
 // model to install (the candidate minus the dropped rules) — or
 // null when no new rule passes, or 'paused'.
 const verifyPartial=async start=>{
  if(!LEARNING_RULES.pro.partialAdoption?.enabled)return null;
  if(candidate.schema===7&&JSON.stringify(candidate.fallback)!==JSON.stringify(baseline.model?.schema===7?baseline.model.fallback:baseline.model??null))return null;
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
   const d=assessRule(games,trainingIds,[start],key);
   const quality=assessLearnedQuality(games,{safety:d,rule:key});
   variants[key]=games;ruleDecisions[key]={...d,qualityProposal:quality};
   if(d.adopt&&quality.wouldAdopt)keptKeys.push(key);else dropped.push({key,failures:[...d.failures,...quality.failures]});
  }
  if(!keptKeys.length)return null;
  const droppedKeys=new Set(dropped.map(d=>d.key));
  const composed={...candidate,rules:candidate.rules.filter(r=>!droppedKeys.has(ruleKey(r)))};
  if(!composed.rules.length||!validProModel(composed,compat))return null;
  // A collection of individually improved rules can interact badly.
  const composedGames=await playQuick(start,composed);
  if(!composedGames)return 'paused';
  const composedSafety=assess(composedGames,trainingIds,[start],'safety');
  const composedQuality=assessLearnedQuality(composedGames,{safety:composedSafety});
  return {record:{keptKeys,dropped,ruleDecisions,variants,composedGames,composedSafety,composedQuality},composed,
   adopt:composedSafety.adopt&&composedQuality.wouldAdopt};
 };
 let report,installModel=candidate;
 if(GATE_MODE==='quick'){
  const games=await playQuick(start);
  if(!games)return {state:'paused'};
  const decision=assess(games,trainingIds,[start],'safety');
  report={id,start,bases:[start],gate:GATE,analysis,incumbent:baseline.version,trainingIds,games,decision};
  if(!decision.adopt||!assessLearnedQuality(games,{safety:decision}).wouldAdopt){
   const partial=await verifyPartial(start);
   if(partial==='paused')return {state:'paused'};
   if(partial){report.partial=partial.record;if(partial.adopt)installModel=partial.composed;}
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
 // Quality is mandatory for every newly installed candidate. Keep
 // the historical safety verdict distinct so old evidence stays readable.
 report.qualityProposal=assessLearnedQuality(report.games.filter(g=>g.mode==='pro'),{safety:report.decision});
 const fullAccept=report.decision.adopt&&report.qualityProposal.wouldAdopt;
 const partialAccept=!!(report.partial?.composedSafety.adopt&&report.partial?.composedQuality.wouldAdopt);
 if(report.partial)report.qualityProposal.partial={variants:Object.fromEntries(Object.entries(report.partial.ruleDecisions).map(([k,d])=>[k,d.qualityProposal])),
  composedWouldAdopt:partialAccept};
 const eligible=fullAccept||partialAccept;
 report.qualityGate='required-v1';
 const evidence=hash(JSON.stringify(report));
 save(target+'.evidence',report);
 let installed=null;
 if(activate&&eligible){
  await regressions();
  const latest=await proposal(db,carry,family);
  if(latest.id!==id||existsSync(join(dir,'PAUSE')))return {state:'stale'};
  assertResearchSourcesCurrent();
  installed=await db.install(installModel,baseline.version,report);
 }
 const result={id,evidence,decision:report.decision,qualityGate:report.qualityGate,qualityProposal:report.qualityProposal,installed,
  partial:report.partial?{kept:report.partial.keptKeys,dropped:report.partial.dropped.map(d=>d.key)}:null,
  state:installed?'installed':eligible?'eligible':'rejected'};
 save(target,result);
 if(result.state==='rejected')await db.verification?.reject(id);
 return result;
}
// One cycle is both deliveries (ホタさん's dual-delivery decision):
// the pro candidate above, then the standard side's route
// (standard-cycle.mjs), which has its own candidate source, its own
// anchor gate and its own store. A failure inside the standard route
// is reported in the result, never allowed to kill the pro result —
// and never swallowed silently either: the runner prints it and the
// evidence directory keeps its files.
// A rejected transfer or family is not a completed input. Try distinct
// proposals within this same durable cycle, before the watermark advances.
// Never install more than one model or bypass the existing store.
export async function evaluateFamilies(first,lookup,run){
 let result=await first();const attempts=[{id:result.id,state:result.state}];
 const seen=new Set(result.id?[result.id]:[]);
 for(const family of ['paired','feature','board','selfplayTarget','selfplay']){
  if(!['rejected','already-checked','insufficient'].includes(result.state))break;
  const p=await lookup(family);if(p.state!=='candidate'||seen.has(p.id))continue;
  seen.add(p.id);result=await run(family);attempts.push({family,id:result.id,state:result.state});
 }
 return {...result,attempts};
}
export async function cycle(db,dir,activate=false){
 const result=await evaluateFamilies(()=>proCycle(db,dir,activate),family=>proposal(db,false,family),family=>proCycle(db,dir,activate,false,family));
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
  assertResearchSourcesCurrent();
  if(!existsSync(join(dir,'PAUSE'))){
   const db=storage(await d1Query(env),compat,onlineKey);
   console.log(JSON.stringify(await cycle(db,dir,activate)));
  }
  if(watch)await sleep(86400000);
 }while(watch);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(e=>{console.error('cycle stopped without further approvals:',e.message.split('\n')[0]);process.exitCode=1;});
