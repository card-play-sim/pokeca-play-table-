'use strict';
// Research-only: protect deck and hand when a cheap exact knockout is already legal.
// Public deck count only. No hidden cards, no new actions, no guessed draw results.
function conserveDrawAttack(input,normal,runtime,{maxReserveEnergy=1}={}){
 const g=input?.observation, menu=input?.legalActions;
 if(!g?.referenceEffectValidation||g.status!=='active'||g.pendingPrizeSelection||g.pendingReferenceChoice||
  !Array.isArray(menu)||!menu.includes(normal)||normal?.type!=='attack_turn'||
  Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==g.turnPlayer&&p.hand?.length))return normal;
 const own=g.players.find(p=>p.id===g.turnPlayer),enemy=g.players.find(p=>p.id!==g.turnPlayer);
 if(!own?.active||!enemy?.active||!Number.isInteger(own.deckCount)||own.deckCount<0)return normal;
 const attacks=runtime.record(own.active)?.attacks||[],draw=attacks[normal.attackIndex];
 if(draw?.plan?.mechanic!=='ATTACK_DISCARD_HAND_DRAW'||Number(draw.damage)!==0||
  !Number.isInteger(draw.plan.amount)||draw.plan.amount<1||own.deckCount>3*draw.plan.amount+1)return normal;
 const activeIds=new Set((own.active.energyCards||[]).map(c=>c.instanceId??c.id));
 let best=null;
 for(const a of menu){
  if(a.type!=='attack_turn'||attacks[a.attackIndex]?.plan?.mechanic!=='ATTACK_DISCARD_FIELD_BASIC')continue;
  const energy=a.selections?.energy;
  if(!Array.isArray(energy)||!energy.length||new Set(energy).size!==energy.length)continue;
  const h=runtime.previewAIAttack(g,g.turnPlayer,a,{evaluateKnockout:true,publicEnergyMove:true});
  if(!h?.exact||!(h.win||h.prizes>0&&h.damage>=enemy.active.hp-(enemy.active.damage||0)))continue;
  // Price only low-cost nonwinning KOs that preserve the active attacker.
  if(!h.win&&(energy.length>maxReserveEnergy||energy.some(id=>activeIds.has(id))))continue;
  const rank=[Number(!!h.win),h.prizes||0,-energy.filter(x=>activeIds.has(x)).length,-energy.length];
  if(!best||rank.some((v,i)=>v>best.rank[i]&&rank.slice(0,i).every((x,j)=>x===best.rank[j])))best={a,rank};
 }
 return best?.a??normal;
}
function wrapTeacherPolicy(policy,runtime){
 return (input,options)=>{
  const guard=a=>conserveDrawAttack(input,a,runtime);
  const progress=options.onProgress;
  return guard(policy(input,{...options,onProgress:(a,d)=>progress(guard(a),d)}));
 };
}
module.exports={conserveDrawAttack,wrapTeacherPolicy};

// Canonical replay evidence from 2026-12-13 (independent branches):
// {"scope":"Four independent canonical replay branches from same recorded game. Not four completed matches or full policy integration. Non-winning guard only one non-active basic energy exact knockout; 3*draw+1 threshold provisional. No Android timing.","checkpoint":"a162f8687e99d9cddd0eba15f22867d86ea51e39","results":[{"step":63,"turn":18,"deckBefore":31,"chosen":{"type":"attack_turn","attackIndex":0},"hit":{"damage":null,"exact":false},"changed":false,"legal":true,"unchanged":true,"hiddenRejected":true,"highDeckUnchanged":true,"noAlternativeUnchanged":true,"deckAfter":25,"pending":null,"status":"active"},{"step":73,"turn":20,"deckBefore":19,"chosen":{"type":"attack_turn","attackIndex":1,"selections":{"energy":["reference-1-118"]}},"hit":{"damage":70,"exact":true,"energyAfterAttack":{"field":true,"energyIds":["reference-1-118"]},"prizes":1,"win":false},"changed":true,"legal":true,"unchanged":true,"hiddenRejected":true,"highDeckUnchanged":true,"noAlternativeUnchanged":true,"deckAfter":19,"pending":"PROMOTE","status":"active"},{"step":81,"turn":22,"deckBefore":10,"chosen":{"type":"attack_turn","attackIndex":1,"selections":{"energy":["reference-1-118"]}},"hit":{"damage":70,"exact":true,"energyAfterAttack":{"field":true,"energyIds":["reference-1-118"]},"prizes":1,"win":false},"changed":true,"legal":true,"unchanged":true,"hiddenRejected":true,"highDeckUnchanged":true,"noAlternativeUnchanged":true,"deckAfter":10,"pending":"PROMOTE","status":"active"},{"step":83,"turn":24,"deckBefore":3,"chosen":{"type":"attack_turn","attackIndex":1,"selections":{"energy":["reference-1-118"]}},"hit":{"damage":70,"exact":true,"energyAfterAttack":{"field":true,"energyIds":["reference-1-118"]},"prizes":1,"win":false},"changed":true,"legal":true,"unchanged":true,"hiddenRejected":true,"highDeckUnchanged":true,"noAlternativeUnchanged":true,"deckAfter":3,"pending":"PROMOTE","status":"active"}]}
