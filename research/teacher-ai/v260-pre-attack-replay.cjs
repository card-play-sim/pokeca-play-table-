'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const archive='reports/v260-human-strategy-20261213/paired-ten-archive';
const receipt=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(archive+'/v260-paired-4.json.br')));
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const helper=fs.readFileSync('research/teacher-ai/v260-pre-attack-information.cjs','utf8').replace('module.exports={chooseInformationBeforeAttack};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+`
globalThis.__chooseInfo=(i,n,o)=>chooseInformationBeforeAttack(i,n,require('./pokeca_reference_effect_runtime'),o);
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
 const q=e.getAIPolicyOptions(candidate.get(),who),normal=legalSame(q.legalActions,row.normal);
 assert.equal(json(q.observation),json(row.observation),'target observation mismatch');
 assert(normal);
 const before=ctx.__attackProof(q.observation,who,normal);
 assert(before.terminal&&!before.terminal.outcome&&before.attack.exact,'expected nonterminal exact attack');
 const first=ctx.__chooseInfo({observation:q.observation,legalActions:q.legalActions},normal,{expired:()=>false});
 assert.equal(first.type,'use_ability');
 const startingHand=original.players.find(p=>p.id===who).hand.length;
 const startingDeck=original.players.find(p=>p.id===who).deck.length;
 let count=0,choices=0;
 for(let i=0;i<5;i++){
  const current=e.getAIPolicyOptions(candidate.get(),who),attack=legalSame(current.legalActions,normal);
  assert(attack,'original attack lost after information');
  const a=ctx.__chooseInfo({observation:current.observation,legalActions:current.legalActions},attack,{expired:()=>false});
  if(a===attack)break;
  assert.equal(a.type,'use_ability');
  await dispatch(candidate,who,a);choices+=await pending(candidate,who);count++;
  assert.equal(candidate.get().turnPlayer,who);assert.equal(candidate.get().turnNumber,row.turn);
 }
 assert(count>0&&count<5,'no information or excessive loop');
 const p=candidate.get().players.find(p=>p.id===who);
 assert.equal(p.hand.length-startingHand,count,'information hand gain');
 assert.equal(startingDeck-p.deck.length,count,'information deck cost');
 const v=e.getAIPolicyOptions(candidate.get(),who),attack=legalSame(v.legalActions,normal);assert(attack);
 const after=ctx.__attackProof(v.observation,who,attack);
 assert.equal(json(after.terminal),json(before.terminal),'terminal proof changed');
 assert.equal(after.attack.exact,before.attack.exact);assert.equal(after.attack.damage,before.attack.damage);
 assert.equal(json(battle(candidate.get())),json(battle(baseline.get())),'battle changed before attack');
 await dispatch(baseline,who,normal);await pending(baseline);
 await dispatch(candidate,who,attack);await pending(candidate);
 assert.equal(json(battle(candidate.get())),json(battle(baseline.get())),'attack or prize outcome changed');
 assert.equal(candidate.get().status,baseline.get().status);assert.equal(candidate.get().winner,baseline.get().winner);
 const initial=original.players.find(p=>p.id===who).prizes,remaining=candidate.get().players.find(p=>p.id===who).prizes;
 return {step,turn:row.turn,replayed:step,abilities:count,pendingChoices:choices,handGain:count,deckCost:count,attackDamage:after.attack.damage,prizesTaken:initial-remaining,proof:after.terminal,battleOutcomeEqual:true};
}
(async()=>{
 const rows=[];for(const step of [32,54])rows.push(await verify(step));
 const report={sourceRun:49113744452,baseline:receipt.baseline,scope:'canonical replay of two recorded positions; fixed projected choice rule; not a complete new match or timing benchmark',positions:rows.length,replayedActions:rows.reduce((n,r)=>n+r.replayed,0),abilities:rows.reduce((n,r)=>n+r.abilities,0),rows};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-pre-attack-replay.json',JSON.stringify(report,null,2));console.log(json(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
