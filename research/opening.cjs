'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {loadTournamentDecks}=require('./teacher-ai/teacher-real-match-smoke.cjs');
const seats=['ai','you'];
function engine(dir){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync(dir+'/ui/engine.bundle.js','utf8'),ctx);
 return {e:ctx.window.Pokeca,math};
}
const current=engine('.'),base=engine('baseline'),old=engine('previous');
function start(decks,seed,firstPlayer,startingBench={}){
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 current.math.random=rng;
 const e=current.e,b=e.createReferenceValidationMatch({decks},{rng,firstPlayer,startingBench,firstDeck:0});
 assert(b.ok);let game=b.game;
 const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 return {port,state:()=>game,input:id=>e.getAIPolicyOptions(port.getSnapshot(),id)};
}
async function step(m,id,fn){
 const result=await current.e.chooseAndDispatch(m.port,id,fn);
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));
}
async function scenarios(decks){
 for(const pair of [decks,[...decks].reverse()]){
 const seat="ai";
 let count=0;
 for(let seed=1100;seed<900000&&count<2;seed+=7919){
  const m=start(pair,seed,seat,{ai:[]}),q=m.input(seat),own=q.observation.players.find(p=>p.id===seat);
  const b=q.legalActions.find(a=>a.type==='bench_basic'&&/ドラメシヤ|タケルライコ/.test(own.hand.find(c=>c.id===a.cardId)?.name||own.hand[a.cardIndex]?.name));
  if(!b||!own.hand.some(c=>c.kind==='energy'))continue;
  const index=own.bench.length;
  await step(m,seat,()=>b);
  const a=m.input(seat).legalActions.find(x=>x.type==='attach_energy'&&x.target===index);
  if(!a)continue;
  await step(m,seat,()=>a);
  const target=m.state().players.find(p=>p.id===seat).bench[index];
  assert.equal(target.energyCards.length,1);
  console.log('ROUTE',seat,seed,target.name,b.type,a.type,current.e.chooseTacticalCandidate(q).type);
  count++;
 }
 assert.equal(count,2);
 }
}
async function measure(decks,other,label){
 const ms=[],reference=[],results=[];
 for(let seed=730011;seed<753768;seed+=7919)for(const first of seats)for(const seat of seats){
 const m=start(decks,seed,first);
 for(let i=0;i<400&&m.state().status==='active';i++){
  const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  await step(m,id,q=>{
   if(id!==seat)return other.e.chooseTacticalCandidate(q);
   const prior=structuredClone(q);
   for(const p of prior.observation.players)if(p.strategyDeckProfile)delete p.strategyDeckProfile.inventory;
   function timed(policy,input,out){
    const start=performance.now(),choice=policy.e.chooseTacticalCandidate(input);
    out.push(performance.now()-start);
    return choice;
   }
   const first=ms.length%2===0;
   if(first)timed(base,prior,reference);
   const choice=timed(current,q,ms);
   if(!first)timed(base,prior,reference);
   return choice;
  });
 }
 assert.equal(m.state().status,'finished');
 const w=m.state().winner;
 results.push(w==null?'draw':w===seat?'win':'loss');
 console.log('GAME',label,seed,first,seat,results.at(-1));
 }
 reference.sort((a,b)=>a-b);
 ms.sort((a,b)=>a-b);
 console.log('SUMMARY',label,JSON.stringify({results,referenceP95:reference[Math.ceil(ms.length*.95)-1],n:ms.length,p95:ms[Math.ceil(ms.length*.95)-1]}));
}
(async()=>{
 const decks=await loadTournamentDecks();
 console.log('DECKS',decks.map(d=>d.htmlSha256));
 await scenarios(decks);
 await measure(decks,base,'main');
 await measure(decks,old,'previous');
})().catch(e=>{console.error(e);process.exitCode=1;});
