// Supplement natural human/public-ranker evidence with real Pro mistakes.
// This is a separate training set, not a holdout or deliberate bad proposal.
import fs from 'node:fs';
import {play} from './pro-match.mjs';
import {experiencePair} from '../../ui/learning-policy-runtime.mjs';
import {validateTrial} from '../../ui/human-exact-review.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const index=Number(process.env.TRAIN_INDEX??0);
const decks=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))][index];
const out=JSON.parse(fs.readFileSync(process.argv[2])),budget=Number(process.env.DISCOVERY_BUDGET??6);
const report={matchId:'natural-pro-training-'+index,positions:[]};
let compared=0,improved=0,regressed=0,held=0,equal=0,seen=0;
for(const seed of (process.env.DISCOVERY_SEEDS??'9137,16411').split(',').map(Number)){
 await play({seed,seat:'you',deckPair:decks,decisionLimit:36,decisionAudit:async a=>{
  seen++;if(compared>=budget||a.timedOut)return;
  const q=E.getAIPolicyOptions(a.root,a.actor),base=q.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(a.before));
  if(!base||!['evolve','attach_energy','use_ability','play_item','play_supporter','attack_turn'].includes(base.type))return;
  // Independent public policy is a candidate proposer, not the label oracle.
  const proposals=[E.chooseStrategicCandidate(q,false),E.chooseTacticalCandidate(q)];
  const alt=proposals.find(x=>x&&x!==base&&experiencePair(q.observation,base,x,E));
  if(!alt)return;
  const pair=experiencePair(q.observation,base,alt,E);compared++;
  const r=await validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before:base,after:alt},{maxSteps:36});
  if(r.status==='improved'){improved++;report.positions.push({complete:true,status:'bad',purposePairs:[pair]});}
  else if(r.status==='regressed')regressed++;else if(r.status==='equal')equal++;else held++;
  console.log('DISCOVERY',JSON.stringify({seed,turn:a.root.turnNumber,before:base.type,alternative:alt.type,status:r.status,pair}));
 }});
 if(compared>=budget)break;
}
out.reports.push(report);
fs.writeFileSync(process.argv[3],JSON.stringify({reports:out.reports}));
console.log('DISCOVERY_RESULT',JSON.stringify({index,seen,compared,improved,regressed,held,equal}));
