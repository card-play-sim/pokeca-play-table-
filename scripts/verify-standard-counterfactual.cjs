'use strict';
// Offline counterfactual experiments only. Never feed checkpoints or future outcomes to policy.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const clone=x=>JSON.parse(JSON.stringify(x)),key=x=>JSON.stringify(x);
const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
function apply(state,changes){
 for(const c of changes){
  assert(Array.isArray(c.path)&&c.path.length&&c.path.every(k=>typeof k==='string'&&!['__proto__','constructor','prototype'].includes(k)),'unsafe delta path');
  let parent=state;
  for(const k of c.path.slice(0,-1)){assert(Object.hasOwn(parent,k)&&parent[k]&&typeof parent[k]==='object'&&!Array.isArray(parent[k]),'invalid delta parent');parent=parent[k];}
  const k=c.path.at(-1),exists=Object.hasOwn(parent,k);
  assert(['add','remove','replace'].includes(c.operation),'invalid operation');
  assert(c.operation==='add'?!exists:exists&&key(parent[k])===key(c.before),'delta before mismatch');
  if(c.operation==='remove')delete parent[k];else {assert(Object.hasOwn(c,'after'),'missing delta after');parent[k]=clone(c.after);}
 }
 return state;
}
function reconstruct(log,id){
 const d=log.learning,r=d?.records?.find(x=>x.decisionId===id);
 assert(d?.version===1&&d.status==='finished'&&r?.outcome?.executionMatched===true&&r.matchId===d.matchId,'linked finished decision required');
 const e=d.offlineExecution;
 assert(e?.access==='post-match-only-not-policy-input'&&e.initialState&&Array.isArray(e.steps),'missing offline execution');
 let state=clone(e.initialState),checkpoint=null,recorded=null;
 for(const [i,s] of e.steps.entries()){
  assert(s.sequence===i+1&&Array.isArray(s.changes),'invalid sequence');
  if(s.sequence===r.outcome.executionSequence){
   assert(s.actor==='ai'&&s.origin==='AI'&&s.result?.ok===true&&actor(state)==='ai','invalid target step');
   checkpoint=clone(state);recorded=clone(s.action);
  }
  apply(state,s.changes);
 }
 assert(checkpoint&&state.status==='finished'&&state.winner===d.winner,'incomplete execution trajectory');
 return {checkpoint,recorded,row:r};
}
function runtime(bundle,seed){
 let n=seed>>>0;
 const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
 const math=Object.create(Math);math.random=rng;
 const ctx={window:{},performance,console,setTimeout,Math:math};
 vm.runInNewContext(bundle,ctx);
 return {engine:ctx.window.Pokeca,rng,math,reset:()=>{n=seed>>>0;}};
}
function publicInput(q){
 const g=q.observation,a=actor(g);
 assert(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==a&&p.hand?.length),'private policy input');
}
async function trial(bundle,checkpoint,row,forced,seed,maxActions){
 const {engine,rng,math,reset}=runtime(bundle,seed);
 let game=clone(checkpoint);
 if(game.referenceEffectValidation)game.referenceRngState=seed>>>0;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 const load=port.loadGame(game);assert(load.ok,'checkpoint rejected: '+JSON.stringify(load.errors));
 reset();
 const menu=engine.getAIPolicyOptions(port.getSnapshot(),'ai');
 publicInput(menu);
 assert.equal(key(menu.observation),key(row.features.observation),'checkpoint observation mismatch');
 assert.equal(key(menu.legalActions),key(row.features.legalActions),'checkpoint legal menu mismatch');
 assert(!menu.truncated,'truncated action menu');
 const initial=port.getSnapshot();
 const steps=[];let stopped=null;
 for(let i=0;i<maxActions&&game.status==='active';i++){
  const a=actor(game);
  let chosen;
  const result=await engine.chooseAndDispatch(port,a,q=>{
   publicInput(q);
   assert(Array.isArray(q.legalActions)&&q.legalActions.length,'empty legal menu');
   math.random=()=>{throw Error('policy consumed execution randomness');};
   try{chosen=i===0?forced:engine.chooseTacticalCandidate(q);assert(q.legalActions.some(x=>key(x)===key(chosen)),'not a legal public action');return chosen;}finally{math.random=rng;}
  });
  steps.push({actor:a,type:chosen?.type,ok:result.ok});
  if(!result.ok){stopped=result.stage||'dispatch rejected';break;}
 }
 const actual=port.getSnapshot(),p=(s,id)=>s.players.find(x=>x.id===id);
 return {seed,root:forced,rootExecuted:steps[0]?.ok===true,rootActionMatchesRecorded:key(port.getResearchStep(1)?.action)===key(row.recordedAction),steps:steps.length,stopped,status:actual.status,winner:actual.winner??null,
  prizesTaken:p(initial,'ai').prizes-p(actual,'ai').prizes,prizesLost:p(initial,'you').prizes-p(actual,'you').prizes,terminalReward:actual.status==='finished'?(actual.winner==='ai'?1:actual.winner==='you'?-1:0):null};
}
async function evaluate(log,id,alternative,bundle,{seeds=[17,29,43,71],maxActions=120}={}){
 const {checkpoint,recorded,row}=reconstruct(log,id);
 assert(Number.isInteger(maxActions)&&maxActions>=1&&maxActions<=500,'invalid action limit');
 assert(Array.isArray(seeds)&&seeds.length>=1&&seeds.length<=64&&new Set(seeds).size===seeds.length&&seeds.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff),'invalid seeds');
 const legal=row.features.legalActions;
 assert(legal.some(x=>key(x)===key(row.selected))&&legal.some(x=>key(x)===key(alternative))&&key(row.selected)!==key(alternative),'distinct legal alternative required');
 const pairs=[];
 for(const seed of seeds){
  const old=await trial(bundle,checkpoint,{...row,recordedAction:recorded},row.selected,seed,maxActions);
  const next=await trial(bundle,checkpoint,{...row,recordedAction:recorded},alternative,seed,maxActions);
  const comparable=old.rootExecuted&&next.rootExecuted&&old.rootActionMatchesRecorded&&!old.stopped&&!next.stopped&&old.terminalReward!==null&&next.terminalReward!==null;
  pairs.push({seed,old,next,comparable,rewardDelta:comparable?next.terminalReward-old.terminalReward:null});
 }
 return {matchId:row.matchId,decisionId:id,bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex'),randomness:'paired synthetic seeds; observed hidden state fixed; no live coin replay',maxActions,pairs,completedPairs:pairs.filter(x=>x.comparable).length,annotationApproved:false,adoptionApproved:false};
}
async function selfTest(bundle){
 const init={status:'active',turnPlayer:'ai',winner:null};
 const log={learning:{version:1,status:'finished',matchId:'fixture',winner:'you',records:[{matchId:'fixture',decisionId:'d',outcome:{executionMatched:true,executionSequence:1}}],offlineExecution:{access:'post-match-only-not-policy-input',initialState:init,steps:[{sequence:1,actor:'ai',origin:'AI',action:{type:'end_turn'},result:{ok:true},changes:[{path:['status'],operation:'replace',before:'active',after:'finished'},{path:['winner'],operation:'replace',before:null,after:'you'}]}]}}};
 assert.deepEqual(reconstruct(log,'d').checkpoint,init);
 assert.throws(()=>apply({},[{path:['__proto__'],operation:'add',after:{}}]),/unsafe/);
 assert.throws(()=>apply({a:1},[{path:['a'],operation:'replace',before:2,after:3}]),/mismatch/);
 const {engine,rng}=runtime(bundle,123);
 const records=new Map(JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=records.get(id);assert(r,'missing test print');return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const cards=[entry('45202',4),entry('46559',4),entry('49463',52)];
 const decks=['a','b'].map(id=>({id,name:id,cards}));
 const built=engine.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});assert(built.ok,JSON.stringify(built.errors));
 let game=built.game;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const checkpoint=port.getSnapshot(),menu=engine.getAIPolicyOptions(checkpoint,'ai');
 assert.equal(actor(checkpoint),'ai');assert(menu.legalActions.length>1,'need distinct real actions');
 const old=menu.legalActions[0],alternative=menu.legalActions[1];
 const result=await engine.chooseAndDispatch(port,'ai',()=>old);assert(result.ok,'fixture root action rejected');
 const row={features:{observation:menu.observation,legalActions:menu.legalActions},recordedAction:port.getResearchStep(1).action};
 const a=await trial(bundle,checkpoint,row,old,17,1),b=await trial(bundle,checkpoint,row,alternative,17,1);
 assert(a.rootExecuted&&a.rootActionMatchesRecorded&&b.rootExecuted,'real canonical roots must execute');
 assert.deepEqual(await trial(bundle,checkpoint,row,old,17,1),a,'seeded trial reproducibility');
 assert.equal(a.terminalReward,null,'unfinished trial cannot be labeled');
 console.log('STANDARD_COUNTERFACTUAL_ENGINE_ROOTS_PASS');
}
if(require.main===module){
 (async()=>{const [,,file,id,alternativePath,bundlePath='ui/engine.bundle.js']=process.argv;
 const bundle=fs.readFileSync(bundlePath,'utf8');
 if(file==='--self-test')return selfTest(bundle);
 assert(file&&id&&alternativePath,'Usage: node scripts/verify-standard-counterfactual.cjs log.json decisionId alternative.json [bundle]');
 console.log(JSON.stringify(await evaluate(JSON.parse(fs.readFileSync(file,'utf8')),id,JSON.parse(fs.readFileSync(alternativePath,'utf8')),bundle),null,2));
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={apply,reconstruct,evaluate,trial};
