// Evaluation only. Do not use holdout outcomes to tune this candidate.
// Run with the fixed control/harness and exact-print artifacts from the
// tournament pilot, after the successful 96-match readiness run.
// READINESS_RESULTS must point to the six JSON files from run 47860946342.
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
const decks=sources.decks.filter(d=>d.split==='holdout').map(d=>{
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
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert(bundle.includes('window.Pokeca={'));
vm.runInNewContext(bundle.replace('window.Pokeca={',"window.__benchPreview=req('pokeca_reference_effect_runtime');window.Pokeca={"),engineContext);
const engine=engineContext.window.Pokeca;

const readiness=process.env.READINESS_RESULTS;
assert(readiness,'Missing successful 96-match readiness artifacts');
const rows=fs.readdirSync(readiness).filter(x=>/^shard-[0-5]\.json$/.test(x)).map(x=>read(readiness+'/'+x));
assert.equal(rows.length,6);
const seen=new Set();
let total=0,wins=0;
for(const row of rows){
 assert.equal(row.controlCommit,'8355a2e0ea0df861611c40409b5bce5d8c8890bc');
 assert.equal(row.privacy.length,2);assert(row.privacy.every(p=>p.passed===true));
 for(const seed of [...row.seeds,...row.mirrorSeeds,...row.freshSeeds,...row.freshMirrorSeeds]){assert(!seen.has(seed));seen.add(seed);}
 for(const result of [row.result,row.mirror,row.fresh,row.freshMirror]){
  assert.equal(result.attempted,4);assert.equal(result.unfinished,0);assert.deepEqual(result.errors,[]);
  assert.equal(result.wins+result.losses,4);total+=result.attempted;wins+=result.wins;
 }
}
assert.equal(total,96);assert.equal(seen.size,24);
assert(rows.some(r=>r.benchProof===true));assert(rows.some(r=>r.paymentProof===true));
assert(rows.some(r=>r.realCounterSetupProof===true));
assert(rows.some(r=>r.counterMoveProof===true&&r.counterTargetProof===true&&r.counterLiveMenuProof===true));
(async()=>{
 const shard=Number(process.env.TOURNAMENT_PAIR);
 assert(Number.isInteger(shard)&&shard>=0&&shard<6);
 const historical={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('/tmp/combined-tree-control.bundle.js','utf8'),historical);
 const control=historical.window.Pokeca.chooseTacticalCandidate;
 assert.equal(typeof control,'function');
 const runtime=engineContext.window.__benchPreview;
 const rng=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
 // Opening privacy invariance on held-out decks, before any scoring.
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

 const legacyMenu=q=>{
  const seen=new Set();
  return {...q,legalActions:q.legalActions.filter(a=>{
   const side=q.observation.players.find(p=>p.id===q.observation.turnPlayer);
   const source=a.type==='use_ability'?[side.active,...side.bench].find(c=>(c?.id||c?.cardId)===a.sourceInstanceId):null;
   const plan=source&&runtime.record(source)?.abilities?.find(e=>e.effectId===a.abilityId)?.plan;
   const counter=plan?.mechanic==='ADRENA_BRAIN'&&!plan.ownRocket;
   if(!counter&&!runtime.isFieldEnergyPaymentAttack(q.observation,q.observation.turnPlayer,a))return true;
   const key=counter?JSON.stringify(['counter',a.sourceInstanceId,a.abilityId]):JSON.stringify([a.attackIndex,a.toolAttackId||null,a.evolutionAttackId||null]);
   if(seen.has(key))return false;
   seen.add(key);return true;
  })};
 };

 const crossSeed=Math.imul(250001+shard,2654435761)>>>0;
 const mirrorSeed=Math.imul(260001+shard,2654435761)>>>0;
 assert(!seen.has(crossSeed)&&!seen.has(mirrorSeed)&&crossSeed!==mirrorSeed);
 const mirrorIndex=[0,1,2,3,0,1][shard];
 const compare=(lists,seed)=>runStrengthBenchmark({engine,decks:lists,seeds:[seed],pairOffset:shard,
  candidate:q=>engine.chooseTacticalCandidate(q),control:q=>control(legacyMenu(q))});
 const cross=await compare(decks,crossSeed),mirror=await compare(Array.from({length:4},()=>decks[mirrorIndex]),mirrorSeed);
 for(const result of [cross,mirror]){
  assert.equal(result.attempted,4);assert.equal(result.unfinished,0);assert.deepEqual(result.errors,[]);
  assert.equal(result.wins+result.losses,4);
 }
 // Deliberately retain only aggregate outcomes, not holdout losing decisions.
 const summarize=r=>({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,first:r.first,second:r.second,decks:r.decks,policyTiming:r.policyTiming});
 const output={candidateCommit:'ec8143635683084a1d3c9a336377ed159b560fd5',controlCommit:'8355a2e0ea0df861611c40409b5bce5d8c8890bc',readinessWins:wins,readinessMatches:total,shard,privacy,crossSeed,mirrorSeed,mirrorIndex,decks:decks.map(d=>({id:d.id,name:d.name})),cross:summarize(cross),mirror:summarize(mirror)};
 fs.mkdirSync('artifacts/combined-tree-holdout',{recursive:true});
 fs.writeFileSync('artifacts/combined-tree-holdout/shard-'+shard+'.json',JSON.stringify(output,null,2));
 console.log('HOLDOUT_SUMMARY '+JSON.stringify(output));
})().catch(e=>{console.error(e);process.exitCode=1;});
