// Run from the repository root. No remote data or player snapshots are required.
//
// learning-fix overlay (2026-12-28): this copy is identical to the
// repository's research/shared-learning/pro-match.mjs except for the
// per-rule attribution below (attributeRuleChanges + the ruleStats
// field on returned games). The live runner overlays it over the
// synced checkout so verification games record, per candidate rule,
// how often the rule fired, how many decisions it changed and how
// many of its firing decisions timed out — the evidence the partial
// adoption split (learning-rules.mjs, pro partialAdoption) reads.
// Keep the rest of this file in step with the repository original.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {summarize} from '../../ui/learning-client.mjs';
import * as policy from '../../ui/learning-policy-runtime.mjs';
import {ruleKey} from './learning-rules.mjs';
import board from '../teacher-ai/teacher-board-value.cjs';
import {auditChangedActions} from './pro-action-quality.mjs';
const read=p=>fs.readFileSync(p,'utf8');
export const hash=x=>createHash('sha256').update(x).digest('hex');
const bundle=read('ui/engine.bundle.js'),worker=read('ui/teacher-pro-worker.js');
const E=Function('window',bundle+';return window.Pokeca;')({});
const privateChoice=Function('self',worker+';return proPrivateChoice;')({});
const engineVersion=hash('pro-cycle-v1:'+hash(bundle)+':'+hash(worker));
export const compat={regulation:'H/I/J',engineVersion,basePolicy:hash('pro:'+engineVersion)};
const train=JSON.parse(read('research/prebattle-input.json')).decks;
const extraTrain=JSON.parse(read('research/shared-learning/training-tournament-decks.json'));
const [a,b]=JSON.parse(read('tests/fixtures/pro-private-tournament-decks.json'));
const allTrain=[...train,...extraTrain];
const pairings=[[0,1],[2,3],[0,2],[1,3],[2,2],[3,3],[0,0],[1,1],[0,3],[1,2]].map(([i,j])=>[allTrain[i],allTrain[j]]);
export const selfplayMatchupCount=pairings.length;
const fingerprint=d=>hash(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()));
for(const deck of [...allTrain,a,b])assert(deck.source==='tournament'&&deck.cards.reduce((v,c)=>v+c.count,0)===60);
assert.equal(new Set([...allTrain,a,b].map(fingerprint)).size,allTrain.length+2);
const evaluate=(g,id)=>{try{return board.evaluateTeacherBoard(g,id).value;}catch{return 0;}};
export async function play({seed,seat='ai',mode='pro',candidate=null,previous=null,training=false,matchup=0,qualityAudit=false,counterfactualTraining=false}){
 if(counterfactualTraining&&(training||candidate||previous||mode!=='pro'))throw Error('counterfactual training must use the unmodified tournament baseline');
 let n=seed;
 const decks=training?train:counterfactualTraining?pairings[matchup%pairings.length]:matchup?[a,a]:[a,b];
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
 assert(created.ok);
 let game=created.game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const spent=new Map(),plans=new Map(),decisions=[],ms=[],otherMs=[],totalMs=[],otherTotal=[];
 const ruleStats={},qualityCaptures=[],learningReasonCounts={},study=[],targetStudy=[],energyStudy=[];
 let steps=0,changes=0,timeouts=0,otherTimeouts=0;
 while(game.status==='active'){
  assert(++steps<=600,'turn loop');
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat,key=game.turnNumber+actor;
  let sample,qualitySample;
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
    const pick=model=>model?policy.proChoice(q,action,receipt,model,E,{},t+budget):action;
    const learningTrace={};
    const old=pick(previous),choice=trial?(candidate?policy.proChoice(q,action,receipt,candidate,E,learningTrace,t+budget):action):old;
    if(trial&&candidate){const why=learningTrace.reason??'unreported';learningReasonCounts[why]=(learningReasonCounts[why]||0)+1;}
    timedOut=performance.now()-t>=budget;
    if(!timedOut&&choice!==old)changes++;
    const attributed=trial&&candidate&&choice!==action?
      attributeRuleChanges(pick,action,choice,old,candidate,timedOut):new Map();
    for(const [k,v] of attributed){
      const cur=ruleStats[k]||(ruleStats[k]={fired:0,changed:0,firedTimeouts:0});
      cur.fired+=v.fired;cur.changed+=v.changed;cur.firedTimeouts+=v.firedTimeouts;
    }
    // Capture the exact root of an actually applied change; perform all
    // rollouts AFTER the match and outside the existing timing arrays.
    if(qualityAudit&&trial&&!timedOut&&choice!==old)
     qualitySample={root,actor,seq:steps,before:old,after:choice,rules:[...attributed].filter(([,v])=>v.changed).map(([k])=>k)};
    if(!timedOut&&choice!==action)receipt={reason:'validated_experience',displaced:action.type};
    action=timedOut?latest:choice;
   }else if(mode==='pro'&&menu.length>1)timedOut=true;
   // Freeze the actual decision budget before offline capture. Evidence
   // collection must not reduce a later decision's turn allocation.
   const end=performance.now(),total=end-start+input.menuMs;
   // Keep up to six comparisons: reserve late switch and attachment-route
   // slots independently. Early preparation no longer consumes every slot.
   if(counterfactualTraining&&trial&&!timedOut&&menu.length>1&&!['public_terminal_win','public_next_turn_loss_avoidance','free_acceleration_before_closing'].includes(receipt.reason)){
     const captureBucket=action?.type==='attach_energy'?energyStudy:targetStudy,cap=action?.type==='attach_energy'?2:3;
     const sourceTarget=captureBucket.length<cap&&!captureBucket.some(x=>x.root.turnNumber===o.turnNumber)?policy.describeTargetMove(o,action,E):null;
     const targets=sourceTarget?menu.filter(a=>a!==action&&policy.sameTargetAction(o,action,a,E)&&JSON.stringify(sourceTarget)!==JSON.stringify(policy.describeTargetMove(o,a,E))):[];
     const general=study.length<6&&!study.some(x=>x.root.turnNumber===o.turnNumber)&&['play_item','play_supporter','attach_energy','evolve','bench_basic','retreat'].includes(action?.type);
     const typed=sourceTarget?.[0]===2?targets.filter(a=>a.target===action.target&&policy.describeTargetMove(o,a,E)?.[3]>sourceTarget[3]):[];
     const choices=typed.length?typed:targets.length?targets:general?menu.filter(a=>a!==action&&['play_item','play_supporter','attach_energy','evolve','bench_basic'].includes(a.type)):[];
     const alternative=choices.length?E.chooseStrategicCandidate({...q,legalActions:choices},false):null;
     if(alternative&&choices.includes(alternative)){
       const root=port.getSnapshot();delete root.referenceRngState;
       const targetPair=targets.length?[sourceTarget,policy.describeTargetMove(o,alternative,E)]:null;
       (targetPair?captureBucket:study).push({root,actor,seq:steps,before:action,after:alternative,profiles:[policy.describeMove(o,action,receipt?.strategy?.plan,E),policy.describeMove(o,alternative,receipt?.strategy?.plan,E)],targetPair,rules:['selfplay_counterfactual']});
     }
   }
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
  if(qualitySample)qualityCaptures.push(qualitySample);
  if(sample)decisions.push({...sample,after:{players:game.players.map(p=>({id:p.id,prizes:p.prizes}))}});
 }
 assert.equal(game.status,'finished');
 if(training)return summarize({matchId:'offline-pro-'+seed,regulation:'H/I/J',engineVersion,aiVersion:'pro:'+engineVersion,decisions,winner:game.winner},E);
 const actionQuality=qualityAudit&&mode==='pro'?await auditChangedActions(E,qualityCaptures,changes):undefined;
 if(counterfactualTraining){const captured=[...targetStudy,...energyStudy,...study.slice(0,6-targetStudy.length-energyStudy.length)].sort((a,b)=>a.seq-b.seq);const review=await auditChangedActions(E,captured,captured.length);return {seed,seat,mode,decks:decks.map(fingerprint),steps,result:game.winner==null?'D':game.winner===seat?'W':'L',review,profiles:captured.map(s=>({seq:s.seq,from:s.profiles[0],to:s.profiles[1],...(s.targetPair?{targetFrom:s.targetPair[0],targetTo:s.targetPair[1]}:{})}))};}
 return {seed,seat,mode,decks:decks.map(fingerprint),result:game.winner==null?'D':game.winner===seat?'W':'L',
  steps,changes,timeouts,otherTimeouts,ms,otherMs,totalMs,otherTotal,illegal:0,ruleStats,learningReasonCounts,...(actionQuality?{actionQuality}:{})};
}
// Per-rule attribution for one decision where the candidate model
// displaced the public incumbent action (fullPick !== base). A rule
// is credited with firing when the candidate reduced to that single
// rule reproduces the candidate's pick on its own; if no single rule
// does, the change is credited to the 'joint' pseudo-key rather than
// guessed at. 'changed' follows play()'s own accounting (the pick
// survived the decision budget and differs from the incumbent
// model's pick); a firing decision that timed out is counted under
// firedTimeouts instead, since its pick was discarded. `pick` is
// play()'s bound proChoice caller, injected so this stays testable
// without a live engine.
export function attributeRuleChanges(pick,base,fullPick,prevPick,candidate,timedOut){
 const out=new Map();
 if(!candidate||!Array.isArray(candidate.rules)||fullPick===base)return out;
 const changed=!timedOut&&fullPick!==prevPick;
 const credit=k=>{
  const v=out.get(k)||{fired:0,changed:0,firedTimeouts:0};
  v.fired++;if(changed)v.changed++;if(timedOut)v.firedTimeouts++;
  out.set(k,v);
 };
 let credited=false;
 for(const rule of candidate.rules){
  let single=null;
  try{single=pick({...candidate,rules:[rule]});}catch{continue;}
  if(single===fullPick){credit(ruleKey(rule));credited=true;}
 }
 if(!credited)credit('joint');
 return out;
}
export const trainingIds=allTrain.map(fingerprint);
export const onlineKey=hash('online:'+E.onlineBattle.ENGINE_CONTRACT+':'+E.onlineBattle.catalogDigest());
