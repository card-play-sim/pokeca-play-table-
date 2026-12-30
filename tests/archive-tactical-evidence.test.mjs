import fs from 'node:fs';import {gunzipSync} from 'node:zlib';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {packHumanResearch,humanResearchSteps} from '../ui/learning-client.mjs';
import {analyzeTacticalArchive,reviewRecordedGust,collectTacticalHypotheses} from '../research/shared-learning/archive-tactical-evidence.mjs';
import {resolveReplayAction} from '../research/shared-learning/human-exact-review.mjs';
import {buildRoleReader} from '../research/shared-learning/opponent-target-evidence.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const E=Function('window',bundle+';return window.Pokeca;')({}),reader=buildRoleReader(bundle);
const load=n=>JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/'+n+'.json.gz')));
async function step(root,actor,move,sequence){
 const action=await resolveReplayAction(E,root,actor,move);assert(action);
 let g=structuredClone(root);const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 assert(port.loadGame(g).ok);assert(port.dispatch(actor,action).ok);
 return {sequence,playerId:actor,beforeState:root,afterState:g,action,result:{ok:true},legality:'LEGAL'};
}
const f=load('action-order-natural-98400');
const a=await step(f.rows[0].root,f.rows[0].actor,f.rows[0].after,1);
const b=await step(a.afterState,f.rows[1].actor,f.rows[1].after,2);
const c=await step(b.afterState,f.rows[2].actor,f.rows[2].after,3);
const packed=packHumanResearch({initialState:a.beforeState,steps:[a,b,c]});
assert.equal(packed.missing,null);assert.equal([...humanResearchSteps(packed,true)].length,3);
const initial=await analyzeTacticalArchive(E,reader,packed,{engineVersion,chunk:1});
assert.equal(initial.complete,false);assert.equal(initial.evidence[0].kind,'relative_order');assert.equal(initial.evidence[0].approved,false);
assert.equal(initial.evidence[0].evaluation.length,2);assert(initial.evidence[0].evaluation.every(x=>x.reasons.length&&x.metrics.some(m=>m.delta>0)));
const next=await analyzeTacticalArchive(E,reader,packed,{engineVersion,chunk:1,checkpoint:initial.checkpoint});
assert.equal(next.complete,true);assert.equal(next.processed,2);assert.equal(next.evidence.length,1);
const combined=await analyzeTacticalArchive(E,reader,packed,{engineVersion,chunk:2});
assert.deepEqual(next,combined); // interruption doesn't duplicate or change findings
await assert.rejects(analyzeTacticalArchive(E,reader,packed,{engineVersion:'changed',checkpoint:initial.checkpoint}),/checkpoint/);
assert.equal((await analyzeTacticalArchive(E,reader,{...packed,missing:'broken_research_chain'},{engineVersion})).status,'held');
const bad=structuredClone(packed);bad.steps[1].sequence=99;
assert.equal((await analyzeTacticalArchive(E,reader,bad,{engineVersion})).reason,'invalid_archive');
const g=load('opponent-target-evidence-natural');
const gs=await step(g.root,g.actor,g.before,1);const result=await reviewRecordedGust(E,reader,gs);
assert.equal(result.status,'compared');assert(result.compared>0);
const badGs=structuredClone(gs);badGs.afterState.turnNumber+=1;
assert.equal((await reviewRecordedGust(E,reader,badGs)).reason,'historical_transition_mismatch');
const packedG=packHumanResearch({initialState:gs.beforeState,steps:[gs]});
const r=await analyzeTacticalArchive(E,reader,packedG,{engineVersion,chunk:1});
assert.equal(r.complete,true);assert.equal(r.comparedTargets,result.compared);
for(const report of [initial,next,r]){
 const json=JSON.stringify(report);assert(!/reference-[0-9]|"beforeState"|"afterState"|"hand"|"deck"|"prizeCards"/.test(json));assert.equal(report.approved,false);
}
const h=collectTacticalHypotheses([{matchKey:'local1',report:next},{matchKey:'local1',report:next}]);
assert.equal(h.hypotheses[0].independentMatches,1);assert.equal(h.hypotheses[0].eligibleForIndependentReview,false);
const repeated=collectTacticalHypotheses([{matchKey:'local1',report:next},{matchKey:'local2',report:next}]);
assert.equal(repeated.hypotheses[0].eligibleForIndependentReview,true);assert.equal(repeated.approved,0);
// Artificial reverse evidence tests veto only, not natural improvement.
const rev=structuredClone(next);rev.evidence[0].preferred.reverse();rev.evidence[0].directions=[-1,-1];
assert.equal(collectTacticalHypotheses([{matchKey:'local1',report:next},{matchKey:'local2',report:rev}]).hypotheses.length,0);
console.log(JSON.stringify({order:next.counts,orderEvidence:next.evidence.length,gust:r.counts,gustEvidence:r.evidence.length,privateFields:0,resume:true,approved:0}));
