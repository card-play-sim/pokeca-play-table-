'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const archive='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const receipt=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(archive+'/v260-pre-attack-paired-8.json.br')));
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
async function verify(step,original){
 const row=receipt.rows[step],who=row.actor,baseline=setup(clone(original)),candidate=setup(clone(original));
 const q=e.getAIPolicyOptions(candidate.get(),who);
 assert.equal(json(q.observation),json(row.observation));
 const own=q.observation.players.find(p=>p.id===who),normal=legalSame(q.legalActions,row.chosen);
 assert(normal&&normal.type==='attack_turn');
 const item=own.hand.find(c=>c.name==='プレシャスキャリー');assert(item);
 const choices=q.legalActions.filter(a=>a.type==='play_item'&&a.cardId===(item.id||item.cardId));
 assert(choices.length,'no legal bench search');
 // The acting player may choose identities only through an authorized
 // search-selection menu. Never pass unredacted deck contents to policy.
 const count=a=>a.selections?.cards?.length||0;
 const search=[...choices].sort((a,b)=>count(b)-count(a))[0];
 const beforeBench=own.bench.length;
 await dispatch(candidate,who,search);
 let selectionSteps=0;
 while(candidate.get().pendingReferenceChoice||candidate.get().pendingPrizeSelection){
  assert(selectionSteps++<20);
  const acting=actor(candidate.get());assert.equal(acting,who);
  const menu=e.getAIPolicyOptions(candidate.get(),acting).legalActions;
  const pick=[...menu].sort((a,b)=>count(b)-count(a))[0];
  assert(pick);await dispatch(candidate,acting,pick);
 }
 const p=candidate.get().players.find(x=>x.id===who);
 const newBench=p.bench.filter(c=>!own.bench.some(b=>(b.id||b.cardId)===(c.id||c.cardId))).map(c=>c.name);
 assert.equal(candidate.get().turnNumber,row.turn);assert.equal(candidate.get().turnPlayer,who);
 assert(!p.hand.some(c=>(c.id||c.cardId)===(item.id||item.cardId)));
 const available=e.getAIPolicyOptions(candidate.get(),who);
 const attack=legalSame(available.legalActions,normal);
 const before=ctx.__attackProof(q.observation,who,normal);
 const after=attack?ctx.__attackProof(available.observation,who,attack):null;
 return {step,turn:row.turn,active:own.active.name,beforeBench,afterBench:p.bench.length,newBench,menuChoices:choices.length,selectionSteps,attackStillLegal:Boolean(attack),before,after};
}
(async()=>{
 const rows=[],spec=receipt.spec,decks=spec.decks.map(id=>data.decks.find(d=>d.id===id));
 const built=e.createReferenceValidationMatch({decks},{rng:rng(spec.seed),firstPlayer:spec.firstPlayer,firstDeck:0});assert(built.ok);
 const s=setup(built.game);
 for(const row of receipt.rows){
  assert.equal(actor(s.get()),row.actor);assert.equal(s.get().turnNumber,row.turn);
  const q=e.getAIPolicyOptions(s.get(),row.actor);
  assert.equal(json(q.observation),json(row.observation),'recorded observation mismatch '+row.step);
  if([57,64,70].includes(row.step))rows.push(await verify(row.step,s.get()));
  await dispatch(s,row.actor,row.chosen);
  assert.equal(json(board(s.get())),json(row.after),'recorded board mismatch '+row.step);
 }
 assert.equal(rows.length,3);assert.equal(s.get().status,'finished');assert.equal(s.get().winner,receipt.winner);
 const report={sourceRun:49114941310,baseline:receipt.baseline,scope:'canonical replay of original loss with independent search branches; legal menu selection only; no full counterfactual win claim',replayedActions:receipt.rows.length,originalWinner:receipt.winner,positions:rows.length,successfulSearches:rows.filter(r=>r.afterBench>r.beforeBench).length,rows};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-bench-search-replay.json',JSON.stringify(report,null,2));console.log(json(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
