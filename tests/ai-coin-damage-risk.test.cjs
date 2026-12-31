'use strict';
// Distinguish the reliable attack route from chance. Never consume RNG here.
const assert=require('node:assert/strict');
const S=require('../engine/pokeca_ai_strategy.cjs');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const a=(damage,mechanic,params={},text='')=>({damage,cost:['無色'],text,plan:{mechanic,commands:['DAMAGE','COIN_FLIP'],...params}});
const combo=a('200+','COMBO',{},'ウラが出るまでコインを投げ、オモテの数×50ダメージ追加。');
const plans=[
 [combo,200,[[200,1],[250,.5],[300,.25],[350,.125]]],
 [a('100+','COIN_BONUS_DAMAGE',{base:100,bonus:100}),100,[[100,1],[200,.5],[210,0]]],
 [a('100','COIN_FAILURE_DAMAGE'),0,[[1,.5],[100,.5],[110,0]]],
 [a('40×','FIXED_COIN_HITS',{flips:2,unit:40}),0,[[40,.75],[80,.25],[90,0]]],
 [a('30×','COIN_UNTIL_TAILS_DAMAGE',{base:0,unit:30}),0,[[30,.5],[60,.25]]],
 [a('10+','MASS_COUNT_COIN_DAMAGE',{metric:'fixed',flips:3,base:10,bonuses:[0,20,50,80]}),10,[[30,.875],[60,.5],[90,.125]]],
 [a('100','MASS_COIN_OUTCOME',{base:100,flips:2,when:'all',failOnTails:true}),0,[[100,.25]]],
 [a('50','COIN_PARALYZE_ATTACK'),50,[]],
 [a('0','ATTACK_COIN_PER_TARGET',{amount:150}),0,[[150,.5]]],
];
for(const [attack,min,checks] of plans){
 const estimate=S.printedDamageEstimate(attack);
 assert.equal(estimate.damage,min,attack.plan.mechanic);
 for(const [hit,prob] of checks)assert(Math.abs(S.coinDamageChance(estimate.coin,hit)-prob)<1e-12,attack.plan.mechanic+' '+hit);
}
const attached=a('80×','ATTACK_ATTACHED_ENERGY_COINS',{unit:80});
assert.equal(S.printedDamageEstimate(attached).damage,0);
assert.equal(S.coinDamageChance(S.printedDamageEstimate(attached,{counts:{ownEnergy:2}}).coin,160),.25);
assert.equal(S.coinDamageChance(S.printedDamageEstimate(attached).coin,160),null);
const fixed={damage:'220',cost:['無色'],plan:{mechanic:'VANILLA_DAMAGE',commands:['DAMAGE']}};
function state(attacks,hp=300){
 return {turnPlayer:'ai',turnNumber:5,players:[
  {id:'ai',prizes:6,active:{id:'ai-mon',name:'test',hp:250,damage:0,types:['無色'],energyCards:[{energyType:'無色'}],attacks},bench:[],hand:[],discard:[]},
  {id:'you',prizes:6,active:{id:'you-mon',hp,damage:0,prizeCount:1,types:['無色']},bench:[],hand:[],discard:[]} ]};
}
const move=i=>({type:'attack_turn',attackIndex:i}),end={type:'end_turn'};
assert.equal(chooseBaseline({observation:state([combo,fixed]),legalActions:[move(0),move(1),end]}).attackIndex,1);
assert.equal(chooseBaseline({observation:state([plans[2][0],{...fixed,damage:'80'}]),legalActions:[move(0),move(1),end]}).attackIndex,1);
// A purely random move stays a legal last resort instead of passing.
assert.equal(chooseBaseline({observation:state([plans[3][0]]),legalActions:[move(0),end]}).type,'attack_turn');
const board=state([combo]);
assert.equal(S.attackPotential(board.players[0].active,[],{}),200);
assert.equal(S.coinDamageChance(S.printedDamageEstimate(combo).coin,500,n=>2*n),.5);
// A chance-only attacker remains a recognized backup, but it never
// outranks a reliable line purely because of its potential upside.
const coinMon={id:'coin',name:'coin',species:'coin',kind:'pokemon',basic:true,hp:120,attacks:[plans[3][0]],energyCards:[]};
const reliableMon={...coinMon,id:'safe',name:'safe',species:'safe',attacks:[{...fixed,cost:['無色','無色']}]};
const profile=S.deckProfile([coinMon,reliableMon]);
const own={active:coinMon,bench:[reliableMon],hand:[],discard:[],prizes:6};
const route=S.strategicRoutePlan(own,profile,{energyUnits:()=>[]});
assert.equal(route.primary.targetId,'safe');
assert.equal(route.backup.chanceOnly,true);
assert.equal(route.backup.damage,0);
assert.equal(S.strategicRoutePlan({...own,bench:[]},S.deckProfile([coinMon]),{energyUnits:()=>[]}).primary.chanceOnly,true);
console.log('PASS 9 coin-effect families, probability, baseline decisions, chance-only route preservation');
