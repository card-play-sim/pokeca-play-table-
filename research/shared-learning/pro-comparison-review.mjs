// Read-only tournament evidence. The live adoption path never imports it.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {play,compat} from './pro-match.mjs';
import {validate} from './validate-summary.mjs';
import {analyze,verdict,lineScore} from './pro-analysis.mjs';
if(process.argv.includes('--play')){
 for(let seed=381100;seed<=381103;seed++)console.log(JSON.stringify(await play({training:true,seed})));
}else{
 const rows=readFileSync(process.argv[2]||'research/shared-learning/pro-review/continuations.jsonl','utf8').trim().split('\n').map(JSON.parse);
 assert(rows.every(validate));
 const {audit,candidate}=analyze(rows,compat,compat.basePolicy);
 assert.equal(audit.pro,rows.length);
 const decisions=rows.flatMap(p=>p.decisions);
 const compared=decisions.filter(d=>d.comparison?.paths);
 const scenarios=compared.flatMap(d=>d.comparison.paths.filter(Boolean));
 const lines=scenarios.flat();
 const replies=lines.filter(v=>v[6]>0),next=lines.filter(v=>v[7]>0);
 const attack=code=>code===2||code===4;
 const examples=[];
 for(const row of rows){
  for(const [index,d] of row.decisions.entries()){
   const paths=d.comparison?.paths;
   if(!paths)continue;
   const choices=paths.slice(1).map(pair=>verdict(paths[0],pair));
   const direction=choices.includes(-1)?-1:choices.includes(1)?1:0;
   if(!direction||examples.some(e=>e.ending===row.ending&&e.direction===direction))continue;
   const i=choices.indexOf(direction);
   examples.push({ending:row.ending,index,turn:d.turn,chosen:d.chosenType,alternative:d.comparison.alternatives[i][0],
    direction,chosenScores:paths[0].map(lineScore),alternativeScores:paths[i+1].map(lineScore)});
  }
 }
 const ranks=decisions.filter(d=>d.priority?.[3]);
 console.log(JSON.stringify({games:rows.length,count:decisions.length,comparable:compared.length,
  pairs:audit.compared,scenarios:lines.length,distinctPairs:scenarios.filter(([a,b])=>JSON.stringify(a)!==JSON.stringify(b)).length,
  replies:replies.length,replyAttacks:replies.filter(v=>attack(v[6])).length,
  nextTurns:next.length,nextAttacks:next.filter(v=>attack(v[7])).length,
  terminal:lines.filter(v=>v[5]).length,prizeChanges:lines.filter(v=>v[1]).length,
  rankingReproduced:ranks.length,tacticalDifference:ranks.filter(d=>d.priority[3][2]).length,
  unknownBasis:decisions.filter(d=>d.priority?.[0]==='unknown').length,
  better:audit.betterAlternatives,judgments:audit.judgments,examples,candidate,activated:false},null,2));
}
