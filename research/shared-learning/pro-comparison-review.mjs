// Offline replay of sanitized comparisons. --play uses tournament decks and
// the regular engine. Neither path can register or activate a policy.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {play,compat} from './pro-match.mjs';
import {validate} from './validate-summary.mjs';
import {analyze,quality} from './pro-analysis.mjs';
if(process.argv.includes('--play')){
 for(let seed=381100;seed<=381103;seed++)console.log(JSON.stringify(await play({training:true,seed})));
}else{
 const rows=readFileSync(process.argv[2]||'research/shared-learning/pro-review/comparisons.jsonl','utf8').trim().split('\n').map(JSON.parse);
 assert(rows.every(validate));
 const {audit,candidate}=analyze(rows,compat,compat.basePolicy);
 assert.equal(audit.pro,rows.length);
 let count=0,comparable=0,better=0,distinct=0;
 for(const d of rows.flatMap(r=>r.decisions)){
  count++;
  if(!d.comparison)continue;
  comparable++;
  const {chosen,alternatives}=d.comparison;
  const gains=alternatives.filter(([type,unique,...v])=>{
   assert(d.legalTypes.includes(type));
   return quality(v)-quality(chosen)>=3&&v[1]>=chosen[1]&&v[2]<=chosen[2];
  });
  better+=gains.length;
  if(gains.length)distinct++;
 }
 assert.equal(better,audit.betterAlternatives);
 console.log(JSON.stringify({games:rows.length,count,reported:audit.reported,inferred:audit.inferred,
  comparable,comparisons:audit.compared,better,decisionsWithBetterAlternative:distinct,candidate,activated:false},null,2));
}
