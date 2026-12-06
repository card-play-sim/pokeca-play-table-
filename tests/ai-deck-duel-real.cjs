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
const source=fs.readFileSync('ui/mobile.js','utf8'),coreSrc=source.split('// AI_TRAINING_BEGIN:')[1].split('// AI_TRAINING_END')[0],duelSrc=source.split('// AI_DUEL_BEGIN')[1].split('// AI_DUEL_END')[0];
const {createTrainingCore,runDeckAIDuel}=new Function(coreSrc.slice(coreSrc.indexOf('\n'))+duelSrc+';return {createTrainingCore,runDeckAIDuel};')();
const core=createTrainingCore(engine.chooseBaseline,{getItem:()=>null,setItem:()=>{throw Error('duel must not save training');}});
const players=decks.slice(0,2).map((deck,i)=>({key:deck.id,deck,source:'generated real-catalog test',profile:i?core.nextCandidate(core.standard()):core.standard()}));
(async()=>{const r=await runDeckAIDuel({engine,choose:core.choose,players,games:4,seedFor:i=>[13579,24680][i],progress:x=>console.log('real duel '+x.results.length+'/4')});assert.equal(r.unfinished,0,JSON.stringify(r.results));assert.equal(r.wins.reduce((a,b)=>a+b),4);console.log(JSON.stringify(r));})().catch(e=>{console.error(e);process.exitCode=1;});
