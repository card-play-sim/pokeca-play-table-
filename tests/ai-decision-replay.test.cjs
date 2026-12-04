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
