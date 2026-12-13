'use strict';

const fs=require('node:fs');
const assert=require('node:assert/strict');
const {brotliDecompressSync}=require('node:zlib');
const {performance}=require('node:perf_hooks');
const {makeEngine}=require('./work-public-race-match-20261213.cjs');

const evidence=require('../../reports/v259-work-board-evaluation-20261213/regression.json');
const old='reports/v259-work-public-race-20261213/hundred-';
const games=new Map();
const rows=evidence.lossEvidence.map(({index,step})=>{
 if(!games.has(index)) games.set(index,JSON.parse(brotliDecompressSync(fs.readFileSync(old+index+'.json.br'))));
 return games.get(index).log[step];
});
const engine=makeEngine(19,true,true);
const preparationTypes=new Set(['attach_energy','evolve','retreat','bench_basic']);
const queries=[];
for(const row of rows){
 const state=row.observation,actor=row.actor;
 const owner=state.players.find(side=>side.id===actor);
 if(!owner?.active||!state.players.find(side=>side.id!==actor)?.active)continue;
 queries.push(['publicReadiness',state,actor,owner.active,true]);
 queries.push(['previewAIOptions',state,actor,{preparations:0,attacks:4,publicEnergyMove:true}]);
 const action=row.legalActions.find(move=>preparationTypes.has(move.type));
 if(action)queries.push(['previewAITransition',state,actor,action,{tactical:true}]);
}
function run(runtime) {
 const start=performance.now(),results=[];
 for(let repeat=0;repeat<3;repeat++)for(const [name,...args] of queries)results.push(runtime[name](...args));
 return {results,ms:performance.now()-start};
}
const baseTimes=[],cacheTimes=[];
let totalHits=0,totalMisses=0;
for(const first of ['base','cache','base']){
 let baseline,cached;
 function cacheRun(){
  return engine.withEvaluation((runtime,stats)=>{
   const outcome=run(runtime);
   totalHits+=stats.hits;totalMisses+=stats.misses;
   return outcome;
  });
 }
 if(first==='base'){baseline=run(engine.runtime);cached=cacheRun();}
 else{cached=cacheRun();baseline=run(engine.runtime);}
 assert.equal(JSON.stringify(cached.results),JSON.stringify(baseline.results));
 baseTimes.push(baseline.ms);cacheTimes.push(cached.ms);
}
assert(totalHits>0);
const result={uniqueQueries:queries.length,queriesPerTrial:3*queries.length,baseTimes,cacheTimes,totalHits,totalMisses,
 scope:'Repeated public read-only queries on archived positions. Same outputs; wall time excludes full turn and match menus.'};
fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
