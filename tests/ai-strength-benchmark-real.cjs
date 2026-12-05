'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const pick=id=>{const r=byId.get(id);assert(r,'missing print '+id);return r;};
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const trainers=['50843','50847','50853','50855','50851','50605','45209'].map(pick);
const used=new Set();
const decks=['超','悪','炎','超'].map((type,i)=>{
 const basic=records.filter(r=>r.category==='pokemon'&&r.facts?.basic===true&&r.facts.types?.some(t=>[type,'無色'].includes(t))&&r.attacks?.length&&r.attacks.every(a=>a.plan)&&r.abilities?.every(a=>a.plan)&&r.attacks.some(a=>Number(a.damage)>0&&a.cost?.every(t=>[type,'無色','C'].includes(t))));
 const selected=[];
 for(const r of [...basic.filter(r=>!used.has(r.deckName)),...basic]){if(selected.some(x=>x.deckName===r.deckName))continue;selected.push(r);if(selected.length===4)break;}
 assert.equal(selected.length,4,'four basic species '+type);
 selected.forEach(r=>used.add(r.deckName));
 const energy=pick({'超':'49463','悪':'49465','炎':'49460'}[type]);
 const cards=[...selected.map(r=>entry(r,4)),...trainers.map(r=>entry(r,4)),entry(energy,16)];
 assert.equal(cards.reduce((s,c)=>s+c.count,0),60);
 return {id:'strength-fixture-'+i,name:'比較検証 '+type+' '+(i+1),cards};
});
assert.equal(new Set(decks.map(d=>JSON.stringify(d.cards))).size,4);
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const code=fs.readFileSync('ui/mobile.js','utf8').split('// AI_BENCHMARK_BEGIN')[1].split('// AI_BENCHMARK_END')[0];
const run=vm.runInNewContext(code+';runStrengthBenchmark');
(async()=>{
 const seeds=Array.from({length:25},(_,i)=>Math.imul(i+1,2654435761)>>>0);
 const result=await run({engine,decks,seeds,progress:r=>{if(r.attempted%4===0)console.log(JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}));}});
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/ai-strength-100.json',JSON.stringify({scope:'synthetic legal comparison decks; not player decks or adoption',decks,seeds,result},null,2));
 assert.equal(result.attempted,100);assert.equal(result.wins+result.losses+result.unfinished,100);
 assert.equal(result.unfinished,0,JSON.stringify(result.errors));
 console.log('PASS 100 real matches',JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1;});
