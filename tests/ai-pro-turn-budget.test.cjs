'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/mobile.js','utf8');
const start=source.indexOf('  let proConfig='),end=source.indexOf('  let store=',start);
assert(start>=0&&end>start);
let now=0,constructed=0,terminated=0,posted=[];
const attack={type:'attack_turn',attackIndex:0},endTurn={type:'end_turn'};
const ability={type:'use_ability',abilityId:'public'};
class Worker {
 constructor(){constructed++;}
 postMessage(data){
  posted.push(data);
  if(posted.length===1)this.onmessage({data:{action:ability,receipt:{reason:'teacher_tree',transitions:3}}});
 }
 terminate(){terminated++;}
}
const context=vm.createContext({
 performance:{now:()=>now},Worker,window:{PokecaMobileBuild:'258'},
 game:{status:'active'},port:{getSessionId:()=>1},
 setTimeout(fn,budget){queueMicrotask(()=>{now+=budget;fn();});return budget;},
 clearTimeout(){}
});
vm.runInContext(source.slice(start,end)+'\nproConfig={version:proVersion,turnNumber:3,thinkMs:9860};proSession=1;',context);
(async()=>{
 const view={turnNumber:3,players:[]};
 const choice=(menu,ms)=>context.chooseProAction(view,menu,1,ms);
 assert.equal(await choice([ability,attack,endTurn],20),ability);
 assert.equal(posted[0].budgetMs,120);
 assert.deepEqual(Object.keys(posted[0]).sort(),['budgetMs','build','legalActions','observation']);
 assert.equal(terminated,1);
 assert.equal(await choice([attack,endTurn],0),attack);
 assert.equal(constructed,1,'same turn cannot start another worker after deadline');
 view.turnNumber++;
 assert.equal(await choice([ability,endTurn],1),endTurn);
 assert.equal(constructed,2,'new turn receives a new budget');
 assert.equal(await choice([ability],0),ability,'required single legal action is kept');
})().catch(error=>{console.error(error);process.exitCode=1;});
