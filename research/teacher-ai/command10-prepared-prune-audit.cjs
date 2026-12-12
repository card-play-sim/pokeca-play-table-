'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const {findPreparedWin}=require('./command10-prepared-win.cjs');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const live={window:{},performance,setTimeout};vm.runInNewContext(bundle,live);const E=live.window.Pokeca;
let code=instrumentBundle(bundle),anchor='function previewAIOptions(';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>fs.readFileSync(path.join(__dirname,'command10-ordinary-prize-preview.insert.cjs'),'utf8')+'\n'+anchor);
code=code.replace(anchor,()=> 'globalThis.__preparedWinTransition=()=>previewAITransition;\n'+anchor);
code=code.replace(anchor,()=>"\n// Conservative negative filter, executed inside canonical runtime.\n// Only the exact supported attack mechanic matters; no card-name heuristics.\n// We do not infer impossibility from energy costs that can change due to\n// preparation or continuous effects. The sole stronger check is payment\n// after the canonical deterministic transition.\nfunction auditPreparedWinPayable(g,actor){\n if(!auditAllocationPublic(g,actor))return null;\n const p=player(g,actor);\n if(!p.active)return null;\n try{\n  return usableAttacks(g,p.active).some(a=>a.plan?.mechanic==='PHANTOM'&&pays(p.active,cost(g,p.active,a)));\n }catch{return null;}\n}\nglobalThis.__preparedPayable=()=>auditPreparedWinPayable;\n"+'\n'+anchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const services={transition:(g,id,a)=>ctx.__preparedWinTransition()(g,id,a,{tactical:true}),options:ctx.__allocationAudit().auditAllocationOptions,project:ctx.__ordinaryPrizeAudit()};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);

const payable=ctx.__preparedPayable();
const report={schema:'command10-prepared-prune-v1',sourceRun:48914745690,adoptionApproved:false,counts:{roots:0,oldKnown:0,newKnown:0,changed:0,oldDeadline:0,newDeadline:0,oldTransitions:0,newTransitions:0,oldOptionCalls:0,newOptionCalls:0,pruned:0,unknownGate:0,oldProbes:0,newProbes:0},ms:{old:0,new:0},differences:[]};
function run(q,filtered){
 let optionCalls=0,pruned=0,unknownGate=0;
 const s={...services,options(g,actor,limit){
  if(filtered){const possible=payable(g,actor);if(possible===false){pruned++;return [];}if(possible===null)unknownGate++;}
  optionCalls++;
  return services.options(g,actor,limit);
 }};
 const start=performance.now(),result=findPreparedWin(q,s,()=>performance.now()-start>=950);
 return {result,optionCalls,pruned,unknownGate,ms:performance.now()-start};
}
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const row of m.log){
  const g=row.observation;
  if(g.phase!=='main'||g.turnPlayer!==row.actor||g.pendingPrizeSelection||g.pendingReferenceChoice||!row.candidates.some(a=>a.type==='retreat'||a.type==='attach_energy'||a.type==='attack_turn'&&a.selections?.allocation))continue;
  const q={observation:g,legalActions:row.candidates},pristine=JSON.stringify(q);
  const pair=report.counts.roots%2===0?[run(q,false),run(q,true)]:null;
  let old,newer;
  if(pair)[old,newer]=pair;else{newer=run(q,true);old=run(q,false);}
  assert.equal(JSON.stringify(q),pristine);
  report.counts.roots++;
  for(const [name,v] of [['old',old],['new',newer]]){
   report.counts[name+'Known']+=Number(v.result.known);
   report.counts[name+'Deadline']+=Number(v.result.reason==='deadline');
   report.counts[name+'Transitions']+=v.result.transitions;
   report.counts[name+'OptionCalls']+=v.optionCalls;
   report.counts[name+'Probes']+=v.result.probes;
   report.ms[name]+=v.ms;
  }
  report.counts.pruned+=newer.pruned;report.counts.unknownGate+=newer.unknownGate;
  const a=old.result,b=newer.result;
  if(a.known!==b.known||a.known&&(!same(a.first,b.first)||!same(a.attack,b.attack)||!same(a.prediction,b.prediction))){
   report.counts.changed++;report.differences.push({file:path.basename(f),step:row.step,old:a,newer:b});
  }
 }
}
fs.mkdirSync('artifacts/command10-prepared-prune',{recursive:true});
fs.writeFileSync('artifacts/command10-prepared-prune/summary.json',JSON.stringify(report));
console.log(JSON.stringify(report));
assert.equal(report.counts.roots,564);
assert.equal(report.counts.changed,0);
assert.equal(report.counts.oldDeadline,0);
assert.equal(report.counts.newDeadline,0);
assert(report.counts.pruned>0);
