'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const pick=id=>{const r=byId.get(id);assert(r,'missing print '+id);return r;};
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const trainers=['50843','50847','50853','50855','50851','50605','45209'].map(pick);
const decks=['超','悪','炎'].map((type,i)=>{
 const basic=records.filter(r=>r.category==='pokemon'&&r.facts?.basic===true&&r.facts.types?.some(t=>[type,'無色'].includes(t))&&r.attacks?.length&&r.attacks.every(a=>a.plan)&&r.abilities?.every(a=>a.plan)&&r.attacks.some(a=>Number(a.damage)>0&&a.cost?.every(t=>[type,'無色','C'].includes(t))));
 const selected=[];
 for(const r of basic){if(selected.some(x=>x.deckName===r.deckName))continue;selected.push(r);if(selected.length===4)break;}
 assert(selected.length>=2,'basic species '+type);
 const energy=pick({'超':'49463','悪':'49465','炎':'49460'}[type]);
 const cards=[...selected.map(r=>entry(r,4)),...trainers.map(r=>entry(r,4)),entry(energy,60-4*(selected.length+trainers.length))];
 assert.equal(cards.reduce((s,c)=>s+c.count,0),60);
 return {id:'specialist-fixture-'+i,name:'専用AI検証 '+type,cards};
});
const ctx={window:{},performance,console,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const source=fs.readFileSync('ui/mobile.js','utf8'),coreSrc=source.split('// AI_TRAINING_BEGIN:')[1].split('// AI_TRAINING_END')[0],scopeSrc=source.split('// AI_DECK_SCOPE_BEGIN')[1].split('// AI_DECK_SCOPE_END')[0];
const create=new Function(coreSrc.slice(coreSrc.indexOf('\n'))+scopeSrc+';return createDeckTraining;')();
const memory=new Map(),core=create(engine.chooseBaseline,{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},decks[0]);
(async()=>{
 const current=core.standard(),candidate=core.nextCandidate(current);let completed=0;
 const result=await core.train({engine,decks,current,candidate,seedFor:i=>[13579,24680,97531,86420][i],progress:n=>{completed=n;console.log('real specialist match '+n+'/16');}});
 assert([8,16].includes(completed),'real matches did not complete a full group');
 assert.equal(result.results.training.games,4);
 if(result.accepted){core.adopt(result);assert(core.adopted());}else assert.equal(core.adopted(),null);
 console.log(JSON.stringify({decks:decks.map(d=>d.name),completed,result}));
})().catch(e=>{console.error(e);process.exitCode=1;});
