'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const load=(file,names)=>Function('module','require',fs.readFileSync('engine/'+file+'.cjs','utf8')+'\nreturn {'+names+'}')({exports:{}},()=>({}));
const {publicTrades,stadiumChoice,chooseMainAttackAttachment}=load('pokeca_ai_strategy','publicTrades,stadiumChoice,chooseMainAttackAttachment');
const {rankSupporterPool}=load('pokeca_ai_port','rankSupporterPool');
const {allows}=require('../engine/pokeca_selection_constraints.cjs');
const mon=(id,fields={})=>({kind:'pokemon',id,name:id,species:id,stage:0,basic:true,hp:160,damage:0,energyCards:[],attacks:[],abilities:[],...fields});
const side=(id,active,bench=[])=>({id,active,bench,hand:[],discard:[],deckCount:20,prizes:5});
const input=(a,b,actions,extra={})=>({observation:{referenceEffectValidation:true,turnPlayer:a.id,players:[a,b],...extra},legalActions:actions});
const rt={record:c=>c,energyUnits:c=>c.energyCards.map(e=>[e.energyType]),previewAITerminal:()=>null,
 previewAITransition:g=>g,previewAIOptions:()=>({moves:[]})};
const move=(damage,...cost)=>({damage,cost});
const end={type:'end_turn'};
const bomb=mon('s',{abilities:[{effectId:'effect',plan:{selfKnockout:true,commands:['PLACE_DAMAGE_COUNTERS'],target:'choice',amount:6}}]});
function trade(target,remaining=5,src=bomb){
 const own=side('a',mon('lead'),[src,mon('spare')]),enemy=side('b',mon('wall'),[target]);
 enemy.prizes=remaining;
 const offer=t=>({type:'use_ability',sourceInstanceId:src.id,abilityId:'effect',selections:{target:[t.id]}});
 const weak=offer(enemy.active),good=offer(target);
 const result=publicTrades(input(own,enemy,[weak,good,end]),rt,()=>false);
 assert(!result.input.legalActions.includes(weak));
 return result.preferred===good;
}
test('hold sacrifice without a KO or valuable exchange',()=>{
 assert(!trade(mon('healthy')));
 assert(!trade(mon('low',{hp:50})));
});
test('take two prizes or disrupt a powered threat on bench',()=>{
 assert(trade(mon('two',{hp:50,prizeCount:2})));
 assert(trade(mon('threat',{hp:60,attacks:[move(150)]})));
});
test('avoid last prize and preserve invested attacker',()=>{
 assert(!trade(mon('two',{hp:50,prizeCount:2}),1));
 assert(!trade(mon('low',{hp:60,attacks:[move(150)]}),5,{...bomb,energyCards:Array(5).fill({energyType:'水'})}));
});
const stadium=(id,plan)=>({id,kind:'stadium',mainPlan:plan});
function replace(old,next,owner='b'){
 const a=side('a',mon('front',{damage:40})),b=side('b',mon('back'));
 a.hand=[next];
 const play={type:'play_stadium',cardId:next.id};
 return stadiumChoice(input(a,b,[play,end],{stadium:old,stadiumOwner:owner}),rt)===play;
}
const heal=stadium('h',{commands:['HEAL']}),neutral=stadium('n',{commands:[]});
test('remove opposing engine and deploy useful healing',()=>assert(replace(stadium('x',{commands:['DRAW']}),heal)));
test('retain beneficial field even if rival played it',()=>assert(!replace(heal,neutral)));
test('retain neutral own field',()=>assert(!replace(neutral,stadium('y',{}),'a')));
function attach(hp,need,enemyHP){
 const a=side('a',mon('a1',{hp,attacks:[move(220,...need)]}),[mon('a2',{attacks:[move(160,'水')]})]);
 const b=side('b',mon('b1',{hp:enemyHP,attacks:[move(130)]}));
 a.hand=[{id:'e',kind:'energy',energyType:'水'}];
 const play=target=>({type:'attach_energy',cardIndex:0,target});
 const front=play('active'),rear=play(0);
 return chooseMainAttackAttachment(input(a,b,[front,rear,end]),front,rt,()=>false).target;
}
test('prefer next attacker to doomed unfinished active',()=>assert.equal(attach(100,['水','雷'],300),0));
test('complete immediate KO first',()=>assert.equal(attach(100,['水'],200),'active'));
function search(cards,held=[],max=1,profile={}){
 const a=side('a',mon('base'));a.strategyDeckProfile=profile;
 return rankSupporterPool(a,{candidates:cards,min:0,max,constraints:[{kind:'distinct',field:'stage'}]},held,allows);
}
const evo=mon('evo',{basic:false,stage:1,evolvesFrom:'base'}),dead=mon('dead',{basic:false,stage:1,evolvesFrom:'missing'});
const draw=mon('draw',{abilities:[{plan:{mechanic:'RECON'}}]});
test('take live evolution, then legal second stage',()=>{
 const cards=[dead,draw,evo,mon('final',{basic:false,stage:2,evolvesFrom:'evo'})];
 assert.deepEqual(search(cards,[],3),['evo','final','draw']);
 assert.deepEqual(search(cards.reverse(),[],3),['evo','final','draw']);
});
test('skip duplicate or dead evolutions',()=>assert.deepEqual(search([dead,evo,draw],[evo]),['draw']));
test('prefer missing lock to redundant draw',()=>assert.deepEqual(search([draw,mon('lock',{attacks:[{plan:{mechanic:'ITEM_LOCK'}}]})],[draw]),['lock']));
test('search missing color, preserve existing copy',()=>{
 const energy=energyType=>({id:energyType,kind:'energy',energyType});
 const profile={attackRoutes:[{name:'base',attacks:[move(200,'水','雷')]}]};
 assert.deepEqual(search([energy('雷'),energy('水')],[energy('水')],1,profile),['雷']);
});

test('preview reuse is isolated by position, arguments and decision',()=>{
 const {decisionRuntime}=load('pokeca_ai_strategy','decisionRuntime');
 let calls=0;
 const runtime={previewAIAttack:()=>++calls};
 const a=decisionRuntime(runtime),b=decisionRuntime(runtime),position={};
 assert.equal(a.previewAIAttack(position,'a',{attackIndex:1}),1);
 assert.equal(a.previewAIAttack(position,'a',{attackIndex:1}),1);
 assert.equal(a.previewAIAttack(position,'a',{attackIndex:0}),2);
 assert.equal(a.previewAIAttack({},'a',{attackIndex:1}),3);
 assert.equal(b.previewAIAttack(position,'a',{attackIndex:1}),4);
});
