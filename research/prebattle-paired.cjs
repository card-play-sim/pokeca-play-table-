'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const loadTournamentDecks=()=>require('./prebattle-input.json').decks;
// Compare the same deck and random stream with policy ownership reversed.
const seats=['ai','you'];

const variant=process.argv[5];
assert(['standard','pro'].includes(variant));
// Use omission modes with the unmodified #500 bundle at ca08f997.
const omission=process.argv[6],profile=process.env.PROFILE_AI==='1';
function engine(dir,contestant=false){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 let code=fs.readFileSync(dir,'utf8');
 // The manual seat normally bypasses automatic search. Enable the same
 // resolver branch for both policies in the comparison VMs only.
 if(contestant){
  const guard="actor==='ai'&&!g.onlineSeatSymmetric";
  assert(code.includes(guard));
  code=code.replaceAll(guard,"(actor==='ai'||actor==='you')&&!g.onlineSeatSymmetric");
 }
 if(omission&&contestant&&dir==='ui/engine.bundle.js')code=require('./search-ablation.cjs')(code,omission);
 if(profile&&contestant){
  ctx.totals={};
  const marker='function chooseTacticalCandidate(input){';
  assert(code.includes(marker));
  const trace=['chooseStrategicCandidate','chooseTreeCandidate','choosePublicNextTurnSafety','chooseMainAttackAttachment','chooseDevelopmentRoute','chooseEarlyPreparationCandidate','chooseRetreatExchange','chooseRepeatedEnergyLookahead','choosePublicCounterBeforeAttack','choosePublicCounterEngine','gustBeforeAttack','prioritizeTargets'];
  code=code.replace(marker,trace.filter(name=>code.includes("function "+name+"(")).map(name=>name+'=profileStep('+name+');').join('')+
   'function profileStep(fn){return function(...args){const t=performance.now();try{return fn(...args)}finally{const d=globalThis.totals;d[fn.name]=(d[fn.name]||0)+performance.now()-t}}}'+marker);
 }
 // Benchmark-only counters. Count eligible trees, not just calls returning
 // immediately. Keep aggregate counts only, including for hidden searches.
 if(contestant&&process.env.COUNT_ROUTES==='1'){
  ctx.routes={tree:0,search:0,reordered:0,gust:0};
  const countAt=(marker,expression)=>{
   if(code.includes(marker))code=code.replace(marker,expression+';'+marker);
  };
  countAt('const urgent=pro&&','globalThis.routes.tree++');
  countAt('const choose=require(\'./pokeca_ai_strategy\').rankSearchPool(candidates','globalThis.routes.search++');
  countAt('return {...input,legalActions:ordered};','if(ordered.some((a,i)=>a!==actions[i]))globalThis.routes.reordered++');
  const gust='if(hit?.exact&&(hit.win||hit.damage>=hp(target)&&hit.prizes>0))return gust;';
  code=code.replace(gust,gust.replace('return gust;', '{globalThis.routes.gust++;return gust;}'));
 }
 vm.runInNewContext(code,ctx);
 return {e:ctx.window.Pokeca,math,ctx};
}
// node research/search-purpose-paired.cjs /path/to/main.bundle.js [shard index] [count] standard|pro
const shard=Number(process.argv[3]||0),count=Number(process.argv[4]||1);
assert(Number.isInteger(shard)&&Number.isInteger(count)&&shard>=0&&shard<count&&count<=24);
const current=engine('ui/engine.bundle.js'),base=engine(process.argv[2],true);
const policyVM=engine('ui/engine.bundle.js',true);

function start(decks,seed,firstPlayer,startingBench={}){
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 current.math.random=rng;
 const e=current.e,b=e.createReferenceValidationMatch({decks},{rng,firstPlayer,startingBench,firstDeck:0});
 assert(b.ok);let game=b.game;
 const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 return {port,state:()=>game,input:id=>e.getAIPolicyOptions(port.getSnapshot(),id)};
}
async function step(m,id,policy,fn){
 // Each contestant uses its own gateway, including search completion.
 const result=await policy.e.chooseAndDispatch(m.port,id,fn);
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));
 return result.aiDiagnostic.decisionMs+(process.env.BENCH_ALLOCATION_GATE==='1'?result.aiDiagnostic.searchMs:0);
}

(async()=>{
 const decks=await loadTournamentDecks();
 const times=[[],[]],results=[];
 // Keep resolver-inclusive diagnostics separate from policy wall time.
 const counts=[{},{}],gateway=[[],[]],states={};
 for(let i=shard;i<24;i+=count)for(const seat of seats){
  const seed=730011+i*7919;
  const m=start(decks,seed,seats[i%2]);
  const prior=[undefined,undefined];
  const original=base.e.createReferenceValidationMatch({decks,firstPlayer:seats[i%2],firstDeck:0,rng:(x=>()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296))(seed)});
  const profiles=original.game.players.map(p=>p.strategyDeckProfile);
  function resetProfiles(){m.state().players.forEach((p,i)=>{if(p.id!==seat)p.strategyDeckProfile=profiles[i];});}
  resetProfiles();
  for(const vm of [base,policyVM]){
   let x=seed^0x41bc67;
   vm.math.random=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
  }
  for(let j=0;j<600&&m.state().status==='active';j++){
   resetProfiles();const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   const n=Number(id===seat),policy=n?policyVM:base;
   let reason;
   const elapsed=await step(m,id,policy,q=>{
    if(profile)policy.ctx.totals={};
    const cpu=process.cpuUsage();
    const start=performance.now(),choice=variant==='pro'?policy.e.chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=800,onProgress:(action,detail)=>{reason=detail.reason;}}):policy.e.chooseTacticalCandidate({...q,priorStrategy:prior[n]});
    const receipt=policy.e.getStrategicDecisionReceipt(choice);
    if(receipt){
      const line=receipt.line;
      const destination=line?.main||receipt.plan?.primary?.destination;
      prior[n]=line?{destination,line}:destination?{destination}:undefined;
      if(n&&line)states[line.status]=(states[line.status]||0)+1;
    }
    const ms=performance.now()-start;
    times[n].push(ms);
    if(n&&variant==='pro')states[reason||'unreported']=(states[reason||'unreported']||0)+1;
    if(ms>600||n&&j===76){
     const usage=process.cpuUsage(cpu);
     console.log('SLOW',JSON.stringify({seed,seat,n,j,turn:g.turnNumber,action:choice.type,menu:q.legalActions.length,ms:Math.round(ms),cpu:Math.round((usage.user+usage.system)/1000),stages:Object.fromEntries(Object.entries(policy.ctx.totals||{}).map(([k,v])=>[k,Math.round(v)])),board:q.observation.players.map(p=>[p.active?.name,p.bench.length,p.prizes])}));
    }
    counts[n][choice.type]=(counts[n][choice.type]||0)+1;
    return choice;
   });
   gateway[n].push(elapsed);
  }
  assert.equal(m.state().status,'finished');
  const w=m.state().winner;
  results.push(w==null?'D':w===seat?'W':'L');
  console.log('GAME',shard,seed,seat,results.at(-1));
 }
 // Keep raw samples for pooled percentiles across all workers.
 const stats=times.map(a=>{
  a.sort((x,y)=>x-y);
  return {n:a.length,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};
 });
 if(variant==='standard')assert(Object.keys(states).length);
 console.log('SUMMARY',JSON.stringify({variant,omission,shard,states,routes:policyVM.ctx.routes,counts,results:results.join(''),stats}));
 for(const [metric,groups] of Object.entries({times,gateway}))for(const [seat,a] of groups.entries())
  console.log('SAMPLES',JSON.stringify({metric,seat,ms:a.map(x=>+x.toFixed(3))}));
})().catch(e=>{console.error(e);process.exitCode=1;});

