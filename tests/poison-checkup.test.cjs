// Poison (どく) processing regression tests.
// Covers: 1 counter per Pokemon Checkup for both actives, poison+burn and
// poison+sleep coexistence, cure on retreat/evolve, stadium 危険な密林 +2
// (except Dark), modified poison counters (アリアドス 4, メガドラミドロex 16)
// persisting every checkup, passive boost モモワロウ +5 from Active only,
// poison KO prize/promotion, simultaneous poison KO, and new poison
// replacing the previous counter count (official rule guide E-16; verified
// against the official Q&A for メガドラミドロex デッドリーポイズン:
// overwritten poison drops to 1 counter, otherwise 16 every checkup).
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sandbox={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
const E=sandbox.window.Pokeca,records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const record=n=>records.find(r=>r.officialCardId===n);
const entry=(n,count)=>({name:record(n).deckName,category:record(n).category,count,referenceOfficialCardId:n});
const decks=[
 {id:'you',name:'you',cards:[entry('45759',4),entry('47594',2),entry('45580',4),entry('50383',2),entry('46415',2),entry('45216',2),entry('50140',2),entry('50147',2),entry('49461',4),entry('49465',36)]},
 {id:'ai',name:'ai',cards:[entry('45759',4),entry('45580',4),entry('50140',2),entry('50147',2),entry('49465',48)]}
];
const id=c=>c.id||c.cardId;
const byPrint=(c,n)=>c.validationReference?.officialCardId===n;
function fixture(){
 let seed=11;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const built=E.createReferenceValidationMatch({decks},{rng,firstDeck:0,firstPlayer:'you'});
 assert(built.ok,JSON.stringify(built.errors));let g=built.game;
 delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;
 g.turnNumber=4;g.turnPlayer='you';g.phase='main';g.attackUsed=false;g.history=[];g.manualPrizeSelection=false;g.effectStates=[];
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 const take=(i,n)=>{const idx=pools[i].findIndex(c=>byPrint(c,n));assert(idx>=0,'missing '+n+' pool '+i);return pools[i].splice(idx,1)[0];};
 const takeLive=(i,n)=>{const p=g.players[i];for(const z of ['deck','hand','discard']){const idx=p[z].findIndex(c=>byPrint(c,n));if(idx>=0)return p[z].splice(idx,1)[0];}assert(false,'missing live '+n);};
 const mon=(c,energy=0)=>{Object.assign(c,{cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[],tools:[],evolutionCards:[]});return c;};
 const giveEnergy=(p,c,n)=>{for(let k=0;k<n;k++){const e=takeLive(p===g.players[0]?0:1,'49465');c.energyCards.push(e);c.energies.push(e.energyType);}};
 g.players.forEach((p,i)=>{
  p.active=mon(take(i,'45759'));
  p.bench=[mon(take(i,'45759'))];
  p.hand=[];p.discard=[];p.prizes=6;p.prizeCards=pools[i].splice(0,6);delete p.prizeSlots;p.deck=pools[i];p.normalEnergyAttached=false;p.turnLimits={supporterUsed:false,abilityUses:{}};
 });
 const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 assert(port.loadGame(g).ok,'fixture loads');
 const dispatch=(actor,action)=>{const result=port.dispatch(actor,action);assert(result.ok,JSON.stringify({actor,action,errors:result.errors}));};
 const settle=()=>{for(let n=0;n<8&&g.pendingReferenceChoice;n++){const actor=g.pendingReferenceChoice.playerId;const choice=E.getLegalActions(g,actor).actions.find(a=>a.type==='resolve_reference_choice');assert(choice,'promotion legal');dispatch(actor,choice);}};
 return {get g(){return g;},port,dispatch,settle,take:takeLive,mon,giveEnergy};
}
let passed=0,failed=0;
function test(name,fn){try{fn();console.log('PASS',name);passed++;}catch(e){console.log('FAIL',name,'::',e.message);failed++;}}
const statuses=c=>[c.statusCondition,...(c.referenceExtraStatuses||[])].filter(Boolean);

test('1. poison tick: both actives take 1 counter at checkup',()=>{
 const t=fixture();const g=t.g;
 g.players[0].active.statusCondition='POISONED';g.players[1].active.statusCondition='POISONED';
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(g.players[0].active.damage,10,'own active +10');
 assert.equal(g.players[1].active.damage,10,'foe active +10');
});
test('2. poison+burn coexist: 1+2 counters',()=>{
 const t=fixture();const g=t.g;const m=g.players[1].active;
 m.statusCondition='BURNED';m.referenceExtraStatuses=['POISONED'];
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(m.damage,30,'poison 10 + burn 20');
});
test('3. poison+sleep coexist: poison tick applies',()=>{
 const t=fixture();const g=t.g;const m=g.players[1].active;
 m.statusCondition='ASLEEP';m.referenceExtraStatuses=['POISONED'];
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(m.damage,10,'poison tick despite sleep primary');
});
test('4. retreat clears poison (plain 1-counter poison)',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];const m=p.active;
 m.statusCondition='POISONED';t.giveEnergy(p,m,3);
 const legal=E.getLegalActions(g,'you').actions.find(a=>a.type==='retreat');
 assert(legal,'retreat legal: '+JSON.stringify(E.getLegalActions(g,'you').actions.map(a=>a.type)));
 t.dispatch('you',legal);
 const benched=p.bench.find(c=>id(c)===id(m));
 assert(benched,'former active on bench');
 assert.equal(statuses(benched).length,0,'bench status cleared, got '+JSON.stringify(statuses(benched)));
 const dmg=benched.damage;t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(benched.damage,dmg,'no poison tick on bench');
});
test('5. evolve clears poison',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];const m=p.active;
 m.statusCondition='POISONED';p.hand=[t.take(0,'47594')];
 const legal=E.getLegalActions(g,'you').actions.find(a=>a.type==='evolve');
 assert(legal,'evolve legal');
 t.dispatch('you',legal);
 assert.equal(statuses(p.active).length,0,'status cleared on evolve, got '+JSON.stringify(statuses(p.active)));
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(p.active.damage,0,'no tick after evolve');
});
test('6. stadium 危険な密林: +2 except Dark',()=>{
 const t=fixture();const g=t.g;
 const st=t.take(0,'45216');g.stadium=st;g.stadiumOwner='you';
 g.players[0].active.statusCondition='POISONED'; // フシデ is Dark -> excepted
 const foe=t.mon(t.take(1,'45580'));g.players[1].active=foe;foe.statusCondition='POISONED'; // イトマル Grass
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(g.players[0].active.damage,10,'Dark excepted: 1 counter');
 assert.equal(foe.damage,30,'Grass: 1+2 counters');
});
test('7. modified poison: アリアドス げきつうどく sets 4 counters',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 const ar=t.mon(t.take(0,'50383'));p.active=ar;t.giveEnergy(p,ar,1);
 const idx=record('50383').attacks.findIndex(a=>a.name==='げきつうどく');
 t.dispatch('you',{type:'attack_turn',attackIndex:idx});t.settle();
 const foe=g.players[1].active;
 assert(statuses(foe).includes('POISONED'),'foe poisoned: '+JSON.stringify(statuses(foe)));
 assert.equal(foe.referencePoisonCounters,4,'counters=4');
 assert.equal(foe.damage,40,'checkup after attack turn: 4 counters');
 t.dispatch('ai',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,80,'next checkup: +4 more');
});
test('8. passive boost: モモワロウ active adds 5',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 p.active=t.mon(t.take(0,'46415'));
 const foe=g.players[1].active;foe.statusCondition='POISONED';
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,60,'1+5 counters');
});
test('8b. passive boost does not apply from bench',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 p.bench.push(t.mon(t.take(0,'46415')));
 const foe=g.players[1].active;foe.statusCondition='POISONED';
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,10,'bench: no boost');
});
test('9. poison KO: prizes and promotion proceed',()=>{
 const t=fixture();const g=t.g;const foe=g.players[1].active;
 foe.statusCondition='POISONED';foe.damage=foe.hp-10;
 const benchId=id(g.players[1].bench[0]);
 t.dispatch('you',{type:'end_turn'});t.settle();
 const ko=g.history.find(e=>e.type==='knockout');
 assert(ko,'knockout event');assert.equal(ko.details.knockoutPhase,'pokemon_checkup');
 assert.equal(g.players[0].prizes,5,'you took 1 prize');
 assert.equal(id(g.players[1].active),benchId,'promoted from bench');
});
test('10. plain poison attack フシデ どくえき',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 t.giveEnergy(p,p.active,1);
 const idx=record('45759').attacks.findIndex(a=>a.name==='どくえき');
 t.dispatch('you',{type:'attack_turn',attackIndex:idx});t.settle();
 const foe=g.players[1].active;
 assert(statuses(foe).includes('POISONED'),'foe poisoned');
 assert.equal(foe.referencePoisonCounters,undefined,'default 1 counter');
 assert.equal(foe.damage,10,'checkup after attack turn: 1 counter');
 t.dispatch('ai',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,20,'next checkup: +1 more');
});
test('11. new poison replaces counter count (E-16): 4 -> 1',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 const foe=g.players[1].active;foe.statusCondition='POISONED';foe.referencePoisonCounters=4;
 t.giveEnergy(p,p.active,1);
 const idx=record('45759').attacks.findIndex(a=>a.name==='どくえき');
 t.dispatch('you',{type:'attack_turn',attackIndex:idx});t.settle();
 assert.equal(foe.referencePoisonCounters,undefined,'replaced by plain poison');
 assert.equal(foe.damage,10,'checkup after attack turn: back to 1 counter');
 t.dispatch('ai',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,20,'next checkup: +1 more');
});
test('12. simultaneous poison KO both sides',()=>{
 const t=fixture();const g=t.g;
 for(const p of g.players){p.active.statusCondition='POISONED';p.active.damage=p.active.hp-10;}
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(g.players[0].prizes,5,'you took prize');
 assert.equal(g.players[1].prizes,5,'ai took prize');
});

// --- メガドラミドロex デッドリーポイズン (16 counters) ---
test('13. メガドラミドロex デッドリーポイズン: 16 counters every checkup',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 const mega=t.mon(t.take(0,'50147'));p.active=mega;
 const w=t.take(0,'49461');mega.energyCards.push(w);mega.energies.push(w.energyType);
 t.giveEnergy(p,mega,1);
 const foe=t.mon(t.take(1,'50147'));g.players[1].active=foe; // HP330
 const idx=record('50147').attacks.findIndex(a=>a.name==='デッドリーポイズン');
 t.dispatch('you',{type:'attack_turn',attackIndex:idx});t.settle();
 assert(statuses(foe).includes('POISONED'),'foe poisoned');
 assert.equal(foe.referencePoisonCounters,16,'counters=16');
 assert.equal(foe.damage,160,'1st checkup (after attack turn) 16 counters');
 t.dispatch('ai',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,320,'2nd checkup another 16');
});
test('14. 16-counter poison clears on retreat (bench)',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];const m=p.active;
 m.statusCondition='POISONED';m.referencePoisonCounters=16;t.giveEnergy(p,m,3);
 const legal=E.getLegalActions(g,'you').actions.find(a=>a.type==='retreat');
 assert(legal,'retreat legal');t.dispatch('you',legal);
 const benched=p.bench.find(c=>id(c)===id(m));
 assert.equal(statuses(benched).length,0,'status cleared');
 assert.equal(benched.referencePoisonCounters,undefined,'counters cleared');
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(benched.damage,0,'no tick on bench');
});
test('15. 16-counter poison clears on evolve',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];const m=p.active;
 m.statusCondition='POISONED';m.referencePoisonCounters=16;p.hand=[t.take(0,'47594')];
 const legal=E.getLegalActions(g,'you').actions.find(a=>a.type==='evolve');
 assert(legal,'evolve legal');t.dispatch('you',legal);
 assert.equal(statuses(p.active).length,0,'status cleared');
 assert.equal(p.active.referencePoisonCounters,undefined,'counters cleared');
});
test('16. 16 + stadium boost = 18',()=>{
 const t=fixture();const g=t.g;
 g.stadium=t.take(0,'45216');g.stadiumOwner='you';
 const foe=t.mon(t.take(1,'50147'));g.players[1].active=foe;
 foe.statusCondition='POISONED';foe.referencePoisonCounters=16;
 t.dispatch('you',{type:'end_turn'});t.settle();
 assert.equal(foe.damage,180,'16+2 counters (竜 is not Dark, boost applies)');
});
test('17. 16-counter poison replaced by plain poison -> 1 (E-16)',()=>{
 const t=fixture();const g=t.g;const p=g.players[0];
 const foe=t.mon(t.take(1,'50147'));g.players[1].active=foe;foe.statusCondition='POISONED';foe.referencePoisonCounters=16;
 t.giveEnergy(p,p.active,1);
 const idx=record('45759').attacks.findIndex(a=>a.name==='どくえき');
 t.dispatch('you',{type:'attack_turn',attackIndex:idx});t.settle();
 assert.equal(foe.referencePoisonCounters,undefined,'replaced');
 assert.equal(foe.damage,10,'tick 1 counter after replacement');
});
console.log(`\nPOISON_CHECKUP ${passed} passed, ${failed} failed`);
process.exit(failed?1:0);
