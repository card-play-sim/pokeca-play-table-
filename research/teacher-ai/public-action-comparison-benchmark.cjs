'use strict';
// Isolated paired tournament benchmark. No production changes or hidden-state policy inputs.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {comparePublicActions}=require('./public-action-comparison.cjs');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const src=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const i=src.indexOf('const publicWeightedBoard=(()=>{'),j=src.indexOf('function weightedEvaluator',i);
const weighted=vm.runInNewContext(src.slice(i,j)+'\npublicWeightedBoard');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
async function game(decks,seed,firstPlayer,trialSeat){
 let n=seed>>>0,policy=false;const rng=()=>{assert(!policy,'policy attempted execution randomness');return (n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296;};
 const math=Object.create(Math);math.random=rng;
 const context={window:{},Math:math,performance,console,setTimeout};
 assert(bundle.includes('window.Pokeca={'));
 vm.runInNewContext(bundle.replace('window.Pokeca={','window.Pokeca={__runtime:req("pokeca_reference_effect_runtime"),'),context);
 const E=context.window.Pokeca;
 const init=E.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0});assert(init.ok,'deck validation failed');let g=init.game;
 for(const [i,d] of decks.entries()){
  const p=g.players.find(p=>p.id===(i===0?'you':'ai')),counts=new Map();
  for(const c of [p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean)){const id=String(c.validationReference?.officialCardId);counts.set(id,(counts.get(id)||0)+1);}
  assert(counts.size===d.cards.length&&d.cards.every(c=>counts.get(c.referenceOfficialCardId)===c.count),'exact deck mismatch');
 }
 const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});assert(port.loadGame(g).ok);
 let actions=0,changed=0,trialActions=0,maxTrialMs=0,maxControlMs=0,maxTrialTurnMs=0,turnMs=0,lastTurn=-1,failure=null;
 const reasons={};
 while(g.status==='active'&&actions<600){
  const who=actor(g),turn=g.turnNumber,isTrial=who===trialSeat,start=performance.now();
  if(turn!==lastTurn){turnMs=0;lastTurn=turn;}
  try{
   const x=await E.chooseAndDispatch(port,who,q=>{
    assert(!Object.hasOwn(q.observation,'referenceRngState')&&!q.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==who&&(p.hand?.length||p.strategyDeckProfile)),'private input');
    policy=true;
    try{
     const baseline=E.chooseTacticalCandidate(q);
     assert(q.legalActions.includes(baseline),'illegal incumbent');
     if(!isTrial)return baseline;
     trialActions++;
     if(q.observation.pendingReferenceChoice||q.observation.pendingPrizeSelection)return baseline;
     const expired=()=>performance.now()-start>=900;
     if(expired())return baseline;
     const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired});
     if(gate.win)return gate.win;
     if(!gate.actions.includes(baseline))return baseline;
     const stage=weighted(q.observation,who).stage;
     const r=comparePublicActions({...q,legalActions:gate.actions},baseline,{runtime:E.__runtime,evaluate:(s,id)=>weighted(s,id,{stage}).value,expired});
     reasons[r.reason]=(reasons[r.reason]||0)+1;
     assert(q.legalActions.includes(r.action),'illegal comparison choice');
     if(r.action!==baseline)changed++;
     return r.action;
    }finally{policy=false;}
   });
   const ms=performance.now()-start;
   if(isTrial){maxTrialMs=Math.max(maxTrialMs,ms);turnMs+=ms;maxTrialTurnMs=Math.max(maxTrialTurnMs,turnMs);}else maxControlMs=Math.max(maxControlMs,ms);
   if(!x.ok||x.aiDiagnostic?.truncated){failure='dispatch rejected or truncated';break;}
   actions++;
  }catch(e){failure=String(e.stack||e).slice(0,500);break;}
 }
 if(!failure&&g.status!=='finished')failure='action limit';
 return {seed,firstPlayer,trialSeat,winner:g.winner??null,outcome:failure?'unfinished':trialSeat==null?'control':g.winner===trialSeat?'win':g.winner==null?'draw':'loss',actions,trialActions,changed,maxTrialMs,maxControlMs,maxTrialTurnMs,reasons,failure};
}
async function main(){
 const decks=await loadTournamentDecks();
 const seed=730011,results=[];
 console.log(JSON.stringify({sha,deckSources:decks.map(({id,sourceRef,htmlSha256})=>({id,sourceRef,htmlSha256}))}));
 for(const first of ['you','ai'])for(const seat of [null,'you','ai']){
  const r=await game(decks,seed,first,seat);results.push(r);console.log(JSON.stringify(r));
 }
 assert(results.every(r=>!r.failure),'incomplete comparison');
}
module.exports={game};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
