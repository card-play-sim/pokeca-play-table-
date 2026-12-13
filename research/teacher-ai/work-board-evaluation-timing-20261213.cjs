'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {readReceipt}=require('./work-public-race-match-20261213.cjs');

function timing(directory){
 const games=fs.readdirSync(directory).filter(file=>/^\d+\.json\.gz$/.test(file));
 const variants={};
 const breached=[];
 for(const file of games){
  const game=readReceipt(path.join(directory,file));
  if(game.failure) breached.push({game:Number.parseInt(file,10),failure:game.failure,
   actions:game.log.length,maxActionMs:game.maxActionMs,maxTurnMs:game.maxTurnMs});
  for(const row of game.log){
   const variant=row.actor===game.spec.candidateSeat?game.spec.variant:game.spec.baselineVariant;
   variants[variant]??={actions:0,queries:0,reused:0,decisionsWithReuse:0,measuredMs:[]};
   const result=variants[variant];
   result.actions++;
   result.measuredMs.push(row.thinkMs);
   if(row.diagnostics.memo){
    result.queries+=row.diagnostics.memo.misses+row.diagnostics.memo.hits;
    result.reused+=row.diagnostics.memo.hits;
    if(row.diagnostics.memo.hits)result.decisionsWithReuse++;
   }
  }
 }
 for(const result of Object.values(variants)){
  const sorted=result.measuredMs.sort((a,b)=>a-b);
  result.p50ActionMs=sorted[Math.ceil(sorted.length*.5)-1];
  result.p95ActionMs=sorted[Math.ceil(sorted.length*.95)-1];
  result.maxActionMs=sorted.at(-1);
  delete result.measuredMs;
 }
 return {games:games.length,variants,breached};
}

if(require.main===module){
 const [source,output]=process.argv.slice(2);
 const result=timing(source);
 fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}
module.exports={timing};
