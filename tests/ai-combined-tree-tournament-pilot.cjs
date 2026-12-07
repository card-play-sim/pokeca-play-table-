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
 const historical={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('/tmp/combined-tree-control.bundle.js','utf8'),historical);
 const control=historical.window.Pokeca.chooseTacticalCandidate;
 assert.equal(typeof control,'function');
 const rng=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
 // Opening privacy invariance on actual development decks, no holdout scoring.
 const privacy=[];
 for(const firstPlayer of ['you','ai']){
  const firstDeck=shard%4,secondDeck=(firstDeck+1)%4;
  const built=engine.createReferenceValidationMatch({decks:[decks[firstDeck],decks[secondDeck]]},{rng:rng(980001+shard),firstPlayer,firstDeck:0});
  assert(built.ok);
  const game=built.game,copy=JSON.parse(JSON.stringify(game));
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const p=copy.players.find(x=>x.id===actor),o=copy.players.find(x=>x.id!==actor);
  p.deck.reverse();o.deck.reverse();
  copy.referenceRngState=((copy.referenceRngState||0)^0x5a5a5a5a)>>>0;
  if(o.hand.length&&o.deck.length)[o.hand[0],o.deck[0]]=[o.deck[0],o.hand[0]];
  const a=engine.getAIPolicyOptions(game,actor),b=engine.getAIPolicyOptions(copy,actor);
  assert.equal(a.truncated,false);assert.equal(b.truncated,false);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.equal(JSON.stringify(engine.chooseTacticalCandidate(a)),JSON.stringify(engine.chooseTacticalCandidate(b)));
  privacy.push({firstPlayer,actor,passed:true});
 }
 const seeds=Array.from({length:1},(_,i)=>Math.imul(73001+shard+i,2654435761)>>>0);
 const result=await runStrengthBenchmark({engine,decks,seeds,pairOffset:shard,candidate:engine.chooseTacticalCandidate,control,progress:r=>console.log('MATCH',JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}))});
 fs.mkdirSync('artifacts/combined-tree-pilot',{recursive:true});
 fs.writeFileSync('artifacts/combined-tree-pilot/shard-'+shard+'.json',JSON.stringify({scope:'development decks only, paired candidate versus predecessor using prior readiness seeds',controlCommit:'8355a2e0ea0df861611c40409b5bce5d8c8890bc',decks:decks.map(d=>({id:d.id,name:d.name})),privacy,seeds,result},null,2));
 assert.equal(result.attempted,4);assert.equal(result.unfinished,0,JSON.stringify(result.errors));assert.deepEqual(result.errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});
