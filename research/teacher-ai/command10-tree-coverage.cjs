'use strict';
// Instrument a private copy of the existing v259 policy, without changing
// choices, ranks, node budget, or legal menus. Compare every replay against
// the unmodified policy under identical deterministic node limits.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const baseline={window:{},performance,setTimeout};vm.runInNewContext(bundle,baseline);
let code=bundle;
function patchSection(start,end,transform){
 const i=code.indexOf(start),j=code.indexOf(end,i+start.length);
 assert(i>=0&&j>i,'missing function boundary');
 let body=code.slice(i,j);
 function replace(a,b){assert.equal(body.split(a).length,2,'nonunique trace anchor: '+a);body=body.replace(a,()=>b);}
 transform(replace);
 code=code.slice(0,i)+body+code.slice(j);
}
patchSection('function chooseTreeCandidate(','function repeatedEnergyMoveGain(',r=>{
 r('const pro=typeof evaluate', 'const trace=globalThis.__treeTrace;\n  if(trace)trace.entered=true;\n  const pro=typeof evaluate');
 r('p.id!==actor&&p.hand?.length))return normal;', 'p.id!==actor&&p.hand?.length)){if(trace)trace.stop="eligibility";return normal;}');
 r('if(!own?.active||!enemy?.active)return normal;','if(!own?.active||!enemy?.active){if(trace)trace.stop="missing_active";return normal;}');
 r('if(expired())return normal;','if(expired()){if(trace)trace.stop="deadline_direct";return normal;}');
 r('return action;\n    }\n    if(hit.exact','if(trace)trace.stop="direct_win";return action;\n    }\n    if(hit.exact');
 r('if(directKnockout&&!pro)return normal;','if(directKnockout&&!pro){if(trace)trace.stop="standard_ko";return normal;}');
 r('if(original&&(!original.exact||!Number.isFinite(original.damage)))return normal;','if(original&&(!original.exact||!Number.isFinite(original.damage))){if(trace)trace.stop="opaque_incumbent_attack";return normal;}');
 r('const actions=diverseTreeBranches(unique,depth===0?8:5);','const actions=diverseTreeBranches(unique,depth===0?8:5);\n    if(trace&&depth===0){trace.ranked=ranked.map(x=>({action:x.action,score:x.score}));trace.rootActions=actions;}');
 r('used++;\n    const state=runtime.previewAITransition','used++;\n    if(trace){trace.attempts++;if(parent.depth===0)trace.rootAttempted.push(action);}\n    const state=runtime.previewAITransition');
 r('if(!state){if(pro)cached.set(key,null);return null;}','if(!state){if(trace){trace.rejected++;if(parent.depth===0)trace.rootRejected.push(action);}if(pro)cached.set(key,null);return null;}\n    if(trace){trace.accepted++;if(parent.depth===0)trace.rootAccepted.push(action);}');
 r('if(original&&leaf.committed&&!leaf.win)return;','if(original&&leaf.committed&&!leaf.win){if(trace)trace.committedRejected++;return;}');
 r('if(root.best?.win)return root.best.first;','if(root.best?.win){if(trace)trace.stop="tree_win";return root.best.first;}');
 r('if(pro)return choice;','if(pro){if(trace){trace.stop=expired()?"deadline":used>=nodeBudget?"node_budget":"search_complete";trace.threshold=bestScore;trace.best=root.best||null;}return choice;}');
});
patchSection('function chooseTeacherProCandidate(','module.exports = { chooseTeacherProCandidate',r=>{
 r('onProgress(normal,{reason:', 'if(globalThis.__treeTrace)globalThis.__treeTrace.incumbent=normal;\n  onProgress(normal,{reason:');
 r('if(expired())return normal;','if(expired()){if(globalThis.__treeTrace)globalThis.__treeTrace.stop="deadline_before_tree";return normal;}');
 r('return information;','if(globalThis.__treeTrace)globalThis.__treeTrace.stop="free_information";return information;');
});
const anchor='function chooseTeacherProCandidate(';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>String.raw`
globalThis.__treeActionKind=(g,a)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),own=g.players.find(p=>p.id===g.turnPlayer);
 if(!own||!a)return 'unknown';
 if(a.type==='play_supporter'||a.type==='play_item'||a.type==='use_ability'){
  try{return effectPlan(own,a,runtime)?.mechanic==='BOSS'?'gust':a.type;}catch{return a.type;}
 }
 return a.type;
};
`+'\n'+anchor);
const traced={window:{},performance,setTimeout};vm.runInNewContext(code,traced);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const evaluate=(g,id)=>{try{return evaluateTeacherBoard(g,id).value;}catch{return 0;}};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);
const report={schema:'command10-tree-coverage-v1',sourceRun:48925347312,adoptionApproved:false,counts:{decisions:0,replayed:0,entered:0,changedByTree:0,withAttempts:0,attempts:0,accepted:0,rejected:0,mismatch:0},stops:{},important:{},cases:[]};
for(const f of files){
 const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const row of m.log){
  report.counts.decisions++;
  const g=row.observation;
  if(g.phase!=='main'||g.turnPlayer!==row.actor||g.pendingReferenceChoice||g.pendingPrizeSelection||row.candidates.length<2)continue;
  assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===row.actor||!p.hand?.length&&!p.strategyDeckProfile)));
  const q={observation:g,legalActions:row.candidates},before=JSON.stringify(q);
  const opts={expired:()=>false,evaluate,onProgress:()=>{}};
  const base=baseline.window.Pokeca.chooseTeacherProCandidate(q,opts);
  const t={entered:false,stop:'unknown',attempts:0,accepted:0,rejected:0,committedRejected:0,rootActions:[],rootAttempted:[],rootAccepted:[],rootRejected:[],ranked:[]};
  traced.__treeTrace=t;
  const picked=traced.window.Pokeca.chooseTeacherProCandidate(q,opts);delete traced.__treeTrace;
  assert.equal(JSON.stringify(q),before);
  report.counts.replayed++;
  if(!same(base,picked)){report.counts.mismatch++;throw Error('instrumentation changed policy at '+path.basename(f)+':'+row.step);}
  report.counts.entered+=Number(t.entered);report.counts.changedByTree+=Number(t.entered&&!same(t.incumbent,picked));report.counts.withAttempts+=Number(t.attempts>0);
  for(const k of ['attempts','accepted','rejected'])report.counts[k]+=t[k];
  report.stops[t.stop]=(report.stops[t.stop]||0)+1;
  const kind=a=>traced.__treeActionKind(g,a);
  const selected=t.rootActions.map(x=>x.action||x);
  for(const k of ['gust','evolve','retreat','attach_energy']){
   const legal=row.candidates.filter(a=>kind(a)===k);
   if(!legal.length)continue;
   const c=report.important[k]||={roots:0,legal:0,ranked:0,selected:0,attempted:0,accepted:0,chosen:0,rootsWithoutAttempt:0};
   const count=xs=>new Set(xs.filter(a=>kind(a)===k).map(canonical)).size;
   c.roots++;c.legal+=count(legal);c.ranked+=count(t.ranked.map(x=>x.action));c.selected+=count(selected);c.attempted+=count(t.rootAttempted);c.accepted+=count(t.rootAccepted);c.chosen+=Number(kind(picked)===k);c.rootsWithoutAttempt+=Number(!t.rootAttempted.some(a=>kind(a)===k));
  }
  if(['gust','evolve','retreat','end_turn'].includes(kind(picked))||row.candidates.some(a=>kind(a)==='gust')){
   report.cases.push({file:path.basename(f),seed:m.seed,step:row.step,actor:row.actor,originalReceipt:row.receipt?.reason,originalAction:row.action,replayedAction:picked,trace:t});
  }
 }
}
fs.mkdirSync('artifacts/command10-tree-coverage',{recursive:true});fs.writeFileSync('artifacts/command10-tree-coverage/summary.json',JSON.stringify(report));
console.log(JSON.stringify({...report,cases:report.cases.length}));
assert.equal(report.counts.mismatch,0);assert(report.counts.replayed>0);assert.equal(report.counts.attempts,report.counts.accepted+report.counts.rejected);
