'use strict';
const assert=require('node:assert/strict');
const {guardedEngine}=require('./attack-final-worker-integration-20261202.cjs');
// 50691: legal play, active-only opposing healing restriction and bench control.
function verifyRecord(E,r,kind,e){
 if(kind!=='ability'||String(r.officialCardId)!=='50691')return null;
 assert.equal(e.plan.mechanic,'PASSIVE_OPPONENT_ACTIVE_HEAL_LOCK');
 const counts={actions:0,parity:0,rollbacks:0,restores:0};
 const api=guardedEngine(E,counts);
 const catalog=new Map(api.getReferenceEffectCatalog({includeExtensions:true}).records.map(row=>[String(row.officialCardId),row]));
 const registered=catalog.get('50691').abilities[e.effectIndex];
 assert.equal(registered.effectId,e.effectId);assert.equal(registered.text,e.text);assert.deepEqual(JSON.parse(JSON.stringify(registered.plan)),JSON.parse(JSON.stringify(e.plan)));
 const entry=(id,count)=>{const row=catalog.get(id);assert(row,'MISSING_PRINT:'+id);return {name:row.deckName,category:row.category,referenceOfficialCardId:id,count};};
 const print=c=>String(api.getReferenceEffectRecord(c)?.officialCardId);
 const mon='46347',aura='50691',backup='50224',heal='50177',energy='49460';
 const manifest={decks:[
  {id:'own',cards:[entry(mon,4),entry(aura,4),entry(energy,52)]},
  {id:'other',cards:[entry(mon,4),entry(backup,4),entry(heal,4),entry(energy,48)]}
 ]};
 manifest.decks.reverse();
 let game,seed;
 for(seed=1;seed<=8000;seed++){
  let state=seed;const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const result=api.createReferenceValidationMatch(manifest,{rng,firstPlayer:'ai'});
  if(!result.ok)continue;
  const [o,p]=result.game.players;
  if(print(p.active)===mon&&p.bench.some(c=>print(c)===aura)&&print(o.active)===mon&&o.bench.length&&p.hand.filter(c=>print(c)===energy).length>=2&&o.hand.filter(c=>print(c)===energy).length>=2&&o.hand.some(c=>print(c)===heal)){game=result.game;break;}
 }
 assert(game,'LIFE_BIND_OPENING_UNAVAILABLE');
 const port=api.createUIPort({getGame:()=>game,setGame:n=>{game=n;}});assert(port.loadGame(game).ok);
 const legal=(actor,type,predicate=()=>true)=>api.getLegalActions(game,actor).actions.find(a=>a.type===type&&predicate(a));
 const send=(actor,a)=>{assert(a,'LIFE_BIND_MISSING_LEGAL_ACTION:'+actor);assert(port.dispatch(actor,a).ok);};
 while(game.pendingReferenceChoice){const actor=game.pendingReferenceChoice.playerId;send(actor,legal(actor,'resolve_reference_choice',a=>a.drawCount===0));}
 const attach=actor=>send(actor,legal(actor,'attach_energy',a=>a.target==='active'));
 const end=actor=>send(actor,legal(actor,'end_turn'));
 const attack=actor=>send(actor,legal(actor,'attack_turn',a=>a.attackIndex===0));
 attach('ai');end('ai');attach('you');end('you');
 attach('ai');attack('ai');attach('you');attack('you');end('ai');
 const start=port.getSnapshot(),target=start.players[0].active.id,own=start.players[1].active.id;
 assert.equal(start.players[0].active.damage,20);assert.equal(start.players[1].active.damage,20);
 const playHeal=()=>{const c=game.players[0].hand.find(c=>print(c)===heal);assert(c);send('you',legal('you','play_supporter',a=>a.cardId===c.id));};
 const check=(retreat)=>{
  game=structuredClone(start);assert(port.loadGame(game).ok);
  if(retreat)send('you',legal('you','retreat'));
  const before=port.getSnapshot();playHeal();
  const after=port.getSnapshot(),actual=[after.players[0].active,...after.players[0].bench].find(c=>c.id===target);
  assert.equal(actual.damage,retreat?0:20);
  assert.equal(after.players[1].active.id,own);assert.equal(after.players[1].active.damage,0);
  const events=after.history.slice(before.history.length);
  assert(events.some(h=>h.details?.command==='HEAL'&&h.details.targetInstanceId===target&&h.details.amount===(retreat?20:0)&&Boolean(h.details.prevented)===!retreat));
  assert(port.restoreSession(port.getResumeSnapshot()).ok);
 };
 check(false);check(true);
 assert(counts.actions>0&&counts.parity>0&&counts.restores===2);
 return {status:'SUCCEEDED',details:{id:'50691',seed,counts,activePrevented:true,benchHealed:20,ownHealed:20}};
}
module.exports={verifyRecord};
