'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {decks}=require('./ai-strength-benchmark-real.cjs');
function load(bundle){const scope={window:{},performance,console,setTimeout};vm.runInNewContext(bundle,scope);return scope.window.Pokeca;}
const engine=load(fs.readFileSync('ui/engine.bundle.js','utf8'));
const historic=ref=>load(execFileSync('git',['show',ref+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:64*1024*1024}));
const prior=historic('18cd748ac').chooseTacticalCandidate;
const control=historic('b914628c6').chooseStrategicCandidate;
const candidate=engine.chooseTacticalCandidate;
const id=c=>c?.id||c?.cardId;
const summarize=c=>c&&({id:id(c),name:c.name,hp:c.hp,damage:c.damage,attacks:c.attacks?.map(a=>({name:a.name,damage:a.damage,cost:a.cost,mechanic:a.plan?.mechanic})),energyCount:c.energyCards?.length});
let seed=2027808452;
const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const match=engine.createReferenceValidationMatch({decks:[decks[1],decks[2]]},{rng,firstPlayer:'you',firstDeck:0});
assert(match.ok);
let game=match.game;
const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
assert(port.loadGame(game).ok);
(async()=>{
 let seen=0;
 for(let step=0;step<100;step++){
  const state=port.getSnapshot();
  if(state.status==='finished'){console.log('REPLAY_FINISHED',state.winner,step);break;}
  const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
  const result=await engine.chooseAndDispatch(port,actor,input=>{
   const q={...input,legalActions:input.legalActions.filter(a=>a.type!=='draw')};
   const selected=(actor==='you'?prior:control)(q);
   if(step>=42&&step<=48&&actor==='you'){
    const g=q.observation,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
    assert(!Object.hasOwn(g,'referenceRngState'));assert(!other.hand?.length&&!other.deck?.length&&!other.prizeCards?.length&&!own.deck?.length&&!own.prizeCards?.length);
    const c=candidate(q),base=control(q);
    if(step===42){assert.equal(c.type,'retreat','the legal free retreat into a prize-taking energy-transfer attack must be selected');assert.equal(c.benchInstanceId,selected.benchInstanceId,'same public knockout route');}
    assert(q.legalActions.includes(c));assert(q.legalActions.includes(selected));assert(q.legalActions.includes(base));
    console.log('ORDER_REPLAY',JSON.stringify({step,turn:g.turnNumber,active:summarize(own.active),bench:own.bench.map(summarize),enemy:summarize(other.active),ownPrizes:own.prizes,ownDeckCount:own.deckCount,hand:own.hand.map(c=>({id:id(c),name:c.name,mechanic:c.mainPlan?.mechanic})),legal:q.legalActions.map(a=>({type:a.type,cardId:a.cardId,attackIndex:a.attackIndex,benchInstanceId:a.benchInstanceId})),prior:selected,control:base,candidate:c}));
    seen++;
   }
   return selected;
  });
  assert(result.ok&&!result.aiDiagnostic?.truncated,JSON.stringify({step,errors:result.errors}));
 }
 assert(seen>0,'known replay decision window must be reached');
})().catch(e=>{console.error(e);process.exitCode=1;});
