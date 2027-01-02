// Real production game simulation must let the existing D1 owner lease
// heartbeat run, not just chain resolved microtasks until the lease expires.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runDurableCycle} from '../research/shared-learning/durable-cycle.mjs';
import {play,compat} from '../research/shared-learning/pro-match.mjs';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('worker/learning-schema.sql','utf8'));
db.exec(readFileSync('worker/learning-cycle-runner.sql','utf8'));
let renewals=0,game;
const query=async(sql,params=[])=>{
 if(sql.startsWith('UPDATE learning_cycle_control SET lease_until=unixepoch()+?'))renewals++;
 return db.prepare(sql).all(...params);
};
const result=await runDurableCycle(query,{regulation:compat.regulation,engineVersion:compat.engineVersion,leaseSeconds:30,heartbeatMs:1000},async()=>{
 game=await play({mode:'pro',seed:2455612,seat:'ai',matchup:0,qualityAudit:true});
 assert.equal(game.illegal,0);
 assert(game.steps>0);
 return {state:'insufficient',standard:{state:'no-candidate'}};
});
assert.equal(result.state,'checked');
assert(renewals>=1,'real game must allow the lease heartbeat to run');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM learning_cycle_progress').get().n,1);
console.log(JSON.stringify({renewals,steps:game.steps,result:game.result,illegal:game.illegal,timeouts:game.timeouts,cycle:result.state}));
db.close();
