// Offline-only. The incumbent is the real teacher/private path in pro-match,
// not an injected action. A learned proposal is evaluated on the immutable
// same root, after the actual chosen action. No rule is registered or approved.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {play} from './pro-match.mjs';
import {makePurposeModel,validateTrial,reviewPosition,replayPolicyOptions} from '../../ui/human-exact-review.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))];
const trainIndex=Number(process.env.TRAIN_INDEX??0),file=process.argv[2];
const {reports}=JSON.parse(fs.readFileSync(file));
const model=makePurposeModel(reports);
assert(model.rules.length>0,'natural observations must yield local hypotheses');
assert(!validProModel(model,{}),'local hypothesis must never pass shared approval');
console.log('MODEL',JSON.stringify(model));
const blocked={};
let screened=0,proposed=0,changed=0,improved=0,regressed=0,unknown=0,equal=0,illegal=0,fullGood=0,timeout=0;
const seeds=(process.env.TRIAL_SEEDS??'19173,22019').split(',').map(Number),limit=Number(process.env.TRIAL_LIMIT??24);
for(const seed of seeds){
 const r=await play({seed,seat:'you',deckPair:decks[1-trainIndex],candidate:model,decisionLimit:limit,decisionAudit:async a=>{
  screened++;if(a.screen)blocked[a.screen]=(blocked[a.screen]??0)+1;if(a.timedOut)timeout++;
  if(a.proposed!==a.before)proposed++;
  if(a.timedOut||a.after===a.before)return;
  changed++;
  const q=E.getAIPolicyOptions(a.root,a.actor);
  if(!q.legalActions.some(x=>JSON.stringify(x)===JSON.stringify(a.after))){illegal++;return;}
  const step={beforeState:a.root,playerId:a.actor};
  const v=await validateTrial(E,step,{changed:true,before:a.before,after:a.after},{maxSteps:36});
  if(v.status==='improved')improved++;else if(v.status==='regressed')regressed++;else if(v.status==='equal')equal++;else unknown++;
  // Stronger label: candidate wins against all other legal actions (no
  // unresolved tradeoff) in addition to improving against the incumbent.
  if(v.status==='improved'){
   const replay=await replayPolicyOptions(E,a.root,a.actor),idx=replay.legalActions.findIndex(x=>JSON.stringify(x)===JSON.stringify(a.after)),action=replay.representatives[idx];
   let g=JSON.parse(JSON.stringify(a.root));const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
   if(action&&port.loadGame(g).ok&&port.dispatch(a.actor,action).ok){
    let p,prev=null;do{p=await reviewPosition(E,{sequence:1,beforeState:a.root,afterState:g,playerId:a.actor,action,legality:'LEGAL',result:{ok:true}},{maxSteps:36,maxAlternatives:4,previous:prev});prev=p.progress;}while(!p.complete);
    if(p.status==='good')fullGood++;
    console.log('FULL_LABEL',JSON.stringify({seed,turn:a.root.turnNumber,status:p.status,compared:p.compared}));
   }
  }
  console.log('CHANGE',JSON.stringify({seed,turn:a.root.turnNumber,before:a.before.type,after:a.after.type,outcome:v.status,reasons:v.outcomes}));
 }});
 console.log('MATCH',JSON.stringify({seed,result:r.result,steps:r.steps,audited:r.audited,actualChanges:r.changes,timeouts:r.timeouts,illegal:r.illegal}));
}
console.log('RESULT',JSON.stringify({trainIndex,heldout:1-trainIndex,seeds,screened,proposed,changed,improved,fullGood,regressed,unknown,equal,illegal,timeout,blocked,adopted:0}));
assert.equal(illegal,0);
