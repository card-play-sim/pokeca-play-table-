'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {feature,context,purpose,hash,learn}=require('./learn-from-experience.cjs');
const [repo,out,seedArg='730011',wantedPhase,detailJSON]=process.argv.slice(2);
const wanted=detailJSON?JSON.parse(detailJSON):null;
assert(!wantedPhase||['setup','exchange','closeout'].includes(wantedPhase));
const bundle=fs.readFileSync(repo+'/ui/engine.bundle.js','utf8'),engineVersion=crypto.createHash('sha256').update(bundle).digest('hex');
const decks=JSON.parse(fs.readFileSync(repo+'/research/prebattle-input.json')).decks;
assert(decks.length===2&&decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
const meta={engineVersion,regulation:'H/I/J',basePolicy:hash({engineVersion,policy:'chooseTacticalCandidate'})};
const clone=x=>JSON.parse(JSON.stringify(x));const deckFingerprint=d=>hash(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort());
const seed=Number(seedArg);assert(Number.isSafeInteger(seed));
function runtime(randomSeed){
 const math=Object.create(Math);let s=randomSeed>>>0;const rng=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);math.random=rng;
 const ctx={window:{},Math:math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);return {e:ctx.window.Pokeca,rng,state:()=>s};
}
function state(rt,game){let g=clone(game);const port=rt.e.createUIPort({getGame:()=>g,setGame:x=>{g=x;}});assert(port.loadGame(g).ok);return {port,get:()=>g}}
function decision(e,q){const a=e.chooseTacticalCandidate(q);return {a,receipt:e.getStrategicDecisionReceipt(a)};}
function outcome(g,actor){assert.equal(g.status,'finished');return g.winner===actor?'win':g.winner?'loss':'draw'}
const actorOf=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
async function branch(snapshot,randomSeed,actor,action){
 const rt=runtime(randomSeed),m=state(rt,snapshot);let actionCount=0,forced=false;const times=[],decisions=[];
 const t=performance.now();
 while(m.get().status==='active'&&actionCount++<400){
  const who=actorOf(m.get());let entry;
  const result=await rt.e.chooseAndDispatch(m.port,who,q=>{
   let choice,receipt;if(!forced){forced=true;assert.equal(who,actor);choice=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(action));assert(choice,'counterfactual action not legal');receipt=null;}
   else {const d=decision(rt.e,q);choice=d.a;receipt=d.receipt;}
   if(who===actor)entry=clone({actor:who,observation:q.observation,legal:q.legalActions,selected:choice,reason:receipt});return choice;
  });
  assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));times.push(result.aiDiagnostic.decisionMs);if(entry){entry.after={players:m.get().players.map(p=>({id:p.id,prizes:p.prizes,bench:p.bench.length}))};decisions.push(entry);}
 }
 const end=m.get();const result=outcome(end,actor);times.sort((a,b)=>a-b);return {outcome:result,actions:actionCount,elapsedMs:Math.round(performance.now()-t),decisionP95Ms:times[Math.ceil(times.length*.95)-1],record:{matchId:hash({seed,actor,action}),engineVersion,regulation:'H/I/J',aiVersion:'standard:'+engineVersion,finished:true,winner:result==='win'?'ai':result==='loss'?'you':null,decisions}};
}
(async()=>{
 const rt=runtime(seed),e=rt.e,b=e.createReferenceValidationMatch({decks},{rng:rt.rng,firstPlayer:'ai',firstDeck:0});assert(b.ok);
 const m=state(rt,b.game);let found;
 for(let i=0;i<120&&m.get().status==='active';i++){
  const g=m.get(),actor=actorOf(g),q=e.getAIPolicyOptions(g,actor);assert(!q.truncated);
  const {a,receipt}=decision(e,q),phase=context(q.observation,actor,receipt),from=feature(q.observation,actor,a,receipt);
  const human=wanted?.human;const me=q.observation.players.find(p=>p.id===actor),op=q.observation.players.find(p=>p.id!==actor);
  const humanContext=!human||JSON.stringify([me.prizes,op.prizes,me.bench.length,op.bench.length])===JSON.stringify(human.publicContext)&&a.type===human.baselineType&&from?.position===human.baselinePosition;
  if(humanContext&&phase&&from&&purpose(receipt)&&(!wantedPhase||phase===wantedPhase)&&(!wanted?.reasonCode||wanted.reasonCode==='unknown'||purpose(receipt)===wanted.reasonCode)&&(!wanted?.detail?.chosen||JSON.stringify(wanted.detail.chosen)===JSON.stringify(from))){
   const safe=e.publicTerminalSafety(q.observation,actor,q.legalActions,{expired:()=>false});
   const other=!safe.win&&safe.actions.includes(a)&&safe.actions.find(x=>x!==a&&x.type==='attach_energy'&&x.cardIndex===a.cardIndex&&feature(q.observation,actor,x,receipt)&&JSON.stringify(feature(q.observation,actor,x,receipt))!==JSON.stringify(from)&&(!human||x.type===human.humanType&&feature(q.observation,actor,x,receipt)?.position===human.humanPosition)&&(!wanted?.detail?.alternatives||wanted.detail.alternatives.some(f=>JSON.stringify(f)===JSON.stringify(feature(q.observation,actor,x,receipt)))));
   if(other){found={index:i,actor,phase,from,to:feature(q.observation,actor,other,receipt),baseline:a,alternative:other,snapshot:clone(g),rng:rt.state(),reason:receipt?.attachment?.reason||receipt?.reason||'unknown'};break;}
  }
  const res=await e.chooseAndDispatch(m.port,actor,x=>{const match=x.legalActions.find(v=>JSON.stringify(v)===JSON.stringify(a));assert(match);return match;});assert(res.ok&&!res.aiDiagnostic.truncated);
 }
 if(!found){console.log(JSON.stringify({seed,status:'no eligible comparison'}));return;}
 console.log(JSON.stringify({seed,phase:found.phase,from:found.from,to:found.to,decision:found.index,reason:found.reason}));
 const first=await branch(found.snapshot,found.rng,found.actor,found.baseline);
 const second=await branch(found.snapshot,found.rng,found.actor,found.alternative);
 const {summarize}=await import('../../ui/learning-client.mjs');const summaries=[];for(const match of [first,second]){try{summaries.push(await summarize(match.record));}catch(e){console.warn('summary skipped',String(e.message));}delete match.record;}
 const row={...meta,source:'trusted-local-paired-replay',matchFingerprint:hash({engineVersion,seed,step:found.index,actor:found.actor}),deckFingerprint:deckFingerprint(decks[found.actor==='ai'?1:0]),phase:found.phase,purpose:found.reason,from:found.from,to:found.to,baseline:first.outcome,alternative:second.outcome,errors:0};
 const result={row,seed,first,second,reason:found.reason,decision:found.index,training:learn([row],meta),deckNames:decks.map(d=>d.name),simulatedSummaries:summaries};
 fs.writeFileSync(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1});
