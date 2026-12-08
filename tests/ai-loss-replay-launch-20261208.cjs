// Diagnostic development decks only. Do not use held-out recipes for tuning.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {runLossReplay}=require('./ai-loss-replay-diagnostic-20261208.cjs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const sources=read('tests/fixtures/ai-tournament-deck-sources-20261207.json');
const reports=read('artifacts/tournament/report.json');
const ctx={};vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js','utf8'),ctx);
const api=ctx.PokecaDeckCodeImport;
const catalog=api.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),read('data/deck-building/official-import-verified-extension.json'));
const effects=new Map([...read('data/effect-extensions/compiled.json').records,...read('data/reference-effects/plans.json').records].map(r=>[String(r.officialCardId),r]));
// Diagnose all four recipes before running any holdout games. Missing exact
// prints may only be replaced by the explicit user-approved mapping below.
const holdout=sources.decks.filter(d=>d.split==='development');
assert.equal(holdout.length,4);
const preflight=holdout.map(d=>{
 const problems=[];
 let cards=[];
 const substitutions=[];
 try{
  const evidence=read('artifacts/tournament/'+d.deckCode+'.json');
  const report=reports.find(r=>r.deckCode===d.deckCode);
  assert.match(evidence.sha256,/^[0-9a-f]{64}$/);
  assert.equal(report?.htmlSha256,evidence.sha256);
  const exact=api.parseFields(evidence.fields,d.deckCode);
  // Explicitly authorized print substitutions for the evaluation copy only.
  const replacements=d.deckCode==='8cK8x8-bX4y0k-YaxcYG'?[
   {from:'50967',to:'50843',name:'ハイパーボール',count:2,category:'goods',effectCategory:'item',mechanic:'ULTRA_BALL'},
   {from:'50973',to:'50853',name:'ボスの指令',count:3,category:'support',effectCategory:'supporter',mechanic:'BOSS'}
  ]:[];
  if(report.status!=='EXACT_PRINT_AND_EFFECT_RECORD_PRESENT'){
   assert(replacements.length&&report.status==='BLOCKED','Unexpected intake status');
   const blocked=api.matchCatalog(exact,catalog).cards.filter(c=>c.identityStatus==='BLOCKED');
   assert(blocked.every(c=>replacements.some(p=>p.from===String(c.officialCardId)&&p.count===c.count&&p.category===c.category)),'Unexpected blocked print');
  }
  for(const p of replacements){
   const source=exact.cards.filter(c=>String(c.officialCardId)===p.from);
   assert.equal(source.length,1);assert.equal(source[0].count,p.count);assert.equal(source[0].category,p.category);
   const target=catalog.get(p.to),effect=effects.get(p.to);
   assert.equal(target?.name,p.name);assert.equal(target.category,p.category);
   assert(['H','I','J'].includes(target.regulationMark));
   assert.equal(effect?.deckName,p.name);assert.equal(effect.category,p.effectCategory);
   assert.equal(effect.mainPlan?.mechanic,p.mechanic);
   substitutions.push({...p});
  }
  const adjusted={...exact,cards:exact.cards.map(c=>{
   const p=replacements.find(p=>p.from===String(c.officialCardId));
   return p?{...c,officialCardId:p.to}:c;
  })};
  assert.equal(adjusted.cards.reduce((n,c)=>n+c.count,0),60);
  const matched=api.matchCatalog(adjusted,catalog);
  for(const p of replacements)assert(matched.cards.filter(c=>c.name===p.name).reduce((n,c)=>n+c.count,0)<=4,'Four-copy limit');
  if(matched.blockedCount!==0)problems.push({reason:'EXACT_PRINT_BLOCKED',count:matched.blockedCount});
  for(const c of matched.cards){
   const id=String(c.officialCardId),r=effects.get(id);
   if(!r?.deckName||!r.category||String(r.officialCardId)!==id){
    problems.push({reason:'EFFECT_RECORD_MISSING',officialCardId:id,count:c.count});continue;
   }
   cards.push({name:r.deckName,category:r.category,count:c.count,referenceOfficialCardId:c.officialCardId});
  }
  const count=cards.reduce((a,c)=>a+c.count,0);
  if(count!==60)problems.push({reason:'DECK_SIZE_NOT_60',count});
 }catch(e){problems.push({reason:'EVIDENCE_CHECK_FAILED',message:String(e.message)});}
 return {deck:{id:d.deckCode,name:d.archetype,cards,substitutions},problems};
});
const qualification=preflight.map(x=>({id:x.deck.id,name:x.deck.name,substitutions:x.deck.substitutions,problems:x.problems}));
console.log('DEVELOPMENT_PREFLIGHT '+JSON.stringify(qualification));
assert(preflight.every(x=>x.problems.length===0),'Development exact-print qualification failed; no unapproved substitutes or partial scoring');
const decks=preflight.map(x=>x.deck);
const engineContext={window:{},performance,console,setTimeout};
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert(bundle.includes('window.Pokeca={'));
vm.runInNewContext(bundle.replace('window.Pokeca={',"window.__benchPreview=req('pokeca_reference_effect_runtime');window.Pokeca={"),engineContext);
const engine=engineContext.window.Pokeca;

(async()=>{
 const shard=Number(process.env.TOURNAMENT_PAIR);assert(Number.isInteger(shard)&&shard>=0&&shard<6);
 const seed=Math.imul(1250001+shard,2654435761)>>>0;
 const output=await runLossReplay({engine,decks,seed,shard});
 fs.mkdirSync('artifacts/loss-replay',{recursive:true});
 fs.writeFileSync('artifacts/loss-replay/shard-'+shard+'.json',JSON.stringify(output,null,2));
 console.log('LOSS_REPLAY_SUMMARY '+JSON.stringify(output));
})().catch(e=>{console.error(e);process.exitCode=1;});
