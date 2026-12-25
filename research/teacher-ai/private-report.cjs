'use strict';
// Feed concatenated private-pairs JSON lines on stdin. No hands or card IDs.
const fs=require('node:fs'),assert=require('node:assert/strict');
const games=fs.readFileSync(0,'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s))
 .sort((a,b)=>a.pair-b.pair||a.seat.localeCompare(b.seat));
assert(games.length>=48&&games.length%2===0);
for(const [i,g] of games.entries()){
 assert.equal(g.pair,Math.floor(i/2));
 assert.equal(g.seat,i%2?'you':'ai');
 assert(['ai','you',null].includes(g.winner)&&g.rows.length);
}
function stats(rows){
 const p95=k=>rows.map(x=>x[k]).sort((a,b)=>a-b)[Math.ceil(.95*rows.length)-1];
 const changes={};
 for(const x of rows)if(x[3])changes[x[3]]=(changes[x[3]]||0)+1;
 return {actions:rows.length,changes,decisionP95ms:p95(4),menuP95ms:p95(5),totalP95ms:p95(1),
  timeouts:rows.filter(x=>x[2]).length};
}
const rows=games.flatMap(g=>g.rows);
const wins=games.filter(g=>g.winner===g.seat).length,draws=games.filter(g=>g.winner===null).length;
console.log(JSON.stringify({
 seeds:[730011,730010+games.length/2],games:games.length,wins,losses:games.length-wins-draws,draws,
 full:stats(rows.filter(x=>x[0])),public:stats(rows.filter(x=>!x[0])),
 matches:games.map(({pair,seat,winner,rows})=>({pair,seat,winner,actions:rows.length,
  changes:rows.flatMap((x,i)=>x[3]?[{step:i+1,reason:x[3]}]:[]),timeouts:rows.filter(x=>x[2]).length}))
},null,2));
