'use strict';
const assert = require('node:assert/strict');

function run(engine, selectedId) {
  const records = new Map(engine.getReferenceEffectCatalog({includeExtensions:true}).records
    .map(row => [String(row.officialCardId), row]));
  const entry = (id,count) => {
    const row = records.get(id);
    assert(row, 'MISSING_PRINT:'+id);
    return {name:row.deckName, category:row.category, referenceOfficialCardId:id, count};
  };
  const print = card => String(engine.getReferenceEffectRecord(card)?.officialCardId);
  const pairs = [
    ['45726','45727'], ['45726','45858'], ['46706','46707'],
    ['46706','47128'], ['48931','48932'],
  ];
  return pairs.filter(pair=>!selectedId||pair.includes(selectedId)).map(([source,target]) => {
    const manifest = {decks:[
      {id:'own',cards:[entry('45725',4),entry('46347',4),entry(source,4),entry(target,4),entry('48485',4),entry('49461',40)]},
      {id:'other',cards:[entry('46548',4),entry('49461',56)]},
    ]};
    let game, seed;
    for(seed=1;seed<=4000;seed++){
      let state=seed;
      const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      const initial=engine.createReferenceValidationMatch(manifest,{rng,firstPlayer:'you'});
      if(!initial.ok)continue;
      const own=initial.game.players[0];
      if(print(own.active)==='45725'&&own.bench.length&&[source,target,'48485','49461'].every(id=>own.hand.some(card=>print(card)===id))&&own.deck.some(card=>print(card)===target)){
        game=initial.game;break;
      }
    }
    assert(game,'LEGAL_OPENING_UNAVAILABLE');
    const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
    assert(port.loadGame(game).ok,'INITIAL_AUDIT');
    const own=()=>game.players[0];
    const legal=(type,predicate=()=>true)=>engine.getLegalActions(game,game.turnPlayer).actions.find(action=>action.type===type&&predicate(action));
    const send=(action)=>{
      assert(action,'MISSING_LEGAL_ACTION');
      const result=port.dispatch(game.turnPlayer,action);
      assert(result.ok,JSON.stringify(result.errors));
    };
    const attach=()=>send(legal('attach_energy',action=>action.target==='active'&&print(own().hand[action.cardIndex])==='49461'));
    while(game.pendingReferenceChoice)send(legal('resolve_reference_choice',action=>action.drawCount===0));
    attach();
    send(legal('end_turn'));
    send(legal('end_turn'));
    const base=own().active.id, direct=own().hand.find(card=>print(card)===target).id;
    const illegal={type:'evolve',cardId:direct,targetInstanceId:base};
    const before=JSON.stringify(game);
    assert.equal(port.canDispatch('you',illegal),false);
    assert.equal((port.rejectAction??port.dispatch)('you',illegal).ok,false);
    assert.equal(JSON.stringify(game),before);
    send(legal('evolve',action=>action.targetInstanceId===base&&print(own().hand.find(card=>card.id===action.cardId))===source));
    assert.equal(print(own().active),source);
    attach();
    send(legal('attach_tool',action=>action.targetInstanceId===base&&print(own().hand.find(card=>card.id===action.cardId))==='48485'));
    assert(!legal('use_ability',action=>action.sourceInstanceId===base),'ACTIVE_ABILITY_FORBIDDEN');
    send(legal('retreat'));
    const benched=own().bench.find(card=>card.id===base);
    const attached=JSON.stringify([benched.energyCards,benched.tools,benched.damage]);
    const outgoing=benched.evolutionCards[0].id;
    const ability=records.get(source).abilities[0];
    const incoming=own().deck.find(card=>print(card)===target).id;
    send({type:'use_ability',sourceInstanceId:base,abilityId:ability.effectId,selections:{cards:[incoming]}});
    const evolved=own().bench.find(card=>card.id===base);
    assert.equal(print(evolved),target);
    assert.equal(evolved.evolutionCards[0].id,incoming);
    assert(own().deck.some(card=>card.id===outgoing));
    assert.equal(JSON.stringify([evolved.energyCards,evolved.tools,evolved.damage]),attached);
    const saved=JSON.stringify(game);
    assert(port.restoreSession(port.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(game),saved);
    return {source,target,seed,result:'PASS'};
  });
}

module.exports=run;
if(require.main===module){
  const fs=require('node:fs'),vm=require('node:vm'),context={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),context);
  console.log(JSON.stringify(run(context.window.Pokeca),null,2));
}
