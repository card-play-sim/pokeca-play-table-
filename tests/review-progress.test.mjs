import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runDurableCycle,checkpoint} from '../research/shared-learning/durable-cycle.mjs';
import {verificationProgress,isPartialReview} from '../research/shared-learning/review-progress.mjs';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
db.exec("CREATE TABLE learning_matches(regulation TEXT,digest TEXT); INSERT INTO learning_matches VALUES('H/I/J','test'); CREATE TABLE approved_learning_policy(version TEXT); INSERT INTO approved_learning_policy VALUES('keep');");
const query=async(sql,params=[])=>{
 const stmt=db.prepare(sql);return /^\s*SELECT\s/i.test(sql)?stmt.all(...params):[stmt.run(...params)];
};
const opts={regulation:'H/I/J',engineVersion:'test-engine',mode:'live',leaseSeconds:30,heartbeatMs:1000,checkpointSecret:'fixture-only-management-secret-1'};
const candidate='a'.repeat(64),game1key='b'.repeat(64),game2key='c'.repeat(64);
const game=(seed)=>({seed,seat:'ai',mode:'pro',decks:['a','b'],result:'W',steps:1,changes:1,timeouts:0,otherTimeouts:0,ms:[4],otherMs:[3],totalMs:[5],otherTotal:[4],illegal:0,ruleStats:{},learningReasonCounts:{},actionQuality:{version:'fixture-only',rows:[]}});
let generated=0;
await assert.rejects(runDurableCycle(query,opts,async(_,ctx)=>{
 assert.equal(ctx.verification.game(candidate,game1key),null);
 await ctx.verification.saveGame(candidate,game1key,game(++generated));
 throw Error('simulated worker crash after game 1');
}),/simulated worker crash/);
const store=checkpoint(query,opts);
const saved=await store.progress();assert(isPartialReview(saved.result_state));
assert.equal((await store.control()).lease_until,0);
await assert.rejects(runDurableCycle(query,opts,async(_,ctx)=>{
 assert.deepEqual(ctx.verification.game(candidate,game1key),game(1));
 assert.equal(ctx.verification.game('d'.repeat(64),game1key),null);
 assert.equal(ctx.verification.game(candidate,game2key),null);
 await ctx.verification.saveGame(candidate,game2key,game(++generated));
 assert.deepEqual(ctx.verification.game(candidate,game2key),game(2));
 // A real rejection is written only after normal gate evaluation; this
 // fixture simulates that control flow, not a candidate quality verdict.
 await ctx.verification.reject(candidate);
 throw Error('simulated crash after rejection');
}),/simulated crash after rejection/);
assert.equal(generated,2);
const restored=await runDurableCycle(query,opts,async(_,ctx)=>{
 assert(ctx.verification.wasRejected(candidate));assert.equal(ctx.verification.game(candidate,game1key),null);
 assert(!ctx.verification.wasRejected('d'.repeat(64)));
 return {state:'already-checked',standard:{state:'no-candidate'}};
});
assert.equal(restored.state,'checked');
assert(!isPartialReview((await store.progress()).result_state));
assert.equal((await runDurableCycle(query,opts,()=>{throw Error('must not repeat');})).state,'unchanged');
assert.equal(db.prepare('SELECT version FROM approved_learning_policy').get().version,'keep');
// A database row copied, altered, signed under a different secret, or written
// under a lost lease is never accepted as proof.
const scope={regulation:'H/I/J',engineVersion:'test-engine',mode:'live'};
const bad=saved.result_state.replace(/review-partial-v1:./,'review-partial-v1:0');
const modified=bad===saved.result_state?saved.result_state.replace(/review-partial-v1:./,'review-partial-v1:1'):bad;
for(const [key,context,raw] of [[opts.checkpointSecret,scope,modified],['different-management-secret',scope,saved.result_state],[opts.checkpointSecret,{...scope,mode:'dry'},saved.result_state]]){
 const cp=verificationProgress(key,context,raw,async()=>true);
 assert.equal(cp.game(candidate,game1key),null);
 assert(!cp.wasRejected(candidate));
}
const cp=verificationProgress(opts.checkpointSecret,scope,saved.result_state,async()=>false);
assert.deepEqual(cp.game(candidate,game1key),game(1));
await assert.rejects(cp.saveGame(candidate,game2key,game(2)),/lease lost/);
assert.equal(cp.game(candidate,game2key),null);
await assert.rejects(cp.saveGame(candidate,game2key,{...game(2),root:{hand:['private']}}),/invalid synthetic game/);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM learning_matches').get().n,1);
console.log('PASS authenticated per-game review checkpoint, interruption, restart, rejection skip, collision/tampering and lease fences; existing approvals preserved');

if(process.env.POKECA_REAL_CHECKPOINT_TEST==='1'){
 const {play}=await import('../research/shared-learning/pro-match.mjs');
 const actualOpts={mode:'pro',seat:'ai',seed:810301,matchup:0,qualityAudit:true};
 const actual=await play(actualOpts);assert.equal(actual.illegal,0);
 let bytes=null;const ctx={regulation:'H/I/J',engineVersion:'real-tournament-test',mode:'dry'};
 const first=verificationProgress(opts.checkpointSecret,ctx,null,async raw=>{bytes=raw;return true;});
 await first.saveGame(candidate,game1key,actual);assert(bytes&&bytes.length<512*1024);
 const restarted=verificationProgress(opts.checkpointSecret,ctx,bytes,async()=>{throw Error('must not run duplicate write');});
 assert.deepEqual(restarted.game(candidate,game1key),actual);
 const {assess}=await import('../research/shared-learning/pro-evidence.mjs');
 const {trainingIds}=await import('../research/shared-learning/pro-match.mjs');
 assert.deepEqual(assess([restarted.game(candidate,game1key)],trainingIds,[810301],'safety'),assess([actual],trainingIds,[810301],'safety'));
 console.log(JSON.stringify({actualTournamentGame:actual.result,steps:actual.steps,bytes:bytes.length,duplicateGames:0,qualityReviewUnchanged:true}));
}
