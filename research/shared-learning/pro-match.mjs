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
import {validateTrial} from '../../ui/human-exact-review.mjs';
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
export async function play({seed,seat='ai',mode='pro',candidate=null,previous=null,training=false,matchup=0,deckPair=null,decisionAudit=null,decisionLimit=0,verifyQuality=false,discoverLimit=0}){
 let n=seed;
 const decks=deckPair??(training?train:matchup?[a,a]:[a,b]);
 if(deckPair)assert(deckPair.length===2&&deckPair.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
 if(decisionLimit)assert(decisionAudit&&!training);
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
 assert(created.ok);
 let game=created.game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const spent=new Map(),plans=new Map(),decisions=[],ms=[],otherMs=[],totalMs=[],otherTotal=[];
 const ruleStats={};
 const discoveries=[],discoveredTypes=new Set();
 assert(Number.isInteger(discoverLimit)&&discoverLimit>=0&&discoverLimit<=4);
 const quality={version:1,deck:fingerprint(decks[seat==='you'?(seed>>1)&1:1-((seed>>1)&1)]),improved:0,regressed:0,equal:0,unknown:0,reasons:{},trials:[]};
 let steps=0,changes=0,timeouts=0,otherTimeouts=0,audited=0;
 while(game.status==='active'){
  assert(++steps<=600,'turn loop');
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat,key=game.turnNumber+actor;
  let sample,audit,qualityRoot,discoveryRoot;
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
    const originalReceipt=receipt;
    const pick=model=>model?policy.proChoice(q,action,receipt,model,E):action;
    const old=pick(previous),choice=trial?pick(candidate):old;
    timedOut=performance.now()-t>=budget;
    if(!timedOut&&choice!==old){
     changes++;
     if(trial&&verifyQuality)qualityRoot={root:port.getSnapshot(),actor,before:old,after:choice,
      fromProfile:policy.describeMove(o,old,receipt?.strategy?.plan,E),toProfile:policy.describeMove(o,choice,receipt?.strategy?.plan,E),purposePair:policy.experiencePair(o,old,choice,E)};
    }
    // A candidate that never matches a new deck must not mean the next
    // learning round has zero material. Select a bounded, diverse sample
    // of actual unchanged decisions for off-clock challenger analysis.
    if(trial&&!timedOut&&choice===old&&discoverLimit>discoveredTypes.size&&
     !discoveredTypes.has(old.type)&&['attach_energy','evolve','bench_basic','use_ability','play_item','play_supporter','play_stadium','attach_tool','attack_turn','end_turn'].includes(old.type)&&
     !receipt.privateEvaluated&&!receipt.interruptedBy&&!receipt.fallbackReason&&
     !['public_terminal_win','public_next_turn_loss_avoidance','safe_legal_action'].includes(receipt.reason)&&menu.length>1){
     discoveredTypes.add(old.type);discoveryRoot={root:port.getSnapshot(),actor,before:old,receipt,menu};
    }
    if(trial&&candidate&&choice!==action)
     for(const [k,v] of attributeRuleChanges(pick,action,choice,old,candidate,timedOut)){
      const cur=ruleStats[k]||(ruleStats[k]={fired:0,changed:0,firedTimeouts:0});
      cur.fired+=v.fired;cur.changed+=v.changed;cur.firedTimeouts+=v.firedTimeouts;
     }
    if(!timedOut&&choice!==action)receipt={reason:'validated_experience',displaced:action.type};
    if(decisionAudit&&trial){
     const screened=candidate?.schema==='local-purpose-v1'?policy.screenLocalExperience(q,old,originalReceipt,candidate,E):null;
     audit={before:old,proposed:choice,after:timedOut?latest:choice,timedOut,receipt:originalReceipt,root:port.getSnapshot(),actor,
      screen:screened?.reason??null,blockedProposal:screened?.blockedProposal??null,strategic:screened?.strategic??null};
    }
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
  // Evaluate only actual changed decisions, after the timed production choice
  // and successful dispatch. Both branches start at the exact same root,
  // use the same two artificial RNG scenarios and the same continuation AI.
  // This is pairwise evidence, not a claim of optimal play.
  if(qualityRoot){
   let verdict;
   try{verdict=await validateTrial(E,{beforeState:qualityRoot.root,playerId:qualityRoot.actor,liveCoins:true},
     {changed:true,before:qualityRoot.before,after:qualityRoot.after},{maxSteps:36});}
   catch{verdict={status:'unknown',outcomes:[{error:'comparison_failed'}]};}
   const status=['improved','regressed','equal','unknown'].includes(verdict.status)?verdict.status:'unknown';
   quality[status]++;
   quality.trials.push({turn:qualityRoot.root.turnNumber,from:qualityRoot.before.type,to:qualityRoot.after.type,status,fromProfile:qualityRoot.fromProfile,toProfile:qualityRoot.toProfile,purposePair:qualityRoot.purposePair,
    outcomes:(verdict.outcomes??[]).map(x=>x.error?{error:x.error}:{direction:x.direction,reasons:x.reasons,changes:x.changes??[]})});
   for(const reason of new Set((verdict.outcomes??[]).flatMap(x=>x.error?[x.error]:x.reasons??[])))quality.reasons[reason]=(quality.reasons[reason]??0)+1;
  }
  if(discoveryRoot){
   const record=await discoverNaturalAlternative(E,discoveryRoot);
   if(record)discoveries.push(record);
  }
  if(audit){audited++;await decisionAudit(audit);if(decisionLimit&&audited>=decisionLimit)break;}
 }
 if(!decisionLimit)assert.equal(game.status,'finished');
 if(training)return summarize({matchId:'offline-pro-'+seed,regulation:'H/I/J',engineVersion,aiVersion:'pro:'+engineVersion,decisions,winner:game.winner},E);
 return {seed,seat,mode,decks:decks.map(fingerprint),result:game.status!=='finished'?'partial':game.winner==null?'D':game.winner===seat?'W':'L',audited,
  steps,changes,timeouts,otherTimeouts,ms,otherMs,totalMs,otherTotal,illegal:0,ruleStats,...(verifyQuality?{quality}: {}),...(discoverLimit?{discoveries,discoverySampled:discoveredTypes.size}:{})};
}
// Bounded discovery is separate from candidate validation. An unchanged
// move is still a real decision that can have a superior legal alternative.
// Use the existing common rankers (not arbitrary card names) as proposers,
// compare the old actual action and challenger on the same two branches.
export async function discoverNaturalAlternative(E,{root,actor,before,receipt,menu}){
 try{
  const q=E.getAIPolicyOptions(root,actor);
  if(q.truncated||!policy.safeObservation(q.observation,actor))return null;
  const key=JSON.stringify(before),base=q.legalActions.find(a=>JSON.stringify(a)===key);
  if(!base)return null;
  const gate=E.publicTerminalSafety(q.observation,actor,q.legalActions,{expired:()=>false});
  if(gate.win||!gate.actions.includes(base))return null;
  const remaining=gate.actions.filter(a=>a!==base&&(!Array.isArray(menu)||menu.some(x=>JSON.stringify(x)===JSON.stringify(a))));
  if(!remaining.length)return null;
  const choices=[E.chooseStrategicCandidate(q,false),E.chooseTacticalCandidate(q),
   E.chooseStrategicCandidate({...q,legalActions:remaining},false)];
  for(const proposed of choices){
   const a=remaining.find(x=>JSON.stringify(x)===JSON.stringify(proposed));
   if(!a||!policy.strategicLearningGuard(q,base,a,receipt,E).allow)continue;
   const purposePair=policy.experiencePair(q.observation,base,a,E);
   if(!purposePair)continue;
   const v=await validateTrial(E,{beforeState:root,playerId:actor,liveCoins:true},{changed:true,before:base,after:a},{maxSteps:36});
   return {turn:root.turnNumber,from:base.type,to:a.type,purposePair,status:v.status,
    outcomes:(v.outcomes??[]).map(x=>x.error?{error:x.error}:{direction:x.direction,reasons:x.reasons,changes:x.changes??[]})};
  }
  return null;
 }catch{return null;}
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
export const validationIds=[a,b].map(fingerprint);
export const trainingDecks=train;
export const validationDecks=[a,b];
export const onlineKey=hash('online:'+E.onlineBattle.ENGINE_CONTRACT+':'+E.onlineBattle.catalogDigest());
