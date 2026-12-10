'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const records=engine.getReferenceEffectCatalog({includeExtensions:true}).records;
const bombRecords=records.filter(r=>r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout===true));
assert(bombRecords.some(r=>r.name==='サマヨール'));
assert(bombRecords.some(r=>r.name==='ヨノワール'));
(async()=>{
 const mid=bombRecords.find(r=>r.name==='サマヨール');
 const base=records.find(r=>r.name==='ヨマワル'&&r.facts?.basic&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));
 const byId=id=>records.find(r=>String(r.officialCardId)===id);
 const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
 const decks=[{id:'bomb',name:'bomb',cards:[entry(base,4),entry(mid,4),entry(byId('49463'),52)]},
  {id:'other',name:'other',cards:[entry(byId('45202'),4),entry(byId('46559'),4),entry(byId('49463'),52)]}];
 let n=123;
 const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
 const built=engine.createReferenceValidationMatch({decks},{rng,firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));
 let game=built.game;
 const own=game.players.find(p=>p.id==='you');
 assert.equal(own.active.validationReference.officialCardId,base.officialCardId);
 assert.equal(own.bench.length,0,'sole active fixture');
 const ident=c=>c.id||c.cardId;
 let evo;
 for(const zone of [own.hand,own.deck]){
  const i=zone.findIndex(c=>c.validationReference.officialCardId===mid.officialCardId);
  if(i>=0){evo=zone.splice(i,1)[0];break;}
 }
 assert(evo);
 own.hand.push(evo);game.turnNumber=3;game.pendingReferenceChoice=null;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 const evolution=engine.getLegalActions(game,'you').actions.find(a=>a.type==='evolve'&&a.cardId===ident(evo));
 assert(evolution,'canonical evolution action exists');
 assert(port.dispatch('you',evolution).ok,'actual legal evolution');
 const isBomb=a=>a.type==='use_ability'&&a.abilityId===mid.abilities.find(b=>b.name==='カースドボム').effectId;
 const legal=engine.getLegalActions(game,'you').actions.find(isBomb);
 assert(legal,'human legal bomb remains available');
 const policy=engine.getAIPolicyOptions(game,'you');
 assert(policy.legalActions.some(isBomb),'the canonical policy menu carries the legal ability');
 assert(policy.legalActions.some(a=>a.type==='end_turn'),'safe pass is available');
 const pristine=JSON.stringify(game);
 const choose=q=>engine.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}});
 const chosen=choose(policy);
 assert(!isBomb(chosen));assert.equal(JSON.stringify(game),pristine);
 const variant=JSON.parse(pristine);
 for(const p of variant.players){p.deck.reverse();p.prizeCards.reverse();}
 assert(!isBomb(choose(engine.getAIPolicyOptions(variant,'you'))));
 assert(port.dispatch('you',legal).ok,'human can still use the effect');
 console.log('LAST_POKEMON_SELF_KO_REAL_GATEWAY_PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
