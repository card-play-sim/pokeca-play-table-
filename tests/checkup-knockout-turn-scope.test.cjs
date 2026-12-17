'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sandbox={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync(process.env.KO_TEST_BUNDLE||'ui/engine.bundle.js','utf8'),sandbox);
const E=sandbox.window.Pokeca,records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const record=n=>records.find(r=>r.officialCardId===n);
const entry=(n,count)=>({name:record(n).deckName,category:record(n).category,count,referenceOfficialCardId:n});
const decks=[
 {id:'guard',name:'guard',cards:[entry('47465',4),entry('47462',4),entry('45913',2),entry('47847',2),entry('49349',1),entry('47485',1),entry('45789',1),entry('50475',1),entry('49465',44)]},
 {id:'opponent',name:'opponent',cards:[entry('47465',4),entry('45722',4),entry('45724',4),entry('45893',4),entry('45894',4),entry('49465',40)]}
];
const id=c=>c.id||c.cardId;
const byPrint=(c,n)=>c.validationReference?.officialCardId===n;
function fixture({target='47465',froslass=false,bomb=false}={}){
 let seed=11;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const built=E.createReferenceValidationMatch({decks},{rng,firstDeck:0,firstPlayer:'you'});
 assert(built.ok,JSON.stringify(built.errors));let g=built.game;
 delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;
 g.turnNumber=4;g.turnPlayer='ai';g.phase='main';g.attackUsed=false;g.history=[];g.manualPrizeSelection=false;g.effectStates=[];
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 const take=(i,n)=>{const idx=pools[i].findIndex(c=>byPrint(c,n));assert(idx>=0,'missing '+n);return pools[i].splice(idx,1)[0];};
 const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[],tools:[],evolutionCards:[]});
 g.players.forEach((p,i)=>{
  p.active=mon(take(i,i?'47465':target));
  p.bench=i?[...(froslass?[mon(take(i,'45724'))]:[]),...(bomb?[mon(take(i,'45894'))]:[])]:[mon(take(i,'45913')),mon(take(i,'47847')),...(froslass&&target!=='47462'?[mon(take(i,'47462'))]:[])];
  p.hand=i?[]:['49349','47485','45789','50475'].map(n=>take(i,n));
  p.discard=[];p.prizes=6;p.prizeCards=pools[i].splice(0,6);delete p.prizeSlots;p.deck=pools[i];p.normalEnergyAttached=false;p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(i){const energy=take(i,'49465');p.active.energyCards=[energy];p.active.energies=[energy.energyType];}
 });
 const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 assert(port.loadGame(g).ok,'fixture loads');
 const dispatch=(actor,action)=>{const result=port.dispatch(actor,action);assert(result.ok,JSON.stringify({actor,action,errors:result.errors}));};
 const settle=()=>{for(let n=0;n<5&&g.pendingReferenceChoice;n++){
  const actor=g.pendingReferenceChoice.playerId,choice=E.getLegalActions(g,actor).actions.find(a=>a.type==='resolve_reference_choice');
  assert(choice,'promotion must be legal');dispatch(actor,choice);
 }assert.equal(g.turnPlayer,'you');assert.equal(g.turnNumber,5);};
 return {get g(){return g;},port,dispatch,settle};
}
function handAction(t,n){const p=t.g.players[0],card=p.hand.find(c=>byPrint(c,n));assert(card);return {card,option:t.port.getHandOptions('you',id(card)).find(x=>x.action.type===(n==='49349'?'play_item':'play_supporter'))};}
function checkAvailability(t,{any,rocket,mega}){
 const legal=E.getLegalActions(t.g,'you').actions;
 for(const [n,allowed] of [['49349',any],['47485',rocket],['45789',any],['50475',mega]]){
  const {card,option}=handAction(t,n);assert(option,'hand option '+n);
  assert.equal(Boolean(option.ok),allowed,'UI hand option '+n);
  assert.equal(legal.some(a=>a.cardId===id(card)&&['play_item','play_supporter'].includes(a.type)),allowed,'AI legal options '+n);
  if(!allowed){const before=JSON.stringify(t.port.getSnapshot());const rejected=t.port.dispatch('you',option.action);assert.equal(rejected.ok,false,'gateway rejects '+n);assert.equal(JSON.stringify(t.port.getSnapshot()),before,'rollback '+n);}
 }
 const bird=[t.g.players[0].active,...t.g.players[0].bench].find(c=>byPrint(c,'45913')),ability=record('45913').abilities[0];
 const action={type:'use_ability',sourceInstanceId:id(bird),abilityId:ability.effectId};
 const option=t.port.getPokemonActions('you',id(bird)).find(x=>x.action.abilityId===ability.effectId);
 assert.equal(Boolean(option.enabled),any,'UI reversal draw');
 assert.equal(legal.some(a=>a.type==='use_ability'&&a.abilityId===ability.effectId),any,'AI reversal draw');
 if(!any){const before=JSON.stringify(t.port.getSnapshot());assert.equal(t.port.dispatch('you',action).ok,false);assert.equal(JSON.stringify(t.port.getSnapshot()),before);}
}
function knockouts(t){return t.g.history.filter(e=>e.type==='knockout'&&e.turnNumber===4&&e.details.targetPlayerId==='you');}
let passed=0;
function test(name,fn){fn();console.log('PASS',name);passed++;}
function checkup(status,target='47465'){
 const t=fixture({target});const mon=t.g.players[0].active;mon.damage=mon.hp-10;mon.statusCondition=status;
 t.dispatch('ai',{type:'end_turn'});t.settle();assert.equal(knockouts(t).length,1);return t;
}
test('poison knockout is not the opponent turn; UI, AI and execution all reject',()=>{
 const t=checkup('POISONED');checkAvailability(t,{any:false,rocket:false,mega:false});
 assert.equal(knockouts(t)[0].details.knockoutPhase,'pokemon_checkup');
 const saved=JSON.parse(JSON.stringify(t.port.getSnapshot()));assert(t.port.loadGame(saved).ok);checkAvailability(t,{any:false,rocket:false,mega:false});
 // Existing v262 saves lack the phase field; legacy public checkup receipts suffice.
 for(const row of knockouts(t))delete row.details.knockoutPhase;
 assert(t.port.loadGame(t.g).ok);checkAvailability(t,{any:false,rocket:false,mega:false});
});
test('burn knockout is excluded',()=>{const t=checkup('BURNED');checkAvailability(t,{any:false,rocket:false,mega:false});});
test('Mega Pokemon checkup knockout does not enable Mega-specific trainer',()=>{const t=checkup('POISONED','47847');checkAvailability(t,{any:false,rocket:false,mega:false});});
test('Froslass checkup ability knockout is excluded',()=>{
 const t=fixture({target:'47462',froslass:true}),mon=t.g.players[0].active;mon.damage=mon.hp-10;
 t.dispatch('ai',{type:'end_turn'});t.settle();assert.equal(knockouts(t).length,1);checkAvailability(t,{any:false,rocket:false,mega:false});
});
test('actual opponent attack knockout enables shared cards',()=>{
 const t=fixture(),mon=t.g.players[0].active;mon.damage=mon.hp-10;
 t.dispatch('ai',{type:'attack_turn',attackIndex:0});t.settle();assert.equal(knockouts(t).length,1);
 checkAvailability(t,{any:true,rocket:true,mega:false});
 const {option}=handAction(t,'49349');t.dispatch('you',option.action);
 assert.equal(t.g.players[0].hand.length,5);assert.equal(t.g.players[1].hand.length,2);
});
test('actual Mega Pokemon knockout enables the Mega-specific trainer',()=>{
 const t=fixture({target:'47847'}),mon=t.g.players[0].active;mon.damage=mon.hp-10;
 t.dispatch('ai',{type:'attack_turn',attackIndex:0});t.settle();assert.equal(knockouts(t).length,1);
 checkAvailability(t,{any:true,rocket:false,mega:true});
});
test('no knockout does not enable conditional cards',()=>{
 const t=fixture();t.dispatch('ai',{type:'end_turn'});t.settle();assert.equal(knockouts(t).length,0);
 checkAvailability(t,{any:false,rocket:false,mega:false});
});
test('actual opponent ability knockout qualifies, not only attack damage',()=>{
 const t=fixture({bomb:true}),mon=t.g.players[0].active;mon.damage=mon.hp-40;
 const bomb=t.g.players[1].bench.find(c=>byPrint(c,'45894')),a=record('45894').abilities[0];
 t.dispatch('ai',{type:'use_ability',sourceInstanceId:id(bomb),abilityId:a.effectId,selections:{target:[id(mon)]}});
 // Resolve promotion before the opponent's turn ends.
 for(let n=0;n<5&&t.g.pendingReferenceChoice;n++){const actor=t.g.pendingReferenceChoice.playerId,choice=E.getLegalActions(t.g,actor).actions.find(a=>a.type==='resolve_reference_choice');assert(choice);t.dispatch(actor,choice);}
 t.dispatch('ai',{type:'end_turn'});t.settle();assert.equal(knockouts(t).length,1);checkAvailability(t,{any:true,rocket:true,mega:false});
});
test('attack knockout remains qualifying even if later checkup causes another knockout',()=>{
 const t=fixture({froslass:true}),mon=t.g.players[0].active;mon.damage=mon.hp-10;
 const bench=t.g.players[0].bench.find(c=>byPrint(c,'47462'));bench.damage=bench.hp-10;
 t.dispatch('ai',{type:'attack_turn',attackIndex:0});t.settle();
 const rows=knockouts(t);assert.equal(rows.length,2);assert.notEqual(rows[0].details.knockoutPhase,'pokemon_checkup');assert.equal(rows[1].details.knockoutPhase,'pokemon_checkup');
 checkAvailability(t,{any:true,rocket:true,mega:false});
});
console.log('CHECKUP_KNOCKOUT_TURN_SCOPE',passed+' cases');
