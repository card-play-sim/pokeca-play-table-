// Independent oracle: both sole active Pokémon have 10 HP left; a printed,
// fixed damage attack wins immediately and passing hands the rival a legal
// knockout. Assert the actual engine outcomes independently of review metrics.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewPosition} from '../research/shared-learning/human-exact-review.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const pairs=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))];
const cp=x=>JSON.parse(JSON.stringify(x));
const id=c=>c.id??c.cardId;
function fixture(pair,seed0,index){
 let seed=seed0;let g=E.createReferenceValidationMatch({decks:pair},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
 for(const p of g.players){
  p.deck.push(...p.hand,...[p.active,...p.bench].filter(Boolean));p.hand=[];p.bench=[];p.active=null;
  const who=p.id==='you',name=index===0?(who?'スボミー':'ラティアスex'):(who?'ユキワラシ':'Nのゾロア');
  const take=predicate=>{let j=p.deck.findIndex(predicate);if(j>=0)return p.deck.splice(j,1)[0];
   j=p.prizeCards.findIndex(predicate);assert(j>=0,'fixture card missing');const old=p.prizeCards[j],replacement=p.deck.pop();p.prizeCards[j]=replacement;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(x=>x===id(old)?id(replacement):x);return old;};
  const c=take(c=>c.name===name);c.energyCards=[];c.energies=[];c.enteredTurn=0;c.damage=c.hp-10;p.active=c;
  for(const t of c.attacks[0].cost)c.energyCards.push(take(e=>e.kind==='energy'&&!e.isSpecial&&(t==='無色'||e.energyType===t)));
  // The opponent draws a basic energy, not another action which could
  // obscure the independently specified forced knockout.
  const energy=p.deck.findIndex(e=>e.kind==='energy'&&!e.isSpecial);
  if(energy>=0)p.deck.unshift(p.deck.splice(energy,1)[0]); 
 }
 g.turnNumber=5;g.turnPlayer='you';g.pendingPrizeSelection=null;g.pendingReferenceChoice=null;g.manualPrizeSelection=false;
 return g;
}
function play(root,type){
 let g=cp(root);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok);
 const a=E.getLegalActions(g,'you').actions.find(a=>a.type===type);assert(a,type);
 const prior=cp(g),r=port.dispatch('you',cp(a));assert(r.ok);
 return {g,port,step:{sequence:1,playerId:'you',action:a,beforeState:prior,afterState:cp(g),legality:'LEGAL',result:{ok:true}}};
}
let correct=0,held=0,complete=0;
for(let i=0;i<2;i++)for(let seed=101;seed<106;seed++){
 const root=fixture(pairs[i],seed,i),attack=play(root,'attack_turn'),pass=play(root,'end_turn');
 assert.equal(attack.g.status,'finished');assert.equal(attack.g.winner,'you');
 const hit=E.getLegalActions(pass.g,'ai').actions.find(a=>a.type==='attack_turn');assert(hit);
 assert(pass.port.dispatch('ai',cp(hit)).ok);assert.equal(pass.port.getSnapshot().winner,'ai');
 for(const [expected,step] of [['good',attack.step],['bad',pass.step]]){
  let previous=null,r;
  do{r=await reviewPosition(E,step,{maxSteps:36,maxAlternatives:1,previous});previous=r.progress?JSON.parse(JSON.stringify(r.progress)):null;}while(!r.complete);
  complete++;if(r.status==='unknown')held++;if(r.status===expected)correct++;
  console.log(JSON.stringify({deckPair:i,seed,expected,actual:r.status,reason:r.reason,compared:r.compared}));
 }
}
console.log(JSON.stringify({labelled:20,complete,correct,held,accuracy:correct/20}));
assert.equal(complete,20);assert.equal(correct,20);
