'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{gunzipSync}=require('node:zlib'),assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {evaluatePartial}=require('./command10-partial-board.cjs');
const {config,evaluateVariant,instrumentBundle}=require('./command10-variants.cjs');
const variant=process.argv[2], root=process.argv[3];assert(['A','B','C','D','E','F','G'].includes(variant)&&root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
function engine(source){const c={window:{},performance,setTimeout};vm.runInNewContext(source,c);return c.window.Pokeca;}
const base=engine(bundle),next=engine(instrumentBundle(bundle));
const evalFor=name=>(state,id)=>{try{return evaluateVariant(state,id,name);}catch{return 0;}};
function pick(e,q,name){let reason=null,treeCalls=0;const a=e.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:evalFor(name),treeOptions:config(name).tree,onProgress:(_,r)=>{reason=r.reason;},onEvaluate:()=>{treeCalls++;}});assert(q.legalActions.some(x=>JSON.stringify(x)===JSON.stringify(a)));return {a,reason,treeCalls};}
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert(files.length>=12,'missing match logs');
const result={variant,files:files.length,eligible:0,sampled:0,agreement:0,different:0,readinessIncomplete:0,readinessUnknown:0,baseTreeReached:0,candidateTreeReached:0,partialCoverage:{active:0,reserves:0,evolution:0},byType:{},differences:[]};
for(const f of files){
 const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
 const rows=match.log.filter(r=>r.candidates.length>1);
 result.eligible+=rows.length;
 // Deterministic evenly spaced sample across the whole match.
 const indexes=new Set(Array.from({length:Math.min(8,rows.length)},(_,i)=>Math.floor(i*rows.length/Math.min(8,rows.length))));
 for(const i of indexes){
  const r=rows[i],q={observation:r.observation,legalActions:r.candidates};
  const a=pick(base,q,'baseline'),b=pick(next,q,variant);
  result.sampled++;if(a.treeCalls)result.baseTreeReached++;if(b.treeCalls)result.candidateTreeReached++;
  try{if(!evaluateTeacherBoard(q.observation,r.actor).readinessComplete)result.readinessIncomplete++;}catch{result.readinessUnknown++;}
  try{const c=evaluatePartial(q.observation,r.actor).coverage;for(const k of Object.keys(c))if(c[k])result.partialCoverage[k]++;}catch{}
  const eq=JSON.stringify(a.a)===JSON.stringify(b.a);result[eq?'agreement':'different']++;
  const k=a.a.type;const t=result.byType[k]??={same:0,different:0};t[eq?'same':'different']++;
  if(!eq)result.differences.push({file:path.basename(f),step:r.step,actor:r.actor,turn:r.turnNumber,baseline:a,candidate:b,observation:q.observation,legalActions:q.legalActions,scope:'public_same_observation_not_counterfactual_outcome'});
 }
}
assert(result.sampled>0);
fs.mkdirSync('artifacts/command10-audit',{recursive:true});fs.writeFileSync('artifacts/command10-audit/'+variant+'.json',JSON.stringify(result));
console.log(JSON.stringify({...result,differences:result.differences.length}));
