// Run from the repository root. No remote data or player snapshots are required.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {summarize} from '../../ui/learning-client.mjs';
import * as policy from '../../ui/learning-policy-runtime.mjs';
import board from '../teacher-ai/teacher-board-value.cjs';
const read=p=>fs.readFileSync(p,'utf8');
export const hash=x=>createHash('sha256').update(x).digest('hex');
const bundle=read('ui/engine.bundle.js'),worker=read('ui/teacher-pro-worker.js');
const E=Function('window',bundle+';return window.Pokeca;')({});
const privateChoice=Function('self',worker+';return proPrivateChoice;')({});
const engineVersion=hash('pro-cycle-v1:'+hash(bundle)+':'+hash(worker));
export const compat={regulation:'H/I/J',engineVersion,basePolicy:hash('pro:'+engineVersion)};
const train=JSON.parse(read('research/prebattle-input.json')).decks;
const [a,b]=JSON.parse(read('tests/fixtures/pro-private-tournament-decks.json'));
const fingerprint=d=>hash(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()));
for(const deck of [...train,a,b])assert(deck.source==='tournament'&&deck.cards.reduce((v,c)=>v+c.count,0)===60);
assert.equal(new Set([...train,a,b].map(fingerprint)).size,4);
const evaluate=(g,id)=>{try{return board.evaluateTeacherBoard(g,id).value;}catch{return 0;}};
export async function play({seed,seat='ai',mode='pro',candidate=null,previous=null,training=false,matchup=0}){
 let n=seed;
 const decks=training?train:matchup?[a,a]:[a,b];
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
 assert(created.ok);
 let game=created.game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const spent=new Map(),plans=new Map(),decisions=[],ms=[],otherMs=[],totalMs=[],otherTotal=[];
 let steps=0,changes=0,timeouts=0,otherTimeouts=0;
 while(game.status==='active'){
  assert(++steps<=600,'turn loop');
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat,key=game.turnNumber+actor;
  let sample;
  const r=await E.chooseAndDispatch(port,actor,async input=>{
   const start=performance.now(),o=input.observation;
   assert(!Object.hasOwn(o,'referenceRngState')&&o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||(!p.hand?.length&&!p.strategyDeckProfile))));
   let menu=input.legalActions.filter(a=>a.type!=='draw');
   if(!menu.length)menu=input.legalActions;
   const safe=E.publicTerminalSafety(o,actor,menu,{expired:()=>performance.now()-start>=120});
   menu=safe.actions;
   const q={observation:o,legalActions:menu,priorStrategy:plans.get(actor)};
   const t=performance.now(),prior=spent.get(key)||0;
   const budget=Math.min(950,Math.max(0,10000-prior-input.menuMs-(t-start)));
   let latest=menu.find(a=>a.type==='attack_turn')||menu.find(a=>a.type==='end_turn')||menu[0];
   let action=latest,receipt={},timedOut=false;
   if(mode==='standard'){
    action=safe.win||E.chooseTacticalCandidate(q);
    receipt.strategy=E.getStrategicDecisionReceipt(action);
   }else if(menu.length>1&&budget>0){
    const root=port.getSnapshot();delete root.referenceRngState;
    const base=E.chooseTeacherProCandidate(q,{expired:()=>performance.now()-t>=budget-Math.min(500,budget*.55),evaluate,
     onProgress:(a,d)=>{if(performance.now()-t<budget&&menu.includes(a)){const displaced=latest!==a&&receipt.reason?latest.type:receipt.displaced;latest=a;receipt={...d,displaced};}}});
    action=menu.includes(base)?base:latest;
    if(!['public_terminal_win','public_next_turn_loss_avoidance'].includes(receipt.reason)){
     const alt=await privateChoice(root,menu,action,t+budget,steps,E,actor);
     if(alt){receipt={...alt,strategy:action===alt.action?receipt.strategy:undefined};action=alt.action;}
    }
    const pick=model=>model?policy.proChoice(q,action,receipt,model,E):action;
    const old=pick(previous),choice=trial?pick(candidate):old;
    timedOut=performance.now()-t>=budget;
    if(!timedOut&&choice!==old)changes++;
    if(!timedOut&&choice!==action)receipt={reason:'validated_experience',displaced:action.type};
    action=timedOut?latest:choice;
   }else if(mode==='pro'&&menu.length>1)timedOut=true;
   const end=performance.now(),total=end-start+input.menuMs;
   spent.set(key,prior+total);
   if(timedOut){if(trial)timeouts++;else otherTimeouts++;}
   (trial?ms:otherMs).push(+(end-t).toFixed(3));
   (trial?totalMs:otherTotal).push(+total.toFixed(3));
   const dest=receipt.strategy?.plan?.primary?.destination;
   if(dest)plans.set(actor,{destination:dest});else plans.delete(actor);
   assert(menu.includes(action),'illegal action');
   if(training&&actor==='ai'&&policy.safeObservation(o,actor))
    sample={observation:o,actor,legal:menu,selected:action,reason:policy.proLearningReason(q,action,timedOut?{}:receipt,E)};
   return action;
  });
  assert(r.ok,JSON.stringify(r.errors));
  if(sample)decisions.push({...sample,after:{players:game.players.map(p=>({id:p.id,prizes:p.prizes}))}});
 }
 assert.equal(game.status,'finished');
 if(training)return summarize({matchId:'offline-pro-'+seed,regulation:'H/I/J',engineVersion,aiVersion:'pro:'+engineVersion,decisions,winner:game.winner},E);
 return {seed,seat,mode,decks:decks.map(fingerprint),result:game.winner==null?'D':game.winner===seat?'W':'L',
  steps,changes,timeouts,otherTimeouts,ms,otherMs,totalMs,otherTotal,illegal:0};
}
export const trainingIds=train.map(fingerprint);
export const onlineKey=hash('online:'+E.onlineBattle.ENGINE_CONTRACT+':'+E.onlineBattle.catalogDigest());
