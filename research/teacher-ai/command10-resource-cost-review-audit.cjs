'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {reviewResources}=require('./command10-resource-cost-review.cjs');
const root=process.argv[2];assert(root);
let code=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(code).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const anchor='function previewAIOptions(';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=> 'globalThis.__resourceRuntime=()=>({record,basic:basicEnergy});\n'+anchor);
const strategyAnchor='function chooseTeacherProCandidate(';assert.equal(code.split(strategyAnchor).length,2);
code=code.replace(strategyAnchor,()=>String.raw`
globalThis.__resourceAttachmentGain=(own,a)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),target=a.target==='active'?own.active:own.bench[a.target],e=own.hand[a.cardIndex];
 if(!target||!e)return 0;
 const power=c=>attackPotential(c,[],{},runtime.energyUnits(c));
 return Math.max(power({...target,energyCards:[...(target.energyCards||[]),e]})-power(target),knownEvolutionAttachmentGain(own,target,e,power));
};
`+'\n'+strategyAnchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const services={...ctx.__resourceRuntime(),attachmentGain:ctx.__resourceAttachmentGain};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
const report={schema:'command10-resource-cost-review-v1',sourceRun:48925347312,adoptionApproved:false,counts:{decisions:0,eligible:0,discardRoots:0,withComparableAlternative:0,withReviewCandidate:0,truncated:0,supporterSearchRoots:0},cases:[]};
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const r of m.log){
  report.counts.decisions++;
  const q={observation:r.observation,legalActions:r.candidates},before=JSON.stringify(q);
  const v=reviewResources(q,r.action,services);assert.equal(JSON.stringify(q),before);
  if(!v.known)continue;report.counts.eligible++;
  if(v.discard){
   report.counts.discardRoots++;report.counts.withComparableAlternative+=Number(v.discard.alternatives>1);
   report.counts.withReviewCandidate+=Number(v.discard.reviewCandidates.length>0);report.counts.truncated+=Number(v.discard.truncated);
  }
  if(v.supportSearch?.supporterSearch)report.counts.supporterSearchRoots++;
  if(v.discard||v.supportSearch?.supporterSearch)report.cases.push({file:path.basename(f),seed:m.seed,step:r.step,actor:r.actor,review:v});
 }
}
fs.mkdirSync('artifacts/command10-resource-cost-review',{recursive:true});fs.writeFileSync('artifacts/command10-resource-cost-review/summary.json',JSON.stringify(report));
console.log(JSON.stringify({...report,cases:report.cases.length}));
assert.equal(report.counts.decisions,728);
