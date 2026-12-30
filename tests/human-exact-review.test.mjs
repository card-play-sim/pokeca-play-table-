import assert from 'node:assert/strict';
import fs from 'node:fs';
import {packHumanResearch,humanResearchSteps} from '../ui/learning-client.mjs';
import {reviewPosition,makeTrialModel,trialChoice} from '../research/shared-learning/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
const other=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const positions=[],stats={good:0,bad:0,equal:0,unknown:0},missing={};
let legal=0,compared=0,changed=0,checkpoints=0,totalAlternatives=0;const reports=[];
for(const [i,pair] of [decks,other].entries()){
 if(process.env.EXACT_FIXTURE!==undefined&&Number(process.env.EXACT_FIXTURE)!==i)continue;
 let seed=730011+i*7919;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 let g=E.createReferenceValidationMatch({decks:pair},{rng,firstPlayer:'you',firstDeck:0}).game;
 g.manualPrizeSelection=false;const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok);
 let count=0;
 for(let n=0;n<160&&g.status==='active'&&count<10;n++){
  const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  const r=await E.chooseAndDispatch(port,actor,q=>E.chooseStrategicCandidate(q,false));assert(r.ok);
  if(actor==='you')count++;
 }
 const log=port.getResearchLog(),packed=packHumanResearch(log),restored=[...humanResearchSteps(JSON.parse(JSON.stringify(packed)))];
 assert.equal(packed.missing,null);assert.equal(restored.length,10);
 for(const s of restored){const original=log.steps[s.sequence-1];assert.deepEqual(s.beforeState,original.beforeState);assert.deepEqual(s.afterState,original.afterState);assert.deepEqual(s.action,original.action);}
 const report={matchId:'fixture-'+i,positions:[]};
 for(const step of restored){
  if(process.env.EXACT_SEQUENCE!==undefined&&step.sequence!==Number(process.env.EXACT_SEQUENCE))continue;
  if(process.env.EXACT_BAD_ONLY&&!(i===0?[14,15,16,17,20]:[12]).includes(step.sequence))continue;
  let first,previous=null,valid=0;
  do {
   first=await reviewPosition(E,step,{maxSteps:36,maxAlternatives:2,previous});
   valid+=first.rows?.filter(r=>r.evaluation).length??0;
   if(!first.complete){assert.equal(first.status,'pending');assert(first.progress.nextOffset>(previous?.nextOffset??0));previous=JSON.parse(JSON.stringify(first.progress));checkpoints++;}
  }while(!first.complete);
  assert.notEqual(first.status,'pending');
  if(first.counts?.held){assert(first.heldWitness?.evidence.length,'held comparison must retain reasoned evidence across chunks');
   for(const e of first.heldWitness.evidence)if(e.reasons?.includes('tradeoff_not_dominated')){assert(e.strategy.benefits.length);assert(e.strategy.costs.length);assert.equal(e.direction,null);}}
  if(first.alternativeCount!==undefined)assert.equal(first.compared,first.alternativeCount);
  console.log(JSON.stringify({fixture:i,seq:step.sequence,status:first.status,reason:first.reason,compared:first.compared,alternativeCount:first.alternativeCount,counts:first.counts,reasons:first.reasons,candidateDiagnostics:first.candidateDiagnostics,actionType:first.actionType,purposePairs:first.purposePairs,featurePairs:first.featurePairs}));
  stats[first.status]++;if(first.reason)missing[first.reason]=(missing[first.reason]||0)+1;
  if(valid){compared++;legal+=valid;}totalAlternatives+=first.compared??0;
  report.positions.push(first);positions.push({step,first});
 }
 reports.push(report);
}
assert.equal(positions.length,process.env.EXACT_SEQUENCE!==undefined?1:process.env.EXACT_BAD_ONLY?(process.env.EXACT_FIXTURE===undefined?6:Number(process.env.EXACT_FIXTURE)===0?5:1):process.env.EXACT_FIXTURE===undefined?20:10);
if(process.env.EXACT_BAD_ONLY)for(const {first} of positions){assert.equal(first.status,'bad');assert(first.purposePairs?.length>0,'natural bad action must reach purpose candidate generation');}
if(process.env.EXACT_OUTPUT)fs.writeFileSync(process.env.EXACT_OUTPUT,JSON.stringify({reports,positions}));
const model=makeTrialModel(reports,compat);
if(model)for(const {step} of positions){const q=E.getAIPolicyOptions(step.beforeState,step.playerId);const base=E.chooseStrategicCandidate(q,false),r=trialChoice(E,q,base,E.getStrategicDecisionReceipt(base),model);assert(q.legalActions.includes(r.after));changed+=Number(r.changed);}
console.log(JSON.stringify({positions:positions.length,deckPairs:reports.length,compared,legalBranches:legal,totalAlternatives,stats,missing,checkpoints,candidates:model?.rules.length??0,changed}));
