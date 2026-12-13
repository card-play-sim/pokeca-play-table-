'use strict';
// Offline counterfactual comparison on saved legal observations.
// Same bounded tree, same input, only board evaluator changes.
// No live replay, no extra match, no wall-clock deadline claims.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const dir=process.argv[2],out=process.argv[3];
const read=n=>fs.readFileSync('research/teacher-ai/'+n,'utf8');
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helpers=[
 read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};',''),
 read('v260-prize-plan.cjs').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describePrizePlans};',''),
 read('v260-prize-route.cjs').replace('module.exports={rankPrizeRoutes};',''),
 read('v260-prize-plan-evaluator.cjs').replace("const {describePrizePlans}=require('./v260-prize-plan.cjs');",'').replace("const {rankPrizeRoutes}=require('./v260-prize-route.cjs');",'').replace('module.exports={createPrizePlanEvaluator};','')
].join('\n');
const start=source.indexOf('function chooseTreeCandidate(input,normal,runtime,{'),end=source.indexOf('function repeatedEnergyMoveGain(',start);
assert(start>=0&&end>start);let tree=source.slice(start,end);
function insert(a,b){assert.equal(tree.split(a).length,2,'unique instrumentation point '+a);tree=tree.replace(a,b);}
insert('  const pro=typeof evaluate','  globalThis.__t.entered++;\n  const pro=typeof evaluate');
insert('if(original&&(!original.exact||!Number.isFinite(original.damage)))return normal;', 'if(original&&(!original.exact||!Number.isFinite(original.damage))){globalThis.__t.unknownAttack++;return normal;}');
insert('    const actions=diverseTreeBranches(unique,depth===0?8:5);','    const actions=diverseTreeBranches(unique,depth===0?8:5);\n    if(depth===0){globalThis.__t.rootUnique=unique.length;globalThis.__t.rootSelected=actions.length;}');
insert('    used++;','    used++;globalThis.__t.attempted++;if(parent.depth===0)globalThis.__t.rootAttempted++;');
insert('    const cost=parent.cost+8','    globalThis.__t.successful++;\n    const cost=parent.cost+8');
insert('    if(original&&leaf.committed&&!leaf.win)return;','    if(original&&leaf.committed&&!leaf.win){globalThis.__t.veto++;return;}');
insert('  if(pro)bestScore=Math.max(bestScore,root.score+12);','  if(pro)bestScore=Math.max(bestScore,root.score+12);\n  globalThis.__t.threshold=bestScore;');
insert('    if(pro&&root.best&&root.best.score>bestScore){','    if(root.best)globalThis.__t.bestEligible=root.best.score;\n    if(pro&&root.best&&root.best.score>bestScore){');
const inst=source.slice(0,start)+tree+source.slice(end);
assert.equal(inst.split(needle).length,2);
const empty=()=>({entered:0,unknownAttack:0,rootUnique:0,rootSelected:0,rootAttempted:0,attempted:0,successful:0,veto:0,threshold:null,bestEligible:null});
const ctx={window:{},console,performance,setTimeout,__t:empty()};
vm.runInNewContext(inst.replace(needle,'(()=>{\n'+helpers+"\nglobalThis.__newEval=(legacy)=>createPrizePlanEvaluator(require('./pokeca_reference_effect_runtime'),legacy);\n})();\n"+needle),ctx);
const json=JSON.stringify;
function decide(input,modern){
 ctx.__t=empty();let receipt=null,evals=0;
 const ev=modern?ctx.__newEval(evaluateTeacherBoard):evaluateTeacherBoard;
 const before=json(input);
 const action=ctx.window.Pokeca.chooseTeacherProCandidate(input,{expired:()=>false,evaluate:(g,id)=>{evals++;return ev(g,id).value;},onProgress:(a,r)=>{receipt=r;}});
 assert(input.legalActions.includes(action));assert.equal(json(input),before);
 return {action,reason:receipt?.reason??null,evals,...ctx.__t};
}
const files=fs.readdirSync(dir,{recursive:true}).filter(p=>/^v260-prize-plan-paired-\d+\.json$/.test(path.basename(p))).sort();
assert.equal(files.length,10);fs.mkdirSync(out,{recursive:true});
let all=0,eligible=0,checks=0;const rows=[];
for(const file of files){
 const raw=fs.readFileSync(path.join(dir,file)),r=JSON.parse(raw);
 assert.equal(r.status,'finished');assert(!r.failure);
 fs.writeFileSync(path.join(out,path.basename(file)+'.br'),zlib.brotliCompressSync(raw));
 for(const row of r.rows){
  all++;
  const g=row.observation,actor=row.actor;
  if(actor!==r.spec.candidateSeat||g.turnPlayer!==actor||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active)||row.reason==='terminal_gate')continue;
  assert(!Object.hasOwn(g,'referenceRngState'));assert(g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
  const input={observation:g,legalActions:row.legalActions},old=decide(input,false),modern=decide(input,true);
  eligible++;checks+=4;
  rows.push({match:r.spec.index,step:row.step,turn:row.turn,recorded:row.chosen.type,old,modern,changed:json(old.action)!==json(modern.action)});
 }
}
assert.equal(all,577);assert(eligible>0);
const summarize=key=>{const r=rows.map(x=>x[key]);return {entered:r.filter(x=>x.entered).length,unknownAttack:r.filter(x=>x.unknownAttack).length,explored:r.filter(x=>x.attempted>0).length,treeSelected:r.filter(x=>x.reason==='teacher_tree').length,freeInformation:r.filter(x=>x.reason==='free_information_before_spending').length,attempted:r.reduce((n,x)=>n+x.attempted,0),successful:r.reduce((n,x)=>n+x.successful,0),veto:r.reduce((n,x)=>n+x.veto,0),vetoPositions:r.filter(x=>x.veto>0).length,rootTruncated:r.filter(x=>x.rootUnique>x.rootSelected).length,noEligibleLeaf:r.filter(x=>x.attempted>0&&x.bestEligible===null).length,belowThreshold:r.filter(x=>x.bestEligible!==null&&x.bestEligible<=x.threshold).length};};
const report={sourceRun:49117060124,scope:'same saved candidate-side legal menus, deterministic bounded search without time deadline; excludes terminal gate; no actual action dispatch or strength proof',all,eligible,checks,changed:rows.filter(x=>x.changed).length,legacy:summarize('old'),modern:summarize('modern'),rows};
fs.writeFileSync(path.join(out,'tree-selection-analysis.json'),JSON.stringify(report,null,2)+'\n');
console.log(json({...report,rows:rows.filter(x=>x.changed).slice(0,12)}));
