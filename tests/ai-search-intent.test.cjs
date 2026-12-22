'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gustBeforeAttack,rankSearchPool,prioritizeTargets,replyCanFinish}=require('../engine/pokeca_ai_strategy.cjs');
const record=c=>c,energyUnits=c=>c.units||[];
const flame={kind:'energy',name:'E',energyType:'炎'};
const attacker={name:'A',kind:'pokemon',hp:200,units:[['炎']],attacks:[{damage:160,cost:['炎','炎']}]};
const ready={...attacker,units:[['炎'],['炎']]};
const trainer=(name,commands,extra={})=>({name,cardType:'SUPPORTER',mainPlan:{commands,...extra}});
const gust=trainer('G',['FORCE_SWITCH']);
const draw=trainer('D',['DRAW']);
const recover=trainer('R',['ADD_TO_HAND'],{category:'basicEnergy',zone:'discard'});
const low={id:'low',hp:90,prizeCount:2},tank={id:'tank',hp:280};
function pick(pool,active=attacker,held=[],opts={},picked=[]){
 const choose=rankSearchPool(pool,[active],held,{},{
  record,energyUnits,space:true,turn:7,enemyBench:[tank,low],...opts
 });
 return choose(pool,picked).best;
}
test('lost energy: direct attachment, retrieval or draw before a stranded gust',()=>{
 assert.equal(pick([gust,draw,flame]),flame);
 assert.equal(pick([gust,draw,recover],attacker,[],{discard:[flame]}),recover);
 assert.equal(pick([gust,draw,recover]),draw);
});
test('reserve next supporter when the attack is already funded',()=>{
 assert.equal(pick([draw,gust],ready,[],{supporterUsed:true}),gust);
 assert.equal(pick([draw,gust],attacker,[flame],{attached:true,supporterUsed:true}),gust);
});
test('avoid repeated search role across prints and picks',()=>{
 const other=trainer('other',['FORCE_SWITCH']);
 assert.equal(pick([gust,draw],ready,[gust]),draw);
 assert.equal(pick([gust,draw],ready,[other]),draw);
 assert.equal(pick([gust,draw],ready,[],{},[other]),draw);
 const value=previous=>rankSearchPool([gust],[ready],[],{},{record,energyUnits,enemyBench:[low],previous})([gust],[]).value;
 assert.ok(value([other])<value([]));
});
test('switch to an alternate attacker when stranded',()=>{
 const change=trainer('S',['SWITCH']);
 const choose=rankSearchPool([gust,change],[{...attacker,retreatCost:3},ready],[],{record},{record,energyUnits});
 assert.equal(choose([gust,change],[]).best,change);
});
test('gust and splash both prefer the reachable two-prize knockout',()=>{
 const own={id:'a',active:{...ready,attacks:[{damage:160,plan:{mechanic:'ATTACK_SPLASH_DAMAGE',benchDamage:90}}]},hand:[{...gust,id:'g'}]};
 const other={id:'b',bench:[tank,low]};
 const legalActions=[tank,low].map(c=>({type:'play_supporter',cardId:'g',selections:{bench:[c.id]}}))
  .concat([tank,low].map(c=>({type:'attack_turn',attackIndex:0,targetIds:[c.id]})));
 const input={observation:{players:[own,other],turnPlayer:'a',referenceEffectValidation:true},legalActions};
 const ordered=prioritizeTargets(input,{record}).legalActions;
 assert.equal(ordered[0],legalActions[1]);
 assert.equal(ordered[2],legalActions[3]);
 assert.ok(own.active.attacks[0].damage>=other.bench[1].hp);
});
test('bonus prize expands the reply safety window',()=>{
 const own={active:{prizeCount:3}},rival={prizes:4,active:{...ready}};
 assert.equal(replyCanFinish(rival,own,{record}),false);
 rival.active.attacks=[{plan:{mechanic:'ATTACK_EXTRA_PRIZE',amount:1}}];
 assert.equal(replyCanFinish(rival,own,{record}),true);
});

test('gust requires an available attack after switching and preserves a direct KO',()=>{
 const own={id:'a',bench:[attacker],active:ready,hand:[{...gust,id:'g'}]};
 const enemy={id:'b',prizes:5,active:tank,bench:[low]};
 const attack={type:'attack_turn',attackIndex:0};
 const call={type:'play_supporter',cardId:'g',selections:{bench:['low']}};
 const observation={turnPlayer:'a',players:[own,enemy]};
 const input={observation,legalActions:[call,attack]};
 const after={turnPlayer:'a',players:[own,{...enemy,active:low}]};
 const runtime={record,previewAITransition:()=>after,previewAIOptions:()=>({moves:[attack]}),
  previewAIAttack:g=>({damage:160,exact:true,prizes:g===after?2:0})};
 const pick=()=>gustBeforeAttack(input,attack,runtime,()=>false);
 assert.equal(pick(),call);
 runtime.previewAIOptions=()=>({moves:[]});
 assert.equal(pick(),attack);
 runtime.previewAIOptions=()=>({moves:[attack]});
 enemy.active={...tank,hp:120};
 assert.equal(pick(),attack);
});

test('standard bounded searches stop before starting a preview after the deadline',()=>{
 const ai=require('../engine/pokeca_ai_strategy.cjs');
 const own={id:'a',active:attacker,bench:[],hand:[flame],prizes:6};
 const rival={id:'b',active:tank,bench:[],hand:[],prizes:6};
 const normal={type:'attach_energy',target:'active',cardIndex:0};
 const input={observation:{turnPlayer:'a',players:[own,rival],referenceEffectValidation:true},legalActions:[normal]};
 const runtime=new Proxy({},{get(){throw Error('unexpected preview');}});
 const deadline={expired:()=>true};
 assert.equal(ai.chooseRepeatedEnergyLookahead(input,runtime,deadline),null);
 assert.equal(ai.chooseEarlyPreparationCandidate(input,normal,runtime,deadline),normal);
 assert.equal(ai.chooseDevelopmentRoute(input,normal,runtime,deadline),normal);
 const retreat={type:'retreat',energyIds:[]};
 assert.equal(ai.chooseRetreatExchange(input,retreat,runtime,deadline),retreat);
});

test('standard does not read the reply tree when no preparation proves a KO',()=>{
 const {chooseEarlyPreparationCandidate}=require('../engine/pokeca_ai_strategy.cjs');
 const own={id:'a',active:attacker,bench:[],hand:[flame],discard:[],deckCount:24,prizes:5};
 const rival={id:'b',active:tank,bench:[],hand:[],discard:[],prizes:5};
 const normal={type:'attach_energy',target:'active',cardIndex:0};
 const observation={turnPlayer:'a',players:[own,rival],referenceEffectValidation:true};
 let attacks=0,replies=0;
 const runtime={record,energyUnits,previewAITransition:()=>observation,
  previewAIOptions:(g,actor,opts)=>{
   if(actor==='b')replies++;
   return {moves:opts.attacks?[{type:'attack_turn',attackIndex:0}]:[],next:[]};
  },
  previewAIAttack:()=>{attacks++;return {damage:50,exact:true,prizes:0};}};
 assert.equal(chooseEarlyPreparationCandidate({observation,legalActions:[normal]},normal,runtime),normal);
 assert.equal(attacks,1);
 assert.equal(replies,0);
});

test('with a missing resource, a playable search beats a deferred supporter',()=>{
 const delayed=trainer('delayed',['SEARCH_DECK','ADD_TO_HAND'],{category:'basicEnergy'});
 const now={...trainer('playable',['SEARCH_DECK','ADD_TO_HAND']),cardType:'ITEM'};
 const opts={supporterUsed:true};
 assert.equal(pick([delayed,now],attacker,[],opts),now);
 // A playable item finding a resource now should beat a deferred draw.
 const find={...delayed,cardType:'ITEM'};
 assert.equal(pick([draw,find],attacker,[],opts),find);
});
