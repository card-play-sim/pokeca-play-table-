'use strict';
const assert=require('node:assert/strict');
const {publicReplyPerspective,publicExchange}=require('../engine/pokeca_ai_strategy.cjs');
const a={id:'a',hp:120,damage:0,attacks:[],energyCards:[]},b={id:'b',hp:220,damage:0,attacks:[],energyCards:[]};
const g={turnNumber:4,turnPlayer:'you',players:[
 {id:'you',active:a,bench:[],hand:[{id:'secret-own'}],handCount:1,deck:[],prizeCards:[],discard:[],prizes:3},
 {id:'ai',active:b,bench:[],hand:[],handCount:3,deck:[],prizeCards:[],discard:[],prizes:1}
]};
const before=JSON.stringify(g),p=publicReplyPerspective(g,'ai');
assert.deepEqual(p.players[0].hand,[]);
assert.deepEqual(p.players[1].hand,Array.from({length:3},()=>({kind:'unknown'})));
assert.equal(p.players[0].handCount,1);
assert.equal(publicReplyPerspective({...g,referenceRngState:1},'ai'),null);
const runtime={
 previewAIOptions:(state,actor,opts)=>{
  if(!opts.publicEnergyMove||actor!=='ai')return {moves:[]};
  assert.equal(state.players.find(x=>x.id!==actor).hand.length,0);
  assert(state.players.find(x=>x.id===actor).hand.every(c=>c.kind==='unknown'));
  return {moves:[{type:'attack_turn',attackIndex:0}]};
 },
 previewAIAttack:(state,actor,move,opts)=>{assert(opts.publicEnergyMove);return {exact:true,damage:140,prizes:1,win:true};}
};
const hit={exact:true,damage:30};
const old=publicExchange(g,'you',hit,runtime,{probes:4});
const next=publicExchange(g,'you',hit,runtime,{probes:4,terminalThreats:true});
assert(next<old-500,'must account for a visible energy-cost terminal reply');
assert.equal(JSON.stringify(g),before);
console.log('PUBLIC_REPLY_ENERGY_THREAT_PASS');
