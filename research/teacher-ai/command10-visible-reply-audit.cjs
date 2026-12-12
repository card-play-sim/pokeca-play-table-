'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const {inspectVisibleReply,compareVisibleRetreatRoutes}=require('./command10-visible-reply.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
let code=instrumentBundle(bundle);
const a='function previewAIOptions(',b='function chooseTeacherProCandidate(';
assert.equal(code.split(a).length,2);assert.equal(code.split(b).length,2);
code=code.replace(a,()=>fs.readFileSync(path.join(__dirname,'command10-ordinary-prize-preview.insert.cjs'),'utf8')+'\n'+a);
code=code.replace(b,()=> "globalThis.__replyAudit=()=>({futureTurn,runtime:require('./pokeca_reference_effect_runtime')});\n"+b);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const {futureTurn,runtime}=ctx.__replyAudit(),{auditAllocationOptions}=ctx.__allocationAudit();
const services={future:futureTurn,options:auditAllocationOptions,project:ctx.__ordinaryPrizeAudit(),transition:(g,id,a)=>runtime.previewAITransition(g,id,a,{tactical:true})};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
const report={schema:'command10-visible-reply-audit-v1',sourceRun:48894043818,adoptionApproved:false,counts:{decisions:0,mainRoots:0,endTurnRoots:0,visibleTerminalHypotheses:0,visibleEndTurnHypotheses:0,retreatComparisons:0,removedHypotheses:0,deadline:0},reasons:{},cases:[]};
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const row of m.log){
  report.counts.decisions++;
  const g=row.observation;if(g.phase!=='main'||g.turnPlayer!==row.actor||g.pendingPrizeSelection||g.pendingReferenceChoice)continue;
  report.counts.mainRoots++;
  const input={observation:g,legalActions:row.candidates};
  const before=JSON.stringify(input),start=performance.now(),expired=()=>performance.now()-start>=950;
  const result=inspectVisibleReply(input,services,expired);
  assert.equal(JSON.stringify(input),before,'mutated input');
  if(result.status==='visible_terminal_hypothesis')report.counts.visibleTerminalHypotheses++;
  else report.reasons[result.reason]=(report.reasons[result.reason]||0)+1;
  if(result.reason==='deadline')report.counts.deadline++;
  if(row.action.type!=='end_turn')continue;
  report.counts.endTurnRoots++;
  if(result.status!=='visible_terminal_hypothesis')continue;
  report.counts.visibleEndTurnHypotheses++;
  const comparison=compareVisibleRetreatRoutes(input,row.action,services,expired);
  assert.equal(JSON.stringify(input),before);
  report.counts.retreatComparisons+=comparison.alternatives.length;
  report.counts.removedHypotheses+=comparison.alternatives.filter(x=>x.removesDetectedHypothesis).length;
  report.cases.push({source:{file:path.basename(f),seed:m.seed,step:row.step,actor:row.actor,turn:g.turnNumber},observation:g,legalActions:row.candidates,incumbent:row.action,comparison});
 }
}
fs.mkdirSync('artifacts/command10-visible-reply',{recursive:true});
fs.writeFileSync('artifacts/command10-visible-reply/summary.json',JSON.stringify(report));
console.log(JSON.stringify({...report,cases:report.cases.length}));
assert.equal(report.counts.decisions,862,'source decision count changed');
