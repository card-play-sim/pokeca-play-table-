'use strict';
// AI ranking only. No state mutation, RNG or access to hidden cards.
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const id=c=>c?.id||c?.cardId;
const hp=c=>Math.max(0,(c?.hp||0)-(c?.damage||0));
function deficit(mon,a,extra){
 if(!Array.isArray(a?.cost)||!a.cost.every(t=>types.has(t)||t==='C'||t==='無色'))return Infinity;
 const pool=(mon.energyCards||[]).filter(c=>!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&types.has(c.energyType)).map(c=>c.energyType);
 if(extra)pool.push(extra);
 let missing=0;for(const t of a.cost.filter(t=>types.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
 return missing+Math.max(0,a.cost.filter(t=>!types.has(t)).length-pool.length);
}
function readiness(mon){return Math.min(Infinity,...(mon?.attacks||[]).map(a=>deficit(mon,a)));}
function attachmentScore(a,p){
 const c=p.hand?.[a.cardIndex],m=a.target==='active'?p.active:p.bench?.[a.target];
 if(!c||!m||c.isSpecial||c.special||c.cardType==='SPECIAL_ENERGY'||!types.has(c.energyType))return 0;
 let best=0;for(const attack of m.attacks||[]){
  const before=deficit(m,attack),after=deficit(m,attack,c.energyType);if(after>=before)continue;
  const typed=attack.cost.filter(t=>t===c.energyType).length>(m.energyCards||[]).filter(e=>!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&e.energyType===c.energyType).length;
  best=Math.max(best,(after===0?120:after===1?85:45)+(a.target==='active'?20:0)+(typed?10:0)-after);
 }return best;
}
function referenceRuntime(){try{return require('./pokeca_reference_effect_runtime');}catch(_){return require('./pokeca_reference_effect_runtime.cjs');}}
function preview(g,p,o,a){
 const unknown={damage:null,ko:false,win:false};
 if(!p.active||!o?.active)return unknown;
 let damage,exact;
 if(g.referenceEffectValidation){
  try{({damage,exact}=referenceRuntime().previewAIAttack(g,p.id,a));
  }catch(_){return unknown;}
 }else{
  const attack=p.active.attacks?.[a.attackIndex],target=o.active;
  if(!attack||!/^\d+$/.test(String(attack.damage)))return unknown;
  damage=Number(attack.damage);
  if(target.referenceProtection?.opponentTurn===g.turnNumber)damage=0;
  else{
   if(target.weakness?.types?.some(t=>p.active.types?.includes(t))&&target.weakness.value==='×2')damage*=2;
   if(target.resistance?.types?.some(t=>p.active.types?.includes(t)))damage=Math.max(0,damage+(Number(String(target.resistance.value).replace('－','-'))||0));
   if(target.referenceDamageReduction?.turn===g.turnNumber)damage=Math.max(0,damage-target.referenceDamageReduction.amount);
  }
  exact=!attack.plan&&!attack.commands&&!p.active.statusCondition&&!p.active.referenceNextCoinGate;
 }
 const ko=exact&&hp(o.active)>0&&damage>=hp(o.active),prizes=p.prizes??p.prizeCount;
 const win=ko&&(!o.bench?.length||(Number.isInteger(prizes)&&Number.isInteger(o.active.prizeCount)&&o.active.prizeCount>=prizes))&&!(o.active.abilities||[]).length&&!(o.active.tools||[]).length&&!o.active.referenceDelayedPrizeBonus;
 return {damage,ko,win};
}
// Candidate only: choose resource preparation before ending the turn with an attack.
 // Inspect only public counts and the actor's visible cards, never hidden deck identities.
function preparationScore(g,p,a,legalActions){
 if(!['use_ability','play_item','play_supporter'].includes(a.type)||a.referenceTrainerCoinStart)return 0;
 const ability=a.type==='use_ability',supporter=a.type==='play_supporter';
 const source=ability?[p.active,...(p.bench||[])].find(c=>id(c)===a.sourceInstanceId):p.hand?.find(c=>id(c)===a.cardId);
 if(!source)return 0;
 let plan;
 if(ability)plan=source.abilities?.find(x=>x.effectId===a.abilityId)?.plan;
 else if(g.referenceEffectValidation){try{plan=referenceRuntime().record(source)?.mainPlan;}catch(_){return 0;}}
 else plan=source.mainPlan;
 if(!plan)return 0;
 const hand=Number.isInteger(p.handCount)?p.handCount:p.hand?.length;
 const deck=Number.isInteger(p.deckCount)?p.deckCount:p.deck?.length;
 if(!Number.isInteger(hand)||!Number.isInteger(deck)||hand>9)return 0;
 let amount=0;
 if(ability&&plan.mechanic==='DASH')amount=2;
 else if(ability&&plan.mechanic==='RECON'){
  if(a.selections?.cards?.length!==1||deck<2)return 0;
  amount=1;
 }else if(ability&&plan.mechanic==='HAND_LIMIT_DRAW_ABILITY')amount=plan.limit-hand;
 else if(ability&&plan.mechanic==='ABILITY_DRAW_CARDS'||!ability&&plan.mechanic==='DRAW_CARDS')amount=plan.amount;
 else return 0;
 if(plan.mechanic!=='RECON'&&(!Array.isArray(plan.commands)||plan.commands.length!==1||plan.commands[0]!=='DRAW'))return 0;
 if(!Number.isInteger(amount)||amount<=0||deck-amount<2)return 0;
 // Do not consume the once-per-turn supporter if a different supporter is available.
 if(supporter&&(hand>3||amount<3||legalActions.some(x=>x.type==='play_supporter'&&x.cardId!==a.cardId)))return 0;
 return (ability?100:supporter?20:60)+amount;
}
function chooseBaseline({legalActions,observation:g,preAttackPreparation=false}){
 if(!Array.isArray(legalActions)||!legalActions.length)throw Error('No legal AI candidates: cannot invent PASS or end_turn');
 const actor=g?.pendingPrizeSelection?.playerId||g?.pendingReferenceChoice?.playerId||g?.turnPlayer;
 const p=g?.players?.find(x=>x.id===actor),o=g?.players?.find(x=>x.id!==actor);
 if(!p||g.pendingPrizeSelection||g.pendingReferenceChoice)return legalActions[0];
 const actions=t=>legalActions.filter(a=>a.type===t);
 const ranked=actions('attack_turn').map(a=>({a,...preview(g,p,o,a)})).sort((a,b)=>Number(b.win)-Number(a.win)||Number(b.ko)-Number(a.ko)||(b.damage??1)-(a.damage??1));
 const best=ranked[0];if(best?.win)return best.a;
 const followup=a=>{if(!g.referenceEffectValidation)return null;try{return referenceRuntime().previewAIFollowup(g,p.id,a);}catch(_){return null;}};
 // An immediately available winning attachment or retreat outranks setup.
 if(g.referenceEffectValidation&&o?.active&&!(o.active.abilities||[]).length&&!(o.active.tools||[]).length&&(!o.bench?.length||o.active.prizeCount>=p.prizes)){
  const wins=[...actions('attach_energy').filter(a=>a.target==='active'),...actions('retreat')].map(a=>({a,result:followup(a)})).filter(x=>x.result?.exact&&x.result.damage>=hp(o.active));
  if(wins.length)return wins.sort((a,b)=>(a.a.energyIds?.length||0)-(b.a.energyIds?.length||0))[0].a;
 }
 const activeEvolution=actions('evolve').find(a=>id(p.active)&&a.targetInstanceId===id(p.active));
 if(activeEvolution&&!best?.ko)return activeEvolution;
 const benchEvolution=actions('evolve').find(a=>p.bench?.some(c=>id(c)===a.targetInstanceId));
 if(benchEvolution)return benchEvolution;
 const basics=actions('bench_basic'),reserve=basics.find(a=>p.hand?.find(c=>id(c)===a.cardId)?.attacks?.length);
 if(p.active&&(!p.bench?.length||(!p.bench.some(c=>readiness(c)<=1)&&reserve&&p.bench.length<2))&&basics.length)return reserve||basics[0];
 if(preAttackPreparation){
  const prep=legalActions.map(a=>({a,score:preparationScore(g,p,a,legalActions)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  if(prep.length)return prep[0].a;
 }
 const attachments=actions('attach_energy').sort((a,b)=>attachmentScore(b,p)-attachmentScore(a,p));
 if(attachments[0]&&attachmentScore(attachments[0],p)>=80)return attachments[0];
 const retreats=actions('retreat').map(a=>{const target=p.bench?.find(c=>id(c)===a.benchInstanceId);return {a,target,ready:target&&(g.referenceEffectValidation?(followup(a)?.damage??0)>0:readiness(target)===0),cost:a.energyIds?.length??Infinity};}).filter(x=>x.ready).sort((a,b)=>a.cost-b.cost||hp(b.target)-hp(a.target));
 if(retreats.length&&!best?.ko&&(!best||best.damage===0)&&retreats[0].cost<=2)return retreats[0].a;
 if(best&&best.damage!==0)return best.a;
 if(best){const effect=p.active?.attacks?.[best.a.attackIndex];if(effect?.plan&&effect.plan.mechanic!=='VANILLA_DAMAGE')return best.a;}
 for(const type of ['evolve','bench_basic','attach_energy','play_item','play_supporter','play_stadium','use_ability','end_turn']){
  const candidates=type==='attach_energy'?attachments:actions(type);if(candidates.length)return candidates[0];
 }
 return best?.a||legalActions[0];
}
function choosePreparationCandidate(input){return chooseBaseline({...input,preAttackPreparation:true});}
module.exports={chooseBaseline,choosePreparationCandidate};
