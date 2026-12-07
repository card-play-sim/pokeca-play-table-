'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {decks}=require('./ai-strength-benchmark-real.cjs');
function load(bundle){const scope={window:{},performance,console,setTimeout};vm.runInNewContext(bundle,scope);return scope.window.Pokeca;}
const engine=load(fs.readFileSync('ui/engine.bundle.js','utf8'));
const control=load(execFileSync('git',['show','b914628c6:ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:64*1024*1024})).chooseStrategicCandidate;
const candidate=engine.chooseTacticalCandidate;
function restore(saved){
 let game=JSON.parse(saved);
 const rng=game.referenceRngState;
 const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
 assert(port.loadGame(game).ok);
 assert.equal(port.getSnapshot().referenceRngState,rng);
 return port;
}
const actorOf=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const describe=(obs,actor,a)=>{const p=obs.players.find(x=>x.id===actor);return {action:a,card:p.hand.find(c=>c.id===a.cardId)?.name,active:p.active?.name,prizes:p.prizes};};
async function play(port,trial,policy,step,inspect=false){
 const state=port.getSnapshot(),actor=actorOf(state);
 let selection;
 const result=await engine.chooseAndDispatch(port,actor,input=>{
  const q={...input,legalActions:input.legalActions.filter(a=>a.type!=='draw')};
  const base=control(q),chosen=actor===trial?policy(q):base;
  assert(q.legalActions.includes(chosen));
  if(inspect&&actor===trial){
   assert(!Object.hasOwn(q.observation,'referenceRngState'));
   const other=q.observation.players.find(p=>p.id!==actor);
   assert(!other.hand?.length&&!other.deck?.length&&!other.prizeCards?.length);
   selection={step,turn:q.observation.turnNumber,base:describe(q.observation,actor,base),choice:describe(q.observation,actor,chosen)};
  }
  return chosen;
 });
 assert(result.ok&&!result.aiDiagnostic?.truncated,JSON.stringify({step,errors:result.errors}));
 return selection;
}
async function finish(saved,trial,policy,start){
 const port=restore(saved),trace=[],initial=port.getSnapshot().turnNumber;
 for(let step=start;step<=400;step++){
  const g=port.getSnapshot();
  if(g.status==='finished')return {winner:g.winner,steps:step,trace};
  assert(step<400);
  const row=await play(port,trial,policy,step,g.turnNumber<=initial+2);
  if(row)trace.push(row);
 }
 throw Error('unfinished replay');
}
(async()=>{
 let seed=2654435761;
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const trial='ai',match=engine.createReferenceValidationMatch({decks:[decks[0],decks[1]]},{rng,firstPlayer:'you',firstDeck:0});
 assert(match.ok);
 const port=restore(JSON.stringify(match.game));
 for(let step=0;step<43;step++)await play(port,trial,candidate,step);
 const saved=JSON.stringify(port.getSnapshot()),state=JSON.parse(saved);
 assert.equal(state.turnNumber,18);assert.equal(actorOf(state),trial);
 const current=await finish(saved,trial,candidate,43),baseline=await finish(saved,trial,control,43);
 assert.equal(current.trace[0].choice.action.type,'play_supporter');
 assert.equal(baseline.trace[0].choice.action.type,'attack_turn');
 console.log('TREE_LOSS_REPLAY',JSON.stringify({seed:2654435761,step:43,current,baseline}));
})().catch(e=>{console.error(e);process.exitCode=1;});
