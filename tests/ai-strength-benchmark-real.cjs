'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map([...JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json','utf8')).records,...records].map(r=>[r.officialCardId,r]));
const pick=id=>{const r=byId.get(id);assert(r,'missing print '+id);return r;};
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const trainers=['50843','50847','50853','50855','50851','50605','45209'].map(pick);
// Deterministic, distinct test-only decks. Use actual registered prints; do
// not silently duplicate the first Psychic deck when its species pool is small.
const specs=[
 {types:['超'],basic:['45202','45746','46248','46559'],evolutions:['46791']},
 {types:['悪'],basic:['45202','46559','47465','49694'],evolutions:[]},
 {types:['炎'],basic:['45202','46559','49694'],evolutions:[]},
 {types:['炎','超'],basic:['45770','46248','46559','49694'],evolutions:['49263','49264']}
];
const buildDecks=(specs,suite)=>specs.map(({types,basic,evolutions,trainerIds},i)=>{
 const selected=basic.map(pick),stages=evolutions.map(pick);
 assert.equal(new Set([...selected,...stages].map(r=>r.deckName)).size,selected.length+stages.length);
 for(const r of selected){
  assert(r.category==='pokemon'&&r.facts?.basic===true&&r.attacks?.length&&r.attacks.every(a=>a.plan)&&r.abilities?.every(a=>a.plan)&&r.attacks.some(a=>Number(a.damage)>0&&a.cost?.every(t=>[...types,'無色','C'].includes(t))),'invalid benchmark print '+r.officialCardId);
 }
 for(const r of stages)assert([...selected,...stages].some(p=>p.deckName===r.facts.evolvesFrom)&&
  r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan),'invalid benchmark evolution '+r.officialCardId);
 const cards=[...selected.map(r=>entry(r,4)),...stages.map(r=>entry(r,3)),
  ...(trainerIds?trainerIds.map(pick):trainers).map(r=>entry(r,stages.length?3:4))];
 const remaining=60-cards.reduce((s,c)=>s+c.count,0);
 const energyIds={'超':'49463','悪':'49465','炎':'49460','水':'49461','雷':'49462','闘':'49464'};
 types.forEach((type,index)=>cards.push(entry(pick(energyIds[type]),Math.floor(remaining/types.length)+(index<remaining%types.length?1:0))));
 assert.equal(cards.reduce((s,c)=>s+c.count,0),60);
 return {id:'strength-fixture-'+suite+'-'+i,name:'比較検証 '+types.join('/')+' '+(i+1),cards};
});
const decks=buildDecks(specs,'core');
const extraTrainers=['50843','50847','50853','44513','45430','45429','45209'];
const alternateDecks=buildDecks([
 {types:['水'],basic:['50787','50796','47162','47492'],evolutions:['50870','50871','48368'],trainerIds:extraTrainers},
 {types:['雷'],basic:['44451','49596','45406','49593'],evolutions:['47166','49597'],trainerIds:extraTrainers},
 {types:['悪'],basic:['45796','47465','47165','50685'],evolutions:['45797'],trainerIds:['50843','50847','50853','44515','45429','47097','45209']},
 {types:['闘'],basic:['48260','46449','50684','50037'],evolutions:['45494'],trainerIds:extraTrainers}
],'diverse');
assert.equal(new Set([...decks,...alternateDecks].map(d=>JSON.stringify(d.cards))).size,8);
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const {runStrengthBenchmark:run}=require('./ai-strength-benchmark-harness.cjs');
 // Check the actual AI boundary, not just a hand-crafted policy observation.
 // Only hidden zones are changed; the public field, counts and actor hand stay fixed.
 const clone=x=>JSON.parse(JSON.stringify(x));
 function auditHiddenInformation(seeds,fixtures=[decks[0],decks[1]]){
  const failures=[];let checked=0,legalChecked=0;
  for(const seed of seeds.slice(0,4))for(const firstPlayer of ['you','ai']){
   let n=seed>>>0;
   const built=engine.createReferenceValidationMatch({decks:fixtures},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;},firstPlayer,firstDeck:0});
   if(!built.ok){failures.push({seed,firstPlayer,stage:'build'});continue;}
   const game=built.game,actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer,variant=clone(game);
   const own=variant.players.find(p=>p.id===actor),opp=variant.players.find(p=>p.id!==actor);
   own.deck.reverse();opp.deck.reverse();
   variant.referenceRngState=((variant.referenceRngState||0)^0x5a5a5a5a)>>>0;
   // Initial boards have no revealed prizes; vary hidden prize identities as well.
   for(const p of [own,opp])if(!Object.keys(p.referenceFaceUpPrizes||{}).length){
    p.prizeCards.reverse();
    if(Array.isArray(p.prizeSlots)){
     const slots=p.prizeSlots.map((id,i)=>id?i:-1).filter(i=>i>=0);
     const ids=slots.map(i=>p.prizeSlots[i]).reverse();slots.forEach((i,j)=>p.prizeSlots[i]=ids[j]);
    }
   }
   if(opp.hand.length&&opp.deck.length)[opp.hand[0],opp.deck[0]]=[opp.deck[0],opp.hand[0]];
   const view=g=>engine.createUIPort({getGame:()=>g,setGame:()=>{}}).getView(actor);
   const a=view(game),b=view(variant);
   const observed=a.players.find(p=>p.id===actor),other=a.players.find(p=>p.id!==actor);
   checked++;
   if(other.hand.length||other.deck.length||other.prizeCards.length||observed.deck.length||observed.prizeCards.length)failures.push({seed,firstPlayer,stage:'redaction'});
   if(JSON.stringify(a)!==JSON.stringify(b))failures.push({seed,firstPlayer,stage:'observation-invariance'});
   const la=engine.getLegalActions(game,actor),lb=engine.getLegalActions(variant,actor);
   if(la.truncated||lb.truncated||!la.actions.length||!lb.actions.length){failures.push({seed,firstPlayer,stage:'legal-coverage'});continue;}
   legalChecked++;
   if(JSON.stringify(la.actions)!==JSON.stringify(lb.actions))failures.push({seed,firstPlayer,stage:'legal-action-invariance'});
   const policyA=engine.getAIPolicyOptions(game,actor),policyB=engine.getAIPolicyOptions(variant,actor);
   if(JSON.stringify(policyA)!==JSON.stringify(policyB))failures.push({seed,firstPlayer,stage:'policy-input-invariance'});
   const hidden=new Set([...game.players.flatMap(p=>[...p.deck,...p.prizeCards,...(p.id===actor?[]:p.hand)])].map(c=>c.id||c.cardId));
   const containsHidden=value=>typeof value==='string'?hidden.has(value):Boolean(value&&typeof value==='object'&&Object.values(value).some(containsHidden));
   if(policyA.legalActions.some(containsHidden))failures.push({seed,firstPlayer,stage:'undeclared-choice-identity'});
   for(const policy of [engine.chooseBaseline,engine.choosePreparationCandidate,engine.chooseStandardCandidate,engine.chooseStrategicCandidate,engine.chooseTacticalCandidate]){
    if(JSON.stringify(policy(policyA))!==JSON.stringify(policy(policyB)))failures.push({seed,firstPlayer,stage:'decision-invariance'});
   }
  }
  return {checked,legalChecked,failures};
 }

if (require.main === module) (async()=>{
 const requested=Number(process.env.AI_BENCHMARK_GAMES||100);
 assert([100,1000].includes(requested),'Use a 100- or 1,000-game benchmark');
 const shard=process.env.AI_BENCHMARK_SHARD===undefined?null:Number(process.env.AI_BENCHMARK_SHARD);
 assert(shard===null||(requested===100&&Number.isInteger(shard)&&shard>=0&&shard<20),'Invalid benchmark shard');
 const games=shard===null?requested:shard<5?20:60;
 const offset=shard===null?0:shard<5?5*shard:25+15*(shard-5);
 const seeds=Array.from({length:games/4},(_,i)=>Math.imul(offset+i+1,2654435761)>>>0);
 const mode=process.env.AI_BENCHMARK_POLICY||'standard';
 assert(['standard','strategic','tactical'].includes(mode),'Unknown benchmark candidate');
 const audits=[auditHiddenInformation(seeds)];
 if(mode==='tactical')audits.push(auditHiddenInformation(seeds,[alternateDecks[0],alternateDecks[2]]));
 const privacy={checked:audits.reduce((s,a)=>s+a.checked,0),legalChecked:audits.reduce((s,a)=>s+a.legalChecked,0),failures:audits.flatMap(a=>a.failures)};
 console.log('AI hidden information audit',JSON.stringify(privacy));
 assert.equal(privacy.checked,8*audits.length);assert.equal(privacy.legalChecked,8*audits.length);assert.deepEqual(privacy.failures,[]);
 if(process.env.AI_BENCHMARK_AUDIT_ONLY==='1')return;
 let control=engine.chooseBaseline,controlCommit=null;
 if(mode==='tactical'){
  controlCommit='b914628c6039c58adb434a6a0a9d3063f07f6d44';
  const bundle=require('node:child_process').execFileSync('git',['show',controlCommit+':ui/engine.bundle.js'],
   {encoding:'utf8',maxBuffer:64*1024*1024});
  const historical={window:{},performance,console,setTimeout};
  vm.runInNewContext(bundle,historical);
  control=historical.window.Pokeca.chooseStrategicCandidate;
  assert.equal(typeof control,'function');
 }
 const candidate={standard:engine.chooseStandardCandidate,strategic:engine.chooseStrategicCandidate,tactical:engine.chooseTacticalCandidate}[mode];
 const result=await run({engine,decks,seeds,pairOffset:offset,candidate,control,alternateDecks:mode==='tactical'?alternateDecks:undefined,
  progress:r=>{
   if(r.attempted%(games===100?4:20)===0)console.log(JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}));
  }});
 fs.mkdirSync('artifacts',{recursive:true});
 fs.writeFileSync('artifacts/ai-strength-'+(shard===null?games:'block-'+shard)+'.json',JSON.stringify({scope:'synthetic legal comparison decks',candidate:mode,controlCommit,decks,alternateDecks:mode==='tactical'?alternateDecks:undefined,seeds,result,privacy},null,2));
 assert.equal(result.attempted,games);assert.equal(result.wins+result.losses+result.unfinished,games);
 assert.equal(result.unfinished,0,JSON.stringify(result.errors));
 console.log('PASS '+games+' real matches',JSON.stringify(result));
})().catch(e=>{console.error(e);process.exitCode=1;});

module.exports = { decks, alternateDecks };
