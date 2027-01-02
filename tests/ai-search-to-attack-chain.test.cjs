'use strict';
// Public official-print regression, not a captured person's board or deck.
// Extend the public tournament baseline with a different evolution line to
// exercise the role-general search -> energy -> legal attack chain.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},performance,console,setTimeout,process};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);const E=ctx.window.Pokeca;
const records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const byId=n=>{const x=records.find(c=>String(c.officialCardId)===String(n));assert(x,'print '+n);return x};
const [original,opponent]=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
const entry=(n,count)=>{const r=byId(n);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId};};
const ai={...original,id:'chain-fixture',source:'regression-fixture',cards:original.cards.filter(c=>!['46045','46046','46047'].includes(String(c.referenceOfficialCardId))).concat([entry(47411,2),entry(47412,2),entry(46470,1)])};
assert.equal(ai.cards.reduce((s,c)=>s+c.count,0),60);
const oid=c=>Number(c?.validationReference?.officialCardId);
const take=(s,n)=>{const i=s.deck.findIndex(c=>oid(c)===n);assert(i>=0,'missing print '+n);return s.deck.splice(i,1)[0]};
const asField=(c,enteredTurn=0)=>({...c,damage:0,energyCards:[],energies:[],enteredTurn});
function build(energy){
 let seed=73961;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const made=E.createReferenceValidationMatch({decks:[opponent,ai]},{rng,firstPlayer:'you',firstDeck:0});assert(made.ok,JSON.stringify(made.errors));
 const g=made.game,p=g.players.find(s=>s.id==='ai'),o=g.players.find(s=>s.id==='you');
 for(const s of [p,o]){s.deck.push(...s.hand,s.active,...s.bench,...s.prizeCards);s.hand=[];s.bench=[];s.prizeCards=[];}
 o.active=asField(take(o,48466));
 p.active=asField(take(p,47411));p.bench=[asField(take(p,47411)),asField(take(p,49971),2),asField(take(p,49971),2)];
 const cat=take(p,50081);p.hand=[cat,take(p,energy)];
 for(const s of [p,o]){s.prizes=6;s.prizeCards=s.deck.splice(-6);if(s.prizeSlots)s.prizeSlots=s.prizeCards.map(c=>c.id);}
 g.turnNumber=2;g.turnPlayer='ai';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;p.turnLimits={};p.normalEnergyAttached=false;
 const port=E.createUIPort({getGame:()=>g,setGame:x=>Object.assign(g,x)});
 const legal=(id='ai')=>E.getLegalActions(g,id).actions;
 const dispatch=(a,id='ai')=>{assert(a,'missing legal action');const r=port.dispatch(id,a);assert(r.ok,JSON.stringify(r.errors));};
 dispatch(legal().find(a=>a.type==='bench_basic'&&a.cardId===cat.id));
 const search=legal().find(a=>a.type==='use_ability'&&a.sourceInstanceId===cat.id);assert(search);
 const fetched=p.deck.find(c=>c.id===search.selections.cards[0]);
 assert(byId(oid(fetched)).mainPlan.commands.includes('DRAW'),'one-card attack is not a draw engine');
 dispatch(search);
 return {g,p,o,port,legal,dispatch};
}
for(const energy of [50746,50749,50751]){
 for(const mode of ['standard','pro']){
  const {g,p,o,port,legal,dispatch}=build(energy);
  // Controlled alternative: place an energy-search Supporter in the hand,
  // from the same registered deck. Verify its selections, not a card rule.
  p.hand.push(take(p,47148));
  const a=legal().find(a=>a.type==='play_supporter'&&oid(p.hand.find(c=>c.id===a.cardId))===47148&&a.selections?.cards?.length===2);assert(a);
  const target=p.bench.find(c=>c.id===a.selections.attachTo[0]);assert.equal(oid(target),49971);
  assert.deepEqual(Array.from(a.selections.cards).map(i=>p.deck.find(c=>c.id===i).energyType).sort(),['炎','超'].sort());
  dispatch(a);
  // Suppress other non-energy options by putting those fixture cards back
  // in the deck; inspect the normal AI hand attachment on this board.
  p.deck.push(...p.hand.filter(c=>c.kind!=='energy'));p.hand=p.hand.filter(c=>c.kind==='energy');
  const q=E.getAIPolicyOptions(g,'ai');
  const sel=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}});
  assert.equal(sel.type,'attach_energy',mode);
  assert.equal(p.bench[sel.target]?.id,target.id,mode+' develops the same individual');
  dispatch(legal().find(x=>x.type==='attach_energy'&&x.cardIndex===sel.cardIndex&&x.target===sel.target));
  assert.deepEqual(Array.from(target.energyCards).map(c=>c.energyType).sort(),['炎','超'].sort());
  // Equal, explicitly controlled future resources: the next stages are
  // available. Perform the ordinary legal turn sequence through the
  // attack, regardless of what a real shuffled deck would have drawn.
  p.hand.push(take(p,49972),take(p,47142));
  dispatch(legal().find(a=>a.type==='end_turn'));
  dispatch(legal('you').find(a=>a.type==='end_turn'),'you');
  assert.equal(g.turnNumber,4);
  dispatch(legal().find(a=>a.type==='evolve'&&a.targetInstanceId===target.id&&oid(p.hand.find(c=>c.id===a.cardId))===49972));
  const evolved=g.players.find(x=>x.id==='ai').bench.find(c=>c.name==='ドロンチ');assert(evolved,'evolved target');
  dispatch(legal().find(a=>a.type==='attach_energy'&&a.target==='active'));
  dispatch(legal().find(a=>a.type==='retreat'&&a.benchInstanceId===evolved.id));
  dispatch(legal().find(a=>a.type==='end_turn'));
  dispatch(legal('you').find(a=>a.type==='end_turn'),'you');
  assert.equal(g.turnNumber,6);
  dispatch(legal().find(a=>a.type==='evolve'&&a.targetInstanceId===g.players.find(x=>x.id==='ai').active.id&&oid(g.players.find(x=>x.id==='ai').hand.find(c=>c.id===a.cardId))===47142));
  const attack=legal().find(a=>a.type==='attack_turn'&&a.attackIndex===1);
  assert(attack,'two typed energy now give a real legal main attack');
  const previous=g.players.find(x=>x.id==='you').active.damage;dispatch(attack);assert(g.players.find(x=>x.id==='you').active.damage>=previous+200);
  console.log(JSON.stringify({mode,energy,source:'public-official-fixture',search:'draw',typedPair:2,legalMainAttack:200,turn:6}));
 }
}
