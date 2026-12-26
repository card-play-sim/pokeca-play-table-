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
assert.match(mobile,/validationUI\?aiTraining.standard\(\):'pro'/);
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
 // Keep the public board fixed. Only real hand/top-deck differences can
 // justify disrupting before attacking. Small damage deltas are noise.
 const attack={type:'attack_turn',attackIndex:0};
 const disrupt={type:'play_item',cardId:'reset'};
 const options=[attack,disrupt];
 const game=clone(root),rival=game.players.find(x=>x.id==='you');
 const mine=game.players.find(x=>x.id==='ai');
 const filler={kind:'trainer'},energy={kind:'energy',energyType:'水'};
 mine.hand=[{id:'reset'}];
 const record={getReferenceEffectRecord:()=>({mainPlan:{mechanic:'RED_CARD'}})};
 rival.active={species:'base',attacks:[{cost:['水'],damage:'60'}]};
 rival.bench=[];rival.hand=[filler,filler,filler];rival.deck=Array(5).fill(filler);
 const select=async()=> (await choose(game,options,attack,performance.now()+1000,1,record))?.action||attack;
 assert.equal(await select(),attack);
 rival.hand[0]=energy;
 for(const damage of [10,30,50,60,90,180]){
  rival.active.attacks[0].damage=String(damage);
  assert.equal(await select(),damage>=60?disrupt:attack);
 }
 rival.deck[2]=energy;
 // Do not donate an energy to a stalled hand.
 rival.hand[0]=filler;
 assert.equal(await select(),attack);
 rival.deck.fill(filler);
 rival.hand=[filler,filler,{kind:'pokemon',evolvesFrom:'base',attacks:[{cost:['水'],damage:'120'}]}];
 rival.active.attacks=[];
 rival.prizeCards=[filler];
 assert.equal(await select(),attack);
 rival.prizeCards=[energy];
 assert.equal(await select(),disrupt);
 rival.prizeCards=[filler];rival.deck[0]=energy;
 assert.equal(await select(),disrupt);
 assert.equal(await choose(game,options,attack,performance.now()-1,1,record),null);
 // Equal remaining HP and prize value. Redirect only if a real upgrade
 // and its matching energy produce a materially stronger attack.
 const gusts=['a','b'].map(id=>({type:'play_supporter',cardId:'reset',selections:{bench:[id]}}));
 const boss={getReferenceEffectRecord:()=>({mainPlan:{mechanic:'BOSS'}})};
 rival.bench=gusts.map((a,i)=>({id:a.selections.bench[0],species:'line'+i,hp:90,damage:0,prizeCount:1}));
 const upgrade={kind:'pokemon',evolvesFrom:'line1',attacks:[{cost:['水'],damage:'120'}]};
 rival.hand=[upgrade,energy];rival.deck=[filler];
 const gust=async()=> (await choose(game,gusts,gusts[0],performance.now()+1000,1,boss))?.action||gusts[0];
 assert.equal(await gust(),gusts[1]);
 rival.hand[1]={...energy,energyType:'炎'};
 assert.equal(await gust(),gusts[0]);
 mine.hand=[energy];mine.deck=[upgrade];mine.bench=clone(rival.bench);
 const attach=[0,1].map(target=>({type:'attach_energy',target,cardIndex:0}));
 const redirect=async()=> (await choose(game,attach,attach[0],performance.now()+1000,1,E))?.action||attach[0];
 assert.equal(await redirect(),attach[1]);
 mine.deck=[filler];
 assert.equal(await redirect(),attach[0]);
 // A private evaluation that confirms a public choice must not disappear
 // from diagnostics. It is neither a change nor a simulated tree depth.
 const review=vm.runInContext('proPrivateReview',sub);
 const prep=q.legalActions.find(a=>a.type==='bench_basic'||a.type==='play_item'||a.type==='play_supporter')||finish;
 const confirmed=await review(root,[prep],prep,performance.now()+1000,9,E);
 assert(confirmed?.privateEvaluated&&confirmed.privateChanged===false&&confirmed.action===prep);
 assert.equal(confirmed.depth,undefined);
 assert.equal(JSON.stringify(root),before);
 // Every message is limited to legal actions and receipts, not full snapshots.
 assert(output.every(x=>!('privateRoot' in x)&&!('observation' in x)&&!('players' in x)));
 console.log('PASS local-only Pro private snapshot, opponent reply, prize sensitivity, no live mutation, Standard boundary');
})().catch(e=>{console.error(e);process.exitCode=1});
