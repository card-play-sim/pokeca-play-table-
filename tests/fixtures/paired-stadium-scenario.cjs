'use strict';
const assert=require('node:assert/strict');

function takeToHand(side,match){
 const field=[side.active,...side.bench].filter(Boolean).find(match);
 if(field)return field;
 for(const zone of [side.hand,side.deck,side.prizeCards]){
  const index=zone.findIndex(match);
  if(index<0)continue;
  const card=zone[index];
  if(zone===side.deck)side.hand.push(zone.splice(index,1)[0]);
  if(zone===side.prizeCards){
   const replacement=side.hand.findIndex(c=>!match(c)&&!c.validationReference?.combinedHalf);
   assert(replacement>=0,'PAIRED_FIXTURE_PRIZE_REPLACEMENT');
   [zone[index],side.hand[replacement]]=[side.hand[replacement],card];
   const slot=side.prizeSlots?.indexOf(card.id);
   if(slot>=0)side.prizeSlots[slot]=zone[index].id;
  }
  return card;
 }
 throw Error('PAIRED_FIXTURE_CARD_MISSING');
}

function setActive(side,card){
 if(side.active===card)return;
 const previous=side.active;
 assert(card.basic&&previous.basic);
 assert(!previous.energyCards?.length&&!previous.tools?.length);
 for(const key of ['cardId','damage','enteredTurn','statusCondition','energyCards','energies','tools','evolutionCards'])delete previous[key];
 const index=side.hand.indexOf(card);
 if(index>=0)side.hand[index]=previous;
 else{
  const bench=side.bench.indexOf(card);assert(bench>=0);
  side.bench.splice(bench,1);side.hand.push(previous);
 }
 side.active={...card,cardId:card.id,enteredTurn:0,damage:0,statusCondition:null,energyCards:[],energies:[],tools:[]};
}

function prepare(E,fixed,records,source,load){
 const manifest=structuredClone(fixed);
 const catalog=[...records.values()];
 const normal=catalog.find(r=>r.category==='stadium'&&!r.mainPlan?.paired);
 const basic=r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length;
 const prize=source.mainPlan.mechanic==='STADIUM_PAIRED_PRIZE_REDUCTION';
 const suppression=source.mainPlan.mechanic==='STADIUM_PAIRED_EVOLVED_SUPPRESSION';
 const resources=[[source,0,'left'],[source,0,'right'],[source,0,'left'],[normal,0]];
 let healer,attacker,colorless,other,parent,child;
 if(prize){
  attacker=catalog.find(r=>basic(r)&&r.attacks.length===1&&r.attacks[0].plan?.mechanic==='VANILLA_DAMAGE'&&r.attacks[0].cost.join('')==='無色'&&Number(r.attacks[0].damage)>=20);
  colorless=catalog.find(r=>basic(r)&&r.facts.types.includes('無色')&&r.facts.prizeCount===1);
  other=catalog.find(r=>basic(r)&&!r.facts.types.includes('無色')&&r.facts.prizeCount===1);
  resources.push([attacker,0],[colorless,1],[other,1]);
 }else if(suppression){
  child=catalog.find(r=>r.category==='pokemon'&&r.facts.stage===1&&r.abilities.some(a=>a.plan?.mechanic==='PASSIVE_TEAM_ATTACK_BOOST')&&catalog.some(p=>basic(p)&&p.name===r.facts.evolvesFrom));
  parent=catalog.find(p=>basic(p)&&p.name===child?.facts.evolvesFrom);
  for(const side of [0,1])resources.push([parent,side],[child,side]);
 }else{
  healer=catalog.find(r=>r.category==='item'&&r.mainPlan?.mechanic==='HEAL_DAMAGE'&&r.mainPlan.amount>0&&r.mainPlan.amount<=60);
  resources.push([healer,0]);
 }
 if(resources.some(([r])=>!r))return {blocked:'PAIRED_STADIUM_PROOF_RESOURCE_MISSING'};
 for(const [record,index,half] of resources){
  const deck=manifest.decks[index];
  const donor=deck.cards.find(c=>['goods','support','item','supporter'].includes(c.category)&&c.count>0&&c.referenceOfficialCardId===undefined);
  if(!donor)return {blocked:'PAIRED_STADIUM_DECK_CAPACITY'};
  donor.count--;
  deck.cards.push({name:record.name,category:record.category,count:1,referenceOfficialCardId:record.officialCardId,...(half?{referenceCombinedHalf:half}:{})});
 }
 for(const deck of manifest.decks)deck.cards=deck.cards.filter(c=>c.count>0);
 let seed=0x403d11d;
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const match=E.createReferenceValidationMatch(manifest,{rng,startingBench:{you:[],ai:[]}});
 if(!match.ok)return {blocked:'PAIRED_STADIUM_OPENING_FAILED'};
 const g=match.game,[own,opp]=g.players;
 delete g.pendingReferenceChoice;g.turnNumber=8;g.turnPlayer='you';g.referenceTurnOwner='you';
 const physical=(side,record,half,except=null)=>takeToHand(side,c=>c.validationReference.officialCardId===record.officialCardId&&c.validationReference.combinedHalf===half&&c.id!==except);
 const left=physical(own,source,'left'),right=physical(own,source,'right'),same=physical(own,source,'left',left.id),replace=physical(own,normal);
 const proof={mateId:right.id,sameId:same.id,replacementId:replace.id};
 let port;
 if(prize){
  setActive(own,physical(own,attacker));setActive(opp,physical(opp,colorless));
  const alternative=physical(opp,other);
  const energy=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
  if(energy<0)return {blocked:'PAIRED_STADIUM_ATTACK_PAYMENT'};
  own.active.energyCards.push(own.deck.splice(energy,1)[0]);
  g.manualPrizeSelection=false;
  opp.active.damage=opp.active.hp-10;
  proof.type='prize';proof.targetId=opp.active.id;proof.otherId=alternative.id;
 }else if(suppression){
  for(const side of [own,opp])setActive(side,physical(side,parent));
  const first=physical(own,child),second=physical(opp,child);
  port=load(g);
  for(const [side,evolution] of [[own,first],[opp,second]]){
   assert(port.dispatch(side.id,{type:'evolve',cardId:evolution.id,targetInstanceId:side.active.id}).ok);
   assert(port.dispatch(side.id,{type:'end_turn'}).ok);
  }
  proof.type='suppression';
  proof.abilityId=child.abilities.find(a=>a.plan?.mechanic==='PASSIVE_TEAM_ATTACK_BOOST').effectId;
 }else{
  const recovery=physical(own,healer);
  own.active.damage=Math.min(own.active.hp-10,healer.mainPlan.amount*2+10);
  proof.type='heal';proof.healerId=recovery.id;proof.targetId=own.active.id;proof.amount=healer.mainPlan.amount;
 }
 port||=load(g);
 const option=port.getHandOptions('you',left.id).find(o=>o.ok&&o.action.type==='play_stadium');
 if(!option)return {blocked:'PAIRED_STADIUM_LEGAL_OPTION_MISSING'};
 return {port,sourceId:left.id,kind:'main',option,pairedProof:proof};
}

function verify(E,identities,t,load){
 const before=t.port.getSnapshot(),proof=t.pairedProof,action=t.option.action;
 const legal=E.getLegalActions(before,'you').actions;
 assert(legal.some(a=>a.type==='play_stadium'&&a.cardId===t.sourceId&&a.selections.stadiumPartner.includes(proof.mateId)));
 const compare=(a,b)=>assert.deepEqual(Array.from(identities(a)),Array.from(identities(b)));
 const run=(p,id,a)=>{const result=p.dispatch(id,a);assert(result.ok,JSON.stringify(result));};
 const abilities=p=>p.getSnapshot().players.map(side=>p.getCardInfo(side.id,side.active.id).entries.find(e=>e.id===proof.abilityId).active);
 const commit=start=>{
  const replay=load(start);
  run(replay,'you',action);
  const after=replay.getSnapshot();
  assert.equal(after.stadium.id,t.sourceId);assert.equal(after.referenceStadiumPair.id,proof.mateId);
  compare(after,start);
  assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),after);
  return replay;
 };
 const rejected=load(before);
 for(const ids of [[],[t.sourceId],[proof.sameId],['unavailable-half']]){
  assert(!rejected.dispatch('you',{...action,selections:{stadiumPartner:ids}}).ok);
  assert.deepEqual(rejected.getSnapshot(),before);
 }
 const single=structuredClone(before),own=single.players[0];
 own.deck.push(own.hand.splice(own.hand.findIndex(c=>c.id===proof.mateId),1)[0]);
 assert(!load(single).getHandOptions('you',t.sourceId).some(o=>o.ok));
 const played=commit(before);
 if(proof.type==='heal'){
  const recovery={type:'play_item',cardId:proof.healerId,selections:{cards:[proof.targetId]}};
  for(const [scenario,factor] of [[load(before),1],[played,2]]){
   run(scenario,'you',recovery);
   assert.equal(scenario.getSnapshot().players[0].active.damage,Math.max(0,before.players[0].active.damage-factor*proof.amount));
  }
 }else if(proof.type==='prize'){
  for(const variant of ['colorless','other','poison']){
   const start=structuredClone(before),op=start.players[1];
   if(variant==='other'){
    const alternative=takeToHand(op,c=>c.id===proof.otherId);
    setActive(op,alternative);op.active.damage=op.active.hp-10;
   }
   if(variant==='poison')op.active.statusCondition='POISONED';
   const scenario=commit(start),expected=variant==='colorless'?0:1;
   run(scenario,'you',variant==='poison'?{type:'end_turn'}:{type:'attack_turn',attackIndex:0});
   const after=scenario.getSnapshot();
   assert.equal(start.players[0].prizes-after.players[0].prizes,expected);
   assert(after.history.some(event=>event.type==='knockout'&&event.details.cardId===op.active.id&&event.details.prizeCount===expected));
   compare(after,start);
  }
 }else{
  assert.deepEqual(Array.from(abilities(load(before))),[true,true]);
  assert.deepEqual(Array.from(abilities(played)),[false,false]);
 }
 const replacement=commit(before);
 for(const actor of ['you','ai'])run(replacement,actor,{type:'end_turn'});
 run(replacement,'you',{type:'play_stadium',cardId:proof.replacementId});
 const end=replacement.getSnapshot();
 assert(!end.referenceStadiumPair&&end.stadium.id===proof.replacementId);
 assert([t.sourceId,proof.mateId].every(ident=>end.players[0].discard.some(c=>c.id===ident)));
 compare(end,before);
 return {status:'SUCCEEDED'};
}

module.exports={prepare,verify};
