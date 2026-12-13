'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const archive='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const receipt=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(archive+'/v260-pre-attack-paired-7.json.br')));
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const helper=fs.readFileSync('research/teacher-ai/v260-prize-retreat.cjs','utf8').replace('module.exports={choosePrizeRetreat};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+`
globalThis.__chooseRetreat=(i,n,o)=>choosePrizeRetreat(i,n,require('./pokeca_reference_effect_runtime'),{...o,exchange:publicExchange});
globalThis.__attackProof=(g,actor,a)=>{
 const runtime=require('./pokeca_reference_effect_runtime');
 return {terminal:runtime.previewAITerminal(g,actor,a),attack:runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true})};
};
`+'\n})();\n'+needle),ctx);
const e=ctx.window.Pokeca,json=JSON.stringify,clone=v=>JSON.parse(json(v));
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const board=g=>g.players.map(p=>({id:p.id,prizes:p.prizes,deck:p.deck.length,hand:p.hand.length,active:p.active?.name,bench:p.bench.map(c=>({name:c.name,damage:c.damage,energy:c.energyCards?.map(x=>x.energyType||x.name)}))}));
const battle=g=>g.players.map(p=>({id:p.id,prizes:p.prizes,active:p.active?{name:p.active.name,damage:p.active.damage,energy:p.active.energyCards?.map(c=>c.energyType||c.name)}:null,bench:p.bench.map(c=>({name:c.name,damage:c.damage,energy:c.energyCards?.map(x=>x.energyType||x.name)}))}));
const legalSame=(actions,chosen)=>actions.find(a=>json(a)===json(chosen));
function setup(g){return {get:()=>g,port:e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}})};}
async function dispatch(s,who,chosen){
 const result=await e.chooseAndDispatch(s.port,who,q=>{
  assert(!Object.hasOwn(q.observation,'referenceRngState'));
  assert(q.observation.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===who||!p.hand?.length&&!p.strategyDeckProfile)));
  assert(!q.truncated);
  const a=chosen?legalSame(q.legalActions,chosen):q.legalActions[0];
  assert(a,'requested action missing from canonical menu: '+json(chosen));return a;
 });
 assert(result.ok&&!result.aiDiagnostic?.truncated,json(result.errors??result.aiDiagnostic));
}
async function pending(s,expectedActor=null){
 let count=0;
 while(s.get().pendingReferenceChoice||s.get().pendingPrizeSelection){
  assert(count<20,'pending choice loop');
  const who=actor(s.get());
  if(expectedActor!==null)assert.equal(who,expectedActor,'unexpected actor during information ability');
  // Fixed first projected legal choice for both branches; no hidden search.
  await dispatch(s,who,null);count++;
 }
 return count;
}
async function restore(step){
 const spec=receipt.spec,decks=spec.decks.map(id=>data.decks.find(d=>d.id===id));
 const built=e.createReferenceValidationMatch({decks},{rng:rng(spec.seed),firstPlayer:spec.firstPlayer,firstDeck:0});
 assert(built.ok);
 const s=setup(built.game);
 for(const row of receipt.rows.slice(0,step)){
  assert.equal(actor(s.get()),row.actor);assert.equal(s.get().turnNumber,row.turn);
  const q=e.getAIPolicyOptions(s.get(),row.actor);
  assert.equal(json(q.observation),json(row.observation),'pre-action observation mismatch at '+row.step);
  await dispatch(s,row.actor,row.chosen);
  assert.equal(json(board(s.get())),json(row.after),'replay board mismatch at '+row.step);
 }
 return s.get();
}
async function verify(step){
 const row=receipt.rows[step],who=row.actor,original=await restore(step);
 const baseline=setup(clone(original)),candidate=setup(clone(original));
 const q=e.getAIPolicyOptions(candidate.get(),who),normal=legalSame(q.legalActions,row.chosen);
 assert.equal(json(q.observation),json(row.observation),'target observation mismatch');assert(normal);
 const before=ctx.__attackProof(q.observation,who,normal);
 assert.equal(before.terminal.taken,0);assert.equal(before.attack.damage,30);assert(before.attack.exact&&!before.terminal.outcome);
 const a=ctx.__chooseRetreat({observation:q.observation,legalActions:q.legalActions},normal,{expired:()=>false});assert.equal(a.type,'retreat');
 const side=s=>s.get().players.find(p=>p.id===who);
 const rival=s=>s.get().players.find(p=>p.id!==who);
 const ident=c=>c?.id||c?.cardId;
 const startingActive=side(candidate).active.name,initialPrizes=side(candidate).prizes;
 const target=side(candidate).bench.find(c=>ident(c)===a.benchInstanceId);assert(target);
 const targetName=target.name;
 const payment=a.energyIds||[];assert.equal(payment.length,1);
 const oldActiveId=ident(side(candidate).active);
 const oldEnergy=side(candidate).active.energyCards.map(ident);
 assert(payment.every(id=>oldEnergy.includes(id)));
 const defenderId=ident(rival(candidate).active),defenderName=rival(candidate).active.name;
 const defenderDamage=rival(candidate).active.damage;
 await dispatch(candidate,who,a);
 assert.equal(ident(side(candidate).active),a.benchInstanceId);
 const oldActive=side(candidate).bench.find(c=>ident(c)===oldActiveId);assert(oldActive);
 assert(payment.every(id=>!oldActive.energyCards.map(ident).includes(id)));
 assert(payment.every(id=>side(candidate).discard.some(c=>ident(c)===id)));
 assert.equal(candidate.get().turnPlayer,who);assert.equal(candidate.get().turnNumber,row.turn);
 const v=e.getAIPolicyOptions(candidate.get(),who);
 const moves=v.legalActions.filter(x=>x.type==='attack_turn');
 const attack=moves.find(m=>{const p=ctx.__attackProof(v.observation,who,m);return p.attack.exact&&p.attack.damage===220&&p.terminal?.taken===2&&!p.terminal.outcome;});
 assert(attack,'expected legal 220 damage attack after retreat');
 await dispatch(candidate,who,attack);const choices=await pending(candidate);
 await dispatch(baseline,who,normal);await pending(baseline);
 const taken=initialPrizes-side(candidate).prizes,baselineTaken=initialPrizes-side(baseline).prizes;
 assert.equal(taken,2);assert.equal(baselineTaken,0);
 assert(![rival(candidate).active,...rival(candidate).bench].some(c=>ident(c)===defenderId),'defender was not knocked out');
 assert.equal(ident(rival(baseline).active),defenderId);assert.equal(rival(baseline).active.damage-defenderDamage,30);
 assert.notEqual(candidate.get().winner,rival(candidate).id);
 return {step,turn:row.turn,replayed:step,startingActive,targetName,defenderName,payment:payment.length,baselineDamage:30,candidateDamage:220,baselinePrizes:baselineTaken,candidatePrizes:taken,pendingChoices:choices,actualKnockout:true};
}
(async()=>{
 const rows=[];for(const step of [50,52])rows.push(await verify(step));
 const report={sourceRun:49114941310,baseline:receipt.baseline,scope:'canonical replay of two independent recorded positions; fixed projected choice rule; not a complete new match or timing benchmark',positions:rows.length,replayedActions:rows.reduce((n,r)=>n+r.replayed,0),prizes:rows.reduce((n,r)=>n+r.candidatePrizes,0),rows};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-prize-retreat-replay.json',JSON.stringify(report,null,2));console.log(json(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
