'use strict';
// Independent evaluation of the pinned WORK checkpoint. Baseline and G
// decisions are reused from prior audit, not recomputed. No policy edits.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [evidenceDir,replayDir,workDir]=process.argv.slice(2);assert(evidenceDir&&replayDir&&workDir);
const source=JSON.parse(fs.readFileSync(path.join(evidenceDir,'lock-opportunities.json'),'utf8'));
const previous=JSON.parse(fs.readFileSync(path.join(replayDir,'summary.json'),'utf8'));
assert.equal(source.cases.length,51);assert.equal(previous.cases.length,51);
assert.equal(previous.sourceRun,48897251889);
const {instrumentBundle,config,evaluateVariant}=require(path.resolve(workDir,'research/teacher-ai/command10-variants.cjs'));
const bundle=fs.readFileSync(path.join(workDir,'ui/engine.bundle.js'),'utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),source.bundleSha256);
let code=instrumentBundle(bundle);
// Capture actual planner return and reviewed candidates, without changing
// branch selection, score, or the time limit. Callback collects only data
// the planner already examined.
const call='command10Plan(input,normal,runtime,evaluate,expired,undefined,null,planRoleContext)';
assert.equal(code.split(call).length,2);
code=code.replace(call,'globalThis.__auditHorizon(()=>command10Plan(input,normal,runtime,evaluate,expired,undefined,globalThis.__auditExamined,planRoleContext),normal)');
const ctx={window:{},performance,setTimeout,__auditHorizon:()=>null,__auditExamined:()=>{}};
vm.runInNewContext(code,ctx);
const engine=ctx.window.Pokeca;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const key=x=>JSON.stringify(x.source);
const saved=new Map(previous.cases.map(c=>[key(c),c]));assert.equal(saved.size,51);
const summary={schema:'command10-work-checkpoint-public-replay-v1',workCommit:'67c5870f6ac3b9ac2d01804640bdac3df0eb09ef',sourceRun:48897251889,previousReplayRun:48897679849,cases:51,decisionBudgetMs:950,adoptionApproved:false,counts:{horizonInvoked:0,horizonReturnedPlan:0,horizonAdopted:0,horizonExamined:0,horizonNoPlanAfterExamination:0,horizonNoExamination:0,horizonDeadline:0,selectedLockRoute:0,selectedExactWin:0,sameBaseline:0,sameG:0,baselineLockOnly:0,mLockOnlyVsBaseline:0,gLockOnly:0,mLockOnlyVsG:0,overBudget:0},timeMs:[],details:[]};
for(const c of source.cases){
 const prev=saved.get(key(c));assert(prev,'missing prior case');
 const q={observation:structuredClone(c.observation),legalActions:structuredClone(c.legalActions)};
 const g=q.observation,actor=c.source.actor;
 assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
 const pristine=JSON.stringify(q),receipts=[];
 let invoked=false,returned=null,examined=null,normal=null,deadline=false;
 const start=performance.now();
 const expired=()=>performance.now()-start>=950;
 ctx.__auditHorizon=(fn,incumbent)=>{invoked=true;normal=incumbent;returned=fn();deadline=expired();return returned;};
 ctx.__auditExamined=rows=>{examined=rows;};
 const action=engine.chooseTeacherProCandidate(q,{expired,evaluate:(s,id)=>{try{return evaluateVariant(s,id,'M');}catch{return 0;}},treeOptions:config('M').tree,
 onProgress:(a,r)=>receipts.push(JSON.parse(JSON.stringify({action:a,...r})))});
 const elapsed=performance.now()-start;
 assert(q.legalActions.some(a=>same(a,action)),'illegal output');
 assert.equal(JSON.stringify(q),pristine,'mutated public observation');
 const lockActions=[...c.direct.filter(r=>r.exact&&r.mechanic==='ITEM_LOCK').map(r=>r.action),...c.retreatLockRoutes.map(r=>r.first)];
 const lock=lockActions.some(a=>same(a,action)),win=c.direct.some(r=>r.exact&&r.win&&same(r.action,action));
 const s=summary.counts;
 if(invoked)s.horizonInvoked++;
 if(returned)s.horizonReturnedPlan++;
 if(receipts.some(r=>r.reason==='purpose_horizon')&&returned&&same(action,returned.action))s.horizonAdopted++;
 if(examined)s.horizonExamined++;
 if(examined&&!returned)s.horizonNoPlanAfterExamination++;
 if(invoked&&!examined)s.horizonNoExamination++;
 if(deadline)s.horizonDeadline++;
 if(lock)s.selectedLockRoute++;
 if(win)s.selectedExactWin++;
 if(same(prev.baseline.action,action))s.sameBaseline++;
 if(same(prev.G.action,action))s.sameG++;
 if(prev.baseline.lockRoute&&!lock)s.baselineLockOnly++;
 if(lock&&!prev.baseline.lockRoute)s.mLockOnlyVsBaseline++;
 if(prev.G.lockRoute&&!lock)s.gLockOnly++;
 if(lock&&!prev.G.lockRoute)s.mLockOnlyVsG++;
 if(elapsed>950)s.overBudget++;
 summary.timeMs.push(elapsed);
 summary.details.push({source:c.source,baseline:prev.baseline.action,G:prev.G.action,M:action,lock,win,elapsed,invoked,normal,returned,examined,deadline,receipts});
}
const ts=summary.timeMs.slice().sort((a,b)=>a-b);
summary.timing={mean:ts.reduce((a,b)=>a+b,0)/ts.length,p95:ts[Math.ceil(ts.length*.95)-1],max:ts.at(-1)};
fs.mkdirSync('artifacts/command10-work-checkpoint',{recursive:true});
fs.writeFileSync('artifacts/command10-work-checkpoint/summary.json',JSON.stringify(summary));
console.log(JSON.stringify({...summary,timeMs:undefined,details:summary.details.length}));
