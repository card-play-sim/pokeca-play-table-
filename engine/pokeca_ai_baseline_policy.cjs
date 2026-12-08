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
function preview(g,p,o,a,{evaluateKnockout=false}={}){
 const unknown={damage:null,ko:false,win:false};
 if(!p.active||!o?.active)return unknown;
 let damage,exact,evaluated;
 if(g.referenceEffectValidation){
  try{evaluated=referenceRuntime().previewAIAttack(g,p.id,a,{evaluateKnockout});({damage,exact}=evaluated);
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
 return {damage,ko,win:evaluateKnockout&&g.referenceEffectValidation?Boolean(evaluated?.win):win,prizes:evaluated?.prizes};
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
function chooseBaseline({legalActions,observation:g,preAttackPreparation=false,decisionTrace}){
 if(!Array.isArray(legalActions)||!legalActions.length)throw Error('No legal AI candidates: cannot invent PASS or end_turn');
 const emit=(reason,action,metrics)=>{if(typeof decisionTrace==='function')decisionTrace({stage:'baseline',reason,action,metrics});return action;};
 const actor=g?.pendingPrizeSelection?.playerId||g?.pendingReferenceChoice?.playerId||g?.turnPlayer;
 const p=g?.players?.find(x=>x.id===actor),o=g?.players?.find(x=>x.id!==actor);
 if(!p||g.pendingPrizeSelection||g.pendingReferenceChoice)return emit('mandatory_or_missing_actor',legalActions[0]);
 const actions=t=>legalActions.filter(a=>a.type===t);
 const ranked=actions('attack_turn').map(a=>({a,...preview(g,p,o,a)})).sort((a,b)=>Number(b.win)-Number(a.win)||Number(b.ko)-Number(a.ko)||(b.damage??1)-(a.damage??1));
 const best=ranked[0];if(typeof decisionTrace==='function')decisionTrace({stage:'baseline_attack_rank',candidates:ranked});if(best?.win)return emit('immediate_win',best.a,best);
 const followup=a=>{if(!g.referenceEffectValidation)return null;try{return referenceRuntime().previewAIFollowup(g,p.id,a);}catch(_){return null;}};
 // An immediately available winning attachment or retreat outranks setup.
 if(g.referenceEffectValidation&&o?.active&&!(o.active.abilities||[]).length&&!(o.active.tools||[]).length&&(!o.bench?.length||o.active.prizeCount>=p.prizes)){
  const wins=[...actions('attach_energy').filter(a=>a.target==='active'),...actions('retreat')].map(a=>({a,result:followup(a)})).filter(x=>x.result?.exact&&x.result.damage>=hp(o.active));
  if(wins.length)return emit('winning_attachment_or_retreat',wins.sort((a,b)=>(a.a.energyIds?.length||0)-(b.a.energyIds?.length||0))[0].a,wins);
 }
 const activeEvolution=actions('evolve').find(a=>id(p.active)&&a.targetInstanceId===id(p.active));
 if(activeEvolution&&!best?.ko)return emit('active_evolution_before_non_ko',activeEvolution);
 const benchEvolution=actions('evolve').find(a=>p.bench?.some(c=>id(c)===a.targetInstanceId));
 if(benchEvolution)return emit('bench_evolution_priority',benchEvolution);
 const basics=actions('bench_basic'),reserve=basics.find(a=>p.hand?.find(c=>id(c)===a.cardId)?.attacks?.length);
 if(p.active&&(!p.bench?.length||(!p.bench.some(c=>readiness(c)<=1)&&reserve&&p.bench.length<2))&&basics.length)return emit('reserve_bench_priority',reserve||basics[0]);
 if(preAttackPreparation){
  const prep=legalActions.map(a=>({a,score:preparationScore(g,p,a,legalActions)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  if(prep.length)return emit('preparation_score',prep[0].a,prep);
 }
 const attachments=actions('attach_energy').sort((a,b)=>attachmentScore(b,p)-attachmentScore(a,p));
 if(typeof decisionTrace==='function')decisionTrace({stage:'baseline_attachment_rank',candidates:attachments.map(a=>({action:a,score:attachmentScore(a,p)}))});
 if(attachments[0]&&attachmentScore(attachments[0],p)>=80)return emit('attachment_threshold',attachments[0]);
 const retreats=actions('retreat').map(a=>{const target=p.bench?.find(c=>id(c)===a.benchInstanceId);return {a,target,ready:target&&(g.referenceEffectValidation?(followup(a)?.damage??0)>0:readiness(target)===0),cost:a.energyIds?.length??Infinity};}).filter(x=>x.ready).sort((a,b)=>a.cost-b.cost||hp(b.target)-hp(a.target));
 if(retreats.length&&!best?.ko&&(!best||best.damage===0)&&retreats[0].cost<=2)return emit('retreat_to_ready_attacker',retreats[0].a,retreats);
 if(best&&best.damage!==0)return emit('positive_or_unknown_damage',best.a,best);
 if(best){const effect=p.active?.attacks?.[best.a.attackIndex];if(effect?.plan&&effect.plan.mechanic!=='VANILLA_DAMAGE')return emit('non_vanilla_zero_damage_effect',best.a,best);}
 for(const type of ['evolve','bench_basic','attach_energy','play_item','play_supporter','play_stadium','use_ability','end_turn']){
  const candidates=type==='attach_energy'?attachments:actions(type);if(candidates.length)return emit('fallback_first_legal_type',candidates[0],{type,comparedWithPass:false});
 }
 return emit('last_legal_fallback',best?.a||legalActions[0]);
}
function choosePreparationCandidate(input){return chooseBaseline({...input,preAttackPreparation:true});}

// Release candidate. The current standard policy remains the benchmark control.
function rankPreparation(g,p,o,action,legalActions){
 const planSource=action.type==='use_ability'?[p.active,...p.bench].find(c=>id(c)===action.sourceInstanceId):
  p.hand.find(c=>id(c)===action.cardId);
 if(action.type==='evolve'){
  const target=[p.active,...p.bench].find(c=>id(c)===action.targetInstanceId);
  return target?85+Math.min(25,Math.max(0,(planSource?.hp||0)-target.hp)/3)+(target===p.active?15:0):0;
 }
 if(action.type==='attach_energy'){
  const score=attachmentScore(action,p);
  // Build immediately usable attacks and reserve attackers before low-value chip damage.
  return score>=80?score+82:score;
 }
 if(action.type==='retreat')return 22-(action.energyIds?.length||0)*8;
 if(action.type==='bench_basic'){
  if(!p.bench.length)return 240;
  const reserve=planSource&&readiness(planSource)<=1;
  return p.bench.length<3&&reserve&&!p.bench.some(c=>readiness(c)<=1)?148:40;
 }
 const draw=preparationScore(g,p,action,legalActions);
 if(draw)return draw+(action.type==='use_ability'?95:action.type==='play_item'?75:0);
 let plan;
 try{
  const r=referenceRuntime().record(planSource);
  plan=action.type==='use_ability'?r?.abilities.find(a=>a.effectId===action.abilityId)?.plan:r?.mainPlan;
 }catch(_){return 0;}
 if(!plan)return 0;
 if(plan.mechanic==='BOSS'){
  const target=o.bench.find(c=>id(c)===action.selections?.bench?.[0]);
  return target?215-Math.min(130,hp(target)):0;
 }
 // Credit already-visible attachment destinations. A hidden deck result is
 // not evaluated, even when the effect would eventually search that deck.
 if(plan.commands?.includes('ATTACH_ENERGY')&&['discard','hand'].includes(plan.zone)&&action.selections?.energy?.length)return 88;
 if(action.type==='play_item'&&plan.mechanic==='HEAL_DAMAGE'&&g.players.some(side=>side===p&&
    [p.active,...p.bench].some(c=>action.selections?.cards?.includes(id(c))&&c.damage>=30)))return 55;
 if(plan.commands?.includes('DRAW')&&p.hand.length<4&&p.deckCount>=4)return action.type==='play_supporter'?32:48;
 return 0;
}
function attackValue(result,p,o){
 if(result.win)return 10000;
 if(result.ko)return 450+Math.min(p.prizes||6,result.prizes??o.active.prizeCount??1)*80;
 if(result.damage===null)return 38;
 return result.damage>0?115+Math.min(result.damage,hp(o.active))*(result.exact?1:0.55):0;
}
function chooseStandardCandidate(input){
 const {observation:g,legalActions}=input;
 const fallback=()=>chooseBaseline(input);
 if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice)return fallback();
 const actor=g.turnPlayer,p=g.players.find(side=>side.id===actor),o=g.players.find(side=>side.id!==actor);
 if(!p?.active||!o?.active||g.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return fallback();
 const scoreAttack=(state,move)=>{
  const own=state.players.find(side=>side.id===actor),other=state.players.find(side=>side.id!==actor);
  return attackValue(preview(state,own,other,move,{evaluateKnockout:true}),own,other);
 };
 const ranked=legalActions.map((action,index)=>({action,index,score:action.type==='attack_turn'?scoreAttack(g,action):
  rankPreparation(g,p,o,action,legalActions)})).sort((a,b)=>b.score-a.score||a.index-b.index);
 if(ranked[0]?.score>=10000)return ranked[0].action;
 const baseline=fallback();
 // A knockout alone cannot justify replacing the established strategy:
 // ordering that attack before preparation can lose future turns. Commit to
 // a different move only when the visible same-turn continuation wins.
 let best=null;
 const runtime=referenceRuntime();
 const rootKeys=new Set(),roots=[];
 for(const root of ranked){
  const action=root.action;
  if(!['attach_energy','evolve','retreat','play_item','play_supporter','use_ability'].includes(action.type))continue;
  const energy=action.type==='attach_energy'?p.hand[action.cardIndex]:null;
  const key=energy&&!(energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY')?
   JSON.stringify([action.type,action.target,energy.energyType]):JSON.stringify(action);
  if(rootKeys.has(key))continue;
  rootKeys.add(key);
  roots.push(root);
  if(roots.length===6)break;
 }
 let nodes=0;
 const credit=(root,state,steps)=>{
  const {moves,next}=runtime.previewAIOptions(state,actor,{attacks:8,preparations:steps===1?3:0});
  for(const move of moves){
   const value=scoreAttack(state,move);
   if(value<10000)continue;
   const score=value-steps*18-(root.action.energyIds?.length||0)*20;
   if(!best||score>best.score)best={...root,score};
  }
  return next;
 };
 // Deterministic work budget: six root candidates, eight legal attack
 // assessments per position and at most twelve simulated positions in total.
 try{
  const frontier=[];
  for(const root of roots){
   const state=runtime.previewAITransition(g,actor,root.action);
   if(!state)continue;
   nodes++;
   for(const action of credit(root,state,1))frontier.push({root,state,action});
  }
  for(const {root,state,action} of frontier){
   if(nodes>=12||best)break;
   const next=runtime.previewAITransition(state,actor,action);
   if(!next)continue;
   nodes++;
   credit(root,next,2);
  }
 }catch(_){return best?.action??baseline;}
 return best?.action??baseline;
}

module.exports={chooseBaseline,choosePreparationCandidate,chooseStandardCandidate};
