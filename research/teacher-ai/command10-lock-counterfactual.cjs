'use strict';
// Offline paired continuations from previously recorded public decision
// roots. The canonical engine alone owns hidden state. Both branches use
// identical v259 policy and deterministic node limits after the first move.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const [receiptDir,replayDir]=process.argv.slice(2);assert(receiptDir&&replayDir);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const ctx={window:{},performance,setTimeout};vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;
const replay=JSON.parse(fs.readFileSync(path.join(replayDir,'summary.json'),'utf8'));
assert.equal(replay.schema,'command10-lock-replay-v1');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone=x=>JSON.parse(JSON.stringify(x));
const roots=replay.cases.filter(c=>!same(c.baseline.action,c.G.action));
assert.equal(roots.length,6);
assert(roots.every(c=>c.G.lockRoute&&!c.baseline.lockRoute));
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const actorOf=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const id=c=>c?.id||c?.cardId;
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=new Map(walk(receiptDir).filter(x=>x.endsWith('.json.gz')).map(f=>[path.basename(f),f]));assert.equal(files.size,12);
function safe(g,actor){
 assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
}
function menu(input){const a=input.legalActions.filter(x=>x.type!=='draw');return a.length?a:input.legalActions;}
function portFor(h){return E.createUIPort({getGame:()=>h.game,setGame:g=>{h.game=g;}});}
function publicMetrics(g,actor){
 const own=g.players.find(p=>p.id===actor),rival=g.players.find(p=>p.id!==actor);
 const field=p=>[p.active,...p.bench].filter(Boolean);
 return {turn:g.turnNumber,ourRemaining:own.prizes,theirRemaining:rival.prizes,ourField:field(own).length,theirField:field(rival).length,
  ourDamage:field(own).reduce((s,c)=>s+(c.damage||0),0),theirDamage:field(rival).reduce((s,c)=>s+(c.damage||0),0)};
}
function policy(q){
 const candidates=menu(q);safe(q.observation,q.observation.pendingPrizeSelection?.playerId||q.observation.pendingReferenceChoice?.playerId||q.observation.turnPlayer);
 if(candidates.length===1)return candidates[0];
 const action=E.chooseTeacherProCandidate({...q,legalActions:candidates},{expired:()=>false,
  evaluate:(g,id)=>{try{return evaluateTeacherBoard(g,id).value;}catch{return 0;}},onProgress:()=>{}});
 assert(candidates.some(a=>same(a,action)),'policy returned unavailable action');
 return action;
}
async function continueMatch(root,actor,first){
 const h={game:clone(root)},port=portFor(h);
 assert(port.loadGame(h.game).ok);
 assert(same(h.game.referenceRngState,root.referenceRngState),'RNG restoration mismatch');
 const log=[],initial=publicMetrics(h.game,actor),startTurn=h.game.turnNumber;
 let checkpoint=null, failure=null,forced=false,lockApplied=false;
 for(let n=0;h.game.status==='active';n++){
  if(n>=600){failure='action_limit';break;}
  const current=actorOf(h.game);
  if(n>0&&!checkpoint&&current===actor&&h.game.turnNumber>startTurn&&!h.game.pendingPrizeSelection&&!h.game.pendingReferenceChoice)checkpoint=publicMetrics(h.game,actor);
  let chosen;
  const result=await E.chooseAndDispatch(port,current,q=>{
   if(n===0){
    assert.equal(current,actor);assert(menu(q).some(a=>same(a,first)),'forced move unavailable');
    chosen=first;forced=true;
   }else chosen=policy(q);
   return chosen;
  });
  if(!result.ok||result.aiDiagnostic?.truncated){failure=result.aiDiagnostic?.truncated?'legal_menu_truncated':result.stage||'dispatch_error';break;}
  if(current===actor&&h.game.turnNumber<=startTurn+1&&(h.game.referenceItemLock||[]).some(x=>x.playerId!==actor&&x.turnNumber===startTurn+1))lockApplied=true;
  log.push({step:n,actor:current,actionType:chosen.type,turn:h.game.turnNumber,metrics:publicMetrics(h.game,actor)});
 }
 const finished=h.game.status==='finished'&&!failure;
 return {forced,finished,failure,actions:log.length,initial,checkpoint,final:publicMetrics(h.game,actor),winner:finished?h.game.winner??null:null,
  outcome:finished?(h.game.winner===actor?1:h.game.winner==null?0.5:0):null,lockApplied,log};
}
async function main(){
 const decks=await loadTournamentDecks();
 const report={schema:'command10-lock-counterfactual-v1',sourceReplayRun:48897679849,bundleSha256:sha,trainingSource:'development only',adoptionApproved:false,
  counts:{roots:roots.length,exactPrefix:0,prefixMismatch:0,pairsCompleted:0,unfinished:0,gBetter:0,gWorse:0,sameOutcome:0,gLockApplied:0,baselineLockApplied:0,bothCheckpoint:0,gBetterPrizeMargin:0,gWorsePrizeMargin:0},cases:[]};
 const rootStates=new Map();
 for(const c of roots){
  const key=JSON.stringify([c.source.file,c.source.step]);
  const m=JSON.parse(gunzipSync(fs.readFileSync(files.get(c.source.file))));
  const target=m.log.find(r=>r.step===c.source.step);
  assert(target&&target.actor===c.source.actor&&m.seed===c.source.seed);
  let snapshot=rootStates.get(key);
  const entry={source:c.source,baselineAction:c.baseline.action,GAction:c.G.action};
  report.cases.push(entry);
  if(!snapshot){
   const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});
   assert(built.ok);
   const h={game:built.game},port=portFor(h);assert(port.loadGame(h.game).ok);
   let mismatch=false;
   for(const row of m.log.slice(0,target.step)){
    const q=E.getAIPolicyOptions(h.game,row.actor);
    if(!same(q.observation,row.observation)||!same(menu(q),row.candidates)){mismatch=true;entry.mismatchStep=row.step;break;}
    const applied=await E.chooseAndDispatch(port,row.actor,()=>row.action);
    if(!applied.ok||applied.aiDiagnostic?.truncated){mismatch=true;entry.mismatchStep=row.step;break;}
   }
   const q=E.getAIPolicyOptions(h.game,target.actor);
   if(mismatch||!same(q.observation,target.observation)||!same(menu(q),target.candidates)){
    report.counts.prefixMismatch++;entry.reason='prefix_mismatch';continue;
   }
   safe(q.observation,target.actor);
   assert(Number.isInteger(h.game.referenceRngState),'missing serializable canonical RNG state');
   snapshot=clone(h.game);rootStates.set(key,snapshot);
  }
  report.counts.exactPrefix++;
  const a=await continueMatch(snapshot,target.actor,c.baseline.action);
  const b=await continueMatch(snapshot,target.actor,c.G.action);
  assert(same(a.initial,b.initial),'unequal initial public metrics');
  entry.baseline=a;entry.G=b;
  if(!a.finished||!b.finished){report.counts.unfinished++;continue;}
  report.counts.pairsCompleted++;
  if(b.outcome>a.outcome)report.counts.gBetter++;
  else if(b.outcome<a.outcome)report.counts.gWorse++;
  else report.counts.sameOutcome++;
  if(a.lockApplied)report.counts.baselineLockApplied++;
  if(b.lockApplied)report.counts.gLockApplied++;
  if(a.checkpoint&&b.checkpoint){
   report.counts.bothCheckpoint++;
   const margin=x=>x.theirRemaining-x.ourRemaining;
   if(margin(b.checkpoint)>margin(a.checkpoint))report.counts.gBetterPrizeMargin++;
   if(margin(b.checkpoint)<margin(a.checkpoint))report.counts.gWorsePrizeMargin++;
  }
  console.log(JSON.stringify({case:c.source,baseline:a.outcome,G:b.outcome,baselineActions:a.actions,gActions:b.actions}));
 }
 fs.mkdirSync('artifacts/command10-lock-counterfactual',{recursive:true});
 fs.writeFileSync('artifacts/command10-lock-counterfactual/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert.equal(report.counts.exactPrefix,6);
 assert.equal(report.counts.pairsCompleted,6);
 assert.equal(report.counts.unfinished,0);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
