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
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert(bundle.includes('window.Pokeca={'));
vm.runInNewContext(bundle.replace('window.Pokeca={',"window.__benchPreview=req('pokeca_reference_effect_runtime');window.Pokeca={"),engineContext);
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
 // Test actual legal bench actions throughout real games: automatic opening
 // placement can leave no basic in hand at the initial observation.
 const runtime=engineContext.window.__benchPreview;
 // Deterministic scaled damage must match the shared live formula and must
 // refuse composition of a hidden hand, even when dummy cards are supplied.
 const amount=(metric,own,other,extra={})=>runtime.publicScaledAttackAmount({}, {metric,base:20,unit:30,...extra},own,other);
 const own={active:{damage:30},bench:[{damage:20}],handCount:4,hand:[],prizes:4};
 const other={active:{damage:50},bench:[{damage:10}],handCount:7,hand:[{kind:'energy'}],prizes:3};
 assert.equal(amount('opponentCounters',own,other),170);
 assert.equal(amount('ownHand',own,other),140);
 assert.equal(amount('opponentHand',own,other),230);
 assert.equal(amount('ownPokemon',own,other),80);
 assert.equal(amount('opponentTeamCounters',own,other),200);
 assert.equal(amount('ownPrizesTaken',own,other),80);
 assert.equal(amount('opponentCounters',own,other,{subtract:true}),0);
 assert.equal(amount('opponentHandEnergyCount',own,other),null);
 assert.equal(amount('opponentHandTrainerCount',own,other),null);
 assert.equal(amount('unknownMetric',own,other),null);
 assert.equal(amount('opponentHand',own,{...other,hand:[{kind:'trainer'}]}),230);
 console.log('PUBLIC_SCALED_DAMAGE_PASS');

 let benchProof=false,benchOpportunities=0,previewRejected=0;
 function probe(q){
  if(benchProof||q.observation.phase!=='main'||q.observation.pendingPrizeSelection||q.observation.pendingReferenceChoice)return;
  const actor=q.observation.turnPlayer;
  for(const action of q.legalActions.filter(a=>a.type==='bench_basic')){
   benchOpportunities++;
   const before=JSON.stringify(q.observation),next=runtime.previewAITransition(q.observation,actor,action,{tactical:true});
   if(!next){previewRejected++;continue;}
   const p=q.observation.players.find(p=>p.id===actor),n=next.players.find(p=>p.id===actor);
   assert.equal(n.bench.length,p.bench.length+1);
   assert.equal(n.hand.length,p.hand.length-1);
   assert(n.bench.some(c=>(c.id||c.cardId)===action.cardId&&c.enteredTurn===q.observation.turnNumber));
   assert.equal(JSON.stringify(q.observation),before);
   assert.equal(runtime.previewAITransition({...q.observation,referenceRngState:1},actor,action,{tactical:true}),null);
   assert.equal(runtime.previewAITransition(q.observation,actor,{...action,cardId:'missing'},{tactical:true}),null);
   assert(runtime.previewAIDiversePreparations(q.observation,actor,64).some(a=>a.type==='bench_basic'));
   benchProof=true;console.log('PUBLIC_BENCH_PREVIEW_PASS');break;
  }
 }
 // The historical policy must retain its original action menu. The gateway
 // emits the old default first, followed by the newly enumerated payments.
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
 let paymentProof=false,paymentOpportunities=0;
 function probePayment(q){
  if(paymentProof||q.observation.pendingReferenceChoice||q.observation.pendingPrizeSelection)return;
  const actor=q.observation.turnPlayer;
  const choices=q.legalActions.filter(a=>runtime.isFieldEnergyPaymentAttack(q.observation,actor,a));
  const legacy=legacyMenu(q).legalActions.filter(a=>runtime.isFieldEnergyPaymentAttack(q.observation,actor,a));
  if(choices.length<=legacy.length)return;
  paymentOpportunities++;
  const original=JSON.stringify(q);
  const exact=choices.map(a=>runtime.previewAIAttack(q.observation,actor,a,{evaluateKnockout:true,publicEnergyMove:true})).filter(h=>h.exact&&h.energyAfterAttack?.field===true);
  assert.equal(JSON.stringify(q),original);
  if(new Set(exact.map(h=>h.energyAfterAttack.energyIds.length)).size<2)return;
  assert(legacy.length>0&&legacy.length<choices.length);
  paymentProof=true;console.log('REAL_FIELD_PAYMENT_AND_CONTROL_ISOLATION_PASS');
 }
 const seeds=Array.from({length:1},(_,i)=>Math.imul(73001+shard+i,2654435761)>>>0);
 const result=await runStrengthBenchmark({engine,decks,seeds,pairOffset:shard,candidate:q=>{probe(q);probePayment(q);return engine.chooseTacticalCandidate(q);},control:q=>{probe(q);probePayment(q);return control(legacyMenu(q));},progress:r=>console.log('MATCH',JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}))});
 // Mirror matches remove archetype advantage. Each seat uses the exact same
 // 60-card list, with paired first-player assignments and fresh seeds.
 const mirrorIndex=[1,1,0,2,3,1][shard],mirrorDeck=decks[mirrorIndex];
 const mirrorSeeds=[Math.imul(84001+shard,2654435761)>>>0];
 const mirrorDecks=Array.from({length:4},()=>mirrorDeck);
 // Keep a bounded, redacted replay of concrete attachment disagreements.
 // No full game snapshot, hidden cards or RNG state is recorded.
 const attachmentDisagreements=[],retreatDisagreements=[];
 let realCounterSetupProof=false,counterMoveProof=false,counterMoveOpportunities=0,counterTargetProof=false,counterLiveMenuProof=false;
 const rejectedContext={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('/tmp/rejected-reply-policy.bundle.js','utf8'),rejectedContext);
 const rejectedPolicy=rejectedContext.window.Pokeca.chooseTacticalCandidate;
 function traceCandidate(q){
  probe(q);probePayment(q);
  const chosen=engine.chooseTacticalCandidate(q);
  if(shard===2&&!counterMoveProof&&!q.observation.pendingReferenceChoice&&!q.observation.pendingPrizeSelection){
   const g=q.observation,actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
   const field=p=>[p.active,...p.bench].filter(Boolean),id=c=>c?.id||c?.cardId;
   const generated=runtime.previewAICounterTransferMoves(g,actor,12);
   assert(generated.length<=12);
   const live=q.legalActions.filter(a=>generated.some(b=>JSON.stringify(b)===JSON.stringify(a)));
   if(new Set(live.map(a=>a.selections.target[0])).size>1)counterLiveMenuProof=true;
   if(new Set(generated.map(a=>a.selections.target[0])).size>1){
    counterTargetProof=true;
   }
   for(const a of [...q.legalActions.filter(a=>a.type==='use_ability'),...generated]){
    const holder=field(own).find(c=>id(c)===a.sourceInstanceId);
    const plan=runtime.record(holder)?.abilities?.find(e=>e.effectId===a.abilityId)?.plan;
    if(plan?.mechanic!=='ADRENA_BRAIN'||plan.ownRocket)continue;
    const from=field(own).find(c=>id(c)===a.selections?.source?.[0]),to=field(other).find(c=>id(c)===a.selections?.target?.[0]),count=a.selections?.count;
    if(!from||!to||!Number.isInteger(count)||(to.damage||0)+10*count>=to.hp)continue;
    counterMoveOpportunities++;
    const original=JSON.stringify(g),next=runtime.previewAITransition(g,actor,a,{tactical:true});
    assert.equal(JSON.stringify(g),original);
    if(!next)continue;
    const np=next.players.find(p=>p.id===actor),no=next.players.find(p=>p.id!==actor);
    const nf=field(np).find(c=>id(c)===id(from)),nt=field(no).find(c=>id(c)===id(to));
    if(nf?.damage===from.damage-count*10&&nt?.damage===(to.damage||0)+count*10){
     counterMoveProof=true;console.log('REAL_COUNTER_MOVE_PREVIEW_PASS');break;
    }
   }
  }
  if(shard===5&&retreatDisagreements.length<12){
   const rejected=rejectedPolicy(q);
   if(rejected?.type==='retreat'&&JSON.stringify(rejected)!==JSON.stringify(chosen)){
    const g=q.observation,actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
    const describe=c=>c&&({name:c.name,hp:c.hp,damage:c.damage,energy:(c.energyCards||[]).map(e=>e.energyType||e.name)});
    retreatDisagreements.push({turn:g.turnNumber,actor,prizes:[own.prizes,other.prizes],active:describe(own.active),opponent:describe(other.active),stableType:chosen?.type,rejectedTarget:describe(own.bench.find(c=>(c.id||c.cardId)===rejected.benchInstanceId)),cost:rejected.energyIds?.length});
   }
  }
  if(shard===2&&!realCounterSetupProof&&chosen?.type==='attach_energy'){
   const g=q.observation,actor=g.turnPlayer,own=g.players.find(p=>p.id===actor);
   const holder=chosen.target==='active'?own.active:own.bench[chosen.target];
   if(holder&&!runtime.publicCounterTransferReady(g,actor,holder.id||holder.cardId)){
    const after=runtime.previewAITransition(g,actor,chosen,{tactical:true});
    if(after&&runtime.publicCounterTransferReady(after,actor,holder.id||holder.cardId)){
     realCounterSetupProof=true;
     console.log('REAL_COUNTER_TRANSFER_SETUP_PASS '+JSON.stringify({turn:g.turnNumber,holder:holder.name,energy:own.hand[chosen.cardIndex]?.energyType}));
    }
   }
  }
  if(shard!==2||chosen?.type!=='attach_energy'||attachmentDisagreements.length>=12)return chosen;
  const old=control(legacyMenu(q));
  if(old?.type!=='attach_energy'||JSON.stringify(old)===JSON.stringify(chosen))return chosen;
  const g=q.observation,actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
  const describe=c=>c&&({name:c.name,hp:c.hp,damage:c.damage,energy:(c.energyCards||[]).map(e=>e.energyType||e.name),attacks:(c.attacks||[]).map(a=>({name:a.name,cost:a.cost,damage:a.damage}))});
  const route=a=>{
   const projected=runtime.previewAITransition(g,actor,a,{tactical:true});
   return {target:describe(a.target==='active'?own.active:own.bench[a.target]),energy:own.hand[a.cardIndex]?.energyType,
    attacks:projected?runtime.previewAIOptions(projected,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.map(m=>runtime.previewAIAttack(projected,actor,m,{evaluateKnockout:true,publicEnergyMove:true})):[]};
  };
  attachmentDisagreements.push({turn:g.turnNumber,actor,prizes:[own.prizes,other.prizes],active:describe(own.active),bench:own.bench.map(describe),opponent:describe(other.active),old:route(old),chosen:route(chosen)});
  return chosen;
 }
 const mirror=await runStrengthBenchmark({engine,decks:mirrorDecks,seeds:mirrorSeeds,pairOffset:shard,
  candidate:traceCandidate,
  control:q=>{probe(q);probePayment(q);return control(legacyMenu(q));},
  progress:r=>console.log('MIRROR_MATCH',JSON.stringify({deck:mirrorDeck.name,attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}))});
 assert.equal(mirror.attempted,4);assert.equal(mirror.unfinished,0,JSON.stringify(mirror.errors));assert.deepEqual(mirror.errors,[]);
 // Independent fresh seeds: preserve the 48 regression matches and
 // measure transfer to different shuffles without changing the policy.
 const freshSeeds=[Math.imul(150001+shard,2654435761)>>>0];
 const freshMirrorSeeds=[Math.imul(160001+shard,2654435761)>>>0];
 const compare=(lists,seedList)=>runStrengthBenchmark({engine,decks:lists,seeds:seedList,pairOffset:shard,
  candidate:q=>engine.chooseTacticalCandidate(q),control:q=>control(legacyMenu(q)),
  progress:r=>console.log('FRESH_MATCH '+JSON.stringify({attempted:r.attempted,wins:r.wins,losses:r.losses,unfinished:r.unfinished,errors:r.errors}))});
 const fresh=await compare(decks,freshSeeds),freshMirror=await compare(mirrorDecks,freshMirrorSeeds);
 for(const row of [fresh,freshMirror]){assert.equal(row.attempted,4);assert.equal(row.unfinished,0);assert.deepEqual(row.errors,[]);}
 fs.mkdirSync('artifacts/combined-tree-pilot',{recursive:true});
 fs.writeFileSync('artifacts/combined-tree-pilot/shard-'+shard+'.json',JSON.stringify({scope:'development decks only, paired candidate versus predecessor using prior readiness seeds',controlCommit:'8355a2e0ea0df861611c40409b5bce5d8c8890bc',decks:decks.map(d=>({id:d.id,name:d.name})),privacy,seeds,result,benchProof,benchOpportunities,previewRejected,paymentProof,paymentOpportunities,mirrorIndex,mirrorSeeds,mirror,attachmentDisagreements,retreatDisagreements,realCounterSetupProof,counterMoveProof,counterMoveOpportunities,counterTargetProof,counterLiveMenuProof,freshSeeds,freshMirrorSeeds,fresh,freshMirror},null,2));
 console.log('BENCH_PROOF_COUNTS '+JSON.stringify({benchProof,benchOpportunities,previewRejected}));
 console.log('POLICY_TIMING '+JSON.stringify(result.policyTiming));
 console.log('DECISION_CHANGES '+JSON.stringify(result.changes));
 assert.equal(result.attempted,4);assert.equal(result.unfinished,0,JSON.stringify(result.errors));assert.deepEqual(result.errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});
