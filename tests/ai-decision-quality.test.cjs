'use strict';
const assert=require('node:assert/strict');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const attack=i=>({type:'attack_turn',attackIndex:i}),end={type:'end_turn'};
const make=()=>({turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:1,active:{id:'a',hp:150,types:['雷'],attacks:[{damage:30,cost:[]},{damage:60,cost:[]}],energyCards:[]},bench:[{id:'b',hp:90,attacks:[{damage:50,cost:['雷']}],energyCards:[]}],hand:[]},{id:'you',active:{id:'x',hp:120,damage:0,prizeCount:1,weakness:{types:['雷'],value:'×2'}},bench:[{id:'y'}],hand:[],handCount:4}]});
function choose(o,actions){const before=JSON.stringify(o);const choice=chooseBaseline({observation:o,legalActions:actions});assert.equal(JSON.stringify(o),before);assert.equal(actions.includes(choice),true);return choice;}
let o=make(),e={type:'evolve',targetInstanceId:'b',cardId:'ev'};
assert.equal(choose(o,[attack(0),e,attack(1)]).attackIndex,1,'winning weakness hit before evolution');
o=make();o.players[0].prizes=3;o.players[1].active.resistance={types:['雷'],value:'－30'};
assert.equal(choose(o,[attack(0),attack(1)]).attackIndex,1,'resistance is reflected');
assert.equal(choose(o,[attack(0),e,attack(1)]),e,'bench evolution before nonwinning attack');
o=make();o.players[1].active.referenceProtection={opponentTurn:4};assert.equal(choose(o,[attack(0),attack(1),end]),end,'no wasted pure hit');
o=make();o.players[0].prizes=3;o.players[0].hand=[{energyType:'雷'}];const attach={type:'attach_energy',cardIndex:0,target:0};
assert.equal(choose(o,[attack(0),attach]),attach,'prepare reserve before attack');
o.players[0].bench[0].energyCards=[{energyType:'雷'}];const retreat={type:'retreat',benchInstanceId:'b',energyIds:[]};
assert.equal(choose(o,[end,retreat]),retreat,'ready successor instead of passing');
assert.equal(choose(o,[end,{...retreat,energyIds:['1','2','3']}]),end,'avoid costly retreat');
o=make();const hidden=JSON.parse(JSON.stringify(o));hidden.players[1].hand=[{id:'secret'}];hidden.players[1].deck=[{id:'secret2'}];
assert.deepEqual(choose(o,[attack(0),attack(1)]),choose(hidden,[attack(0),attack(1)]),'hidden identities irrelevant');
console.log('PASS AI decision replay fixtures');

 // Opt-in preparation candidate: baseline remains unchanged for paired matches.
const {choosePreparationCandidate}=require('../engine/pokeca_ai_baseline_policy.cjs');
const draw={type:'use_ability',sourceInstanceId:'a',abilityId:'draw'},item={type:'play_item',cardId:'i'},supporter={type:'play_supporter',cardId:'s'},other={type:'play_supporter',cardId:'t'};
const drawPlan={mechanic:'ABILITY_DRAW_CARDS',commands:['DRAW'],amount:2};
function prepBoard(){
 const g=make(),p=g.players[0];p.prizes=3;p.deckCount=20;p.handCount=3;
 p.active.abilities=[{effectId:'draw',plan:{...drawPlan}}];
 p.hand=[{id:'i',mainPlan:{mechanic:'DRAW_CARDS',commands:['DRAW'],amount:2}},{id:'s',mainPlan:{mechanic:'DRAW_CARDS',commands:['DRAW'],amount:3}},{id:'t',mainPlan:{mechanic:'OTHER',commands:['DISCARD']}}];
 return g;
}
function prepCheck(g,actions,wanted,policy=choosePreparationCandidate){
 const before=JSON.stringify({g,actions});assert.equal(policy({observation:g,legalActions:actions}),wanted);assert.equal(JSON.stringify({g,actions}),before);
}
const hit=attack(0);
prepCheck(prepBoard(),[hit,draw],hit,chooseBaseline);
prepCheck(prepBoard(),[hit,draw],draw);
prepCheck(prepBoard(),[hit,item],item);
prepCheck(prepBoard(),[hit,supporter,draw],draw);
prepCheck(prepBoard(),[hit,supporter],supporter);
prepCheck(prepBoard(),[hit,supporter,other],hit);
o=prepBoard();o.players[1].active.hp=60;o.players[0].prizes=1;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].deckCount=3;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].handCount=10;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].active.abilities[0].plan={...drawPlan,commands:['DRAW','DISCARD']};prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].active.abilities[0].plan={mechanic:'DASH',commands:['DRAW']};prepCheck(o,[hit,draw],draw);
o=prepBoard();o.players[0].active.abilities[0].plan={mechanic:'RECON',commands:['SEARCH_DECK','ADD_TO_HAND','RETURN_TO_DECK']};prepCheck(o,[hit,draw],hit);
const recon={...draw,selections:{cards:['visible-option']}};
prepCheck(o,[hit,recon],recon);
o=prepBoard();prepCheck(o,[hit,{...item,referenceTrainerCoinStart:true}],hit);
console.log('PASS 14 opt-in AI preparation fixtures');
