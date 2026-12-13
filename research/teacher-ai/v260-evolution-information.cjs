'use strict';
// Research candidate only. Preserve the shipped policy and terminal gate.
// Replan from newly observed information after the legal ability resolves.
function preserveEvolutionInformation(input,normal,runtime,{expired=()=>false}={}){
 const g=input?.observation,actions=input?.legalActions;
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
    normal?.type!=='evolve'||!actions?.includes(normal)||Object.hasOwn(g,'referenceRngState'))return normal;
 const actor=g.turnPlayer,own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own||!opp||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 // Narrow first ablation: own bench source only, outside last-prize danger.
 if(own.prizes<=1||opp.prizes<=1||own.hand.length>8||own.deckCount<6)return normal;
 const source=own.bench.find(c=>(c.id||c.cardId)===normal.targetInstanceId);
 if(!source)return normal;
 const record=runtime.record(source);
 for(const a of actions){
  if(expired())return normal;
  if(a.type!=='use_ability'||a.sourceInstanceId!==normal.targetInstanceId||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)continue;
  const p=record?.abilities?.find(x=>x.effectId===a.abilityId)?.plan;
  const commands=p?.commands?.join(',');
  const n=p?.mechanic==='RECON'&&commands==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK'?1:
    p?.mechanic==='DASH'&&commands==='DRAW'?2:
    p?.mechanic==='ABILITY_DRAW_CARDS'&&commands==='DRAW'?p.amount:0;
  if(!Number.isInteger(n)||n<1||own.deckCount-n<3||own.hand.length+n>9)continue;
  // Do not delay a currently proven win. Any unknown is not a proof.
  for(const attack of actions){
   if(expired())return normal;
   if(attack.type==='attack_turn'&&runtime.previewAITerminal(g,actor,attack)?.outcome==='win')return normal;
  }
  return a;
 }
 return normal;
}
module.exports={preserveEvolutionInformation};
