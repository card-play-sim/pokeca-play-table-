// Natural Pro decisions on real tournament fixtures. No live user roots,
// no server, no approval. Pairwise labels are explicitly not all-menu labels.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {play,compat} from './pro-match.mjs';
import {qualifiedPurposeModel,modelDigest} from './human-purpose-qualification.mjs';
import {validateTrial,replayPolicyOptions,reviewPosition} from '../../ui/human-exact-review.mjs';
import {validProModel,STRATEGIC_LEARNING_VERSION} from '../../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const pairs=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))];
const pair=Number(process.env.TEST_PAIR??0),seeds=(process.env.TRIAL_SEEDS??'91231,91232').split(',').map(Number),limit=Number(process.env.TRIAL_LIMIT??36);
// The same hypothesis previously generated from the other tournament pair.
// Pair-0 test uses the captured 55721 hand-attachment feature; pair-1 uses
// the original training feature generated on pair 0. Never train on this run.
const model={schema:'local-purpose-v1',rules:[{from:['attach_energy','energy',pair===0?3:1,'bench','more','none'],to:['attach_energy','energy',pair===0?3:2,'bench','one','none'],context:['even',0,0],support:1,generalize:'energy_deficit'}]};
assert(!validProModel(model,{}));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const empty=()=>({improved:0,regressed:0,unknown:0,equal:0});
const total={screened:0,changed:0,illegal:0,timeout:0,fullGood:0,actual:empty(),blocked:empty(),baseline:empty(),sampleTypes:{},guardReasons:{}};
const evidence=[];
async function compare(a,before,after){
 const q=E.getAIPolicyOptions(a.root,a.actor);
 if(!q.legalActions.some(x=>same(x,before))||!q.legalActions.some(x=>same(x,after))){total.illegal++;return {status:'unknown',outcomes:[{error:'public_menu_missing'}]};}
 return validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before,after},{maxSteps:36});
}
async function fullGood(a){
 const r=await replayPolicyOptions(E,a.root,a.actor),i=r.legalActions.findIndex(x=>same(x,a.after)),action=r.representatives[i];let g=JSON.parse(JSON.stringify(a.root));
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 if(!action||!port.loadGame(g).ok||!port.dispatch(a.actor,action).ok)return false;
 let p,previous=null;do{p=await reviewPosition(E,{sequence:1,beforeState:a.root,afterState:g,playerId:a.actor,action,result:{ok:true},legality:'LEGAL'},{maxSteps:36,maxAlternatives:4,previous});previous=p.progress;}while(!p.complete);
 return p.status==='good';
}
for(const seed of seeds){
 const seen={},start=structuredClone(total);
 const r=await play({seed,seat:'you',deckPair:pairs[pair],candidate:model,decisionLimit:limit,decisionAudit:async a=>{
  total.screened++;if(a.timedOut){total.timeout++;return;}
  if(a.screen)total.guardReasons[a.screen]=(total.guardReasons[a.screen]??0)+1;
  if(a.blockedProposal){
   const v=await compare(a,a.before,a.blockedProposal);total.blocked[v.status]++;
   console.log('BLOCKED',JSON.stringify({seed,turn:a.root.turnNumber,before:a.before.type,alternative:a.blockedProposal.type,reason:a.screen,status:v.status,strategic:a.strategic,outcomes:v.outcomes}));return;
  }
  if(!same(a.before,a.after)){
   total.changed++;const v=await compare(a,a.before,a.after);total.actual[v.status]++;
   if(v.status==='improved'&&await fullGood(a))total.fullGood++;
   console.log('CHANGED',JSON.stringify({seed,turn:a.root.turnNumber,before:a.before.type,alternative:a.after.type,status:v.status,outcomes:v.outcomes}));return;
  }
  // Predetermined one sample of each kind per seed. A separate public AI
  // is the proposer; the observed incumbent remains the actual Pro choice.
  const type=a.before.type;
  if(!['attach_energy','evolve','attack_turn'].includes(type)||seen[type])return;
  const q=E.getAIPolicyOptions(a.root,a.actor),remaining=q.legalActions.filter(x=>!same(x,a.before));
  if(!remaining.length)return;
  const alt=[E.chooseStrategicCandidate(q,false),E.chooseTacticalCandidate(q),E.chooseStrategicCandidate({...q,legalActions:remaining},false)]
   .find(x=>x&&!same(x,a.before)&&remaining.some(y=>same(x,y)));
  if(!alt)return;
  seen[type]=true;total.sampleTypes[type]=(total.sampleTypes[type]??0)+1;
  const v=await compare(a,a.before,alt);total.baseline[v.status]++;
  console.log('BASELINE',JSON.stringify({seed,turn:a.root.turnNumber,before:type,alternative:alt.type,relativeStatus:v.status,outcomes:v.outcomes}));
 }});
 evidence.push({digest:modelDigest(model),engineVersion:compat.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,heldout:true,completed:r.result!=='partial',match:String(seed),deck:r.decks[(seed>>1)&1],
  changed:total.changed-start.changed,fullGood:total.fullGood-start.fullGood,improved:total.actual.improved-start.actual.improved,regressed:total.actual.regressed-start.actual.regressed,
  unknown:total.actual.unknown-start.actual.unknown,illegal:total.illegal-start.illegal,timeout:total.timeout-start.timeout});
 console.log('MATCH',JSON.stringify({seed,result:r.result,audited:r.audited,changes:r.changes,illegal:r.illegal}));
}
const pinned=qualifiedPurposeModel(model,evidence,compat.engineVersion);
console.log('RESULT',JSON.stringify({pair,seeds,...total,qualified:!!pinned,evidence}));
assert.equal(total.illegal,0);
if(process.env.NEXT_TRIAL_SEED){
 const seed=Number(process.env.NEXT_TRIAL_SEED);assert(!seeds.includes(seed));
 const r=await play({seed,seat:'you',deckPair:pairs[pair],candidate:pinned});
 if(!pinned)assert.equal(r.changes,0);
 console.log('NEXT',JSON.stringify({seed,qualified:!!pinned,steps:r.steps,changes:r.changes,illegal:r.illegal,result:r.result}));
}
