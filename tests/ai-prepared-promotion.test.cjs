'use strict';
const assert=require('node:assert/strict');
const {choosePreparedPromotion:choose}=require('../engine/pokeca_ai_strategy.cjs');
const a={type:'resolve_reference_choice',benchInstanceId:'a'},b={type:'resolve_reference_choice',benchInstanceId:'b'};
function fixture(){
 const own={id:'you',active:null,bench:[{id:'a',hp:90,prizeCount:1},{id:'b',hp:110,prizeCount:1}],hand:[{id:'e',kind:'energy',energyType:'超'}],prizes:3,deck:[],prizeCards:[]};
 const rival={id:'ai',active:{id:'r',hp:100},bench:[],hand:[],handCount:3,prizes:3,deck:[],prizeCards:[]};
 const input={observation:{referenceEffectValidation:true,turnPlayer:'ai',turnNumber:8,attackUsed:true,pendingReferenceChoice:{kind:'PROMOTE',playerId:'you'},players:[own,rival]},legalActions:[a,b]};
 const config={damage:{a:0,b:0},prepared:{a:0,b:100}};
 const runtime={
  previewAIOptions(s,actor,{attacks,preparations}){
   assert.equal(s.turnPlayer,actor);assert.equal(s.players[1].hand.length,0);assert(!s.pendingReferenceChoice);
   const p=s.players[0];return {moves:attacks?[{type:'attack_turn'}]:[],next:preparations&&!p.normalEnergyAttached&&p.hand.length?[{type:'attach_energy',target:'active',cardIndex:0}]:[]};
  },
  previewAITransition(s,actor,move){
   const p=s.players[0];assert.equal(move.target,'active');
   return {...s,players:[{...p,normalEnergyAttached:true,hand:[],active:{...p.active,prepared:true}},s.players[1]]};
  },
  previewAIAttack(s){const p=s.players[0].active;const damage=p.prepared?config.prepared[p.id]:config.damage[p.id];return {damage,exact:true,prizes:damage>=s.players[1].active.hp?1:0,win:!!config.win&&damage>=s.players[1].active.hp};}
 };
 return {input,own,rival,runtime,config};
}
let count=0;
function test(label,change,expected){const f=fixture();change(f);const before=JSON.stringify(f.input);assert.equal(choose(f.input,a,f.runtime),expected,label);assert.equal(JSON.stringify(f.input),before,'observation changed');count++;}
test('known attachment enables knockout',()=>{},b);
test('no forecast knockout',f=>f.config.prepared.b=90,a);
test('preserve immediate knockout',f=>f.config.damage.a=100,a);
test('preserve two-prize exposure',f=>f.own.bench[1].prizeCount=2,a);
test('preserve existing equivalent route',f=>f.config.prepared.a=100,a);
test('no known hand',f=>f.own.hand=[],a);
test('special energy not presumed',f=>f.own.hand[0].isSpecial=true,a);
test('opponent private hand rejected',f=>f.rival.hand=[{kind:'energy'}],a);
test('internal RNG rejected',f=>f.input.observation.referenceRngState=42,a);
test('not a forced replacement',f=>f.input.observation.pendingReferenceChoice.kind='SWITCH',a);
test('own-turn replacement preserved',f=>f.input.observation.turnPlayer='you',a);
test('pending prize preserved',f=>f.input.observation.pendingPrizeSelection={},a);
function tiny(f){
 f.rival.active.hp=10;
 f.own.bench[0].hp=70;f.own.bench[0].attacks=[{cost:['無色','無色'],damage:60}];
 f.own.bench[1].hp=60;f.own.bench[1].attacks=[{cost:['無色'],damage:10},{cost:['無色','無色'],damage:30}];
 f.config.prepared.b=10;
}
test('preserve stronger continuing attacker over tiny KO',tiny,a);
test('preserve stronger attacker with an existing energy',f=>{tiny(f);f.own.bench[0].energyCards=[{kind:'energy',energyType:'超'}];},a);
test('terminal win overrides continued pressure',f=>{tiny(f);f.config.win=true;},b);
test('meaningful knockout not blocked by tiny-KO guard',f=>{tiny(f);f.rival.active.hp=100;f.config.prepared.b=100;},b);
console.log('PASS '+count+' prepared promotion tests');
