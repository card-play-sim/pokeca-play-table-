'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const start=src.indexOf('function diverseTreeBranches('),end=src.indexOf('// Repeated voluntary own-field energy moves',start);
assert(start>=0&&end>start);
const choose=new Function("const hp=c=>c.hp-(c.damage||0);const strategyFor=()=>({});const repeatedEnergyMoveGain=()=>null;const preparationRank=(_g,_a,_b,x)=>x.rank||0;const publicExchange=(_g,_a,hit)=>hit.damage;\n"+src.slice(start,end)+"\nreturn chooseTreeCandidate;")();
const a={type:'bench_basic',cardId:'a',rank:8},b={type:'evolve',cardId:'b',rank:1},pass={type:'end_turn'};
const g={referenceEffectValidation:true,turnNumber:4,turnPlayer:'you',path:[],players:[{id:'you',active:{hp:100},bench:[],hand:[],deck:[],prizeCards:[]},{id:'ai',active:{hp:100},bench:[],hand:[],deck:[],prizeCards:[]}]};
const q={observation:g,legalActions:[a,b,pass]},snapshot=JSON.stringify(q);
function mock({win=false,fail=false,inexact=false,damage=100,baselineDamage=30}={}){
 const seen=[];
 return {seen,runtime:{
  previewAIOptions:s=>({moves:s.path.length?[{type:'attack_turn'}]:[],next:[]}),
  previewAITransition:(s,_actor,x)=>{seen.push(x.cardId);return fail&&x===a?null:{...s,path:[...s.path,x.cardId]};},
  previewAIAttack:s=>({exact:!(inexact&&s.path[0]==='b'),damage:s.path[0]==='a'?baselineDamage:damage,prizes:s.path[0]==='b'?1:0,win:win&&s.path[0]==='b'})
 }};
}
for(const [label,options,expected] of [['exact win',{win:true},b],['exact KO',{},b],['weak improvement',{damage:50},a],['inexact',{inexact:true},a],['unknown baseline',{fail:true},a],['baseline no scored route',{baselineDamage:0},a]]){
 const m=mock(options);assert.equal(choose(q,a,m.runtime),expected,label);assert.equal(m.seen[0],'a');assert(m.seen.length<=48);
}
const m=mock({win:true});assert.equal(choose({...q,observation:{...g,referenceRngState:1}},a,m.runtime),a);assert.equal(m.seen.length,0);
const n=mock({win:true}),coin={...a,referenceTrainerCoinStart:true};assert.equal(choose({...q,legalActions:[coin,b]},coin,n.runtime),coin);assert.equal(n.seen.length,0);
assert.equal(JSON.stringify(q),snapshot);
console.log('PREPARATION_TREE_BOUNDARIES_9_PASS');
