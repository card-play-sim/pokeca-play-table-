import {qualityRows} from './fixtures/pro-quality-store-fixture.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {checkpoint,fencedQuery,runDurableCycle,approvedVersionCursor} from '../research/shared-learning/durable-cycle.mjs';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('worker/learning-schema.sql','utf8'));
db.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
db.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));// idempotent upgrade
const query=async(sql,p=[])=>db.prepare(sql).all(...p);
const reg='H/I/J',engine='a'.repeat(64),opts={regulation:reg,engineVersion:engine,mode:'live'};
const runResult={state:'insufficient',standard:{state:'no-candidate'}};
const add=i=>db.prepare('INSERT INTO learning_matches(client_id,match_id,digest,regulation,engine_version,ai_version,payload,bytes,created_day) VALUES(?,?,?,?,?,?,?,?,?)')
 .run('c','m'+i,'d'+i,reg,engine,'v','{}',2,'2027-01-02');
const total=()=>db.prepare('SELECT COUNT(*) AS n FROM learning_matches').get().n;
let runs=0;
const run=async()=>{runs++;return runResult;};
add(1);
assert.equal((await runDurableCycle(query,opts,run)).state,'checked');
assert.equal((await runDurableCycle(query,{...opts,owner:'replacement-host'},run)).state,'unchanged');
assert.equal(runs,1);// no local files or cache needed
add(2);
await assert.rejects(()=>runDurableCycle(query,opts,async()=>{throw Error('interrupted');}),/interrupted/);
assert.equal((await runDurableCycle(query,opts,run)).state,'checked');
assert.equal(runs,2);
add(3);
const state=checkpoint(query,opts);
assert(await state.acquire('old-host'));
assert.equal((await runDurableCycle(query,opts,run)).state,'busy');
db.prepare('UPDATE learning_cycle_control SET lease_until=0 WHERE regulation=?').run(reg);
assert(await state.acquire('new-host'));
assert(!await state.owns('old-host'));
const old=fencedQuery(query,reg,'old-host'),fresh=fencedQuery(query,reg,'new-host');
const insert='INSERT INTO approved_learning_policy(regulation,engine_version,policy_version,evidence_sha,approved) VALUES(?,?,?,?,1) ON CONFLICT(regulation,engine_version) DO NOTHING';
const update='UPDATE approved_learning_policy SET policy_version=?,evidence_sha=? WHERE regulation=? AND engine_version=? AND approved=1 AND policy_version=?';
await old(insert,[reg,engine,'bad','e']);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM approved_learning_policy').get().n,0);
await fresh(insert,[reg,engine,'good','e']);
await old(update,['bad','e',reg,engine,'good']);
assert.equal(db.prepare('SELECT policy_version FROM approved_learning_policy').get().policy_version,'good');
await fresh(update,['good2','e2',reg,engine,'good']);
assert.equal(db.prepare('SELECT policy_version FROM approved_learning_policy').get().policy_version,'good2');
await state.release('old-host');
assert(await state.owns('new-host'));
await state.release('new-host');
// A match arriving during the run is NOT acknowledged by the earlier run.
assert.equal((await runDurableCycle(query,opts,async()=>{runs++;add(4);return runResult;})).state,'checked');
assert.equal((await runDurableCycle(query,opts,run)).state,'checked');
assert.equal(runs,4);
add(5);
assert.equal((await runDurableCycle(query,opts,async()=>({state:'stale',standard:{state:'no-candidate'}}))).state,'retry');
assert.equal((await runDurableCycle(query,opts,run)).state,'checked');
assert.equal(runs,5);
db.prepare('UPDATE learning_cycle_control SET paused=1 WHERE regulation=?').run(reg);
add(6);
assert.equal((await runDurableCycle(query,opts,run)).state,'paused');
db.prepare('UPDATE learning_cycle_control SET paused=0 WHERE regulation=?').run(reg);
assert.equal((await runDurableCycle(query,opts,run)).state,'checked');
assert.equal(runs,6);
assert.equal((await runDurableCycle(query,{...opts,mode:'dry'},run)).state,'checked');
assert.equal((await runDurableCycle(query,{...opts,engineVersion:'b'.repeat(64)},run)).state,'checked');
assert.equal(runs,8);
assert.equal(total(),6);
assert.equal(db.prepare('SELECT policy_version FROM approved_learning_policy').get().policy_version,'good2');
console.log('durable cycle: restart, crash recovery, one lease, stale approval fencing, new-match watermark, retry, persistent pause, independent dry/live and generation tests passed');

// Exercise both *original* policy stores through the new fenced query.
// These synthetic game rows are test fixtures only, never production evidence.
import {storage} from '../research/shared-learning/pro-store.mjs';
import {standardStorage} from '../research/shared-learning/standard-store.mjs';
import {compat,onlineKey,hash} from '../research/shared-learning/pro-match.mjs';
import {cycle} from '../research/shared-learning/pro-cycle.mjs';
const db2=new DatabaseSync(':memory:');
db2.exec(readFileSync('worker/learning-schema.sql','utf8'));
db2.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
const q2=async(sql,p=[])=>db2.prepare(sql).all(...p);
const c2=checkpoint(q2,{regulation:reg,engineVersion:compat.engineVersion});
const makeGames=mode=>Array.from({length:5},(_,seed)=>['ai','you'].map(seat=>({
 mode,seed,seat,decks:[hash('fixture-a'),hash(seed%2?'fixture-a':'fixture-b')],
 result:'W',illegal:0,steps:2,changes:1,ms:[10],otherMs:[10],totalMs:[12],otherTotal:[12],timeouts:0,otherTimeouts:0
}))).flat();
const fnEvidence=(candidate,baseline,mode,stage)=>({
 analysis:{candidate},start:0,incumbent:baseline,trainingIds:[hash('fixture-c'),hash('fixture-d')],
 games:qualityRows(makeGames(mode)),qualityGate:'required-v1',decision:{adopt:true,stage}
});
const proModel={schema:4,regulation:reg,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,
 rules:[{race:'even',space:'open',from:'play_item',to:'bench_basic'}]};
const stdCompat={regulation:reg,engineVersion:hash('fixture-std'),basePolicy:hash('fixture-std-base')};
const stdModel={schema:1,...stdCompat,approved:false,
 rules:[{phase:'setup',purpose:'develop_attack',from:{role:'primary',position:'bench',energyCount:0},to:{role:'primary',position:'bench',energyCount:1}}]};
assert(await c2.acquire('first'));
const first=fencedQuery(q2,reg,'first');
const pro1=storage(first,compat,onlineKey),std1=standardStorage(first,stdCompat);
assert.equal(await pro1.install(proModel,compat.basePolicy,fnEvidence(proModel,compat.basePolicy,'pro','safety')),hash(JSON.stringify(proModel)));
assert.equal(await std1.install(stdModel,stdCompat.basePolicy,fnEvidence(stdModel,stdCompat.basePolicy,'standard','anchor')),hash(JSON.stringify(stdModel)));
const proNext={...proModel,rules:[{race:'even',space:'crowded',from:'attach_energy',to:'evolve'}]};
const stdNext={...stdModel,rules:[{...stdModel.rules[0],phase:'exchange'}]};
const pOld=(await pro1.current()).version,sOld=(await std1.current()).version;
db2.prepare('UPDATE learning_cycle_control SET lease_until=0 WHERE regulation=?').run(reg);
assert(await c2.acquire('replacement'));
await assert.rejects(()=>pro1.install(proNext,pOld,fnEvidence(proNext,pOld,'pro','safety')),/approval changed concurrently/);
await assert.rejects(()=>std1.install(stdNext,sOld,fnEvidence(stdNext,sOld,'standard','anchor')),/approval changed concurrently/);
const replaceQuery=fencedQuery(q2,reg,'replacement');
assert.equal(await storage(replaceQuery,compat,onlineKey).install(proNext,pOld,fnEvidence(proNext,pOld,'pro','safety')),hash(JSON.stringify(proNext)));
assert.equal(await standardStorage(replaceQuery,stdCompat).install(stdNext,sOld,fnEvidence(stdNext,sOld,'standard','anchor')),hash(JSON.stringify(stdNext)));
await c2.release('replacement');
assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM approved_learning_policy').get().n,2);
// The actual cycle entry point runs inside the new checkpoint on a separate
// empty SQLite D1, with no candidate and no paid/external call.
const db3=new DatabaseSync(':memory:');
db3.exec(readFileSync('worker/learning-schema.sql','utf8'));
db3.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
const q3=async(sql,p=[])=>db3.prepare(sql).all(...p);
const realOpts={regulation:reg,engineVersion:compat.engineVersion,mode:'dry'};
const invoke=q=>cycle(storage(q,compat,onlineKey),'/tmp/nonexistent-durable-fixture',false);
const result=await runDurableCycle(q3,realOpts,invoke);
assert.equal(result.state,'checked');
assert.equal(result.result.state,'insufficient');
assert.equal(result.result.standard.state,'no-candidate');
assert.equal((await runDurableCycle(q3,realOpts,invoke)).state,'unchanged');
assert.equal(db3.prepare('SELECT COUNT(*) AS n FROM approved_learning_policy').get().n,0);
console.log('durable cycle: original Pro/Standard store INSERT+UPDATE, stale-host reject, actual empty-cycle invocation and restart checkpoint passed');

// Research-only changes must invalidate the *D1* completed-input watermark,
// while the last recorded row, existing policy and engine generation stay put.
import {RESEARCH_SOURCE_VERSION,researchSourceVersion,reviewId} from '../research/shared-learning/cycle-source-version.mjs';
const newerResearch=researchSourceVersion({read:file=>file.endsWith('/pro-detector.mjs')?
 Buffer.concat([readFileSync(file),Buffer.from('// detection update')]):readFileSync(file)});
assert.notEqual(newerResearch,RESEARCH_SOURCE_VERSION);
const oldExtra=reviewId({signature:[],anchor:null},RESEARCH_SOURCE_VERSION);
const newExtra=reviewId({signature:[],anchor:null},newerResearch);
assert.notEqual(oldExtra,newExtra);
const beforeRows=total();
const preservePolicy=db.prepare('SELECT policy_version FROM approved_learning_policy').get().policy_version;
let sourceRuns=0;
const sourceRun=async()=>{sourceRuns++;return runResult;};
assert.equal((await runDurableCycle(query,{...opts,extra:()=>oldExtra},sourceRun)).state,'checked');
assert.equal((await runDurableCycle(query,{...opts,extra:()=>oldExtra},sourceRun)).state,'unchanged');
assert.equal((await runDurableCycle(query,{...opts,extra:()=>newExtra},sourceRun)).state,'checked');
assert.equal((await runDurableCycle(query,{...opts,extra:()=>newExtra},sourceRun)).state,'unchanged');
assert.equal(sourceRuns,2);
assert.equal(total(),beforeRows);
assert.equal(db.prepare('SELECT policy_version FROM approved_learning_policy').get().policy_version,preservePolicy);
console.log('durable cycle: research-only source revision reopens unchanged database input without replacing approved policy');
// A compatible selfplay batch growing within the same day is new input.
// Fetch asynchronous D1 progress into the watermark, not a Promise object.
let count=0,runsWithBatch=0;
const batchOpts={...opts,extra:async()=>JSON.stringify({batch:'same-day',count})};
assert.equal((await runDurableCycle(query,batchOpts,async()=>{runsWithBatch++;count=6;return runResult;})).state,'checked');
assert.equal((await runDurableCycle(query,batchOpts,async()=>{runsWithBatch++;return runResult;})).state,'checked');
assert.equal((await runDurableCycle(query,batchOpts,async()=>{runsWithBatch++;return runResult;})).state,'unchanged');
assert.equal(runsWithBatch,2);
console.log('durable cycle: same-day selfplay progress triggers one additional verification');


// A completed carry-over approval changes the incumbent. The old input
// proof must not suppress fresh analysis of the same recorded matches.
// Simulated SQL writes below exercise only the cursor and lease.
const db4=new DatabaseSync(':memory:');
db4.exec(readFileSync('worker/learning-schema.sql','utf8'));
db4.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
const q4=async(sql,p=[])=>db4.prepare(sql).all(...p);
const nextVersion='c'.repeat(64),cursorOpts={regulation:reg,engineVersion:engine,mode:'live',extra:()=>approvedVersionCursor(q4,reg,engine)};
let followupRuns=0;
const follow=async q=>{
 followupRuns++;
 if(followupRuns===1){await q(insert,[reg,engine,nextVersion,'fixture']);return {state:'installed',standard:{state:'no-candidate'}};}
 return {state:'insufficient',standard:{state:'no-candidate'}};
};
assert.equal(await approvedVersionCursor(q4,reg,engine),'');
assert.equal((await runDurableCycle(q4,cursorOpts,follow)).state,'checked');
assert.equal(await approvedVersionCursor(q4,reg,engine),nextVersion);
assert.equal((await runDurableCycle(q4,cursorOpts,follow)).state,'checked');
assert.equal((await runDurableCycle(q4,cursorOpts,follow)).state,'unchanged');
assert.equal(followupRuns,2);
assert.equal(db4.prepare('SELECT COUNT(*) AS n FROM learning_matches').get().n,0);
assert.equal(db4.prepare('SELECT COUNT(*) AS n FROM approved_learning_policy').get().n,1);
console.log('durable cycle: new approved incumbent triggers fresh candidate analysis once without another match');
