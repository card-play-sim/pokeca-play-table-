import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {screenLocalExperience,strategicLearningGuard,validProModel,describeMove,proChoice,experiencePair} from '../ui/learning-policy-runtime.mjs';
import {validateTrial,reviewPosition,replayPolicyOptions} from '../ui/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
import {refineOperations} from '../research/shared-learning/pro-analysis.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
// Captured from real Pro decisions in *synthetic* tournament games, not from
// a user's private record. Exact roots prevent time-budget replay drift.
const f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
assert.equal(f.source,'synthetic_tournament_replay');assert(/^[a-f0-9]{64}$/.test(f.engineVersion));
// Preserve the original source engine identity. Every root below is
// re-dispatched and re-compared on the CURRENT engine; do not relabel
// archived evidence when main changes.
console.log(JSON.stringify({sourceEngine:f.engineVersion,verificationEngine:compat.engineVersion}));
assert.deepEqual(f.rows.map(r=>[r.seed,r.root.turnNumber]),[[20151,18],[55721,8],[55721,10]]);
const model={schema:'local-purpose-v1',rules:[{from:['attach_energy','energy',3,'bench','more','none'],to:['attach_energy','energy',3,'bench','one','none'],context:['even',0,0],support:1,generalize:'energy_deficit'}]};
assert(!validProModel(model,{}));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
let improved=0,prevented=0;
for(const a of f.rows){
 const q=E.getAIPolicyOptions(a.root,a.actor),base=q.legalActions.find(x=>same(x,a.before)),alt=q.legalActions.find(x=>same(x,a.after));
 assert(base&&alt&&base!==alt);
 const screen=screenLocalExperience(q,base,a.receipt,model,E);
 const proof=await validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before:base,after:alt},{maxSteps:36});
 assert.equal(proof.status,a.expected);
 const gate=strategicLearningGuard(q,base,alt,a.receipt,E);assert.equal(gate.allow,a.expected==='improved');
 // Controlled schema-5 preference formed from the exact decision pair.
 // This is the same strategy guard through the shared worker path, not
 // another approval claim for a real DB model.
 const from=describeMove(q.observation,base,a.receipt.strategy?.plan,E),to=describeMove(q.observation,alt,a.receipt.strategy?.plan,E);
 const rules=from.slice(0,8).flatMap((v,i)=>v!==to[i]?[{axis:i,from:v,to:to[i],context:10,when:from[10],weight:2}]:[]);
 assert(rules.length);
 const shared={...compat,schema:5,approved:false,rules};
 assert(validProModel(shared,compat));
 assert.equal(proChoice({...q,legalActions:[base,alt]},base,a.receipt,shared,E),gate.allow?alt:base);

 if(a.expected==='regressed'){
  assert.equal(screen.after,base);assert.equal(screen.blockedProposal,alt);assert.equal(screen.reason,'prize_route_weakened');
  assert(gate.from.prize.activeHits<gate.to.prize.activeHits);
  assert(gate.to.reply.remainingHP<gate.from.reply.remainingHP);
  prevented++;
 }else{
  assert.equal(screen.after,alt);assert.equal(gate.to.role,'primary');assert(gate.to.route.typedProgress>0);improved++;
 }
 console.log(JSON.stringify({seed:a.seed,turn:a.root.turnNumber,proved:proof.status,screen:screen.reason,preserved:screen.after===alt}));
}
assert.equal(improved,2);assert.equal(prevented,1);
const atk=f.attackControl,aq=E.getAIPolicyOptions(atk.root,atk.actor),ab=aq.legalActions.find(x=>same(x,atk.before)),aa=aq.legalActions.find(x=>same(x,atk.alternative));
assert(ab&&aa);
const attackSafety=strategicLearningGuard(aq,ab,aa,atk.receipt,E);
assert(!attackSafety.allow);assert(['strategic_route_displaced','attack_order_unproven'].includes(attackSafety.reason));
// A legacy partial aggregate must be rebuilt once from the exact archive,
// not counted twice or combined with differently scaled role metrics.
const archive=f.rows[1],rp=await replayPolicyOptions(E,archive.root,archive.actor);
const chosen=rp.representatives[rp.legalActions.findIndex(x=>same(x,archive.after))];
let state=structuredClone(archive.root);const port=E.createUIPort({getGame:()=>state,setGame:x=>state=x});
assert(chosen&&port.loadGame(state).ok&&port.dispatch(archive.actor,chosen).ok);
const step={sequence:1,beforeState:archive.root,afterState:state,playerId:archive.actor,action:chosen,result:{ok:true},legality:'LEGAL'};
const first=await reviewPosition(E,step,{maxAlternatives:1,maxSteps:36});assert(!first.complete);assert.equal(first.progress.evaluationVersion,3);
const legacy=structuredClone(first.progress);delete legacy.evaluationVersion;
const restarted=await reviewPosition(E,step,{maxAlternatives:1,maxSteps:36,previous:legacy});assert.equal(restarted.compared,first.compared);assert.deepEqual(restarted.counts,first.counts);
const resumed=await reviewPosition(E,step,{maxAlternatives:1,maxSteps:36,previous:restarted.progress});assert.equal(resumed.compared,2);
console.log(JSON.stringify({attackGuard:attackSafety.reason,legacyRestart:true,newCheckpointResume:true}));
console.log(JSON.stringify({improved,prevented,approved:0}));

// Actual regression discovered in the guarded shared schema-5 tournament
// trial (seed 98201). This is not a constructed deck or a user's match.
const bench=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/shared-quality-bench-regression.json.gz')));
assert.equal(bench.source,'synthetic_tournament_replay');
const bq=E.getAIPolicyOptions(bench.root,bench.actor),bb=bq.legalActions.find(a=>same(a,bench.before)),ba=bq.legalActions.find(a=>same(a,bench.after));
assert(bb&&ba);
const bproof=await validateTrial(E,{beforeState:bench.root,playerId:bench.actor,liveCoins:true},{changed:true,before:bb,after:ba},{maxSteps:36});
assert.equal(bproof.status,'regressed');
assert.equal(strategicLearningGuard(bq,bb,ba,bench.receipt,E).reason,'deck_bench_search_order');
const bx=describeMove(bq.observation,bb,bench.receipt.strategy?.plan,E),by=describeMove(bq.observation,ba,bench.receipt.strategy?.plan,E);
const brules=bx.slice(0,8).flatMap((v,i)=>v!==by[i]?[{axis:i,from:v,to:by[i],context:10,when:bx[10],weight:2}]:[]);
const bm={...compat,schema:5,approved:false,rules:brules};assert(validProModel(bm,compat));
assert.equal(proChoice({...bq,legalActions:[bb,ba]},bb,bench.receipt,bm,E),bb);
console.log(JSON.stringify({seed:bench.seed,turn:bench.turn,oldOutcome:bproof.status,newGuard:'deck_bench_search_order'}));

// Two natural good changes found in different tournament decks. Recover
// the action-purpose rule from same-board evidence; retain the actual
// previous choices without relying on card names, then test mismatched
// feature-only cross-action preferences fail closed.
const pf=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/shared-purpose-operation-positive.json.gz')));
assert.equal(pf.source,'synthetic_tournament_replay');const observed=[];
for(const r of pf.rows){
 const q=E.getAIPolicyOptions(r.root,r.actor),b=q.legalActions.find(a=>same(a,r.before)),a=q.legalActions.find(x=>same(x,r.after));
 assert(b&&a);
 const proof=await validateTrial(E,{beforeState:r.root,playerId:r.actor,liveCoins:true},{changed:true,before:b,after:a},{maxSteps:36});
 assert.equal(proof.status,'improved');
 const fromProfile=describeMove(q.observation,b,r.receipt.strategy?.plan,E),toProfile=describeMove(q.observation,a,r.receipt.strategy?.plan,E);
 const purposePair=experiencePair(q.observation,b,a,E);assert(purposePair);
 observed.push({seed:r.seed,seat:r.seat,quality:{trials:[{status:proof.status,fromProfile,toProfile,purposePair}]}});
 const unrelated={...compat,schema:5,approved:false,rules:fromProfile.slice(1,8).flatMap((v,i)=>v!==toProfile[i+1]?[{axis:i+1,from:v,to:toProfile[i+1],context:10,when:fromProfile[10],weight:2}]:[])};
 assert.equal(proChoice({...q,legalActions:[b,a]},b,r.receipt,unrelated,E),b,'feature-only vote must not change operation');
}
const refined=refineOperations(observed,compat);
assert(refined&&refined.model.schema===6&&validProModel(refined.model,compat)&&refined.model.rules.length===2);
assert.deepEqual(refineOperations(observed.map(g=>({...g,discoveries:g.quality.trials,quality:{trials:[]}})),compat).model,refined.model);
for(const r of pf.rows){
 const q=E.getAIPolicyOptions(r.root,r.actor),b=q.legalActions.find(a=>same(a,r.before)),a=q.legalActions.find(x=>same(x,r.after));
 assert.equal(proChoice(q,b,r.receipt,refined.model,E),a);
}
const conflicting=structuredClone(observed);conflicting.push({seed:999,seat:'ai',quality:{trials:[{...observed[0].quality.trials[0],status:'regressed'}]}});
assert.equal(refineOperations(conflicting,compat).model.rules.length,1);
const keptGood=refineOperations([{seed:98312,seat:'you',result:'L',discoveries:[{status:'regressed',purposePair:observed[0].quality.trials[0].purposePair}]}],compat);
assert.deepEqual(keptGood.model.rules[0].from,observed[0].quality.trials[0].purposePair.to);
assert.deepEqual(keptGood.model.rules[0].to,observed[0].quality.trials[0].purposePair.from);
console.log(JSON.stringify({refinementRules:refined.model.rules.length,exactGoodMovesPreserved:2,conflictingRuleVetoed:true}));
