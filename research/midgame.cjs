'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {loadTournamentDecks}=require('./teacher-ai/teacher-real-match-smoke.cjs');
const seats=['ai','you'];
function engine(dir){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 let code=fs.readFileSync(dir,'utf8');
 if(dir==='ui/engine.bundle.js'){
  assert(code.includes('const MIDGAME_STAGE = 8;'));
  code=code.replace('const MIDGAME_STAGE = 8;', 'const MIDGAME_STAGE = '+stage+';');
 } else assert(!code.includes('const MIDGAME_STAGE'));
 vm.runInNewContext(code,ctx);
 return {e:ctx.window.Pokeca,math};
}
const stage=Number(process.argv[2]);
assert(Number.isInteger(stage)&&stage>=1&&stage<=8);
// Pass the unmodified #475 bundle as argv[3] when running locally.
const current=engine('ui/engine.bundle.js'),base=engine(process.argv[3]||'/tmp/main.js');
const policyVM=engine('ui/engine.bundle.js');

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

(async()=>{
 const decks=await loadTournamentDecks();
 const times=[[],[]],results=[];
 let ties=0;
 for(let i=0;i<24;i++)for(const seat of seats){
  const seed=730011+i*7919;
  const m=start(decks,seed,seats[i%2]);
  let x=seed;
  policyVM.math.random=()=>{ties++;return (x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296;};
  for(let j=0;j<600&&m.state().status==='active';j++){
   const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   await step(m,id,q=>{
    const n=Number(id===seat),policy=n?policyVM:base;
    const start=performance.now(),choice=policy.e.chooseTacticalCandidate(q);
    times[n].push(performance.now()-start);
    return choice;
   });
  }
  assert.equal(m.state().status,'finished');
  const w=m.state().winner;
  results.push(w==null?'D':w===seat?'W':'L');
  console.log('GAME',stage,seed,seat,results.at(-1));
 }
 const stats=times.map(a=>{
  a.sort((x,y)=>x-y);
  return {n:a.length,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};
 });
 console.log('SUMMARY',JSON.stringify({stage,ties,results:results.join(''),stats}));
})().catch(e=>{console.error(e);process.exitCode=1;});
