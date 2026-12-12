'use strict';
// Experimental ordering candidate; no automatic publication.
// Only the already legal, recurring top-deck information effect with
// validated command shape is admitted. No guessed drawn card identity.
function chooseInformationBeforeEvolution(q,normal,services,expired=()=>false){
 const unchanged=reason=>({action:normal,changed:false,reason});
 const g=q?.observation,legal=q?.legalActions,actor=g?.turnPlayer;
 if(normal?.type!=='evolve'||!g?.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||!Array.isArray(legal)||
 g.pendingPrizeSelection||g.pendingReferenceChoice||Object.hasOwn(g,'referenceRngState')||
 g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return unchanged('not_eligible');
 if(expired())return unchanged('deadline');
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor),id=c=>c?.id||c?.cardId;
 const field=p=>[p.active,...p.bench].filter(Boolean),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(!own?.active||!enemy?.active||!legal.some(a=>same(a,normal))||!Number.isInteger(own.deckCount)||own.deckCount<5||own.hand.length>9||
 !Number.isInteger(own.prizes)||!Number.isInteger(enemy.prizes)||own.prizes<=1||enemy.prizes<=1)return unchanged('resource_or_terminal_risk');
 if(g.players.some(p=>field(p).some(c=>!Number.isFinite(c.hp)||!Number.isFinite(c.damage??0)||(c.damage||0)>=c.hp))||g.referenceReactions?.length)return unchanged('unsettled_field');
 try{
  const target=field(own).find(c=>id(c)===normal.targetInstanceId),evolved=own.hand.find(c=>id(c)===normal.cardId);
  if(!target||!evolved)return unchanged('missing_evolution');
  const old=services.record(target)?.abilities,newAbilities=services.record(evolved)?.abilities;
  if(!Array.isArray(old)||!Array.isArray(newAbilities))return unchanged('unknown_abilities');
  // Same rule as the tested engine effect, not a card name or deck name.
  const info=a=>a?.plan?.mechanic==='RECON'&&!a.plan.origin&&!a.plan.selfKnockout&&
    a.plan.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK';
  if(newAbilities.some(info))return unchanged('information_not_lost');
  const available=legal.filter(a=>a.type==='use_ability'&&a.sourceInstanceId===id(target)&&!a.referenceTrainerCoinStart&&
     !Object.keys(a.selections||{}).length&&old.some(b=>b.effectId===a.abilityId&&info(b)));
  if(!available.length)return unchanged('no_lost_legal_information');
  // Preserve any possible immediate attack win, including opaque attacks.
  for(const a of legal.filter(a=>a.type==='attack_turn')){
   if(expired())return unchanged('deadline');
   const hit=services.attack(g,actor,a);
   if(!hit?.exact||hit.win===true||!Number.isFinite(hit.damage))return unchanged('direct_attack_uncertain_or_winning');
  }
  const after=services.transition(g,actor,normal);
  if(!after)return unchanged('unverified_evolution_transition');
  // An immediately winning evolved attacker must not be delayed.
  const route=services.followups(after,actor);
  if(!route?.complete)return unchanged('unverified_followup');
  for(const a of route.moves){
   if(expired())return unchanged('deadline');
   const hit=services.attack(after,actor,a);
   if(!hit?.exact||hit.win===true||!Number.isFinite(hit.damage))return unchanged('evolved_attack_uncertain_or_winning');
  }
  if(expired())return unchanged('deadline');
  return {action:available[0],changed:true,reason:'information_before_evolution',followup:normal,qualification:'development candidate only; drawn identity and match outcome unknown'};
 }catch{return unchanged('projection_failed');}
}
module.exports={chooseInformationBeforeEvolution};
