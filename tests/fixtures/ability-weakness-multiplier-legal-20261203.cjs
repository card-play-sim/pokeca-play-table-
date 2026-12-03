'use strict';
const assert=require('node:assert/strict');

function run(engine) {
  const catalog=new Map(engine.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));
  const entry=(id,count)=>{
    const row=catalog.get(id);
    assert(row,'MISSING_PRINT:'+id);
    return {name:row.deckName,category:row.category,referenceOfficialCardId:id,count};
  };
  const print=card=>String(engine.getReferenceEffectRecord(card)?.officialCardId);
  const attacker='46188';
  const attackIndex=catalog.get(attacker).attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&a.cost.length===1&&Number(a.damage)===20);
  assert(attackIndex>=0);
  return [false,true].map(enabled=>{
    const partner=enabled?'50615':'46347';
    const manifest={decks:[
      {id:'own',cards:[entry('50616',4),entry(partner,4),entry('49460',52)]},
      {id:'opponent',cards:[entry(attacker,4),entry('49460',56)]},
    ]};
    let game,seed;
    for(seed=1;seed<=1000;seed++){
      let state=seed;
      const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      const created=engine.createReferenceValidationMatch(manifest,{rng,firstPlayer:'ai'});
      if(!created.ok)continue;
      const [own,other]=created.game.players;
      if(print(own.active)==='50616'&&own.bench.some(c=>print(c)===partner)&&other.hand.some(c=>print(c)==='49460')){
        game=created.game;break;
      }
    }
    assert(game,'LEGAL_OPENING_UNAVAILABLE');
    const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
    assert(port.loadGame(game).ok);
    const legal=(actor,type,predicate=()=>true)=>engine.getLegalActions(game,actor).actions.find(a=>a.type===type&&predicate(a));
    const send=(actor,action)=>{
      assert(action,'MISSING_LEGAL_ACTION');
      const result=port.dispatch(actor,action);
      assert(result.ok,JSON.stringify(result.errors));
    };
    while(game.pendingReferenceChoice){
      const actor=game.pendingReferenceChoice.playerId;
      send(actor,legal(actor,'resolve_reference_choice',a=>a.drawCount===0));
    }
    send('ai',legal('ai','attach_energy',a=>a.target==='active'));
    assert.equal(legal('ai','attack_turn'),undefined);
    send('ai',legal('ai','end_turn'));
    send('you',legal('you','end_turn'));
    send('ai',legal('ai','attack_turn',a=>a.attackIndex===attackIndex));
    assert.equal(game.players[0].active.damage,enabled?60:40);
    const before=JSON.stringify(game);
    assert(port.restoreSession(port.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(game),before);
    return {id:'50616',enabled,seed,result:'PASS'};
  });
}
module.exports=run;
if(require.main===module){
  const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
  console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));
}
