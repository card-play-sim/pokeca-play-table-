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
import {validateTrial,resolveReplayAction} from '../../ui/human-exact-review.mjs';
import {reviewRecordedMovePair,reviewRecordedMoveChunk,exactMovePlan} from '../../ui/archive-tactical-evidence.mjs';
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
export async function play({seed,seat='ai',mode='pro',candidate=null,previous=null,training=false,matchup=0,trainingExact=false,exactSampleLimit=8,onProgress=null,approvedRuntime=null,runtimeSession=null}){
 let n=seed;
 const decks=training?train:matchup?[a,a]:[a,b];
 if(approvedRuntime){assert(runtimeSession);globalThis.Pokeca=E;assert(approvedRuntime.begin(runtimeSession));}
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
 assert(created.ok);
 let game=created.game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const spent=new Map(),plans=new Map(),decisions=[],ms=[],otherMs=[],totalMs=[],otherTotal=[];
 const ruleStats={},changedRoots=[],exactRoots=[],exactKinds=new Set();
 let steps=0,changes=0,timeouts=0,otherTimeouts=0;
 while(game.status==='active'){
  assert(++steps<=600,'turn loop');
  if(steps%20===0)onProgress?.({phase:'play',seed,steps});
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat,key=game.turnNumber+actor;
  let sample,exactRoot;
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
    const old=pick(previous),choice=trial?(approvedRuntime?approvedRuntime.choose(runtimeSession,q,action,receipt):pick(candidate)):old;
    timedOut=performance.now()-t>=budget;
    if(trial&&!timedOut&&choice!==old){
     changes++;
     // Local only: replay the precise decision, not a similar position.
     // Do not include these roots, menus or private cards in our report.
     changedRoots.push({root,actor,before:old,after:choice});
    }
    if(trial&&candidate&&choice!==action)
     for(const [k,v] of attributeRuleChanges(pick,action,choice,old,candidate,timedOut)){
      const cur=ruleStats[k]||(ruleStats[k]={fired:0,changed:0,firedTimeouts:0});
      cur.fired+=v.fired;cur.changed+=v.changed;cur.firedTimeouts+=v.firedTimeouts;
     }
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
   if(trainingExact&&sample&&menu.length>1&&(trainingExact==='full'||exactKinds.size<exactSampleLimit&&!exactKinds.has(action.type))&&['attach_energy','evolve','bench_basic','play_item','play_supporter','play_stadium','attach_tool','use_ability'].includes(action.type)){
    exactKinds.add(action.type);exactRoot=port.getSnapshot();
   }
   return action;
  });
  assert(r.ok,JSON.stringify(r.errors));
  if(sample)decisions.push({...sample,after:{players:game.players.map(p=>({id:p.id,prizes:p.prizes}))}});
  if(exactRoot)exactRoots.push({root:exactRoot,actor,selected:sample.selected,afterState:port.getSnapshot()});
 }
 assert.equal(game.status,'finished');
 if(training){
  onProgress?.({phase:'summarize',seed,steps});
  const payload=await summarize({matchId:'offline-pro-'+seed,regulation:'H/I/J',engineVersion,aiVersion:'pro:'+engineVersion,decisions,winner:game.winner},trainingExact?null:E);
  if(!trainingExact)return payload;
  const pairs=[],badPairs=new Set(),counts={};
  const roots=trainingExact==='full'?exactMovePlan(exactRoots.map(f=>({beforeState:f.root,playerId:f.actor,action:f.selected})),{limit:exactSampleLimit}).indices.map(i=>exactRoots[i]):exactRoots;
  for(const f of roots){
   onProgress?.({phase:'exact',seed,action:f.selected.type,turn:f.root.turnNumber});
   const action=await resolveReplayAction(E,f.root,f.actor,f.selected);
   if(!action)continue;
   const step={beforeState:f.root,afterState:f.afterState,playerId:f.actor,action,result:{ok:true},legality:'LEGAL'};
   let r;
   if(trainingExact==='full'){
    let previous=null;const measured=[];let chunk;
    do{
     chunk=await reviewRecordedMoveChunk(E,step,{maxSteps:60,maxAlternatives:2,previous});
     previous=chunk.progress;measured.push(...chunk.pairs);
     onProgress?.({phase:'exact_chunk',seed,action:f.selected.type,turn:f.root.turnNumber,compared:chunk.compared,total:chunk.total,badWitnesses:measured.filter(x=>x.incumbentBad).length});
    }while(!chunk.complete);
    const sorted=measured.sort((a,b)=>Number(b.incumbentBad)-Number(a.incumbentBad));
    r={pairs:sorted.map(x=>x.pair),bad:sorted.filter(x=>x.incumbentBad).map(x=>JSON.stringify(x.pair.slice(0,2))),counts:{...chunk.counts,measuredAlternatives:chunk.compared,badWitnesses:sorted.filter(x=>x.incumbentBad).length},reason:chunk.reason};
   }else r=await reviewRecordedMovePair(E,step,{maxSteps:60});
   for(const [k,v] of Object.entries(r.counts??{}))counts[k]=(counts[k]||0)+v;
   if(r.reason)counts[r.reason]=(counts[r.reason]||0)+1;
   for(const k of r.bad??[])badPairs.add(k);
   for(const pair of r.pairs??[])if(pairs.length<32&&!pairs.some(p=>JSON.stringify(p.slice(0,2))===JSON.stringify(pair.slice(0,2)))&&JSON.stringify([...pairs,pair]).length<3800)pairs.push(pair);
  }
  return {payload,exact:{version:1,matchId:payload.matchId,pairs,bad:pairs.flatMap((p,i)=>badPairs.has(JSON.stringify(p.slice(0,2)))?[i]:[])},sampled:roots.length,counts};
 }
 const quality=[];
 for(const f of changedRoots){
  try{
   const reviewed=await validateTrial(E,{beforeState:f.root,playerId:f.actor,liveCoins:true},{before:f.before,after:f.after,changed:true},{maxSteps:60});
   quality.push({status:reviewed.status,from:f.before.type,to:f.after.type,
    outcomes:reviewed.outcomes.map(x=>x.error?{error:x.error}:{direction:x.direction,reasons:x.reasons,changes:x.changes??[],strategy:x.strategy??null})});
  }catch{quality.push({status:'unknown',from:f.before.type,to:f.after.type,outcomes:[{error:'comparison_failed'}]});}
 }
 assert.equal(quality.length,changes);
 const appliedVersion=approvedRuntime?.version(runtimeSession)??null;
 approvedRuntime?.finish(runtimeSession);
 return {appliedVersion,seed,seat,mode,decks:decks.map(fingerprint),result:game.winner==null?'D':game.winner===seat?'W':'L',
  steps,changes,timeouts,otherTimeouts,ms,otherMs,totalMs,otherTotal,illegal:0,ruleStats,quality,trialDeck:fingerprint(decks[((seed>>1)&1)^(seat==='ai'?1:0)])};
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
export const trainingIds=train.map(fingerprint);
export const onlineKey=hash('online:'+E.onlineBattle.ENGINE_CONTRACT+':'+E.onlineBattle.catalogDigest());
