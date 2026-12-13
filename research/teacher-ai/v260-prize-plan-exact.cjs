'use strict';
// Research: retain the planner's nominal future lines, but add exact
// currently legal attacks (including variable damage and effect prizes).
// Only the canonical public runtime supplies exact outcome evidence.
function exactCurrentAttackLines(input,runtime){
 const g=input?.observation,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !Array.isArray(input.legalActions)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=g.players.find(p=>p.id===actor);
 if(!own?.active)return null;
 const card=runtime.record(own.active),rows=[],unknown=[],proofOnly=[];
 for(const a of input.legalActions.filter(x=>x.type==='attack_turn')){
  const hit=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
  const proof=runtime.previewAITerminal(g,actor,a),attack=card?.attacks?.[a.attackIndex];
  const row={attack:attack?.name??null,mechanic:attack?.plan?.mechanic??null,
    printed:attack?.damage??null,variable:!/^\d+$/.test(String(attack?.damage)),action:a};
  if(!hit?.exact||!Number.isFinite(hit.damage)||!proof){
   if(proof)proofOnly.push({...row,damage:null,prizes:proof.taken,knockouts:proof.knockouts,terminal:proof.outcome});
   else unknown.push(row);
   continue;
  }
  rows.push({...row,damage:hit.damage,prizes:proof.taken,knockouts:proof.knockouts,terminal:proof.outcome,energyAfterAttack:hit.energyAfterAttack??null});
 }
 return {rows,proofOnly,unknown};
}
module.exports={exactCurrentAttackLines};
