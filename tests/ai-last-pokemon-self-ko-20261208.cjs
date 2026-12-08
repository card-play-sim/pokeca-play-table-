'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../engine/pokeca_ai_port.cjs'),'utf8');
const mod={exports:{}};
vm.runInNewContext(source,{module:mod,exports:mod.exports,require:name=>{
 if(name==='./pokeca_mobile_adapter')return {};
 throw Error('Unexpected dependency '+name);
}});
const filter=mod.exports.avoidLastPokemonSelfKO;
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const records=engine.getReferenceEffectCatalog({includeExtensions:true}).records;
const bombRecords=records.filter(r=>r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout===true));
assert(bombRecords.some(r=>r.name==='サマヨール'));
assert(bombRecords.some(r=>r.name==='ヨノワール'));
const record=c=>records.find(r=>String(r.officialCardId)===String(c?.referenceOfficialCardId));
const runtime={record};
const end={type:'end_turn'},other={type:'bench_basic',cardId:'new-basic'};
for(const print of bombRecords){
 const ability=print.abilities.find(a=>a.name==='カースドボム');
 const active={id:'root',referenceOfficialCardId:print.officialCardId,hp:90,damage:0};
 const target={id:'enemy',hp:200,damage:0};
 const bench={id:'reserve',hp:70,damage:0};
 const bomb={type:'use_ability',sourceInstanceId:'root',abilityId:ability.effectId,selections:{target:['enemy']}};
 const make=(a=active,b=[])=>({referenceEffectValidation:true,turnPlayer:'ai',players:[{id:'ai',active:a,bench:b},{id:'you',active:target,bench:[]}]});
 const run=(g,actions=[bomb,end,other])=>Array.from(filter(g,'ai',actions,runtime));
 const single=make(),pristine=JSON.stringify(single);
 assert.deepEqual(run(single),[end,other],'last Pokemon cannot self-KO');
 assert.equal(JSON.stringify(single),pristine);
 assert.deepEqual(run(make(active,[bench])),[bomb,end,other],'retain legal sacrifice with healthy reserve');
 assert.deepEqual(run(make(active,[{...bench,damage:70}])),[end,other],'already knocked out reserve does not count');
 assert.deepEqual(run(make(bench,[active])),[bomb,end,other],'bench bomb leaves active');
 assert.deepEqual(run({...single,pendingPrizeSelection:{playerId:'ai'}}),[bomb,end,other]);
 assert.deepEqual(run({...single,turnPlayer:'you'}),[bomb,end,other]);
 assert.deepEqual(run(single,[{...bomb,abilityId:'different'},end]),[{...bomb,abilityId:'different'},end],'do not suppress unrelated abilities');
 assert.deepEqual(run(single,[end]),[end]);
}
console.log('LAST_POKEMON_SELF_KO_GUARD_PASS '+bombRecords.length+' official bomb prints');
const avoidAttach=mod.exports.avoidSelfKOSupportAttachments;
const midPrint=bombRecords.find(r=>r.name==='サマヨール');
const rootPrint=records.find(r=>r.name==='ヨマワル'&&r.facts?.basic);
const attachActive={type:'attach_energy',cardIndex:0,target:'active'};
const attachBench={type:'attach_energy',cardIndex:0,target:0};
const dark={id:'dark',kind:'energy',energyType:'悪'};
const actor={id:'ai',active:{id:'root',referenceOfficialCardId:midPrint.officialCardId,hp:90},bench:[{id:'attacker',hp:100}],hand:[dark],strategyDeckProfile:{evolutionLines:{'ヨマワル':3}}};
const board={referenceEffectValidation:true,turnPlayer:'ai',players:[actor,{id:'you',hand:[]}]};
const ar={...runtime,fullCatalog:{records}};
const check=(g=board,rt=ar)=>Array.from(avoidAttach(g,'ai',[attachActive,attachBench,end],rt));
assert.deepEqual(check(),[attachBench,end],'do not waste Dark energy on evolved bomb support');
const root={...board,players:[{...actor,active:{id:'root',referenceOfficialCardId:rootPrint.officialCardId,hp:60}},board.players[1]]};
assert.deepEqual(check(root),[attachBench,end],'protect planned Duskull support line');
const sole={...board,players:[{...actor,bench:[]},board.players[1]]};
assert.deepEqual(Array.from(avoidAttach(sole,'ai',[attachActive,end],ar)),[end],'pass rather than waste manual attachment');
assert.deepEqual(check(board,{...ar,previewAITransition:()=>({}),previewAIOptions:()=>({moves:[{}]}),previewAIAttack:()=>({exact:true,win:true})}),[attachActive,attachBench,end],'retain proved winning attack');
console.log('BOMB_SUPPORT_ENERGY_ROLE_PASS');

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
 assert(!policy.legalActions.some(isBomb),'AI cannot choose last Pokemon bomb');
 assert(policy.legalActions.some(a=>a.type==='end_turn'),'safe pass is available');
 const pristine=JSON.stringify(game);
 const chosen=engine.chooseTacticalCandidate(policy);
 assert(!isBomb(chosen));assert.equal(JSON.stringify(game),pristine);
 const variant=JSON.parse(pristine);
 for(const p of variant.players){p.deck.reverse();p.prizeCards.reverse();}
 assert(!engine.getAIPolicyOptions(variant,'you').legalActions.some(isBomb));
 assert(port.dispatch('you',legal).ok,'human can still use the effect');
 console.log('LAST_POKEMON_SELF_KO_REAL_GATEWAY_PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
