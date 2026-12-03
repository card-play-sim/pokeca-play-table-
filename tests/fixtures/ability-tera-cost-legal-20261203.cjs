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
  return [false,true].map(tera=>{
    const partner=tera?'45707':'46347';
    const manifest={decks:[
      {id:'own',cards:[entry('46208',4),entry('46209',4),entry(partner,4),entry('44962',48)]},
      {id:'opponent',cards:[entry('46548',4),entry('44962',56)]},
    ]};
    let game,seed;
    for(seed=1;seed<=1000;seed++){
      let state=seed;
      const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      const created=engine.createReferenceValidationMatch(manifest,{rng,firstPlayer:'you'});
      if(!created.ok)continue;
      const own=created.game.players[0];
      if(print(own.active)==='46208'&&own.bench.some(c=>print(c)===partner)&&['44962','46209'].every(id=>own.hand.some(c=>print(c)===id))){
        game=created.game;break;
      }
    }
    assert(game,'LEGAL_OPENING_UNAVAILABLE');
    const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
    assert(port.loadGame(game).ok);
    const legal=(type,predicate=()=>true)=>engine.getLegalActions(game,game.turnPlayer).actions.find(a=>a.type===type&&predicate(a));
    const send=action=>{
      assert(action,'MISSING_LEGAL_ACTION');
      const result=port.dispatch(game.turnPlayer,action);
      assert(result.ok,JSON.stringify(result.errors));
    };
    while(game.pendingReferenceChoice)send(legal('resolve_reference_choice',a=>a.drawCount===0));
    send(legal('attach_energy',a=>a.target==='active'));
    assert.equal(legal('attack_turn'),undefined);
    send(legal('end_turn'));
    send(legal('end_turn'));
    const own=game.players[0];
    send(legal('evolve',a=>a.targetInstanceId===own.active.id&&print(own.hand.find(c=>c.id===a.cardId))==='46209'));
    const attack=legal('attack_turn',a=>a.attackIndex===0);
    assert.equal(Boolean(attack),tera,'WRONG_TERA_COST');
    if(tera){
      const previous=game.history.length;
      send(attack);
      assert(game.history.slice(previous).some(h=>h.details?.command==='DAMAGE'&&h.details.amount===230),'WRONG_ATTACK_DAMAGE');
      assert.equal(game.players[0].active.damage,50,'WRONG_RECOIL');
    }else{
      const previous=JSON.stringify(game);
      const invalid={type:'attack_turn',attackIndex:0};
      assert.equal((port.rejectAction??port.dispatch)('you',invalid).ok,false);
      assert.equal(JSON.stringify(game),previous);
    }
    const before=JSON.stringify(game);
    assert(port.restoreSession(port.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(game),before);
    return {id:'46209',tera,seed,result:'PASS'};
  });
}
module.exports=run;
if(require.main===module){
  const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
  console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));
}
