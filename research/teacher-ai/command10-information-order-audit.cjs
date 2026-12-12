'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {chooseInformationBeforeEvolution}=require('./command10-information-order.cjs');
const [root,evidenceDir]=process.argv.slice(2);assert(root&&evidenceDir);
const evidence=JSON.parse(fs.readFileSync(path.join(evidenceDir,'summary.json'),'utf8'));assert.equal(evidence.schema,'command10-information-before-evolution-v1');
let code=fs.readFileSync('ui/engine.bundle.js','utf8');assert.equal(crypto.createHash('sha256').update(code).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const anchor='function previewAIOptions(';assert.equal(code.split(anchor).length,2);
const insert=String.raw`
globalThis.__informationOrderServices=()=>({
 record,
 transition:(g,actor,a)=>previewAITransition(g,actor,a,{tactical:true}),
 attack:(g,actor,a)=>previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true}),
 followups:(g,actor)=>{
  const p=player(g,actor),moves=[];
  for(const [attackIndex,effect] of usableAttacks(g,p.active).entries()){
   if(!pays(p.active,cost(g,p.active,effect)))continue;
   if(requests(g,actor,p.active,effect).length)return {complete:false,moves};
   const a={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};
   const c=preflight(g,actor,a);if(!c?.handled||c.errors.length)return {complete:false,moves};
   moves.push(a);
  }
  return {complete:true,moves};
 }
});
`;
code=code.replace(anchor,()=>insert+'\n'+anchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);const services=ctx.__informationOrderServices();
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
const keys=new Set(evidence.cases.filter(x=>x.handGain>0&&x.fieldPreserved&&x.attackMenuPreserved).map(x=>x.file+':'+x.step));
assert.equal(keys.size,8);
const report={schema:'command10-information-order-audit-v1',sourceRun:48923012472,adoptionApproved:false,counts:{decisions:0,evolutions:0,changed:0,matchedVerified:0,unverifiedChanges:0,deadline:0,illegal:0},reasons:{},cases:[]};
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const r of m.log){
  report.counts.decisions++;if(r.action.type!=='evolve')continue;report.counts.evolutions++;
  const q={observation:r.observation,legalActions:r.candidates},before=JSON.stringify(q),start=performance.now();
  const v=chooseInformationBeforeEvolution(q,r.action,services,()=>performance.now()-start>=150);
  assert.equal(JSON.stringify(q),before);
  report.reasons[v.reason]=(report.reasons[v.reason]||0)+1;
  if(v.reason==='deadline')report.counts.deadline++;
  if(!r.candidates.some(a=>JSON.stringify(a)===JSON.stringify(v.action)))report.counts.illegal++;
  const verified=keys.has(path.basename(f)+':'+r.step);
  if(v.changed){report.counts.changed++;report.counts[verified?'matchedVerified':'unverifiedChanges']++;}
  if(v.changed||verified)report.cases.push({file:path.basename(f),step:r.step,seed:m.seed,verified,decision:v});
 }
}
fs.mkdirSync('artifacts/command10-information-order',{recursive:true});fs.writeFileSync('artifacts/command10-information-order/summary.json',JSON.stringify(report));
console.log(JSON.stringify({...report,cases:report.cases.length}));
assert.equal(report.counts.decisions,948);assert.equal(report.counts.illegal,0);assert.equal(report.counts.unverifiedChanges,0);
