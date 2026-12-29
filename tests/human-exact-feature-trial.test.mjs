// Two independent tournament-deck setup seeds train on a wrongly placed
// attachment; a later seed is never included in the candidate's votes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewPosition,makeTrialModel,makeTrialEvidence,trialChoice,validateTrial} from '../ui/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
import {strategicLearningGuard} from '../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c.id??c.cardId;
function make(seed0){
 let seed=seed0,g=E.createReferenceValidationMatch({decks},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
 for(const p of g.players){
  p.deck.push(...p.hand,...[p.active,...p.bench].filter(Boolean));p.hand=[];p.bench=[];p.active=null;
  const take=test=>{const i=p.deck.findIndex(test);if(i>=0)return p.deck.splice(i,1)[0];const j=p.prizeCards.findIndex(test);assert(j>=0);const old=p.prizeCards[j],r=p.deck.pop();p.prizeCards[j]=r;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(x=>x===id(old)?id(r):x);return old;};
  const card=()=>{const c=take(c=>c.name===(p.id==='you'?'ケロマツ':'Nのゾロア'));return {...c,enteredTurn:0,damage:0,energyCards:[],energies:[]};};
  const energy=()=>take(c=>c.kind==='energy'&&!c.isSpecial);
  p.active=card();if(p.id==='you'){p.bench=[card()];p.active.energyCards=[energy()];p.hand=[energy()];}
  // Same public test conditions; hidden deck contents/order remain seed-specific.
  p.deck.unshift(energy());
 }
 g.turnNumber=5;g.turnPlayer='you';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;g.manualPrizeSelection=false;
 return g;
}
function dispatch(root,action){
 let g=copy(root);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok);const r=port.dispatch('you',copy(action));assert(r.ok);return g;
}
async function review(root){
 const q=E.getLegalActions(root,'you').actions;
 const selected=q.find(a=>a.type==='attach_energy'&&a.target===0);
 const correct=q.find(a=>a.type==='attach_energy'&&a.target==='active');
 assert(selected&&correct);
 const after=dispatch(root,selected),good=dispatch(root,correct);
 assert(!E.getLegalActions(after,'you').actions.some(a=>a.type==='attack_turn'));
 assert(E.getLegalActions(good,'you').actions.some(a=>a.type==='attack_turn'));
 const step={sequence:1,playerId:'you',beforeState:root,afterState:after,action:selected,result:{ok:true},legality:'LEGAL'};
 let p,previous=null;do{p=await reviewPosition(E,step,{maxSteps:36,maxAlternatives:1,previous});previous=p.progress?JSON.parse(JSON.stringify(p.progress)):null;}while(!p.complete);
 const one=await reviewPosition(E,step,{maxSteps:36,maxAlternatives:100});
 const {rows:_,...all}=one,{rows:__,...chunked}=p;
 assert.deepEqual(all,chunked,'chunked comparison must equal uninterrupted comparison');
 return {p,step,correct};
}
const reports=[];
for(const seed of [3631,8173]){
 const {p}=await review(make(seed));console.log('TRAIN',JSON.stringify({seed,status:p.status,counts:p.counts,featurePairs:p.featurePairs,reasons:p.reasons}));
 reports.push({matchId:'fixture-'+seed,positions:[p]});
}
const {model,pairs:verifiedPairs}=makeTrialEvidence(reports,compat);
const {p,step,correct}=await review(make(9107));const q=E.getAIPolicyOptions(step.beforeState,'you'),base=E.chooseStrategicCandidate(q,false);
const result=model?await validateTrial(E,step,trialChoice(E,q,base,{strategy:E.getStrategicDecisionReceipt(base)},model),{maxSteps:36}):{changed:false,status:'no_candidate',after:base};
assert(q.legalActions.includes(result.after)||JSON.stringify(result.after)===JSON.stringify(base));
// Positive end-to-end control: deliberately feed the independently labelled
// wrong attachment as the proposed baseline on the untouched later seed.
// This is NOT a natural AI error and is reported separately.
const injected=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(step.action));
assert(injected);
// The ultimate evolution's route is already funded on the active Basic,
// yet one more Energy unlocks an attack now. Do not confuse the two.
// The precise pair still has to pass the independent continuation below.
const activeOption=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(correct));
const guard=strategicLearningGuard(q,injected,activeOption,{},E);
assert(guard.allow&&guard.to.immediateAttack&&guard.to.route.progress===0,'current attack completion must be distinguished from the future main route');
const corrected=await validateTrial(E,step,trialChoice(E,q,injected,{},model,verifiedPairs),{maxSteps:36});
assert(corrected.changed&&corrected.status==='improved','verified later-seed bad proposal must be corrected');
assert.deepEqual(corrected.after,correct);
console.log(JSON.stringify({injectedBadProposal:1,corrected:1,actualNaturalAiChange:false,verifiedContinuation:corrected.status}));
console.log(JSON.stringify({trainingMatches:reports.length,holdout:1,holdoutLabel:p.status,candidates:model?.rules.length??0,changed:Number(result.changed),improved:Number(result.status==='improved'),regressed:Number(result.status==='regressed'),status:result.status,baselineCorrect:JSON.stringify(base)===JSON.stringify(correct),afterCorrect:JSON.stringify(result.after)===JSON.stringify(correct)}));
// Fresh tournament matches, fixed seeds and both deck pairs. The model is
// frozen before these games; compare its actual chosen action and dispatch
// both branches through the next turn on the immutable pre-action state.
assert(model?.rules.length>0,'verified feature pairs must reach common candidate generation');
assert.equal(makeTrialModel([reports[0]],compat),null,'one match cannot vote twice');
const pairs=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,decks];
let screened=0,changed=0,improved=0,regressed=0,unknown=0,equal=0,illegal=0,blocked=0,guardedChanged=0,guardedImproved=0,guardedRegressed=0;
for(const [i,pair] of pairs.entries())for(const seed0 of [19173,22019]){
 let seed=seed0,g=E.createReferenceValidationMatch({decks:pair},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:i}).game;
 g.manualPrizeSelection=false;const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok);
 let count=0;
 while(g.status==='active'&&count<15){
  const who=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  const q=E.getAIPolicyOptions(g,who),base=E.chooseStrategicCandidate(q,false);
  if(who==='you'){
   count++;screened++;
   const trial=trialChoice(E,q,base,{strategy:E.getStrategicDecisionReceipt(base)},model);
   const guarded=trialChoice(E,q,base,{strategy:E.getStrategicDecisionReceipt(base)},model,verifiedPairs);
   if(!q.legalActions.includes(trial.after)||!q.legalActions.includes(guarded.after))illegal++;
   if(trial.changed&&!guarded.changed)blocked++;
   if(guarded.changed)guardedChanged++;
   if(trial.changed){
    changed++;
    const result=await validateTrial(E,{beforeState:copy(g),playerId:who},trial,{maxSteps:36});
    if(guarded.changed&&result.status==='improved')guardedImproved++;if(guarded.changed&&result.status==='regressed')guardedRegressed++;
    if(result.status==='improved')improved++;else if(result.status==='regressed')regressed++;else if(result.status==='equal')equal++;else unknown++;
    console.log('SHADOW',JSON.stringify({deckPair:i,seed:seed0,turn:g.turnNumber,before:base.type,after:trial.after.type,status:result.status,outcomes:result.outcomes}));
   }
  }
  const r=await E.chooseAndDispatch(port,who,x=>E.chooseStrategicCandidate(x,false));assert(r.ok);
 }
}
console.log(JSON.stringify({screened,changed,improved,regressed,equal,unknown,illegal,verifiedPairs:verifiedPairs.length,blocked,guardedChanged,guardedImproved,guardedRegressed}));
assert.equal(illegal,0);assert.equal(guardedRegressed,0,'guarded local model must not regress fixed holdout');
