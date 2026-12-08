'use strict';
const fs=require('node:fs');
const s=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const block=s.slice(s.indexOf('function chooseAttachmentAttackQuality('),s.indexOf('function chooseTacticalCandidate('));
const assert=require('node:assert/strict');
const choose=new Function("const id=c=>c?.id||c?.cardId;const hp=c=>c.hp-(c.damage||0);const publicExchange=(_g,_a,h)=>h.damage;\n"+block+"\nreturn chooseAttachmentAttackQuality;")();
const a={type:'attach_energy',target:'active',cardIndex:0},b={type:'attach_energy',target:'active',cardIndex:1},reserve={type:'attach_energy',target:0,cardIndex:0};
const g={referenceEffectValidation:true,turnPlayer:'you',players:[{id:'you',active:{id:'a',hp:100},bench:[{id:'b',hp:100}],hand:[{kind:'energy',energyType:'炎'},{kind:'energy',energyType:'悪'}],deck:[],prizeCards:[]},{id:'ai',active:{hp:120},hand:[],deck:[],prizeCards:[]}]};
const q={observation:g,legalActions:[a,b,reserve]},snapshot=JSON.stringify(q);
function runtime({damage=100,exact=true,base=20,unknown=false,protect=false,win=false}={}){
 return {previewAITransition:(state,actor,act)=>unknown&&act===a?null:{...state,act},
 previewAIOptions:()=>({moves:[{type:'attack_turn'}]}),
 previewAIAttack:state=>({damage:state.act===b?damage:base,exact:state.act!==b||exact,prizes:1,win:state.act===b&&win}),
 publicCounterTransferReady:()=>protect};
}
assert.equal(choose(q,a,runtime()),b);
assert.equal(choose(q,a,runtime({damage:40})),a);
assert.equal(choose(q,a,runtime({exact:false})),a);
assert.equal(choose(q,a,runtime({unknown:true})),a);
assert.equal(choose(q,reserve,runtime()),reserve);
assert.equal(choose(q,reserve,runtime({damage:120})),b);
assert.equal(choose(q,a,runtime({protect:true})),a);
assert.equal(choose(q,a,runtime({protect:true,win:true})),b);
assert.equal(choose({...q,observation:{...g,referenceRngState:1}},a,runtime()),a);
assert.equal(JSON.stringify(q),snapshot);
console.log('ATTACHMENT_QUALITY_10_PASS');
