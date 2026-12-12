'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {inspectDecision}=require('./command10-strategy-regression-review.cjs');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const root=process.argv[2];assert(root);
let code=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(code).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const runtimeAnchor='function previewAIOptions(';
const strategyAnchor='function chooseTeacherProCandidate(';
assert.equal(code.split(runtimeAnchor).length,2);assert.equal(code.split(strategyAnchor).length,2);
code=code.replace(runtimeAnchor,()=>String.raw`
function auditAttackCoverage(g,actor){
 const own=player(g,actor),enemy=opponent(g,actor);
 if(!own?.active||!enemy?.active)return {complete:false,best:0};
 let complete=true,best=0,payable=0;
 for(const [attackIndex,effect] of usableAttacks(g,own.active).entries()){
  if(!pays(own.active,cost(g,own.active,effect)))continue;
  payable++;
  const a={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};
  if(requests(g,actor,own.active,effect).length||!Array.isArray(effect.plan?.commands)||effect.plan.commands.some(c=>c!=='DAMAGE')){complete=false;continue;}
  const checked=preflight(g,actor,a);if(!checked?.handled||checked.errors.length){complete=false;continue;}
  const p=previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
  if(!p.exact||!Number.isFinite(p.damage)){complete=false;continue;}
  best=Math.max(best,p.win?10000:p.damage);
 }
 return {complete,best,payable};
}
globalThis.__reviewRuntime=()=>({record,transition:(g,actor,a)=>previewAITransition(g,actor,a,{tactical:true}),attacks:auditAttackCoverage});
`+'\n'+runtimeAnchor);
code=code.replace(strategyAnchor,()=> 'globalThis.__reviewFutureTurn=()=>futureTurn;\n'+strategyAnchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const runtime=ctx.__reviewRuntime(),future=ctx.__reviewFutureTurn();
const services={...runtime,reply(g,actor){
 const enemy=g.players.find(p=>p.id!==actor);
 const f=future(g,enemy.id,1);
 // Count-based attack plans can be unknown; never supply hidden identities.
 f.players=f.players.map(p=>({...p,hand:[],strategyDeckProfile:undefined}));
 return runtime.attacks(f,enemy.id);
}};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
const report={schema:'command10-strategy-regression-review-v1',sourceRun:48920534728,adoptionApproved:false,counts:{decisions:0,eligible:0,gustCandidates:0,gustChosen:0,gustKnown:0,gustRiskChosen:0,evolutionCandidates:0,evolutionChosen:0,evolutionLossChosen:0,evolutionUnusedInfoChosen:0,endTurns:0,endTurnsWithAlternatives:0,treeReceipts:0,publicStrategyReceipts:0},cases:[]};
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const r of m.log){
  const n=report.counts;n.decisions++;
  if(r.receipt?.reason==='teacher_tree')n.treeReceipts++;
  if(r.receipt?.reason==='public_strategy')n.publicStrategyReceipts++;
  const q={observation:r.observation,legalActions:r.candidates},before=JSON.stringify(q);
  let v;try{v=inspectDecision(q,r.action,services,()=>false);}catch(e){throw Error(path.basename(f)+':'+r.step+': '+e.message);}
  assert.equal(JSON.stringify(q),before);
  if(!v.known)continue;n.eligible++;
  for(const a of v.gust){n.gustCandidates++;n.gustChosen+=Number(a.chosen);n.gustKnown+=Number(a.known);n.gustRiskChosen+=Number(a.chosen&&a.helpsVisibleReplyWithoutAttackGain);}
  for(const a of v.evolution){n.evolutionCandidates++;n.evolutionChosen+=Number(a.chosen);n.evolutionLossChosen+=Number(a.chosen&&a.lostInformation>0);n.evolutionUnusedInfoChosen+=Number(a.chosen&&a.unusedInformationActions.length>0);}
  if(v.endTurn){n.endTurns++;n.endTurnsWithAlternatives+=Number(v.endTurn.available>0);}
  if(v.gust.length||v.evolution.some(x=>x.chosen&&x.lostInformation)||v.endTurn?.available)report.cases.push({file:path.basename(f),seed:m.seed,step:r.step,actor:r.actor,chosen:r.action,review:v,receipt:r.receipt?.reason});
 }
}
fs.mkdirSync('artifacts/command10-strategy-regression-review',{recursive:true});
fs.writeFileSync('artifacts/command10-strategy-regression-review/summary.json',JSON.stringify(report));
console.log(JSON.stringify({...report,cases:report.cases.length}));
assert.equal(report.counts.decisions,948);
