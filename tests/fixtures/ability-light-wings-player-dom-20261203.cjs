'use strict';
const assert=require('node:assert/strict');
const {guardedEngine}=require('./attack-final-worker-integration-20261202.cjs');
const ids=['49663','50063','50079'];
function verifyRecord(E,r,kind,e){
 const id=String(r.officialCardId);
 if(kind!=='ability'||!ids.includes(id))return null;
 assert(e.plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'&&e.plan.abilityOnly);
 const counts={actions:0,parity:0,rollbacks:0,restores:0};
 const api=guardedEngine(E,counts);
 const catalog=new Map(api.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));
 const registered=catalog.get(id).abilities[e.effectIndex];
 assert.equal(registered.effectId,e.effectId);assert.equal(registered.text,e.text);assert.deepEqual(JSON.parse(JSON.stringify(registered.plan)),JSON.parse(JSON.stringify(e.plan)));
 const entry=(id,count)=>{const row=catalog.get(id);assert(row,'MISSING_PRINT:'+id);return {name:row.deckName,category:row.category,referenceOfficialCardId:id,count};};
 const print=c=>String(api.getReferenceEffectRecord(c)?.officialCardId);
 const parent='49662',backup='46347',attacker='50224',zubat='47457',golbat='47458',energy='49460';
 const manifest={decks:[
  {id:'own',cards:[entry(parent,4),entry(backup,4),entry(id,4),entry(energy,48)]},
  {id:'other',cards:[entry(attacker,4),entry(zubat,4),entry(golbat,4),entry(energy,48)]}
 ]};
 manifest.decks.reverse();
 let game,seed;
 for(seed=1;seed<=8000;seed++){
  let state=seed;const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const result=api.createReferenceValidationMatch(manifest,{rng,firstPlayer:'ai'});
  if(!result.ok)continue;
  const [o,p]=result.game.players;
  if(print(p.active)===parent&&p.bench.length&&p.hand.some(c=>print(c)===id)&&print(o.active)===attacker&&o.bench.some(c=>print(c)===zubat)&&o.hand.some(c=>print(c)===golbat)&&o.hand.some(c=>print(c)===energy)){game=result.game;break;}
 }
 assert(game,'LIGHT_WINGS_OPENING_UNAVAILABLE');
 const port=api.createUIPort({getGame:()=>game,setGame:n=>{game=n;}});
 assert(port.loadGame(game).ok);
 const legal=(actor,type,predicate=()=>true)=>api.getLegalActions(game,actor).actions.find(a=>a.type===type&&predicate(a));
 const send=(actor,a)=>{assert(a,'LIGHT_WINGS_MISSING_LEGAL_ACTION:'+actor);assert(port.dispatch(actor,a).ok);};
 while(game.pendingReferenceChoice){const actor=game.pendingReferenceChoice.playerId;send(actor,legal(actor,'resolve_reference_choice',a=>a.drawCount===0));}
 send('ai',legal('ai','end_turn'));
 send('you',legal('you','attach_energy',a=>a.target==='active'));
 send('you',legal('you','end_turn'));
 const target=game.players[1].active.id,child=game.players[1].hand.find(c=>print(c)===id).id;
 send('ai',legal('ai','evolve',a=>a.cardId===child&&a.targetInstanceId===target));
 assert.equal(print(game.players[1].active),id);
 send('ai',legal('ai','end_turn'));
 const source=game.players[0].bench.find(c=>print(c)===zubat).id,otherChild=game.players[0].hand.find(c=>print(c)===golbat).id;
 send('you',legal('you','evolve',a=>a.cardId===otherChild&&a.targetInstanceId===source));
 assert.equal(print(game.players[0].bench.find(c=>c.id===source)),golbat);
 const start=port.getSnapshot(),abilityId=catalog.get(golbat).abilities[0].effectId;
 const positive={type:'use_ability',sourceInstanceId:source,abilityId,selections:{target:[target]}};
 const control=start.players[1].bench.find(c=>c.hp-c.damage>20&&!catalog.get(print(c))?.abilities?.some(a=>a.plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'));
 assert(control,'LIGHT_WINGS_MISSING_CONTROL_TARGET');
 const negative={...positive,selections:{target:[control.id]}};
 const check=(action,expectedTarget,delta,prevented)=>{
  game=structuredClone(start);assert(port.loadGame(game).ok);
  const listed=api.getLegalActions(game,'you').actions.some(a=>JSON.stringify(a)===JSON.stringify(action)||a.type===action.type&&a.sourceInstanceId===source&&a.abilityId===abilityId&&a.selections?.target?.[0]===expectedTarget);
  assert(listed,'LIGHT_WINGS_ABILITY_AI_PARITY');
  const before=port.getSnapshot(),mon=[before.players[1].active,...before.players[1].bench].find(c=>c.id===expectedTarget);
  send('you',action);
  const after=port.getSnapshot(),actual=[after.players[1].active,...after.players[1].bench].find(c=>c.id===expectedTarget);
  assert.equal(actual.damage,mon.damage+delta);
  const events=after.history.slice(before.history.length);
  assert(events.some(h=>h.details?.command==='PLACE_DAMAGE_COUNTERS'&&h.details.targetInstanceId===expectedTarget&&Boolean(h.details.prevented)===prevented));
  assert(port.restoreSession(port.getResumeSnapshot()).ok);
 };
 check(negative,control.id,20,false);
 check(positive,target,0,true);
 const before=port.getSnapshot(),attack=legal('you','attack_turn',a=>a.attackIndex===0);
 send('you',attack);
 assert.equal(game.players[1].active.id,target);assert.equal(game.players[1].active.damage,before.players[1].active.damage+10);
 assert(port.restoreSession(port.getResumeSnapshot()).ok);
 assert(counts.actions>0&&counts.parity>0&&counts.restores===3);
 return {status:'SUCCEEDED',details:{id,seed,counts,abilityPrevented:true,ordinaryAbilityControl:20,attackCounterDamage:10}};
}
module.exports={verifyRecord,ids};
