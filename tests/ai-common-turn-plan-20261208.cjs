'use strict';
const assert=require('node:assert/strict');
const {analyzeCommonTurnPlans}=require('../engine/pokeca_ai_strategy.cjs');
const mon=(id,hp,damage,extra={})=>({id,name:id,kind:'pokemon',basic:true,hp,damage:0,energyCards:[],prizeCount:1,attacks:[{cost:[],damage}],...extra});
const end={type:'end_turn'},atk={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'wall',energyIds:[]},attach={type:'attach_energy',target:'active',cardIndex:0};
const e={id:'e',kind:'energy',energyType:'超'};
const make=()=>({referenceEffectValidation:true,turnNumber:8,turnPlayer:'ai',players:[
 {id:'ai',active:mon('lead',60,40,{energyCards:[{...e,id:'invested'}]}),bench:[mon('wall',100,0),mon('reserve',120,100)],hand:[e],prizes:6,discard:[]},
 {id:'you',active:mon('enemy',200,90),bench:[],hand:[],prizes:6,discard:[]}]});
const runtime={
 record:c=>({attacks:(c.attacks||[]).map(a=>({...a,plan:{mechanic:'VANILLA_DAMAGE'}}))}),
 energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),
 previewAIAttack:(g,actor,a)=>{const p=g.players.find(x=>x.id===actor),o=g.players.find(x=>x.id!==actor);const damage=p.active.attacks[a.attackIndex].damage;return {exact:true,damage,win:damage>=o.active.hp-o.active.damage&&(!o.bench.length||p.prizes<=o.active.prizeCount)};},
 previewAIOptions:(g,actor)=>({moves:g.players.find(x=>x.id===actor).active?.attacks.some(a=>a.damage>0)?[atk]:[],next:[]}),
 previewAITransition:(g,actor,a)=>{
  const p=g.players.find(x=>x.id===actor);
  let q;
  if(a.type==='retreat'){const wall=p.bench.find(c=>c.id===a.benchInstanceId);q={...p,active:wall,bench:[p.active,...p.bench.filter(c=>c!==wall)]};}
  else if(a.type==='attach_energy')q={...p,active:{...p.active,energyCards:[...p.active.energyCards,p.hand[0]]},hand:p.hand.slice(1)};
  else return null;
  return {...g,players:g.players.map(x=>x===p?q:x)};
 }
};
let g=make(),before=JSON.stringify(g);
let report=analyzeCommonTurnPlans({observation:g,legalActions:[atk,retreat,end]},atk,runtime);
assert.equal(report.choice,retreat,'protect invested attacker and avoid public prize loss');
assert(report.plans.some(p=>p.first===end),'always evaluate pass');
assert(report.plans.some(p=>p.first===atk),'always evaluate attack');
assert.equal(JSON.stringify(g),before);
g=make();g.players[0].active={...g.players[0].active,hp:200,attacks:[{cost:[],damage:0}]};
report=analyzeCommonTurnPlans({observation:g,legalActions:[attach,end]},attach,runtime);
assert.equal(report.choice,end,'save a redundant attachment');
g=make();g.players[1].active={...g.players[1].active,hp:40};
report=analyzeCommonTurnPlans({observation:g,legalActions:[atk,retreat,end]},retreat,runtime);
assert.equal(report.choice,atk,'proved win is first priority');
g=make();g.players[1].hand=[{id:'private'}];
assert.equal(analyzeCommonTurnPlans({observation:g,legalActions:[atk,end]},atk,runtime).reason,'not a public free-action position');
g=make();
report=analyzeCommonTurnPlans({observation:g,legalActions:[attach,end]},attach,{...runtime,previewAITransition:()=>null});
assert.equal(report.choice,attach,'unknown effect must not be misrepresented as a proved waste');
assert.equal(report.reason,'old route unresolved');
console.log('COMMON_TURN_PLAN_SYNTHETIC_PASS');
