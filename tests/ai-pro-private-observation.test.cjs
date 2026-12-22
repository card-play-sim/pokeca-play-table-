'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const worker=fs.readFileSync('ui/teacher-pro-worker.js','utf8');
const mobile=fs.readFileSync('ui/mobile.js','utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
assert(decks.every(d=>d.cards.reduce((n,c)=>n+c.count,0)===60));
assert.match(mobile,/const proVersion='teacher-pro-private-v3'/);
const route=mobile.slice(mobile.indexOf('async function chooseProAction'),mobile.indexOf('let store=null'));
assert(route.indexOf('if(!isProMatch()')<route.indexOf('privateRoot=clone(port.getSnapshot())'));
assert(route.indexOf('if(onlineSession)throw')<route.indexOf('privateRoot=clone(port.getSnapshot())'));
assert.match(route,/delete privateRoot\.referenceRngState/);
assert.match(route,/worker\.postMessage\(\{requestId,observation,privateRoot,legalActions:candidates/);
assert.match(mobile,/if\(isProMatch\(\)\)return chooseProAction\(observation,candidates,session,menuMs\);/);
assert.match(mobile,/非公開情報参照/);
const ctx={window:{},Math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;
let n=730011;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});
assert(created.ok);
const root=clone(created.game);delete root.referenceRngState;
const q=E.getAIPolicyOptions(created.game,'ai');
const hidden=root.players.find(p=>p.id==='you'),visible=q.observation.players.find(p=>p.id==='you');
assert(hidden.hand.length&&hidden.deck.length&&hidden.prizeCards.length);
assert(!visible.hand.length&&!visible.deck.length&&!visible.prizeCards.length&&!visible.strategyDeckProfile);
const output=[];const self={postMessage:x=>output.push(x),Math:Object.create(Math),performance,console,setTimeout,importScripts:()=>vm.runInContext(bundle,sub)};self.self=self;const sub=vm.createContext(self);vm.runInContext(worker,sub);
(async()=>{
 const before=JSON.stringify(root);
 const input={requestId:1,observation:q.observation,legalActions:q.legalActions,build:'263',budgetMs:950};
 // A future change restoring public-only mode cannot silently pass this test.
 await self.onmessage({data:input});assert(output.at(-1).error);
 const validate=vm.runInContext('proValidateRoot',sub);
 assert.doesNotThrow(()=>validate(root,q.observation));
 assert.throws(()=>validate({...root,onlineSeatSymmetric:true},q.observation));
 assert.throws(()=>validate({...root,referenceRngState:1},q.observation));
 output.length=0;
 await self.onmessage({data:{...input,privateRoot:root}});
 assert(output.some(x=>x.done&&!x.error),JSON.stringify(output));
 for(const x of output)if(x.action)assert(q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(x.action)));
 // Simulating end-turn must let the private opponent hand reach the opponent
 // reply policy, while the original public AI observation stays concealed.
 const finish=q.legalActions.find(a=>a.type==='end_turn');
 let privateReply=false;
 const spy={...E,chooseAndDispatch:(port,id,fn)=>E.chooseAndDispatch(port,id,input=>{
   if(id==='you'){const p=input.observation.players.find(p=>p.id==='you');privateReply=p.hand.some(c=>hidden.hand.some(h=>h.id===c.id));}
   return fn(input);
 })};
 const choose=vm.runInContext('proPrivateChoice',sub);
 const tested=await choose(root,[finish],finish,performance.now()+10000,2,spy);
 assert(tested?.privateEvaluated&&privateReply,'full-state opponent response did not execute');
 assert.equal(JSON.stringify(root),before);
 // Under an identical public prize menu, changing only hidden prize contents
 // must change the privileged choice. This is a decision-level fixture.
 const p=clone(root);p.pendingPrizeSelection={playerId:'ai',count:1};const own=p.players.find(x=>x.id==='ai');
 own.hand=[];own.prizeCards=[{id:'a',kind:'energy',name:'E'},{id:'b',kind:'trainer',name:'T'}];own.prizeSlots=['a','b'];
 const menu=[{type:'take_prizes',slots:[0]},{type:'take_prizes',slots:[1]}];
 assert.equal((await choose(p,menu,menu[1],performance.now()+1000,3,E)).action.slots[0],0);
 own.prizeSlots.reverse();
 assert.equal((await choose(p,menu,menu[0],performance.now()+1000,3,E)).action.slots[0],1);
 // Every message is limited to legal actions and receipts, not full snapshots.
 assert(output.every(x=>!('privateRoot' in x)&&!('observation' in x)&&!('players' in x)));
 console.log('PASS local-only Pro private snapshot, opponent reply, prize sensitivity, no live mutation, Standard boundary');
})().catch(e=>{console.error(e);process.exitCode=1});
