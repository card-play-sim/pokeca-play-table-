// Fast natural-log projection + purpose ranking regression. The learned
// label here is a controlled fixture; natural improvement is measured
// separately by research/shared-learning/human-purpose-trial.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {replayPolicyOptions,makePurposeModel} from '../research/shared-learning/human-exact-review.mjs';
import {describeExperience,experiencePair,screenLocalExperience,validProModel} from '../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
let seed=730011,g=E.createReferenceValidationMatch({decks},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
g.manualPrizeSelection=false;
const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
let count=0;
for(let n=0;n<160&&g.status==='active'&&count<10;n++){
 const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
 assert((await E.chooseAndDispatch(port,actor,q=>E.chooseStrategicCandidate(q,false))).ok);
 if(actor==='you')count++;
}
const rows=port.getResearchLog().steps,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
let matched=0,ranked=0,strategicVeto=0;
for(const seq of [14,15,16]){
 const step=rows[seq-1];assert.equal(step.sequence,seq);
 const r=await replayPolicyOptions(E,step.beforeState,step.playerId);
 const q={observation:r.observation,legalActions:r.legalActions};
 const original=r.legalActions[r.representatives.findIndex(a=>eq(a,step.action))];
 assert(original,'logged raw action must map to the real AI representative');
 if(['use_ability','play_item'].includes(step.action.type)){
  assert(!eq(original,step.action),'concealed selection must not leak into public action');
  matched++;
 }
 if(seq===15)continue;
 const alt=q.legalActions.find(a=>{
  const f=describeExperience(q.observation,a,E)?.move;
  return f&&f[0]==='attach_energy'&&f[2]===2&&f[3]==='bench'&&f[4]==='one';
 });
 assert(alt);
 const pair=experiencePair(q.observation,original,alt,E);assert(pair);
 const model=makePurposeModel([{matchId:'controlled',positions:[{complete:true,status:'bad',purposePairs:[pair]}]}]);
 assert(!validProModel(model,{}));
 const v=screenLocalExperience(q,original,{reason:'public_strategy'},model,E);
 assert(q.legalActions.includes(v.after));
 if(seq===14){
  // Former controlled hypothesis displaced a legal main-axis evolution
  // with a weaker bench attachment. Preserve the projected candidate,
  // but now require the new shared safety screen to reject the override.
  assert.equal(v.after,original);assert.equal(v.reason,'strategic_route_displaced');
  assert.equal(v.blockedProposal.type,'attach_energy');assert.equal(v.strategic.from.role,'primary');
  assert(v.strategic.from.prize.potential>v.strategic.to.prize.potential);strategicVeto++;
 }else{
  assert.equal(v.after.type,'attach_energy');assert.notEqual(v.after,original);
  assert(['ranked_typed_energy_destination','unique_purpose_match','equivalent_basic_energy'].includes(v.reason));ranked++;
 }
 assert.equal(screenLocalExperience(q,original,{privateEvaluated:true},model,E).after,original);
}
assert.equal(matched,2);assert.equal(ranked,1);assert.equal(strategicVeto,1);
console.log(JSON.stringify({projectedConcealedActions:matched,typedRankedControlled:ranked,strategicVeto,privateGuard:true,approved:false}));
