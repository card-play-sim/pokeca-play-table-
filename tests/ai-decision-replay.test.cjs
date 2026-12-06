'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const receipts=JSON.parse(fs.readFileSync('reports/ai-decision-quality-20261204.json','utf8'));
const ctx={window:{},performance,Math:Object.create(Math),console,setTimeout};
ctx.Math.random=()=>{throw Error('AI ranking consumed RNG');};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
for(const r of receipts.replays){
 const before=JSON.stringify(r.observation),legal=JSON.stringify(r.legalActions);
 const selected=ctx.window.Pokeca.chooseBaseline({observation:r.observation,legalActions:r.legalActions});
 assert.equal(JSON.stringify(selected),JSON.stringify(r.after),'replay seed '+r.seed+' turn '+r.turn);
 assert.equal(JSON.stringify(r.observation),before);assert.equal(JSON.stringify(r.legalActions),legal);
}
assert.equal(receipts.replays.length,13);
console.log('PASS 13 fixed-deck decision replays without RNG or board mutation');

{
 const engine=ctx.window.Pokeca;
 const state={referenceEffectValidation:true,referenceRngState:123456,history:[],players:[
  {id:'you',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]},
  {id:'ai',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]}
 ]};
 const before=JSON.stringify(state);
 const make=g=>engine.createUIPort({getGame:()=>g,setGame:()=>{throw Error('unexpected mutation');}});
 // Only port construction generates a research-log session ID. Keep the
 // random prohibition active for all observation and ranking operations.
 const forbidRandom=ctx.Math.random;
 let a,b;
 try{
  ctx.Math.random=()=>0.5;
  a=make(state);b=make({...state,referenceRngState:987654});
 }finally{ctx.Math.random=forbidRandom;}
 for(const actor of ['you','ai']){
  const x=a.getView(actor),y=b.getView(actor);
  assert.equal(Object.hasOwn(x,'referenceRngState'),false);
  assert.equal(JSON.stringify(x),JSON.stringify(y));
 }
 assert.equal(a.getSnapshot().referenceRngState,123456);
 assert.equal(b.getSnapshot().referenceRngState,987654);
 assert.equal(JSON.stringify(state),before);
}
console.log('PASS private RNG redaction, both viewers, snapshot preserved');
