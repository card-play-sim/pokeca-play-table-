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
// Diagnose all four recipes before running any holdout games. Missing exact
// prints may only be replaced by the explicit user-approved mapping below.
const holdout=sources.decks.filter(d=>d.split==='holdout');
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
console.log('HOLDOUT_PREFLIGHT '+JSON.stringify(qualification));
assert(preflight.every(x=>x.problems.length===0),'Holdout exact-print qualification failed; no unapproved substitutes or partial scoring');
const decks=preflight.map(x=>x.deck);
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
 const output={candidateCommit:'ec8143635683084a1d3c9a336377ed159b560fd5',controlCommit:'8355a2e0ea0df861611c40409b5bce5d8c8890bc',readinessWins:wins,readinessMatches:total,shard,privacy,crossSeed,mirrorSeed,mirrorIndex,decks:decks.map(d=>({id:d.id,name:d.name,substitutions:d.substitutions})),cross:summarize(cross),mirror:summarize(mirror)};
 fs.mkdirSync('artifacts/combined-tree-holdout',{recursive:true});
 fs.writeFileSync('artifacts/combined-tree-holdout/shard-'+shard+'.json',JSON.stringify(output,null,2));
 console.log('HOLDOUT_SUMMARY '+JSON.stringify(output));
})().catch(e=>{console.error(e);process.exitCode=1;});
