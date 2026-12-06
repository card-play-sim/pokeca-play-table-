'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const receipts=JSON.parse(fs.readFileSync('reports/ai-decision-quality-20261204.json','utf8'));
const ctx={window:{},performance,Math:Object.create(Math),console,setTimeout};
ctx.Math.random=()=>{throw Error('AI ranking consumed RNG');};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
for(const r of receipts.replays){
 const before=JSON.stringify(r.observation),legal=JSON.stringify(r.legalActions);
 const selected=ctx.window.Pokeca.chooseBaseline({observation:r.observation,legalActions:r.legalActions});
 assert.equal(JSON.stringify(selected),JSON.stringify(r.after),'replay seed '+r.seed+' turn '+r.turn);
 assert.equal(JSON.stringify(r.observation),before);assert.equal(JSON.stringify(r.legalActions),legal);
}
assert.equal(receipts.replays.length,13);
console.log('PASS 13 fixed-deck decision replays without RNG or board mutation');

{
 const engine=ctx.window.Pokeca;
 const state={referenceEffectValidation:true,referenceRngState:123456,history:[],players:[
  {id:'you',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]},
  {id:'ai',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]}
 ]};
 const before=JSON.stringify(state);
 const make=g=>engine.createUIPort({getGame:()=>g,setGame:()=>{throw Error('unexpected mutation');}});
 // Only port construction generates a research-log session ID. Keep the
 // random prohibition active for all observation and ranking operations.
 const forbidRandom=ctx.Math.random;
 let a,b;
 try{
  ctx.Math.random=()=>0.5;
  a=make(state);b=make({...state,referenceRngState:987654});
 }finally{ctx.Math.random=forbidRandom;}
 for(const actor of ['you','ai']){
  const x=a.getView(actor),y=b.getView(actor);
  assert.equal(Object.hasOwn(x,'referenceRngState'),false);
  assert.equal(JSON.stringify(x),JSON.stringify(y));
 }
 assert.equal(a.getSnapshot().referenceRngState,123456);
 assert.equal(b.getSnapshot().referenceRngState,987654);
 assert.equal(JSON.stringify(state),before);
}
console.log('PASS private RNG redaction, both viewers, snapshot preserved');

{
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const pick=id=>{const r=byId.get(id);assert(r,'missing print '+id);return r;};
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const trainers=['50843','50847','50853','50855','50851','50605','45209'].map(pick);
// Deterministic, distinct test-only decks. Use actual registered prints; do
// not silently duplicate the first Psychic deck when its species pool is small.
const specs=[
 ['超',['45202','45746','46248','46559']],
 ['悪',['45202','46559','47465','49694']],
 ['炎',['45202','46559','49694']],
 ['超',['45746','46248','46559','49694']]
];
const decks=specs.map(([type,ids],i)=>{
 const selected=ids.map(pick);
 assert.equal(new Set(selected.map(r=>r.deckName)).size,selected.length);
 for(const r of selected){
  assert(r.category==='pokemon'&&r.facts?.basic===true&&r.facts.types?.some(t=>[type,'無色'].includes(t))&&r.attacks?.length&&r.attacks.every(a=>a.plan)&&r.abilities?.every(a=>a.plan)&&r.attacks.some(a=>Number(a.damage)>0&&a.cost?.every(t=>[type,'無色','C'].includes(t))),'invalid benchmark print '+r.officialCardId);
 }
 const energy=pick({'超':'49463','悪':'49465','炎':'49460'}[type]);
 const cards=[...selected.map(r=>entry(r,4)),...trainers.map(r=>entry(r,4)),entry(energy,60-selected.length*4-trainers.length*4)];
 assert.equal(cards.reduce((s,c)=>s+c.count,0),60);
 return {id:'strength-fixture-'+i,name:'比較検証 '+type+' '+(i+1),cards};
});
assert.equal(new Set(decks.map(d=>JSON.stringify(d.cards))).size,4);

 const sandbox={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
 const engine=sandbox.window.Pokeca;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const checked=new Set();
 for(let i=1;i<=25&&checked.size<2;i++)for(const firstPlayer of ['you','ai']){
  if(checked.has(firstPlayer))continue;
  let n=Math.imul(i,2654435761)>>>0;
  const built=engine.createReferenceValidationMatch({decks:[decks[0],decks[1]]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;},firstPlayer,firstDeck:0});
  if(!built.ok)continue;
  const game=built.game,actor=game.turnPlayer;
  if(actor!==firstPlayer||game.pendingReferenceChoice||game.pendingPrizeSelection)continue;
  const own=game.players.find(p=>p.id===actor);
  const poffin=own.hand.find(c=>engine.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='POFFIN');
  if(!poffin)continue;
  const variant=clone(game);variant.players.find(p=>p.id===actor).deck.reverse();
  const before=JSON.stringify(game),after=JSON.stringify(variant);
  const select=g=>engine.getLegalActions(g,actor).actions.find(a=>a.cardId===(poffin.id||poffin.cardId)&&a.type==='play_item');
  const a=select(game),b=select(variant);
  if(!a?.selections?.cards?.length)continue;
  assert.deepEqual(JSON.stringify(a),JSON.stringify(b),'Poffin selection must not depend on hidden deck order: '+actor);
  assert.equal(JSON.stringify(game),before);assert.equal(JSON.stringify(variant),after);
  checked.add(actor);
 }
 assert.equal(checked.size,2,'Poffin search coverage for both seats');
 console.log('PASS Poffin search order invariance on actual legal actions for both seats');
}
