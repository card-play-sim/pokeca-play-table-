import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {screenLocalExperience,strategicLearningGuard,validProModel} from '../ui/learning-policy-runtime.mjs';
import {validateTrial,reviewPosition,replayPolicyOptions} from '../research/shared-learning/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
// Captured from real Pro decisions in *synthetic* tournament games, not from
// a user's private record. Exact roots prevent time-budget replay drift.
const f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
assert.equal(f.source,'synthetic_tournament_replay');
// Port note (stage 1): the fixture was captured under the pre-#572/#573
// engine bundle (merge abfd850 era; compat engineVersion 7e2dfff0…).
// Production strategy has moved since, so the capture version is pinned
// here instead of compared to the current compat; the verdicts below are
// the reproduction gate and must still come out identical under the
// current production bundle.
assert.equal(f.engineVersion,'7e2dfff0f3ff68232bb2b2ac672aa75c3e16eb7d99f2ed28b8c79d8752965603');
assert.notEqual(compat.engineVersion,f.engineVersion);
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
