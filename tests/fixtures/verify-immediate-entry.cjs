'use strict';
const assert=require('node:assert/strict');
// Exercise the immediate entry choice on each legacy regression fixture.
module.exports=function verifyEntry(E,S,port,frame,row){
 const hand=port.getSnapshot(),sourceId=frame.sourceId;
 assert(hand.players[0].hand.some(c=>c.id===sourceId));
 const forged={type:'use_ability',sourceInstanceId:sourceId,abilityId:row.effectId,selections:{cards:[]}};
 const reject=(actor,action)=>{const before=JSON.stringify(port.getSnapshot());assert.equal(port.dispatch(actor,action).ok,false);assert.equal(JSON.stringify(port.getSnapshot()),before);};
 reject('you',forged);
 assert(port.dispatch('you',{type:'bench_basic',cardId:sourceId}).ok);
 const start=port.getSnapshot(),choice=start.pendingReferenceChoice;
 assert(choice?.kind==='BENCH_ENTRY_SUPPORTER_SEARCH'&&choice.sourceId===sourceId&&choice.effectId===row.effectId);
 const info=port.getCardInfo('you',sourceId).entries.find(e=>e.id===row.effectId);
 assert(info?.activationOrigin?.zones?.length);
 const cards=start.players[0].deck.filter(c=>c.cardType==='SUPPORTER').map(c=>c.id);
 assert(cards.length>0,'fixture must permit actual supporter search');
 assert.deepEqual(Array.from(choice.options),[...cards,null,'decline']);
 assert.equal(port.getView('ai').pendingReferenceChoice.options,undefined);
 assert.equal(port.getView('ai').pendingReferenceChoice.inspection,undefined);
 const legal=E.getLegalActions(start,'you').actions;
 assert(legal.length&&legal.every(x=>x.type==='resolve_reference_choice'&&port.canDispatch('you',x)));
 const pending=port.getResumeSnapshot(),pendingJson=JSON.stringify(start);
 for(const value of [cards[0],null,'decline']){
  assert(port.restoreSession(pending).ok);assert.equal(JSON.stringify(port.getSnapshot()),pendingJson);
  const action={type:'resolve_reference_choice',entrySelection:value};
  assert(legal.some(x=>x.type===action.type&&x.entrySelection===value));
  reject('ai',action);reject('you',{type:'end_turn'});reject('you',{...action,entrySelection:'forged'});reject('you',forged);
  assert(port.dispatch('you',action).ok);
  const after=port.getSnapshot(),own=after.players[0],events=after.history.slice(start.history.length);
  assert(!after.pendingReferenceChoice);
  assert.equal(Boolean(own.turnLimits.abilityNames?.MEOWTH_ENTRY),value!=='decline');
  assert.equal(events.some(h=>h.details?.command==='SHUFFLE_DECK'),value!=='decline');
  if(value&&value!=='decline'){
   assert(own.hand.some(c=>c.id===value)&&!own.deck.some(c=>c.id===value));
   assert(events.some(h=>h.details?.command==='REVEAL'&&h.details.cardIds?.includes(value)));
  }else assert.equal(own.hand.length,start.players[0].hand.length);
  assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(hand)));
  reject('you',forged);reject('you',action);
  const saved=port.getResumeSnapshot(),json=JSON.stringify(after);assert(port.restoreSession(saved).ok);assert.equal(JSON.stringify(port.getSnapshot()),json);reject('you',forged);
 }
};
