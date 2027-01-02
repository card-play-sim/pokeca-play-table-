'use strict';
// Official tournament-deck fixtures: preserve a unit needed for a
// searchable acceleration/draw role, and prioritize usable evolution.
const fs=require('node:fs'),assert=require('node:assert/strict');
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const pools=[require('../research/prebattle-input.json').decks,require('./fixtures/pro-private-tournament-decks.json')];
const take=(p,k)=>{const i=p.deck.findIndex(c=>String(c.validationReference?.officialCardId)===String(k));assert(i>=0,'missing '+k);return p.deck.splice(i,1)[0];};
const mon=(c,energyCards=[],damage=0)=>({...c,energyCards,energies:[],damage,enteredTurn:0});
function scene(which){
 let seed=which?1400919:1819835;
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const b=E.createReferenceValidationMatch({decks:pools[which]},{rng,firstPlayer:'ai',firstDeck:0});assert(b.ok);
 const actor=which?'you':'ai',g=b.game,p=g.players.find(c=>c.id===actor),o=g.players.find(c=>c.id!==actor);
 for(const s of [p,o]){s.deck.push(...s.hand,s.active,...s.bench,...s.prizeCards);s.hand=[];s.bench=[];s.prizeCards=[];s.discard=[];s.turnLimits={};s.normalEnergyAttached=false;}
 if(which){
  p.active=mon(take(p,48558),[take(p,44415),take(p,44415)],180);p.bench=[mon(take(p,45621),[take(p,44415)]),mon(take(p,50105)),mon(take(p,48594))];
  p.hand=[48557,46825,48468,48594,50802,48694].map(k=>take(p,k));
  o.active=mon(take(o,47140),[take(o,37748),take(o,37748)]);o.bench=[mon(take(o,47237),[],110),mon(take(o,45854)),mon(take(o,49821)),mon(take(o,47237))];
  o.hand=o.deck.splice(-1);g.stadium=take(o,47489);g.stadiumOwner=o.id;g.turnNumber=16;
 }else{
  p.active=mon(take(p,48466),[take(p,42944),take(p,49463),take(p,42944)],70);p.bench=[mon(take(p,49694)),mon(take(p,48466),[take(p,42944)]),mon(take(p,47235),[take(p,42949)])];
  p.hand=[41096,46650,42947,42949,48466,42944,49975,49976].map(k=>take(p,k));p.discard=[49982,46171,46171].map(k=>take(p,k));
  o.active=mon(take(o,46045),[take(o,50751)]);o.hand=o.deck.splice(-2);g.stadium=take(o,48711);g.stadiumOwner=o.id;g.turnNumber=7;
 }
 for(const s of [p,o]){s.prizes=s===p?(which?3:4):6;s.prizeCards=s.deck.splice(-s.prizes);s.prizeSlots=s.prizeCards.map(c=>c.id);}
 g.stadiumPlayedBy=o.id;g.stadiumPlayedTurn=g.turnNumber-1;g.turnPlayer=actor;g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;
 return {g,p,actor,priorStrategy:{destination:which?'ゲッコウガex':'メガガルーラex'}};
}
for(const which of [0,1])for(const mode of ['standard','pro']){
 const {g,p,actor,priorStrategy}=scene(which),q={...E.getAIPolicyOptions(g,actor),priorStrategy};
 const chosen=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}});
 assert(q.legalActions.includes(chosen));
 const c=chosen.type==='attach_energy'?p.hand[chosen.cardIndex]:p.hand.find(c=>c.id===chosen.cardId);
 console.log(JSON.stringify({which,mode,action:chosen.type,target:chosen.target,card:c?.name}));
 if(which){assert.equal(c?.name,'トウコ');}else{assert.equal(chosen.type,'attach_energy');assert.equal(chosen.target,1);assert.notEqual(c?.energyType,'草');}
}
