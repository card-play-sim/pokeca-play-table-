'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const archive='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helper=fs.readFileSync('research/teacher-ai/v260-prize-retreat.cjs','utf8').replace('module.exports={choosePrizeRetreat};','');
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+`
globalThis.__retreat=(i,n,o)=>choosePrizeRetreat(i,n,require('./pokeca_reference_effect_runtime'),{...o,exchange:publicExchange});
globalThis.__inspectRetreat=(i,n,a)=>{
 const r=require('./pokeca_reference_effect_runtime'),g=i.observation,actor=g.turnPlayer,opts={evaluateKnockout:true,publicEnergyMove:true};
 const base=r.previewAIAttack(g,actor,n,opts),after=r.previewAITransition(g,actor,a,{tactical:true});
 if(!after)return null;
 return {baseline:{hit:base,proof:r.previewAITerminal(g,actor,n),exchange:publicExchange(g,actor,base,r,{probes:6,terminalThreats:true})},
  cost:8+(a.energyIds?.length||0)*24,
  alternatives:r.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.map(m=>{
   const hit=r.previewAIAttack(after,actor,m,opts);return {move:m,hit,proof:r.previewAITerminal(after,actor,m),exchange:publicExchange(after,actor,hit,r,{probes:6,terminalThreats:true})};
  })};
};
`+'\n})();\n'+needle),ctx);
const json=JSON.stringify,clone=v=>JSON.parse(json(v));
let all=0,attacks=0,changed=0,checks=0;const rows=[],targets=[];
for(const f of fs.readdirSync(archive).filter(p=>/^v260-pre-attack-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,f))));
 for(const row of r.rows){
  all++;
  if(row.actor!==r.spec.candidateSeat||row.chosen.type!=='attack_turn')continue;
  attacks++;
  const i={observation:row.observation,legalActions:row.legalActions},n=i.legalActions.find(a=>json(a)===json(row.chosen)),before=json(i);
  assert(n);const a=ctx.__retreat(i,n,{expired:()=>false});
  assert(i.legalActions.includes(a));assert.equal(json(i),before);assert.equal(ctx.__retreat(i,n,{expired:()=>true}),n);checks+=3;
  if(r.spec.index===7&&[50,52].includes(row.step)){
   targets.push({step:row.step,turn:row.turn,chosen:a.type,retreats:i.legalActions.filter(x=>x.type==='retreat').map(x=>({action:x,...ctx.__inspectRetreat(i,n,x)}))});
  }
  if(a===n)continue;
  changed++;assert.equal(a.type,'retreat');checks++;
  const v=ctx.__inspectRetreat(i,n,a);assert(v&&v.alternatives.some(x=>x.proof&&!x.proof.outcome&&x.proof.taken>=2&&x.hit.exact&&x.exchange>=0&&x.exchange-v.cost>v.baseline.exchange+40));checks++;
  for(const edit of [v=>v.observation.referenceRngState=1,v=>v.observation.players.find(p=>p.id!==row.actor).hand=[{id:'private'}],v=>v.observation.players.find(p=>p.id===row.actor).prizes=1,v=>v.observation.players.find(p=>p.id!==row.actor).prizes=1,v=>v.legalActions=v.legalActions.filter(x=>x.type!=='retreat')]){
   const w=clone(i),normal=w.legalActions.find(x=>json(x)===json(n));edit(w);assert.equal(ctx.__retreat(w,normal),normal);checks++;
  }
  rows.push({match:r.spec.index,step:row.step,turn:row.turn,from:n.type,to:a.type,...v});
 }
}
assert.equal(all,934);assert.equal(targets.length,2);
const report={sourceRun:49114941310,scope:'offline canonical previews only; not legal execution, timing, or win-rate evidence',all,attacks,changed,checks,targets,rows};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-prize-retreat-audit.json',JSON.stringify(report,null,2));console.log(json(report));
