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

function liveDevolution(){
 const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
 const abra=records.find(r=>r.name==='ケーシィ'&&r.facts.basic),kadabra=psychic.find(r=>r.name==='ユンゲラー'),alakazams=psychic.filter(r=>r.name==='フーディン'),clock=records.find(r=>r.name==='あやしい時計'&&r.mainPlan?.mode==='devolve');
 assert(abra&&kadabra&&alakazams.length>=2&&clock);
 for(const r of [abra,kadabra,...alakazams.slice(0,2),clock]){
  const deck=manifest.decks[0],donor=deck.cards.find(c=>c.category==='item'&&c.count>1);assert(donor);donor.count--;deck.cards.push({name:r.name,category:r.category,count:1,referenceOfficialCardId:r.officialCardId});
 }
 let seed=52;const m=E.createReferenceValidationMatch(manifest,{rng:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;},startingBench:{you:[],ai:[]}});
 assert(m.ok,JSON.stringify(m.errors));let g=m.game;delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.turnNumber=8;g.turnPlayer='you';g.referenceTurnOwner='you';
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 function take(r){const n=pools[0].findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===r.officialCardId);assert(n>=0,r.name);return pools[0].splice(n,1)[0];}
 function basic(i){const n=pools[i].findIndex(c=>c.kind==='pokemon'&&c.basic);assert(n>=0);return pools[i].splice(n,1)[0];}
 const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:1,energies:[],energyCards:[],tools:[]});
 const holder=mon(take(abra)),mid=take(kadabra),old=take(alakazams[0]),next=take(alakazams[1]),item=take(clock);
 for(let i=0;i<2;i++){const p=g.players[i];p.active=mon(basic(i));p.bench=i===0?[holder]:[];p.hand=i===0?[mid,old,next,item]:[];p.discard=[];p.prizes=6;p.prizeCards=pools[i].splice(0,6);p.prizeSlots=p.prizeCards.map(c=>c.id);p.deck=pools[i];p.turnLimits={supporterUsed:false,abilityUses:{}};p.normalEnergyAttached=false;}
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
 const act=(a,actor='you')=>{const r=port.dispatch(actor,a);assert(r.ok,JSON.stringify({a,errors:r.errors}));};
 const turn=()=>{act({type:'end_turn'});act({type:'end_turn'},'ai');};
 const evolve=c=>({type:'evolve',cardId:c.id,targetInstanceId:holder.id});
 const option=()=>port.getPokemonActions('you',holder.id).find(o=>o.kind==='ability'&&o.enabled&&o.label==='サイコドロー');
 const draw=n=>{const o=option();assert(o);const before=g.players[0].hand.length;act(o.action);assert.equal(g.players[0].hand.length,before+n);assert(!option());};
 const current=()=>g.players[0].bench.find(c=>c.id===holder.id);
 act(evolve(mid));draw(2);turn();act(evolve(old));draw(3);
 assert.equal(E.getReferenceEffectRecord(current()).officialCardId,alakazams[0].officialCardId);
 const opts=port.getHandOptions('you',item.id),use=opts.find(o=>o.action.type==='play_item'&&o.ok);assert(use,JSON.stringify(opts));
 const stage=use.requests.find(r=>r.key==='stageTarget');assert(stage);const idx=stage.candidates.findIndex(c=>(c.instanceId||c.id)===holder.id);assert(idx>=0);
 act({...use.action,selections:{stageTarget:[holder.id],['stageCard'+idx]:[old.id]}});
 assert.equal(current().name,'ユンゲラー');assert(g.players[0].hand.some(c=>c.id===old.id));assert(!option(),'devolution must not trigger Psychic Draw');
 const before=JSON.stringify(port.getSnapshot());assert(!port.dispatch('you',evolve(next)).ok,'same turn ordinary re-evolution forbidden');assert.equal(JSON.stringify(port.getSnapshot()),before);
 turn();act(evolve(next));assert.equal(E.getReferenceEffectRecord(current()).officialCardId,alakazams[1].officialCardId);draw(3);
 assert(g.players[0].hand.some(c=>c.id===old.id));assert(current().evolutionCards.some(c=>c.id===next.id));assert(!current().evolutionCards.some(c=>c.id===old.id));
 console.log('CLOCK_DIFFERENT_ALAKAZAM_REAL_MATCH_PASS',alakazams.slice(0,2).map(r=>r.officialCardId).join(','));
}
liveDevolution();

async function auditEveryEntryPrint(){
 const groups={bench:[],evolve:[]};let cases=0;
 for(const r of records){
  for(const a of r.abilities||[]){
   const group=a.plan?.origin==='evolve'?'evolve':a.plan?.origin==='bench'||a.plan?.mechanic==='MEOWTH_ENTRY'?'bench':null;
   if(!group)continue;
   groups[group].push({id:r.officialCardId,name:r.name,ability:a.name,mechanic:a.plan.mechanic});
   for(const enabled of [false,true]){
    const mon={id:'holder',name:r.name},player={id:'you',active:{id:'other'},bench:[mon],hand:[]},state={status:'active',turnPlayer:'you',players:[player],history:[]};
    let prompts=0,uses=0;
    const option={kind:'ability',enabled,label:a.name,action:{type:'use_ability',abilityId:a.effectId},referenceEffect:{plan:a.plan}};
    const ui=build(()=>state,{getPokemonActions:()=>[option]},c=>c?.id,async msg=>{assert(msg.includes(r.name)&&msg.includes(a.name));prompts++;return true;},async(o,s)=>{assert.equal(o,option);assert(s.entryConfirmed);uses++;},{open:false},()=>({open:false}),null,{getReferenceEffectRecord:()=>null},async()=>[],()=>assert.fail('unexpected dispatch'));
    assert(ui.isImmediateHandEntryOption(option),r.officialCardId);
    await ui.offerImmediateHandPlacement(group==='evolve'?{type:'evolve',targetInstanceId:'holder'}:{type:'bench_basic',cardId:'holder'});
    assert.equal(prompts,Number(enabled),r.officialCardId);assert.equal(uses,Number(enabled),r.officialCardId);
    // Trigger must not be presented by the other placement path.
    await ui.offerImmediateHandPlacement(group==='evolve'?{type:'bench_basic',cardId:'holder'}:{type:'evolve',targetInstanceId:'holder'});
    assert.equal(prompts,Number(enabled),r.officialCardId);assert.equal(uses,Number(enabled),r.officialCardId);cases+=2;
   }
  }
 }
 assert.equal(new Set(groups.evolve.map(x=>x.id)).size,71);
 assert.equal(new Set(groups.bench.map(x=>x.id)).size,31);
 console.log('ENTRY_ALL_PRINT_UI_PASS',JSON.stringify({benchPrints:31,evolutionPrints:71,cases,groups}));
}
auditEveryEntryPrint().catch(e=>{console.error(e);process.exitCode=1;});
