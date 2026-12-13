'use strict';
// Research only: preserve a free bench information opportunity before a
// nonterminal attack. Never replace a proven immediate win or a loss proof.
function chooseInformationBeforeAttack(input,normal,runtime,{expired=()=>false}={}){
 const g=input?.observation,actions=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
  normal?.type!=='attack_turn'||!actions?.includes(normal)||Object.hasOwn(g,'referenceRngState')||
  g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(!own?.active||!enemy?.active||own.prizes<=1||enemy.prizes<=1||own.hand.length>7||own.deckCount<6)return normal;
 const proof=runtime.previewAITerminal(g,actor,normal);
 if(!proof||proof.outcome)return normal;
 const hit=runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true,publicEnergyMove:true});
 // Start with a fixed, exact, nonterminal knockout. No speculative attacks
 // or hand-dependent damage in this ablation.
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<enemy.active.hp-enemy.active.damage)return normal;
 const attack=runtime.record(own.active)?.attacks?.[normal.attackIndex];
 if(!['VANILLA_DAMAGE','PHANTOM'].includes(attack?.plan?.mechanic))return normal;
 for(const a of actions){
  if(expired())return normal;
  if(a.type==='attack_turn'&&runtime.previewAITerminal(g,actor,a)?.outcome==='win')return normal;
 }
 for(const a of actions){
  if(expired())return normal;
  if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)continue;
  const c=own.bench.find(c=>(c.id||c.cardId)===a.sourceInstanceId);
  const p=runtime.record(c)?.abilities?.find(x=>x.effectId===a.abilityId)?.plan;
  if(p?.mechanic==='RECON'&&!p.selfKnockout&&p.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK')return a;
 }
 return normal;
}
module.exports={chooseInformationBeforeAttack};
