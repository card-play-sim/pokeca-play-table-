'use strict';
// Research only. A lock attacker is a means to buy development time,
// not an obligation to fill every bench slot. Preserve terminal gates.
// Narrow first ablation: veto only a pointless ordinary retreat selected
// by the public strategy, where the comparable attacks are exact.
function chooseLockContinuity(input,normal,runtime,{expired=()=>false,exchange,reason='public_strategy'}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(reason!=='public_strategy'||normal?.type!=='retreat'||!menu?.includes(normal)||typeof exchange!=='function'||expired()||
    !g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1)return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true},direct=menu.filter(a=>a.type==='attack_turn');
 if(direct.length>8)return normal;
 const lock=direct.find(a=>!a.toolAttackId&&!a.evolutionAttackId&&runtime.record(own.active)?.attacks?.[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK');
 if(!lock)return normal;
 // Never override another immediate winning or prize-taking action.
 for(const a of direct){
  if(expired())return normal;
  const proof=runtime.previewAITerminal(g,actor,a);
  if(!proof||proof.outcome||proof.taken>0)return normal;
 }
 const hit=runtime.previewAIAttack(g,actor,lock,opts);
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0)return normal;
 const after=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(!after||expired())return normal;
 const next=after.players.find(p=>p.id===actor);
 const moves=runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
 // Unknown or no payable attack is not enough to rule out a useful plan.
 if(!moves.length||moves.length>=8)return normal;
 const base=exchange(g,actor,hit,runtime,{probes:6,terminalThreats:true});
 if(!Number.isFinite(base)||base<0||expired())return normal;
 for(const a of moves){
  if(expired())return normal;
  const proof=runtime.previewAITerminal(after,actor,a),v=runtime.previewAIAttack(after,actor,a,opts);
  if(!proof||proof.outcome||proof.taken>0||!v?.exact||!Number.isFinite(v.damage)||v.damage>hit.damage)return normal;
  // A replacement lock attacker, switching or other nontrivial effect
  // might be useful even at equal damage. Do not guess its value.
  if(a.toolAttackId||a.evolutionAttackId||runtime.record(next.active)?.attacks?.[a.attackIndex]?.plan?.mechanic!=='VANILLA_DAMAGE')return normal;
  const value=exchange(after,actor,v,runtime,{probes:6,terminalThreats:true});
  if(!Number.isFinite(value)||value>base||expired())return normal;
 }
 // A free, useful known preparation should still happen before attacking.
 // Do not prematurely finish the turn when such a legal candidate exists.
 if(menu.some(a=>['bench_basic','evolve','attach_energy','play_item','play_supporter','use_ability','use_stadium','play_stadium','attach_tool'].includes(a.type)))return normal;
 return expired()?normal:lock;
}
module.exports={chooseLockContinuity};
