'use strict';
// node research/pro-search-summary.cjs results*.jsonl
const fs=require('node:fs'),assert=require('node:assert/strict');
const games=process.argv.slice(2).flatMap(f=>fs.readFileSync(f,'utf8').trim().split('\n').map(JSON.parse));
const pair=new Set(games.map(g=>g.seed));
assert.equal(pair.size*2,games.length);
for(const seed of pair){
 const seats=games.filter(g=>g.seed===seed).map(g=>g.seat).sort();
 assert.deepEqual(seats,['ai','you']);
}
const tally=values=>Object.fromEntries(Object.entries(Object.groupBy(values,v=>v)).map(([k,v])=>[k,v.length]));
console.log({pairs:pair.size,outcome:tally(games.map(g=>g.result))});
for(const side of [0,1]){
 const rows=games.flatMap(g=>g.rows).filter(r=>r[0]===side);
 const column=i=>rows.map(r=>r[i]);
 const latency=i=>{
  const a=column(i).sort((a,b)=>a-b);
  return {p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1),over950:a.filter(x=>x>950).length};
 };
 console.log({side,count:rows.length,reasons:tally(column(1)),selected:tally(column(2)),
  evaluated:tally(column(3)),policy:latency(4),withMenu:latency(5),fallback:tally(column(6).filter(Boolean))});
}
