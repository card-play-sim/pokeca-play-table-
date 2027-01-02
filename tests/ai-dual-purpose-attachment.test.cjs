'use strict';
// Reproduce two independently seeded tournament positions without
// storing a player's recording or a full private board snapshot.
const assert=require('node:assert/strict'),fs=require('node:fs');
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const pools=[require('../research/prebattle-input.json').decks,require('./fixtures/pro-private-tournament-decks.json')];
const oid=c=>String(c.validationReference?.officialCardId);
const take=(p,k)=>{const i=p.deck.findIndex(c=>oid(c)===String(k));assert(i>=0,'missing '+k);return p.deck.splice(i,1)[0];};
const mon=(c,energyCards=[])=>({...c,energyCards,energies:[],damage:0,enteredTurn:0});
function scene(which){
 let seed=which?2029293:1086732;
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const b=E.createReferenceValidationMatch({decks:pools[which]},{rng,firstPlayer:which?'ai':'you',firstDeck:0});assert(b.ok);
 const g=b.game,p=g.players.find(c=>c.id==='ai'),o=g.players.find(c=>c.id==='you');
 for(const s of [p,o]){s.deck.push(...s.hand,s.active,...s.bench,...s.prizeCards);s.hand=[];s.bench=[];s.prizeCards=[];s.discard=[];s.turnLimits={};s.normalEnergyAttached=false;}
 if(which){
  p.active=mon(take(p,49809));p.bench=[mon(take(p,47773))];
  p.hand=[47097,42422,37748,47097,49821].map(k=>take(p,k));p.discard=[take(p,50070)];
  o.active=mon(take(o,48557));o.hand=o.deck.splice(-6);g.stadium=take(p,47489);g.turnNumber=1;
 }else{
  p.active=mon(take(p,46058));p.bench=[mon(take(p,45532))];
  p.hand=[50537,48440,49463].map(k=>take(p,k));p.discard=[46171,49976,42947,42947].map(k=>take(p,k));p.turnLimits.supporterUsed=true;
  o.active=mon(take(o,49971),[o.deck.splice(o.deck.findIndex(c=>c.energyType==='炎'),1)[0]]);o.bench=[mon(take(o,46045))];o.discard=[49976,49586,49972].map(k=>take(o,k));o.hand=o.deck.splice(-3);g.stadium=take(p,49982);g.turnNumber=2;
 }
 for(const s of [p,o]){s.prizes=6;s.prizeCards=s.deck.splice(-6);s.prizeSlots=s.prizeCards.map(c=>c.id);}
 g.stadiumOwner='ai';g.stadiumPlayedBy='ai';g.stadiumPlayedTurn=g.turnNumber;g.turnPlayer='ai';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;
 return {g,p,priorStrategy:{destination:which?'イベルタル':'キチキギスex'}};
}
for(const which of [0,1]){
 const {g,p,priorStrategy}=scene(which),q={...E.getAIPolicyOptions(g,'ai'),priorStrategy};
 assert(q.legalActions.some(a=>a.type==='attach_energy'&&a.target==='active'));
 assert(q.legalActions.some(a=>a.type==='attach_energy'&&a.target===0));
 const a=E.chooseTacticalCandidate(q);
 console.log(JSON.stringify({which,action:a.type,target:a.target}));
 assert.equal(a.type,'attach_energy');assert.equal(a.target,'active','energy both advances the current attack and gives a meaningful reserve access option');
}
