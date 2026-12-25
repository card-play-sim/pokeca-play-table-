// Recompute the draft PR report in memory. There is no path to activation.
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {storage} from './pro-store.mjs';
import {proposal} from './pro-cycle.mjs';
import {hash,compat,onlineKey,trainingIds} from './pro-match.mjs';
import {assess} from './pro-evidence.mjs';
import {validate} from './validate-summary.mjs';
const dir=process.argv[2]||'research/shared-learning/pro-review';
const read=file=>readFileSync(dir+'/'+file,'utf8').trim().split('\n').map(l=>JSON.parse(l));
const local=new DatabaseSync(':memory:');
local.exec(readFileSync('worker/learning-schema.sql','utf8'));
const query=async(sql,params)=>local.prepare(sql).all(...params);
const insert=local.prepare("INSERT INTO learning_matches VALUES('offline',?,?,?,?,?,?,?,'test')");
for(const row of read('training.jsonl')){
 assert(validate(row));
 const text=JSON.stringify(row);
 insert.run(row.matchId,hash(text),row.regulation,row.engineVersion,row.aiVersion,text,Buffer.byteLength(text));
}
// Historical evidence predates same-board comparisons and is audit-only.
const {analysis}=await proposal(storage(query,compat,onlineKey));
assert.equal(analysis.candidate,null);
const old=JSON.parse(readFileSync(dir+'/report.json','utf8'));
const id=hash(JSON.stringify({baseline:compat.basePolicy,candidate:old.analysis.candidate}));
assert.equal(id,readFileSync(dir+'/candidate-id.txt','utf8').trim());
const games=['pro','standard'].flatMap(mode=>read(mode+'.jsonl'));
const decision=assess(games,trainingIds,925000);
console.log(JSON.stringify({id,trainingSeeds:[381100,381101,381102,381103],comparisonSeeds:[925000,925023],
 analysis,decision,activated:false},null,2));
local.close();
