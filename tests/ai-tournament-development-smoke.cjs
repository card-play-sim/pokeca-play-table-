'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {runStrengthBenchmark}=require('./ai-strength-benchmark-harness.cjs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const sources=read('tests/fixtures/ai-tournament-deck-sources-20261207.json');
const reports=read('artifacts/tournament/report.json');
const ctx={};vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js','utf8'),ctx);
const api=ctx.PokecaDeckCodeImport;
const catalog=api.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),read('data/deck-building/official-import-verified-extension.json'));
const effects=new Map([...read('data/effect-extensions/compiled.json').records,...read('data/reference-effects/plans.json').records].map(r=>[String(r.officialCardId),r]));
const decks=sources.decks.filter(d=>d.split==='development').map(d=>{
 const evidence=read('artifacts/tournament/'+d.deckCode+'.json');
 assert.match(evidence.sha256,/^[0-9a-f]{64}$/);
 assert.equal(reports.find(r=>r.deckCode===d.deckCode)?.htmlSha256,evidence.sha256);
 assert.equal(reports.find(r=>r.deckCode===d.deckCode)?.status,'EXACT_PRINT_AND_EFFECT_RECORD_PRESENT');
 const exact=api.parseFields(evidence.fields,d.deckCode);
 const matched=api.matchCatalog(exact,catalog);
 assert.equal(matched.blockedCount,0);
 const cards=matched.cards.map(c=>{
  const r=effects.get(String(c.officialCardId));assert(r?.deckName&&r.category,'Missing effect record '+c.officialCardId);
  assert.equal(String(r.officialCardId),c.officialCardId);
  return {name:r.deckName,category:r.category,count:c.count,referenceOfficialCardId:c.officialCardId};
 });
 assert.equal(cards.reduce((a,c)=>a+c.count,0),60);
 return {id:d.deckCode,name:d.archetype,cards};
});
assert.equal(decks.length,4);
const engineContext={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),engineContext);
const engine=engineContext.window.Pokeca;
(async()=>{
 const shard=Number(process.env.TOURNAMENT_PAIR);
 assert(Number.isInteger(shard)&&shard>=0&&shard<6);
 const seed=Math.imul(73001+shard,2654435761)>>>0;
 const result=await runStrengthBenchmark({engine,decks,seeds:[seed],pairOffset:shard,candidate:engine.chooseTacticalCandidate,control:engine.chooseTacticalCandidate,progress:r=>console.log('MATCH',JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}))});
 fs.mkdirSync('artifacts/tournament-smoke',{recursive:true});
 fs.writeFileSync('artifacts/tournament-smoke/pair-'+shard+'.json',JSON.stringify({scope:'development decks, published AI self-play readiness only',decks:decks.map(d=>({id:d.id,name:d.name})),seed,result},null,2));
 assert.equal(result.attempted,4);assert.equal(result.unfinished,0,JSON.stringify(result.errors));assert.equal(result.wins,2);assert.equal(result.losses,2);assert.deepEqual(result.errors,[]);assert.deepEqual(result.changes,{});
})().catch(e=>{console.error(e);process.exitCode=1;});
