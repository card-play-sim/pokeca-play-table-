'use strict';
const assert = require('node:assert/strict');

function run(engine) {
  const catalog=new Map(engine.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));
  const entry=(id,count)=>{
    const row=catalog.get(id);
    assert(row,'MISSING_PRINT:'+id);
    return {name:row.deckName,category:row.category,referenceOfficialCardId:id,count};
  };
  const print=card=>String(engine.getReferenceEffectRecord(card)?.officialCardId);
  const manifest={decks:[
    {id:'own',cards:[entry('50918',4),entry('46347',4),entry('49460',52)]},
    {id:'opponent',cards:[entry('46548',4),entry('49460',56)]},
  ]};
  let game,seed;
  for(seed=1;seed<=1000;seed++){
    let state=seed;
    const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const created=engine.createReferenceValidationMatch(manifest,{rng,firstPlayer:'you'});
    if(!created.ok)continue;
    const own=created.game.players[0];
    if(print(own.active)==='46347'&&own.hand.some(c=>print(c)==='50918')){
      game=created.game;break;
    }
  }
  assert(game,'LEGAL_OPENING_UNAVAILABLE');
  const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
  assert(port.loadGame(game).ok);
  while(game.pendingReferenceChoice){
    const actor=game.pendingReferenceChoice.playerId;
    const decline=engine.getLegalActions(game,actor).actions.find(a=>a.type==='resolve_reference_choice'&&a.drawCount===0);
    assert(decline&&port.dispatch(actor,decline).ok);
  }
  const source=game.players[0].hand.find(c=>print(c)==='50918').id;
  const top=game.players[0].deck[0],order=game.players[0].deck.map(c=>c.id);
  const option=engine.getLegalActions(game,'you').actions.find(a=>a.type==='use_ability'&&a.sourceInstanceId===source);
  assert(option&&port.dispatch('you',option).ok);
  assert(game.players[0].discard.some(c=>c.id===source));
  assert.equal(JSON.stringify(game.players[0].deck.map(c=>c.id)),JSON.stringify(order));
  const own=port.getView('you').history.findLast(h=>h.details?.mechanic==='ABILITY_HAND_PEEK_DISCARD');
  assert(own&&own.details.cardName===top.name&&own.details.cardIds[0]===top.id);
  assert.equal(port.getView('ai').history.some(h=>h.details?.cardIds?.includes(top.id)),false);
  const before=JSON.stringify(game);
  assert(port.restoreSession(port.getResumeSnapshot()).ok);
  assert.equal(JSON.stringify(game),before);
  return [{id:'50918',seed,result:'PASS'}];
}
module.exports=run;
if(require.main===module){
  const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
  console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));
}
