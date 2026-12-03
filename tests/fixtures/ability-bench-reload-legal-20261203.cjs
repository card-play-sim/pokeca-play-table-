'use strict';
const assert = require('node:assert/strict');

function run(engine,selectedId) {
  const catalog=new Map(engine.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));
  const entry=(id,count)=>{
    const row=catalog.get(id);
    assert(row,'MISSING_PRINT:'+id);
    return {name:row.deckName,category:row.category,referenceOfficialCardId:id,count};
  };
  const print=card=>String(engine.getReferenceEffectRecord(card)?.officialCardId);
  return ['47816','48454'].filter(id=>!selectedId||selectedId===id).map(id=>{
    const manifest={decks:[
      {id:'own',cards:[entry('47815',4),entry(id,4),entry('46347',4),entry('49461',48)]},
      {id:'opponent',cards:[entry('46548',4),entry('49461',56)]},
    ]};
    let game,seed;
    for(seed=1;seed<=4000;seed++){
      let state=seed;
      const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      const created=engine.createReferenceValidationMatch(manifest,{rng,firstPlayer:'you'});
      if(!created.ok)continue;
      const own=created.game.players[0];
      if(print(own.active)==='47815'&&own.bench.length&&own.hand.some(c=>print(c)===id)&&own.hand.filter(c=>print(c)==='49461').length>=3){
        game=created.game;break;
      }
    }
    assert(game,'LEGAL_OPENING_UNAVAILABLE');
    const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
    assert(port.loadGame(game).ok);
    const own=()=>game.players[0];
    const legal=(type,predicate=()=>true)=>engine.getLegalActions(game,game.turnPlayer).actions.find(a=>a.type===type&&predicate(a));
    const send=action=>{
      assert(action,'MISSING_LEGAL_ACTION');
      const result=port.dispatch(game.turnPlayer,action);
      assert(result.ok,JSON.stringify(result.errors));
    };
    while(game.pendingReferenceChoice)send(legal('resolve_reference_choice',a=>a.drawCount===0));
    const attach=()=>send(legal('attach_energy',a=>a.target==='active'&&print(own().hand[a.cardIndex])==='49461'));
    attach();
    send(legal('end_turn'));
    send(legal('end_turn'));
    const base=own().active.id;
    send(legal('evolve',a=>a.targetInstanceId===base&&print(own().hand.find(c=>c.id===a.cardId))===id));
    attach();
    assert(!legal('use_ability',a=>a.sourceInstanceId===base),'ACTIVE_ABILITY_AVAILABLE');
    send(legal('retreat'));
    const energy=Array.from(own().hand.filter(c=>print(c)==='49461').slice(0,2),c=>c.id);
    assert.equal(energy.length,2);
    const ability=catalog.get(id).abilities[0];
    send({type:'use_ability',sourceInstanceId:base,abilityId:ability.effectId,selections:{energy}});
    assert.deepEqual(Array.from(own().bench.find(c=>c.id===base).energyCards,c=>c.id),energy);
    assert(!legal('use_ability',a=>a.sourceInstanceId===base),'ABILITY_REUSED');
    const before=JSON.stringify(game);
    assert(port.restoreSession(port.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(game),before);
    return {id,seed,result:'PASS'};
  });
}
module.exports=run;
if(require.main===module){
  const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
  console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));
}
