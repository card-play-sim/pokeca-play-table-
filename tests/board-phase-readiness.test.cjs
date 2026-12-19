'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {strategyFor,preparationRank}=require('../engine/pokeca_ai_strategy.cjs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../engine/pokeca_ai_strategy.cjs'),'utf8');
const start=source.indexOf('const publicWeightedBoard=(()=>{'),end=source.indexOf('function weightedEvaluator',start);
const estStart=source.indexOf('// damage-estimate-block:start'),estEnd=source.indexOf('// damage-estimate-block:end');
const evalBoard=vm.runInNewContext(source.slice(estStart,estEnd)+'\n'+source.slice(start,end)+'\npublicWeightedBoard');
const energy=t=>({kind:'energy',energyType:t});
const card=(id,damage,cost,attached=[],mechanic='VANILLA_DAMAGE')=>({id,kind:'pokemon',name:id,species:id,hp:200,damage:0,basic:true,energyCards:attached.map(energy),attacks:[{damage,cost,plan:{mechanic}}]});
const lock=card('control',10,[],[],'ITEM_LOCK'),weak=card('support',40,['超'],['超']),main=card('main',200,['超','炎'],['超']),ready=card('main',200,['超','炎'],['超','炎']);
const profile={size:60,energy:{超:4,炎:4},evolutionLines:{},evolutions:4,basics:12,fastBasics:0,attackRoutes:[{name:'main',attacks:[{damage:200,cost:['超','炎']}]}]};
const side=(id,active,bench=[],prizes=6,own=false)=>({id,active,bench,prizes,hand:[],discard:[],...(own?{strategyDeckProfile:profile}:{})});
let checks=0;
function check(own,enemy,expected){
 for(const turnNumber of [1,2,4,5,8,9,18,40]){
  const state={status:'active',turnPlayer:'a',turnNumber,players:[own,enemy]};
  assert.equal(strategyFor(state,own,enemy).phase,expected);
  assert.equal(evalBoard(state,'a').stage,({setup:'early',exchange:'middle',finish:'late'})[expected]);
  checks+=2;
 }
}
const foe=side('b',card('foe',300,['悪'],['悪']));
check(side('a',lock,[weak,main],6,true),foe,'setup');
check(side('a',lock,[weak,ready],6,true),foe,'setup');
check(side('a',lock,[weak,ready],2,true),foe,'setup');
check(side('a',lock,[weak,main],2,true),foe,'setup');
check(side('a',lock,[weak,main],6,true),{...foe,prizes:1},'setup');
check(side('a',ready,[],6,true),{...foe,prizes:1},'setup');
check(side('a',lock,[weak,{...ready,damage:200}],6,true),foe,'setup');
check(side('a',card('low-pressure',50,['超'],['超'])),foe,'setup');
check(side('a',lock),foe,'exchange');
check(side('a',lock,[card('main',200,['超','炎'],['超','超'])],6,true),foe,'setup');
const own=side('a',lock,[main],6,true);
own.hand=[{...main,id:'next',name:'next',species:'next',evolvesFrom:'main',stage:1,basic:false}, {...ready,id:'next-stage',name:'next-stage',species:'next-stage',evolvesFrom:'next',stage:2,basic:false}];
const a={type:'evolve',cardId:'next',targetInstanceId:'main'};
const runtime={energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),record:c=>c};
const g={status:'active',turnPlayer:'a',turnNumber:2,players:[own,foe]};
const first=preparationRank(g,own,foe,a,strategyFor(g,own,foe),runtime);
for(const turnNumber of [5,8,9,20]){const n={...g,turnNumber};assert.equal(preparationRank(n,own,foe,a,strategyFor(n,own,foe),runtime),first);checks++;}
const specialMain={...main,energyCards:[{kind:'energy',isSpecial:true,energyType:'SPECIAL'}]};
const specialOwn=side('a',lock,[weak,specialMain],6,true);
const resolver={energyUnits:c=>c===specialMain?[['超','炎'],['超','炎']]:runtime.energyUnits(c)};
assert.equal(strategyFor({...g,turnNumber:1},specialOwn,foe,resolver).phase,'setup');
assert.equal(strategyFor({...g,turnNumber:20},specialOwn,foe,resolver).phase,'setup');checks+=2;
assert(!/turnNumber\s*(?:<=|>=|<|>)\s*\d+/.test(source));checks++;
for(const count of [0,1,2])for(const evolving of [false,true])for(const draw of [false,true]){
 const reserve={...weak,abilities:draw?[{plan:{mechanic:'RECON'}}]:[]};
 const p={...side('a',lock,[reserve,...Array.from({length:count},(_,i)=>({...ready,id:'ready'+i}))],6,true),strategyDeckProfile:{...profile,evolutionLines:evolving?{support:1}:{}}};
 const expected=count>=2||(count===1&&(evolving||draw))?'exchange':'setup';
 check(p,foe,expected);
 const objective=strategyFor({status:'active',turnPlayer:'a',turnNumber:5,players:[p,foe]},p,foe).objective;
 assert.equal(objective.readyCount,count);checks++;
 if(count===1){assert(objective.priorities.setup>=objective.priorities.exchange);checks++;}
}
console.log('Board phase tests passed:',checks,'assertions');
