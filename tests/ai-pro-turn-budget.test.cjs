'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/mobile.js','utf8');
const start=source.indexOf('  let proConfig='),end=source.indexOf('  let store=',start);
assert(start>=0&&end>start);
let now=0,constructed=0,terminated=0,posted=[];
let workerBehavior, startupMs=0;
const attack={type:'attack_turn',attackIndex:0},endTurn={type:'end_turn'},ability={type:'use_ability',abilityId:'public'};
class Worker {
 constructor(){constructed++;now+=startupMs;}
 postMessage(data){
  posted.push(data);
  if(workerBehavior==='exception'){
   this.onmessage({data:{requestId:data.requestId,done:true,errorKind:'TypeError',error:'secret'}});
   return;
  }
  if(workerBehavior==='complete'){
   this.onmessage({data:{requestId:data.requestId,action:ability,done:true}});
   return;
  }
  if(workerBehavior==='completeAttack'){
   this.onmessage({data:{requestId:data.requestId,action:attack,done:true}});
   return;
  }
  if(workerBehavior==='late'){
   now+=data.budgetMs;
   this.onmessage({data:{requestId:data.requestId,action:ability,done:true}});
   return;
  }
  if(posted.length===1){
   this.onmessage({data:{requestId:data.requestId-1,action:endTurn,receipt:{reason:'stale'}}});
   this.onmessage({data:{requestId:data.requestId,action:ability,receipt:{reason:'teacher_tree',transitions:3}}});
  }
 }
 terminate(){terminated++;}
}
let root;
const context=vm.createContext({onlineSession:null,clone:x=>JSON.parse(JSON.stringify(x)),performance:{now:()=>now},Worker,window:{PokecaMobileBuild:'258'},game:{status:'active'},port:{getSessionId:()=>1,getSnapshot:()=>root},setTimeout(fn,budget){
 const timer={cancelled:false};
 queueMicrotask(()=>{if(!timer.cancelled){now+=budget;fn();}});
 return timer;
},clearTimeout(timer){if(timer)timer.cancelled=true;}});
vm.runInContext(source.slice(start,end)+'\nproConfig={version:proVersion,turnNumber:3,thinkMs:19860};proSession=1;',context);
(async()=>{
 const view={status:'active',turnPlayer:'ai',turnNumber:3,players:[{id:'ai',hand:[],deck:[],prizeCards:[]},{id:'you',hand:[],deck:[],prizeCards:[]}]};
 const last=()=>vm.runInContext('proReceipts.at(-1)',context);
 const choice=(menu,ms)=>{root=JSON.parse(JSON.stringify(view));root.referenceRngState=123;root.players[1].hand=[{id:'private-hand'}];root.players[1].deck=[{id:'private-deck'}];root.players[1].prizeCards=[{id:'private-prize'}];return context.chooseProAction(view,menu,1,ms);};
 assert.equal(await choice([ability,attack,endTurn],20),ability);
 assert.equal(posted[0].budgetMs,120);
 assert.deepEqual(Object.keys(posted[0]).sort(),['budgetMs','build','legalActions','observation','privateRoot','requestId']);
 assert.equal(posted[0].privateRoot.players[1].hand[0].id,'private-hand');
 assert.equal(posted[0].privateRoot.players[1].deck[0].id,'private-deck');
 assert.equal(posted[0].privateRoot.players[1].prizeCards[0].id,'private-prize');
 assert(!Object.hasOwn(posted[0].privateRoot,'referenceRngState'));
 assert(!posted[0].observation.players[1].hand.length);
 assert.equal(terminated,1);
 assert.equal(await choice([attack,endTurn],0),attack);
 assert.equal(last().fallbackReason,"turn_budget");
 assert.equal(constructed,1,'same turn cannot start another worker after deadline');
 view.turnNumber++;
 assert.equal(await choice([ability,endTurn],1),endTurn);
 assert.equal(constructed,2,'new turn receives a new budget');
 assert.equal(await choice([ability],0),ability,'required single legal action is kept');
 assert.equal(last().fallbackReason,'single_legal_action');
 view.players[1].hand=[{id:'secret'}];
 await assert.rejects(choice([ability,attack],0),/非公開情報/);
 assert.equal(posted.length,2,'rejected observation must never be sent');
 assert.equal(last().fallbackReason,'single_legal_action');
 view.players[1].hand=[];
 view.turnNumber++;
 workerBehavior='complete';
 startupMs=220;
 const coldConstructed=constructed;
 assert.equal(await choice([ability,attack,endTurn],15),ability);
 assert.equal(posted.at(-1).budgetMs,730,'Worker construction time counts against deadline');
 assert.equal(await choice([ability,attack,endTurn],15),ability);
 assert.equal(constructed,coldConstructed+1,'completed Worker reused for the next decision');
 assert.equal(posted.at(-1).budgetMs,950);
 workerBehavior='late';
 assert.equal(await choice([ability,attack,endTurn],15),attack,'dispatch after the deadline uses the legal fallback');
 assert.equal(last().fallbackReason,'late_response');
 assert.equal(terminated,3,'late Worker was discarded');
 // Prior strategic intent is optional, sanitized to a current destination only.
 vm.runInContext("proReceipts.push({strategy:{plan:{primary:{destination:'known-route',targetId:'not-sent',private:'not-sent'}}}});proConfig.thinkMs=0;",context);
 workerBehavior='complete';
 await choice([ability,attack,endTurn],0);
 assert.equal(JSON.stringify(posted.at(-1).priorStrategy),JSON.stringify({destination:'known-route'}));
 workerBehavior='exception';
 assert.equal(await choice([ability,endTurn],0),endTurn);
 assert.equal(last().fallbackReason,'worker_exception_TypeError');
 assert.equal(last().legalCount,2);
 assert(!JSON.stringify(last()).includes('secret'));
 // Reference Pro shares the harness budget, including the attempt marker
 // when a Worker finishes without returning a line.
 const bundle={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),bundle);
 context.Pokeca=bundle.window.Pokeca;
 view.referenceEffectValidation=true;
 startupMs=0;
 view.turnNumber++;
 workerBehavior='complete';
 // An ability-first decision now probes at the normal budget and defers
 // the comparison window while an attack is still available this turn.
 await choice([ability,attack,endTurn],100);
 assert.equal(posted.at(-1).compare,undefined);
 assert.equal(posted.at(-1).budgetMs,950);
 assert.equal(last().window,'deferred');
 await choice([ability,attack,endTurn],100);
 assert.equal(posted.at(-1).compare,undefined);
 assert.equal(posted.at(-1).budgetMs,950);
 view.turnNumber+=2;
 // When the public choice is the attack itself, the probe is followed by
 // the window request at the full window cap.
 workerBehavior='completeAttack';
 await choice([ability,attack,endTurn],100);
 assert.equal(posted.at(-1).compare,true);
 assert.equal(posted.at(-1).budgetMs,14000);
 console.log('PASS: existing turn-budget regression updated for requestId and projected observation; privacy rejection added.');
})().catch(error=>{console.error(error);process.exitCode=1;});
