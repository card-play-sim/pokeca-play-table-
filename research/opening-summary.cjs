'use strict';
// node research/opening-summary.cjs shard1.jsonl [shard2.jsonl ...]
const fs=require('node:fs'),assert=require('node:assert/strict');
const games=process.argv.slice(2).flatMap(file=>fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)));
const mean=a=>a.length?+(a.reduce((s,x)=>s+Number(x),0)/a.length).toFixed(3):null;
const count=(a,f)=>a.filter(f).length;
const paired=new Set(games.map(g=>g.seed));
assert.equal(games.length,paired.size*2);
for(const seed of paired)for(const seat of ['you','ai'])assert(games.some(g=>g.seed===seed&&g.seat===seat));
console.log({games:games.length,wins:count(games,g=>g.result==='W'),losses:count(games,g=>g.result==='L'),draws:count(games,g=>g.result==='D')});
const times=[];
for(const n of [0,1]){
 const first=games.map(g=>g.firstAttack[n]);
 console.log(n?'candidate':'main',{attackBy4:count(first,x=>x&&x<=4),firstAttack:mean(first.filter(Boolean)),never:count(first,x=>!x)});
 for(const k of ['times','total']){
  const t=games.flatMap(g=>g[k][n]).sort((a,b)=>a-b),p95=t[Math.ceil(t.length*.95)-1];
  console.log(k,{n:t.length,p95,max:t.at(-1),over900:count(t,x=>x>900)});
  if(k==='times')times.push({p95,max:t.at(-1)});
 }
 for(let i=0;i<4;i++){
  const rows=games.map(g=>g.opening[n][i]).filter(Boolean);
  const has=type=>count(rows,r=>r.actions.includes(type));
  const dev=['bench_basic','evolve','attach_energy','play_item','play_supporter'];
  console.log(i+1,JSON.stringify({n:rows.length,idle:count(rows,r=>!r.actions.some(a=>dev.includes(a))),
   supporter:has('play_supporter'),drawLeft:count(rows,r=>r.drawLeft),attach:has('attach_energy'),
   bench:mean(rows.map(r=>r.bench)),three:count(rows,r=>r.bench>=3),evolved:count(rows,r=>r.evolved),
   hand:mean(rows.map(r=>r.hand)),firstDeckEnergy:mean(rows.filter(r=>r.deck===0).map(r=>r.energy))}));
 }
}
assert(games.length>=48&&times[1].p95<=times[0].p95&&times[1].max<=900,'paired standard decision budget');
