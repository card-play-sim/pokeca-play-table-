'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {pairedPlan}=require('./decks.cjs');
const {inspectDecision,classifyWinConversion,hiddenVariants,auditHistoricalIdentifiers}=require('./audit.cjs');
const {observationForPolicy}=require('./match.cjs');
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
});
