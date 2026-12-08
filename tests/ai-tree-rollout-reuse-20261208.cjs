'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
// Extract the real tree evaluator with deterministic test doubles for card
// effects, isolating search bookkeeping from the existing effect engine.
const src=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const start=src.indexOf('function diverseTreeBranches(');
const end=src.indexOf('// Repeated voluntary own-field energy moves',start);
assert(start>=0&&end>start);
const choose=new Function("const hp=c=>c.hp-(c.damage||0);const strategyFor=()=>({});const repeatedEnergyMoveGain=()=>null;const preparationRank=(_g,_a,_b,x)=>x.rank||0;const publicExchange=(_g,_a,hit)=>hit.damage;\n"+src.slice(start,end)+"\nreturn chooseTreeCandidate;")();
const pass={type:'end_turn'};
const actions=Array.from({length:8},(_,i)=>({type:'bench_basic',cardId:'a'+i,rank:8-i}));
const g={referenceEffectValidation:true,turnNumber:4,turnPlayer:'you',path:[],players:[{id:'you',active:{hp:100},bench:[],hand:[],deck:[],prizeCards:[]},{id:'ai',active:{hp:100},bench:[],hand:[],deck:[],prizeCards:[]}]};
const q={observation:g,legalActions:[pass,...actions]},snapshot=JSON.stringify(q);
function mock(winning='a7/b/c',failed=''){
 const seen=new Set(),duplicates=[];
 const runtime={
  previewAIOptions:s=>({moves:s.path.join('/')===winning?[{type:'attack_turn'}]:[],next:s.path.length===1?[{type:'evolve',cardId:'b'}]:s.path.length===2?[{type:'play_item',cardId:'c'}]:[]}),
  previewAITransition:(s,_actor,a)=>{const path=[...s.path,a.cardId],key=path.join('/');if(seen.has(key))duplicates.push(key);seen.add(key);return key===failed?null:{...s,path};},
  previewAIAttack:()=>({exact:true,damage:100,prizes:1,win:true})
 };
 return {seen,duplicates,runtime};
}
const a=mock();
assert.equal(choose(q,pass,a.runtime),actions[7]);
assert(actions.every(x=>a.seen.has(x.cardId)));
assert.equal(a.duplicates.length,0);assert(a.seen.size<=48);
const b=mock('never','a0/b');
assert.equal(choose(q,pass,b.runtime),pass);
assert.equal(b.duplicates.length,0);assert(b.seen.size<=48);
const c=mock();
assert.equal(choose(q,pass,c.runtime,{iterations:32,nodeBudget:3,maxDepth:3}),pass);
assert(c.seen.size<=3);
const d=mock();
assert.equal(choose({...q,observation:{...g,referenceRngState:1}},pass,d.runtime),pass);
assert.equal(d.seen.size,0);
assert.equal(JSON.stringify(q),snapshot);
console.log('TREE_ROLLOUT_REUSE_PASS',JSON.stringify({winningEdges:a.seen.size,exhaustedEdges:b.seen.size,limitedEdges:c.seen.size}));
