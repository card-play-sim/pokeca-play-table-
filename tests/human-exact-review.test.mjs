import assert from 'node:assert/strict';
import fs from 'node:fs';
import {packHumanResearch,humanResearchSteps} from '../ui/learning-client.mjs';
import {reviewPosition,makeTrialModel,trialChoice} from '../ui/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
const other=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const positions=[],stats={good:0,bad:0,equal:0,unknown:0},missing={};
let repeat=0,legal=0,compared=0,changed=0;const reports=[];
for(const [i,pair] of [decks,other].entries()){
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
 assert.equal(packed.missing,null);assert.equal(restored.length,count);
 for(const s of restored){const original=log.steps[s.sequence-1];assert.deepEqual(s.beforeState,original.beforeState);assert.deepEqual(s.afterState,original.afterState);assert.deepEqual(s.action,original.action);}
 const report={matchId:'fixture-'+i,positions:[]};
 for(const step of restored){
  const opts={maxSteps:24,maxAlternatives:1};const first=await reviewPosition(E,step,opts),second=await reviewPosition(E,step,opts);
  console.log(JSON.stringify({fixture:i,seq:step.sequence,status:first.status,reason:first.reason,compared:first.compared}));
  assert.deepEqual(first,second);repeat++;stats[first.status]++;if(first.reason)missing[first.reason]=(missing[first.reason]||0)+1;
  if(first.rows?.some(r=>r.evaluation)){compared++;legal+=first.rows.filter(r=>r.evaluation).length;}
  report.positions.push(first);positions.push({step,first});
 }
 reports.push(report);
}
assert.equal(positions.length,20);assert.equal(repeat,20);assert(compared>=19,'exact-root comparison regression');assert(stats.good>=2&&stats.bad>=1,'known comparison outcomes regressed');
const model=makeTrialModel(reports,compat);
if(model)for(const {step} of positions){const q=E.getAIPolicyOptions(step.beforeState,step.playerId);const base=E.chooseTacticalCandidate(q),r=trialChoice(E,q,base,E.getStrategicDecisionReceipt(base),model);assert(q.legalActions.includes(r.after));changed+=Number(r.changed);}
console.log(JSON.stringify({positions:positions.length,deckPairs:2,compared,legalBranches:legal,stats,missing,repeat,candidates:model?.rules.length??0,changed,accuracy:'no independent human label oracle'}));
