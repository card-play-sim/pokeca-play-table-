'use strict';
// Public disruption descriptors, shared by attack-development and escape
// planning. No forecasts of hidden cards; lack of a legal move is not
// evidence that the opponent has no future answer.
const {rolePayment}=require('./v260-dynamic-roles.cjs');
const sid=c=>c?.id||c?.cardId;
const field=p=>[p.active,...(p.bench||[])].filter(Boolean);
const information=a=>a?.plan?.commands?.some(c=>['DRAW','SEARCH_DECK','ADD_TO_HAND'].includes(c))&&!a.plan.selfKnockout;
function describeDisruption(input,runtime,{expired=()=>false}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.status!=='active'||!Array.isArray(menu)||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))||expired())return null;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active)return null;
 const getPlan=a=>{
  if(a.type==='use_ability')return runtime.record(field(own).find(c=>sid(c)===a.sourceInstanceId))?.abilities?.find(b=>b.effectId===a.abilityId)?.plan;
  if(a.type==='attack_turn')return runtime.record(own.active)?.attacks?.[a.attackIndex]?.plan;
  return runtime.record(own.hand.find(c=>sid(c)===a.cardId))?.mainPlan;
 };
 const status=runtime.statuses(g);
 const itemLock=status.some(s=>s.playerId===actor&&s.id.startsWith('reference-item-lock-'));
 // Passive trainer locks are separately inferred only from legal-menu absence;
 // a missing item action alone cannot establish the cause.
 const retreatLock=status.some(s=>s.targetInstanceId===sid(own.active)&&s.id.endsWith('-retreat-lock'));
 const poisonRetreatLock=status.some(s=>s.playerId===actor&&s.id.startsWith('reference-poison-retreat-lock-'))&&runtime.hasSpecialCondition(own.active,'POISONED');
 const suppression=runtime.record(g.stadium)?.mainPlan?.mechanic??null;
 const affected=card=>{
  const f=runtime.record(card)?.facts;if(!f)return false;
  return suppression==='WATCHTOWER'&&f.types?.includes('無色')||
    suppression==='SUPPRESS_RULE_ABILITIES'&&f.rulePokemon||
    suppression==='STADIUM_PAIRED_EVOLVED_SUPPRESSION'&&Boolean(g.referenceStadiumPair)&&f.stage>0;
 };
 const suppressed=field(own).filter(affected).map(c=>({id:sid(c),name:c.name,information:(runtime.record(c)?.abilities||[]).filter(information).map(a=>a.name)}));
 const alternatives=[];
 const direct=[];
 for(const a of menu){
  if(expired())return null;
  const plan=getPlan(a);
  if(a.type==='attack_turn'){
   // Do not conflate switching attacks with ordinary retreat. Canonical
   // menu establishes legality, not success of probabilistic effects.
   if(!a.toolAttackId&&!a.evolutionAttackId&&['SWITCH_SELF_ATTACK','ATTACK_DAMAGE_MOVE_ENERGY','RETURN_SELF_HAND'].includes(plan?.mechanic)&&plan.commands?.some(c=>['SWITCH','RETURN_TO_HAND'].includes(c)))direct.push({action:a,mechanic:plan.mechanic,guaranteed:false});
   continue;
  }
  const kind=a.type==='retreat'?'retreat':
    a.type==='play_stadium'?'stadium':
    plan?.commands?.includes('SWITCH')&&['SWITCH','ABILITY_SWITCH_OWN','TRAINER_SWITCH_OR_EX_V_BOOST'].includes(plan.mechanic)?'switch':
    plan?.commands?.some(c=>['DRAW','SEARCH_DECK','ADD_TO_HAND'].includes(c))?'access':null;
  if(kind)alternatives.push({action:a,kind,mechanic:plan?.mechanic??null,source:a.type==='use_ability'?a.sourceInstanceId:a.cardId??null});
 }
 const attackNeeds=(runtime.record(own.active)?.attacks||[]).map(a=>({name:a.name,mechanic:a.plan?.mechanic??null,payment:rolePayment(a.cost,runtime.energyUnits(own.active)),printedDamage:a.damage}));
 return {itemLock,retreatLock:Boolean(retreatLock||poisonRetreatLock),suppression,suppressed,
  knownBlockedInformation:suppressed.reduce((n,c)=>n+c.information.length,0),
  knownItemCards:own.hand.filter(c=>c.cardType==='ITEM').length,
  legalAttacks:menu.filter(a=>a.type==='attack_turn').length,attackNeeds,
  legalEscapeCandidates:alternatives.filter(a=>a.kind==='retreat'||a.kind==='switch'),switchingAttackCandidates:direct,
  stadiumCandidates:alternatives.filter(a=>a.kind==='stadium'),accessCandidates:alternatives.filter(a=>a.kind==='access'),
  opponentEscape:'unknown'};
}
module.exports={describeDisruption};
