'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const ctx={window:{}};for(const f of ['deck-code-import','saved-decks'])vm.runInNewContext(fs.readFileSync('ui/'+f+'.js','utf8'),ctx);
const importer=ctx.window.PokecaDeckCodeImport,saved=ctx.window.PokecaSavedDecks;
const registry=read('data/official-image-registry.json'),formal=read('data/reference-effects/catalog.json'),
 classification=read('data/deck-building/catalog.json'),images=read('data/deck-building/m7-official-image-extension.json'),
 extra=read('data/deck-building/official-import-verified-extension.json');
const cards=importer.catalogFrom(registry,formal,classification,images,extra);
const plans=saved.plansFrom(read('data/reference-effects/plans.json'),read('data/effect-extensions/compiled.json'));
const ids={'46960':['goods','STRETCHER','夜のタンカ'],'50970':['tool','TOOL_RETREAT_DISCOUNT_TWO','ふうせん'],
 '50972':['support','BROCK','タケシのスカウト'],'25405':['support','JUDGE','ジャッジマン'],'25481':['support','JUDGE','ジャッジマン']};
for(const [id,[category,mechanic,name]] of Object.entries(ids)){
 const card=cards.get(id),plan=plans.get(id);
 assert(card&&plan,id+' exact identity/effect absent');
 assert.equal(card.name,name);assert.equal(card.category,category);
 assert.equal(saved.connectionError(id,card,plan),'');
 assert.equal(plan.mainPlan.mechanic,mechanic);
 assert.equal(importer.matchCatalog({source:'official-recipe-html',cards:[{officialCardId:id,count:1,category}]},cards).cards[0].identityStatus,'CONFIRMED');
}
for(const id of ['25405','25481']){
 const proof=extra.records.find(r=>r.officialCardId===id);
 assert.equal(cards.get(id).legacyStandard,true);
 assert.equal(proof.regulationMark,null);
 const invalid={...proof,markEvidence:{...proof.markEvidence,fullImageIdentityReviewed:false}};
 assert(!importer.catalogFrom(registry,formal,classification,images,{records:[invalid]}).has(id));
}
assert.equal(cards.get('50970').number,'081/M-P');assert.equal(cards.get('50972').number,'083/M-P');
assert.equal(cards.get('50970').regulationMark,'I');assert.equal(cards.get('50972').regulationMark,'I');
for(const judge of ['25405','25481']){
 const deck={name:'未照合5枚の再現',cards:{47159:4,46944:4,42945:47},categories:{},blocked:[
   ...['46960','50970','50972',judge].map(id=>({officialCardId:id,count:id==='50972'?2:1,category:ids[id][0],
     identityStatus:'UNVERIFIED',reason:'OFFICIAL_PRINT_UNVERIFIED'}))]};
 const recovered=saved.refreshBlockedPrints(deck,cards);
 assert.equal(saved.total(deck),60);assert.equal(saved.total(recovered),60);assert.equal(recovered.blocked.length,0);
 assert.equal(deck.blocked.length,4);assert.equal(recovered.cards['50972'],2);
 assert.equal(saved.diagnoseDeck(recovered,cards,plans).deckReady,true);
 const entries=saved.matchEntries(recovered,cards,plans);
 // Set up independent controlled effect scenarios through the normal runtime
 // with the exact IDs from the imported deck (not name-based substitutions).
 const Ectx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),Ectx);
 const E=Ectx.window.Pokeca,manifest={decks:[0,1].map(()=>({name:deck.name,total:60,cards:entries}))};
 function setup(){
  let seed=2;
  const result=E.createReferenceValidationMatch(manifest,{firstDeck:0,startingBench:{you:[],ai:[]},rng:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}});
  assert(result.ok);let g=result.game;
  delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.turnNumber=3;g.turnPlayer='you';
  g.effectStates=[];g.history=[];
  for(const p of g.players){
   const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean);
   const take=id=>{const i=pool.findIndex(c=>c.validationReference.officialCardId===id);assert(i>=0,id);return pool.splice(i,1)[0];};
   const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[]});
   p.active=mon(take('47159'));p.bench=[mon(take('46944'))];
   p.hand=['46960','50970','50972',judge,'42945','42945'].map(take);
   p.discard=[take('42945')];p.prizeCards=pool.splice(0,6);p.deck=pool;p.prizes=6;p.turnLimits={supporterUsed:false,abilityUses:{}};p.normalEnergyAttached=false;
  }
  const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
  return {port,get game(){return g;},do(a){const r=port.dispatch('you',a);assert(r.ok,JSON.stringify({action:a,errors:r.errors}));},
   handAction(id,type){const c=g.players[0].hand.find(c=>c.validationReference.officialCardId===id);const o=port.getHandOptions('you',c.id).find(x=>x.ok&&x.action.type===type);assert(o,JSON.stringify({id,type}));return o;}};
 }
 let t=setup(),p=t.game.players[0],discard=p.discard[0].id;
 let a=t.handAction('46960','play_item').action;a.selections={cards:[discard]};t.do(a);
 assert(t.game.players[0].hand.some(c=>c.id===discard));
 t=setup();p=t.game.players[0];
 assert.equal(p.active.retreatCost,2);a=t.handAction('50970','attach_tool').action;a.targetInstanceId=p.active.id;t.do(a);
 assert.equal(t.game.players[0].active.tools[0].validationReference.officialCardId,'50970');
 assert.equal(t.game.players[0].active.retreatCost,0);
 t.do({type:'retreat',benchInstanceId:t.game.players[0].bench[0].id,energyIds:[]});
 assert.equal(t.game.players[0].active.validationReference.officialCardId,'46944');
 t=setup();p=t.game.players[0];let choices=p.deck.filter(c=>c.kind==='pokemon'&&c.validationReference.officialCardId==='46944').slice(0,2).map(c=>c.id);
 assert.equal(choices.length,2);a=t.handAction('50972','play_supporter').action;a.selections={cards:choices};t.do(a);
 assert(choices.every(id=>t.game.players[0].hand.some(c=>c.id===id)));
 t=setup();t.do(t.handAction(judge,'play_supporter').action);
 assert(t.game.players.every(p=>p.hand.length===4));
}
console.log('PASS exact IDs, imported 60 unchanged, native legacy rejection, stretcher recovery, balloon retreat, Brock search, both Judge originals');
