// Offline-only. The incumbent is the real teacher/private path in pro-match,
// not an injected action. A learned proposal is evaluated on the immutable
// same root, after the actual chosen action. No rule is registered or approved.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {play,compat} from './pro-match.mjs';
import {qualifiedPurposeModel,modelDigest} from './human-purpose-qualification.mjs';
import {makePurposeModel,validateTrial,reviewPosition,replayPolicyOptions} from '../../ui/human-exact-review.mjs';
import {validProModel,STRATEGIC_LEARNING_VERSION} from '../../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))];
const trainIndex=Number(process.env.TRAIN_INDEX??0),file=process.argv[2];
const {reports}=JSON.parse(fs.readFileSync(file));
const model=makePurposeModel(reports);
if(process.env.TRIAL_RULE_INDEX!==undefined)model.rules=[model.rules[Number(process.env.TRIAL_RULE_INDEX)]];
assert(model.rules.every(Boolean));
assert(model.rules.length>0,'natural observations must yield local hypotheses');
assert(!validProModel(model,{}),'local hypothesis must never pass shared approval');
console.log('MODEL',JSON.stringify(model));
const blocked={},qualification=[];
const capture=process.env.LOCAL_AUDIT_PATH;
if(capture){
 const target=path.resolve(capture);
 assert(!target.startsWith(process.cwd()+path.sep)&&target!==process.cwd(),'keep exact synthetic roots outside repository');
 fs.writeFileSync(target,'',{flag:'wx',mode:0o600});
}
let screened=0,proposed=0,changed=0,improved=0,regressed=0,unknown=0,equal=0,illegal=0,fullGood=0,timeout=0;
const seeds=(process.env.TRIAL_SEEDS??'19173,22019').split(',').map(Number),limit=Number(process.env.TRIAL_LIMIT??24);
for(const seed of seeds){
 const start={changed,improved,fullGood,regressed,unknown,illegal,timeout};
 const r=await play({seed,seat:'you',deckPair:decks[1-trainIndex],candidate:model,decisionLimit:limit,decisionAudit:async a=>{
  if(capture)fs.appendFileSync(capture,JSON.stringify({seed,...a})+"\n");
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
 qualification.push({digest:modelDigest(model),engineVersion:compat.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,heldout:true,completed:r.result!=='partial',match:String(seed),deck:r.decks[(seed>>1)&1],...Object.fromEntries(Object.entries(start).map(([k,v])=>[k,({changed,improved,fullGood,regressed,unknown,illegal,timeout})[k]-v]))});
 console.log('MATCH',JSON.stringify({seed,result:r.result,steps:r.steps,audited:r.audited,actualChanges:r.changes,timeouts:r.timeouts,illegal:r.illegal}));
}
const pinned=qualifiedPurposeModel(model,qualification,compat.engineVersion);
console.log('QUALIFICATION',JSON.stringify({evidence:qualification,eligible:!!pinned}));
console.log('RESULT',JSON.stringify({trainIndex,heldout:1-trainIndex,seeds,screened,proposed,changed,improved,fullGood,regressed,unknown,equal,illegal,timeout,blocked,qualifiedForResearchNextMatch:!!pinned,adopted:0}));
assert.equal(illegal,0);
if(process.env.NEXT_TRIAL_SEED!==undefined){
 const seed=Number(process.env.NEXT_TRIAL_SEED);
 assert(Number.isSafeInteger(seed)&&!seeds.includes(seed),'next game must use a fresh seed');
 const r=await play({seed,seat:'you',deckPair:decks[1-trainIndex],candidate:pinned});
 console.log('NEXT_MATCH',JSON.stringify({seed,qualified:!!pinned,changes:r.changes,illegal:r.illegal,result:r.result}));
 if(!pinned)assert.equal(r.changes,0);
}
