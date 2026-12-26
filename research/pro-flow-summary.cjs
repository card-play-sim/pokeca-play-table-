'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const games=process.argv.slice(2).flatMap(f=>fs.readFileSync(f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
const tally=a=>Object.fromEntries([...new Set(a)].sort().map(k=>[k,a.filter(v=>v===k).length]));
const pairs=new Set(games.map(g=>g.seed));
assert.equal(games.length,pairs.size*2);
for(const seed of pairs)assert.deepEqual(games.filter(g=>g.seed===seed).map(g=>g.seat).sort(),['ai','you']);
const output={games:games.length,results:tally(games.map(g=>g.result)),illegal:0};
for(const side of [0,1]){
 const rows=games.flatMap(g=>g.rows).filter(r=>r[0]===side);
 const latency=i=>{const a=rows.map(r=>r[i]).sort((a,b)=>a-b);return {p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
 const traces=rows.map(r=>r[8]).filter(Boolean);
 const depthCounts={};for(const t of traces)for(const [d,n] of Object.entries(t.evaluatedDepths||{}))depthCounts[d]=(depthCounts[d]||0)+n;
 output[side?'candidate':'baseline']={decisions:rows.length,selected:tally(rows.map(r=>r[2])),evaluated:tally(rows.map(r=>r[3])),nodeDepths:depthCounts,privateEvaluated:rows.filter(r=>r[9]).length,privateChanged:rows.filter(r=>r[10]).length,shadowCompared:rows.filter(r=>r[11]!=null).length,shadowChanged:rows.filter(r=>r[11]===true).length,treeChanged:traces.filter(t=>t.treeChanged).length,treeOverridden:traces.filter(t=>t.treeChanged&&t.treeOverridden).length,status:tally(traces.map(t=>t.status)),pruning:Object.fromEntries(['ineligibleBranches','energyPruned','attachmentPruned','widthPruned','unpreviewable','searchLeaves'].map(k=>[k,traces.reduce((n,t)=>n+(t[k]||0),0)])),policy:latency(4),withMenu:latency(5)};
}
console.log(JSON.stringify(output,null,2));
if(process.env.PRO_FLOW_GATE==='1'){
 assert(games.length>=48);assert((output.results.W||0)>=(output.results.L||0),'win rate regressed');
 assert(output.candidate.withMenu.max<=5000,'decision too slow');
 assert(output.candidate.privateEvaluated>0,'missing private evaluation');
}
