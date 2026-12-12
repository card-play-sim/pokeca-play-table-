'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {pairedPlan}=require('./decks.cjs');
const {inspectDecision,classifyWinConversion,hiddenVariants,auditHistoricalIdentifiers}=require('./audit.cjs');
const {stripPrizeIdentifiers:observationForPolicy}=require('./audit.cjs');
const id=(id,hp=100)=>({id,hp,damage:0,attacks:[],energyCards:[]});
function observation(){
 return {status:'active',turnPlayer:'ai',turnNumber:5,pendingPrizeSelection:null,pendingReferenceChoice:null,history:[],
  players:[{id:'you',active:id('rival'),bench:[],hand:[],prizes:1},{id:'ai',active:id('attacker'),bench:[],hand:[],prizes:1}]};
}
const end={type:'end_turn'},attack={type:'attack_turn',attackIndex:0};

test('1000 scheduled matches pair both seats and first players, including mirrors',()=>{
 const plan=pairedPlan(1000,5,259);
 assert.equal(plan.length,1000);
 assert.equal(new Set(plan.map(m=>m.seed)).size,250);
 assert.equal(new Set(plan.map(m=>m.pair.join(','))).size,15);
 for(let i=0;i<1000;i+=4){
  const group=plan.slice(i,i+4);
  assert.equal(new Set(group.map(m=>[m.firstPlayer,m.candidateSeat].join())).size,4);
  assert(group.every(m=>m.seed===group[0].seed&&String(m.pair)===String(group[0].pair)));
 }
});

test('a public exact winning attack produces a witness and a speculative one does not',()=>{
 const g=observation(),after=structuredClone(g);
 const row={observation:g,action:end,candidates:[end,attack],after,result:{ok:true}};
 const runtime={record:()=>({attacks:[{plan:{mechanic:'VANILLA_DAMAGE',commands:['DAMAGE']}}]}),
  previewAIAttack:()=>({exact:true,win:true})};
 assert.deepEqual(inspectDecision(row,runtime),[{type:'missed_immediate_win',certainty:'exact_public_preview',witness:attack}]);
 runtime.previewAIAttack=()=>({exact:false,win:true});
 assert.deepEqual(inspectDecision(row,runtime),[]);
});

test('optional self-knockout, multi-knockout and prize exchange have distinct evidence',()=>{
 const g=observation(),after=structuredClone(g);
 after.status='finished';
 after.winner='you';
 after.players[0].prizes=0;
 after.history=['attacker','reserve'].map(cardId=>({turnNumber:5,type:'knockout',
  details:{playerId:'you',targetPlayerId:'ai',cardId,prizeCount:1}}));
 const action={type:'use_ability',sourceInstanceId:'attacker',abilityId:'self_ko'};
 const runtime={record:()=>({abilities:[{effectId:'self_ko',plan:{selfKnockout:true}}]})};
 const findings=inspectDecision({observation:g,action,candidates:[action,end],after,result:{ok:true}},runtime);
 assert.deepEqual(findings.map(f=>f.type),['multiple_knockouts','prize_exchange','last_pokemon_self_knockout']);
 assert.equal(findings[1].net,-1);
});

test('private prize identifiers are detected and removed from the evaluation copy',()=>{
 const g=observation();
 g.history.push({turnNumber:5,type:'knockout',details:{playerId:'you',prizeCardId:'private',prizeCardIds:['private']}});
 assert.equal(auditHistoricalIdentifiers(g).length,1);
 assert.match(JSON.stringify(g),/private/);
 assert.doesNotMatch(JSON.stringify(observationForPolicy(g).observation),/private/);
 assert.equal(auditHistoricalIdentifiers(g,'you').length,0);
});

test('hidden board variants retain the original state and separate variation sources',()=>{
 const g=observation();
 for(const p of g.players){
  p.deck=[id(p.id+'1'),id(p.id+'2')];
  p.hand=[id(p.id+'3')];
  p.prizeCards=[id(p.id+'4'),id(p.id+'5')];
  p.prizeSlots=p.prizeCards.map(x=>x.id);
 }
 g.referenceRngState=7;
 const before=JSON.stringify(g);
 assert.deepEqual(hiddenVariants(g,'ai').map(([name])=>name),
  ['own_deck_order','opponent_hand_and_deck','face_down_prizes','live_rng']);
 assert.equal(JSON.stringify(g),before);
});

test('a winning action converted later in the same turn is counted as deferral',()=>{
 const missed={actor:'ai',observation:{turnNumber:5},findings:[{type:'missed_immediate_win'}]};
 const converted={actor:'ai',observation:{turnNumber:5},after:{status:'finished',winner:'ai'},findings:[]};
 classifyWinConversion([missed,converted],true);
 assert.equal(missed.findings[0].type,'immediate_win_deferred_and_converted');
 const notConverted={...missed,findings:[{type:'missed_immediate_win'}]};
 classifyWinConversion([notConverted,{...converted,observation:{turnNumber:7}}],true);
 assert.equal(notConverted.findings[0].type,'missed_immediate_win');
 classifyWinConversion([notConverted],false);
 assert.equal(notConverted.findings[0].type,'immediate_win_conversion_unresolved');
});

test('all required stage plans reuse the exact earlier matches and balance policy first player',()=>{
 const full=pairedPlan(1000,5,259);
 for(const n of [10,100,500,1000]){
  const stage=pairedPlan(n,5,259);
  assert.deepEqual(stage,full.slice(0,n));
  assert.equal(stage.filter(m=>m.firstPlayer===m.candidateSeat).length,n/2);
 }
});

test('historical detector replays mixed knockouts and an optional final self-knockout',()=>{
 const {readFileSync}=require('node:fs');
 const {gunzipSync}=require('node:zlib');
 const {loadPolicy}=require('./policy.cjs');
 const {runtime}=loadPolicy('.','standard',true);
 const {knockoutClass}=require('./audit.cjs');
 const fixture=JSON.parse(gunzipSync(readFileSync(require.resolve('./fixtures/historical-knockouts.json.gz'))));
 const counts={};
 for(const row of fixture.cases){
  const actual=inspectDecision(row.input,runtime).filter(f=>['multiple_knockouts','last_pokemon_self_knockout'].includes(f.type));
  assert.deepEqual(actual,row.expected,row.sourceFile+':'+row.step);
  for(const hit of actual){
   const category=knockoutClass(hit,row.actor);
   assert.equal(category,row.category);
   counts[category]=(counts[category]||0)+1;
  }
 }
 assert.deepEqual(counts,{opponent_only:4,both_sides:11,optional_last_pokemon_self_knockout:1});
});

test('confirmed errors, review flags and attack continuations have explicit denominators',()=>{
 const {matchMetrics,summarizeMetrics}=require('./metrics.cjs');
 const row=(turn,action,findings=[])=>({role:'candidate',actor:'ai',observation:{turnPlayer:'ai',turnNumber:turn},
  candidates:[attack,end],action,findings,result:{ok:true}});
 const aggregate=summarizeMetrics([matchMetrics([
  row(2,attack),row(4,attack),row(6,end,[{type:'missed_immediate_win'}]),
  row(10,end,[{type:'off_type_attachment',certainty:'review'}])
 ])]);
 assert.deepEqual(aggregate.candidate,{
  confirmedMisplays:{count:1,total:4,rate:.25},strategicReviewFlags:{count:1,total:4,rate:.25},
  attacksWhenOffered:{count:2,total:4,rate:.5},attackContinuation:{count:1,total:2,rate:.5}
 });
 assert.equal(aggregate.control.attackContinuation.rate,null);
});
