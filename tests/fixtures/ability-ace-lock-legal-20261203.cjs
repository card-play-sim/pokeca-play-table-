'use strict';
const assert=require('node:assert/strict');
const {guardedEngine,identities}=require('./attack-final-worker-integration-20261202.cjs');
const id='45915',cape='45281',prime='45279',normal='44692',farfetch='45774',basic='46347',energy='49460';
const same=(a,b)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));
function verifyRecord(E,r,kind,e,capture){
 if(kind!=='ability'||String(r.officialCardId)!==id)return null;
 assert.equal(e.plan.mechanic,'PASSIVE_ACE_SPEC_HAND_LOCK');
 const counts={actions:0,parity:0,rollbacks:0,restores:0};
 const api=guardedEngine(E,counts),catalog=new Map(api.getReferenceEffectCatalog({includeExtensions:true}).records.map(x=>[String(x.officialCardId),x]));
 const registered=catalog.get(id).abilities[e.effectIndex];
 assert.equal(registered.effectId,e.effectId);assert.equal(registered.text,e.text);same(registered.plan,e.plan);
 const entry=(key,count)=>{const x=catalog.get(key);assert(x,'MISSING_PRINT:'+key);return {name:x.deckName,category:x.category,referenceOfficialCardId:key,count};};
 const print=c=>String(api.getReferenceEffectRecord(c)?.officialCardId);
 const side=(g,a)=>g.players.find(p=>p.id===a);
 const field=p=>[p.active,...p.bench].filter(Boolean);
 const find=(list,key)=>list.find(c=>print(c)===key);
 const legal=(g,a,type,predicate=()=>true)=>api.getLegalActions(g,a).actions.find(x=>x.type===type&&predicate(x));
 const results=[];
 for(const scenario of ['hand-tool','hand-item','deck-tool']){
  const ace=scenario==='hand-item'?prime:cape;
  const manifest={decks:[
   {id:'opponent',cards:[entry(basic,4),entry(farfetch,4),entry(ace,1),entry(normal,4),entry(energy,47)]},
   {id:'holder',cards:[entry(id,4),entry(basic,4),entry(normal,4),entry(energy,48)]}
  ]};
  let opening,seed;
  for(seed=1;seed<=20000;seed++){
   let state=seed;const rng=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
   const trial=api.createReferenceValidationMatch(manifest,{rng,firstPlayer:'ai'});
   if(!trial.ok)continue;
   const [p,o]=trial.game.players;
   if(!find(field(o),id)||!find(o.hand,normal)||!find(p.hand,normal)||!p.bench.length||!o.bench.length)continue;
   if(scenario==='deck-tool'){
    // Basic Pokemon may be placed during setup; draw Farfetch'd legally on the next turn.
    if(!find(p.deck,ace)||!p.deck[0]||print(p.deck[0])!==farfetch||p.bench.length>=5)continue;
   }else if(!find(p.hand,ace))continue;
   opening=trial.game;break;
  }
  assert(opening,'ACE_OPENING_UNAVAILABLE:'+scenario);
  let game=opening;const port=api.createUIPort({getGame:()=>game,setGame:n=>{game=n;}});
  assert(port.loadGame(game).ok);
  const send=(actor,a)=>{
   assert(a,'ACE_MISSING_ACTION:'+scenario+':'+actor);
   const relevant=capture&&actor==='you'&&['attach_tool','play_item','use_ability'].includes(a.type);
   const before=relevant&&port.getSnapshot();
   const options=relevant&&(a.type==='use_ability'?port.getPokemonActions(actor,a.sourceInstanceId):port.getHandOptions(actor,a.cardId));
   assert(port.dispatch(actor,a).ok,'ACE_DISPATCH:'+JSON.stringify(a));
   if(relevant){
    const option=options.find(o=>(o.ok??o.enabled)&&o.action?.type===a.type);
    assert(option);
    capture({before,after:port.getSnapshot(),action:a,actor,ok:true,option:{...option,action:a}});
   }
  };
  while(game.pendingReferenceChoice){const actor=game.pendingReferenceChoice.playerId;send(actor,legal(game,actor,'resolve_reference_choice',a=>a.drawCount===0));}
  const start=port.getSnapshot();
  function load(g){game=structuredClone(g);assert(port.loadGame(game).ok);}
  function reach(lock){
   load(start);const o=side(game,'ai'),holder=find(field(o),id),tool=find(o.hand,normal);
   if(lock)send('ai',legal(game,'ai','attach_tool',a=>a.cardId===tool.id&&a.targetInstanceId===holder.id));
   send('ai',legal(game,'ai','end_turn'));
   const actual=find(field(side(game,'ai')),id);assert.equal((actual.tools||[]).length,lock?1:0);
  }
  function restore(){assert(port.restoreSession(port.getResumeSnapshot()).ok);}
  if(scenario!=='deck-tool'){
   const type=scenario==='hand-item'?'play_item':'attach_tool';
   reach(false);
   const physical=find(side(game,'you').hand,ace);assert(physical);
   const allowed=legal(game,'you',type,a=>a.cardId===physical.id);
   assert(allowed,'ACE_WITHOUT_TOOL_NOT_LEGAL');send('you',allowed);restore();
   reach(true);const blockedCard=find(side(game,'you').hand,ace);assert(blockedCard);
   const before=port.getSnapshot(),physicalIds=identities(before);
   const attempted={...allowed,cardId:blockedCard.id};
   assert(!legal(game,'you',type,a=>a.cardId===blockedCard.id),'ACE_LOCK_AI_LEAK');
   assert(!port.getHandOptions('you',blockedCard.id).some(o=>(o.ok??o.enabled)&&o.action?.type===type),'ACE_LOCK_UI_LEAK');
   assert(!port.canDispatch('you',attempted),'ACE_LOCK_PREFLIGHT_LEAK');
   assert.equal(port.rejectAction('you',attempted).ok,false,'ACE_LOCK_DISPATCH_LEAK');same(port.getSnapshot(),before);
   same(identities(port.getSnapshot()),physicalIds);
   capture?.({before,after:before,action:attempted,actor:"you",ok:false,option:null});
   const ordinary=find(side(game,'you').hand,normal);
   send('you',legal(game,'you','attach_tool',a=>a.cardId===ordinary.id));
   restore();
   results.push({scenario,seed,withoutToolAllowed:true,handDenied:true,ordinaryToolAllowed:true});
  }else{
   reach(true);const p=side(game,'you'),card=find(p.hand,farfetch),deckAce=find(p.deck,ace);
   assert(card&&deckAce,'ACE_DECK_ORIGIN_MISSING');
   assert.equal(card.id,side(start,'you').deck[0].id,'ACE_FARFETCH_TURN_DRAW_MISMATCH');
   send('you',legal(game,'you','bench_basic',a=>a.cardId===card.id));
   const ability=catalog.get(farfetch).abilities[0].effectId;
   const action={type:'use_ability',sourceInstanceId:card.id,abilityId:ability,selections:{cards:[deckAce.id]}};
   assert(port.canDispatch('you',action),'ACE_DECK_ORIGIN_PREFLIGHT');
   const options=port.getPokemonActions('you',card.id);
   assert(options.some(o=>(o.ok??o.enabled)&&o.action?.abilityId===ability&&o.requests?.some(q=>q.key==='cards'&&q.candidates?.some(c=>(c.id??c.instanceId)===deckAce.id))),'ACE_DECK_ORIGIN_UI_OPTION');
   const before=port.getSnapshot();send('you',action);
   const holder=field(side(game,'you')).find(c=>c.id===card.id);
   assert(holder.tools.some(c=>c.id===deckAce.id));
   assert(!side(game,'you').deck.some(c=>c.id===deckAce.id));
   assert(game.history.slice(before.history.length).some(h=>h.details?.cardId===deckAce.id&&h.details?.fromZone==='deck'));
   restore();
   results.push({scenario,seed,deckOriginAllowed:true});
  }
 }
 assert.equal(results.length,3);assert(counts.actions>0&&counts.rollbacks===2&&counts.restores===5);
 return {status:'SUCCEEDED',details:{id,results,counts}};
}
module.exports={verifyRecord};
