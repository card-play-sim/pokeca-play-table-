'use strict';
// Legal gateway regression for normal generated bundle. No direct state writes.
function run(E,ids=['47317','47372']){
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:null;
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const results=[];
 for(const id of ids){
  const toolId='48485',energyId='49461',baseId='46347';
  assert(map.get(id)?.abilities.some(a=>a.plan?.mechanic==='ABILITY_BENCH_SELF_TOP'),'MISSING_PLAN:'+id);
  const manifest={decks:[{id:'you',cards:[entry(id,4),entry(baseId,4),entry(toolId,4),entry(energyId,48)]},{id:'opponent',cards:[entry('46548',4),entry(energyId,56)]}]};
  for(const scenario of ['bench-return','active-attack']){
   let g,seed,actions=0,restores=0,checks=0;
   for(let i=1;i<=3000;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you'});if(!q.ok)continue;const p=q.game.players[0];if(p.hand.some(c=>cid(c)===energyId)&&(scenario==='bench-return'?cid(p.active)===baseId&&p.bench.some(c=>cid(c)===id)&&p.hand.some(c=>cid(c)===toolId):cid(p.active)===id)){g=q.game;seed=i;break;}}
   assert(g,'NO_OPENING:'+id+':'+scenario);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok,'INITIAL_AUDIT');
   const check=(v,m)=>{assert(v,id+':'+m);checks++;};
   const own=()=>g.players[0],legal=(type,filter=()=>true,actor=g.turnPlayer)=>E.getLegalActions(g,actor).actions.find(a=>a.type===type&&filter(a));
   const send=(a,actor=g.turnPlayer)=>{assert(a,'MISSING_ACTION:'+scenario);const z=port.dispatch(actor,a);assert(z.ok,'GATEWAY:'+JSON.stringify({id,a,stage:z.stage,errors:z.errors}));actions++;};
   const resume=()=>{const before=JSON.stringify(g),z=port.restoreSession(port.getResumeSnapshot());check(z.ok&&JSON.stringify(g)===before,'RESUME');restores++;};
   while(g.pendingReferenceChoice){const actor=g.pendingReferenceChoice.playerId;send(legal('resolve_reference_choice',a=>a.drawCount===0,actor),actor);}
   resume();
   if(scenario==='bench-return'){
    const index=own().bench.findIndex(c=>cid(c)===id),mon=own().bench[index].id;
    const tool=own().hand.find(c=>cid(c)===toolId).id;
    send(legal('attach_tool',a=>a.cardId===tool&&a.targetInstanceId===mon));
    const en=own().hand.findIndex(c=>cid(c)===energyId),energy=own().hand[en].id;
    send(legal('attach_energy',a=>a.cardIndex===en&&a.target===index));
    check(own().bench[index].tools.some(c=>c.id===tool)&&own().bench[index].energyCards.some(c=>c.id===energy),'ATTACHED');
    resume();
    const before=own().deck.map(c=>c.id),discard=own().discard.length;
    send(legal('use_ability',a=>a.sourceInstanceId===mon));
    check(JSON.stringify(own().deck.map(c=>c.id))===JSON.stringify([mon,...before.slice(0,-1)]),'EXACT_DECK_ORDER');
    check(own().discard.length===discard+3&&[before.at(-1),tool,energy].every(id=>own().discard.some(c=>c.id===id)),'DISCARD_BOTTOM_AND_ATTACHMENTS');
    check(!own().bench.some(c=>c.id===mon),'BENCH_REMOVED');
    check(!own().deck[0].tools?.length&&!own().deck[0].energyCards?.length,'NO_ATTACHMENTS_IN_DECK');
    check(!legal('use_ability',a=>a.sourceInstanceId===mon),'NO_DECK_ABILITY');
    resume();
    send(legal('end_turn'));send(legal('end_turn'));
    check(own().hand.some(c=>c.id===mon),'NEXT_DRAW_SAME_PHYSICAL_CARD');resume();
   }else{
    const mon=own().active.id;
    check(!legal('use_ability',a=>a.sourceInstanceId===mon),'ACTIVE_ABILITY_FORBIDDEN');
    const en=own().hand.findIndex(c=>cid(c)===energyId);
    send(legal('attach_energy',a=>a.cardIndex===en&&a.target==='active'));
    check(!legal('attack_turn'),'FIRST_TURN_ATTACK_FORBIDDEN');
    send(legal('end_turn'));send(legal('end_turn'));
    send(legal('attack_turn',a=>a.attackIndex===0));
    check(g.players[1].active.damage===30,'ATTACK_30');resume();
   }
   results.push({id,scenario,seed,actions,restores,checks,result:'PASS'});
  }
 }
 return results;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
