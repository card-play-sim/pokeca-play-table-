'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const baseline=require('../engine/pokeca_ai_baseline_policy.cjs');
const mon={id:'a',hp:100,damage:0,energyCards:[],attacks:[{cost:['超'],damage:10}]};
const end={type:'end_turn'},attach={type:'attach_energy',cardIndex:0,target:'active'};
const observation={turnNumber:4,turnPlayer:'ai',players:[{id:'ai',active:mon,bench:[],hand:[{id:'e',energyType:'悪'}],prizes:6},{id:'you',active:mon,bench:[],hand:[],prizes:6}]};
const trace=[],input={observation,legalActions:[attach,end]};
const before=JSON.stringify(input);
assert.deepEqual(baseline.chooseBaseline({...input,decisionTrace:e=>trace.push(e)}),baseline.chooseBaseline(input));
assert.equal(JSON.stringify(input),before);
assert(trace.some(e=>e.reason==='fallback_first_legal_type'&&e.action.type==='attach_energy'));
assert(trace.some(e=>e.stage==='baseline_attachment_rank'&&e.candidates[0].score===0));
const mobile=fs.readFileSync('ui/mobile.js','utf8');
const segment=mobile.slice(mobile.indexOf('// STANDARD_DECISION_LOG_BEGIN'),mobile.indexOf('// STANDARD_DECISION_LOG_END'));
const ctx={window:{PokecaMobileBuild:'test'},game:{referenceRngState:123,history:[],status:'active',turnNumber:4},clone:x=>JSON.parse(JSON.stringify(x)),
 port:{getResumeSnapshot:()=>({matchId:'m'})},saveSafely:()=>{},Pokeca:{chooseTacticalCandidate:q=>{
 assert(!Object.hasOwn(q,'executionRngBefore'));assert(!Object.hasOwn(q.observation,'referenceRngState'));
 q.decisionTrace?.({stage:'test',reason:'actual-test-branch',action:attach});q.decisionTrace?.({stage:'tactical_final',reason:'actual-final-branch',action:attach});return attach;
 }}};
vm.runInNewContext(segment+'\nthis.api={recordStandardDecision,recordStandardOutcome,resumeWithDecisionJournal,restoreDecisionJournal,buildStandardLearningExport};',ctx);
ctx.api.recordStandardDecision(input,'m');
ctx.game.history.push({turnNumber:4,player:'ai',type:'attach_energy'});
ctx.api.recordStandardOutcome('m',{ok:true});
let snap=ctx.api.resumeWithDecisionJournal();
assert.equal(snap.standardDecisionJournal.records.length,1);
let row=snap.standardDecisionJournal.records[0];
assert.equal(row.executionRngBefore,123);assert.equal(row.result.ok,true);assert.equal(row.trace[0].reason,'actual-test-branch');
assert.equal(row.observation.players[1].hand.length,0);
ctx.api.restoreDecisionJournal({matchId:'other'});assert(!ctx.api.resumeWithDecisionJournal().standardDecisionJournal);
ctx.api.restoreDecisionJournal(snap);assert.equal(ctx.api.resumeWithDecisionJournal().standardDecisionJournal.records.length,1);
assert(mobile.includes("s.status==='finished'&&standardDecisionJournal?.matchId===port.getSessionId()"));

assert.equal(row.selectionReason,'actual-final-branch');
assert.equal(row.annotation.status,'unreviewed');
const makeState=(turn,history,aiPrizes=6,youPrizes=6)=>({turnNumber:turn,turnPlayer:'ai',history,status:'active',players:[
 {id:'ai',active:mon,bench:[],hand:[],deck:[],prizeCards:[],discard:[],prizes:aiPrizes},
 {id:'you',active:mon,bench:[],hand:[],deck:[],prizeCards:[],discard:[],prizes:youPrizes}
]});
const initial=makeState(4,[]);
const after=makeState(4,[{type:'attach_energy'}]);
const following=makeState(6,[{type:'attach_energy'},{type:'attack'}],6,5);
const finished={...following,status:'finished',winner:'you'};
const research={matchId:'m',initialState:initial,steps:[
 {sequence:1,playerId:'ai',origin:'AI',beforeState:initial,afterState:after,action:attach,changes:[],events:[],result:{ok:true}},
 {sequence:2,playerId:'ai',origin:'AI',beforeState:following,afterState:finished,action:end,changes:[],events:[],result:{ok:true}}
]};
assert.equal(ctx.api.buildStandardLearningExport(initial,research,snap.standardDecisionJournal),null);
const learning=ctx.api.buildStandardLearningExport(finished,research,snap.standardDecisionJournal);
assert.equal(learning.coverage.linked,1);assert.equal(learning.coverage.reasons,1);
assert.equal(learning.records[0].outcome.prizesLostByNextTurn,1);
assert.equal(learning.records[0].outcome.terminalReward,-1);
assert.equal(learning.records[0].annotation.preferredAction,null);
assert.equal(learning.records[0].features.observation.players[1].hand.length,0);
assert.equal(learning.offlineExecution.access,'post-match-only-not-policy-input');
assert.equal(learning.coverage.exactFutureRandomReplay,false);
console.log('STANDARD_DECISION_JOURNAL_PASS');

