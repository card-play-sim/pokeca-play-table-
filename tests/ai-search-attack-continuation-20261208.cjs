'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const file=path.resolve(__dirname,'../engine/pokeca_ai_port.cjs'),mod={exports:{}};
new Function('require','module','exports',fs.readFileSync(file,'utf8'))(name=>{if(name==='./pokeca_mobile_adapter')return {};throw Error(name);},mod,mod.exports);
const {searchAttackContinuation}=mod.exports;
const base={id:'base',kind:'pokemon',name:'サルノリ',hp:70};
const enemy={id:'enemy',name:'敵',hp:100,damage:0};
const bad={id:'bad',kind:'pokemon',name:'チコリータ',basic:true};
const good={id:'good',kind:'pokemon',name:'バチンキー',evolvesFrom:'サルノリ',basic:false};
const ball={id:'ball',kind:'trainer'},a={id:'a'},b={id:'b'},energy={id:'energy',kind:'energy'};
const observation={referenceEffectValidation:true,turnPlayer:'you',players:[{id:'you',active:base,bench:[],hand:[ball,a,b,energy],deckCount:20,discard:[]},{id:'ai',active:enemy,bench:[],hand:[]}]};
const action={cardId:'ball',type:'play_item',selections:{discard:['a','b']}};
const inspection={mechanic:'ULTRA_BALL',req:{candidates:[bad,good]}};
const runtime={
 record:c=>c.kind==='pokemon'?{category:'pokemon',facts:{basic:c.basic,evolvesFrom:c.evolvesFrom},attacks:[]}:null,
 previewAIOptions(g,actor,opt){
  const p=g.players[0];
  return {moves:opt.attacks&&p.active.evolved&&p.active.paid?[{type:'attack_turn'}]:[],next:!opt.preparations?[]:p.active.evolved?[{type:'attach_energy'}]:p.hand.some(c=>c.id==='good')?[{type:'evolve'}]:[]};
 },
 previewAITransition(g,actor,a){
  const n=JSON.parse(JSON.stringify(g)),p=n.players[0];
  if(a.type==='evolve')p.active.evolved=true;
  if(a.type==='attach_energy')p.active.paid=true;
  return n;
 },
 previewAIAttack:()=>({exact:true,damage:120,prizes:2,win:false})
};
const select=(o=observation,i=inspection,r=runtime,opts={})=>searchAttackContinuation(o,'you',action,i,['bad'],r,opts);
assert.deepEqual(select(),['good']);
assert.deepEqual(select(observation,{...inspection,req:{candidates:[good,bad]}}),['good']);
assert.deepEqual(select(observation,inspection,{...runtime,previewAIAttack:()=>({exact:false,damage:120,prizes:2})}),['bad']);
assert.deepEqual(select(observation,inspection,{...runtime,previewAITransition:()=>null}),['bad']);
assert.deepEqual(select(observation,{...inspection,mechanic:'POFFIN'}),['bad']);
assert.deepEqual(select({...observation,referenceRngState:1}),['bad']);
assert.deepEqual(select({...observation,players:[observation.players[0],{...observation.players[1],hand:[energy]}]}),['bad']);
assert.deepEqual(select({...observation,pendingPrizeSelection:{count:1}}),['bad']);
assert.deepEqual(select(observation,inspection,runtime,{nodeBudget:0}),['bad']);
const before=JSON.stringify({observation,inspection});select();assert.equal(JSON.stringify({observation,inspection}),before);
console.log('SEARCH_ATTACK_CONTINUATION_10_PASS');
