'use strict';
// node research/attachment-summary.cjs <standard|pro> <shard.jsonl> ...
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [mode, ...files] = process.argv.slice(2);
assert(['standard','pro'].includes(mode));
const pairs = new Map();
const samples = [[], []];
const results = {W:0,L:0,D:0};
for (const file of files) {
  for (const line of fs.readFileSync(file,'utf8').split('\n').filter(Boolean)) {
    const {seed, seat, result, rows} = JSON.parse(line);
    assert(Number.isInteger(seed) && ['ai','you'].includes(seat));
    const pair = pairs.get(seed) || {};
    assert(!pair[seat] && Object.hasOwn(results,result));
    pair[seat] = result;
    pairs.set(seed,pair);
    results[result]++;
    assert(rows.length);
    for (const row of rows) {
      assert(row[4]>=0 && Number.isFinite(row[4]));
      assert(mode==='standard' ? row[1]==='standard' : row[1]!=='standard');
      samples[row[0]].push(row);
    }
  }
}
assert(pairs.size>=24);
for (const pair of pairs.values()) assert(pair.ai && pair.you);
function summary(rows) {
  const p95 = i => rows.map(r=>r[i]).sort((a,b)=>a-b)[Math.ceil(rows.length*.95)-1];
  return {decisions:rows.length,policyP95Ms:p95(4),withMenuP95Ms:p95(5),
    deadlineFallbacks:rows.filter(r=>r[6]==='deadline').length,
    attachments:rows.filter(r=>r[7]==='attach_energy').length};
}
console.log(JSON.stringify({mode,results,main:summary(samples[0]),candidate:summary(samples[1]),
  pairs:Object.fromEntries(pairs)},null,2));
