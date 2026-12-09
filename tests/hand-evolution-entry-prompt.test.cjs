'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=fs.readFileSync('ui/mobile.js','utf8');
const fn=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end);};
const build=new Function('view','port','idOf','confirmAction','resolveOption','sheet','$','opponentReplay','Pokeca','selectCards','dispatch',fn('function isHandBenchEntryOption(','function legalMarks(')+fn('async function offerImmediateHandPlacement(','function dispatch(playerId,action)')+';return {isImmediateHandEntryOption,handEvolutionPlacement,offerImmediateHandPlacement};');
const ctx={window:{},console,performance};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const records=ctx.window.Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records;
const psychic=records.filter(r=>r.abilities?.some(a=>a.name==='サイコドロー'));
assert(psychic.some(r=>r.name==='ユンゲラー'));assert(psychic.some(r=>r.name==='フーディン'));
for(const r of psychic)assert.equal(r.abilities.find(a=>a.name==='サイコドロー').plan.origin,'evolve',r.officialCardId);
const evolutionRecords=records.filter(r=>r.abilities?.some(a=>a.plan?.origin==='evolve'));
assert(evolutionRecords.length>0);
async function test({accept,active=false,forest=false,stale=false,origin='evolve'}){
 const mon={id:'holder',name:'フーディン'},hand=[{id:'next'}],player={id:'you',active:active?mon:{id:'active'},bench:active?[]:[mon],hand};
 const state={status:'active',turnPlayer:'you',players:[player],history:[],stadium:forest?{}:null};
 const calls=[];let legal=true;
 const option={kind:'ability',enabled:true,label:'サイコドロー',action:{abilityId:'psycho'},referenceEffect:{plan:{origin}}};
 const port={getPokemonActions:(p,id)=>{assert.equal(id,'holder');return legal?[option]:[]},getHandActions:()=>forest?[{action:{type:'evolve',targetInstanceId:'holder'}}]:[]};
 const ui=build(()=>state,port,c=>c?.id,async msg=>{calls.push('prompt');assert(msg.includes('進化')&&msg.includes('サイコドロー'));if(stale)legal=false;return accept},async(o,x)=>{assert.equal(o,option);assert(x.entryConfirmed);calls.push('use');legal=false},{open:false},()=>({open:false}),null,{getReferenceEffectRecord:()=>forest?{mainPlan:{mechanic:'STADIUM_GRASS_EVOLUTION'}}:null},async()=>{calls.push('forest');return []},()=>assert.fail('unexpected dispatch'));
 assert.equal(ui.isImmediateHandEntryOption(option),origin==='evolve');
 assert(ui.isImmediateHandEntryOption({kind:'ability',referenceEffect:{plan:{origin:'bench'}}}));
 assert(!ui.isImmediateHandEntryOption({kind:'ability',referenceEffect:{plan:{origin:'activeEntry'}}}));
 const before={players:[player],history:[]};
 const event={player:'you',details:{command:'EVOLVE',fromZone:'hand',targetInstanceId:'holder',cardId:'next'}};
 assert.deepEqual(ui.handEvolutionPlacement(before,{history:[event]},{type:'play_item'}),{type:'evolve',targetInstanceId:'holder',cardId:'next'});
 assert.equal(ui.handEvolutionPlacement(before,{history:[{...event,details:{...event.details,fromZone:'deck'}}]},{type:'play_item'}),null);
 await ui.offerImmediateHandPlacement({type:'evolve',targetInstanceId:'holder',cardId:'next'});
 const expected=origin==='evolve'?['prompt',...(accept&&!stale?['use']:[])]:[];
 if(forest)expected.push('forest');assert.deepEqual(calls,expected);
}
(async()=>{for(const active of [false,true])for(const accept of [false,true])await test({active,accept,forest:true});await test({accept:true,stale:true});await test({accept:true,origin:'activeEntry'});console.log('EVOLUTION_ENTRY_UI_PASS',JSON.stringify({psychic:psychic.map(r=>r.officialCardId),evolutionPrints:evolutionRecords.length,cases:6}));})().catch(e=>{console.error(e);process.exitCode=1;});

const E=ctx.window.Pokeca;
const owls=records.filter(r=>r.abilities?.some(a=>a.name==='ほうせきさがし'));
assert(owls.length>0);
for(const r of owls){const a=r.abilities.find(a=>a.name==='ほうせきさがし');assert.equal(a.plan.origin,'evolve',r.officialCardId);assert.equal(a.plan.requiresTera,true,r.officialCardId);assert.equal(a.plan.limit,2,r.officialCardId);}
function liveOwl(position){
 const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
 const hoot=records.find(r=>r.name==='ホーホー'&&r.facts.basic),owl=owls[0],tera=records.find(r=>r.category==='pokemon'&&r.facts.basic&&r.facts.teraBenchProtection===true);
 assert(hoot&&owl&&tera);
 function add(deck,r){const donor=deck.cards.find(c=>c.category==='item'&&c.count>1);assert(donor);donor.count--;deck.cards.push({name:r.name,category:r.category,count:1,referenceOfficialCardId:r.officialCardId});}
 add(manifest.decks[0],hoot);add(manifest.decks[0],owl);add(manifest.decks[position==='opponent'?1:0],tera);
 let seed=42;const m=E.createReferenceValidationMatch(manifest,{rng:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;},startingBench:{you:[],ai:[]}});
 assert(m.ok,JSON.stringify(m.errors));let g=m.game;delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.turnNumber=8;g.turnPlayer='you';g.referenceTurnOwner='you';
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 function take(i,r){const n=pools[i].findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===r.officialCardId);assert(n>=0,r.name);return pools[i].splice(n,1)[0];}
 function basic(i){const n=pools[i].findIndex(c=>c.kind==='pokemon'&&c.basic&&E.getReferenceEffectRecord(c)?.officialCardId!==tera.officialCardId);assert(n>=0);return pools[i].splice(n,1)[0];}
 const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:1,energies:[],energyCards:[],tools:[]});
 const holder=mon(take(0,hoot)),evo=take(0,owl),tc=take(position==='opponent'?1:0,tera);
 for(let i=0;i<2;i++){const p=g.players[i];p.active=mon(i===0&&position==='active'?tc:basic(i));p.bench=i===0?[holder,...(position==='bench'?[mon(tc)]:[])]:position==='opponent'?[mon(tc)]:[];p.hand=i===0?[evo,...(position==='hand'?[tc]:[])]:[];if(i===0&&position==='none')pools[i].push(tc);p.discard=[];p.prizes=6;p.prizeCards=pools[i].splice(0,6);p.prizeSlots=p.prizeCards.map(c=>c.id);p.deck=pools[i];p.turnLimits={supporterUsed:false,abilityUses:{}};p.normalEnergyAttached=false;}
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
 const act=a=>{const r=port.dispatch('you',a);assert(r.ok,JSON.stringify({a,errors:r.errors}));};
 act({type:'evolve',cardId:evo.id,targetInstanceId:holder.id});
 const enabled=()=>port.getPokemonActions('you',holder.id).some(o=>o.kind==='ability'&&o.enabled&&o.label==='ほうせきさがし');
 assert.equal(enabled(),['active','bench'].includes(position),position);
 if(position==='hand'){act({type:'bench_basic',cardId:tc.id});assert.equal(enabled(),false,'late Tera cannot reopen window');}
 console.log('OWL_TERA_CONDITION_PASS',position);
}
for(const position of ['active','bench','opponent','hand','none'])liveOwl(position);
async function noFalseEvolution(){
 const holder={id:'holder',name:'ユンゲラー'},newCard={id:'new',name:'フーディン'},oldCard={id:'old',name:'フーディンex'};
 const player={id:'you',active:holder,bench:[],hand:[newCard,oldCard]},state={status:'active',turnPlayer:'you',players:[player],history:[]};
 let prompts=0,uses=0;let current={kind:'ability',enabled:false,label:'サイコドロー',action:{abilityId:'new'},referenceEffect:{plan:{origin:'evolve'}}};
 const ui=build(()=>state,{getPokemonActions:()=>[current]},c=>c?.id,async()=>{prompts++;return true},async(o)=>{assert.equal(o.action.abilityId,'new');uses++},{open:false},()=>({open:false}),null,{getReferenceEffectRecord:()=>null},async()=>[],()=>{});
 const before={players:[player],history:[]};
 const devolve={player:'you',details:{command:'DEVOLVE',targetInstanceId:'holder',cardIds:['old']}};
 assert.equal(ui.handEvolutionPlacement(before,{history:[devolve]},{type:'play_item'}),null);
 await ui.offerImmediateHandPlacement({type:'evolve',targetInstanceId:'holder',cardId:'new'});assert.equal(prompts,0);
 const actual={player:'you',details:{command:'EVOLVE',fromZone:'hand',targetInstanceId:'holder',cardId:'new'}};
 assert.deepEqual(ui.handEvolutionPlacement(before,{history:[devolve,actual]},{type:'play_item'}),{type:'evolve',targetInstanceId:'holder',cardId:'new'});
 holder.name='フーディン';current={...current,enabled:true};
 await ui.offerImmediateHandPlacement({type:'evolve',targetInstanceId:'holder',cardId:'new'});assert.equal(prompts,1);assert.equal(uses,1);
 console.log('DEVOLUTION_UI_NO_FALSE_PROMPT_PASS');
}
noFalseEvolution().catch(e=>{console.error(e);process.exitCode=1;});
