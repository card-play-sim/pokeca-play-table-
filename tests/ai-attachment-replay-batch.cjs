'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {selectSample,replay}=require('./ai-attachment-counterfactual-replay.cjs');
const {decks,alternateDecks}=require('./ai-next-champion-benchmark.cjs');
const CONTROL='0ee3c1cb949d2f0001038b52f027ef2c911a3266';
function load(code){const scope={window:{},performance,console,setTimeout};vm.runInNewContext(code,scope);return scope.window.Pokeca;}
(async()=>{
 const report=JSON.parse(fs.readFileSync('input/attachment-full-1000-summary.json','utf8'));
 assert.equal(report.attempted,1000);assert.equal(report.wins,507);assert.equal(report.lossSamples.length,67);
 const engine=load(fs.readFileSync('ui/engine.bundle.js','utf8')),control=load(execFileSync('git',['show',CONTROL+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:64*1024*1024})).chooseTacticalCandidate;
 const shard=Number(process.env.REPLAY_SHARD);
 assert(Number.isInteger(shard)&&shard>=0&&shard<7);
 const out=[];
 const describe=(q,a)=>{
  const p=q.observation.players.find(x=>x.id===q.observation.turnPlayer);
  const target=a.target==='active'?p.active:p.bench[a.target];
  return {target:a.target,name:target?.name,energy:p.hand[a.cardIndex]?.energyType,energyCount:target?.energyCards?.length,hp:target?.hp,damage:target?.damage};
 };
 for(let i=shard*10;i<Math.min(67,shard*10+10);i++){
  const selected=selectSample(report,i,0);
  assert.equal(selected.target.baseline,'attach_energy');assert.equal(selected.target.candidate,'attach_energy');
  const row=await replay({engine,control,candidate:engine.chooseTacticalCandidate,decks,alternateDecks,...selected,inspectDecision:(q,base,chosen)=>({baseline:describe(q,base),candidate:describe(q,chosen)})});
  out.push({index:i,...row});console.log('REPLAY '+JSON.stringify(out[out.length-1]));
 }
 fs.mkdirSync('replay-output',{recursive:true});
 fs.writeFileSync('replay-output/shard-'+shard+'.json',JSON.stringify(out,null,2));
 console.log('PASS '+out.length+' counterfactual replays');
})().catch(e=>{console.error(e);process.exitCode=1;});
