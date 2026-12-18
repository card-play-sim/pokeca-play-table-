'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const vm = require('node:vm');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const records=engine.getReferenceEffectCatalog({includeExtensions:true}).records;
const bombRecords=records.filter(r=>r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout===true));
assert(bombRecords.some(r=>r.name==='サマヨール'));
assert(bombRecords.some(r=>r.name==='ヨノワール'));
{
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
 
 const index=own.deck.findIndex(c=>c.validationReference.officialCardId===base.officialCardId);
 assert(index>=0);
 const [basic]=own.deck.splice(index,1);
 own.deck.push(...own.hand);
 own.hand=[basic];
 const payments=own.deck.filter(c=>c.kind==='energy').slice(0,3);
 for(const energy of payments){
   own.deck.splice(own.deck.indexOf(energy),1);
   own.active.energyCards.push(energy);
   own.active.energies.push(energy.energyType);
 }
 console.log('ATTACK FIXTURE',JSON.stringify(own.active.attacks),payments.map(c=>c.energyType));
 game.turnNumber=5;
 game.pendingReferenceChoice=null;
 const policy=engine.getAIPolicyOptions(game,'you');
 assert.equal(policy.observation.turnNumber,5);
 const types=policy.legalActions.map(a=>a.type);
 assert(types.includes('bench_basic') && types.includes('end_turn'));
 console.log('LEGAL',types);assert(types.includes('attack_turn'));
 assert(policy.observation.players.find(p=>p.id==='you').strategyDeckProfile.inventory.length>0);
 const selected=engine.chooseTacticalCandidate(policy);
 assert(policy.legalActions.includes(selected));
 console.log('CHOICE',selected);assert.equal(selected.type,'bench_basic');
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.dispatch('you',selected).ok);
 assert.equal(game.players.find(p=>p.id==='you').bench.length,1);
 console.log('PASS turn 5 unfinished attacker',types,selected);
}
