'use strict';
const assert=require('node:assert/strict');
const {chooseProtectDevelopment}=require('../engine/pokeca_ai_strategy.cjs');
const e={id:'energy',kind:'energy',energyType:'炎'};
const mon=(id,name,hp,damage,extra={})=>({id,name,kind:'pokemon',basic:true,hp,damage:0,prizeCount:1,energyCards:[],attacks:[{damage,cost:[]}],...extra});
const base=mon('d','ドラメシヤ',70,40,{energyCards:[e]});
const wall=mon('w','壁役',90,10);
const other=mon('o','相手の攻撃役',200,150);
const attack={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'w',energyIds:[]},end={type:'end_turn'};
const make=()=>({referenceEffectValidation:true,turnPlayer:'ai',turnNumber:14,players:[
 {id:'ai',active:base,bench:[wall],hand:[],prizes:6,strategyDeckProfile:{evolutionLines:{'ドラメシヤ':4},energy:{炎:4}}},
 {id:'you',active:other,bench:[],hand:[],prizes:3}]});
const runtime={
 energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),
 previewAIAttack:(g,actor,a)=>({exact:true,damage:g.players.find(p=>p.id===actor).active.attacks[a.attackIndex].damage,win:false}),
 previewAIOptions:()=>({moves:[attack]}),
 previewAITransition:(g,actor,a)=>{
  if(a.type!=='retreat')return null;
  const p=g.players.find(p=>p.id===actor),w=p.bench.find(c=>c.id===a.benchInstanceId);
  if(!w)return null;
  return {...g,players:g.players.map(s=>s.id===actor?{...s,active:w,bench:[p.active,...p.bench.filter(c=>c.id!==w.id)]}:s)};
 }
};
const select=(g=make(),legalActions=[attack,retreat,end],rt=runtime)=>chooseProtectDevelopment({observation:g,legalActions},attack,rt);
let g=make();const snapshot=JSON.stringify(g);
assert.equal(select(g),retreat,'preserve developing main attacker rather than deal 40 damage and lose it');
assert.equal(JSON.stringify(g),snapshot);
g=make();g.players[0].strategyDeckProfile={evolutionLines:{}};assert.equal(select(g),attack);
g=make();g.players[1].active={...other,attacks:[{damage:20,cost:[]}]};assert.equal(select(g),attack);
g=make();g.players[1].active={...other,hp:40};assert.equal(select(g),attack,'never abandon a knockout');
g=make();g.players[1].prizes=1;assert.equal(select(g),attack,'do not sacrifice the final prize');
g=make();g.players[0].bench=[{...wall,energyCards:[e]}];assert.equal(select(g),attack,'do not sacrifice invested reserve');
assert.equal(select(make(),[attack,{...retreat,energyIds:['energy']},end]),attack,'no speculative paid retreat');
g=make();g.players[1].hand=[{id:'secret'}];assert.equal(select(g),attack,'unprojected input rejected');
assert.equal(select(make(),[attack,end]),attack,'do not invent a switch');
console.log('PASS stop/go: wall protection and preservation of knockout, energy, fairness, legality');
