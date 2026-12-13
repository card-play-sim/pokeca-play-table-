'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const archive='reports/v260-human-strategy-20261213/paired-ten-archive',source=fs.readFileSync('ui/engine.bundle.js','utf8');
const helper=fs.readFileSync('research/teacher-ai/v260-pre-attack-information.cjs','utf8').replace('module.exports={chooseInformationBeforeAttack};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+"\nglobalThis.__chooseInfo=(i,n,o)=>chooseInformationBeforeAttack(i,n,require('./pokeca_reference_effect_runtime'),o);\n})();\n"+needle),ctx);
const json=JSON.stringify,clone=v=>JSON.parse(json(v)),rows=[];
let all=0,attacks=0,changes=0,checks=0;
for(const name of fs.readdirSync(archive).filter(p=>/^v260-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,name))));
 for(const row of r.rows){
  all++;
  if(row.actor!==r.spec.candidateSeat||row.normal.type!=='attack_turn')continue;
  attacks++;
  const i={observation:row.observation,legalActions:row.legalActions},n=i.legalActions.find(a=>json(a)===json(row.normal)),before=json(i);
  assert(n);
  const a=ctx.__chooseInfo(i,n,{expired:()=>false});
  assert(i.legalActions.includes(a));assert.equal(json(i),before);assert.equal(ctx.__chooseInfo(i,n,{expired:()=>true}),n);checks+=3;
  if(a===n)continue;
  changes++;
  assert.equal(a.type,'use_ability');checks++;
  for(const [label,edit] of [
   ['last prize',v=>v.observation.players.find(p=>p.id===row.actor).prizes=1],
   ['opponent last prize',v=>v.observation.players.find(p=>p.id!==row.actor).prizes=1],
   ['deck safety',v=>v.observation.players.find(p=>p.id===row.actor).deckCount=3],
   ['hidden input',v=>v.observation.referenceRngState=1],
   ['hidden hand',v=>v.observation.players.find(p=>p.id!==row.actor).hand=[{id:'private'}]],
   ['ability unavailable',v=>v.legalActions=v.legalActions.filter(a=>a.type!=='use_ability')]
  ]){
   const v=clone(i),normal=v.legalActions.find(x=>json(x)===json(n));edit(v);
   assert.equal(ctx.__chooseInfo(v,normal),normal,label);checks++;
  }
  rows.push({match:r.spec.index,step:row.step,turn:row.turn,from:n.type,to:a.type});
 }
}
assert.equal(all,376);assert.equal(attacks,24);
const report={sourceRun:49113744452,scope:'offline recorded legal menu; not ability execution or win rate',all,attacks,changes,checks,rows};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-pre-attack-information.json',JSON.stringify(report,null,2));console.log(json(report));
