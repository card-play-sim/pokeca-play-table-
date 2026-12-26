'use strict';
// Print-scoped extensions of the canonical gateway. Adoption remains a separate concern.
const catalog=require('./pokeca_reference_effect_data');
const Selection=require('./pokeca_selection_constraints');
const prismPrints=new Map(Object.entries(catalog.officialPrismPrints||{}).map(([tag,ids])=>[tag,new Set(ids)]));
const hasPrism=(print,tag)=>prismPrints.get(tag)?.has(print?.officialCardId)===true;
const fullCatalog=require('./pokeca_effect_extensions').catalog(catalog);
const records=new Map(fullCatalog.records.map(r=>[r.officialCardId,r]));
const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
const basicTypes=['草','炎','水','雷','超','闘','悪','鋼'];
const unresolved=new Set();
const passive=new Set(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE','PASSIVE_TEAM_KO_ENERGY_RETURN','PASSIVE_HIT_NAMED_BENCH','PASSIVE_OPENING_ACTIVE_EXCEPTION','PASSIVE_DECK_DISCARD_REACTION','PASSIVE_ATTACK_KO_RETURN_POKEMON','PASSIVE_KO_SEARCH','PASSIVE_BASIC_ENERGY_MULTIPLIER','PASSIVE_OPPONENT_HAND_EVOLUTION_COUNTERS','PASSIVE_ACTIVE_POKEMON_HAND_LOCK','PASSIVE_ACE_SPEC_HAND_LOCK','PASSIVE_OPPONENT_ACTIVE_HEAL_LOCK','PASSIVE_TERA_NAMED_COST','PASSIVE_BENCH_ATTACK_BOOST','PASSIVE_RETREAT_COIN','PASSIVE_WEAKNESS_MULTIPLIER','PASSIVE_TRAINER_EFFECT_IMMUNITY','PASSIVE_OPPONENT_RETURN_LOCK','PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION','PASSIVE_ROTOM_TOOL_CAP','PASSIVE_FIELD_DUAL_TYPE','PASSIVE_SYNC_TYPES','PASSIVE_NAMED_TEAM_COST','PASSIVE_STAGE_TWO_BENCH_SUPPRESSION','PASSIVE_MIN_DAMAGE_IMMUNITY','PASSIVE_COUNTER_MOVE_PREVENTION','PASSIVE_HAND_ENERGY_REACTION','PASSIVE_ACTIVE_KNOCKOUT_COIN_PRIZE','PASSIVE_EVOLUTION_ATTACKS','PASSIVE_OPPONENT_SWITCH_REACTION','PASSIVE_TEAM_ATTACK_PROTECTION','PASSIVE_CHECKUP_POISON_BOOST','PASSIVE_CHECKUP_BURN_BOOST','PASSIVE_STATUS_IMMUNITY','PASSIVE_ATTACK_PRIZE_REDUCTION','PASSIVE_RULE_ABILITY_SUPPRESSION','PASSIVE_ALTERNATE_EVOLUTION','PASSIVE_ATTACK_PRIZE_BONUS','PASSIVE_EARLY_ATTACK','PASSIVE_EARLY_EVOLUTION','PASSIVE_STADIUM_REPEAT_ATTACK','PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION','PASSIVE_CHECKUP_COUNTERS','PASSIVE_CHECKUP_SLEEP_HEAL','PASSIVE_OPPONENT_EFFECT_IMMUNITY','PASSIVE_COIN_DAMAGE_GUARD','PASSIVE_COIN_KO_SURVIVAL','PASSIVE_ACTIVE_HIT_RETALIATION','PASSIVE_IGNORE_ACTIVE_DEFENSE','PASSIVE_FULL_HP_SURVIVAL','SKYLINE','FAIRY_ZONE','BENCH_NON_RULE_PROTECTION','BENCH_DAMAGE_PROTECTION','PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION','PASSIVE_CONTEXT_ATTACK_GATE','PASSIVE_ROCKET_TEAM_ATTACK_GATE','ACTIVE_OPPONENT_ABILITY_SUPPRESSION','PASSIVE_TYPED_ATTACK_IMMUNITY','PASSIVE_NAMED_PRIZE_DISCOUNT','PASSIVE_CONTEXT_COST_DISCOUNT','PASSIVE_TEAM_ATTACK_BOOST','PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT','PASSIVE_OPPONENT_RETREAT_INCREASE','PASSIVE_DYNAMIC_MAX_HP','PASSIVE_CONDITIONAL_RETREAT','PASSIVE_CONDITIONAL_DAMAGE','PASSIVE_ENERGY_TEAM_REDUCTION','PASSIVE_OPPONENT_ATTACK_REDUCTION','PASSIVE_ACTIVE_TRAINER_LOCK','PASSIVE_TEAM_MAX_HP']);
const functions=()=>({Effects:require('./pokeca_effect_service'),Core:require('./pokeca_engine_core')});
// Planning-only damage estimate shared with the AI strategy module; the
// bundle resolves extensionless names while Node needs the .cjs suffix.
function strategyDamageEstimate(attack){try{return require('./pokeca_ai_strategy.cjs').printedDamageEstimate(attack);}catch(_){return require('./pokeca_ai_strategy').printedDamageEstimate(attack);}}
function current(card){return card?.evolutionCards?.length?card.evolutionCards.at(-1):card;}
function fossilInPlay(card){return !!card?.referenceFossilBase&&!card.evolutionCards?.length;}
function fossilFieldRecord(r){
 return {...r,category:'pokemon',facts:{hp:r.mainPlan.hp,basic:true,stage:0,types:[r.mainPlan.type],prizeCount:1,retreatCost:0,rulePokemon:false,teraBenchProtection:false},attacks:[],abilities:[]};
}
function fossilCandidate(card){return card?.kind==='trainer'&&card.cardType==='ITEM'&&record(card)?.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC';}
function putFossilFromZone(g,p,card,zone){
 assert(['hand','deck'].includes(zone)&&p.active&&p.bench.length<benchLimit(g,p)&&fossilCandidate(card),'FOSSIL_BENCH_NOT_ALLOWED');
 const i=p[zone].findIndex(c=>id(c)===id(card));assert(i>=0,'FOSSIL_SOURCE_MISSING');
 const base=copy(p[zone].splice(i,1)[0]),facts=fossilFieldRecord(record(base)).facts;
 Object.assign(card,copy(facts),{kind:'pokemon',species:base.name,cardId:id(base),damage:0,energies:[],energyCards:[],tools:[],evolutionCards:[],attacks:[],abilities:[],enteredTurn:g.turnNumber,statusCondition:null,referenceFossilBase:base});
 delete card.cardType;
 p.bench.push(card);event(g,p.id,'BENCH_FROM_ZONE',{cardId:id(card),fromZone:zone,mechanic:'TRAINER_FOSSIL_BASIC'});
 onBench(g,p,card,zone==='hand');
 return card;
}
function discardFossil(g,p,mon){
 assert(field(p).includes(mon)&&fossilInPlay(mon),'FOSSIL_DISCARD_TARGET');
 const stack=[reduced(mon),...(mon.energyCards||[]),...(mon.tools||[])];
 if(p.active===mon)p.active=null;else p.bench.splice(p.bench.indexOf(mon),1);
 p.discard.push(...stack);event(g,p.id,'DISCARD',{cardIds:stack.map(id),fromZone:'field',mechanic:'TRAINER_FOSSIL_BASIC'});
 if(!p.active&&p.bench.length===1)promoteReferenceBench(g,p,0);
 else if(!p.active&&p.bench.length>1)g.pendingReferenceChoice={kind:'PROMOTE',playerId:p.id,options:p.bench.map(id)};
 else if(!p.active){g.status='finished';g.winner=opponent(g,p.id).id;}
}
function fossilStatusImmune(card){return fossilInPlay(card);}
function record(card){
 const print=current(card),ref=print?.validationReference;
 if(!ref)return null;
 const r=records.get(String(ref.officialCardId));
 if(!r||r.name!==ref.officialName||r.deckName!==print.name||r.set!==ref.set||r.cardNumber!==ref.cardNumber||ref.sourceSha256!==r.source.sha256||ref.imageSourceUrl!==r.imageSourceUrl)throw Error('REFERENCE_PRINT_CONFLICT:'+print.name);
 const halves=r.facts?.combinedStadium;
 if(halves?(!['left','right'].includes(ref.combinedHalf)||ref.collectorNumber!==halves[ref.combinedHalf].collectorNumber):ref.combinedHalf!==undefined||ref.collectorNumber!==undefined)
  throw Error('REFERENCE_COMBINED_HALF_CONFLICT:'+print.name);
 if(print.officialCardId!=null||print.catalogCardId!=null||ref.adopted!==false)throw Error('REFERENCE_CANNOT_ADOPT_PRINT');
 return fossilInPlay(card)&&r.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'?fossilFieldRecord(r):r;
}
function player(game,actor){const p=game.players.find(p=>p.id===actor);if(!p)throw Error('PLAYER_MISSING');return p;}
const opponent=(g,a)=>g.players.find(p=>p.id!==a);
const field=p=>[p.active,...p.bench].filter(Boolean);
function inPlay(g){return g.players.flatMap(p=>field(p).map(c=>({player:p,card:c})));}
function find(g,ident){return inPlay(g).find(x=>id(x.card)===ident);}
function blocked(card,effect,reason='IMPLEMENTATION_OR_OFFICIAL_RULING_REQUIRED'){
 const r=record(card);return {code:'UNCONNECTED_EFFECT',cardName:card?.name||'',officialCardId:r?.officialCardId||null,effectName:effect?.name||effect?.mechanic||'',reason};
}
function stop(card,effect,reason){throw Error('UNCONNECTED_EFFECT:'+JSON.stringify(blocked(card,effect,reason)));}
function assert(ok,message){if(!ok)throw Error(message);}
function fossilBridgeReady(){return typeof module.exports.fossilCandidate==='function'&&typeof module.exports.putFossilFromZone==='function';}
function connected(plan){return !!plan&&!unresolved.has(plan.mechanic)&&(plan.mechanic!=='STADIUM_ACTIVE'||plan.mode!=='fossilBench'||fossilBridgeReady());}
function event(g,a,command,details={}){
  g.history.push({turnNumber:g.turnNumber,player:a,type:'effect_command',details:{command,...copy(details)}});
  const actor=deckDiscardEffectAction.get(g);
  if(command!=='DISCARD'||details.fromZone!=='deck'||actor!==g.turnPlayer||a!==actor||!Array.isArray(details.cardIds)||details.mechanic==='PASSIVE_DECK_DISCARD_REACTION')return;
  const other=opponent(g,actor),owner=player(g,actor);
  for(const ident of new Set(details.cardIds)){
   const card=other.discard.find(c=>id(c)===ident),ability=record(card)?.abilities.find(x=>x.plan?.mechanic==='PASSIVE_DECK_DISCARD_REACTION');
   if(!ability)continue;
   const moved=owner.deck.splice(0,ability.plan.amount);owner.discard.push(...moved);
   event(g,other.id,'DISCARD',{mechanic:ability.plan.mechanic,effectId:ability.effectId,sourceOfficialCardId:record(card).officialCardId,sourceInstanceId:ident,cardIds:moved.map(id),fromZone:'deck',playerId:owner.id});
  }
 }
function emit(g,a,plan,extra={}){for(const command of plan.commands)event(g,a,command,{reference:true,...extra});}
const privateAIPreviewCommands=new Set(['DRAW','REVEAL','SEARCH_DECK','SHUFFLE_DECK','COIN_FLIP']);
function command(g,a,cmd,context={}){
 if(publicAIPreviewGames.has(g))assert(!privateAIPreviewCommands.has(cmd.command),'PRIVATE_EFFECT_DURING_AI_PREVIEW');
 functions().Effects.apply(g,cmd,{playerId:a,sourceType:'POKEMON',actionType:'ATTACK',...context});}
function pairedStadiumCards(left,right){
 const first=record(left),second=record(right);
 return !!first?.mainPlan?.paired&&first===second&&id(left)!==id(right)&&left.validationReference.combinedHalf!==right.validationReference.combinedHalf;
}
function stadium(g){
 const plan=record(g.stadium)?.mainPlan;
 return plan?.paired&&!pairedStadiumCards(g.stadium,g.referenceStadiumPair)?undefined:plan?.mechanic;
}
function stadiumPartners(p,card){
 return p.hand.filter(candidate=>candidate.kind==='stadium'&&pairedStadiumCards(card,candidate));
}
function benchLimit(g,p){
 return g.referenceEffectValidation&&stadium(g)==='STADIUM_ZERO_AREA'&&field(p).some(c=>record(c)?.facts.teraBenchProtection===true)?8:5;
}
function zeroOverflow(g){return g.players.filter(p=>p.bench.length>benchLimit(g,p));}
function benchAuditLimit(g,p){
 return g.referenceEffectValidation&&g.referenceZeroOwner&&zeroOverflow(g).includes(p)?8:benchLimit(g,p);
}
function zeroDiscardOwner(g){
 const overflow=zeroOverflow(g);
 return overflow.find(p=>p.id===g.referenceZeroOwner)||overflow[0];
}
function queueZeroDiscard(g){
 if(!g.referenceZeroOwner||g.status!=='active')return false;
 const owner=zeroDiscardOwner(g);
 if(!owner){if(stadium(g)!=='STADIUM_ZERO_AREA')delete g.referenceZeroOwner;return false;}
 if(g.pendingReferenceChoice||g.pendingPrizeSelection)return true;
 g.pendingReferenceChoice={kind:'ZERO_BENCH_DISCARD',playerId:owner.id,options:owner.bench.map(id)};
 return true;
}
function finishZeroDiscard(g,actor,choice,ident){
 const owner=zeroDiscardOwner(g),i=owner?.bench.findIndex(c=>id(c)===ident);
 assert(owner?.id===actor&&i>=0&&choice.options.includes(ident),'ZERO_BENCH_DISCARD_TARGET_CHANGED');
 const [mon]=owner.bench.splice(i,1),cards=[...(mon.energyCards||[]),...(mon.tools||[]),...(mon.evolutionCards||[]),mon];
 owner.discard.push(...cards.map(reduced));
 event(g,actor,'DISCARD',{cardIds:cards.map(id),fromZone:'bench',mechanic:'STADIUM_ZERO_AREA',noKnockout:true});
 delete g.pendingReferenceChoice;refresh(g);
 queueZeroDiscard(g);
}
function toolEnabled(g){return stadium(g)!=='JAMMING';}
function grantedAttacks(g,mon){
 if(!mon||!toolEnabled(g))return [];
 return (mon.tools||[]).flatMap(t=>{
  const rec=record(t),plan=rec?.mainPlan;
  if(plan?.mechanic!=='TOOL_GRANTED_ATTACK'||plan.holderName&&record(mon)?.name!==plan.holderName)return [];
  return rec.attacks.filter(a=>connected(a.plan)).map(a=>({...a,toolAttackId:id(t)+':'+a.effectId,toolSourceOfficialCardId:rec.officialCardId}));
 });
}
function priorEvolutionAttacks(g,mon){
 const owner=mon?.evolutionCards?.length&&find(g,id(mon))?.player;
 if(!owner||!mon.validationBase||g.referenceRepeatAttack?.phase==='ready')return [];
 if(!field(owner).some(holder=>enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_EVOLUTION_ATTACKS')))return [];
 // Use the physical evolution stack. A skipped stage has no card to supply
 // a move, and attacks granted by external effects never occur in this list.
 return [mon.validationBase,...mon.evolutionCards.slice(0,-1)].flatMap(card=>{
  const source=record(card);
  if(source?.category!=='pokemon')return [];
  return source.attacks.filter(a=>connected(a.plan)).map(a=>({...a,
   evolutionAttackId:id(card)+':'+a.effectId,evolutionSourceOfficialCardId:source.officialCardId}));
 });
}
passive.add('PASSIVE_BENCH_ATTACKS');
function benchAttacks(g,mon){
 const owner=find(g,id(mon))?.player;
 if(!owner||owner.active!==mon||!enabledAbilities(g,mon).some(a=>a.plan.mechanic==='PASSIVE_BENCH_ATTACKS'))return [];
 return owner.bench.flatMap(holder=>{
  const source=record(holder);
  return (source?.attacks||[]).filter(a=>connected(a.plan)).map(a=>({...a,
   evolutionAttackId:'bench:'+id(holder)+':'+a.effectId,evolutionSourceOfficialCardId:source.officialCardId}));
 });
}
function usableAttacks(g,mon){return [...(record(mon)?.attacks||[]),...grantedAttacks(g,mon),...priorEvolutionAttacks(g,mon),...benchAttacks(g,mon)];}
function previousDeclaredNamedAttack(g,actor,name,attackerInstanceId){
 const turn=g.turnNumber-2,events=g.history.filter(h=>h.turnNumber===turn&&h.player===actor);
 if(events.some(h=>h.details?.command==='CONFUSION_ATTACK_FAILED'||h.details?.command==='ATTACK_FAILED'))return false;
 return events.some(h=>h.type==='attack'&&(attackerInstanceId===undefined||h.details?.attackerInstanceId===attackerInstanceId)&&records.get(String(h.details?.referenceOfficialCardId))?.attacks.some(a=>a.effectId===h.details.effectId&&a.name===name));
}
function attackForAction(g,mon,action){
 if(!Number.isInteger(action.attackIndex)||action.attackIndex<0)return null;
 const a=usableAttacks(g,mon)[action.attackIndex];
 return a&&(a.toolAttackId||null)===(action.toolAttackId||null)&&
  (a.evolutionAttackId||null)===(action.evolutionAttackId||null)?a:null;
}
function neutralCenterDamageGuard(g,actor,source,target){
 if(stadium(g)!=='STADIUM_NEUTRAL_CENTER'||find(g,id(target))?.player.id!==opponent(g,actor).id)return false;
 const a=record(source),d=record(target);
 return !!a&&!!d&&!d.facts.rulePokemon&&(/ex$/.test(a.name)||/V(?:MAX|STAR|-UNION)?$/.test(a.name));
}
function discardReturnAllowed(c){
 return record(c)?.mainPlan?.mechanic!=='STADIUM_NEUTRAL_CENTER';
}
function stadiumSuppressesAbility(mechanic,facts){
 return mechanic==='WATCHTOWER'&&facts.types?.includes('無色')||
  mechanic==='SUPPRESS_RULE_ABILITIES'&&facts.rulePokemon||
  mechanic==='STADIUM_PAIRED_EVOLVED_SUPPRESSION'&&Number.isInteger(facts.stage)&&facts.stage>0;
}
function abilityEnabled(g,card,ability=null){
 const r=record(card),s=stadium(g);
 if(r&&stadiumSuppressesAbility(s,r.facts))return false;
 if(r?.facts.rulePokemon&&inPlay(g).some(({player:side,card:holder})=>side.active===holder&&record(holder)?.abilities.some(a=>a.plan?.mechanic==='PASSIVE_RULE_ABILITY_SUPPRESSION'&&hasPrism(record(holder),a.plan.exceptPrism)&&!hasPrism(r,a.plan.exceptPrism)&&abilityEnabled(g,holder,a))))return false;
 if(ability?.plan?.selfKnockout&&inPlay(g).some(({card:holder})=>record(holder)?.abilities.some(a=>a.plan?.mechanic==='PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION'&&connected(a.plan)&&abilityEnabled(g,holder,a))))return false;
 const owner=inPlay(g).find(entry=>entry.card===card);
 if(r?.facts.stage===2&&owner?.player.bench.includes(card)&&inPlay(g).some(({player:side,card:holder})=>side.bench.includes(holder)&&record(holder)?.facts.stage!==2&&record(holder)?.abilities.some(a=>a.plan?.mechanic==='PASSIVE_STAGE_TWO_BENCH_SUPPRESSION'&&abilityEnabled(g,holder,a))))return false;
 if(owner?.player.active===card){
  const adversary=opponent(g,owner.player.id).active,source=record(adversary);
  const suppressorEnabled=source&&!stadiumSuppressesAbility(s,source.facts);
  if(suppressorEnabled)for(const a of source.abilities){
   if(a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'&&connected(a.plan)&&ability?.name!==a.plan.exceptAbilityName)return false;
  }
 }
 return true;
}
function matchesNamedType(g,card,plan){
 const r=record(card);return !!r&&(!plan.name||r.name===plan.name)&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.holderType||effectiveTypes(g,card).includes(plan.holderType));
}
function typedEnergyEffects(g,card,mode){
 const types=effectiveTypes(g,card);
 return (card.energyCards||[]).map(c=>record(c)?.mainPlan).filter(p=>p?.mechanic==='ENERGY_TYPED_PASSIVE'&&p.mode===mode&&types.includes(p.energyType));
}
// Shared target-level protection for opponent Pokemon effects. Do not use
// this predicate for attack damage, Trainer/Stadium effects, or player effects.
// The integrated attack/ability paths must preserve this same target-level guard.
const attackEffectActors=new WeakMap();
const trainerEffectOrigins=new WeakMap();
function opponentBenchAttackProtected(g,actor,mon){
 const owner=find(g,id(mon))?.player;
 return Boolean(owner&&owner.id!==actor&&owner.bench.includes(mon)&&enabledAbilities(g,mon).some(a=>a.plan.mechanic==='BENCH_DAMAGE_PROTECTION'&&a.plan.opponentAttackEffects));
}
// Shared bench-damage prevention predicate: returns the reason attack damage
// to this Bench Pokemon would be prevented, or null. Used by damages() so the
// calculation, the prevention event, and selection guidance never diverge.
function benchDamagePrevention(g,actor,mon,forAttack=false){
 const other=opponent(g,actor);
 if(opponentBenchAttackProtected(g,actor,mon)||enabledAbilities(g,mon).some(a=>a.plan.mechanic==='BENCH_DAMAGE_PROTECTION'&&!a.plan.opponentAttackEffects))return 'BENCH_DAMAGE_PROTECTION';
 if(record(mon).facts.teraBenchProtection)return 'TERA_BENCH_PROTECTION';
 if(find(g,id(mon))?.player.id===other.id&&typedEnergyEffects(g,mon,'benchGuard').length)return 'ENERGY_BENCH_GUARD';
 if(!record(mon).facts.rulePokemon&&field(other).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='BENCH_NON_RULE_PROTECTION')))return 'BENCH_NON_RULE_PROTECTION';
 // Team protection applies to attack damage; selection guidance passes
 // forAttack because the attack being chosen will set the attack context.
 if((forAttack||attackEffectActors.get(g)===actor)&&teamAttackProtected(g,actor,mon,true))return 'TEAM_BENCH_PROTECTION';
 return null;
}
function teamAttackProtected(g,actor,mon,damage=false){
 const owner=find(g,id(mon))?.player;
 if(!owner||owner.id===actor)return false;
 const target=record(mon);
 return field(owner).some(holder=>enabledAbilities(g,holder).some(a=>{
  const plan=a.plan;
  if(plan.mechanic!=='PASSIVE_TEAM_ATTACK_PROTECTION'||damage&&!plan.damage)return false;
  if(plan.maxAttackerEnergy!==undefined)
   return damage&&owner.bench.includes(holder)&&energyUnits(player(g,actor).active).length<=plan.maxAttackerEnergy;
  return plan.scope==='bench'?owner.bench.includes(mon):target.facts.basic&&target.name.startsWith('ロケット団の');
 }));
}
function matchesOpponentImmunity(plan,source,attack){
 return plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'&&(!plan.attackOnly||attack)&&(!plan.abilityOnly||!attack)&&
  (!plan.attackerSpecialEnergy||source?.energyCards.some(c=>c.isSpecial))&&
  (!plan.attackerTera||record(source)?.facts.teraBenchProtection===true);
}
function trainerEffectBlocked(g,actor,mon,category){
 if(!mon||!['item','supporter'].includes(category))return false;
 const owner=find(g,id(mon))?.player;
 if(!owner||owner.id===actor)return false;
 if(enabledAbilities(g,mon).some(a=>a.plan.mechanic==='PASSIVE_TRAINER_EFFECT_IMMUNITY'&&a.plan.scope==='trainerSelf'))return true;
 return category==='supporter'&&!!owner.active&&enabledAbilities(g,owner.active).some(a=>a.plan.mechanic==='PASSIVE_TRAINER_EFFECT_IMMUNITY'&&a.plan.scope==='supporterTeam');
}
function fieldHandReturnBlocked(g,owner){
 return field(opponent(g,owner.id)).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='PASSIVE_OPPONENT_RETURN_LOCK'));
}
function opponentPokemonEffectBlocked(g,actor,mon,sourceType='POKEMON',attack=attackEffectActors.get(g)===actor){
 const origin=trainerEffectOrigins.get(g);
 if(origin?.actor===actor)return trainerEffectBlocked(g,actor,mon,origin.category);
 if(sourceType!=='POKEMON'||!mon)return false;
 if(attack&&(opponentBenchAttackProtected(g,actor,mon)||teamAttackProtected(g,actor,mon)))return true;
 const owner=find(g,id(mon))?.player;
 return Boolean(owner&&owner.id!==actor&&enabledAbilities(g,mon).some(a=>matchesOpponentImmunity(a.plan,player(g,actor).active,attack)));
}
function mightySoulRestricted(card){
 return !!record(card)?.abilities.some(a=>a.plan?.mechanic==='PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION');
}
function mightyChangePool(p){
 return p.deck.filter(c=>record(c)?.category==='pokemon'&&record(c).name==='イルカマンex'&&record(c).facts.stage===1);
}
// A normal evolution changes the top print, while the underlying physical
// Basic remains the field instance. Apply the same representation here,
// without creating an evolution event or resetting attachments/effects.
function mightyChange(g,p,mon,chosen){
 const source=record(mon),stack=mon.evolutionCards;
 assert(p.bench.includes(mon)&&source?.name==='イルカマン'&&source.abilities.some(a=>a.plan?.mechanic==='ABILITY_MIGHTY_CHANGE')&&Array.isArray(stack)&&stack.length===1&&mon.validationBase,'MIGHTY_CHANGE_SOURCE');
 assert(chosen.length<=1,'MIGHTY_CHANGE_COUNT');
 if(chosen.length){
  const next=mightyChangePool(p).find(c=>id(c)===chosen[0]);
  assert(next,'MIGHTY_CHANGE_TARGET');
  const oldTop=stack[0],nextRecord=record(next);
  p.deck.splice(p.deck.indexOf(next),1);
  stack[0]=next;
  p.deck.push(reduced(oldTop));
  for(const key of ['name','species','hp','stage','attacks','abilities','retreatCost','types','weakness','resistance','rulePokemon','evolvesFrom','teraBenchProtection','prizeCount','basic']){
   if(next[key]!==undefined)mon[key]=copy(next[key]);
   else if(nextRecord.facts[key]!==undefined)mon[key]=copy(nextRecord.facts[key]);
   else delete mon[key];
  }
  mon.name=next.name;mon.species=next.species||next.name;mon.attacks=copy(nextRecord.attacks);mon.abilities=copy(nextRecord.abilities);
  event(g,p.id,'ADD_STATE',{mechanic:'ABILITY_MIGHTY_CHANGE',targetInstanceId:id(mon),outgoingPrintId:id(oldTop),incomingPrintId:id(next)});
  event(g,p.id,'RETURN_TO_DECK',{cardIds:[id(oldTop)]});
 }
 event(g,p.id,'SEARCH_DECK',{selectedCount:chosen.length,destination:'replacement',privateTo:p.id});
 shuffle(g,p);
}
function handPokemonEntryLocked(g,side,card){
 const incoming=record(card),holder=opponent(g,side.id).active;
 return incoming?.category==='pokemon'&&incoming.abilities.length>0&&holder&&
  enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_ACTIVE_POKEMON_HAND_LOCK'&&
   !incoming.name.startsWith(a.plan.exceptTeam+'の'));
}
function assertHandPokemonEntryTransitions(g,before){
 for(const side of before.players){
  const holder=opponent(before,side.id).active;
  if(!holder||!enabledAbilities(before,holder).some(a=>a.plan.mechanic==='PASSIVE_ACTIVE_POKEMON_HAND_LOCK'))continue;
  const hand=new Map(side.hand.map(c=>[id(c),c]));
  for(const mon of field(player(g,side.id))){
   const entered=hand.get(id(current(mon)));
   if(entered)assert(!handPokemonEntryLocked(before,side,entered),'POKEMON_HAND_ENTRY_LOCKED');
  }
 }
}
function assertMightySoulTransitions(g,before,actor,action){
 for(const {player:side,card:mon} of inPlay(g)){
  if(!mightySoulRestricted(mon))continue;
  const topId=id(current(mon));
  const prior=field(player(before,side.id)).find(c=>id(c)===id(mon));
  if(prior&&id(current(prior))===topId)continue;
  const source=prior&&record(prior)?.abilities.find(a=>a.effectId===action.abilityId&&a.plan?.mechanic==='ABILITY_MIGHTY_CHANGE');
  assert(side.id===actor&&action.type==='use_ability'&&action.sourceInstanceId===id(mon)&&source&&selected(action,'cards').length===1&&selected(action,'cards')[0]===topId&&player(before,actor).deck.some(c=>id(c)===topId),'MIGHTY_SOUL_ENTRY_RESTRICTED');
 }
}
function namedSupporterPlayedThisTurn(g,p,name){
 return g.history.some(e=>{
  if(e.type!=='supporter_used'||e.player!==p.id||e.turnNumber!==g.turnNumber)return false;
  const proof=records.get(String(e.details?.referenceOfficialCardId));
  return proof?.category==='supporter'&&proof.name===name;
 });
}
function conditionalDamageBonus(g,own,source,target){
 return enabledAbilities(g,source).filter(a=>a.plan.mechanic==='PASSIVE_CONDITIONAL_DAMAGE').reduce((sum,a)=>{
  const p=a.plan,ok=p.mode==='attachedEnergy'?energyUnits(source).some(u=>u.includes(p.type)):p.mode==='megaType'?field(own).some(c=>isMegaEvolutionEx(c)&&effectiveTypes(g,c).includes(p.type)):p.mode==='opponentAbility'?record(target).abilities.some(x=>abilityEnabled(g,target,x)):p.mode==='handCountsEqual'?own.hand.length===opponent(g,own.id).hand.length:p.mode==='selfCounters'?(source.damage||0)>=p.threshold*10:false;
  return sum+(p.mode==='opponentPrizesTaken'?p.amount*(6-opponent(g,own.id).prizes):ok?p.amount:0);
 },0);
}
function energyTeamReduction(g,side,target){
 const types=new Set(energyUnits(target).flat()),seen=new Set();let sum=0;
 for(const holder of field(side))for(const a of enabledAbilities(g,holder)){
  const p=a.plan;if(p.mechanic!=='PASSIVE_ENERGY_TEAM_REDUCTION'||p.type&&!types.has(p.type)||p.nonStack&&seen.has(a.name))continue;
  if(p.benchOnly&&!side.bench.includes(holder))continue;
  if(p.requiresAnotherName&&!field(side).some(c=>id(c)!==id(holder)&&record(c).name===p.requiresAnotherName))continue;
  if(p.targetType&&!effectiveTypes(g,target).includes(p.targetType)||p.targetBasic&&!record(target).facts.basic||p.team&&!record(target).name.startsWith(p.team+'の'))continue;
  if(p.nonStack)seen.add(a.name);sum+=p.amount;
 }
 return sum;
}
// Attacker-side modifiers precede weakness and resistance. Ignore-defender
// effects do not bypass a modifier on the attacker itself.
function opposingAttackReduction(g,side,source){
 if(opponentPokemonEffectBlocked(g,side.id,source))return 0;
 let sum=0;
 for(const holder of field(side))for(const a of enabledAbilities(g,holder)){
  const p=a.plan;if(p.mechanic!=='PASSIVE_OPPONENT_ATTACK_REDUCTION')continue;
  if(p.activeOnly&&side.active!==holder||p.requiresAttackerTool&&!(source.tools||[]).length)continue;
  sum+=p.amount;
 }
 return sum;
}
function energyAttackEffectGuard(g,actor,card){
 const owner=find(g,id(card));
 if(!owner||owner.player.id===actor)return false;
 return (card.energyCards||[]).some(e=>{
  const p=record(e)?.mainPlan;
  return p?.mechanic==='ENERGY_ATTACK_EFFECT_GUARD'&&(!p.holderType||effectiveTypes(g,card).includes(p.holderType));
 });
}
function passiveStatusImmune(g,card,status){return enabledAbilities(g,card).some(a=>a.plan.mechanic==='PASSIVE_STATUS_IMMUNITY'&&a.plan.status===status);}
function statusGuard(g,card){
 return typedEnergyEffects(g,card,'statusGuard').length>0||
  stadium(g)==='STADIUM_ENERGY_STATUS_GUARD'&&(card.energyCards||[]).length>0;
}
// Official special conditions: poison and burn coexist; orientation conditions are exclusive.
// Keep the legacy scalar as a compatibility projection; additional conditions are persisted only when needed.
const specialConditionOrder=['POISONED','BURNED','ASLEEP','PARALYZED','CONFUSED'];
const orientationConditions=['ASLEEP','PARALYZED','CONFUSED'];
const specialConditionNames={POISONED:'どく',BURNED:'やけど',ASLEEP:'ねむり',PARALYZED:'マヒ',CONFUSED:'こんらん'};
function specialConditions(card){
 const values=[card?.statusCondition,...(Array.isArray(card?.referenceExtraStatuses)?card.referenceExtraStatuses:[])].filter(x=>specialConditionOrder.includes(x));
 return specialConditionOrder.filter(x=>values.includes(x));
}
function hasSpecialCondition(card,status){return specialConditions(card).includes(status);}
function writeSpecialConditions(card,values){
 const list=specialConditionOrder.filter(x=>values.includes(x));
 assert(list.filter(x=>orientationConditions.includes(x)).length<=1,'CONFLICTING_ORIENTATION_STATUS');
 const primary=list.find(x=>orientationConditions.includes(x))||list.find(x=>x==='BURNED')||list[0]||null;
 if(card.statusCondition!==primary)delete card.statusConditionInfo;
 card.statusCondition=primary;
 const extra=list.filter(x=>x!==primary);
 if(extra.length)card.referenceExtraStatuses=extra;else delete card.referenceExtraStatuses;
 if(!list.includes('POISONED'))delete card.referencePoisonCounters;
}
function addSpecialCondition(card,status,poisonCounters=1){
 assert(specialConditionOrder.includes(status),'INVALID_SPECIAL_CONDITION');
 const previous=specialConditions(card);
 writeSpecialConditions(card,[...previous.filter(x=>!orientationConditions.includes(status)||!orientationConditions.includes(x)),status]);
 // A new poison replaces the previous poison's counter count (official rule guide E-16).
 if(status==='POISONED'){
  if(poisonCounters>1)card.referencePoisonCounters=poisonCounters;else delete card.referencePoisonCounters;
 }
}
function removeSpecialCondition(card,status){writeSpecialConditions(card,specialConditions(card).filter(x=>x!==status));}
function clearSpecialConditions(card){card.statusCondition=null;delete card.statusConditionInfo;delete card.referenceExtraStatuses;delete card.referencePoisonCounters;}
function applySpecialStatus(g,actor,card,status,details={}){
 if(fossilStatusImmune(card)||statusGuard(g,card)||passiveStatusImmune(g,card,status)||trainerEffectOrigins.get(g)?.actor===actor&&opponentPokemonEffectBlocked(g,actor,card)||details.attack===true&&(energyAttackEffectGuard(g,actor,card)||opponentPokemonEffectBlocked(g,actor,card,'POKEMON',true))){event(g,actor,'STATUS_CONDITION',{...details,status,targetInstanceId:id(card),prevented:true});return false;}
 addSpecialCondition(card,status,details.poisonCounters);if(orientationConditions.includes(status))delete card.statusConditionInfo;event(g,actor,'STATUS_CONDITION',{...details,status,targetInstanceId:id(card)});return true;
}
// A standard orientation status can replace a modified orientation effect.
function trainerActiveStatusChanges(card,plan){
 return !!card&&!fossilStatusImmune(card)&&plan.statuses.some(status=>!hasSpecialCondition(card,status)||orientationConditions.includes(status)&&card.statusConditionInfo!=null);
}
function applyTrainerActiveStatuses(g,actor,card,plan){
 assert(trainerActiveStatusChanges(card,plan),'NO_NEW_ACTIVE_SPECIAL_CONDITION');
 for(const status of plan.statuses){
  if(applySpecialStatus(g,actor,card,status)&&orientationConditions.includes(status))delete card.statusConditionInfo;
 }
}
function benchCounterGuard(g,actor,card,sourceType='POKEMON'){
 const target=find(g,id(card));
 return stadium(g)==='STADIUM_BENCH_COUNTER_GUARD'&&sourceType==='POKEMON'&&!!target&&target.player.id!==actor&&target.player.bench.includes(card);
}
function stadiumPlacementAllowed(g,card,plan,currentName){
 if(card.kind!=='stadium'||g.stadium?.name===card.name)return false;
 if(plan?.paired&&!stadiumPartners(player(g,g.turnPlayer),card).length)return false;
 if(plan?.mechanic==='STADIUM_NAMED_UPGRADE_HP')return !!g.stadium&&currentName===plan.replaces;
 return g.stadiumPlayedTurn!==g.turnNumber;
}
function namedStadiumHpBonus(plan,name){
 return plan?.mechanic==='STADIUM_NAMED_UPGRADE_HP'&&name===plan.name?plan.amount:0;
}
function teamMaxHpBonus(g,owner){
 const seen=new Set();let bonus=0;
 for(const holder of field(owner))for(const a of enabledAbilities(g,holder)){
  if(a.plan.mechanic!=='PASSIVE_TEAM_MAX_HP'||seen.has(a.name))continue;
  seen.add(a.name);bonus+=a.plan.amount;
 }
 return bonus;
}
function maxHpBonus(g,card){
 const plan=record(g.stadium)?.mainPlan;
 const fieldHp=(plan?.mechanic==='STADIUM_STAGE_HP'&&record(card).facts.stage===plan.stage?plan.amount:0)+namedStadiumHpBonus(plan,record(card).name);
 const owner=find(g,id(card))?.player;
 const dynamic=owner?enabledAbilities(g,card).filter(a=>a.plan.mechanic==='PASSIVE_DYNAMIC_MAX_HP').reduce((sum,a)=>{
  const p=a.plan,n=p.mode==='opponentPrizes'?6-opponent(g,owner.id).prizes:p.mode==='specialAttached'?Number((card.energyCards||[]).some(c=>c.kind==='energy'&&c.isSpecial)):energyUnits(card).filter(u=>u.includes(p.type)).length;
  return sum+p.amount*(p.mode==='energyThreshold'?Number(n>=p.threshold):n);
 },0):0;
 const teamHp=owner?teamMaxHpBonus(g,owner):0;
 const energyHp=typedEnergyEffects(g,card,'hp').reduce((sum,p)=>sum+p.amount,0);
 const conditional=owner?enabledAbilities(g,card).filter(a=>a.plan.mechanic==='PASSIVE_CONDITIONAL_DAMAGE'&&a.plan.mode==='attachedEnergy'&&energyUnits(card).some(u=>u.includes(a.plan.type))).reduce((sum,a)=>sum+(a.plan.hpBonus||0),0):0;
 if(!toolEnabled(g))return fieldHp+dynamic+energyHp+conditional+teamHp;
 return (card.tools||[]).reduce((sum,tool)=>{const plan=record(tool)?.mainPlan;
  if(plan?.mechanic==='HERO_CAPE')return sum+100;
  if(plan?.mechanic==='CONDITIONAL_MAX_HP'&&(!plan.basicOnly||record(card).facts.basic))return sum+plan.amount;
  if(plan?.mechanic==='TOOL_NAMED_TEAM_MAX_HP'&&record(card).name.startsWith(plan.team+'の'))return sum+plan.amount;
  return sum;
 },fieldHp+dynamic+energyHp+conditional+teamHp);
}
function basicEnergy(c){return c?.kind==='energy'&&!c.isSpecial&&basicTypes.includes(c.energyType);}
function energyUnits(mon){
 const out=[];
 for(const c of mon.energyCards||[]){
  const r=record(c),m=r?.mainPlan?.mechanic;
  if(m==='ROCKET_ENERGY'){if(record(mon)?.name.startsWith('ロケット団の'))out.push(['超','悪'],['超','悪']);}
  else if(m==='ENERGY_STAGE_RAINBOW'){
   const match=record(mon)?.facts.stage===r.mainPlan.stage;
   for(let i=0;i<(match?r.mainPlan.units:1);i++)out.push(match?[...basicTypes,'無色']:['無色']);
  }
  else if(m==='ENERGY_TYPED_PASSIVE'||m==='ENERGY_SELF_ATTACK_RECYCLE'||m==='ENERGY_ATTACK_EFFECT_GUARD'||m==='ENERGY_HAND_ATTACH_BASIC_BENCH')out.push([r.mainPlan.energyType]);
  else if(m==='ENERGY_LEGACY_PRIZE_REDUCTION')out.push([...basicTypes,'無色']);
  else if(m==='ATTACHED_ACTIVE_HIT'||m==='ENERGY_HAND_ATTACH_DRAW')out.push(['無色']);
  else if(m==='COLORLESS_MULTI_ENERGY')for(let i=0;i<r.mainPlan.units;i++)out.push(['無色']);
  else if(m==='IGNITION')for(let i=0;i<(record(mon)?.facts.stage>0?3:1);i++)out.push(['無色']);
  else if(basicEnergy(c)){out.push([c.energyType]);if(mon.referenceDoubleBasicEnergyTypes?.includes(c.energyType))out.push([c.energyType]);}
 }
 return out;
}
function pays(mon,cost){
 if(!Array.isArray(cost)||!cost.every(t=>[...basicTypes,'無色'].includes(t)))return false;
 const units=energyUnits(mon),typed=cost.filter(t=>t!=='無色');
 function match(i,pool){if(i===typed.length)return pool.length>=cost.length-typed.length;for(let j=0;j<pool.length;j++)if(pool[j].includes(typed[i])&&match(i+1,pool.filter((_,k)=>k!==j)))return true;return false;}
 return match(0,units);
}
function cost(g,mon,attack){
 const override=attack.plan?.costOverride;
 const eligible=override&&(override.condition==='damaged'?mon.damage>0:override.condition==='status'?Boolean(mon.statusCondition):false);
 const owner=inPlay(g).find(x=>x.card===mon)?.player;
 const other=owner?opponent(g,owner.id):null;
 const replacement=other&&enabledAbilities(g,mon).map(a=>a.plan).find(p=>p.mechanic==='PASSIVE_CONTEXT_COST_DISCOUNT'&&p.mode==='opponentDiscardNameContains'&&p.attackName===attack.name&&other.discard.some(c=>record(c)?.name.includes(p.name)));
 const c=[...(replacement?replacement.replacementCost:eligible?override.cost:attack.cost)];
 if(stadium(g)==='NIGHT_MINE'&&record(mon).facts.teraBenchProtection)c.push('無色');
 if(mon.referenceNextCostIncrease?.turn===g.turnNumber)c.push(...Array(mon.referenceNextCostIncrease.amount).fill('無色'));
 if(!owner)return c;
 const teraCost=enabledAbilities(g,mon).find(a=>a.plan.mechanic==='PASSIVE_TERA_NAMED_COST'&&a.plan.attackName===attack.name&&field(owner).some(c=>record(c)?.facts.teraBenchProtection===true));
 if(teraCost){c.splice(0,c.length,...teraCost.plan.cost);if(stadium(g)==='NIGHT_MINE'&&record(mon).facts.teraBenchProtection)c.push('無色');}
 let discount=0;
 if(toolEnabled(g)&&owner.prizes>other.prizes)for(const t of mon.tools||[]){
  const p=record(t)?.mainPlan;if(p?.mechanic==='TOOL_PRIZE_COST_DISCOUNT')discount+=p.amount;
 }
 if(toolEnabled(g))for(const t of mon.tools||[]){
  const p=record(t)?.mainPlan;if(p?.mechanic==='TOOL_TEAM_COST_BOOST'&&matchesNamedType(g,mon,p))discount+=p.discount;
 }
 for(const a of enabledAbilities(g,mon))if(a.plan.mechanic==='PASSIVE_NAMED_PRIZE_DISCOUNT'&&a.plan.attackName===attack.name)discount+=6-other.prizes;
 for(const a of enabledAbilities(g,mon))if(a.plan.mechanic==='PASSIVE_CONTEXT_COST_DISCOUNT'){
  const p=a.plan;
  if(p.mode==='discardName')discount+=owner.discard.filter(x=>record(x)?.name===p.name).length;
  else if(p.mode==='opponentBench')discount+=other.bench.length;
  else if(p.mode==='opponentHandExact'&&other.hand.length===p.count)discount+=c.length;
  else if(p.mode==='ownAllNames'&&p.names.every(name=>field(owner).some(x=>record(x)?.name===name)))discount+=c.length;
  else if(p.mode==='handCountsEqual'&&p.attackName===attack.name&&owner.hand.length===other.hand.length)discount+=attack.cost.filter(t=>t==='無色').length;
 }
 for(const holder of field(owner))for(const a of enabledAbilities(g,holder))if(a.plan.mechanic==='PASSIVE_NAMED_TEAM_COST'&&a.plan.attackName===attack.name)discount+=a.plan.amount;
 while(discount-->0){const i=c.indexOf('無色');if(i<0)break;c.splice(i,1);}
 if(toolEnabled(g)&&record(mon).facts.teraBenchProtection){
  const anyDiscount=(mon.tools||[]).reduce((sum,t)=>{const p=record(t)?.mainPlan;return sum+(p?.mechanic==='TOOL_TERA_ANY_COST_DISCOUNT'?p.amount:0);},0);
  // Choose a legal reduction using actual supplied units, not a fixed color.
  const count=Math.min(c.length,anyDiscount);
  if(count){
   const candidates=[];
   function choose(start,left,remove){if(!left){candidates.push(c.filter((_,i)=>!remove.includes(i)));return;}for(let i=start;i<=c.length-left;i++)choose(i+1,left-1,[...remove,i]);}
   choose(0,count,[]);
   return candidates.find(x=>pays(mon,x))||candidates[0];
  }
 }
 return c;
}
// Optional deterministic match-owned random stream. Persist referenceRngState
// with the game snapshot; do not consume the AI policy's random stream.
const publicAIPreviewGames=new WeakSet();
function referenceRandom(g){
 assert(!publicAIPreviewGames.has(g),'PRIVATE_RANDOM_DURING_AI_PREVIEW');
 if(g.referenceRngState===undefined)return Math.random();
 assert(Number.isInteger(g.referenceRngState)&&g.referenceRngState>=0&&g.referenceRngState<=0xffffffff,'INVALID_REFERENCE_RNG_STATE');
 g.referenceRngState=(Math.imul(g.referenceRngState,1664525)+1013904223)>>>0;
 return g.referenceRngState/4294967296;
}
function prizeLayout(p){
 const cards=p.prizeCards;
 assert(Array.isArray(cards)&&cards.length>0&&cards.length<=6&&p.prizes===cards.length,'PRIZE_LAYOUT_COUNT');
 const ids=cards.map(id),slots=p.prizeSlots??ids;
 assert(new Set(ids).size===ids.length&&ids.every(Boolean)&&Array.isArray(slots)&&slots.length<=6&&slots.filter(Boolean).length===ids.length&&new Set(slots.filter(Boolean)).size===ids.length&&slots.every(x=>x===null||ids.includes(x)),'PRIZE_LAYOUT_INVALID');
 return slots;
}
function prizePlacementOptions(p){return prizeLayout(p).flatMap((x,i)=>x?[{id:'prize-slot-'+i,name:'サイド '+(i+1),label:'サイド '+(i+1)}]:[]);}
function publicPrizeCard(c){
 const r=record(c);assert(r,'PRIZE_FACEUP_RECORD');
 return {name:r.name,officialCardId:r.officialCardId};
}
// Reconstruct public prize knowledge from physical receipts, not saved display fields.
function validateFaceUpPrizes(g,p){
 const expected=new Map(),present=new Map((p.prizeCards||[]).map(c=>[id(c),c]));
 for(const e of g.history){
  const d=e.details;
  if(!d||d.reference)continue;
  if(d.mechanic==='TRAINER_RESET_PRIZES'&&d.command==='ADD_STATE'&&e.player===p.id){expected.clear();continue;}
  if(!['TRAINER_PRIZE_HAND_SWAP','ATTACK_PRIZE_REVEAL_BONUS'].includes(d.mechanic)||d.prizeOwnerId!==p.id)continue;
  if(d.command==='REVEAL'&&d.zone==='prize'||d.command==='ADD_STATE'&&d.swapped===true){
   assert(typeof d.prizeInstanceId==='string'&&Number.isInteger(d.slot)&&d.slot>=0&&d.slot<6&&d.card&&typeof d.card.name==='string'&&typeof d.card.officialCardId==='string','INVALID_FACEUP_RECEIPT');
   if(d.swapped===true){assert(typeof d.previousPrizeInstanceId==='string'&&expected.has(d.previousPrizeInstanceId),'INVALID_FACEUP_SWAP_RECEIPT');expected.delete(d.previousPrizeInstanceId);}
   expected.set(d.prizeInstanceId,{slot:d.slot,card:d.card});
  }
 }
 for(const key of expected.keys())if(!present.has(key))expected.delete(key);
 const actual=p.referenceFaceUpPrizes;
 assert(actual===undefined||actual&&typeof actual==='object'&&!Array.isArray(actual),'INVALID_FACEUP_MAP');
 const keys=Object.keys(actual||{});
 assert(keys.length===expected.size&&keys.every(key=>expected.has(key)),'INVALID_FACEUP_KEYS');
 if(!expected.size)return;
 const slots=prizeLayout(p);
 for(const [key,value] of expected){
  const official=publicPrizeCard(present.get(key));
  assert(slots[value.slot]===key&&JSON.stringify(value.card)===JSON.stringify(official)&&JSON.stringify(actual[key])===JSON.stringify(official),'INVALID_FACEUP_CONTENT');
 }
}
function hiddenPrizeOptions(p){const slots=prizeLayout(p);return prizePlacementOptions(p).filter(c=>!p.referenceFaceUpPrizes?.[slots[Number(c.id.slice('prize-slot-'.length))]]);}
function blindPrizeHandOptions(p){return p.hand.map((_,i)=>({id:'hand-slot-'+i,name:'手札 '+(i+1)}));}
function pruneFaceUpPrizes(p){
 if(!p.referenceFaceUpPrizes)return;
 const present=new Set((p.prizeCards||[]).map(id));
 for(const k of Object.keys(p.referenceFaceUpPrizes))if(!present.has(k))delete p.referenceFaceUpPrizes[k];
 if(!Object.keys(p.referenceFaceUpPrizes).length)delete p.referenceFaceUpPrizes;
}
function prizeSwapChoice(g,actor,sourceId,prizeSlot,handId){
 const p=player(g,actor),o=opponent(g,actor),source=p.discard.find(c=>id(c)===sourceId),slots=prizeLayout(o);
 const prizeId=slots[prizeSlot],prize=o.prizeCards.find(c=>id(c)===prizeId),hand=o.hand.find(c=>id(c)===handId);
 assert(g.turnPlayer===actor&&g.status==='active'&&record(source)?.mainPlan?.mechanic==='TRAINER_PRIZE_HAND_SWAP'&&prize&&hand&&o.referenceFaceUpPrizes?.[prizeId],'PRIZE_SWAP_CHOICE_CHANGED');
 return {kind:'TRAINER_PRIZE_HAND_SWAP',playerId:actor,sourceId,prizeSlot,handId,prize:publicPrizeCard(prize),hand:publicPrizeCard(hand),options:['keep','swap']};
}
function inspectPrizeAndHand(g,actor,o,sourceId,prizeKeys,handKeys){
 const slots=prizeLayout(o),prizeOptions=hiddenPrizeOptions(o).map(id),handOptions=blindPrizeHandOptions(o).map(id);
 assert(prizeKeys.length===Math.min(1,prizeOptions.length)&&prizeKeys.every(k=>prizeOptions.includes(k))&&handKeys.length===Math.min(1,handOptions.length)&&handKeys.every(k=>handOptions.includes(k))&&(prizeKeys.length||handKeys.length),'PRIZE_HAND_SELECTION');
 const slot=prizeKeys.length?Number(prizeKeys[0].slice('prize-slot-'.length)):null;
 let prize=null,hand=null;
 if(slot!==null){
  prize=o.prizeCards.find(c=>id(c)===slots[slot]);o.prizeSlots=slots.slice();o.referenceFaceUpPrizes||={};o.referenceFaceUpPrizes[id(prize)]=publicPrizeCard(prize);
  event(g,actor,'REVEAL',{mechanic:'TRAINER_PRIZE_HAND_SWAP',sourceId,zone:'prize',slot,card:publicPrizeCard(prize),prizeOwnerId:o.id,prizeInstanceId:id(prize)});
 }
 if(handKeys.length){
  const hidden=o.hand.slice();for(let i=hidden.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[hidden[i],hidden[j]]=[hidden[j],hidden[i]];}
  hand=hidden[Number(handKeys[0].slice('hand-slot-'.length))];
  event(g,actor,'REVEAL',{mechanic:'TRAINER_PRIZE_HAND_SWAP',sourceId,zone:'hand',card:publicPrizeCard(hand),handId:id(hand),privateTo:actor});
 }
 if(prize&&hand){
  g.pendingReferenceChoice=prizeSwapChoice(g,actor,sourceId,slot,id(hand));
  event(g,actor,'ADD_STATE',{mechanic:'TRAINER_PRIZE_HAND_SWAP',sourceId,prizeSlot:slot,handId:id(hand),privateTo:actor});
 }
}
function finishPrizeSwap(g,actor,choice,value){
 const verified=prizeSwapChoice(g,actor,choice.sourceId,choice.prizeSlot,choice.handId);
 assert(JSON.stringify(verified)===JSON.stringify(choice)&&verified.options.includes(value),'PRIZE_SWAP_INVALID');
 const o=opponent(g,actor),slot=choice.prizeSlot,prizeId=o.prizeSlots[slot],pi=o.prizeCards.findIndex(c=>id(c)===prizeId),hi=o.hand.findIndex(c=>id(c)===choice.handId);
 if(value==='swap'){
  const prize=o.prizeCards[pi],hand=o.hand[hi];o.prizeCards[pi]=hand;o.hand[hi]=prize;o.prizeSlots[slot]=id(hand);
  delete o.referenceFaceUpPrizes[prizeId];o.referenceFaceUpPrizes[id(hand)]=publicPrizeCard(hand);
  event(g,actor,'ADD_STATE',{mechanic:'TRAINER_PRIZE_HAND_SWAP',slot,card:publicPrizeCard(hand),swapped:true,prizeOwnerId:o.id,prizeInstanceId:id(hand),previousPrizeInstanceId:prizeId});
 }
 delete g.pendingReferenceChoice;
}
function agreementChoice(g,actor,sourceId,stage='ask',firstSlot=null){
 const owner=player(g,actor),other=opponent(g,actor),source=owner.discard.find(c=>id(c)===sourceId);
 assert(record(source)?.mainPlan?.mechanic==='TRAINER_PRIZE_AGREEMENT'&&owner.turnLimits?.supporterUsed&&g.turnPlayer===actor&&g.status==='active','PRIZE_AGREEMENT_SOURCE');
 assert(!g.pendingPrizeSelection,'PRIZE_SELECTION_PENDING');
 const ownSlots=prizePlacementOptions(owner).map(id),otherSlots=prizePlacementOptions(other).map(id);
 assert(['ask','first','second'].includes(stage)&& (stage==='second'?ownSlots.includes(firstSlot):firstSlot===null),'PRIZE_AGREEMENT_STAGE');
 return {kind:'TRAINER_PRIZE_AGREEMENT',playerId:stage==='first'?actor:other.id,sourceActor:actor,sourceId,stage,firstSlot,options:stage==='ask'?['accept','decline']:stage==='first'?ownSlots:otherSlots};
}
function agreementTake(g,owner,other,firstSlot,secondSlot){
 const picks=[[owner,firstSlot],[other,secondSlot]].map(([p,key])=>{
  const slots=prizeLayout(p),options=prizePlacementOptions(p).map(id);
  assert(options.includes(key),'PRIZE_AGREEMENT_SLOT');
  const slot=Number(key.slice('prize-slot-'.length)),ident=slots[slot],index=p.prizeCards.findIndex(c=>id(c)===ident);
  assert(index>=0,'PRIZE_AGREEMENT_CARD');return {p,slots,slot,index};
 });
 for(const {p,slots,slot,index} of picks){
  p.prizeSlots=slots.slice();p.prizeSlots[slot]=null;
  const c=p.prizeCards.splice(index,1)[0];p.hand.push(c);p.prizes=p.prizeCards.length;
  event(g,p.id,'ADD_TO_HAND',{mechanic:'TRAINER_PRIZE_AGREEMENT',fromZone:'prize',count:1,slot,cardIds:[id(c)],privateTo:p.id});
 }
 if(owner.prizes===0||other.prizes===0){g.status='finished';g.winner=owner.prizes===0&&other.prizes===0?null:owner.prizes===0?owner.id:other.id;}
}
function resetPrizes(g,p,order){
 const slots=prizeLayout(p),options=prizePlacementOptions(p).map(id),count=options.length;
 assert(!g.pendingPrizeSelection&&Array.isArray(order)&&order.length===count&&new Set(order).size===count&&order.every(x=>options.includes(x)),'PRIZE_PLACEMENT_ORDER_INVALID');
 const returned=p.prizeCards.slice();
 for(let i=returned.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[returned[i],returned[j]]=[returned[j],returned[i]];}
 p.deck.push(...returned);
 p.prizeCards=p.deck.splice(0,count);
 p.prizeSlots=slots.map(()=>null);
 order.forEach((key,i)=>{p.prizeSlots[Number(key.slice('prize-slot-'.length))]=id(p.prizeCards[i]);});
 p.prizes=count;delete p.referenceFaceUpPrizes;
 event(g,p.id,'RETURN_TO_DECK',{mechanic:'TRAINER_RESET_PRIZES',fromZone:'prize',position:'bottom',count,faceDown:true});
 event(g,p.id,'ADD_STATE',{mechanic:'TRAINER_RESET_PRIZES',zone:'prize',count,faceDown:true});
}
function shuffle(g,p){
 if(g.referenceEffectPreview){event(g,p.id,'SHUFFLE_DECK');return;}
 for(let i=p.deck.length-1;i>0;i--){const n=referenceRandom(g);assert(n>=0&&n<1,'INVALID_RNG');const j=Math.floor(n*(i+1));[p.deck[i],p.deck[j]]=[p.deck[j],p.deck[i]];}
 event(g,p.id,'SHUFFLE_DECK');
}
function draw(g,p,n){const before=g.history.length;command(g,p.id,{command:'DRAW',amount:n});for(const e of g.history.slice(before))e.details.privateTo=p.id;}
function resetHand(g,p,n,bottomOnly=false){
 const cards=p.hand.splice(0);
 if(bottomOnly){for(let i=cards.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];}p.deck.push(...cards);}
 else {p.deck.push(...cards);shuffle(g,p);}
 event(g,p.id,'RETURN_TO_DECK',{cardIds:cards.map(id),count:cards.length,bottomOnly,privateTo:p.id});draw(g,p,typeof n==='function'?n():n);
}
function knockoutFieldSnapshot(g){
 return inPlay(g).map(({player:p,card:c})=>({playerId:p.id,instanceId:id(c),printInstanceId:id(current(c)),officialCardId:record(c)?.officialCardId}));
}
function annotateReferenceKnockouts(g,start,snapshot){
 for(const e of g.history.slice(start)){
  if(e.type!=='knockout'||!e.details||e.details.referenceKnockoutPrintId)continue;
  const d=e.details,ident=d.cardId??d.targetInstanceId;
  if(typeof ident!=='string'||!d.targetPlayerId)continue;
  const matches=snapshot.filter(x=>x.playerId===d.targetPlayerId&&(x.instanceId===ident||x.printInstanceId===ident));
  if(matches.length!==1||!matches[0].officialCardId)continue;
  const match=matches[0];
  // A qualifying knockout must actually remove the field instance.
  if(field(player(g,match.playerId)).some(c=>id(c)===match.instanceId))continue;
  d.referenceKnockoutPrintId=match.officialCardId;
  d.referenceKnockoutInstanceId=match.instanceId;
 }
}
function trainerPrizeCondition(p,o,plan){
 return (plan.opponentPrizes===undefined||o.prizes===plan.opponentPrizes)&&(!plan.requiredNames||plan.requiredNames.every(name=>field(p).some(c=>record(c)?.name===name)));
}
function trainerPrizeAttacker(r,state){
 return !!r&&r.category==='pokemon'&&(state.scope==='tera'?r.facts.teraBenchProtection===true:state.scope==='namedTeam'&&r.name.startsWith(state.teamPrefix));
}
const declaredPrizeEffects=new WeakMap();
function noteTrainerPrizeDamage(g,actor,mon,beforeDamage,value,wasActive,attackerRecord){
 if(g.referencePrizeBonusAttackActor!==actor||!wasActive||value<=0||beforeDamage>=mon.hp||mon.damage<mon.hp)return;
 const attacker=player(g,actor).active,state=player(g,actor).referenceAttackPrizeBonus;
 const trainer=state?.turn===g.turnNumber&&trainerPrizeAttacker(attackerRecord,state)?state:null;
 const plan=declaredPrizeEffects.get(g),intrinsic=(plan?.mechanic==='ATTACK_EXTRA_PRIZE'?plan.amount:0)+enabledAbilities(g,attacker)
  .filter(a=>a.plan.mechanic==='PASSIVE_ATTACK_PRIZE_BONUS'&&(!a.plan.basicOnly||record(mon).facts.basic))
  .reduce((sum,a)=>sum+a.plan.amount,0);
 if(!trainer&&!intrinsic)return;
 g.referencePrizeBonusCandidate={actor,turn:g.turnNumber,targetId:id(mon),amount:(trainer?.amount||0)+intrinsic,sourceOfficialCardId:trainer?.sourceOfficialCardId||attackerRecord.officialCardId,...(intrinsic?{intrinsic,trainerAmount:trainer?.amount||0}:{})};
}
// The normal knockout path keeps the original printed prize count (1..3).
// Only additional physical prize cards are allocated here.
function awardTrainerPrizeBonus(g,actor){
 const candidate=g.referencePrizeBonusCandidate;
 if(!candidate||candidate.actor!==actor||candidate.turn!==g.turnNumber||g.referenceAttackTurnPending!==actor)return;
 delete g.referencePrizeBonusCandidate;
 const p=player(g,actor),target=field(opponent(g,actor)).find(c=>id(c)===candidate.targetId),state=p.referenceAttackPrizeBonus;
 if(!target||target.damage<target.hp||handCountPrizeDenial(g,opponent(g,actor),target))return;
 const trainerAmount=candidate.trainerAmount??candidate.amount;
 if(trainerAmount&&(!state||state.turn!==g.turnNumber||trainerAmount!==state.amount||state.sourceOfficialCardId!==candidate.sourceOfficialCardId))return;
 if(!trainerAmount&&candidate.sourceOfficialCardId!==record(p.active)?.officialCardId)return;
 const base=target.prizeCount??1,pending=g.pendingPrizeSelection;
 assert(Number.isInteger(base)&&base>=0&&base<=3,'TRAINER_PRIZE_BASE_INVALID');
 assert(Array.isArray(p.prizeCards)&&p.prizes===p.prizeCards.length,'TRAINER_PRIZE_PHYSICAL_REQUIRED');
 const ownPending=(pending?.playerId===actor?pending.count:0)+(g.pendingPrizeSelectionQueue?.find(q=>q.playerId===actor)?.count||0);
 const count=Math.min(candidate.amount,Math.max(0,p.prizeCards.length-ownPending-base));
 if(!count)return;
 const ids=takeReferencePrizes(g,p,count);
 event(g,actor,'ADD_STATE',{mechanic:candidate.intrinsic?'ATTACK_EXTRA_PRIZE':'TRAINER_ATTACK_PRIZE_BONUS',targetInstanceId:candidate.targetId,sourceOfficialCardId:candidate.sourceOfficialCardId,extraPrizes:count,cardIds:ids,privateTo:actor});
}
function handCountPrizeDenial(g,defender,mon){
 return enabledAbilities(g,mon).find(a=>a.plan.mechanic==='PASSIVE_ATTACK_PRIZE_REDUCTION'&&a.plan.denyAll&&Number.isInteger(a.plan.requiredHandCount)&&defender.hand.length===a.plan.requiredHandCount);
}
function activeKnockoutPrizeBonus(g,defender,recipient,knockedOut){
 const denial=handCountPrizeDenial(g,defender,knockedOut);
 if(denial){
  const amount=knockedOut.prizeCount??1;
  event(g,defender.id,'ADD_STATE',{mechanic:denial.plan.mechanic,targetInstanceId:id(knockedOut),sourceOfficialCardId:record(knockedOut).officialCardId,amount});
  return -amount;
 }
 const mark=knockedOut.referenceDelayedPrizeBonus,extra=mark?.turn===g.turnNumber&&mark.actor===recipient.id&&g.turnPlayer===recipient.id?mark.amount:0;
 if(defender.active!==knockedOut)return extra;
 // Check the ability while the defeated Active still occupies its position.
 // A continuous suppression effect can prevent the ability from triggering.
 for(const holder of field(recipient)){
  const ability=enabledAbilities(g,holder).find(a=>a.plan.mechanic==='PASSIVE_ACTIVE_KNOCKOUT_COIN_PRIZE');
  if(!ability)continue;
  const heads=coin(g,recipient.id,{mechanic:ability.plan.mechanic,sourceInstanceId:id(holder),
   sourceOfficialCardId:record(holder).officialCardId,targetInstanceId:id(knockedOut)});
  return extra+(heads?ability.plan.amount:0);
 }
 return extra;
}
function takeReferencePrizes(g,p,count){
 const actor=p.id;
 const ids=[];
 if(g.manualPrizeSelection&&(actor==='you'||g.onlineSeatSymmetric)){
  p.prizeSlots||=p.prizeCards.map(id);g.pendingPrizeSelection||={playerId:actor,count:0};
  if(g.pendingPrizeSelection.playerId===actor)g.pendingPrizeSelection.count+=count;
  else{g.pendingPrizeSelectionQueue||=[];let queued=g.pendingPrizeSelectionQueue.find(q=>q.playerId===actor);if(!queued){queued={playerId:actor,count:0};g.pendingPrizeSelectionQueue.push(queued);}queued.count+=count;}
 }else{
  for(let i=0;i<count;i++){
   const c=p.prizeCards.shift();ids.push(id(c));p.hand.push(c);
   if(p.prizeSlots){const j=p.prizeSlots.indexOf(id(c));assert(j>=0,'TRAINER_PRIZE_SLOT_MISSING');p.prizeSlots[j]=null;}
  }
  p.prizes=p.prizeCards.length;
 }
 return ids;
}
function referenceCoreStep(g,actor,method){
 if(method==='resolveKnockouts')awardTrainerPrizeBonus(g,actor);
 const snapshot=knockoutFieldSnapshot(g),start=g.history.length;
 const returns=method==='resolveKnockouts'?inPlay(g).flatMap(({player:owner,card:mon})=>{
  if(owner.id===actor||mon.damage<mon.hp)return [];
  const proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===owner.id&&h.details?.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON'&&h.details.knockoutCause===true&&h.details.attackActor===actor&&h.details.targetInstanceId===id(mon)&&h.details.printInstanceId===id(current(mon))&&h.details.sourceOfficialCardId===record(mon).officialCardId);
  if(!proof||!enabledAbilities(g,mon).some(a=>a.effectId===proof.details.effectId&&a.plan.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON'))return [];
  return [{owner,ids:[...(mon.evolutionCards||[]),mon].map(id),effectId:proof.details.effectId,sourceOfficialCardId:proof.details.sourceOfficialCardId}];
 }):[];
 const result=functions().Core[method](g,actor);
 annotateReferenceKnockouts(g,start,snapshot);
 for(const row of returns){
  const moved=row.ids.map(ident=>row.owner.discard.find(c=>id(c)===ident));
  assert(moved.every(c=>c&&c.kind==='pokemon')&&new Set(row.ids).size===row.ids.length,'KO_RETURN_STACK_MISSING');
  for(const c of moved)row.owner.hand.push(row.owner.discard.splice(row.owner.discard.indexOf(c),1)[0]);
  event(g,row.owner.id,'ADD_TO_HAND',{mechanic:'PASSIVE_ATTACK_KO_RETURN_POKEMON',effectId:row.effectId,sourceOfficialCardId:row.sourceOfficialCardId,cardIds:row.ids,fromZone:'knockout'});
 }
 return result;
}
const simultaneousKnockoutResolution=new WeakSet();
function knockoutBatchDeferred(g){return simultaneousKnockoutResolution.has(g);}
function finishSimultaneousKnockouts(g){
 if(g.pendingPrizeSelection)return;
 const scores=g.players.map(side=>Number(side.prizes===0)+Number(field(opponent(g,side.id)).length===0));
 if(scores.some(Boolean)){
  g.status='finished';
  g.winner=scores[0]===scores[1]?null:g.players[scores[0]>scores[1]?0:1].id;
  delete g.pendingReferenceChoice;
  delete g.referenceSimultaneousKnockout;
  return;
 }
 g.status='active';
 g.winner=null;
 for(const side of [opponent(g,g.turnPlayer),player(g,g.turnPlayer)]){
  if(side.active)continue;
  if(side.bench.length===1)promoteReferenceBench(g,side,0);
  else{
   g.pendingReferenceChoice={kind:'PROMOTE',playerId:side.id,options:side.bench.map(id)};
   return;
  }
 }
 delete g.referenceSimultaneousKnockout;
}
function resolveAbilityKnockouts(g,actor,plan){
 const simultaneous=plan.selfKnockout&&g.players.every(side=>field(side).some(mon=>mon.damage>=mon.hp));
 if(!simultaneous)return referenceCoreStep(g,actor,'resolveKnockouts');
 simultaneousKnockoutResolution.add(g);
 try{referenceCoreStep(g,actor,'resolveKnockouts');}
 finally{simultaneousKnockoutResolution.delete(g);}
 g.referenceSimultaneousKnockout=true;
 finishSimultaneousKnockouts(g);
}
function typedKnockoutRecord(r,type){
 return r?.category==='pokemon'&&(type==='rocket'?r.name.startsWith('ロケット団の'):type==='mega'&&r.facts.rulePokemon===true&&r.facts.prizeCount===3&&r.name.startsWith('メガ')&&r.name.endsWith('ex'));
}
// Checkup belongs to neither player's turn even though the turn counter has
// not advanced yet. Legacy saves did not annotate knockout phase; their
// public Checkup effect receipts still establish the same history boundary.
function previousOpponentTurnKnockouts(g,actor){
 const turn=g.turnNumber-1,result=[];
 let inCheckup=false;
 for(const e of g.history){
  if(e.turnNumber!==turn)continue;
  const d=e.details;
  if(e.type==='effect_command'&&(d?.command==='CHECKUP_COIN_FLIP'||['POKEMON_CHECKUP_POISON','POKEMON_CHECKUP_BURN','PASSIVE_CHECKUP_COUNTERS'].includes(d?.mechanic)))inCheckup=true;
  if(e.type==='knockout'&&d?.knockoutPhase==='pokemon_checkup')inCheckup=true;
  if(!inCheckup&&e.type==='knockout'&&d?.targetPlayerId===actor)result.push(e);
 }
 return result;
}
function wasTypedKnockout(g,actor,type){
 return previousOpponentTurnKnockouts(g,actor).some(e=>typeof e.details.referenceKnockoutInstanceId==='string'&&typedKnockoutRecord(records.get(String(e.details.referenceKnockoutPrintId)),type));
}

// Require the actual knockout, not merely damage, a counter effect, or a
// knockout during Pokemon Checkup. A lethal damage receipt is emitted only
// by damage() after survival effects and before real knockout resolution.
function wasAttackDamageKnockout(g,actor,opponentId,team){
 const turn=g.turnNumber-1;
 for(const [i,ko] of g.history.entries()){
  if(ko.turnNumber!==turn||ko.type!=='knockout'||ko.details?.targetPlayerId!==actor)continue;
  const target=ko.details.referenceKnockoutInstanceId;
  if(typeof target!=='string'||!ko.details.referenceKnockoutPrintId)continue;
  const previous=g.history.slice(0,i).filter(e=>e.turnNumber===turn&&e.details?.targetInstanceId===target);
  const lethal=previous.findLast(e=>e.details?.mechanic==='ATTACK_DAMAGE_KO_CAUSE');
  if(!lethal||lethal.player!==opponentId||lethal.details.targetPlayerId!==actor||lethal.details.officialCardId!==ko.details.referenceKnockoutPrintId)continue;
  if(previous.slice(previous.lastIndexOf(lethal)+1).some(e=>e.details?.command==='HEAL'&&e.details.amount>0))continue;
  const print=records.get(String(ko.details.referenceKnockoutPrintId));
  if(print?.category==='pokemon'&&(!team||print.name.startsWith(team+'の')))return true;
 }
 return false;
}
function wasKnockedOut(g,actor){return previousOpponentTurnKnockouts(g,actor).length>0;}
function enabledAbilities(g,card){return record(card)?.abilities.filter(a=>connected(a.plan)&&abilityEnabled(g,card,a))||[];}
 // A continuous type ability is field-only. All callers use the current state,
 // not a cached card.types value that can survive movement or suppression.
 function effectiveTypes(g,card){
  const printed=record(card)?.facts.types||[],owner=inPlay(g).find(x=>x.card===card)?.player;
  if(!card||!owner)return printed;
  const intrinsic=c=>{
   const base=record(c)?.facts.types||[];
   const plan=enabledAbilities(g,c).map(a=>a.plan).find(p=>p.mechanic==='PASSIVE_FIELD_DUAL_TYPE'&&(!p.requiresTool||(c.tools||[]).some(t=>String(record(t)?.name||'').normalize('NFKC').replace(/\s+/g,'')===p.requiresTool.normalize('NFKC').replace(/\s+/g,''))));
   return plan?[...plan.types]:[...base];
  };
  const own=intrinsic(card);
  if(!enabledAbilities(g,card).some(a=>a.plan.mechanic==='PASSIVE_SYNC_TYPES'))return own;
  return [...new Set([...own,...owner.bench.flatMap(intrinsic)])];
 }
function used(p,card,a){return !!p.turnLimits?.abilityUses?.[id(card)+':'+a.effectId]||!!p.turnLimits?.referenceSwapAbilityNames?.[id(card)]?.includes(a.name);}
function mark(p,card,a){p.turnLimits||={};p.turnLimits.abilityUses||={};p.turnLimits.abilityUses[id(card)+':'+a.effectId]=true;}
function unconnectedAutomatic(g){
 for(const {card} of inPlay(g))for(const a of record(card)?.abilities||[])if(!a.plan&&/いるかぎり|ダメージを受けたとき/.test(a.text)&&abilityEnabled(g,card,a))return blocked(card,a,'UNCONNECTED_AUTOMATIC_ABILITY');
 return null;
}
function opponentRetreatIncrease(g,p){
 if(!p.active)return 0;
 return field(opponent(g,p.id)).flatMap(c=>enabledAbilities(g,c)).filter(a=>a.plan.mechanic==='PASSIVE_OPPONENT_RETREAT_INCREASE'&&(!a.plan.evolvedOnly||record(p.active).facts.stage>0)).reduce((sum,a)=>sum+a.plan.amount,0);
}
function conditionalRetreat(g,p,c){
 const own=enabledAbilities(g,c).some(a=>a.plan.mechanic==='PASSIVE_CONDITIONAL_RETREAT'&&a.plan.mode==='opponentEx');
 const free=own&&field(opponent(g,p.id)).some(x=>record(x).name.endsWith('ex'));
 const reduction=c===p.active?p.bench.flatMap(x=>enabledAbilities(g,x)).filter(a=>a.plan.mechanic==='PASSIVE_CONDITIONAL_RETREAT'&&a.plan.mode==='benchAura').reduce((sum,a)=>sum+a.plan.amount,0):0;
 return Math.max(0,(free?0:c.retreatCost)-reduction);
}
// Capacity is non-stacking and evaluated from the live board.
function toolCapacity(g,card){
 const side=find(g,id(card))?.player;
 return side&&record(card)?.name.includes('ロトム')&&field(side).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='PASSIVE_ROTOM_TOOL_CAP'))?2:1;
}
function excessToolTarget(g){
 const sides=[...g.players].sort((a,b)=>Number(b.id===g.turnPlayer)-Number(a.id===g.turnPlayer));
 for(const side of sides)for(const c of field(side))if((c.tools||[]).length>toolCapacity(g,c))return {side,card:c};
 return null;
}
function queueExcessToolChoice(g){
 if(g.status==='finished'||g.pendingReferenceChoice||g.pendingPrizeSelection)return false;
 const excess=excessToolTarget(g);if(!excess)return false;
 g.pendingReferenceChoice={kind:'ROTOM_EXCESS_TOOL',playerId:excess.side.id,targetInstanceId:id(excess.card),options:excess.card.tools.map(id)};
 return true;
}
function refresh(g){
 if(!g.referenceEffectValidation)return;
 // The retreat-cost stage sequence, kept inside refresh() so the cost
 // derivation lives in exactly one place. Candidate generation and legality
 // validation reach it by refreshing a probe copy (effectiveRetreatCost).
 // Stages never read another card's retreatCost, so folding them per card
 // is equivalent.
 function retreatCostAfterAuras(g,p,c,start,skyline,freeTypes){
  let cost=start;
  if(!(c.energyCards||[]).length&&enabledAbilities(g,c).some(a=>a.plan.mechanic==='PASSIVE_EMPTY_ENERGY_RETREAT'))cost=0;
  if(energyUnits(c).some(unit=>unit.some(type=>freeTypes.has(type))))cost=0;
  if(c.referenceNextCostIncrease?.turn===g.turnNumber)cost+=c.referenceNextCostIncrease.amount;
  const saved=c.retreatCost;c.retreatCost=cost;cost=conditionalRetreat(g,p,c);c.retreatCost=saved;
  if(c===p.active)cost+=opponentRetreatIncrease(g,p);
  if(c===p.active&&toolEnabled(g))cost+=g.players.flatMap(side=>side.active?.tools||[]).reduce((sum,t)=>{const plan=record(t)?.mainPlan;return sum+(plan?.mechanic==='TOOL_BOTH_ACTIVE_RETREAT_INCREASE'?plan.amount:0);},0);
  if(toolEnabled(g)){
   const discount=(c.tools||[]).reduce((total,tool)=>{
    const plan=record(tool)?.mainPlan;
    return total+(plan?.mechanic==='TOOL_RETREAT_DISCOUNT_TWO'?plan.amount:plan?.mechanic==='TOOL_LOW_HP_RETREAT_DISCOUNT'?(c.hp-c.damage<=plan.threshold?cost:plan.amount):0);
   },0);
   cost=Math.max(0,cost-discount);
  }
  const stadiumPlan=record(g.stadium)?.mainPlan;
  if(stadiumPlan?.mechanic==='STADIUM_FILTERED_RETREAT'&&matchesNamedType(g,c,stadiumPlan))cost=stadiumPlan.free?0:Math.max(0,cost-stadiumPlan.amount);
  if(typedEnergyEffects(g,c,'retreat').length)cost=0;
  if(skyline&&record(c).facts.basic)cost=0;
  return cost;
 }
 if(stadium(g)==='STADIUM_ZERO_AREA')g.referenceZeroOwner=g.stadiumOwner;
 // Derive the non-stacking aura for the complete field before computing any
 // energy-dependent HP, attack or retreat modifier. Never double special Energy.
 for(const side of g.players){
  const types=[...new Set(field(side).flatMap(c=>enabledAbilities(g,c).filter(a=>a.plan.mechanic==='PASSIVE_BASIC_ENERGY_MULTIPLIER').map(a=>a.plan.energyType)))];
  for(const c of field(side)){if(types.length)c.referenceDoubleBasicEnergyTypes=types;else delete c.referenceDoubleBasicEnergyTypes;}
 }
 for(const {card} of inPlay(g)){
  const r=record(card);assert(r,'REFERENCE_MISSING_IN_PLAY');
  card.hp=r.facts.hp+maxHpBonus(g,card);card.prizeCount=r.facts.prizeCount;
  card.types=[...effectiveTypes(g,card)];
  card.retreatCost=r.facts.retreatCost;
  if(fossilInPlay(card))clearSpecialConditions(card);
 }
 for(const p of g.players){
  const skyline=field(p).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='SKYLINE'));
  const freeTypes=new Set(field(p).flatMap(c=>enabledAbilities(g,c).filter(a=>a.plan.mechanic==='PASSIVE_TYPED_TEAM_RETREAT').map(a=>a.plan.energyType)));
  // Continuous retreat modifiers are recomputed after each action.
  for(const c of field(p))c.retreatCost=retreatCostAfterAuras(g,p,c,c.retreatCost,skyline,freeTypes);
  for(const c of field(p)){
   for(const e of [...(c.energyCards||[])])if(record(e)?.mainPlan?.mechanic==='ROCKET_ENERGY'&&!record(c).name.startsWith('ロケット団の')){
    c.energyCards.splice(c.energyCards.indexOf(e),1);p.discard.push(e);event(g,p.id,'DISCARD',{cardIds:[id(e)]});
   }
   c.energies=energyUnits(c).map(unit=>unit[0]);
   if(statusGuard(g,c)&&c.statusCondition){const previous=c.statusCondition,previousConditions=specialConditions(c);clearSpecialConditions(c);event(g,p.id,'STATUS_CONDITION',{targetInstanceId:id(c),previous,previousConditions,cleared:true});}
  }
 }
}
function reduced(card){if(card?.referenceFossilBase)return copy(card.referenceFossilBase);const out=copy(card);if(out.evolutionCards?.length){const base=out.validationBase;assert(base,'EVOLUTION_BASE_METADATA_MISSING');Object.assign(out,copy(base));}for(const k of ['damage','energies','energyCards','tools','evolutionCards','statusCondition','statusConditionInfo','referenceExtraStatuses','referencePoisonCounters','referenceExAttackProtection','referenceProtection','referenceBasicDamageProtection','referenceNextCoinGate','referenceNextHitRetaliation','referenceCannotAttackTurn','referenceNamedAttackLock','referenceTemporaryWeakness','referenceNextNamedDamageSet','referenceNamedNextDamageBoost','referenceCannotRetreatTurn','referenceDamageReduction','referenceIncomingDamageBoost','referenceOutgoingDamagePenalty','referenceAttackLockUntilSwitch','enteredTurn','evolvedTurn','entryWindow','referenceEvolutionWindow','referenceActiveEntryWindow','referenceActiveEntryTurn','referenceDelayedEndTurn','referenceHandEnergyLockTurn','referenceHandEnergyTrap','referenceDelayedPrizeBonus','referenceHandEnergyEndTurn','referenceNextCostIncrease','referenceFutureTeamGuard','referenceNoWeaknessTurn','referenceDoubleBasicEnergyTypes','validationBase'])delete out[k];const print=record(out);if(print?.category==='pokemon')out.types=[...print.facts.types];return out;}
function returnStack(g,p,mon,zone){
 if(zone==='hand'&&fieldHandReturnBlocked(g,p)){event(g,p.id,'ADD_STATE',{mechanic:'PASSIVE_OPPONENT_RETURN_LOCK',targetInstanceId:id(mon),prevented:true});return false;}
 const stack=[reduced(mon),...(mon.evolutionCards||[]).map(reduced),...(mon.energyCards||[]),...(mon.tools||[])];
 if(p.active===mon)p.active=null;else p.bench.splice(p.bench.indexOf(mon),1);
 p[zone].push(...stack);event(g,p.id,zone==='hand'?'RETURN_TO_HAND':zone==='discard'?'DISCARD':'RETURN_TO_DECK',{cardIds:stack.map(id),...(zone==='discard'?{fromZone:'field',sourceInstanceId:id(mon)}:{})});
 if(!p.active&&p.bench.length===1)promoteReferenceBench(g,p,0);
 if(!p.active&&!p.bench.length){g.status='finished';g.winner=opponent(g,p.id).id;}
 if(!p.active&&p.bench.length>1)g.pendingReferenceChoice={kind:'PROMOTE',playerId:p.id,options:p.bench.map(id)};
}
function promoteReferenceBench(g,p,index){
 p.active=p.bench.splice(index,1)[0];
 // Record a real bench-to-Active transition on the same turn it happens.
 if(record(p.active).attacks.some(attack=>attack.plan?.predicate==='becameActive'))
  event(g,p.id,'SWITCH',{activeInstanceId:id(p.active)});
}
function clearActiveEffects(c){if(!c)return;clearSpecialConditions(c);delete c.referenceProtection;delete c.referenceBasicDamageProtection;delete c.referenceNextCoinGate;delete c.referenceNextHitRetaliation;delete c.referenceCannotAttackTurn;delete c.referenceNamedAttackLock;delete c.referenceTemporaryWeakness;delete c.referenceNextNamedDamageSet;delete c.referenceNamedNextDamageBoost;delete c.referenceCannotRetreatTurn;delete c.referenceDamageReduction;delete c.referenceIncomingDamageBoost;delete c.referenceOutgoingDamagePenalty;delete c.referenceAttackLockUntilSwitch;delete c.referenceDelayedEndTurn;delete c.referenceHandEnergyLockTurn;delete c.referenceHandEnergyTrap;delete c.referenceDelayedPrizeBonus;delete c.referenceHandEnergyEndTurn;delete c.referenceNextCostIncrease;delete c.referenceFutureTeamGuard;delete c.referenceNoWeaknessTurn;delete c.referenceEvolutionWindow;}
function switchMon(g,p,target){
 const index=p.bench.findIndex(c=>id(c)===target);
 assert(p.active&&index>=0,'INVALID_BENCH_CHOICE');
 const outgoing=p.active;
 clearActiveEffects(outgoing);
 [p.active,p.bench[index]]=[p.bench[index],outgoing];
 event(g,p.id,'SWITCH',{activeInstanceId:id(p.active)});
 if(g.turnPlayer!==p.id)return false;
 const owner=opponent(g,p.id);
 let damageCounters=false;
 for(const holder of field(owner))for(const ability of enabledAbilities(g,holder)){
  const plan=ability.plan;
  if(plan.mechanic!=='PASSIVE_OPPONENT_SWITCH_REACTION'||plan.activeOnly&&owner.active!==holder)continue;
  if(plan.amount){
   counters(g,owner.id,outgoing,plan.amount);
   damageCounters=true;
  }else if(!opponentPokemonEffectBlocked(g,owner.id,p.active)){
   applySpecialStatus(g,owner.id,p.active,plan.status||'CONFUSED');
  }
 }
 return damageCounters;
}
function scopedAttackBoost(g,p,o,source){
 return (p.referenceScopedAttackBoosts||[]).filter(x=>x.turn===g.turnNumber&&(x.scope==='nonRule'?!record(source).facts.rulePokemon:x.scope==='mega'&&isMegaEvolutionEx(source))).reduce((n,x)=>n+(x.unit?x.unit*Math.max(0,6-o.prizes):x.amount),0);
}
function conditionalDamagePrevented(state,turn,attackerFacts,amount){
 return state?.turn===turn&&(state.evolvedOnly===true&&state.reduction===undefined&&attackerFacts.stage>0||Number.isInteger(state.threshold)&&amount<=state.threshold);
}
function exAttackProtected(g,actor,mon){
 const state=mon?.referenceExAttackProtection,attacker=player(g,actor).active;
 if(!state||state.opponentTurn!==g.turnNumber||!attacker||!field(opponent(g,actor)).includes(mon))return false;
 const r=record(attacker);return !!r&&r.category==='pokemon'&&r.facts.rulePokemon===true&&r.name.endsWith('ex');
}
function protectFromExAttack(g,actor,mon){
 assert(opponent(g,actor).prizes<=2&&field(player(g,actor)).includes(mon),'EX_ATTACK_PROTECTION_TARGET');
 mon.referenceExAttackProtection={opponentTurn:g.turnNumber+1};
 event(g,actor,'ADD_STATE',{mechanic:'TRAINER_EX_ATTACK_PROTECTION',targetInstanceId:id(mon),opponentTurn:g.turnNumber+1});
}
function futureTeamGuard(g,actor,mon){const own=player(g,actor),other=opponent(g,actor);return field(other).includes(mon)&&other.active?.referenceFutureTeamGuard?.turn===g.turnNumber&&hasPrism(record(mon),'future')&&record(own.active)?.name.endsWith('ex');}
function weaknessMultiplier(g,mon){
 const owner=find(g,id(mon))?.player;
 if(owner?.active!==mon)return 2;
 for(const side of g.players)for(const holder of field(side))for(const a of enabledAbilities(g,holder)){
  if(a.plan.mechanic==='PASSIVE_WEAKNESS_MULTIPLIER'&&field(side).some(c=>record(c)?.name===a.plan.partnerName))return a.plan.multiplier;
 }
 return 2;
}
function damages(g,actor,mon,amount,{bench=false,ignore=false,skipWeakness=false,skipResistance=false}={}){
 const own=player(g,actor),other=opponent(g,actor),source=own.active;
 if(amount===0)return 0;
 if(!bench&&other.active===mon)amount+=scopedAttackBoost(g,own,other,source);
 if(bench&&attackEffectActors.get(g)===actor&&other.bench.includes(mon)){
  const seen=new Set();
  for(const holder of field(own))for(const a of enabledAbilities(g,holder)){
   const p=a.plan;
   if(p.mechanic!=='PASSIVE_BENCH_ATTACK_BOOST'||!effectiveTypes(g,source).includes(p.type)||seen.has(a.name))continue;
   seen.add(a.name);amount+=p.amount;
  }
 }
 if(!bench&&other.active===mon&&source.referenceNamedNextDamageBoost?.turn===g.turnNumber&&source.referenceNamedNextDamageBoost.attackName===null)amount+=source.referenceNamedNextDamageBoost.amount;
 // Supporter bonus applies only to attack damage dealt to the opponent's Active Pokemon ex.
 // Add it BEFORE weakness/resistance and special-energy penalties, and expire by turn number.
 if(!bench&&find(g,id(mon))?.player.id===other.id&&record(mon)?.name.endsWith('ex')&&own.referenceExDamageBoost?.turn===g.turnNumber)amount+=own.referenceExDamageBoost.amount;
 if(!bench&&find(g,id(mon))?.player.id===other.id){
  const isEx=record(mon).name.endsWith('ex');
  if(other.active===mon&&toolEnabled(g))for(const t of source.tools||[]){
   const plan=record(t)?.mainPlan;
   if(isEx&&plan?.mechanic==='TOOL_EX_ATTACK_BOOST'&&(!plan.nonRuleOnly||!record(source).facts.rulePokemon))amount+=plan.amount;
   if(plan?.mechanic==='TOOL_STATUS_ATTACK_BOOST'&&hasSpecialCondition(source,plan.holderStatus))amount+=plan.amount;
   if(plan?.mechanic==='TOOL_TEAM_COST_BOOST'&&matchesNamedType(g,source,plan))amount+=plan.amount;
   if(isEx&&plan?.mechanic==='TOOL_NAMED_EX_BOOST'&&matchesNamedType(g,source,plan))amount+=plan.amount;
  }
  if(own.referenceExVDamageBoost?.turn===g.turnNumber&&(isEx||/V(?:MAX|STAR|-UNION)?$/.test(record(mon).name)))amount+=own.referenceExVDamageBoost.amount;
 }
 if(!bench&&find(g,id(mon))?.player.id===other.id)amount+=(own.referenceTypedDamageBoosts||[]).filter(boost=>boost.turn===g.turnNumber&&effectiveTypes(g,source).includes(boost.type)).reduce((sum,boost)=>sum+boost.amount,0);
 if(!bench&&other.active===mon){
  amount+=conditionalDamageBonus(g,own,source,mon);
  amount+=typedEnergyEffects(g,source,'boost').reduce((sum,p)=>sum+p.amount,0);
  const stadiumPlan=record(g.stadium)?.mainPlan;
  if(stadiumPlan?.mechanic==='STADIUM_TEAM_BOOST'&&matchesNamedType(g,source,stadiumPlan))amount+=stadiumPlan.amount;
  const attacker=record(source),defender=record(mon),nonStack=new Set();
  for(const holder of field(own))for(const a of enabledAbilities(g,holder)){
   const p=a.plan;if(p.mechanic!=='PASSIVE_TEAM_ATTACK_BOOST')continue;
   if(p.team&&!attacker.name.startsWith(p.team+'の'))continue;
   if(p.prism&&(!hasPrism(attacker,p.prism)||attacker.name===p.excludeName))continue;
   if(p.types.length&&!p.types.some(t=>effectiveTypes(g,source).includes(t)))continue;
   if(p.evolvedSource&&attacker.facts.stage===0||p.evolvedTarget&&defender.facts.stage===0)continue;
   if(p.nonStack&&nonStack.has(a.name))continue;
   if(p.nonStack)nonStack.add(a.name);
   amount+=p.amount;
  }
 }
 const energyPenalty=(source.energyCards||[]).reduce((sum,c)=>sum+(record(c)?.mainPlan?.mechanic==='COLORLESS_MULTI_ENERGY'?record(c).mainPlan.damagePenalty:0),0);
 const outgoing=source.referenceOutgoingDamagePenalty;
 const penalty=energyPenalty+(outgoing?.turn===g.turnNumber?outgoing.amount:0);
 if(find(g,id(mon))?.player.id!==actor)amount=Math.max(0,amount-penalty-opposingAttackReduction(g,other,source));
 if(!ignore){
  if(futureTeamGuard(g,actor,mon))return 0;
  if(attackEffectActors.get(g)===actor&&find(g,id(mon))?.player.id===other.id&&enabledAbilities(g,mon).some(a=>a.plan.damage&&matchesOpponentImmunity(a.plan,source,true)))return 0;
  if(neutralCenterDamageGuard(g,actor,source,mon)||attackEffectActors.get(g)===actor&&teamAttackProtected(g,actor,mon,true))return 0;
  if(bench&&benchDamagePrevention(g,actor,mon))return 0;
  if(mon.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,mon))return 0;
  if(find(g,id(mon))?.player.id===other.id&&enabledAbilities(g,mon).some(a=>a.plan.mechanic==='PASSIVE_TYPED_ATTACK_IMMUNITY'&&(a.plan.attacker==='basicEx'?record(source).facts.basic&&record(source).name.endsWith('ex'):a.plan.attacker==='ex'?record(source).name.endsWith('ex'):a.plan.attacker==='mega'?isMegaEvolutionEx(source):record(source).abilities.some(x=>abilityEnabled(g,source,x)))))return 0;
  const conditional=mon.referenceBasicDamageProtection;
  if(find(g,id(mon))?.player.id===other.id&&conditional?.turn===g.turnNumber&&
     (conditional.attackerCondition==='ability'&&record(source).abilities.some(a=>abilityEnabled(g,source,a))||
      conditional.attackerCondition==='burned'&&hasSpecialCondition(source,'BURNED')))return 0;
  if(find(g,id(mon))?.player.id===other.id&&mon.referenceBasicDamageProtection?.turn===g.turnNumber&&(mon.referenceBasicDamageProtection.allAttackers===true||mon.referenceBasicDamageProtection.prism&&hasPrism(record(source),mon.referenceBasicDamageProtection.prism)||!mon.referenceBasicDamageProtection.prism&&!mon.referenceBasicDamageProtection.attackerCondition&&!mon.referenceBasicDamageProtection.evolvedOnly&&mon.referenceBasicDamageProtection.threshold===undefined&&record(source).facts.basic&&(!mon.referenceBasicDamageProtection.exceptType||!effectiveTypes(g,source).includes(mon.referenceBasicDamageProtection.exceptType))))return 0;
 }
 if(!bench){
  const r=record(mon),types=effectiveTypes(g,source);
  let weakness=r.facts.weakness,resistance=r.facts.resistance;
  if(!ignore&&!opponentPokemonEffectBlocked(g,actor,mon)&&types.includes('超')&&effectiveTypes(g,mon).includes('竜')&&field(own).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='FAIRY_ZONE')))weakness={types:['超'],value:'×2'};
  const changedWeakness=mon.referenceTemporaryWeakness;
  if(!ignore&&changedWeakness?.through>=g.turnNumber)weakness={types:[changedWeakness.type],value:'×2'};
  if(!ignore&&mon.referenceNoWeaknessTurn===g.turnNumber)weakness=null;
  if(!skipWeakness&&weakness?.types.some(t=>types.includes(t))){assert(weakness.value==='×2','UNSUPPORTED_WEAKNESS');amount*=weaknessMultiplier(g,mon);}
  if(!skipResistance&&resistance?.types.some(t=>types.includes(t))){const n=Number(resistance.value.replace('－','-'));assert(Number.isFinite(n),'UNSUPPORTED_RESISTANCE');amount=Math.max(0,amount+n);}
 }
 if(!ignore&&find(g,id(mon))?.player.id===other.id){
  // Incoming attack damage increases apply after weakness/resistance (official FAQ).
  // A zero result cannot be turned into damage by a defender-side modifier.
  if(amount>0&&mon.referenceIncomingDamageBoost?.turn===g.turnNumber)amount+=mon.referenceIncomingDamageBoost.amount;
  // Printed continuous abilities reduce damage taken from an attack after
  // weakness/resistance. Suppressed abilities do not apply.
  const reduction=enabledAbilities(g,mon)
   .filter(a=>a.plan.mechanic==='PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION'&&(!a.plan.condition||a.plan.condition==='hasEnergy'&&(mon.energyCards||[]).length>0||a.plan.condition==='fullHp'&&(mon.damage||0)===0||a.plan.condition==='attackerTypes'&&a.plan.attackerTypes.some(t=>effectiveTypes(g,source).includes(t))))
   .reduce((sum,a)=>sum+a.plan.amount,0);
  amount=Math.max(0,amount-reduction-energyTeamReduction(g,other,mon));
  const teamReduction=(other.referenceTeamDamageReductions||[]).filter(x=>x.turn===g.turnNumber&&(!x.type||effectiveTypes(g,mon).includes(x.type))).reduce((sum,x)=>sum+x.amount,0);
  amount=Math.max(0,amount-teamReduction);
  const stadiumPlan=record(g.stadium)?.mainPlan;
  if(stadiumPlan?.mechanic==='STADIUM_FILTERED_REDUCTION'&&matchesNamedType(g,mon,stadiumPlan))amount=Math.max(0,amount-stadiumPlan.amount);
  if(toolEnabled(g))for(const t of mon.tools||[]){
   const p=record(t)?.mainPlan;
   if(p?.mechanic!=='TOOL_FILTERED_REDUCTION'||!matchesNamedType(g,mon,p))continue;
   const applies=p.mode==='mega'?isMegaEvolutionEx(source)&&!isMegaEvolutionEx(mon):
    p.mode==='ability'?record(source).abilities.some(a=>abilityEnabled(g,source,a)):
    effectiveTypes(g,source).some(type=>p.attackerTypes.includes(type));
   if(applies)amount=Math.max(0,amount-p.amount);
  }
  if(mon.referenceDamageReduction?.turn===g.turnNumber)
   amount=Math.max(0,amount-mon.referenceDamageReduction.amount);
  const conditional=mon.referenceBasicDamageProtection;
  if(conditional?.turn===g.turnNumber&&conditional.evolvedOnly&&Number.isInteger(conditional.reduction)&&record(source).facts.stage>0)
   amount=Math.max(0,amount-conditional.reduction);
 }
 if(!ignore&&find(g,id(mon))?.player.id===other.id&&conditionalDamagePrevented(mon.referenceBasicDamageProtection,g.turnNumber,record(source).facts,amount))return 0;
 if(ignore&&!skipWeakness&&!opponentPokemonEffectBlocked(g,actor,mon)&&typesConflictForIgnore(g,own,mon,source))stop(mon,{name:'弱点変更との相互作用'},'OFFICIAL_WEAKNESS_MODIFICATION_RULING_REQUIRED');
 return amount;
}
function typesConflictForIgnore(g,own,mon,source){return effectiveTypes(g,source).includes('超')&&effectiveTypes(g,mon).includes('竜')&&field(own).some(c=>enabledAbilities(g,c).some(a=>a.plan.mechanic==='FAIRY_ZONE'));}
function noteHeavyBaton(g,actor,mon,defender,actualDamage,previousDamage){
 if(!defender||defender.player.id===actor||defender.player.active!==mon||actualDamage<=0||previousDamage>=mon.hp||mon.damage<mon.hp||!toolEnabled(g))return;
 for(const t of mon.tools||[]){
  const r=record(t),p=r?.mainPlan;
  if(p?.mechanic!=='TOOL_HEAVY_BATON'||mon.retreatCost!==p.retreat)continue;
  g.referenceReactions||=[];
  if(g.referenceReactions.some(x=>x.kind==='TOOL_HEAVY_BATON'&&x.attachmentId===id(t)))continue;
  g.referenceReactions.push({kind:'TOOL_HEAVY_BATON',playerId:defender.player.id,holderId:id(mon),attachmentId:id(t),sourceOfficialCardId:r.officialCardId,limit:p.limit});
 }
}
function heavyBatonContext(g,choice){
 const holder=find(g,choice.holderId);
 if(!holder||holder.player.id!==choice.playerId||holder.player.active!==holder.card||holder.card.damage<holder.card.hp||!toolEnabled(g))return null;
 const t=(holder.card.tools||[]).find(x=>id(x)===choice.attachmentId),r=record(t),p=r?.mainPlan;
 if(p?.mechanic!=='TOOL_HEAVY_BATON'||r.officialCardId!==choice.sourceOfficialCardId||p.limit!==choice.limit||holder.card.retreatCost!==p.retreat)return null;
 return {holder:holder.card,owner:holder.player};
}
function heavyBatonOptions(g,choice){
 const ctx=heavyBatonContext(g,choice);if(!ctx)return [];
 return ctx.holder.energyCards.filter(basicEnergy).flatMap(e=>ctx.owner.bench.filter(c=>c.damage<c.hp).map(c=>({energyId:id(e),benchInstanceId:id(c)})));
}
function finishHeavyBaton(g,choice,action){
 const ctx=heavyBatonContext(g,choice);
 assert(ctx&&heavyBatonOptions(g,choice).some(x=>x.energyId===action.energyId&&x.benchInstanceId===action.benchInstanceId),'HEAVY_BATON_SELECTION_CHANGED');
 const e=ctx.holder.energyCards.findIndex(x=>id(x)===action.energyId),target=ctx.owner.bench.find(c=>id(c)===action.benchInstanceId);
 target.energyCards.push(ctx.holder.energyCards.splice(e,1)[0]);
 event(g,ctx.owner.id,'MOVE_ENERGY',{energyId:action.energyId,sourceInstanceId:id(ctx.holder),targetInstanceId:id(target),sourceOfficialCardId:choice.sourceOfficialCardId});
 choice.moved++;
 if(choice.moved>=choice.limit)return true;
 choice.options=heavyBatonOptions(g,choice);
 return !choice.options.length;
}
function noteToolKoSearch(g,actor,mon,defender,actualDamage,previousDamage){
 if(!defender||defender.player.id===actor||actualDamage<=0||previousDamage>=mon.hp||mon.damage<mon.hp||!toolEnabled(g))return;
 for(const t of mon.tools||[]){
  const r=record(t),p=r?.mainPlan;
  if(p?.mechanic!=='TOOL_KO_SEARCH'||p.megaOnly&&!isMegaEvolutionEx(mon))continue;
  g.referenceReactions||=[];
  if(g.referenceReactions.some(x=>x.kind==='TOOL_KO_SEARCH'&&x.attachmentId===id(t)))continue;
  g.referenceReactions.push({kind:'TOOL_KO_SEARCH',playerId:defender.player.id,holderId:id(mon),attachmentId:id(t),sourceOfficialCardId:r.officialCardId,min:p.min,limit:p.limit});
 }
}
function toolKoSearchOptions(owner,choice){
 const selected=choice.selectedIds;
 const rest=owner.deck.map(id).filter(x=>!selected.includes(x));
 return [...rest,...(selected.length>=Math.min(choice.min,owner.deck.length)?[null]:[])];
}
function toolKoSearchPlan(g,choice){
 const holder=find(g,choice.holderId);
 if(choice.abilityEffectId){
  if(!holder||holder.player.id!==choice.playerId||holder.card.damage<holder.card.hp)return null;
  return enabledAbilities(g,holder.card).find(a=>a.effectId===choice.abilityEffectId&&a.plan.mechanic==='PASSIVE_KO_SEARCH')?.plan||null;
 }
 if(!holder||holder.player.id!==choice.playerId||holder.card.damage<holder.card.hp||!toolEnabled(g))return null;
 const attached=(holder.card.tools||[]).find(t=>id(t)===choice.attachmentId),r=record(attached),p=r?.mainPlan;
 return p?.mechanic==='TOOL_KO_SEARCH'&&r.officialCardId===choice.sourceOfficialCardId&&(!p.megaOnly||isMegaEvolutionEx(holder.card))?p:null;
}
function finishToolKoSearch(g,owner,choice,cardId){
 const p=toolKoSearchPlan(g,choice);
 assert(p&&p.min===choice.min&&p.limit===choice.limit,'TOOL_KO_SEARCH_SOURCE_CHANGED');
 assert(toolKoSearchOptions(owner,choice).includes(cardId),'TOOL_KO_SEARCH_SELECTION_CHANGED');
 if(cardId!==null)choice.selectedIds.push(cardId);
 const more=cardId!==null&&choice.selectedIds.length<choice.limit&&choice.selectedIds.length<owner.deck.length;
 if(more){choice.options=toolKoSearchOptions(owner,choice);return false;}
 searchSelectedDeck(g,owner.id,owner,choice.selectedIds,{reveal:false});
 return true;
}
function finalHitContext(g,c){
  const source=find(g,c.holderId),target=find(g,c.targetId);
  if(!source||!target||source.player.id!==c.playerId||target.player.id!==c.playerId)return null;
  const a=enabledAbilities(g,source.card).find(a=>a.effectId===c.effectId&&a.plan.mechanic===c.kind);
  const proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===c.playerId&&h.details?.mechanic===c.kind&&h.details.effectId===c.effectId&&h.details.holderId===c.holderId&&h.details.targetId===c.targetId&&h.details.hitDamage===true);
  if(!a||!proof||g.referenceAttackTurnPending!==g.turnPlayer||g.turnPlayer===c.playerId)return null;
  if(c.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN'&&(target.card.damage<target.card.hp||!effectiveTypes(g,target.card).includes(a.plan.type)))return null;
  if(c.kind==='PASSIVE_HIT_NAMED_BENCH'&&(source.card!==target.card||source.player.active!==source.card))return null;
  return {owner:source.player,source:source.card,target:target.card,plan:a.plan};
 }
 function finalHitOptions(g,c){
  const x=finalHitContext(g,c);if(!x)return [];
  if(c.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN')return x.target.energyCards.some(e=>basicEnergy(e)&&e.energyType===x.plan.type)?['use','skip']:[];
  return [...x.owner.deck.filter(e=>e.kind==='pokemon'&&record(e)?.name.includes(x.plan.nameContains)&&record(e)?.facts.basic===true&&x.owner.bench.length<benchLimit(g,x.owner)).map(id),null];
 }
 function finishFinalHit(g,c,action){
  const x=finalHitContext(g,c);assert(x,'FINAL_HIT_SOURCE_CHANGED');const options=finalHitOptions(g,c);
  if(c.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN'){
   assert(options.includes(action.recoveryDecision),'FINAL_KO_RECOVERY_INVALID');
   if(action.recoveryDecision==='use'){
    const moved=x.target.energyCards.filter(e=>basicEnergy(e)&&e.energyType===x.plan.type);
    for(const e of moved)x.owner.hand.push(x.target.energyCards.splice(x.target.energyCards.indexOf(e),1)[0]);
    event(g,c.playerId,'RETURN_TO_HAND',{mechanic:c.kind,effectId:c.effectId,sourceOfficialCardId:record(x.source).officialCardId,cardIds:moved.map(id),fromZone:'attached'});
   }
   return true;
  }
  assert(options.includes(action.deckCardId),'FINAL_HIT_SEARCH_INVALID');
  if(action.deckCardId!==null){
   const card=x.owner.deck.find(e=>id(e)===action.deckCardId);
   bench(g,x.owner,card,false);c.picked.push(id(card));
   event(g,c.playerId,'BENCH_FROM_ZONE',{mechanic:c.kind,effectId:c.effectId,sourceOfficialCardId:record(x.source).officialCardId,cardIds:[id(card)],fromZone:'deck'});
   c.options=finalHitOptions(g,c);
   if(c.picked.length<x.plan.limit&&c.options.length>1)return false;
  }
  event(g,c.playerId,'SEARCH_DECK',{mechanic:c.kind,effectId:c.effectId,selectedCount:c.picked.length,destination:'bench',privateTo:c.playerId});
  shuffle(g,x.owner);return true;
 }
function postHitEnergyContext(g,c){
 const holder=find(g,c.holderId),attacker=find(g,c.attackerId);
 if(!holder||holder.player.id!==c.playerId||holder.player.active!==holder.card||!attacker||attacker.player.id!==g.turnPlayer||c.playerId===g.turnPlayer||g.referenceAttackTurnPending!==g.turnPlayer)return null;
 const a=enabledAbilities(g,holder.card).find(a=>a.effectId===c.effectId&&a.plan.mechanic===c.kind);
 const proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===c.playerId&&h.details?.mechanic===c.kind&&h.details.effectId===c.effectId&&h.details.holderId===c.holderId&&h.details.attackerId===c.attackerId&&h.details.hitDamage===true);
 if(!a||!proof)return null;
 if(c.kind==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE'&&(!proof.details.knockoutCause||holder.card.damage<holder.card.hp))return null;
 return {owner:holder.player,holder:holder.card,attacker:attacker.card,attackerOwner:attacker.player,plan:a.plan};
}
function postHitEnergyOptions(g,c){
 const x=postHitEnergyContext(g,c);if(!x)return [];
 if(c.kind==='PASSIVE_ACTIVE_HIT_DISCARD_ENERGY')return x.attacker.energyCards.map(e=>({energyId:id(e)}));
 const eligible=x.holder.energyCards.filter(e=>basicEnergy(e)&&e.energyType===x.plan.type);
 const targets=x.owner.bench.filter(t=>t.damage<t.hp&&(!c.benchInstanceId||id(t)===c.benchInstanceId));
 return [...eligible.flatMap(e=>targets.map(t=>({energyId:id(e),benchInstanceId:id(t)}))),{energyId:null,benchInstanceId:null}];
}
function finishPostHitEnergy(g,c,action){
 const x=postHitEnergyContext(g,c);assert(x,'POST_HIT_ENERGY_SOURCE_CHANGED');
 assert(postHitEnergyOptions(g,c).some(o=>Object.keys(o).every(k=>o[k]===action[k])),'POST_HIT_ENERGY_SELECTION_CHANGED');
 if(c.kind==='PASSIVE_ACTIVE_HIT_DISCARD_ENERGY'){
  const i=x.attacker.energyCards.findIndex(e=>id(e)===action.energyId);
  assert(i>=0,'POST_HIT_ENERGY_MISSING');x.attackerOwner.discard.push(x.attacker.energyCards.splice(i,1)[0]);
  event(g,c.playerId,'DISCARD',{mechanic:c.kind,effectId:c.effectId,holderId:c.holderId,attackerId:c.attackerId,sourceOfficialCardId:record(x.holder).officialCardId,cardIds:[action.energyId],fromZone:'attached',owner:x.attackerOwner.id});return true;
 }
 if(action.energyId===null)return true;
 const i=x.holder.energyCards.findIndex(e=>id(e)===action.energyId),target=x.owner.bench.find(t=>id(t)===action.benchInstanceId);
 assert(i>=0&&target,'POST_HIT_ROUTE_CHANGED');
 target.energyCards.push(x.holder.energyCards.splice(i,1)[0]);c.moved++;c.benchInstanceId=id(target);
 event(g,c.playerId,'MOVE_ENERGY',{mechanic:c.kind,effectId:c.effectId,holderId:c.holderId,attackerId:c.attackerId,energyId:action.energyId,sourceInstanceId:id(x.holder),targetInstanceId:id(target),sourceOfficialCardId:record(x.holder).officialCardId});
 if(c.moved>=x.plan.limit)return true;
 c.options=postHitEnergyOptions(g,c);return !c.options.some(o=>o.energyId!==null);
}
function hitRetaliations(g,side,mon,attacker,value,attackDamage=false,previousDamage=mon.damage){
 if(value<=0)return [];
 const out=[];
 for(const holder of field(side))for(const a of enabledAbilities(g,holder)){
  const p=a.plan;
  if(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(p.mechanic)){
 if(!attackDamage||holder!==mon||side.active!==mon||!attacker)continue;
 const knockoutCause=previousDamage<mon.hp&&mon.damage>=mon.hp;
 if(p.mechanic==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE'&&!knockoutCause)continue;
 const reaction={kind:p.mechanic,playerId:side.id,holderId:id(holder),attackerId:id(attacker),effectId:a.effectId};
 event(g,side.id,'ADD_STATE',{mechanic:p.mechanic,effectId:a.effectId,holderId:id(holder),attackerId:id(attacker),hitDamage:true,knockoutCause});out.push(reaction);continue;
}
  if(['PASSIVE_TEAM_KO_ENERGY_RETURN','PASSIVE_HIT_NAMED_BENCH'].includes(p.mechanic)){
   if(!attackDamage)continue;
   if(p.mechanic==='PASSIVE_TEAM_KO_ENERGY_RETURN'&&(previousDamage>=mon.hp||mon.damage<mon.hp||!effectiveTypes(g,mon).includes(p.type)))continue;
   if(p.mechanic==='PASSIVE_HIT_NAMED_BENCH'&&(holder!==mon||side.active!==mon))continue;
   const reaction={kind:p.mechanic,playerId:side.id,holderId:id(holder),targetId:id(mon),effectId:a.effectId};
   event(g,side.id,'ADD_STATE',{mechanic:p.mechanic,effectId:a.effectId,holderId:id(holder),targetId:id(mon),hitDamage:true});out.push(reaction);continue;
  }
  if(p.mechanic==='PASSIVE_KO_SEARCH'){
   if(holder===mon&&attackDamage&&previousDamage<mon.hp&&mon.damage>=mon.hp)
    out.push({kind:'TOOL_KO_SEARCH',playerId:side.id,holderId:id(mon),abilityEffectId:a.effectId,sourceOfficialCardId:record(mon).officialCardId,min:p.min,limit:p.limit});
   continue;
  }
  if(p.mechanic==='ABILITY_EVOLVE_OR_KO_MILL'){
   if(holder===mon&&side.active===mon&&attackDamage&&previousDamage<mon.hp&&mon.damage>=mon.hp)
    out.push({kind:'ABILITY_KO_MILL',playerId:side.id,holderId:id(mon),attackerId:id(attacker),effectId:a.effectId});
   continue;
  }
  if(p.mechanic!=='PASSIVE_ACTIVE_HIT_RETALIATION'||p.activeOnly&&side.active!==mon)continue;
  if(p.mode==='coinKnockout'){
   if(!attackDamage||holder!==mon||!attacker||previousDamage>=mon.hp||mon.damage<mon.hp)continue;
   out.push({kind:'ACTIVE_HIT_RETALIATION',playerId:side.id,attackerId:id(attacker),sourceInstanceId:id(holder),effectId:a.effectId,coinKnockout:true});
   continue;
  }
  if(p.mode==='team'){if(side.active!==mon||!effectiveTypes(g,mon).includes(p.type))continue;}
  else if(p.mode==='namedTeam'){if(side.active!==mon||!p.names.includes(record(mon).name))continue;}
  else {if(holder!==mon||p.mode!=='energy'&&side.active!==mon)continue;if(p.mode==='knockout'&&mon.damage<mon.hp)continue;}
  const count=p.mode==='energy'?energyUnits(mon).filter(u=>u.includes(p.type)).length*p.counterCount:p.counterCount;
  if(!p.status&&!count)continue;
  out.push({kind:'ACTIVE_HIT_RETALIATION',playerId:side.id,attackerId:id(attacker),effectId:a.effectId,status:p.status,counterCount:count});
 }
 return out;
}
function queueAttackHitRetaliation(g,actor,mon,attacker,defender,value,options){
 const state=mon.referenceNextHitRetaliation;
 if(!state||state.turn!==g.turnNumber||value<=0||options.ignore||defender?.player.id===actor||!attacker)return;
 const counterCount=state.reflect?value/10:state.counterCount;
 assert(Number.isInteger(counterCount)&&counterCount>0,'INVALID_ATTACK_RETALIATION_COUNT');
 g.referenceReactions||=[];
 g.referenceReactions.push({kind:'ACTIVE_HIT_RETALIATION',mechanic:'ATTACK_NEXT_HIT_RETALIATION',playerId:defender.player.id,attackerId:id(attacker),effectId:state.effectId,counterCount});
}
function noteAttackPrizeReduction(g,actor,mon,defender,actualDamage,previousDamage){
 if(!defender||defender.player.id===actor||actualDamage<=0||previousDamage>=mon.hp||mon.damage<mon.hp)return;
 const owner=defender.player,tools=toolEnabled(g)?(mon.tools||[]).filter(t=>{const p=record(t)?.mainPlan;return p?.mechanic==='TOOL_TEAM_KO_PRIZE_REDUCTION'&&matchesNamedType(g,mon,p);}):[];
 const legacy=(mon.energyCards||[]).find(e=>record(e)?.mainPlan?.mechanic==='ENERGY_LEGACY_PRIZE_REDUCTION');
 const bonus=[],seen=new Set(),attackSource=record(player(g,actor).active);
 if(attackEffectActors.get(g)===actor)for(const holder of field(owner))for(const a of enabledAbilities(g,holder)){
  const plan=a.plan;
  if(plan.mechanic!=='PASSIVE_ATTACK_PRIZE_REDUCTION'||plan.requiredHandCount!==undefined||plan.self&&holder!==mon||plan.partner&&!field(owner).some(c=>record(c)?.name===plan.partner)||plan.targetType&&!effectiveTypes(g,mon).includes(plan.targetType)||plan.exOnly&&!attackSource?.name.endsWith('ex')||plan.nonStack&&seen.has(a.name))continue;
  seen.add(a.name);bonus.push({amount:plan.denyAll?record(mon).facts.prizeCount:plan.amount,sourceOfficialCardId:record(holder).officialCardId});
 }
 const stadiumReduction=attackEffectActors.get(g)===actor&&stadium(g)==='STADIUM_PAIRED_PRIZE_REDUCTION'&&effectiveTypes(g,mon).includes('無色')?record(g.stadium).officialCardId:null;
 if(!tools.length&&!legacy&&!bonus.length&&!stadiumReduction)return;
 g.referenceAttackPrizeReductions||=[];
 if(g.referenceAttackPrizeReductions.some(x=>x.holderId===id(mon)))return;
 g.referenceAttackPrizeReductions.push({holderId:id(mon),ownerId:owner.id,attackerId:actor,turn:g.turnNumber,...(bonus.length?{bonus}:{}),...(stadiumReduction?{stadiumReduction}:{}),tools:tools.map(t=>({attachmentId:id(t),sourceOfficialCardId:record(t).officialCardId,amount:record(t).mainPlan.amount})),legacy:legacy?{attachmentId:id(legacy),sourceOfficialCardId:record(legacy).officialCardId}:null});
}
function applyAttackPrizeReductions(g,actor){
 const pending=g.referenceAttackPrizeReductions||[];
 delete g.referenceAttackPrizeReductions;
 for(const entry of pending){
  const target=find(g,entry.holderId);
  if(entry.attackerId!==actor||entry.turn!==g.turnNumber||!target||target.player.id!==entry.ownerId||target.card.damage<target.card.hp)continue;
  const {card,player:owner}=target;
  let amount=0;
  for(const t of entry.tools)if(toolEnabled(g)&&(card.tools||[]).some(e=>id(e)===t.attachmentId)){
   amount+=t.amount;event(g,owner.id,'ADD_STATE',{mechanic:'TOOL_TEAM_KO_PRIZE_REDUCTION',targetInstanceId:id(card),sourceOfficialCardId:t.sourceOfficialCardId,amount:t.amount});
  }
  if(entry.legacy&&!owner.referenceLegacyPrizeReductionUsed&&(card.energyCards||[]).some(e=>id(e)===entry.legacy.attachmentId)){
   owner.referenceLegacyPrizeReductionUsed=true;amount++;
   event(g,owner.id,'ADD_STATE',{mechanic:'ENERGY_LEGACY_PRIZE_REDUCTION',targetInstanceId:id(card),sourceOfficialCardId:entry.legacy.sourceOfficialCardId,amount:1});
  }
  for(const reduction of entry.bonus||[]){
   amount+=reduction.amount;
   event(g,owner.id,'ADD_STATE',{mechanic:'PASSIVE_ATTACK_PRIZE_REDUCTION',targetInstanceId:id(card),sourceOfficialCardId:reduction.sourceOfficialCardId,amount:reduction.amount});
  }
  if(entry.stadiumReduction&&stadium(g)==='STADIUM_PAIRED_PRIZE_REDUCTION'&&record(g.stadium).officialCardId===entry.stadiumReduction){
   amount++;
   event(g,owner.id,'ADD_STATE',{mechanic:'STADIUM_PAIRED_PRIZE_REDUCTION',targetInstanceId:id(card),sourceOfficialCardId:entry.stadiumReduction,amount:1});
  }
  if(amount)card.prizeCount=Math.max(0,record(card).facts.prizeCount-amount);
 }
}
function damage(g,actor,mon,amount,options={}){
 const attacker=player(g,actor).active,defender=find(g,id(mon));
 const beforeDamage=mon.damage||0,wasActive=!!defender&&defender.player.id!==actor&&defender.player.active===mon&&!options.bench,attackerRecord=record(attacker);
 // Only the opponent's Active Pokémon and only this attack's damage.
 // Do not bypass protection on the bench or on the attacker's own Pokémon.
 const bypass=defender?.player.id!==actor&&defender?.player.active===mon&&!options.bench&&enabledAbilities(g,attacker).filter(a=>a.plan.mechanic==='PASSIVE_IGNORE_ACTIVE_DEFENSE');
 if(bypass?.length)options={...options,ignore:true,skipResistance:options.skipResistance||bypass.some(a=>a.plan.ignoreResistance)};
 const previousDamage=mon.damage||0;
 let value=damages(g,actor,mon,amount,options);
 // Bench damage silently becoming 0 reads as a failed snipe; record why it
 // was prevented so the history can explain it (e.g. the Terastal rule).
 if(options.bench&&amount>0&&value===0&&!options.ignore&&defender&&defender.player.id!==actor&&defender.player.bench.includes(mon)){
  const reason=benchDamagePrevention(g,actor,mon);
  if(reason)event(g,defender.player.id,'PREVENT_DAMAGE',{targetInstanceId:id(mon),amount,mechanic:reason});
 }
 const mayDefend=!options.ignore&&defender?.player.id!==actor&&value>0;
 const abilities=mayDefend?enabledAbilities(g,mon):[];
 for(const a of abilities.filter(a=>a.plan.mechanic==='PASSIVE_COIN_DAMAGE_GUARD'&&(!a.plan.energyType||energyUnits(mon).some(u=>u.includes(a.plan.energyType))))){
  const heads=coin(g,defender.player.id);
  event(g,defender.player.id,'ADD_STATE',{mechanic:a.plan.mechanic,targetInstanceId:id(mon),effectId:a.effectId,heads});
  if(heads){event(g,defender.player.id,'PREVENT_DAMAGE',{targetInstanceId:id(mon),amount:value,effectId:a.effectId});value=0;break;}
 }
 // A typed berry reduces actual incoming attack damage, after weakness/resistance.
 // Only consume the physical Tool if its effect is enabled and the matching attack would deal damage.
 if(mayDefend&&value>0&&toolEnabled(g)){
  const types=effectiveTypes(g,attacker);
  for(const t of [...(mon.tools||[])]){
   const plan=record(t)?.mainPlan;
   if(plan?.mechanic!=='TOOL_TYPED_DAMAGE_REDUCTION_DISCARD'||!types.includes(plan.attackerType)||value<=0)continue;
   const reduction=Math.min(value,plan.amount);
   value-=reduction;
   mon.tools.splice(mon.tools.indexOf(t),1);
   defender.player.discard.push(t);
   event(g,defender.player.id,'MODIFY_DAMAGE',{targetInstanceId:id(mon),amount:-reduction,sourceOfficialCardId:record(t).officialCardId});
   event(g,defender.player.id,'DISCARD',{cardIds:[id(t)],sourceOfficialCardId:record(t).officialCardId});
  }
 }
 if(mayDefend&&attackEffectActors.get(g)===actor&&abilities.some(a=>a.plan.mechanic==='PASSIVE_MIN_DAMAGE_IMMUNITY'&&value>=a.plan.threshold)){event(g,defender.player.id,'PREVENT_DAMAGE',{targetInstanceId:id(mon),amount:value,mechanic:'PASSIVE_MIN_DAMAGE_IMMUNITY'});value=0;}
 let survival=mayDefend&&mon.damage===0&&value>=mon.hp&&abilities.find(a=>a.plan.mechanic==='PASSIVE_FULL_HP_SURVIVAL');
 if(!survival&&mayDefend&&value>0&&mon.damage+value>=mon.hp){
  for(const a of abilities.filter(a=>a.plan.mechanic==='PASSIVE_COIN_KO_SURVIVAL')){
   const heads=coin(g,defender.player.id);
   event(g,defender.player.id,'ADD_STATE',{mechanic:a.plan.mechanic,targetInstanceId:id(mon),effectId:a.effectId,heads});
   if(heads){survival=a;break;}
  }
 }
 let survivalTool=null;
 if(!survival&&mayDefend&&value>0&&mon.damage===0&&value>=mon.hp&&toolEnabled(g)){
  survivalTool=(mon.tools||[]).find(t=>record(t)?.mainPlan?.mechanic==='TOOL_FULL_HP_SURVIVAL');
  if(survivalTool)survival={plan:record(survivalTool).mainPlan,effectId:'tool:'+record(survivalTool).officialCardId};
 }
 const damageHistoryStart=g.history.length;
 command(g,actor,{command:'DAMAGE',amount:value},{targetIds:[id(mon)]});
 if(attackEffectActors.get(g)===actor&&defender&&defender.player.id!==actor&&value>0){
  const receipt=g.history.slice(damageHistoryStart).find(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===id(mon));
  if(receipt)receipt.details.attackDamageTargetPlayerId=defender.player.id;
 }
 // Survival is not damage reduction: retain the actual attack DAMAGE event
 // and leave exactly 10 HP before the normal knockout/prize resolution.
 if(survival&&mon.damage>=mon.hp){
  mon.damage=mon.hp-survival.plan.remainingHp;
  if(survivalTool){
   mon.tools.splice(mon.tools.indexOf(survivalTool),1);defender.player.discard.push(survivalTool);
   event(g,defender.player.id,'DISCARD',{cardIds:[id(survivalTool)],sourceOfficialCardId:record(survivalTool).officialCardId});
  }
  event(g,defender.player.id,'ADD_STATE',{mechanic:survival.plan.mechanic,targetInstanceId:id(mon),remainingHp:survival.plan.remainingHp,effectId:survival.effectId});
 }
 if(g.referencePrizeBonusAttackActor===actor&&defender?.player.id!==actor&&defender&&value>0&&beforeDamage<mon.hp&&mon.damage>=mon.hp)
  event(g,actor,'ADD_STATE',{mechanic:'ATTACK_DAMAGE_KO_CAUSE',targetPlayerId:defender.player.id,targetInstanceId:id(mon),officialCardId:record(mon).officialCardId});
 if(attackEffectActors.get(g)===actor&&defender&&defender.player.id!==actor&&value>0&&previousDamage<mon.hp&&mon.damage>=mon.hp){
  const ability=enabledAbilities(g,mon).find(a=>a.plan.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON');
  if(ability)event(g,defender.player.id,'ADD_STATE',{mechanic:'PASSIVE_ATTACK_KO_RETURN_POKEMON',effectId:ability.effectId,sourceOfficialCardId:record(mon).officialCardId,targetInstanceId:id(mon),printInstanceId:id(current(mon)),attackActor:actor,knockoutCause:true});
 }
 noteTrainerPrizeDamage(g,actor,mon,beforeDamage,value,wasActive,attackerRecord);
 queueAttackHitRetaliation(g,actor,mon,attacker,defender,value,options);
 if(value>0&&defender&&defender.player.id!==actor){
  const reactions=hitRetaliations(g,defender.player,mon,attacker,value,attackEffectActors.get(g)===actor,previousDamage);
  if(reactions.length){g.referenceReactions||=[];g.referenceReactions.push(...reactions);}
 }
 if(value>0&&!options.bench&&defender?.player.id!==actor&&defender?.player.active===mon){
  for(const attached of [...(mon.energyCards||[]),...(toolEnabled(g)?mon.tools||[]:[])]){
   const r=record(attached),p=r?.mainPlan;
   if(p?.mechanic!=='ATTACHED_ACTIVE_HIT'||!matchesNamedType(g,mon,p)||value<p.minDamage)continue;
   if(p.megaOnly&&(!isMegaEvolutionEx(attacker)||isMegaEvolutionEx(mon)))continue;
   if(p.weakness&&!record(mon).facts.weakness?.types.some(t=>effectiveTypes(g,attacker).includes(t)))continue;
   g.referenceReactions||=[];
   g.referenceReactions.push({kind:'ATTACHED_ACTIVE_HIT',playerId:defender.player.id,attackerId:id(attacker),holderId:id(mon),attachmentId:id(attached),sourceOfficialCardId:r.officialCardId,counterCount:p.counterCount,drawCount:p.drawCount,status:p.status,consume:p.consume});
  }
 }
 if(value>0&&!options.bench&&defender?.player.active===mon&&toolEnabled(g)&&(mon.tools||[]).some(t=>record(t)?.mainPlan?.mechanic==='CIRCULATOR')){
  g.referenceReactions||=[];g.referenceReactions.push({kind:'CIRCULATOR',playerId:defender.player.id,attackerId:id(attacker),sourceOfficialCardId:record(mon.tools.find(t=>record(t)?.mainPlan?.mechanic==='CIRCULATOR')).officialCardId});
 }
 noteHeavyBaton(g,actor,mon,defender,value,previousDamage);
 noteToolKoSearch(g,actor,mon,defender,value,previousDamage);
 noteAttackPrizeReduction(g,actor,mon,defender,value,previousDamage);
 return value;
}
function counters(g,actor,mon,count,{attack=false,sourceType='POKEMON'}={}){if(opponentPokemonEffectBlocked(g,actor,mon,sourceType)||benchCounterGuard(g,actor,mon,sourceType)||attack&&(mon.referenceProtection?.opponentTurn===g.turnNumber||energyAttackEffectGuard(g,actor,mon))){event(g,actor,'PLACE_DAMAGE_COUNTERS',{prevented:true,targetInstanceId:id(mon)});return;}command(g,actor,{command:'PLACE_DAMAGE_COUNTERS',counterCount:count},{targetIds:[id(mon)],sourceType,actionType:attack?'ATTACK':sourceType==='STADIUM'?'TRAINER':'ABILITY'});}
// Retry Badge: reserve the entire printed coin group before applying effects.
const retryReplay=new WeakMap();
const liveCoinGames=new WeakSet();
function markLiveCoinGame(game){if(game.referenceEffectValidation)liveCoinGames.add(game);}
function rawCoin(g){
 if(liveCoinGames.has(g)){
  const draw=globalThis.crypto;
  assert(typeof draw?.getRandomValues==='function','SECURE_COIN_RANDOM_UNAVAILABLE');
  return (draw.getRandomValues(new Uint32Array(1))[0]&1)===0;
 }
 const n=referenceRandom(g);
 assert(Number.isFinite(n)&&n>=0&&n<1,'INVALID_RNG');
 return n<.5;
}
function coin(g,actor,details={}){
 assert(!publicAIPreviewGames.has(g),'PRIVATE_COIN_DURING_AI_PREVIEW');
 if(g.referenceEffectPreview)return false;
 const replay=retryReplay.get(g);
 const heads=replay&&replay.actor===actor?(assert(replay.results.length>0,'RETRY_GROUP_EXHAUSTED'),replay.results.shift()):rawCoin(g);
 event(g,actor,'COIN_FLIP',{heads,...details});return heads;
}
function postCoinCount(p,plan){return plan.boardCount?field(p).filter(c=>record(c)?.name==='イッカネズミ').length:plan.flips;}
function retrySpec(g,p,card,plan){
 const o=opponent(g,p.id),m=plan.mechanic;
 if(m==='COIN_POST_SELECTION'&&!plan.ability)return plan.untilTails?{untilTails:true}:{count:postCoinCount(p,plan)};
 if(['COMBO','COIN_UNTIL_TAILS_DAMAGE','COIN_UNTIL_TAILS_MILL'].includes(m))return {untilTails:true};
 if(['FIXED_COIN_HITS','MASS_COIN_OUTCOME'].includes(m))return {count:plan.flips};
 if(['COIN_FAILURE_DAMAGE','COIN_BONUS_DAMAGE','COIN_PARALYZE_ATTACK','COIN_PROTECT','ATTACK_COIN_DISCARD_DEFENDER_ENERGY'].includes(m))return {count:1};
 if(m==='ATTACK_COIN_STATUS_CHOICE'||m==='ATTACK_COIN_SELF_SWAP'||m==='ATTACK_DEFERRED_COPY'&&plan.scope==='coinOpponentActive'||m==='ATTACK_BENCH_STACK_RETURN'&&plan.coin)return {count:1};
 if(m==='ATTACK_COIN_DECK_SELECT'&&plan.allFlips)return {count:plan.allFlips};
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&plan.mode==='coinAllChoice')return {count:plan.flips};
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&plan.mode==='coinBasic'||m==='ABILITY_COIN_FORCE_SWITCH'&&plan.attackCoin)return {count:1};
 if(m==='ATTACK_MULTI_STATUS'&&plan.coin)return {count:1};
 if(m==='ATTACK_ATTACHED_ENERGY_COINS')return {count:energyUnits(card).length};
 if(m==='MASS_COUNT_COIN_DAMAGE'&&!plan.tails){
  const count=plan.metric==='fixed'?plan.flips:plan.metric==='ownNamedBoard'?field(p).filter(c=>record(c).name.includes(plan.name)).length:plan.metric==='ownTypedBoard'?field(p).filter(c=>effectiveTypes(g,c).includes(plan.type)).length:plan.metric==='ownTypedEnergy'?energyUnits(card).filter(unit=>unit.includes(plan.type)).length:plan.metric==='bothActiveEnergy'?energyUnits(card).length+energyUnits(o.active).length:plan.metric==='opponentBench'?o.bench.length:null;
  assert(Number.isInteger(count)&&count>=0,'INVALID_BOARD_COIN_COUNT');return {count};
 }
 return null;
}
function retryContext(g,actor,card,effect){
 if(g.referenceEffectPreview||!toolEnabled(g)||!effectiveTypes(g,card).includes('無色'))return null;
 const p=player(g,actor);if(p.referenceRetryTurn===g.turnNumber)return null;
 const tool=(card.tools||[]).find(t=>record(t)?.mainPlan?.mechanic==='TOOL_RETRY_BADGE');
 if(!tool)return null;
 const spec=retrySpec(g,p,card,effect.plan);
 return spec&&(spec.untilTails||spec.count>0)?{tool,spec}:null;
}
function rollRetryGroup(g,spec){
 const results=[];
 if(spec.untilTails){let heads=0;while(rawCoin(g)){results.push(true);assert(++heads<1000,'COIN_SEQUENCE_LIMIT_SAFE_STOP');}results.push(false);}
 else {assert(Number.isSafeInteger(spec.count)&&spec.count>=1,'INVALID_RETRY_COIN_COUNT');for(let i=0;i<spec.count;i++)results.push(rawCoin(g));}
 return results;
}
function validRetryGroup(results,spec){
 return Array.isArray(results)&&results.every(v=>typeof v==='boolean')&&(spec.untilTails?results.length>=1&&results.length<=1000&&results.at(-1)===false&&results.slice(0,-1).every(Boolean):results.length===spec.count);
}
function finishDeclaredAttack(g,actor,card,effect,action,{skipConfusion=false,results=null,failedConfusion=false}={}){
 // Resolution can evolve the attacker in place. Keep the declared print.
 const referenceOfficialCardId=effect.toolSourceOfficialCardId||effect.evolutionSourceOfficialCardId||record(card).officialCardId;
 const recycle=selfAttackRecycleCandidates(g,card),historyStart=g.history.length;
 delete g.referencePrizeBonusCandidate;
 if(failedConfusion){counters(g,actor,card,card.statusConditionInfo?.referenceConfusionCounters===8?8:3);event(g,actor,'CONFUSION_ATTACK_FAILED',{targetInstanceId:id(card)});}
 else {
  if(results)retryReplay.set(g,{actor,results:[...results]});
  g.referencePrizeBonusAttackActor=actor;
  declaredPrizeEffects.set(g,effect.plan);
  attackEffectActors.set(g,actor);
  try{applyPlan(g,actor,card,effect,action,skipConfusion);if(results)assert(retryReplay.get(g).results.length===0,'RETRY_GROUP_UNUSED');}
  finally{declaredPrizeEffects.delete(g);attackEffectActors.delete(g);retryReplay.delete(g);delete g.referencePrizeBonusAttackActor;}
 }
 resolveSelfAttackRecycle(g,actor,recycle,historyStart);
 g.history.push({turnNumber:g.turnNumber,player:actor,type:'attack',details:{effectId:effect.effectId,referenceOfficialCardId,attackName:effect.name,attackerInstanceId:id(card)}});
 refresh(g);finishAttack(g,actor);
}
function repeatAttackAbility(g,card,{enabled=false}={}){
 return (enabled?enabledAbilities(g,card):record(card)?.abilities||[]).find(a=>a.plan?.mechanic==='PASSIVE_STADIUM_REPEAT_ATTACK'&&(a.plan.unconditional===true||record(g.stadium)?.name===a.plan.stadiumName));
}
function continueAttackTurn(g,actor){
 delete g.referenceAttackTurnPending;
 const repeat=g.referenceRepeatAttack,card=player(g,actor).active;
 if(repeat?.phase==='resolving'&&repeat.turn===g.turnNumber&&repeat.actor===actor&&repeat.sourceId===id(card)&&repeatAttackAbility(g,card,{enabled:true})){
  repeat.phase='ready';
  g.attackUsed=false;
 }else{
  delete g.referenceRepeatAttack;
  requestEndTurn(g,actor);
 }
}
function beginRetryAttack(g,actor,card,effect,action){
 if(g.referenceRepeatAttack?.phase==='ready')delete g.referenceRepeatAttack;
 else if(repeatAttackAbility(g,card)&&record(card).attacks.some(a=>a.effectId===effect.effectId))
  g.referenceRepeatAttack={turn:g.turnNumber,actor,sourceId:id(card),phase:'resolving'};
 const ctx=retryContext(g,actor,card,effect);
 if(!ctx){finishDeclaredAttack(g,actor,card,effect,action);return;}
 // The confusion check is not an attack coin.
 if(card.statusCondition==='CONFUSED'&&!coin(g,actor)){finishDeclaredAttack(g,actor,card,effect,action,{failedConfusion:true});return;}
 const results=rollRetryGroup(g,ctx.spec);
 g.pendingReferenceChoice={kind:'TOOL_RETRY_BADGE',playerId:actor,turn:g.turnNumber,holderId:id(card),attachmentId:id(ctx.tool),sourceOfficialCardId:record(ctx.tool).officialCardId,attackAction:copy(action),results,options:['keep','retry']};
 event(g,actor,'ADD_STATE',{mechanic:'TOOL_RETRY_BADGE',sourceOfficialCardId:record(ctx.tool).officialCardId,initialCoinResults:results});
}
function retryChoiceContext(g,choice){
 const p=player(g,choice.playerId),card=p.active,action=choice.attackAction,effect=action?.type==='attack_turn'?attackForAction(g,card,action):null;
 if(!card||!effect||!connected(effect.plan))return null;
 const ctx=retryContext(g,p.id,card,effect);
 if(!ctx||choice.turn!==g.turnNumber||p.id!==g.turnPlayer||choice.holderId!==id(card)||choice.attachmentId!==id(ctx.tool)||choice.sourceOfficialCardId!==record(ctx.tool).officialCardId||!validRetryGroup(choice.results,ctx.spec)||JSON.stringify(choice.options)!=='["keep","retry"]')return null;
 return {...ctx,p,card,effect,action};
}
function resolveRetryChoice(g,actor,choice,decision){
 const ctx=retryChoiceContext(g,choice);assert(ctx&&ctx.p.id===actor&&choice.options.includes(decision),'INVALID_RETRY_BADGE_CHOICE');
 const results=decision==='retry'?rollRetryGroup(g,ctx.spec):choice.results;
 if(decision==='retry'){ctx.p.referenceRetryTurn=g.turnNumber;event(g,actor,'ADD_STATE',{mechanic:'TOOL_RETRY_BADGE',sourceOfficialCardId:choice.sourceOfficialCardId,discardedCoinResults:choice.results,retried:true});}
 delete g.pendingReferenceChoice;
 finishDeclaredAttack(g,actor,ctx.card,ctx.effect,ctx.action,{skipConfusion:true,results});
}
function requirePlan(card,effect){if(!connected(effect?.plan))stop(card,effect);return effect.plan;}
function poisonRetreatLocked(g,p,card){
 return p.referencePoisonRetreatLock?.turn===g.turnNumber&&hasSpecialCondition(card,'POISONED');
}
function activeTrainerLocked(g,actor,category='item'){const holder=opponent(g,actor).active;return !!holder&&enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_ACTIVE_TRAINER_LOCK'&&(a.plan.stadiumOnly?category==='stadium':category==='item'||category==='tool'&&!a.plan.itemsOnly));}
function itemLocked(g,actor){return activeTrainerLocked(g,actor)||!!g.referenceItemLock?.some(x=>x.playerId===actor&&x.turnNumber===g.turnNumber);}
function handCostMatches(c,plan){return plan.type?basicEnergy(c)&&c.energyType===plan.type:record(c)?.name===plan.costName;}
function canHealOrClearStatus(card){return card.damage>0||specialConditions(card).length>0;}
function isMegaEvolutionEx(card){
 if(card?.kind!=='pokemon')return false;
 const r=record(card);
 // The official HTML parser records the exact Mega Evolution ex prize rule
 // as facts.prizeCount=3; its rulesText is deliberately an empty array.
 return !!r&&r.category==='pokemon'&&r.facts.rulePokemon&&r.facts.prizeCount===3&&r.name.startsWith('メガ')&&r.name.endsWith('ex');
}
function ogerponCandidate(c){const r=c?.kind==='pokemon'&&record(c);return !!r&&r.facts.basic&&r.facts.rulePokemon&&r.name.includes('オーガポン')&&r.name.endsWith('ex');}
function swapBasicCandidate(c,plan){
 if(!plan?.anyBasic)return ogerponCandidate(c);
 return c?.kind==='pokemon'&&!c.referenceFossilBase&&!c.evolutionCards?.length&&record(c)?.facts.basic===true;
}
function swapPairPool(p,card,plan){
 return plan.pairRequired?p.hand.filter(c=>id(c)!==id(card)&&record(c)?.name===record(card)?.name&&record(c)?.mainPlan?.pairRequired===true):[];
}
function discardRecoveryAllowed(c,plan){
 return !(plan.zone==='discard'&&['deck','hand'].includes(plan.destination)&&record(c)?.mainPlan?.discardRecoveryForbidden);
}
function healStatusTargets(p,plan){
 return (plan.activeOnly?[p.active]:field(p)).filter(c=>c&&canHealOrClearStatus(c));
}
function swapOgerpon(g,actor,p,fieldId,discardId,plan){
 const old=field(p).find(c=>id(c)===fieldId),index=p.discard.findIndex(c=>id(c)===discardId),incoming=p.discard[index];
 assert(swapBasicCandidate(old,plan)&&swapBasicCandidate(incoming,plan)&&!old.evolutionCards?.length&&fieldId!==discardId,'OGERPON_SWAP_TARGET');
 const oldRecord=record(old),newRecord=record(incoming),uses=p.turnLimits?.abilityUses||{},names=p.turnLimits?.referenceSwapAbilityNames||{};
 const inherited=[...new Set([...(names[fieldId]||[]),...oldRecord.abilities.filter(a=>uses[fieldId+':'+a.effectId]).map(a=>a.name)])];
 const stateKeys=new Set(['damage','energies','energyCards','tools','enteredTurn','evolvedTurn','entryWindow','statusCondition','statusConditionInfo','evolutionCards']);
 const fieldState=k=>stateKeys.has(k)||k.startsWith('reference')&&k!=='referenceFossilBase';
 const outgoing=reduced(old);
 for(const k of Object.keys(outgoing))if(fieldState(k))delete outgoing[k];
 delete outgoing.cardId;
 const replacement={...incoming,cardId:discardId};
 for(const k of Object.keys(old))if(fieldState(k))replacement[k]=old[k];
 replacement.hp=newRecord.facts.hp;replacement.retreatCost=newRecord.facts.retreatCost;replacement.prizeCount=newRecord.facts.prizeCount;
 p.discard.splice(index,1);p.discard.push(outgoing);
 if(p.active===old)p.active=replacement;else p.bench[p.bench.indexOf(old)]=replacement;
 for(const key of Object.keys(uses))if(key.startsWith(fieldId+':')||key.startsWith(discardId+':'))delete uses[key];
 delete names[fieldId];delete names[discardId];
 if(inherited.length)names[discardId]=inherited;
 p.turnLimits||={};p.turnLimits.abilityUses=uses;p.turnLimits.referenceSwapAbilityNames=names;
 for(const a of newRecord.abilities)if(inherited.includes(a.name))uses[discardId+':'+a.effectId]=true;
 // Only live effect states follow the field Pokémon, never rewrite historical
 // physical-card events or references to unrelated cards.
 const remap=v=>{if(Array.isArray(v))return v.map(remap);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,remap(x)]));return v===fieldId?discardId:v;};
 if(Array.isArray(g.effectStates))g.effectStates=g.effectStates.map(remap);
 event(g,actor,'SWITCH',{mechanic:'TRAINER_OGERPON_SWAP',oldInstanceId:fieldId,newInstanceId:discardId,position:p.active===replacement?'active':'bench'});
 event(g,actor,'DISCARD',{cardIds:[fieldId],fromZone:'field'});
 event(g,actor,'ADD_STATE',{mechanic:'TRAINER_OGERPON_SWAP',targetInstanceId:discardId,transferred:true});
}

function bothHandEnergyChoice(g,sourceActor,sourceId,effectId,side,picked=[]){
 const p=player(g,side),targets=field(p),used=new Set(picked.map(x=>x[0]));
 const options=picked.length<3?p.hand.filter(c=>basicEnergy(c)&&!used.has(id(c))).flatMap(c=>targets.map(t=>JSON.stringify([id(c),id(t)]))):[];
 return {kind:'ATTACK_BOTH_HAND_ENERGY',playerId:side,sourceActor,sourceId,effectId,picked:copy(picked),options:[...options,null]};
}
function bothHandEnergyCommit(g,choice){
 const p=player(g,choice.playerId),selected=choice.picked;
 assert(selected.length<=3&&new Set(selected.map(x=>x[0])).size===selected.length,'BOTH_HAND_ENERGY_DUPLICATE');
 const route=selected.map(([e,t])=>({energy:p.hand.find(c=>id(c)===e&&basicEnergy(c)),target:field(p).find(c=>id(c)===t)}));
 assert(route.every(x=>x.energy&&x.target),'BOTH_HAND_ENERGY_CHANGED');
 for(const {energy,target} of route){p.hand.splice(p.hand.indexOf(energy),1);target.energyCards.push(energy);}
 for(const {energy,target} of route)energyAttached(g,p.id,target,{energyId:id(energy),fromZone:'hand'});
 event(g,choice.sourceActor,'ADD_STATE',{mechanic:'ATTACK_BOTH_HAND_ENERGY',sourceId:choice.sourceId,effectId:choice.effectId,completedPlayer:p.id,count:route.length});
}


function selfSwapCandidates(p){
 return p.deck.filter(c=>c.kind==='pokemon'&&record(c)&&!record(c).abilities.some(a=>a.name==='マイティソウル'));
}
function selfSwapChoice(g,actor,source,effectId){
 const p=player(g,actor);return {kind:'ATTACK_COIN_SELF_SWAP',playerId:actor,sourceId:id(source),effectId,options:[...selfSwapCandidates(p).map(id),null]};
}
function finishSelfSwap(g,actor,choice,selected){
 const p=player(g,actor),old=p.active;
 assert(id(old)===choice.sourceId,'SELF_SWAP_SOURCE_CHANGED');
 if(selected!==null){
  const incoming=selfSwapCandidates(p).find(c=>id(c)===selected);assert(incoming,'SELF_SWAP_TARGET_CHANGED');
  const oldRecord=record(old),r=record(incoming),oldId=id(old),evolved=!!old.evolutionCards?.length;
  const outgoing=reduced(evolved?old.evolutionCards.at(-1):old);
  const keys=new Set(['damage','energies','energyCards','tools','enteredTurn','evolvedTurn','entryWindow','statusCondition','statusConditionInfo']);
  const stateKey=k=>keys.has(k)||k.startsWith('reference')&&k!=='referenceFossilBase';
  const replacement={...incoming,cardId:evolved?oldId:id(incoming)};
  if(evolved)replacement.id=oldId;
  for(const k of Object.keys(old))if(stateKey(k))replacement[k]=old[k];
  for(const k of Object.keys(outgoing))if(stateKey(k))delete outgoing[k];
  delete outgoing.cardId;
  replacement.evolutionCards=evolved?[...old.evolutionCards.slice(0,-1),copy(incoming)]:[];
  if(evolved)replacement.validationBase=old.validationBase;
  replacement.hp=r.facts.hp;replacement.basic=r.facts.basic;replacement.stage=r.facts.stage;replacement.retreatCost=r.facts.retreatCost;replacement.prizeCount=r.facts.prizeCount;
  p.deck.splice(p.deck.indexOf(incoming),1);p.deck.push(outgoing);p.active=replacement;
  const uses=p.turnLimits?.abilityUses||{},names=p.turnLimits?.referenceSwapAbilityNames||{},inherited=[...new Set([...(names[oldId]||[]),...oldRecord.abilities.filter(a=>uses[oldId+':'+a.effectId]).map(a=>a.name)])];
  for(const k of Object.keys(uses))if(k.startsWith(oldId+':'))delete uses[k];
  delete names[oldId];if(inherited.length)names[id(replacement)]=inherited;
  for(const a of r.abilities)if(inherited.includes(a.name))uses[id(replacement)+':'+a.effectId]=true;
  p.turnLimits||={};p.turnLimits.abilityUses=uses;p.turnLimits.referenceSwapAbilityNames=names;
  const remap=v=>Array.isArray(v)?v.map(remap):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,remap(x)])):v===oldId?id(replacement):v;
  if(Array.isArray(g.effectStates))g.effectStates=g.effectStates.map(remap);
  event(g,actor,'SWITCH',{mechanic:choice.kind,oldInstanceId:oldId,newInstanceId:id(replacement),transferred:true});
  event(g,actor,'RETURN_TO_DECK',{mechanic:choice.kind,cardIds:[id(outgoing)],fromZone:'field'});
 }
 shuffle(g,p);
}


function lateCopyPublicInfo(card){
 const r=record(card);return {id:id(card),name:r?.name||card.name,officialCardId:r?.officialCardId};
}
function lateCopyAllCards(g){
 return [...g.players.flatMap(p=>[...field(p),...p.deck,...p.hand,...p.discard]),...(g.referenceLateCopyWindow?.cards||[])];
}
function lateCopyReturnWindow(g){
 const w=g.referenceLateCopyWindow;if(!w)return;
 const owner=player(g,w.ownerId);
 owner.deck.push(...w.cards);delete g.referenceLateCopyWindow;
 event(g,w.actor,'RETURN_TO_DECK',{mechanic:'ATTACK_DEFERRED_COPY',cardIds:w.cards.map(id),playerId:owner.id});
 shuffle(g,owner);
}
function lateCopyEntries(pool,scope){
 const trainer=['ownTopSupporter','opponentHandSupporter'].includes(scope);
 return pool.flatMap(holder=>{
  const r=record(holder);if(!r)return [];
  if(trainer)return r.category==='supporter'||holder.cardType==='SUPPORTER'?[{holder,move:{name:r.name,effectId:'supporter:'+r.officialCardId,plan:r.mainPlan},trainer:true}]:[];
  if(r.category!=='pokemon'||scope==='ownTopPokemon'&&r.facts.rulePokemon)return [];
  return r.attacks.map(move=>({holder,move,trainer:false}));
 });
}
function lateCopyKey(entry){return JSON.stringify([id(entry.holder),entry.move.effectId]);}
function publicCopyMoves(g,mon,declaration){
 const owner=find(g,id(mon))?.player,scope=declaration.plan?.publicScope;
 if(!owner||!scope)return [];
 const other=opponent(g,owner.id);
 const pool=scope==='ownNBench'?owner.bench.filter(c=>record(c)?.name.startsWith('Nの')):
  scope==='opponentFieldEmptyHand'?(owner.hand.length===0?field(other):[]):
  scope==='opponentTera'?(record(other.active)?.facts.teraBenchProtection?[other.active]:[]):
  scope==='opponentMega'?(other.active&&isMegaEvolutionEx(other.active)?[other.active]:[]):
  scope==='opponentActive'?[other.active]:[];
 return pool.filter(Boolean).flatMap(holder=>(record(holder)?.attacks||[]).map(move=>({holder,move})));
}
function lateCopyPool(g,actor,scope,poolIds){
 const p=player(g,actor),o=opponent(g,actor);
 if(scope==='opponentTop10')return g.referenceLateCopyWindow?.cards||[];
 if(scope==='coinOpponentActive')return [o.active].filter(Boolean);
 if(scope==='opponentHandSupporter')return o.hand;
 if(scope==='ownTopPokemon'||scope==='ownTopSupporter')return p.discard.filter(c=>poolIds.includes(id(c)));
 if(scope==='publicCopy')return lateCopyAllCards(g).filter(c=>poolIds.includes(id(c)));
 return [];
}
function lateCopyEntriesFor(g,choice){
 if(choice.scope==='publicCopy'){
  const original=records.get(String(choice.copyPrintId))?.attacks.find(a=>a.effectId===choice.copyEffectId);
  assert(original&&typeof publicCopyMoves==='function','PUBLIC_COPY_BRIDGE_REQUIRED');
  return publicCopyMoves(g,player(g,choice.playerId).active,original).map(({holder,move})=>({holder,move,trainer:false}));
 }
 return lateCopyEntries(lateCopyPool(g,choice.playerId,choice.scope,choice.poolIds),choice.scope);
}
function lateCopyPickChoice(g,base){
 const entries=lateCopyEntriesFor(g,base),optional=['opponentTop10','opponentHandSupporter'].includes(base.scope);
 return {...base,stage:'pick',options:[...entries.map(lateCopyKey),...(optional?[null]:[])],
  entries:entries.map(e=>({key:lateCopyKey(e),...lateCopyPublicInfo(e.holder),effectName:e.move.name})),
  revealed:lateCopyPool(g,base.playerId,base.scope,base.poolIds).map(lateCopyPublicInfo)};
}
function lateCopySelected(g,choice){
 const e=lateCopyEntriesFor(g,choice).find(x=>lateCopyKey(x)===choice.selectedKey);
 assert(e,'COPY_SOURCE_CHANGED');requirePlan(e.holder,e.move);return e;
}
function lateCopyEffective(g,choice,e){
 const card=player(g,choice.playerId).active;
 assert(card&&id(card)===choice.sourceId,'COPY_ATTACKER_CHANGED');
 const declaration=records.get(String(choice.declarationPrintId))?.attacks.find(a=>a.effectId===choice.declarationId);
 assert(declaration,'COPY_DECLARATION_MISSING');
 if(e.trainer)return {card:e.holder,effect:e.move,type:'play_supporter'};
 const resolved=typeof resolvedPublicCopy==='function'?resolvedPublicCopy(declaration,{holder:e.holder,move:e.move,copyId:lateCopyKey(e)}):{...e.move,effectId:declaration.effectId,cost:declaration.cost,copyAttackId:lateCopyKey(e),copySourceOfficialCardId:record(e.holder).officialCardId,copySourceEffectId:e.move.effectId,copyDeclared:declaration};
 return {card,effect:resolved,type:'attack_turn'};
}
function lateCopyCondition(g,actor,e){
 const p=player(g,actor),o=opponent(g,actor),plan=e.move.plan;
 if(plan.previousKnockout&&!wasKnockedOut(g,actor))return false;
 if(plan.previousKnockoutType&&!wasTypedKnockout(g,actor,plan.previousKnockoutType))return false;
 if(plan.secondFirstTurn&&g.turnNumber!==2||plan.noSecondPlayerFirstTurn&&g.turnNumber===2)return false;
 if(plan.previousNamedAttack&&previousDeclaredNamedAttack(g,actor,plan.previousNamedAttack))return false;
 if(plan.requiresPreviousOwnNamedAttack&&!previousDeclaredNamedAttack(g,actor,plan.name,id(p.active)))return false;
 if(plan.mechanic==='UNFAIR'&&!wasKnockedOut(g,actor)||plan.mechanic==='ROSA'&&p.prizes<=o.prizes||plan.mechanic==='RED_CARD'&&o.prizes>3)return false;
 return true;
}
function lateCopyResolveChoice(g,base,key){
 const choice={...base,stage:'resolve',selectedKey:key,options:['apply']};
 const e=lateCopySelected(g,choice),x=lateCopyEffective(g,choice,e);
 const allowed=lateCopyCondition(g,choice.playerId,e);
 choice.requests=allowed?requests(g,choice.playerId,x.card,x.effect):[];
 const auto=allowed?completeAction(g,choice.playerId,{action:{type:x.type},requests:choice.requests,copyResolutionCard:x.card,copyResolutionEffect:x.effect}):{};
 choice.autoAction={...(auto.selections?{selections:auto.selections}:{}),...(auto.targetIds?{targetIds:auto.targetIds}:{})};
 return choice;
}
function lateCopyStart(g,actor,card,effect,root){
 const p=player(g,actor),o=opponent(g,actor),scope=effect.plan.mechanic==='ATTACK_COPY_PUBLIC_MOVE'?'publicCopy':effect.plan.scope;
 assert(root||effect.plan.mechanic==='ATTACK_DEFERRED_COPY','INVALID_COPY_ROOT');
 const declarationId=root?.declarationId||effect.effectId,declarationPrintId=root?.declarationPrintId||effect.evolutionSourceOfficialCardId||record(card).officialCardId;
 const base={kind:'ATTACK_DEFERRED_COPY_CHOICE',playerId:actor,sourceId:id(card),declarationId,declarationPrintId,scope,poolIds:[],depth:(root?.depth||0)+1};
 assert(base.depth<=1000,'COPY_CHAIN_LIMIT_SAFE_STOP');
 if(scope==='coinOpponentActive'&&!coin(g,actor,{mechanic:'ATTACK_DEFERRED_COPY',sourceId:id(card),effectId:declarationId}))return;
 if(scope==='opponentTop10'){
  lateCopyReturnWindow(g);
  const cards=o.deck.splice(0,10);
  g.referenceLateCopyWindow={actor,ownerId:o.id,turn:g.turnNumber,declarationId,cards};
  base.poolIds=cards.map(id);
 }else if(scope==='ownTopPokemon'||scope==='ownTopSupporter'){
  const top=p.deck.shift();if(top){p.discard.push(top);base.poolIds=[id(top)];event(g,actor,'DISCARD',{mechanic:'ATTACK_DEFERRED_COPY',fromZone:'deck',cardIds:[id(top)]});}
 }else if(scope==='opponentHandSupporter')base.poolIds=o.hand.map(id);
 else if(scope==='coinOpponentActive')base.poolIds=[id(o.active)];
 else if(scope==='publicCopy'){
  assert(typeof publicCopyMoves==='function','PUBLIC_COPY_BRIDGE_REQUIRED');
  base.copyPrintId=effect.copySourceOfficialCardId||effect.evolutionSourceOfficialCardId||record(card).officialCardId;
  base.copyEffectId=effect.copySourceEffectId||effect.effectId;
  const printed=records.get(String(base.copyPrintId))?.attacks.find(a=>a.effectId===base.copyEffectId);
  assert(printed,'PUBLIC_COPY_PRINT_MISSING');base.poolIds=[...new Set(publicCopyMoves(g,card,printed).map(x=>id(x.holder)))];
 }
 const choice=lateCopyPickChoice(g,base);
 event(g,actor,'REVEAL',{mechanic:'ATTACK_DEFERRED_COPY',sourceId:base.sourceId,effectId:declarationId,scope,depth:base.depth,cardIds:base.poolIds,...(scope==='opponentHandSupporter'?{privateTo:actor}:{})});
 if(choice.options.some(x=>x!==null))g.pendingReferenceChoice=choice;else if(scope==='opponentTop10')lateCopyReturnWindow(g);
}
function lateCopyValidateChoice(g,choice,action){
 assert(choice.playerId===g.turnPlayer&&g.referenceAttackTurnPending===choice.playerId&&id(player(g,choice.playerId).active)===choice.sourceId,'INVALID_COPY_ATTACK_STATE');
 const declaration=records.get(String(choice.declarationPrintId))?.attacks.find(a=>a.effectId===choice.declarationId);
 assert(declaration?.plan?.mechanic==='ATTACK_DEFERRED_COPY','INVALID_COPY_DECLARATION');
 const proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===choice.playerId&&h.details?.mechanic==='ATTACK_DEFERRED_COPY'&&h.details.command==='REVEAL'&&h.details.sourceId===choice.sourceId&&h.details.effectId===choice.declarationId&&h.details.depth===choice.depth);
 assert(proof&&proof.details.scope===choice.scope&&JSON.stringify(proof.details.cardIds)===JSON.stringify(choice.poolIds),'INVALID_COPY_REVEAL_PROOF');
 const {stage,options,entries,revealed,selectedKey,requests:oldRequests,autoAction,...base}=choice;
 const pick=lateCopyPickChoice(g,base);
 const expected=stage==='pick'?pick:lateCopyResolveChoice(g,pick,selectedKey);
 assert(JSON.stringify(expected)===JSON.stringify(choice),'INVALID_COPY_CHOICE_STATE');
 if(!action)return;
 if(stage==='pick'){assert(action.copyChoice!==undefined&&options.includes(action.copyChoice),'INVALID_COPY_CHOICE');return;}
 assert(action.copyChoice==='apply','INVALID_COPY_RESOLUTION');
 const e=lateCopySelected(g,choice),x=lateCopyEffective(g,choice,e);
 if(lateCopyCondition(g,choice.playerId,e))verifyRequests(g,choice.playerId,x.card,x.effect,{type:x.type,selections:action.selections,targetIds:action.targetIds});
}
function lateCopyExecute(g,actor,choice,action){
 if(choice.stage==='pick'){
  if(action.copyChoice===null){delete g.pendingReferenceChoice;finishAttack(g,actor);return;}
  g.pendingReferenceChoice=lateCopyResolveChoice(g,choice,action.copyChoice);return;
 }
 const e=lateCopySelected(g,choice),x=lateCopyEffective(g,choice,e),active=player(g,actor).active;
 delete g.pendingReferenceChoice;
 if(!lateCopyCondition(g,actor,e)){event(g,actor,'ATTACK_FAILED',{mechanic:'ATTACK_DEFERRED_COPY',sourceOfficialCardId:record(e.holder).officialCardId,predicate:'copiedEffectCondition'});finishAttack(g,actor);return;}
 g.referenceLateCopyResolved={actor,turn:g.turnNumber,sourceId:choice.sourceId,declarationId:choice.declarationId,declarationPrintId:choice.declarationPrintId,sourceOfficialCardId:record(e.holder).officialCardId,sourceEffectId:e.move.effectId,trainer:e.trainer};
 event(g,actor,'ADD_STATE',{mechanic:'ATTACK_DEFERRED_COPY',sourceId:choice.sourceId,sourceOfficialCardId:record(e.holder).officialCardId,sourceEffectId:e.move.effectId,effectName:e.move.name,trainer:e.trainer});
 if(!e.trainer&&['ATTACK_DEFERRED_COPY','ATTACK_COPY_PUBLIC_MOVE'].includes(x.effect.plan.mechanic)){
  lateCopyStart(g,actor,active,x.effect,choice);finishAttack(g,actor);return;
 }
 const recycle=selfAttackRecycleCandidates(g,active),historyStart=g.history.length;
 g.referencePrizeBonusAttackActor=actor;declaredPrizeEffects.set(g,x.effect.plan);attackEffectActors.set(g,actor);
 try{applyPlan(g,actor,x.card,x.effect,{type:x.type,selections:action.selections,targetIds:action.targetIds},true,true);}
 finally{declaredPrizeEffects.delete(g);attackEffectActors.delete(g);delete g.referencePrizeBonusAttackActor;}
 resolveSelfAttackRecycle(g,actor,recycle,historyStart);
 refresh(g);finishAttack(g,actor);
}

function opponentTopBenchChoice(g,actor,sourceId,picked=[],effectId=null){
 const p=player(g,actor),o=opponent(g,actor),source=effectId?p.active:p.discard.find(c=>id(c)===sourceId),plan=effectId?record(source)?.attacks.find(a=>a.effectId===effectId)?.plan:record(source)?.mainPlan;
 assert(id(source)===sourceId&&plan?.mechanic===(effectId?'ATTACK_OPPONENT_TOP_BENCH':'TRAINER_OPPONENT_TOP_BENCH'),'OPPONENT_TOP_BENCH_SOURCE');
 const top=o.deck.slice(0,plan.limit),eligible=top.filter(c=>c.kind==='pokemon'&&record(c)?.facts.basic).map(id);
 assert(Array.isArray(picked)&&new Set(picked).size===picked.length&&picked.length<=benchLimit(g,o)-o.bench.length&&picked.every(x=>eligible.includes(x)),'OPPONENT_TOP_BENCH_PICKED');
 const options=picked.length<benchLimit(g,o)-o.bench.length?eligible.filter(x=>!picked.includes(x)):[];
 return {kind:'TRAINER_OPPONENT_TOP_BENCH',playerId:actor,sourceId,...(effectId?{effectId}:{}),picked:[...picked],revealed:top.map(c=>({id:id(c),name:record(c).name,officialCardId:record(c).officialCardId,basic:c.kind==='pokemon'&&record(c).facts.basic===true})),options:[...options,null]};
}
function finishOpponentTopBench(g,actor,choice){
 const o=opponent(g,actor);
 for(const ident of choice.picked){const target=o.deck.find(c=>id(c)===ident);assert(target,'OPPONENT_TOP_BENCH_TARGET');bench(g,o,target,false);event(g,actor,'BENCH_FROM_ZONE',{cardIds:[ident],fromZone:'deck',targetPlayerId:o.id});}
 delete g.pendingReferenceChoice;shuffle(g,o);
}
function zoneBenchPool(p,plan){
 const cards=plan.zone==='deck'?p.deck.slice(0,plan.window):p.discard;
 return cards.filter(c=>c.kind==='pokemon'&&(!plan.type||record(c)?.facts.types.includes(plan.type)));
}
function topTypedBenchPool(p,plan){return p.deck.slice(0,plan.limit).filter(c=>c.kind==='pokemon'&&record(c)?.facts.types?.includes(plan.type));}
function resolveTopTypedBench(g,actor,p,plan,chosen){
 assert(g.turnNumber>2&&p.bench.length<5&&p.deck.length>0,'TOP_TYPED_BENCH_NOT_ALLOWED');
 const top=p.deck.slice(0,plan.limit),pool=topTypedBenchPool(p,plan);
 assert(chosen.length===Math.min(1,pool.length)&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'TOP_TYPED_BENCH_SELECTION_CHANGED');
 if(chosen.length)bench(g,p,pool.find(c=>id(c)===chosen[0]),false);
 const count=top.length-chosen.length,remaining=p.deck.splice(0,count);
 for(let i=remaining.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[remaining[i],remaining[j]]=[remaining[j],remaining[i]];}
 p.deck.push(...remaining);
 event(g,actor,'SEARCH_DECK',{selectedCount:chosen.length,inspectedCount:top.length,privateTo:actor});
 if(chosen.length)event(g,actor,'BENCH_FROM_ZONE',{cardIds:chosen,fromZone:'deck'});
 event(g,actor,'RETURN_TO_DECK',{position:'bottom',count:remaining.length,shuffled:true});
}
function attackSearchCandidate(c,plan){
 const r=record(c),typed=c.kind==='pokemon'&&r?.facts.types?.includes(plan.type);
 if(plan.mechanic==='SEARCH_BASIC_TO_BENCH_ATTACK')return c.kind==='pokemon'&&r?.facts.basic&&(!plan.type||typed)&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.nameExact||r.name===plan.nameExact);
 switch(plan.filter){
  case 'any':return true;
  case 'basicEnergy':return basicEnergy(c);
  case 'typedBasicEnergy':return basicEnergy(c)&&c.energyType===plan.type;
  case 'typedPokemon':return typed;
  case 'typedPokemonOrBasicEnergy':return typed||basicEnergy(c)&&c.energyType===plan.type;
  case 'typedPokemonOrStadium':return typed||r?.category==='stadium';
  default:return r?.category===plan.filter;
 }
}
function nonRuleRecovery(c){return c.kind==='pokemon'?!record(c).facts.rulePokemon:basicEnergy(c);}
function lowHpHeal(c,plan){return c.damage>0&&c.hp-c.damage>0&&c.hp-c.damage<=plan.threshold;}
function typedRecoveryCandidate(c,plan){return c.kind==='pokemon'?record(c).facts.types.includes(plan.type):basicEnergy(c)&&c.energyType===plan.type;}
// The same scope defines the private picker and its resolution.
const topDeckEffects={
 ACTIVE_TOP_SUPPORTER_SEARCH:{limit:6,remainder:'shuffle',reveal:true,cardType:'SUPPORTER'},
 ACTIVE_TOP_ENERGY_SEARCH:{limit:6,remainder:'shuffleBottom',reveal:true,kind:'energy'},
 RECON:{limit:2,remainder:'bottom',reveal:false},
 TOP_SUPPORTER_SEARCH:{limit:7,remainder:'shuffle',reveal:true,cardType:'SUPPORTER'}
};
const deckWindow=(deck,scope)=>scope?(scope.bottom?deck.slice(-scope.limit):deck.slice(0,scope.limit)):deck;
const transferWindow=(p,plan)=>plan.windowCount?deckWindow(p[plan.zone],{limit:plan.windowCount,bottom:plan.windowBottom}):p[plan.zone];
const topDeckCandidate=(c,scope)=>(!scope.cardType||c.cardType===scope.cardType)&&(!scope.kind||c.kind===scope.kind);
function typedEvolutionOrTera(c,plan){
 if(c.kind!=='pokemon')return false;
 const facts=record(c).facts;
 return plan.mechanic==='TRAINER_SEARCH_TERA'?facts.teraBenchProtection===true:facts.stage>0&&facts.types.includes(plan.type);
}
function massRouteNamedField(p,plan){
 return !plan.requiresFieldNames||plan.requiresFieldNames.every(name=>field(p).some(c=>record(c)?.name===name));
}
function massRouteHolderEligible(g,c,plan){
 const r=record(c);
 return !!r&&(!plan.holderPrism||hasPrism(r,plan.holderPrism))&&(!plan.holderType||effectiveTypes(g,c).includes(plan.holderType))&&(!plan.holderTypes||plan.holderTypes.some(t=>effectiveTypes(g,c).includes(t)))&&(!plan.holderNames||plan.holderNames.includes(r.name))&&(!plan.holderNameContains||r.name.includes(plan.holderNameContains))&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.toolName||(c.tools||[]).some(t=>record(t)?.name===plan.toolName));
}
function massRouteEnergyEligible(c,plan){return (plan.anyEnergy?c.kind==='energy':basicEnergy(c))&&(!plan.energyName||record(c)?.name===plan.energyName)&&(!plan.type||c.energyType===plan.type)&&(!plan.energyTypes||plan.energyTypes.includes(c.energyType));}
function massRouteTargets(g,p,card,plan){
 return (plan.target==='self'?[card]:plan.target==='ownActive'?[p.active]:plan.target==='bench'?p.bench:field(p)).filter(c=>c&&massRouteHolderEligible(g,c,plan)&&(plan.target!=='mega'||isMegaEvolutionEx(c)));
}
function discardBenchCandidate(c,plan){
 const print=record(c);
 return c.kind==='pokemon'&&print?.facts.basic===true&&(plan.basicAny===true||print.name===plan.name||(!plan.name&&plan.maxHp!==undefined))&&(plan.maxHp===undefined||print.facts.hp<=plan.maxHp);
}
function massRouteLimit(other,plan){
 return plan.opponentEnergyLimit?Math.min(plan.limit,field(other).reduce((total,mon)=>total+energyUnits(mon).length,0)):plan.limit;
}
function massRouteEnergy(p,plan){
 return ((plan.topWindow||plan.windowCount)?p[plan.zone].slice(0,plan.topWindow||plan.windowCount):p[plan.zone]).filter(c=>massRouteEnergyEligible(c,plan));
}
function opponentNameCandidates(p,o){
 const names=new Set(field(o).map(c=>record(c).name));
 return p.deck.filter(c=>c.kind==='pokemon'&&names.has(record(c).name));
}
function typedSplitRecovery(p,plan){
 return {pokemon:p.discard.filter(c=>c.kind==='pokemon'&&record(c).facts.types.includes(plan.type)),energy:p.discard.filter(c=>basicEnergy(c)&&c.energyType===plan.type)};
}
function massTransferCandidate(c,plan){
 if(plan.zone==='discard'&&['hand','deck'].includes(plan.destination)&&!discardReturnAllowed(c))return false;
 const r=record(c);
 if(plan.category==='pokemonOrBasicEnergy')return basicEnergy(c)?(!plan.energyType||c.energyType===plan.energyType):r?.category==='pokemon'&&(!plan.type||r.facts.types.includes(plan.type))&&(!Number.isInteger(plan.stage)||r.facts.stage===plan.stage)&&(!plan.team||r.name.startsWith(plan.team+'の'));
 if(plan.names&&!plan.names.includes(r?.name))return false;
 if(plan.nameExact&&r?.name!==plan.nameExact)return false;
 if(plan.retreatCost!==undefined&&r?.facts?.retreatCost!==plan.retreatCost)return false;
 if(plan.maxHp!==undefined&&!(r?.facts?.hp<=plan.maxHp))return false;
 if(plan.resistanceType&&!r?.facts?.resistance?.types?.includes(plan.resistanceType))return false;
 if(plan.category==='any')return !!r;
 if(plan.nameContains&&(!r||!r.name.includes(plan.nameContains)))return false;
 if(plan.category==='categorySet')return plan.categories.includes(r?.category);
 if(plan.energyTypes&&(!basicEnergy(c)||!plan.energyTypes.includes(c.energyType)))return false;
 if(plan.category==='basicEnergy')return basicEnergy(c)&&(!plan.type||c.energyType===plan.type);
 if(plan.category==='trainer')return ['item','supporter','tool','stadium'].includes(r?.category);
 if(r?.category!==plan.category)return false;
 if(plan.type&&!r.facts.types?.includes(plan.type))return false;
 if(plan.stage==='evolved'&&!(r.facts.stage>0))return false;
 if(Number.isInteger(plan.stage)&&r.facts.stage!==plan.stage)return false;
 if(plan.team&&!r.name.startsWith(plan.team+'の'))return false;
 return true;
}
function scopeHealTargets(g,p,o,plan){
 const targets=plan.scope==='both'?[...field(p),...field(o)]:plan.scope==='active'?[p.active]:plan.scope==='bench'?p.bench:field(p).filter(c=>record(c).facts.basic);
 return targets.filter(c=>c&&(!plan.type||effectiveTypes(g,c).includes(plan.type)));
}
function trainerConfusionTargets(g,p,o,plan){return [p.active,o.active].filter(c=>c&&!fossilStatusImmune(c)&&!effectiveTypes(g,c).includes(plan.exceptType)&&!hasSpecialCondition(c,'CONFUSED'));}
function handTrimChoice(g,actor,sourceId,plan){
 const owner=player(g,actor),other=opponent(g,actor);
 const next=other.hand.length>plan.limit?other:plan.both&&owner.hand.length>plan.limit?owner:null;
 return next?{kind:'TRAINER_HAND_TRIM',playerId:next.id,sourceActor:actor,sourceId,options:next.hand.map(id)}:null;
}
function attackHandTrimChoice(g,actor,sourceId,effectId){
 const target=opponent(g,actor),events=g.history.filter(h=>h.turnNumber===g.turnNumber&&h.details?.mechanic==='ATTACK_OPPONENT_CHOOSES_DISCARD'&&h.details.sourceId===sourceId&&h.details.effectId===effectId);
 const limit=events.findLast(h=>h.player===actor&&h.details.command==='ADD_STATE');
 const remaining=(limit?.details.amount||0)-events.filter(h=>h.player===target.id&&['DISCARD','RETURN_TO_DECK'].includes(h.details.command)).length;
 if(remaining<=0||!target.hand.length)return null;
 return {kind:'TRAINER_HAND_TRIM',playerId:target.id,sourceActor:actor,sourceId,effectId,...(limit.details.destination?{destination:limit.details.destination}:{}),options:target.hand.map(id)};
}
function handFlowAvailable(p,o,plan){
 if(plan.mode==='resetOpponent')return o.hand.length+o.deck.length>0;
 if(plan.mode==='resetOpponentCount')return o.hand.length>0&&o.deck.length>0;
 if(plan.mode==='resetBothSingleCoin')return p.hand.length+p.deck.length+o.hand.length+o.deck.length>0;
 if(plan.mode==='opponentMegaCount')return p.deck.length>0&&field(o).some(isMegaEvolutionEx);
 if(plan.mode==='ownPrismCount')return p.deck.length>0&&field(p).some(c=>hasPrism(record(c),plan.prism));
 if(plan.mode==='optionalDiscardLimit')return p.deck.length>0;
 if(plan.mode==='bothDraw')return p.deck.length+o.deck.length>0;
 if(plan.mode==='revealCount')return p.deck.length>0&&o.hand.some(c=>c.kind==='pokemon');
 if(plan.mode==='resetBothCoin')return p.hand.length+p.deck.length+o.hand.length+o.deck.length>0;
 if(plan.mode==='rocketLimit')return p.deck.length>0&&p.hand.length<(field(p).every(c=>record(c).name.startsWith('ロケット団の'))?plan.bonus:plan.amount);
 return true;
}
function energyCountPool(p,card,plan){
 if(plan.zone==='hand')return p.hand.filter(c=>c.kind==='energy'&&(!plan.basic||basicEnergy(c))&&(!plan.type||c.energyType===plan.type));
 const holders=plan.zone==='self'?[card]:plan.zone==='bench'?p.bench:field(p);
 return holders.flatMap(mon=>mon.energyCards.filter(c=>(!plan.basic||basicEnergy(c))&&(!plan.type||energyUnits({...mon,energyCards:[c]}).some(unit=>unit.includes(plan.type)))));
}
function massHealTargets(g,p,plan){
 return (plan.target==='active'?[p.active]:field(p)).filter(c=>c&&(!plan.type||effectiveTypes(g,c).includes(plan.type))&&(!plan.evolvedOnly||record(c).facts.stage>0));
}
function enteredActiveThisTurn(g,owner,card){
 return g.history.some(e=>e.turnNumber===g.turnNumber&&e.player===owner.id&&e.details?.command==='SWITCH'&&e.details.activeInstanceId===id(card));
}
function attackGuardApplies(g,p,o,plan){
 switch(plan.predicate){
  case 'opponentEx':return record(o.active).name.endsWith('ex');
  case 'ownBenchedNames':return plan.names.every(name=>p.bench.some(c=>record(c).name===name));
  case 'opponentDamaged':return o.active.damage>0;
  case 'opponentStatus':return hasSpecialCondition(o.active,plan.status);
  case 'opponentPrizeCounts':return plan.prizes.includes(o.prizes);
  case 'handCountsEqual':return p.hand.length===o.hand.length;
  case 'ownHandCount':return p.hand.length===plan.threshold;
  case 'ownAttachedNamedEnergy':return (p.active.energyCards||[]).some(c=>record(c)?.name===plan.energyName||record(c)?.name==='ボルト[雷]エネルギー'&&plan.energyName==='ボルト雷エネルギー');
  case 'stadium':return Boolean(g.stadium);
  default:throw Error('UNRECOGNIZED_ATTACK_GUARD');
 }
}
function moveStadiumToDiscard(g){
 const cards=[g.stadium,...(g.referenceStadiumPair?[g.referenceStadiumPair]:[])];
 player(g,g.stadiumOwner).discard.push(...cards);
 g.stadium=null;g.stadiumOwner=null;delete g.referenceStadiumPair;
 return cards.map(id);
}
function discardCurrentStadium(g,actor){
 event(g,actor,'DISCARD',{cardIds:moveStadiumToDiscard(g),fromZone:'stadium'});
}
function boardBonusApplies(g,p,o,plan){
 const facts=record(o.active).facts;
 switch(plan.predicate){
  case 'previousOwnNamedAttack':return g.history.some(e=>e.type==='attack'&&e.player===p.id&&e.turnNumber===g.turnNumber-2&&e.details?.attackerInstanceId===id(p.active)&&e.details.attackName===plan.name);
  case 'playedSupporter':return g.history.some(e=>{
   if(e.type!=='supporter_used'||e.player!==p.id||e.turnNumber!==g.turnNumber)return false;
   const proof=records.get(String(e.details?.referenceOfficialCardId));
   return proof?.category==='supporter'&&(plan.supporterPrism?hasPrism(proof,plan.supporterPrism):plan.contains?proof.name.includes(plan.name):proof.name===plan.name);
  });
  case 'ownCounterThreshold':return p.active.damage>=plan.threshold*10;
  case 'healedThisTurn':return g.history.some(e=>e.turnNumber===g.turnNumber&&e.details?.command==='HEAL'&&e.details.targetInstanceId===id(p.active)&&e.details.amount>0);
  case 'evolvedFromThisTurn':return p.active.evolvedTurn===g.turnNumber&&(p.active.evolutionCards?.at(-2)?.validationReference?.officialName||p.active.validationBase?.validationReference?.officialName)===plan.name;
  case 'becameActive':return enteredActiveThisTurn(g,p,p.active);
  case 'sharedFieldType':return field(p).some(own=>field(o).some(other=>effectiveTypes(g,own).some(type=>effectiveTypes(g,other).includes(type))));
  case 'ownBenchNamedEnergy':return p.bench.some(mon=>mon.energyCards.some(c=>record(c)?.category==='energy'&&record(c).name===plan.name));
  case 'opponentRetreatZero':return o.active.retreatCost===0;
  case 'opponentRetreatAtLeast':return o.active.retreatCost>=plan.threshold;
  case 'opponentFieldPrism':return field(o).some(c=>hasPrism(record(c),plan.prism==='古代'?'ancient':'future'));
  case 'ownBenchTera':return p.bench.some(c=>record(c).facts.teraBenchProtection===true);
  case 'ownNamedEnergy':return p.active.energyCards.some(c=>record(c)?.category==='energy'&&record(c).name===plan.name);
  case 'stadiumPresent':return Boolean(g.stadium);
  case 'ownHandEmpty':return p.hand.length===0;
  case 'ownPrizesExact':return p.prizes===plan.threshold;
  case 'opponentPrizesExact':return o.prizes===plan.threshold;
  case 'ownDeckAtMost':return p.deck.length<=plan.threshold;
  case 'allDamagedBench':return p.bench.length>0&&p.bench.every(c=>c.damage>0);
  case 'previousAttackDamageKnockout':return wasAttackDamageKnockout(g,p.id,o.id,plan.team);
  case 'ownFieldEnergyThreshold':return field(p).reduce((n,c)=>n+energyUnits(c).length,0)>=plan.threshold;
  case 'ownFieldTypedThreshold':return field(p).reduce((n,c)=>n+energyUnits(c).filter(u=>u.includes(plan.type)).length,0)>=plan.threshold;
  case 'ownActiveTypedThreshold':return energyUnits(p.active).filter(u=>u.includes(plan.type)).length>=plan.threshold;
  case 'discardBasicThreshold':return p.discard.filter(c=>basicEnergy(c)&&c.energyType===plan.type).length>=plan.threshold;
  case 'discardAbilityThreshold':return discardAbilityCount(g,p,plan.name)>=plan.threshold;
  case 'discardNamed':return p.discard.some(c=>record(c)?.name===plan.name);
  case 'ownBenchNamedDamaged':return p.bench.some(c=>record(c).name===plan.name&&c.damage>0);
  case 'opponentFieldType':return field(o).some(c=>effectiveTypes(g,c).includes(plan.type));
  case 'ownRemainingHp':return p.active.hp-p.active.damage<=plan.threshold;
  case 'equalActiveEnergy':return energyUnits(p.active).length===energyUnits(o.active).length;
  case 'moreActiveEnergy':return energyUnits(p.active).length>energyUnits(o.active).length;
  case 'ownBenchNamed':return (plan.names||[plan.name]).every(name=>p.bench.some(c=>record(c).name===name));
  case 'ownBenchContains':return p.bench.some(c=>record(c).name.includes(plan.name));
  case 'ownStadium':return !!g.stadium&&g.stadiumOwner===p.id;
  case 'stadiumContains':return !!g.stadium&&record(g.stadium).name.includes(plan.name);
  case 'opponentType':return effectiveTypes(g,o.active).includes(plan.type);
  case 'opponentResistance':return !!facts.resistance?.types.includes(plan.type);
  case 'opponentTera':return facts.teraBenchProtection===true;
  case 'ownSpecialEnergy':return p.active.energyCards.some(c=>c.isSpecial);
  default:throw Error('UNKNOWN_BOARD_BONUS_PREDICATE');
 }
}
function massContext(g,plan,p,o){
 if(plan.predicate==='equalHand')return p.hand.length===o.hand.length;
 if(plan.predicate==='opponentBench')return o.bench.length>=plan.threshold;
 if(plan.predicate==='ownTypedBench')return p.bench.some(c=>effectiveTypes(g,c).includes(plan.type)&&(plan.stage===null||record(c).facts.stage===plan.stage));
 return plan.statuses.some(status=>hasSpecialCondition(plan.predicate==='ownStatus'?p.active:o.active,status));
}
function mixedTopCategory(c,plan){
 if(plan.mechanic==='TRAINER_TOP_TYPED_SEARCH'){
  if(c.kind==='pokemon'&&record(c).facts.types.includes(plan.type))return 'pokemon';
  if(basicEnergy(c)&&c.energyType===plan.type)return 'energy';
 }else {
  if(c.kind==='pokemon')return 'pokemon';
  if(['item','supporter','tool','stadium'].includes(record(c)?.category))return 'trainer';
 }
 return null;
}
function inspectedHandCandidate(c,plan){
 const printed=record(c),category=printed?.category;
 if(plan.filter==='basicPokemon')return category==='pokemon'&&printed.facts.basic&&
  (plan.maxHp===undefined||printed.facts.hp<=plan.maxHp);
 return plan.filter==='any'||plan.filter==='itemTool'&&['item','tool'].includes(category)||plan.filter===category;
}
function attachedMovePool(p,o,card,plan,guardTurn=null){
 // Attack-sourced moves cannot touch a Pokemon protected from attack
 // effects this turn; guardTurn is the current turn for attacks, null for
 // abilities and trainers (their effects are not attack effects).
 const guarded=c=>guardTurn!==null&&c?.referenceProtection?.opponentTurn===guardTurn;
 const sources=plan.source==='self'?[card]:plan.source==='opponentActive'?[o.active]:plan.source==='opponentField'?field(o):plan.source==='ownBench'?p.bench:field(p);
 const targets=(plan.target==='self'?[card]:plan.target==='ownActive'?[p.active]:plan.target==='ownBench'?p.bench:plan.target==='opponentBench'?o.bench:plan.target==='opponentOther'?field(o):field(p)).filter(t=>t&&!guarded(t));
 const pool=sources.filter(c=>c&&!guarded(c)&&targets.some(t=>t!==c)).flatMap(c=>(c.energyCards||[]).filter(e=>!plan.basic||basicEnergy(e)).map(e=>({...e,containerId:id(c),moveUnits:energyUnits({...c,energyCards:[e]}).filter(u=>!plan.type||u.includes(plan.type)).length}))).filter(e=>e.moveUnits>0||plan.anyCount&&!plan.type);
 return {pool,targets};
}
function selectedAttachmentUnits(card,energy,plan){
 const units=energyUnits({...card,energyCards:[energy]});
 return plan.type?units.filter(types=>types.includes(plan.type)).length:units.length;
}
function handAttachBenchTriggered(g,card,holder){
 const plan=record(card)?.mainPlan;
 return plan?.mechanic==='ENERGY_HAND_ATTACH_BASIC_BENCH'&&!!holder&&effectiveTypes(g,holder).includes(plan.energyType);
}
function handAttachBenchRequests(g,actor,card,holder){
 if(!handAttachBenchTriggered(g,card,holder))return [];
 const p=player(g,actor),plan=record(card).mainPlan;
 const candidates=p.deck.filter(c=>c.kind==='pokemon'&&record(c)?.facts.basic&&record(c).facts.types.includes(plan.energyType));
 return [{key:'cards',kind:'CARD',min:0,max:Math.max(0,Math.min(plan.limit,benchLimit(g,p)-p.bench.length,candidates.length)),candidates:copy(candidates.map(c=>({...c,basic:true,stage:0}))),...((actor==='you'||g.onlineSeatSymmetric)?{inspection:{privateTo:actor,cards:copy(p.deck)}}:{})}];
}
function verifyHandAttachBench(g,actor,card,holder,action){
 if(record(card)?.mainPlan?.mechanic!=='ENERGY_HAND_ATTACH_BASIC_BENCH')return;
 const req=handAttachBenchRequests(g,actor,card,holder)[0],chosen=selected(action,'cards');
 assert(chosen.length<=(req?.max||0)&&new Set(chosen).size===chosen.length&&chosen.every(i=>req?.candidates.some(c=>id(c)===i)),'INVALID_ENERGY_BENCH_SELECTION');
}
function fieldDiscardPool(g,p,o,plan){
 const pool=[];
 for(const owner of plan.mode==='bothTools'?[p,o]:[o])for(const holder of field(owner)){
  for(const c of holder.tools||[])pool.push({card:c,owner,holder,zone:'tools'});
  if(plan.mode!=='bothTools')for(const c of holder.energyCards||[])if(c.isSpecial)pool.push({card:c,owner,holder,zone:'energyCards'});
 }
 if(['opponentOne','opponentAll'].includes(plan.mode)&&g.stadium)pool.push({card:g.stadium,owner:player(g,g.stadiumOwner),holder:null,zone:'stadium'});
 return pool;
}
function fieldDiscardHolders(pool){return [...new Set(pool.map(x=>x.holder).filter(Boolean))];}
function fieldDiscardCost(p,card,plan){return p.hand.filter(c=>id(c)!==id(card)&&basicEnergy(c)&&c.energyType===plan.costType);}
function fieldDiscardSelection(g,p,o,card,plan,action){
 const pool=fieldDiscardPool(g,p,o,plan),chosen=key=>selected(action,key);
 assert(pool.length>0,'NO_FIELD_DISCARD_TARGET');
 if(plan.costType){const cost=chosen('discardCost');assert(cost.length===1&&fieldDiscardCost(p,card,plan).some(c=>id(c)===cost[0]),'FIELD_DISCARD_COST_REQUIRED');}
 if(plan.mode==='opponentAll')return pool;
 if(plan.mode==='opponentHolder'){
  const holders=fieldDiscardHolders(pool),target=chosen('holder');
  assert(target.length===1&&holders.some(c=>id(c)===target[0]),'FIELD_DISCARD_HOLDER_REQUIRED');
  const result=[];
  for(const [i,holder] of holders.entries())for(const zone of ['tools','energyCards']){
   const eligible=pool.filter(x=>x.holder===holder&&x.zone===zone),selection=chosen(zone+i);
   assert(selection.length===(id(holder)===target[0]&&eligible.length?1:0)&&selection.every(ident=>eligible.some(x=>id(x.card)===ident)),'FIELD_DISCARD_HOLDER_SELECTION');
   if(selection.length)result.push(eligible.find(x=>id(x.card)===selection[0]));
  }
  return result;
 }
 const selection=chosen('cards');
 assert(selection.length>=1&&selection.length<=plan.limit&&new Set(selection).size===selection.length&&selection.every(ident=>pool.some(x=>id(x.card)===ident)),'FIELD_DISCARD_SELECTION');
 return selection.map(ident=>pool.find(x=>id(x.card)===ident));
}
function stackReturnTargets(g,p,plan){return field(p).filter(c=>(c!==p.active||p.bench.length>0)&&(!plan.type||effectiveTypes(g,c).includes(plan.type)));}
function distinctSearchCategory(c){return basicEnergy(c)?'basicEnergy':record(c)?.category;}
function handRevealCountCandidate(c,plan){return c.kind==='pokemon'&&(plan.mode==='types'||plan.names.includes(record(c).name));}
function revealCount(candidates,plan){return plan.mode==='types'?new Set(candidates.flatMap(c=>record(c).facts.types)).size:candidates.length;}
function bottomRevealGroups(deck,plan){
 const window=deck.slice(-plan.limit),pokemon=window.filter(c=>c.kind==='pokemon');
 return {window,pokemon,rest:window.filter(c=>c.kind!=='pokemon'),count:pokemon.filter(c=>record(c).attacks.some(a=>a.name===plan.name)).length};
}
function exactEnergyEffectSelection(card,plan,chosen,units=selectedAttachmentUnits){
 const eligible=(card.energyCards||[]).filter(c=>units(card,c,plan)>0),total=eligible.reduce((n,c)=>n+units(card,c,plan),0);
 if(!Array.isArray(chosen)||new Set(chosen).size!==chosen.length)return false;
 if(plan.optional&&!chosen.length)return true;
 if(plan.optional&&total<plan.count)return false;
 const picked=chosen.map(i=>eligible.find(c=>id(c)===i));
 if(picked.some(c=>!c))return false;
 const target=Math.min(plan.count,total),supplied=picked.reduce((n,c)=>n+units(card,c,plan),0);
 return supplied>=target&&picked.every(c=>supplied-units(card,c,plan)<target);
}
function limitedRouteTargets(p,plan){return field(p).filter(c=>!plan.teraTarget||record(c).facts.teraBenchProtection===true);}
function limitedRoutePool(deck,group){return deck.filter(c=>basicEnergy(c)&&(!group.type||c.energyType===group.type));}
function limitedRouteMax(pool,group){return Math.min(group.limit,group.distinct?new Set(pool.map(c=>c.energyType)).size:pool.length);}
function darkChainTargets(g,p){return p.bench.filter(c=>effectiveTypes(g,c).includes('悪')&&record(c).name!=='モモワロウex');}
function validDefenderEnergyReturn(card,plan,chosen){
 return Array.isArray(chosen)&&(!chosen.length||((plan.stage===undefined||record(card)?.facts.stage===plan.stage)&&exactEnergyEffectSelection(card,{...plan,optional:false},chosen)));
}
function opponentToolPool(owner){return field(owner).flatMap(c=>c.tools||[]);}
function trainerEvolutionMatch(base,child,mode){
 if(!base||!child||child.category!=='pokemon')return false;
 if(['search','attackSearch','attackFieldSearch'].includes(mode))return child.facts.stage===base.facts.stage+1&&child.facts.evolvesFrom===base.name&&(mode!=='search'||!child.abilities.length);
 if(mode==='skip')return base.facts.basic&&child.facts.stage===2&&[...records.values()].some(mid=>mid.category==='pokemon'&&mid.facts.stage===1&&mid.name===child.facts.evolvesFrom&&mid.facts.evolvesFrom===base.name);
 return false;
}
function trainerStagePool(p,mon,mode){
 if(mode==='devolve'||mode==='forcedDevolve')return mon.evolutionCards||[];
 const base=record(mon);
 return p[mode==='skip'?'hand':'deck'].filter(c=>c.kind==='pokemon'&&trainerEvolutionMatch(base,record(c),mode));
}
function trainerStageTargets(g,p,mode){
 return field(p).filter(mon=>{
  const r=record(mon);if(!r||r.category!=='pokemon')return false;
  if(mode==='attackSearch')return mon===p.active;
  if(mode==='attackFieldSearch')return true;
  if(mode==='devolve'||mode==='forcedDevolve')return (mode==='forcedDevolve'||effectiveTypes(g,mon).includes('超'))&&!!mon.validationBase&&!!mon.evolutionCards?.length;
  if(mode==='skip')return !handActionLocked(p,'evolve',g.turnNumber)&&g.turnNumber>2&&r.facts.basic&&(mon.enteredTurn??g.turnNumber)<g.turnNumber&&mon.evolvedTurn!==g.turnNumber&&trainerStagePool(p,mon,mode).length>0;
  return p.deck.length>0&&[...records.values()].some(child=>trainerEvolutionMatch(r,child,mode));
 });
}
// Match the ordinary evolution gateway: root physical identity stays in play,
// the new card is stacked, and the old damage and attachments are retained.
function selfEvolutionPool(g,p,mon,plan){
 if(plan.noFirstTurn&&g.turnNumber<=2||plan.maxRemainingHp!==undefined&&mon.hp-mon.damage>plan.maxRemainingHp||
  plan.zone==='hand'&&handActionLocked(p,'evolve',g.turnNumber))return [];
 const base=record(mon);
 if(plan.sourceName&&base.name!==plan.sourceName)return [];
 return p[plan.zone].filter(c=>{
  const print=record(c);
  if(print?.category!=='pokemon')return false;
  if(plan.zone==='hand'&&handPokemonEntryLocked(g,p,c))return false;
  return plan.names?plan.names.includes(print.name)&&print.facts.stage>base.facts.stage:
   print.facts.stage===base.facts.stage+1&&print.facts.evolvesFrom===base.name;
 });
}
function trainerStageChange(g,p,mon,mode,chosen,destination='hand',abilityPlan=null){
 const devolving=mode==='devolve'||mode==='forcedDevolve';
 if(devolving&&destination==='hand'&&fieldHandReturnBlocked(g,p))return;
 if(!abilityPlan)assert(trainerStageTargets(g,p,mode).includes(mon),'STAGE_CHANGE_TARGET');
 const pool=abilityPlan?selfEvolutionPool(g,p,mon,abilityPlan):trainerStagePool(p,mon,mode);
 if((mode==='search'||mode==='attackSearch')&&!chosen){shuffle(g,p);return;}
 const physical=pool.find(c=>id(c)===chosen);assert(physical,'STAGE_CHANGE_PRINT');
 const sourceId=id(mon);
 let removed=[];
 if(devolving){
  const index=mon.evolutionCards.findIndex(c=>id(c)===chosen);
  assert(index>=0,'DEVOLVE_STACK_CHANGED');
  removed=mon.evolutionCards.splice(index);p[destination].push(...removed);
 }else{
  const zone=abilityPlan?.zone??(mode==='skip'?'hand':'deck'),index=p[zone].findIndex(c=>id(c)===chosen);
  assert(zone!=='hand'||!handActionLocked(p,'evolve',g.turnNumber),'HAND_EVOLUTION_LOCKED_THIS_TURN');
  assert(index>=0,'EVOLUTION_SOURCE_CHANGED');
  if(!mon.evolutionCards?.length)mon.validationBase=reduced(mon);
  assert(mon.validationBase,'EVOLUTION_BASE_METADATA_MISSING');
  mon.evolutionCards||=[];mon.evolutionCards.push(copy(p[zone].splice(index,1)[0]));
 }
 const raw=mon.evolutionCards.length?mon.evolutionCards.at(-1):mon.validationBase;
 assert(raw,'STAGE_CHANGE_BASE_MISSING');
 for(const key of ['name','species','hp','stage','attacks','abilities','officialCardId','catalogCardId','retreatCost']){
  if(raw[key]!==undefined)mon[key]=copy(raw[key]);else delete mon[key];
 }
 if(!mon.evolutionCards.length&&mon.referenceFossilBase){const facts=fossilFieldRecord(record(mon.referenceFossilBase)).facts;Object.assign(mon,{species:raw.name,stage:0,hp:facts.hp,retreatCost:0,attacks:[],abilities:[]});}
 mon.basic=record(mon).facts.basic;mon.evolvedTurn=g.turnNumber;
 clearActiveEffects(mon);
 for(const key of ['referenceExAttackProtection','referenceActiveEntryWindow','referenceActiveEntryTurn','entryWindow'])delete mon[key];
 if(devolving){
  if(!mon.evolutionCards.length)delete mon.validationBase;
  event(g,p.id,'DEVOLVE',{targetInstanceId:sourceId,cardIds:removed.map(id)});
  event(g,p.id,destination==='deck'?'RETURN_TO_DECK':'RETURN_TO_HAND',{fromZone:'evolution',cardIds:removed.map(id),targetInstanceId:sourceId});
 }else{
  if(!['attackSearch','attackFieldSearch'].includes(mode))mon.referenceEvolutionWindow=(g.referenceActionSequence||0)+1;
  event(g,p.id,'EVOLVE',{targetInstanceId:sourceId,cardId:chosen,fromZone:abilityPlan?.zone??(mode==='skip'?'hand':'deck')});
  g.history.push({turnNumber:g.turnNumber,player:p.id,type:'evolve',details:{targetInstanceId:sourceId,cardId:chosen,cardName:raw.name}});
  if(mode==='search'||mode==='attackSearch'||abilityPlan?.zone==='deck')shuffle(g,p);
 }
}
function fieldEvolutionTargets(g,p,plan){
 return trainerStageTargets(g,p,'attackFieldSearch').filter(mon=>(!plan.benchAll||p.bench.includes(mon))&&(!plan.type||effectiveTypes(g,mon).includes(plan.type))&&trainerStagePool(p,mon,'attackFieldSearch').length>0);
}
function attachedTypeSearchPool(p,card){const types=new Set((card.energyCards||[]).filter(basicEnergy).map(c=>c.energyType));return p.deck.filter(c=>c.kind==='pokemon'&&record(c)?.facts.types.some(t=>types.has(t)));}
function discardAbilityCount(g,p,name){
 const lava=stadium(g)==='STADIUM_PAIRED_EVOLVED_SUPPRESSION';
 return p.discard.filter(c=>{const r=c.kind==='pokemon'&&record(c);return !!r&&!(lava&&r.facts.basic)&&r.abilities.some(a=>a.name===name);}).length;
}
// Match distinct energy units to each printed type, preserving physical cards.
function typedDiscardChoices(card,types){
 const entries=(card.energyCards||[]).map(c=>({c,units:energyUnits({...card,energyCards:[c]})})).filter(e=>e.units.some(u=>types.some(t=>u.includes(t))));
 let best=0;const choices=new Map();
 function match(i,used,selected){
  if(i===types.length){
   if(used.size<best)return;
   if(used.size>best){best=used.size;choices.clear();}
   const keys=[...selected].sort(),key=JSON.stringify(keys);choices.set(key,keys);return;
  }
  match(i+1,used,selected);
  for(let j=0;j<entries.length;j++)for(let k=0;k<entries[j].units.length;k++){
   const unit=j+':'+k;if(used.has(unit)||!entries[j].units[k].includes(types[i]))continue;
   const next=new Set(selected);next.add(id(entries[j].c));used.add(unit);match(i+1,used,next);used.delete(unit);
  }
 }
 match(0,new Set(),new Set());return [...choices.values()];
}
function typedDiscardOptions(card,types){
 return typedDiscardChoices(card,types).map((ids,i)=>({id:'energy-set-'+i,name:ids.length?ids.map(ident=>(card.energyCards||[]).find(c=>id(c)===ident).name).join(' / '):'トラッシュできるエネルギーなし',energyIds:ids}));
}
function requests(g,actor,card,effect){
 const p=player(g,actor),o=opponent(g,actor),m=effect.plan?.mechanic,out=[];
 const add=(key,kind,candidates,min,max,extra={})=>out.push({key,kind,min,max,candidates:copy(candidates),...extra});
 const own=field(p),opp=field(o),cardRequest=(key,list,min,max)=>add(key,'CARD',list.map(c=>{const r=record(c);return r?.category==='pokemon'?{...c,basic:r.facts.basic,stage:r.facts.stage}:c;}),min,max);
 if(effect.plan?.paired)cardRequest('stadiumPartner',stadiumPartners(p,card),1,1);
 const deckRequest=(key,list,min,max,scope)=>{
  cardRequest(key,list,min,max);
  out.at(-1).hiddenUntilActivation=true;
  if(!scope)out.at(-1).unorderedDeckSearch=true;
  if(actor==='you'||g.onlineSeatSymmetric)out.at(-1).inspection={privateTo:actor,cards:copy(deckWindow(p.deck,scope))};
 };
 if(m==='MASS_COIN_OUTCOME'&&effect.plan.healTarget){
  const pool=own.filter(c=>c.damage>0),n=Math.min(1,pool.length);
  cardRequest('healTarget',pool,n,n);
 }
 if(m==='ATTACK_CHOSEN_SELF_COUNTERS')
  add('selfCounters','CARD',Array.from({length:effect.plan.limit},(_,i)=>({id:'counters-'+(i+1),name:(i+1)+'個のせる'})),0,1);
 if(m==='ATTACK_ZONE_DISCARD_DAMAGE'){
  const q=effect.plan;
  if(q.mode==='requiredBasicHand'){
   const pool=p.hand.filter(c=>basicEnergy(c)&&c.energyType===q.type);
   const n=pool.length>=q.count?q.count:0;cardRequest('discardHand',pool,n,n);
  }else if(q.mode==='optionalEnergyTarget'||q.mode==='optionalEnergyBonus'){
   const pool=p.hand.filter(c=>c.kind==='energy');
   cardRequest('discardHand',pool,0,Math.min(q.limit,pool.length));
   if(q.mode==='optionalEnergyTarget')cardRequest('damageTarget',opp,1,1);
  }else if(q.mode==='optionalNamedSupporterDamage'){
   const pool=p.hand.filter(c=>record(c)?.category==='supporter'&&record(c).name.includes(q.nameContains));
   cardRequest('discardHand',pool,0,pool.length);
  }else if(q.mode==='anyHand')cardRequest('discardHand',p.hand,0,p.hand.length);
  else if(q.mode==='optionalAllHand')add('discardAll','CARD',p.hand.length?[{id:'discard-all',name:'手札をすべてトラッシュ'}]:[],0,p.hand.length?1:0);
  else if(q.mode==='optionalDeckTop'){
   const n=Math.min(q.limit,p.deck.length);
   add('discardCount','CARD',Array.from({length:n},(_,i)=>({id:'mill-'+(i+1),name:(i+1)+'枚トラッシュ'})),0,n?1:0);
  }
 }
 if(m==='TRAINER_PRIZE_HAND_SWAP'){const prizes=hiddenPrizeOptions(o),hands=blindPrizeHandOptions(o);add('prizeSlot','CARD',prizes,Math.min(1,prizes.length),Math.min(1,prizes.length));add('blindHand','CARD',hands,Math.min(1,hands.length),Math.min(1,hands.length));}
 if(m==='ATTACK_FIELD_EVOLUTION'){
  const plan=effect.plan,targets=fieldEvolutionTargets(g,p,plan),earlier=[];
  if(!plan.benchAll)cardRequest('evolveTargets',targets,plan.type?0:Math.min(1,targets.length),Math.min(targets.length,plan.limit));
  for(const [i,mon] of targets.entries()){
   const pool=trainerStagePool(p,mon,'attackFieldSearch'),key='fieldEvolution'+i;
   deckRequest(key,pool,0,Math.min(1,pool.length));
   out.at(-1).dependencies=[...(!plan.benchAll?[{kind:'requiresSelection',key:'evolveTargets',value:id(mon)}]:[]),...earlier.map(key=>({kind:'excludeSelectedIds',key}))];
   earlier.push(key);
  }
 }
 if(m==='OPPONENT_STAGE_CHANGE'&&effect.plan.scope==='choice'){
  const pool=trainerStageTargets(g,o,'forcedDevolve'),count=Math.min(1,pool.length);
  cardRequest('devolveTarget',pool,count,count);
 }
 if(m==='ATTACK_OPPONENT_CHOOSES_DISCARD'&&effect.plan.ownCost)cardRequest('ownDiscard',p.hand,Math.min(1,p.hand.length),Math.min(1,p.hand.length));
 if(m==='ATTACK_PRIZE_REVEAL_BONUS')add('prizeReveal','CARD',hiddenPrizeOptions(p),0,Math.min(1,hiddenPrizeOptions(p).length));
 if(m==='TRAINER_RESET_PRIZES'){const pool=prizePlacementOptions(p);add('prizeOrder','CARD',pool,pool.length,pool.length);}
 if(m==='ATTACK_ZONE_BENCH'){
  const plan=effect.plan,pool=zoneBenchPool(p,plan),max=Math.min(benchLimit(g,p)-p.bench.length,plan.limit??Infinity,pool.length);
  if(plan.zone==='deck')deckRequest('zoneBench',pool,0,max,{limit:plan.window});
  else cardRequest('zoneBench',pool,0,max);
 }
 if(m==='TRAINER_TOP_TYPED_BENCH'){const pool=topTypedBenchPool(p,effect.plan),count=Math.min(1,pool.length);deckRequest('cards',pool,count,count,{limit:effect.plan.limit});}
 if(m==='TRAINER_STAGE_CHANGE'){
  const mode=effect.plan.mode,targets=trainerStageTargets(g,p,mode);
  if(mode==='attackSearch'){
   const pool=trainerStagePool(p,card,mode);
   deckRequest('stageCard0',pool,0,Math.min(1,pool.length));
  }else{
   cardRequest('stageTarget',targets,1,1);
  for(const [i,mon] of targets.entries()){
   const pool=trainerStagePool(p,mon,mode),key='stageCard'+i,min=mode==='search'?0:1,max=Math.min(1,pool.length);
   if(mode==='search')deckRequest(key,pool,min,max);else cardRequest(key,pool,min,max);
    out.at(-1).dependencies=[{kind:'requiresSelection',key:'stageTarget',value:id(mon)}];
   }
  }
 }
 if(m==='TRAINER_EX_ATTACK_PROTECTION')cardRequest('cards',own,1,1);
 if(m==='TRAINER_OGERPON_SWAP'){const plan=effect.plan;if(plan.pairRequired)cardRequest('swapPair',swapPairPool(p,card,plan),1,1);cardRequest('swapTarget',own.filter(c=>swapBasicCandidate(c,plan)),1,1);cardRequest('swapDiscard',p.discard.filter(c=>swapBasicCandidate(c,plan)),1,1);}
 if(m==='TRAINER_HP_QUIZ')cardRequest('quizCard',p.hand.filter(c=>c.kind==='pokemon'&&Number.isInteger(record(c)?.facts.hp)),1,1);
 if(m==='TRAINER_POKEMON_EXCHANGE'){const pool=p.hand.filter(c=>c.kind==='pokemon');cardRequest('returnCards',pool,1,Math.min(effect.plan.limit,pool.length));}
 if(['BENCH_COUNTER_DAMAGE','BENCH_EX_DAMAGE'].includes(m))add('targetIds','POKEMON',o.bench.filter(c=>m!=='BENCH_EX_DAMAGE'||record(c).facts.rulePokemon).map(c=>{const reason=m==='BENCH_EX_DAMAGE'?benchDamagePrevention(g,actor,c,true):null;return {instanceId:id(c),name:c.name,...(reason?{benchDamagePrevention:reason}:{})};}),1,1);
 if(m==='ANY_DAMAGE'||m==='ATTACK_SELECTED_ENERGY_DAMAGE'||m==='MASS_COUNT_COIN_DAMAGE'&&effect.plan.selectedTarget)add('targetIds','POKEMON',opp.map(c=>({instanceId:id(c),name:c.name})),1,1);
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&effect.plan.mode==='leastRemainingHp'){
  const pool=leastRemainingHpTargets(p,o,card),n=Math.min(1,pool.length);
  add('targetIds','POKEMON',pool.map(c=>({instanceId:id(c),name:c.name})),n,n);
 }
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&effect.plan.mode==='chosenCounters'){
  const eligible=opp.filter(c=>directKnockoutEligible(c,effect.plan));
  add('targetIds','POKEMON',eligible.map(c=>({instanceId:id(c),name:c.name})),Math.min(1,eligible.length),Math.min(1,eligible.length));
 }
 if(m==='MASS_BOARD_BONUS'&&effect.plan.optional)
  add('stadiumBonus','CARD',g.stadium?[{id:'discard-stadium',name:'スタジアムをトラッシュして追加ダメージ'}]:[],0,g.stadium?1:0);
 if(m==='ATTACK_DISCARD_STADIUM'&&effect.plan.optional)add('stadiumDiscard','CARD',g.stadium?[{id:'discard-stadium',name:'スタジアムをトラッシュする'}]:[],0,g.stadium?1:0);
 if(m==='ATTACK_OWN_TOOL_COST'){const pool=card.tools||[],n=Math.min(1,pool.length);cardRequest('ownToolCost',pool,n,n);}
 if(m==='ATTACK_NAMED_SUPPORTER_REVEAL_BONUS'){const plan=effect.plan,pool=p.hand.filter(c=>record(c)?.category==='supporter'&&record(c).name===plan.name);cardRequest('revealCards',pool,0,Math.min(plan.limit??pool.length,pool.length));}
 if(m==='ATTACK_OPTIONAL_RECOIL_BONUS'){
  const name=effect.plan.status?'自分にもダメージを与え、相手をマヒにする':effect.plan.consequence==='lock'?'追加ダメージを与え、次の自分の番にワザを使えなくする':
   effect.plan.consequence==='return'?'追加ダメージを与え、自分の山札にもどす':'追加ダメージを与え、自分にもダメージ';
  add('recoilBonus','CARD',[{id:'accept-recoil',name}],0,1);
 }
 if(m==='ATTACK_HAND_ATTACH_SCALE'){const pool=p.hand.filter(c=>basicEnergy(c)&&c.energyType===effect.plan.type);cardRequest('energy',pool,0,pool.length);}
 if(m==='ATTACK_DISCARD_DISTINCT_TYPED_ENERGY')add('energySet','CARD',typedDiscardOptions(card,effect.plan.types),1,1);
 if(m==='ATTACK_PEEK_HIDDEN_PRIZE'){const pool=hiddenPrizeOptions(o),n=Math.min(1,pool.length);add('prizeSlot','CARD',pool,n,n);}
 if(m==='ATTACK_OPTIONAL_TYPED_BENCH_SPREAD'){const pool=(card.energyCards||[]).filter(c=>selectedAttachmentUnits(card,c,effect.plan)>0);cardRequest('energy',pool,0,Math.min(1,pool.length));}
 if(m==='ATTACK_ATTACHED_TYPE_SEARCH'){const pool=attachedTypeSearchPool(p,card);deckRequest('cards',pool,0,Math.min(effect.plan.limit,pool.length));}
 if(m==='ATTACK_DISCARD_ABILITY_COUNTER_MULTIPLY'){const plan=effect.plan,pool=discardAbilityCount(g,p,plan.name)>=plan.threshold?opp:[],n=Math.min(plan.count,pool.length);add('targetIds','POKEMON',pool.map(c=>({instanceId:id(c),name:c.name})),n,n);}
 if(m==='SWITCH_SELF_ATTACK'&&effect.plan.attachZone){const plan=effect.plan,pool=p[plan.attachZone].filter(c=>basicEnergy(c)&&c.energyType===plan.attachType),n=Math.min(plan.attachLimit,pool.length);cardRequest('energy',pool,plan.attachOptional?0:n,n);}
 if(m==='SWITCH_SELF_ATTACK'||m==='ATTACK_MULTI_STATUS'&&effect.plan.switchSelf){
  const bench=p.bench.filter(c=>!effect.plan.type||effectiveTypes(g,c).includes(effect.plan.type));
  add('targetIds','POKEMON',bench.map(c=>({instanceId:id(c),name:c.name})),effect.plan.optional?0:Math.min(1,bench.length),Math.min(1,bench.length));
 }
 if(m==='ATTACK_RETURN_SELF_DECK'&&effect.plan.optional)add('mode','CARD',[{id:'stay',name:'場に残す'},{id:'return',name:'山札にもどす'}],1,1);
 if(m==='ATTACK_SWITCH_THEN_DAMAGE'){
  const bench=(effect.plan.supporterName&&!namedSupporterPlayedThisTurn(g,p,effect.plan.supporterName))||(o.active.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,o.active))||energyAttackEffectGuard(g,actor,o.active)?[]:o.bench;
  add('targetIds','POKEMON',bench.map(c=>({instanceId:id(c),name:c.name})),Math.min(1,bench.length),Math.min(1,bench.length));
 }
 if(['ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPLASH_DAMAGE'].includes(m))add('targetIds','POKEMON',o.bench.map(c=>{const reason=benchDamagePrevention(g,actor,c,true);return {instanceId:id(c),name:c.name,...(reason?{benchDamagePrevention:reason}:{})};}),Math.min(1,o.bench.length),Math.min(1,o.bench.length));
 if(m==='ATTACK_ACCELERATE_BASIC_ENERGY'){
  const plan=effect.plan,targets=(plan.target==='self'?[card]:plan.target==='bench'?p.bench:own).filter(c=>!plan.holderType||effectiveTypes(g,c).includes(plan.holderType));
  const pool=targets.length?p[plan.zone].filter(c=>basicEnergy(c)&&(!plan.type||c.energyType===plan.type)):[];
  const count=Math.min(plan.limit,pool.length);
  if(plan.zone==='deck')deckRequest('energy',pool,0,count);
  else cardRequest('energy',pool,0,count);
  if(plan.target!=='self'){
   cardRequest('attachTo',targets,0,Math.min(1,targets.length));
   out.at(-1).dependencies=[{kind:'countFromSelection',key:'energy',threshold:1,count:1}];
  }
 }
 if(m==='MASS_ATTACHED_ENERGY_MOVE'){
  const plan=effect.plan,{pool,targets}=attachedMovePool(p,o,card,plan,card.attacks?.some(a=>a.effectId===effect.effectId)?g.turnNumber:null);
  const max=Math.min(plan.count??pool.length,pool.length),min=plan.anyCount?0:plan.count===null?max:plan.optional?0:Math.min(1,max);
  cardRequest('energy',pool,min,max);
  if(!['self','ownActive'].includes(plan.target)){
   for(let i=0;i<(plan.multi?max:1);i++){
    cardRequest('moveTo'+i,targets,0,Math.min(1,targets.length));
    out.at(-1).dependencies=[{kind:'countFromSelection',key:'energy',threshold:i+1,count:1},...(['ownOther','opponentOther'].includes(plan.target)?[{kind:'excludeSelectedField',key:'energy',field:'containerId',...(plan.perEnergyDestination?{index:i}:{})}]:[])];
   }
  }
 }
 if(m==='ATTACK_BASIC_ENERGY_MOVE'){
  const pool=(card.energyCards||[]).filter(basicEnergy),count=p.bench.length&&pool.length?1:0;
  cardRequest('energy',pool,count,count);cardRequest('attachTo',p.bench,count,count);
 }
 if(m==='ATTACK_DAMAGE_MOVE_ENERGY'&&p.bench.length){cardRequest('energy',card.energyCards||[],1,1);cardRequest('attachTo',p.bench,1,1);}
 if(m==='DISCARD_ONE_SELF_ENERGY_ATTACK')cardRequest('energy',card.energyCards||[],1,1);
 if(m==='ATTACK_RETURN_DEFENDER_ENERGY'){
  const pool=effect.plan.stage!==undefined&&record(o.active)?.facts.stage!==effect.plan.stage?[]:(o.active.energyCards||[]).filter(c=>selectedAttachmentUnits(o.active,c,effect.plan)>0);
  const total=pool.reduce((n,c)=>n+selectedAttachmentUnits(o.active,c,effect.plan),0);
  cardRequest('energy',pool.map(c=>({...c,selectionUnits:selectedAttachmentUnits(o.active,c,effect.plan)})),0,Math.min(effect.plan.count,pool.length));
  if(pool.length)out.at(-1).constraints=[{kind:'exactUnits',field:'selectionUnits',target:Math.min(effect.plan.count,total),optional:true,error:'INVALID_DEFENDER_ENERGY_RETURN'}];
 }
 if(m==='ATTACK_DISCARD_SELECTED_OPPONENT_TOOLS'){const pool=opponentToolPool(o);cardRequest('tools',pool,0,Math.min(effect.plan.limit,pool.length));}
 if(m==='ATTACK_DISCARD_ENERGY_EFFECT'){
  const plan=effect.plan,eligible=(card.energyCards||[]).filter(c=>selectedAttachmentUnits(card,c,plan)>0);
  const total=eligible.reduce((n,c)=>n+selectedAttachmentUnits(card,c,plan),0);
  const possible=!plan.optional||total>=plan.count;
  cardRequest('energy',possible?eligible.map(c=>({...c,selectionUnits:selectedAttachmentUnits(card,c,plan)})):[],plan.optional?0:Math.min(1,eligible.length),possible?Math.min(plan.count,eligible.length):0);
  if(possible)out.at(-1).constraints=[{kind:'exactUnits',field:'selectionUnits',target:plan.optional?plan.count:Math.min(plan.count,total),optional:plan.optional===true,error:'INVALID_ENERGY_EFFECT_SELECTION'}];
 }
 if(['ATTACK_DISCARD_MULTIPLE_SELF_ENERGY','ATTACK_RETURN_SELF_ENERGY'].includes(m)||m==='ATTACK_SPREAD_DAMAGE'&&Number.isInteger(effect.plan.discardAttached)){
  // Printed Energy "個" can be supplied by one physical multi-unit Energy card.
  const eligible=(card.energyCards||[]).filter(energy=>
    selectedAttachmentUnits(card,energy,effect.plan)>0);
  const total=eligible.reduce((n,c)=>n+selectedAttachmentUnits(card,c,effect.plan),0);
  const wanted=m==='ATTACK_SPREAD_DAMAGE'?effect.plan.discardAttached:effect.plan.count;
  cardRequest('energy',eligible.map(c=>({...c,selectionUnits:selectedAttachmentUnits(card,c,effect.plan)})),Math.min(1,eligible.length),
    Math.min(wanted,eligible.length));
  out.at(-1).constraints=[{kind:'exactUnits',field:'selectionUnits',target:Math.min(wanted,total),optional:false,error:'REDUNDANT_SELF_ENERGY_DISCARD_SELECTION'}];
 }
 if(['ATTACK_DISCARD_DEFENDER_ENERGY','ATTACK_COIN_DISCARD_DEFENDER_ENERGY'].includes(m)){
  const plan=effect.plan;
  const eligible=plan.defenderEx&&!record(o.active).name.endsWith('ex')?[]:(o.active.energyCards||[]).filter(energy=>(!plan.specialOnly||energy.isSpecial)&&(!plan.type||selectedAttachmentUnits(o.active,energy,plan)>0));
  const count=Math.min(1,eligible.length);
  cardRequest('energy',eligible,count,count);
 }
 if(m==='ABILITY_TYPED_COST_DRAW_LIMIT'){
  const plan=effect.plan,pool=(plan.zone==='attached'?card.energyCards:p.hand).filter(c=>basicEnergy(c)&&c.energyType===plan.type);
  cardRequest('discard',pool,1,1);
 }
 if(m==='SUPPORTER_NON_RULE_DISCARD_DRAW'){
  const pool=p.hand.filter(c=>c.kind==='pokemon'&&!record(c).facts.rulePokemon);
  cardRequest('discard',pool,1,Math.min(effect.plan.limit,pool.length));
 }
 if(m==='ABILITY_DISCARD_DRAW')cardRequest('discard',p.hand,effect.plan.cost,effect.plan.cost);
 if(m==='ABILITY_ATTACH_SELF_DRAW')cardRequest('energy',p.hand.filter(c=>basicEnergy(c)&&c.energyType===effect.plan.type),1,1);
 if(m==='ATTACK_ATTACH_BASIC_FROM_HAND'){
  const eligible=p.hand.filter(basicEnergy),count=Math.min(1,eligible.length);
  cardRequest('energy',eligible,count,count);
  if(effect.plan.target==='own')cardRequest('attachTo',own,count,count);
 }
 if(m==='MASS_ENERGY_COUNT_DISCARD'){
  const pool=energyCountPool(p,card,effect.plan),max=Math.min(effect.plan.limit,pool.length);
  if(!effect.plan.all)cardRequest('energy',pool,0,max);
 }
 if(m==='ATTACK_DISCARD_FIELD_BASIC'){
  const eligible=own.flatMap(mon=>(mon.energyCards||[]).filter(basicEnergy));
  cardRequest('energy',eligible,0,eligible.length);
 }
 if(m==='MASS_HAND_ACQUISITION'&&effect.plan.mode!=='bottom'){
  const plan=effect.plan,limit=Math.min(plan.benchLimitSearch?p.bench.length:plan.amount,p.deck.length);
  if(plan.benchLimitSearch){if(limit)deckRequest('cards',p.deck,0,limit);}
  else {
  add('acquire','CARD',[...(limit?[{id:'do',name:plan.mode==='search'?'山札を探す':'山札を引く',max:limit}]:[]),{id:'skip',name:'使わない',max:0}],1,1);
  if(plan.mode==='search'&&limit){
   deckRequest('cards',p.deck,0,limit);
   out.at(-1).dependencies=[plan.exact?{kind:'countWhenSelected',key:'acquire',value:'do',count:1}:{kind:'maxFromSelection',key:'acquire',field:'max',divisor:1}];
  }
  }
 }
 if(m==='ATTACK_OPTIONAL_DRAW_TO_LIMIT'&&p.hand.length<effect.plan.limit&&p.deck.length){
  add('drawChoice','CARD',[{id:'draw',name:'山札を引く'},{id:'skip',name:'引かない'}],1,1);
 }
 if(m==='ATTACK_HEAL_OWN_TARGET'){
  const targets=effect.plan.prism?p.bench.filter(c=>hasPrism(record(c),effect.plan.prism)):own;
  const count=effect.plan.prism?Math.min(1,targets.length):1;
  cardRequest('healTarget',targets,count,count);
 }
 if(m==='ATTACK_DISABLE_SELECTED_MOVE'){
  const attacks=record(o.active).attacks.map(attack=>({id:attack.effectId,name:attack.name}));
  const count=Math.min(1,attacks.length);
  add('attackChoice','CARD',attacks,count,count);
 }
 if(m==='ABILITY_INSPECTED_OPPONENT_ENERGY_ATTACH'){
  const pool=o.hand.filter(c=>c.kind==='energy'),n=Math.min(1,pool.length);
  cardRequest('opponentEnergy',pool,n,n);
  out.at(-1).hiddenUntilActivation=true;
  if(actor==='you'||g.onlineSeatSymmetric)out.at(-1).inspection={privateTo:actor,cards:copy(o.hand)};
  cardRequest('opponentHolder',opp,n,n);
  out.at(-1).hiddenUntilActivation=true;
 }
 if(m==='INSPECTED_OPPONENT_HAND_TRANSFER'){
  const plan=effect.plan,pool=o.hand.filter(c=>inspectedHandCandidate(c,plan));
  const count=plan.destination==='bench'?
   Math.min(plan.limit??pool.length,pool.length,Math.max(0,benchLimit(g,o)-o.bench.length)):
   plan.all?pool.length:Math.min(plan.limit,pool.length);
  cardRequest('opponentCards',pool,plan.optional?0:count,count);
  out.at(-1).hiddenUntilActivation=true;
  if(actor==='you'||g.onlineSeatSymmetric)out.at(-1).inspection={privateTo:actor,cards:copy(o.hand)};
 }
 if(m==='MASS_EFFECT_SEQUENCE'){
  const first=effect.plan.steps[0];
  if(first.op==='discardOwnHand'){const n=Math.min(first.amount,p.hand.length);cardRequest('sequenceDiscard',p.hand,n,n);}
  if(first.op==='blindDiscardOpponent'){const n=Math.min(first.amount,o.hand.length);add('sequenceBlind','CARD',o.hand.map((_,i)=>({id:'hand-slot-'+i,name:'相手の手札 '+(i+1)})),n,n);}
 }
 if(m==='ATTACK_BLIND_HAND_CHOICE'){
  const count=effect.plan.keep!==undefined?Math.max(0,o.hand.length-effect.plan.keep):Math.min(effect.plan.amount,o.hand.length);
  add('blindHand','CARD',o.hand.map((_,i)=>({id:'hand-slot-'+i,name:'相手の手札 '+(i+1)})),count,count);
 }
 if(m==='ATTACK_PAID_ACTIVE_STACK_DISCARD'){
  const pool=card.energyCards.filter(c=>record(c)?.name===effect.plan.energyName),n=Math.min(1,pool.length);
  cardRequest('energy',pool,n,n);
 }
 if(m==='ATTACK_BENCH_SEARCH_MOVE_ENERGY'){
  const pool=p.bench.length<benchLimit(g,p)?p.deck.filter(c=>c.kind==='pokemon'&&record(c)?.facts.basic):[];
  deckRequest('cards',pool,0,Math.min(1,pool.length));
  const energies=pool.length?card.energyCards||[]:[];cardRequest('energy',energies,0,Math.min(1,energies.length));
  if(pool.length&&energies.length)out.at(-1).dependencies=[{kind:'countFromSelection',key:'cards',threshold:1,count:1}];
 }
 if(m==='ATTACK_OPPONENT_COUNTER_ROUTE'){
  const pool=field(o).length>1?allCounterTokens(o):[];
  add('moveCounters','CARD',pool,0,pool.length);
  for(let i=0;i<pool.length;i++){const token=pool[i],targets=field(o).filter(c=>id(c)!==token.sourceId);cardRequest('counterTo'+i,targets,1,1);out.at(-1).dependencies=[{kind:'countWhenSelected',key:'moveCounters',value:token.id,count:1}];}
 }
 if(m==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS'){
  const pool=benchCounterTokens(o);
  add('moveCounters','CARD',pool,0,pool.length);
 }
 if(m==='ATTACK_MOVE_BENCH_COUNTERS'){
  const sources=counterMoveSources(p,effect.plan),count=sources.length?1:0;
  cardRequest('counterSource',sources,count,count);
  if(!effect.plan.targetActive)
   add('targetIds','POKEMON',opp.map(c=>({instanceId:id(c),name:c.name})),count,count);
 }
 if(m==='ATTACK_SPREAD_DAMAGE'&&effect.plan.count!==null){
  const targets=spreadTargets(g,effect,p,o);
  const count=Math.min(effect.plan.count,targets.length);
  add('targetIds','POKEMON',targets.map(mon=>({instanceId:id(mon),name:mon.name})),count,count);
 }
 if(m==='ATTACK_OPTIONAL_ENERGY_BONUS'){
  const plan=effect.plan,pool=(card.energyCards||[]).filter(c=>plan.all||energyUnits({...card,energyCards:[c]}).some(unit=>unit.includes(plan.type)));
  if(plan.all)add('mode','CARD',[{id:'base',name:'追加ダメージなし'},...(pool.length?[{id:'bonus',name:'エネルギーをすべて移動して追加ダメージ'}]:[])],1,1);
  else cardRequest('energy',pool,0,Math.min(1,pool.length));
 }
 if(m==='ATTACK_DISCARD_BENCH_ENERGY_BONUS'){
  const attached=p.bench.flatMap(mon=>mon.energyCards||[]);
  cardRequest('energy',attached,0,Math.min(effect.plan.maxDiscard,attached.length));
 }
 if(m==='DECK_ENERGY_TO_GRASS_BENCH'){
  const energies=p.deck.filter(c=>c.kind==='energy'),targets=p.bench.filter(c=>effectiveTypes(g,c).includes('草'));
  const count=energies.length&&targets.length?1:0;
  deckRequest('energy',energies,count,count);cardRequest('attachTo',targets,count,count);
 }
 if(m==='ATTACK_REPEAT_TARGET_DAMAGE'){
  add('allocation','COUNTERS',opp.map(c=>({id:id(c),name:c.name,damage:c.damage||0,hp:c.hp})),effect.plan.count,effect.plan.count,{allocationUnit:'selection',damagePerSelection:effect.plan.unit});
 }
 if(m==='PHANTOM'&&o.bench.length){
  const count=effect.plan.counterCount??6;
  add('allocation','COUNTERS',o.bench.map(c=>({id:id(c),name:c.name,damage:c.damage||0,hp:c.hp})),count,count);
 }
 if(m==='ATTACK_NAMED_DISCARD_BENCH'){
  const candidates=p.discard.filter(c=>discardBenchCandidate(c,effect.plan));
  const count=Math.min(effect.plan.limit,benchLimit(g,p)-p.bench.length,candidates.length);
  cardRequest('cards',candidates,effect.plan.required?count:0,count);
 }
 if(m==='SEARCH_BASIC_TO_BENCH_ATTACK'){
  const candidates=p.deck.filter(c=>attackSearchCandidate(c,effect.plan));
  deckRequest('cards',candidates,0,Math.min(effect.plan.limit,benchLimit(g,p)-p.bench.length,candidates.length));
 }
 if(m==='SEARCH_REVEAL_TO_HAND_ATTACK'){
  const candidates=p.deck.filter(c=>attackSearchCandidate(c,effect.plan));
  if(effect.plan.optional&&candidates.length)
   add('searchMode','CARD',[{id:'search',name:'山札から選ぶ'},{id:'skip',name:'選ばない'}],1,1);
  deckRequest('cards',candidates,0,Math.min(effect.plan.limit,candidates.length));
  if(effect.plan.optional&&candidates.length)
   out.at(-1).dependencies=[{kind:'requiresSelection',key:'searchMode',value:'search'}];
 }
 if(m==='ATTACK_RETURN_ENERGY_SPREAD'){
  const plan=effect.plan,eligible=(card.energyCards||[]).filter(c=>selectedAttachmentUnits(card,c,plan)>0);
  if(plan.optional){
   // The Bench snipe needs Energy to return and a Bench target.
   // Ask のぞむ/のぞまない explicitly first (the same pattern as HUNT):
   // with only an optional Energy sheet, confirming with nothing selected
   // silently declined the whole effect and the Bench selection never
   // appeared, so the player could not tell the snipe was skipped.
   const units=eligible.reduce((n,c)=>n+selectedAttachmentUnits(card,c,plan),0);
   // Official ruling: with fewer Energy attached than the printed return
   // count (e.g. きらめく結晶 discounts the cost, or the attack is copied),
   // returning what is attached still performs the Bench damage. Only
   // zero attached Energy cannot perform it.
   const returnCount=Math.min(plan.count,units);
   const possible=o.bench.length>0&&units>0;
   if(possible)add('returnMode','CARD',[{id:'return',name:'のぞむ（エネルギーを山札にもどしてベンチにもダメージ）'},{id:'skip',name:'のぞまない（追加効果なし）'}],1,1);
   else{
    // The snipe cannot be performed at all (no Energy attached to return,
    // or no Bench target). Say so explicitly instead of skipping every
    // selection sheet silently, which looked like the Bench snipe simply
    // did not happen.
    const reasons=[...(!units?['もどせるエネルギーがない']:[]),...(!o.bench.length?['相手のベンチポケモンがいない']:[])];
    add('returnMode','CARD',[{id:'skip',name:`のぞまない（${reasons.join('・')}ため追加効果なし）`}],1,1);
   }
   cardRequest('energy',possible?eligible.map(c=>({...c,selectionUnits:selectedAttachmentUnits(card,c,plan)})):[],0,possible?Math.min(returnCount,eligible.length):0);
   if(possible){
    out.at(-1).constraints=[{kind:'exactUnits',field:'selectionUnits',target:returnCount,optional:true,error:'RETURN_ENERGY_EXACT_UNITS'}];
    out.at(-1).dependencies=[{kind:'requiresSelection',key:'returnMode',value:'return'}];
   }
   cardRequest('returnTarget',o.bench,0,Math.min(1,o.bench.length));
   // Mark Bench targets whose attack damage would be prevented (e.g. the
   // Terastal rule) so the selection screen can say so before the player
   // commits to a snipe that cannot deal damage. The choice stays legal.
   out.at(-1).candidates=out.at(-1).candidates.map(c=>{const reason=benchDamagePrevention(g,actor,c,true);return reason?{...c,benchDamagePrevention:reason}:c;});
   // Returning Energy requires naming the Bench target; declining requires
   // none. Without this dependency the UI could confirm an unmatched pair.
   if(o.bench.length)out.at(-1).dependencies=[{kind:'countFromSelection',key:'energy',threshold:1,count:1},...(possible?[{kind:'requiresSelection',key:'returnMode',value:'return'}]:[])];
  }else cardRequest('returnTarget',opp,1,1);
 }
 if(m==='ATTACK_RECYCLE_BASIC_ENERGY'&&effect.plan.counters){
  const count=p.discard.some(c=>basicEnergy(c)&&c.energyType===effect.plan.type)?1:0;
  add('targetIds','POKEMON',opp.map(c=>({instanceId:id(c),name:c.name})),count,count);
 }
 if(m==='HUNT'){
  // 「のぞむなら」search: the player explicitly chooses search or skip.
  // Skipping must not search or shuffle the deck.
  if(p.deck.length)add('searchMode','CARD',[{id:'search',name:'山札から選ぶ'},{id:'skip',name:'選ばない'}],1,1);
  deckRequest('cards',p.deck,0,2);
  if(p.deck.length)out.at(-1).dependencies=[{kind:'requiresSelection',key:'searchMode',value:'search'}];
 }
 if(m==='ADRENA_BRAIN'){
  const rocket=effect.plan.ownRocket;
  add('source','CARD',own.filter(c=>(c.damage||0)>0&&(!rocket||record(c).name.startsWith('ロケット団の'))).map(c=>({id:id(c),name:c.name,damage:c.damage||0})),1,1);
  add('target','CARD',(rocket?own:opp).map(c=>({id:id(c),name:c.name})),1,1);
  if(rocket)out.at(-1).dependencies=[{kind:'excludeSelectedField',key:'source',field:'id'}];
  add('count','COUNT',[],1,rocket?1:3,{dependencies:[{kind:'maxFromSelection',key:'source',field:'damage',divisor:10}]});
 }
 if(m==='ATTACK_TOP_DISCARD_RECOVER'){const plan=effect.plan,window=deckWindow(p.deck,plan),count=Math.min(plan.amount,window.length);deckRequest('cards',window,count,count,plan);}
 if(m==='TRAINER_TOP_SELECT_DISCARD'){
  const plan=effect.plan,window=deckWindow(p.deck,plan),count=Math.min(plan.amount,window.length);
  deckRequest('cards',window,count,count,plan);
 }
 if(['TRAINER_TOP_TYPED_SEARCH','TRAINER_TOP_POKEMON_TRAINER'].includes(m)){
  const plan=effect.plan,eligible=deckWindow(p.deck,plan).filter(c=>mixedTopCategory(c,plan));
  const distinct=m==='TRAINER_TOP_POKEMON_TRAINER';
  const limit=distinct?new Set(eligible.map(c=>mixedTopCategory(c,plan))).size:Math.min(plan.amount,eligible.length);
  deckRequest('cards',eligible,0,limit,plan);
  if(distinct){
   out.at(-1).candidates=out.at(-1).candidates.map(c=>({...c,searchCategory:mixedTopCategory(c,plan)}));
   out.at(-1).constraints=[{kind:'distinct',field:'searchCategory',error:'TOP_SEARCH_DUPLICATE_CATEGORY'}];
  }
 }
 if(topDeckEffects[m]){
  const scope=topDeckEffects[m],window=deckWindow(p.deck,scope);
  const eligible=window.filter(c=>topDeckCandidate(c,scope));
  deckRequest('cards',eligible,(scope.cardType||scope.kind)?0:Math.min(1,eligible.length),Math.min(1,eligible.length),scope);
 }
 if(['ULTRA_BALL','CYRANO','HILDA','BROCK','MEOWTH_ENTRY','POKEPAD','POFFIN','AKAMATSU'].includes(m)){
  let candidates=p.deck.filter(c=>m==='CYRANO'?c.kind==='pokemon'&&record(c).name.endsWith('ex'):m==='MEOWTH_ENTRY'?c.cardType==='SUPPORTER':m==='POKEPAD'?c.kind==='pokemon'&&!record(c).facts.rulePokemon:m==='POFFIN'?c.kind==='pokemon'&&record(c).facts.basic&&record(c).facts.hp<=70:m==='AKAMATSU'?basicEnergy(c):m==='HILDA'?c.kind==='energy'||c.kind==='pokemon'&&!record(c).facts.basic:c.kind==='pokemon');
  if(m==='ULTRA_BALL')cardRequest('discard',p.hand.filter(c=>id(c)!==id(card)),2,2);
  const max=m==='CYRANO'?3:['HILDA','BROCK','POFFIN','AKAMATSU'].includes(m)?2:1;
  deckRequest('cards',candidates,0,m==='POFFIN'?Math.min(max,benchLimit(g,p)-p.bench.length):max);
  const rules={HILDA:{kind:'distinct',field:'kind',error:'HILDA_CATEGORY_SELECTION'},AKAMATSU:{kind:'distinct',field:'energyType',error:'AKAMATSU_DIFFERENT_TYPES'},BROCK:{kind:'maxWhen',field:'basic',equals:false,max:1,error:'BROCK_EVOLUTION_OR_BASIC'}};
  if(rules[m])out.at(-1).constraints=[rules[m]];
  if(m==='AKAMATSU'){
   cardRequest('toHand',candidates,0,1);out.at(-1).dependencies=[{kind:'subset',key:'cards'},{kind:'countFromSelection',key:'cards',threshold:1,count:1}];cardRequest('attachTo',own.map(c=>({id:id(c),name:c.name})),0,1);out.at(-1).dependencies=[{kind:'countFromSelection',key:'cards',threshold:2,count:1}];
  }
 }
 if(m==='SUPPORTER_SEARCH_BY_STAGE'){
  const candidates=p.deck.filter(c=>c.kind==='pokemon'&&[0,1,2].includes(record(c).facts.stage));
  deckRequest('cards',candidates,0,new Set(candidates.map(c=>record(c).facts.stage)).size);
  out.at(-1).constraints=[{kind:'distinct',field:'stage',error:'DECK_SEARCH_DUPLICATE_STAGE'}];
 }
 if(m==='ATTACK_LIMITED_TYPE_ENERGY_ROUTE'){
  const plan=effect.plan,targets=limitedRouteTargets(p,plan);
  for(const [i,group] of plan.groups.entries()){
   const pool=targets.length?limitedRoutePool(p.deck,group):[],max=limitedRouteMax(pool,group),key='routeEnergy'+i;
   deckRequest(key,pool,0,max);
   if(group.distinct)out.at(-1).constraints=[{kind:'distinct',field:'energyType',error:'ROUTE_DISTINCT_ENERGY_TYPES'}];
   for(let j=0;j<max;j++){
    cardRequest('routeTarget'+i+'_'+j,targets,0,Math.min(1,targets.length));
    out.at(-1).dependencies=[{kind:'countFromSelection',key,threshold:j+1,count:1}];
   }
  }
 }
 if(m==='ABILITY_TOP_CARD_OPERATION'){
  if(effect.plan.mode==='peekDiscard')deckRequest('cards',p.deck.slice(0,1),0,Math.min(1,p.deck.length),{limit:1});
  else cardRequest('cards',p.hand,1,1);
 }
 if(m==='ATTACK_OPPONENT_DISCARD_ENERGY_ROUTE'){
  const pool=o.discard.filter(c=>c.kind==='energy'),max=Math.min(effect.plan.limit,pool.length);cardRequest('energy',pool,0,max);
  for(let i=0;i<max;i++){cardRequest('attachTo'+i,opp,0,Math.min(1,opp.length));out.at(-1).dependencies=[{kind:'countFromSelection',key:'energy',threshold:i+1,count:1}];}
 }
 if(m==='MASS_ENERGY_ROUTE'){
  const plan=effect.plan,targets=massRouteTargets(g,p,card,plan),pool=targets.length?massRouteEnergy(p,plan):[],max=Math.min(massRouteLimit(o,plan),plan.distinctEnergyTypes?new Set(pool.map(c=>c.energyType)).size:pool.length,plan.oneEach?targets.length:Infinity),min=plan.zone==='deck'||plan.opponentEnergyLimit?0:plan.allHolders?max:Math.min(1,max);
  if(plan.zone==='deck')deckRequest('energy',pool,min,max,(plan.topWindow||plan.windowCount)?{limit:plan.topWindow||plan.windowCount}:undefined);
  else cardRequest('energy',pool,min,max);
  if(plan.distinctEnergyTypes)out.at(-1).constraints=[{kind:'distinct',field:'energyType',error:'MASS_ROUTE_DUPLICATE_ENERGY_TYPE'}];
  if(plan.target!=='self'){
   for(let i=0;i<(plan.multi?max:1);i++){
    cardRequest('attachTo'+i,targets,0,Math.min(1,targets.length));
    out.at(-1).dependencies=[...Array.from({length:plan.oneEach?i:0},(_,n)=>({kind:'excludeSelectedField',key:'attachTo'+n,field:'id'})),{kind:'countFromSelection',key:'energy',threshold:i+1,count:1}];
   }
  }
 }
 if(m==='ABILITY_MIGHTY_CHANGE')deckRequest('cards',mightyChangePool(p),0,Math.min(1,mightyChangePool(p).length));
 if(m==='ABILITY_ENTRY_SEARCH_SELF_TOOL'){
  const pool=p.deck.filter(c=>record(c)?.category==='tool');
  deckRequest('cards',pool,0,Math.min(1,pool.length));
 }
 if(m==='TRAINER_OPPONENT_NAME_SEARCH')deckRequest('cards',opponentNameCandidates(p,o),0,Math.min(1,opponentNameCandidates(p,o).length));
 if(m==='TRAINER_TYPED_SPLIT_RECOVER'){
  const pools=typedSplitRecovery(p,effect.plan);
  for(const key of ['pokemon','energy'])cardRequest(key,pools[key],0,Math.min(effect.plan.limit,pools[key].length));
 }
 if(m==='SUPPORTER_MEGA_HEAL_RETURN_ENERGY')cardRequest('cards',own.filter(c=>isMegaEvolutionEx(c)&&c.damage>0),1,1);
 if(m==='MASS_ZONE_TRANSFER'){
  const plan=effect.plan,pool=transferWindow(p,plan).filter(c=>massTransferCandidate(c,plan));
  if(plan.discardCost)cardRequest('discardCost',p.hand.filter(c=>id(c)!==id(card)),plan.discardCost,plan.discardCost);
  const group=c=>plan.distinctBy==='category'?record(c).category:c.energyType;
  const max=Math.min(plan.limit,plan.destination==='bench'?benchLimit(g,p)-p.bench.length:plan.limit,plan.distinctBy?new Set(pool.map(group)).size:pool.length);
  if(plan.zone==='deck')deckRequest('cards',pool,0,max,plan.windowCount?{limit:plan.windowCount,bottom:plan.windowBottom}:undefined);
  else cardRequest('cards',pool,Math.min(1,max),max);
  if(plan.distinctBy){
   const request=out.at(-1),groups=new Map(pool.map(c=>[id(c),group(c)]));
   request.candidates=request.candidates.map(c=>({...c,searchGroup:groups.get(id(c))}));
   request.constraints=[{kind:'distinct',field:'searchGroup',error:'MASS_SEARCH_DUPLICATE_GROUP'}];
  }
 }
 if(m==='MASS_HAND_FLOW'&&effect.plan.mode==='optionalDiscardLimit'){
  const pool=p.hand.filter(c=>id(c)!==id(card));cardRequest('discard',pool,0,pool.length);
 }
 if(m==='MASS_HEAL_SCOPE'&&effect.plan.choice){
  const pool=scopeHealTargets(g,p,o,effect.plan).filter(c=>c.damage>0);
  cardRequest('cards',pool,Math.min(1,pool.length),Math.min(1,pool.length));
 }
 if(m==='MASS_HEAL_OWN'&&effect.plan.target==='choice'){
  const pool=massHealTargets(g,p,effect.plan).filter(c=>c.damage>0),min=Math.min(1,pool.length);
  cardRequest('cards',pool,min,min);
 }
 if(m==='ABILITY_SELF_EVOLUTION'){
  const pool=selfEvolutionPool(g,p,card,effect.plan);
  if(effect.plan.zone==='deck')deckRequest('cards',pool,1,1,effect.plan);
  else cardRequest('cards',pool,1,1);
 }
 if(m==='ABILITY_EVOLVE_MULTI_COUNTERS'){
  const count=Math.min(effect.plan.count,opp.length);cardRequest('target',opp,count,count);
 }
 if(m==='ATTACK_PEEK_OPTIONAL_DISCARD'){const top=p.deck.slice(0,1);deckRequest('peekDiscard',top,0,top.length,effect.plan);}
 if(m==='ATTACK_HAND_REVEAL_COUNT'){const pool=p.hand.filter(c=>handRevealCountCandidate(c,effect.plan));cardRequest('revealCards',pool,0,pool.length);}
 if(m==='ATTACK_BENCH_STACK_RETURN'&&!effect.plan.coin){const bench=effect.plan.side==='opponent'?o.bench:p.bench,n=Math.min(effect.plan.count||1,bench.length);cardRequest('returnBench',bench,n,n);}
 if(m==='ATTACK_OPTIONAL_RETURN_POKEMON')add('mode','CARD',[{id:'stay',name:'場に残す'},{id:'return',name:'手札にもどす'}],1,1);
 if(m==='MASS_COUNTER_GRAMMAR'){
  const plan=effect.plan;
  if(plan.mode==='allocation')add('allocation','COUNTERS',opp.map(c=>({id:id(c),name:c.name,damage:c.damage||0,hp:c.hp})),plan.amount,plan.amount);
  else if(plan.scope==='choice'){const count=Math.min(plan.count,opp.length);cardRequest('target',opp,count,count);}
 }
 if(m==='MASS_PLACE_COUNTERS'&&['choice','benchChoice'].includes(effect.plan.target)){
  const pool=effect.plan.predicate==='opponentActiveStatus'&&!specialConditions(o.active).length?[]:effect.plan.target==='benchChoice'?o.bench:opp;
  const count=Math.min(1,pool.length);cardRequest('target',pool,count,count);
 }
 if(m==='ABILITY_HAND_COST_EFFECT'){
  cardRequest('discard',p.hand.filter(c=>handCostMatches(c,effect.plan)),1,1);
  if(effect.plan.mode==='switch')cardRequest('target',o.bench,1,1);
 }
 if(m==='ABILITY_TYPED_COST_COUNTER'){
  cardRequest('discard',p.hand.filter(c=>basicEnergy(c)&&c.energyType===effect.plan.type),1,1);
  cardRequest('target',opp,1,1);
 }
 if(m==='TRAINER_SWITCH_OR_EX_V_BOOST'){
  add('mode','CARD',[{id:'boost',name:'ダメージを+30'},{id:'switch',name:'バトル場とベンチを入れ替える'}].filter(c=>c.id==='boost'||p.bench.length),1,1);
  cardRequest('ownBench',p.bench,0,Math.min(1,p.bench.length));
  if(p.bench.length)out.at(-1).dependencies=[{kind:'countWhenSelected',key:'mode',value:'switch',count:1}];
 }
 if(m==='ABILITY_SWITCH_OWN')cardRequest('ownBench',effect.plan.selfBenchOnly?p.bench.filter(c=>id(c)===id(card)):p.bench,1,1);
 if(m==='ABILITY_DARK_CHAIN_SWITCH')cardRequest('ownBench',darkChainTargets(g,p),1,1);
 if(['ABILITY_SEARCH_TYPED_EVOLUTION','TRAINER_SEARCH_TERA'].includes(m)){
  const pool=p.deck.filter(c=>typedEvolutionOrTera(c,effect.plan));
  deckRequest('cards',pool,0,Math.min(effect.plan.limit,pool.length));
 }
 if(m==='TRAINER_SWITCH_BOTH'){
  cardRequest('opponentBench',o.bench,1,1);
  if(p.bench.length)cardRequest('ownBench',p.bench,1,1);
 }
 if(m==='SUPPORTER_ROCKET_SWITCH_BOTH'){
  cardRequest('ownBench',p.bench.filter(c=>record(c).name.startsWith('ロケット団の')),1,1);
  if(o.bench.length)cardRequest('opponentBench',o.bench,1,1);
 }
 if(m==='SUPPORTER_BASIC_SWITCH_CONFUSE')cardRequest('opponentBench',o.bench.filter(c=>record(c).facts.basic),1,1);
 if(m==='SUPPORTER_SWITCH_EX_HEAL')cardRequest('ownBench',p.bench,1,1);
 if(m==='SUPPORTER_SWITCH_THEN_DRAW_TO_LIMIT')cardRequest('ownBench',p.bench,1,1);
 if(m==='DISCARD_TO_SEARCH_DISTINCT_CATEGORIES'){
  const plan=effect.plan,category=distinctSearchCategory,candidates=p.deck.filter(c=>plan.categories.includes(category(c)));
  if(!plan.discardAll)cardRequest('discard',p.hand.filter(c=>id(c)!==id(card)),plan.cost,plan.cost);
  deckRequest('cards',candidates,0,new Set(candidates.map(category)).size);
  const request=out.at(-1);
  request.candidates=request.candidates.map(c=>({...c,searchCategory:category(c)}));
  request.constraints=[{kind:'distinct',field:'searchCategory',error:'DECK_SEARCH_DUPLICATE_CATEGORY'}];
 }
 if(m==='SEARCH_MEGA_EVOLUTION_EX')deckRequest('cards',p.deck.filter(isMegaEvolutionEx),0,1);
 if(m==='DISCARD_ONE_DRAW_OPP_BENCH')cardRequest('discard',p.hand.filter(c=>id(c)!==id(card)),1,1);
 if(m==='SUPPORTER_DISCARD_ONE_DRAW_TO_SIX')cardRequest('discard',p.hand.filter(c=>id(c)!==id(card)),1,1);
 if(m==='REPELLENT'&&effect.plan.attackOptional&&o.bench.length)add('opponentSwitch','CARD',[{id:'do',name:'入れ替える'},{id:'skip',name:'入れ替えない'}],1,1);
 if(m==='ATTACK_CHOSEN_DECK_ORDER')add('mode','CARD',[{id:'own',name:'自分の山札'},{id:'opponent',name:'相手の山札'}],1,1);
 if(m==='DECK_ORDER_SELECT'){
  const plan=effect.plan,deck=(plan.side==='own'?p:o).deck,count=Math.min(plan.count,deck.length),pool=plan.search?deck:deck.slice(0,count);
  if(plan.search)deckRequest('cards',pool,count,count);
  else {cardRequest('cards',pool,count,count);if(actor==='you'||g.onlineSeatSymmetric)out.at(-1).inspection={privateTo:actor,cards:copy(pool)};}
  if(plan.peekShuffle&&count)add('peekShuffle','CARD',[{id:'shuffle',name:'山札を切る'},{id:'keep',name:'そのままにする'}],1,1);
 }
 if(m==='SUPPORTER_ORDERED_BOTTOM_DRAW')cardRequest('cards',p.hand.filter(c=>id(c)!==id(card)),effect.plan.count,effect.plan.count);
 if(m==='RECYCLE_BASIC_ENERGY')cardRequest('cards',p.discard.filter(basicEnergy),1,Math.min(effect.plan.amount,p.discard.filter(basicEnergy).length));
 if(m==='ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS'){
  const candidates=specialConditions(p.active).map(status=>({id:status,name:specialConditionNames[status]}));
  const count=Math.min(1,candidates.length);
  add('statusChoice','CARD',candidates,count,count);
 }
 if(m==='HEAL_AND_CLEAR_STATUS'){
  cardRequest('cards',healStatusTargets(p,effect.plan),1,1);
  if(effect.plan.oneStatus){
   const statuses=specialConditions(p.active);
   if(statuses.length>1)add('status','CARD',statuses.map(status=>({id:status,name:specialConditionNames[status]})),1,1);
  }
 }
 if(m==='RECOVER_NON_RULE_AND_ENERGY'){const pool=p.discard.filter(nonRuleRecovery);cardRequest('cards',pool,1,Math.min(effect.plan.amount,pool.length));}
 if(m==='HEAL_LOW_HP_FULL')cardRequest('cards',own.filter(c=>lowHpHeal(c,effect.plan)),1,1);
 if(m==='ATTACK_PRIZE_BONUS_DISCARD'){const pool=card.energyCards||[];const count=Math.min(1,pool.length);cardRequest('energy',pool,count,count);}
 if(m==='RECOVER_TYPED_DISCARD'){const pool=p.discard.filter(c=>typedRecoveryCandidate(c,effect.plan));cardRequest('cards',pool,1,Math.min(effect.plan.amount,pool.length));}
 if(m==='RECOVER_BASIC_ENERGY')cardRequest('cards',p.discard.filter(basicEnergy),1,Math.min(effect.plan.amount,p.discard.filter(basicEnergy).length));
 if(m==='STRETCHER')cardRequest('cards',p.discard.filter(c=>c.kind==='pokemon'||basicEnergy(c)),1,1);
 if(['SWITCH','BOSS','ABILITY_EVOLVE_FORCE_SWITCH'].includes(m)){
  const pool=m==='SWITCH'?p.bench:o.bench;
  cardRequest('bench',m==='ABILITY_EVOLVE_FORCE_SWITCH'&&effect.plan.maxRemainingHp?pool.filter(c=>c.hp-(c.damage||0)>0&&c.hp-(c.damage||0)<=effect.plan.maxRemainingHp):pool,1,1);
 }
 if(m==='ENERGY_SWITCH'){
  cardRequest('energy',own.flatMap(c=>(c.energyCards||[]).filter(basicEnergy).map(e=>({...e,containerId:id(c)}))),1,1);cardRequest('attachTo',own.map(c=>({id:id(c),name:c.name})),1,1);out.at(-1).dependencies=[{kind:'excludeSelectedField',key:'energy',field:'containerId'}];
 }
 if(m==='HEAL_DAMAGE')cardRequest('cards',own.filter(c=>(c.damage||0)>0),1,1);
 if(m==='COIN_FORCE_SWITCH')cardRequest('bench',o.bench,1,1);
 if(m==='TRAINER_RETURN_OWN_STACK')cardRequest('cards',stackReturnTargets(g,p,effect.plan),1,1);
 if(m==='TRAINER_HEAL_DISCARD_ENERGY'){
  const holders=own.filter(c=>c.damage>0);cardRequest('holder',holders,1,1);
  for(const [i,h] of holders.entries())if(h.energyCards.length){
   cardRequest('energy'+i,h.energyCards,0,1);out.at(-1).dependencies=[{kind:'countWhenSelected',key:'holder',value:id(h),count:1}];
  }
 }
 if(m==='TRAINER_TOP_ORDER_OR_BOTTOM'){
  const pool=p.deck.slice(0,effect.plan.count);
  add('mode','CARD',[{id:'top',name:'好きな順で山札の上へ'},{id:'bottom',name:'切って山札の下へ'}],1,1);
  cardRequest('cards',pool,0,pool.length);
  out.at(-1).dependencies=[{kind:'countWhenSelected',key:'mode',value:'top',count:pool.length}];
  if(actor==='you'||g.onlineSeatSymmetric)out.at(-1).inspection={privateTo:actor,cards:copy(pool)};
 }
 if(m==='TRAINER_RETURN_OPPONENT_ENERGY')cardRequest('energy',opp.flatMap(c=>c.energyCards||[]),1,1);
 if(m==='TRAINER_SWITCH_MOVE_ENERGY'){
  const pool=p.active?.energyCards||[],max=effect.plan.optional?pool.length:Math.min(1,pool.length);
  cardRequest('bench',p.bench,1,1);cardRequest('energy',pool,effect.plan.optional?0:max,max);
 }
 if(m==='TRAINER_DECK_DISCARD')deckRequest('cards',p.deck,0,Math.min(effect.plan.limit,p.deck.length));
 if(m==='TRAINER_DISCARD_FIELD_CARDS'){
  const plan=effect.plan,pool=fieldDiscardPool(g,p,o,plan);
  if(plan.costType)cardRequest('discardCost',fieldDiscardCost(p,card,plan),1,1);
  if(plan.mode==='opponentHolder'){
   const holders=fieldDiscardHolders(pool);cardRequest('holder',holders,1,1);
   for(const [i,holder] of holders.entries())for(const zone of ['tools','energyCards']){
    const candidates=pool.filter(x=>x.holder===holder&&x.zone===zone).map(x=>x.card);
    if(!candidates.length)continue;
    cardRequest(zone+i,candidates,0,1);
    out.at(-1).dependencies=[{kind:'countWhenSelected',key:'holder',value:id(holder),count:1}];
   }
  }else if(plan.mode!=='opponentAll')cardRequest('cards',pool.map(x=>({...x.card,attachedTo:x.holder?.name,ownerId:x.owner.id})),1,Math.min(plan.limit,pool.length));
 }
 if(m==='TRAINER_DISCARD_SPECIAL_ENERGY')cardRequest('energy',opp.flatMap(c=>(c.energyCards||[]).filter(e=>effect.plan.anyEnergy||e.isSpecial)),1,1);
 if(m==='HAMMER'){const energies=opp.flatMap(c=>c.energyCards||[]);cardRequest('energy',energies,energies.length?1:0,1);}
 if(m==='ROSA'){
  cardRequest('cards',p.discard.filter(basicEnergy),0,2);cardRequest('attachTo',own.filter(c=>record(c).facts.stage===2).map(c=>({id:id(c),name:c.name})),1,1);
 }
 return out;
}
function selected(action,key){
 const x=action.selections?.[key];
 assert(x===undefined||Array.isArray(x),'INVALID_REFERENCE_SELECTION_TYPE:'+key);
 return x||[];
}
function verifyRequests(g,actor,card,effect,action){
 const req=requests(g,actor,card,effect);
 if(effect.plan.mechanic==='ENERGY_SWITCH'){const source=field(player(g,actor)).find(c=>(c.energyCards||[]).some(e=>id(e)===selected(action,'energy')[0]));assert(!source||id(source)!==selected(action,'attachTo')[0],'ENERGY_SWITCH_SAME_POKEMON');}
 for(const original of req){
  const r=Selection.resolve(original,req,action.selections);
  if(r.kind==='COUNTERS'){
   const allocation=action.selections?.allocation;assert(allocation&&typeof allocation==='object'&&!Array.isArray(allocation),'COUNTER_ALLOCATION_REQUIRED');
   const entries=Object.entries(allocation);assert(entries.every(([key,n])=>r.candidates.some(c=>c.id===key)&&Number.isInteger(n)&&n>=0)&&entries.reduce((s,[,n])=>s+n,0)===r.min&&r.min===r.max,'INVALID_COUNTER_ALLOCATION');continue;
  }
  if(r.kind==='COUNT'){const n=action.selections?.count;assert(Number.isInteger(n)&&n>=r.min&&n<=r.max,'INVALID_COUNTER_COUNT');continue;}
  const ids=r.kind==='POKEMON'?(action.targetIds||[]):selected(action,r.key);
  assert(ids.length>=r.min&&ids.length<=r.max&&new Set(ids).size===ids.length&&ids.every(i=>r.candidates.some(c=>(c.id||c.instanceId)===i)),'INVALID_REFERENCE_SELECTION:'+r.key);
  for(const rule of r.constraints||[])assert(Selection.allows(r.candidates,ids,[rule]),rule.error||'INVALID_SELECTION_CONSTRAINT');
 }
 if(effect.plan.mechanic==='TRAINER_SWITCH_OR_EX_V_BOOST'){
  const mode=selected(action,'mode')[0],bench=selected(action,'ownBench');
  assert(bench.length===(mode==='switch'?1:0),'SUPPORTER_MODE_TARGET_MISMATCH');
 }
 const m=effect.plan.mechanic,p=player(g,actor),cards=selected(action,'cards').map(i=>p.deck.find(c=>id(c)===i));
 if(m==='ATTACK_DISCARD_ENERGY_EFFECT')assert(exactEnergyEffectSelection(card,effect.plan,selected(action,'energy')),'INVALID_ENERGY_EFFECT_SELECTION');
 if(m==='ATTACK_RETURN_DEFENDER_ENERGY')assert(validDefenderEnergyReturn(opponent(g,actor).active,effect.plan,selected(action,'energy')),'INVALID_DEFENDER_ENERGY_RETURN');
 if(m==='ATTACK_RETURN_ENERGY_SPREAD'){
  const plan=effect.plan,other=opponent(g,actor),picked=selected(action,'energy'),targets=selected(action,'returnTarget');
  if(plan.optional){
   const chosen=picked.map(i=>(card.energyCards||[]).find(c=>id(c)===i));
   assert(chosen.every(Boolean),'RETURN_ENERGY_NOT_ATTACHED');
   // The explicit のぞむ/のぞまない gate must agree with the coupled pair:
   // のぞむ requires the exact Energy return, のぞまない requires neither.
   const mode=selected(action,'returnMode')[0];
   if(mode==='return')assert(chosen.length>0,'RETURN_ENERGY_MODE_MISMATCH');
   if(mode==='skip')assert(!chosen.length&&!targets.length,'RETURN_ENERGY_MODE_MISMATCH');
   if(chosen.length){
    // Return as many as are attached, up to the printed count (official
    // ruling for cost discounts and copied attacks).
    const available=(card.energyCards||[]).reduce((n,c)=>n+selectedAttachmentUnits(card,c,plan),0);
    const required=Math.min(plan.count,available);
    const supplied=chosen.reduce((n,c)=>n+selectedAttachmentUnits(card,c,plan),0);
    assert(supplied>=required&&chosen.every(c=>supplied-selectedAttachmentUnits(card,c,plan)<required),'RETURN_ENERGY_EXACT_UNITS');
   }
   assert(targets.length===(chosen.length&&other.bench.length?1:0),'RETURN_ENERGY_TARGET_MISMATCH');
  }
 }
 if(m==='TRAINER_TYPED_SPLIT_RECOVER')assert(selected(action,'pokemon').length+selected(action,'energy').length>0,'RECOVERY_SELECTION_REQUIRED');
 if(m==='MASS_ATTACHED_ENERGY_MOVE'){
  const plan=effect.plan,{pool}=attachedMovePool(p,opponent(g,actor),card,plan,action.type==='attack_turn'?g.turnNumber:null),chosen=selected(action,'energy').map(i=>pool.find(e=>id(e)===i));
  assert(chosen.every(Boolean),'INVALID_MOVE_ENERGY');
  if(plan.anyCount){assert(chosen.length<=pool.length,'MOVE_COUNT_EXCEEDED');}
  else if(plan.count===null)assert(chosen.length===pool.length,'ALL_MOVE_ENERGY_REQUIRED');
  else if(chosen.length||!plan.optional){
   const supplied=chosen.reduce((n,e)=>n+e.moveUnits,0),required=Math.min(plan.count,pool.reduce((n,e)=>n+e.moveUnits,0));
   if(!plan.upTo)assert(supplied>=required,'INSUFFICIENT_MOVE_ENERGY_UNITS');
   assert(chosen.every(e=>supplied-e.moveUnits<required),'REDUNDANT_MOVE_ENERGY');
  }
 }
 if(['ATTACK_DISCARD_MULTIPLE_SELF_ENERGY','ATTACK_RETURN_SELF_ENERGY'].includes(m)||m==='ATTACK_SPREAD_DAMAGE'&&Number.isInteger(effect.plan.discardAttached)){
  // The selection specifies physical cards, but the printed quantity counts
  // their provided Energy units (including multi-unit special Energy).
  const contribution=energy=>selectedAttachmentUnits(card,energy,effect.plan);
  const available=(card.energyCards||[]).filter(energy=>contribution(energy)>0);
  const choice=selected(action,'energy').map(ident=>available.find(e=>id(e)===ident));
  assert(choice.every(Boolean),'INVALID_SELF_ENERGY_SELECTION');
  const target=Math.min((m==='ATTACK_SPREAD_DAMAGE'?effect.plan.discardAttached:effect.plan.count),available.reduce((n,e)=>n+contribution(e),0));
  const selectedUnits=choice.reduce((n,e)=>n+contribution(e),0);
  assert(selectedUnits>=target,'INSUFFICIENT_SELECTED_ENERGY_UNITS');
  assert(choice.every(e=>selectedUnits-contribution(e)<target),
    'REDUNDANT_SELF_ENERGY_DISCARD_SELECTION');
 }
 if(m==='AKAMATSU'){
  const hand=selected(action,'toHand'),target=selected(action,'attachTo');assert(hand.length===Math.min(1,cards.length)&&hand.every(i=>cards.some(c=>id(c)===i)),'AKAMATSU_HAND_CHOICE');assert(target.length===(cards.length>1?1:0),'AKAMATSU_ATTACH_CHOICE');
 }
 if(m==='ENERGY_SWITCH'){const source=field(p).find(c=>(c.energyCards||[]).some(e=>id(e)===selected(action,'energy')[0]));assert(source&&id(source)!==selected(action,'attachTo')[0],'ENERGY_SWITCH_SAME_POKEMON');}
 if(m==='ADRENA_BRAIN'){
  const source=find(g,selected(action,'source')[0]),target=find(g,selected(action,'target')[0]);
  assert(source&&target&&(source.card.damage||0)>=action.selections.count*10,'NOT_ENOUGH_DAMAGE_COUNTERS');
  if(effect.plan.ownRocket)assert(source.player===p&&target.player===p&&source.card!==target.card&&record(source.card).name.startsWith('ロケット団の')&&action.selections.count===1,'INVALID_ROCKET_COUNTER_MOVE');
 }
}
// Activation origins come from verified text of an already compiled ability.
// Never infer executable effects from a card name or an uncompiled description.
function abilityOrigin(a){
 const text=String(a.text||'').replace(/\s+/g,'');
 if(a.plan?.selfBenchOnly)return {zones:['BENCH'],entry:false};
 if(text.startsWith('このポケモンは、ベンチにいるかぎり')||text.startsWith('このポケモンがベンチにいるかぎり'))return {zones:['BENCH'],entry:false};
 if(text.startsWith('このポケモンがバトル場にいるかぎり')||text.startsWith('このポケモンは、バトル場にいるかぎり'))return {zones:['ACTIVE'],entry:false};
 if(a.plan?.origin==='hand'||text.includes('このカードが手札にあり'))return {zones:['HAND'],entry:false};
 if(text.includes('このカードを手札からベンチに出したとき'))return {zones:['BENCH'],entry:true};
 if(a.plan?.origin==='benchReturn')return {zones:['BENCH'],entry:false};
 if(a.plan?.origin==='activeEntry')return {zones:['ACTIVE'],entry:false};
 if(['ACTIVE_OPPONENT_ABILITY_SUPPRESSION','PASSIVE_RULE_ABILITY_SUPPRESSION','PASSIVE_CHECKUP_POISON_BOOST'].includes(a.plan?.mechanic))return {zones:['ACTIVE'],entry:false};
 if(text.startsWith('このポケモンがバトル場にいるなら'))return {zones:['ACTIVE'],entry:false};
 return {zones:['ACTIVE','BENCH'],entry:false};
}
function abilityZone(p,card){return p.hand.includes(card)?'HAND':p.active===card?'ACTIVE':p.bench.includes(card)?'BENCH':null;}
function abilityCheck(g,actor,card,a,action){
 const p=player(g,actor),m=a.plan.mechanic;
 const origin=abilityOrigin(a),zone=abilityZone(p,card);
 assert(origin.zones.includes(zone),'ABILITY_SOURCE_ZONE:'+origin.zones.join('|'));
 assert(!origin.entry||card.entryWindow===g.referenceActionSequence,'BENCH_ENTRY_WINDOW_REQUIRED');
 if(a.plan.origin==='evolve')assert(card.referenceEvolutionWindow===g.referenceActionSequence,'EVOLUTION_ENTRY_WINDOW_REQUIRED');
 if(a.plan.origin==='benchReturn')assert(g.turnPlayer===actor&&card.referenceBenchReturnWindow===g.referenceActionSequence&&card.referenceBenchReturnTurn===g.turnNumber,'BENCH_RETURN_WINDOW_REQUIRED');
 if(a.plan.origin==='activeEntry')assert(g.turnPlayer===actor&&card.referenceActiveEntryWindow===g.referenceActionSequence&&card.referenceActiveEntryTurn===g.turnNumber,'ACTIVE_ENTRY_WINDOW_REQUIRED');
 if(a.plan.origin==='namedActiveEntry')assert(g.turnPlayer===actor&&card.referenceNamedActiveEntryWindow===g.referenceActionSequence&&card.referenceNamedActiveEntryTurn===g.turnNumber&&record(p.active)?.name===a.plan.entryName,'NAMED_ACTIVE_ENTRY_WINDOW_REQUIRED');
 if(a.plan.mechanic==='ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS')
  assert(p.active&&((p.active.damage||0)>0||specialConditions(p.active).length),'NO_HEAL_OR_STATUS_TARGET');
 if(a.plan.mechanic==='ABILITY_DRAW_OPTIONAL_BOTTOM')assert(p.deck.length>0,'ABILITY_DRAW_DECK_EMPTY');
 if(a.plan.requiresTera)assert(field(p).some(c=>record(c).facts.teraBenchProtection===true),'TERA_POKEMON_REQUIRED');
 if(m==='MASS_EFFECT_SEQUENCE'&&a.plan.steps.every(s=>s.op==='healSelf'))assert(card.damage>0,'ABILITY_HEAL_UNAVAILABLE');
 assert(zone==='HAND'||abilityEnabled(g,card,a),'ABILITY_SUPPRESSED');
 assert(!passive.has(m),'CONTINUOUS_ABILITY_NOT_DECLARABLE');assert(a.plan.repeated===true||!used(p,card,a),'ABILITY_ALREADY_USED');
 if(a.plan.requiresPlayedSupporter)assert(namedSupporterPlayedThisTurn(g,p,a.plan.requiresPlayedSupporter),'REQUIRED_SUPPORTER_NOT_PLAYED_THIS_TURN');
 if(m==='OPPONENT_STAGE_CHANGE')assert(trainerStageTargets(g,opponent(g,actor),'forcedDevolve').length,'NO_OPPONENT_EVOLUTION_TARGET');
 if(m==='HAND_LIMIT_DRAW_ABILITY')assert(p.hand.length<a.plan.limit&&p.deck.length>0,'HAND_LIMIT_DRAW_UNAVAILABLE');
 if(['ACTIVE_TOP_SUPPORTER_SEARCH','ACTIVE_TOP_ENERGY_SEARCH'].includes(m))assert(p.deck.length>0,'ABILITY_SEARCH_DECK_EMPTY');
 if(m==='MASS_ATTACHED_ENERGY_MOVE'){
  if(a.plan.switchBeforeMove)assert(p.active&&p.bench.includes(card),'ENTRY_SWITCH_REQUIRED');
  else assert(attachedMovePool(p,opponent(g,actor),card,a.plan).pool.length>0,'NO_ATTACHED_ENERGY_MOVE');
 }
 if(m==='ABILITY_ENTRY_DISCARD_STADIUM')assert(g.stadium,'ABILITY_STADIUM_REQUIRED');
 if(m==='ABILITY_TOP_CARD_OPERATION')assert(p.deck.length>0&&(a.plan.mode!=='swap'||p.hand.length>0),'TOP_CARD_OPERATION_UNAVAILABLE');
 if(m==='MASS_ENERGY_ROUTE'){
  assert(massRouteNamedField(p,a.plan),'MASS_ENERGY_ROUTE_NAMED_FIELD_REQUIRED');
  assert(!a.plan.requiresMegaType||field(p).some(c=>isMegaEvolutionEx(c)&&effectiveTypes(g,c).includes(a.plan.requiresMegaType)),'ROUTE_MEGA_TYPE_REQUIRED');
  assert(massRouteTargets(g,p,card,a.plan).length&&(a.plan.zone==='deck'?p.deck.length>0:massRouteEnergy(p,a.plan).length>0),'NO_MASS_ENERGY_ROUTE');
 }
 if(m==='MASS_ZONE_TRANSFER'){
  assert(a.plan.destination!=='bench'||p.bench.length<benchLimit(g,p),'BENCH_FULL');
  assert(!a.plan.emptyHand||p.hand.length===0,'SEARCH_EMPTY_HAND_REQUIRED');
  assert(!a.plan.requiresActiveAbility||record(p.active)?.abilities.some(x=>x.name===a.plan.requiresActiveAbility&&abilityEnabled(g,p.active,x)),'SEARCH_ACTIVE_ABILITY_REQUIRED');
  assert(!a.plan.requiresAttachedEnergy||energyUnits(card).length>0,'SEARCH_SOURCE_ENERGY_REQUIRED');
  assert(!a.plan.firstOwnTurn||g.turnNumber<=2,'SEARCH_FIRST_OWN_TURN_REQUIRED');
  assert(!a.plan.sharedSearchName||!p.turnLimits?.abilityNames?.[a.plan.sharedSearchName],'SHARED_SEARCH_ALREADY_USED');
  assert(a.plan.zone==='deck'?p.deck.length>0:p.discard.some(c=>massTransferCandidate(c,a.plan)),'NO_MASS_TRANSFER_SOURCE');
 }
 if(m==='MASS_HEAL_SCOPE')assert(scopeHealTargets(g,p,opponent(g,actor),a.plan).some(c=>c.damage>0),'NO_SCOPE_HEAL_TARGET');
 if(m==='MASS_HAND_FLOW')assert(handFlowAvailable(p,opponent(g,actor),a.plan),'NO_HAND_FLOW_CHANGE');
 if(m==='MASS_HEAL_OWN'){
  assert(!a.plan.requiresAttachedType||energyUnits(card).some(u=>u.includes(a.plan.requiresAttachedType)),'HEAL_SOURCE_ENERGY_REQUIRED');
  assert(!a.plan.requiresMegaType||field(p).some(c=>isMegaEvolutionEx(c)&&effectiveTypes(g,c).includes(a.plan.requiresMegaType)),'HEAL_MEGA_TYPE_REQUIRED');
  assert(massHealTargets(g,p,a.plan).some(c=>c.damage>0),'NO_MASS_HEAL_TARGET');
 }
 if(m==='MASS_PRIZE_DRAW')assert(p.deck.length>0,'ABILITY_DRAW_DECK_EMPTY');
 if(m==='ABILITY_SWITCH_OWN'){assert(p.bench.length>0,'NO_OWN_BENCH');if(a.plan.selfBenchOnly)assert(zone==='BENCH'&&p.bench.some(c=>id(c)===id(card)),'BENCH_SOURCE_REQUIRED');if(a.plan.requiresOwnMega)assert(field(p).some(isMegaEvolutionEx),'OWN_MEGA_REQUIRED');}
 if(m==='ABILITY_DARK_CHAIN_SWITCH'){
  assert(!p.turnLimits?.abilityNames?.[a.plan.sharedUseName],'DARK_CHAIN_ALREADY_USED');
  assert(p.active&&darkChainTargets(g,p).length>0,'NO_DARK_CHAIN_TARGET');
 }
 if(m==='ABILITY_COIN_ROUTE_ENERGY'){
  assert(opponent(g,actor).active?.energyCards.length,'NO_OPPONENT_ATTACHED_ENERGY');
  assert(!Object.keys(action.selections||{}).length&&action.energyId===undefined,'COIN_ENERGY_CHOICE_AFTER_FLIP');
 }
 if(['ABILITY_COIN_FORCE_SWITCH','REPELLENT'].includes(m))assert(opponent(g,actor).bench.length>0,'NO_OPPONENT_BENCH');
 if(m==='ABILITY_EVOLVE_FORCE_SWITCH')assert(opponent(g,actor).bench.some(c=>!a.plan.maxRemainingHp||(c.hp-(c.damage||0)>0&&c.hp-(c.damage||0)<=a.plan.maxRemainingHp)),'NO_OPPONENT_BENCH');
 if(m==='INSPECTED_OPPONENT_HAND_TRANSFER'&&a.plan.destination==='bench'){
  const other=opponent(g,actor);
  assert(other.hand.length>0&&other.bench.length<benchLimit(g,other),'NO_OPPONENT_HAND_BENCH_TARGET');
 }
 if(m==='DECK_ORDER_SELECT')assert(p.deck.length>0,'ABILITY_SEARCH_DECK_EMPTY');
 if(m==='ABILITY_SEARCH_TYPED_EVOLUTION')assert(p.deck.length>0,'ABILITY_SEARCH_DECK_EMPTY');
 if(m==='ABILITY_SELF_EVOLUTION')assert(selfEvolutionPool(g,p,card,a.plan).length>0,'NO_SELF_EVOLUTION_SELECTION');
 if(m==='ABILITY_DRAW_CARDS'){
  assert(p.deck.length>0,'ABILITY_DRAW_DECK_EMPTY');
  if(a.plan.requiredPrintedAttack)assert(field(p).filter(c=>record(c)?.attacks.some(move=>move.name===a.plan.requiredPrintedAttack)).length>=a.plan.requiredCount,'PRINTED_ATTACK_FIELD_REQUIREMENT');
 }
 if(m==='ABILITY_MIGHTY_CHANGE')assert(p.deck.length>0&&record(card)?.name==='イルカマン'&&card.evolutionCards?.length===1&&card.validationBase,'MIGHTY_CHANGE_SOURCE');
 if(m==='ABILITY_ENTRY_SEARCH_SELF_TOOL')assert(p.deck.length>0&&(card.tools||[]).length<toolCapacity(g,card),'ABILITY_TOOL_SEARCH_UNAVAILABLE');
 if(a.plan.requiresOwnStadium){assert(g.stadium&&g.stadiumOwner===actor,'OWN_STADIUM_REQUIRED');assert(opponent(g,actor).active,'OPPONENT_ACTIVE_REQUIRED');}
 if(m==='ABILITY_HAND_COST_EFFECT'){
  assert(p.hand.some(c=>handCostMatches(c,a.plan)),'HAND_ABILITY_COST_REQUIRED');
  assert(a.plan.mode!=='switch'||opponent(g,actor).bench.length,'NO_OPPONENT_BENCH');
  assert(a.plan.mode!=='burn'||!hasSpecialCondition(opponent(g,actor).active,'BURNED'),'ALREADY_BURNED');
 }
 if(m==='ABILITY_TYPED_COST_COUNTER')assert(p.active===card&&p.hand.some(c=>basicEnergy(c)&&c.energyType===a.plan.type),'COUNTER_COST_OR_ACTIVE_REQUIRED');
 if(m==='ABILITY_TYPED_COST_DRAW_LIMIT'){
  const plan=a.plan;
  assert((plan.zone==='attached'?card.energyCards:p.hand).some(c=>basicEnergy(c)&&c.energyType===plan.type),'TYPED_DRAW_COST_MISSING');
  assert(!plan.partnerName||field(p).some(c=>record(c).name===plan.partnerName),'TYPED_DRAW_PARTNER_REQUIRED');
  assert(!plan.sharedUseName||!p.turnLimits?.abilityNames?.[plan.sharedUseName],'SHARED_TYPED_DRAW_ALREADY_USED');
  assert(p.deck.length>0&&(plan.amount||p.hand.length-(plan.zone==='hand'?1:0)<plan.limit),'TYPED_DRAW_NOT_AVAILABLE');
 }
 if(m==='ATTACK_NAMED_DISCARD_BENCH'&&a.plan.required)assert(p.bench.length<benchLimit(g,p)&&p.discard.some(c=>discardBenchCandidate(c,a.plan)),'NO_DISCARD_BENCH_TARGET');
 if(m==='COIN_SEARCH_POKEMON')assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
 if(m==='ABILITY_DISCARD_DRAW')assert(p.hand.length>=a.plan.cost&&p.deck.length>0&&(!a.plan.bottom||p.hand.length-a.plan.cost<a.plan.limit),'ABILITY_DISCARD_DRAW_UNAVAILABLE');
 if(m==='ABILITY_ATTACH_SELF_DRAW')assert(p.hand.some(c=>basicEnergy(c)&&c.energyType===a.plan.type),'ABILITY_TYPED_ENERGY_REQUIRED');
 if(m==='ABILITY_HEAL_SELF')assert((card.damage||0)>0,'ABILITY_HEAL_UNAVAILABLE');
 if(m==='DASH')assert(p.active===card&&!p.turnLimits?.abilityNames?.DASH,'DASH_ACTIVE_AND_SHARED_LIMIT');
 if(m==='REVERSAL_DRAW')assert(wasKnockedOut(g,actor)&&!p.turnLimits?.abilityNames?.REVERSAL_DRAW,'PREVIOUS_OPPONENT_KNOCKOUT_REQUIRED');
 if(m==='MEOWTH_ENTRY')assert(card.entryWindow===g.referenceActionSequence&&!p.turnLimits?.abilityNames?.MEOWTH_ENTRY,'BENCH_ENTRY_WINDOW_REQUIRED');
 if(m==='ADRENA_BRAIN'){assert(!counterMovesPrevented(g),'COUNTER_MOVES_PREVENTED');if(a.plan.ownRocket)assert(field(p).length>1&&field(p).some(c=>record(c).name.startsWith('ロケット団の')&&(c.damage||0)>=10),'NO_ROCKET_COUNTER_MOVE');else assert(energyUnits(card).some(u=>u.includes('悪')),'DARK_ENERGY_REQUIRED');}
 if(m==='EXCITE_DIVE'){
  assert(p.bench.length<benchLimit(g,p),'BENCH_FULL');
  if(a.plan.requiresOpponentStage!==undefined)assert(field(opponent(g,actor)).some(c=>record(c)?.facts.stage===a.plan.requiresOpponentStage),'OPPONENT_STAGE_REQUIRED');
  else assert(field(p).some(c=>record(c).facts.prizeCount===3&&effectiveTypes(g,c).includes('無色')),'COLORLESS_MEGA_IN_PLAY_REQUIRED');
 }
 if(m==='ABILITY_HAND_PEEK_DISCARD')assert(zone==='HAND'&&p.deck.length>0,'HAND_PEEK_DECK_EMPTY');
 if(m==='ABILITY_BENCH_SELF_TOP')assert(zone==='BENCH'&&p.deck.length>0&&record(card).facts.basic&&!card.evolutionCards?.length,'BENCH_SELF_TOP_UNAVAILABLE');
 verifyRequests(g,actor,card,a,action);
}
function handles(action){return ['end_turn','evolve','use_stadium','attack_turn','effect_attack','attack','use_ability','play_item','play_supporter','play_stadium','attach_tool','attach_energy','retreat','resolve_reference_choice','discard_fossil'].includes(action.type);}
function referenceChoiceAction(choice,value){
 const action={type:'resolve_reference_choice'};
 if(choice.kind==='ATTACK_DEFERRED_COPY_CHOICE')return {...action,copyChoice:value,...(choice.stage==='resolve'?copy(choice.autoAction):{})};
 if(choice.kind==='ATTACK_TRAINER_COIN_CHOICE')return {...action,trainerCardId:choice.base.cardId,...(choice.autoAction.selections?{selections:copy(choice.autoAction.selections)}:{}),...(choice.autoAction.targetIds?{targetIds:copy(choice.autoAction.targetIds)}:{})};
 if(choice.kind==='ROTOM_EXCESS_TOOL')return {...action,toolId:value};
 if(choice.kind==='MULLIGAN')return {...action,drawCount:value};
 if(choice.kind==='TOOL_RETRY_BADGE')return {...action,retryDecision:value};
 if(choice.kind==='ABILITY_KO_MILL')return {...action,millDecision:value};
 if(choice.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN')return {...action,recoveryDecision:value};
 if(choice.kind==='PASSIVE_HIT_NAMED_BENCH')return {...action,deckCardId:value};
 if(choice.kind==='ABILITY_COIN_ROUTE_ENERGY')return {...action,energyId:value};
 if(choice.kind==='TOOL_END_TURN_ENERGY')return {...action,energyId:value};
 if(choice.kind==='ZERO_BENCH_DISCARD')return {...action,benchInstanceId:value};
 if(['CIRCULATOR','TOOL_HEAVY_BATON','PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(choice.kind))return {...action,...value};
 if(choice.kind==='DECK_POKEMON_SEARCH'||choice.kind==='TOOL_KO_SEARCH')return {...action,deckCardId:value};
 if(choice.kind==='ATTACK_BOTH_HAND_ENERGY')return {...action,routeChoice:value};
 if(choice.kind==='ATTACK_COIN_SELF_SWAP')return {...action,deckCardId:value};
 if(choice.kind==='ATTACK_PRIVATE_DECK_CHOICE')return {...action,deckCardId:value};
 if(['ATTACK_COIN_STATUS_CHOICE','ABILITY_COIN_CHOOSE_STATUS'].includes(choice.kind))return {...action,statusChoice:value};
 if(choice.kind==='TRAINER_COIN_COUNTER')return {...action,targetInstanceId:value};
 if(choice.kind==='TRAINER_OPPONENT_TOP_BENCH')return {...action,deckCardId:value};
 if(choice.kind==='TRAINER_PRIZE_HAND_SWAP')return {...action,prizeSwap:value};
 if(choice.kind==='TRAINER_PRIZE_AGREEMENT')return {...action,agreementChoice:value};
 if(choice.kind==='TRAINER_HP_QUIZ')return {...action,answerHp:value};
 if(choice.kind==='COIN_POST_SELECTION')return {...action,coinSelection:value};
 if(['TRAINER_HAND_TRIM','ABILITY_DRAW_OPTIONAL_BOTTOM'].includes(choice.kind))return {...action,handCardId:value};
 if(choice.kind==='TRAINER_COIN_ENERGY')return choice.energyId===null?{...action,deckCardId:value}:{...action,targetInstanceId:value};
 return {...action,benchInstanceId:value};
}
// The Stadium only waives the timing rule. Keep species, stage, turn,
 // hand identity, and other ordinary evolution legality in MobileRules.
function forestEvolutionAllowed(g,actor,action){
 if(stadium(g)!=='STADIUM_GRASS_EVOLUTION'||g.turnNumber<=2||g.turnPlayer!==actor)return false;
 const p=player(g,actor),source=field(p).find(c=>id(c)===action.targetInstanceId),next=p.hand.find(c=>id(c)===action.cardId);
 if(!source||!next||next.kind!=='pokemon'||!effectiveTypes(g,source).includes('草')||!record(next)?.facts.types.includes('草'))return false;
 if(!Number.isInteger(source.enteredTurn)||source.enteredTurn>g.turnNumber)return false;
 // Official FAQ: active Shingetsu prohibits the Stadium's early evolution.
 if(inPlay(g).some(({card})=>record(card)?.abilities.some(a=>a.name==='しんげつ'&&abilityEnabled(g,card,a))))return false;
 return source.enteredTurn===g.turnNumber||source.evolvedTurn===g.turnNumber;
}
function withForestTiming(g,actor,action,run){
 if(!forestEvolutionAllowed(g,actor,action))return run(g);
 const target=field(player(g,actor)).find(c=>id(c)===action.targetInstanceId);
 const entered=target.enteredTurn,previous=target.evolvedTurn,had=Object.prototype.hasOwnProperty.call(target,'evolvedTurn');
 target.enteredTurn=Math.min(entered,g.turnNumber-1);
 if(previous===g.turnNumber)delete target.evolvedTurn;
 let completed=false;
 try{const result=run(g);completed=true;return result;}
 finally{
  target.enteredTurn=entered;
  if(!completed||target.evolvedTurn!==g.turnNumber){if(had)target.evolvedTurn=previous;else delete target.evolvedTurn;}
 }
}
function retainEvolutionConfusion(g,before){
 if(stadium(g)!=='STADIUM_CONFUSION_RETENTION'||id(before.stadium)!==id(g.stadium))return;
 for(const p of g.players){
  const prev=player(before,p.id).active,now=p.active;
  if(!prev||!now||id(prev)!==id(now)||prev.statusCondition!=='CONFUSED'||now.statusCondition||statusGuard(g,now))continue;
  const oldStack=(prev.evolutionCards||[]).map(id),newStack=(now.evolutionCards||[]).map(id);
  if(oldStack.length===newStack.length||!oldStack.slice(0,Math.min(oldStack.length,newStack.length)).every((v,i)=>v===newStack[i]))continue;
  now.statusCondition='CONFUSED';
  if(prev.statusConditionInfo!==undefined)now.statusConditionInfo=copy(prev.statusConditionInfo);else delete now.statusConditionInfo;
  event(g,p.id,'STATUS_CONDITION',{targetInstanceId:id(now),status:'CONFUSED',retained:true,sourceOfficialCardId:record(g.stadium).officialCardId});
 }
}
function stadiumActivePlan(g){const p=record(g.stadium)?.mainPlan;return p?.mechanic==='STADIUM_ACTIVE'?p:null;}
function stadiumUseKey(g){return 'stadium:'+id(g.stadium);}
function stadiumHealTargets(p,plan){return field(p).filter(c=>(c.damage||0)>0&&(plan.mode!=='nonRuleHeal'||!record(c).facts.rulePokemon));}
function stadiumPsychicCount(g,p){return field(p).filter(c=>effectiveTypes(g,c).includes('超')).length;}
function stadiumSupporterUsed(g,actor,rocketOnly=false){
 return g.history.some(e=>{
  if(e.turnNumber!==g.turnNumber||e.player!==actor||e.type!=='supporter_used')return false;
  if(!rocketOnly)return true;
  const proof=records.get(String(e.details?.referenceOfficialCardId))||record(player(g,actor).discard.find(c=>id(c)===e.details?.cardId));
  return proof?.category==='supporter'&&proof.name.startsWith('ロケット団');
 });
}
function greatTreeEvolutionMatches(source,next,stage){
 return next?.kind==='pokemon'&&next.basic===false&&next.stage===stage&&record(next)?.facts.stage===stage&&next.evolvesFrom===(source.species||source.name)&&Number.isFinite(next.hp)&&next.hp>0&&!record(next).abilities.some(a=>a.name==='マイティソウル');
}
function greatTreeTargets(g,p){
 return field(p).filter(c=>c.kind==='pokemon'&&c.basic===true&&record(c)?.facts.stage===0&&Number.isInteger(c.enteredTurn)&&c.enteredTurn<g.turnNumber&&c.evolvedTurn!==g.turnNumber);
}
function greatTreeRequests(g,actor){
 const p=player(g,actor),targets=greatTreeTargets(g,p);
 const out=[{key:'treeTarget',kind:'CARD',min:0,max:1,candidates:copy(targets)}];
 for(const [i,target] of targets.entries()){
  const first=p.deck.filter(c=>greatTreeEvolutionMatches(target,c,1)),key='treeFirst'+i;
  out.push({key,kind:'CARD',min:0,max:Math.min(1,first.length),candidates:copy(first),dependencies:[{kind:'requiresSelection',key:'treeTarget',value:id(target)}],...((actor==='you'||g.onlineSeatSymmetric)?{inspection:{privateTo:actor,cards:copy(p.deck)}}:{})});
  for(const [j,one] of first.entries()){
   const second=p.deck.filter(c=>greatTreeEvolutionMatches(one,c,2));
   if(second.length)out.push({key:'treeSecond'+i+'_'+j,kind:'CARD',min:0,max:1,candidates:copy(second),dependencies:[{kind:'requiresSelection',key,value:id(one)}]});
  }
 }
 return out;
}
function greatTreeEvolve(g,actor,p,target,next,second){
 const base=target.validationBase||reduced(current(target));
 const i=p.deck.indexOf(next);assert(i>=0,'GREAT_TREE_CARD_MISSING');
 const action={type:'evolve',targetInstanceId:id(target),cardId:id(next)};
 // The ordinary evolution path enforces species, stage and physical identity.
 // Only the second step waives the same-turn evolution restriction.
 const old=target.evolvedTurn;
 if(second)delete target.evolvedTurn;
 p.hand.push(p.deck.splice(i,1)[0]);
 try{require('./pokeca_mobile_rules').execute(g,actor,action);}
 catch(e){const j=p.hand.findIndex(c=>id(c)===id(next));if(j>=0)p.deck.splice(i,0,p.hand.splice(j,1)[0]);if(old!==undefined)target.evolvedTurn=old;throw e;}
 target.validationBase=base;
 for(const k of ['referenceProtection','referenceBasicDamageProtection','referenceCannotAttackTurn','referenceNamedAttackLock','referenceTemporaryWeakness','referenceNextNamedDamageSet','referenceNamedNextDamageBoost','referenceCannotRetreatTurn','referenceDamageReduction','referenceIncomingDamageBoost','referenceOutgoingDamagePenalty','referenceAttackLockUntilSwitch','referenceDelayedEndTurn','referenceHandEnergyLockTurn','referenceHandEnergyTrap','referenceDelayedPrizeBonus','referenceHandEnergyEndTurn','referenceNextCostIncrease','referenceFutureTeamGuard','referenceNoWeaknessTurn','referenceEvolutionWindow'])delete target[k];
 event(g,actor,'ADD_STATE',{mechanic:'GREAT_TREE_EVOLVE',targetInstanceId:id(target),cardId:id(next),sourceOfficialCardId:record(g.stadium).officialCardId});
}
function executeGreatTree(g,actor,action){
 const p=player(g,actor),targets=greatTreeTargets(g,p),i=targets.findIndex(c=>id(c)===selected(action,'treeTarget')[0]);
 if(i>=0){
  const target=targets[i],first=p.deck.filter(c=>greatTreeEvolutionMatches(target,c,1)),j=first.findIndex(c=>id(c)===selected(action,'treeFirst'+i)[0]);
  if(j>=0){
   const one=first[j],two=p.deck.find(c=>id(c)===selected(action,'treeSecond'+i+'_'+j)[0]);
   greatTreeEvolve(g,actor,p,target,one,false);
   if(two)greatTreeEvolve(g,actor,p,target,two,true);
  }
 }
 event(g,actor,'SEARCH_DECK',{privateTo:actor,destination:'evolve'});shuffle(g,p);
}
// Stadium owns selection and shuffle; the item owner supplies legal field conversion.
function fossilStadiumPool(g,p){
 if(!fossilBridgeReady()||!p.active)return [];
 return p.deck.filter(c=>c.kind==='trainer'&&c.cardType==='ITEM'&&record(c)?.name.startsWith('古びた')&&module.exports.fossilCandidate(c));
}
function fossilStadiumSelection(g,p,plan){
 const pool=fossilStadiumPool(g,p);
 return {pool,max:Math.max(0,Math.min(plan.amount,benchLimit(g,p)-p.bench.length,pool.length))};
}
function executeFossilStadium(g,actor,p,plan,selectedIds){
 assert(fossilBridgeReady(),'FOSSIL_ITEM_BRIDGE_UNAVAILABLE');
 const {pool,max}=fossilStadiumSelection(g,p,plan);
 assert(Array.isArray(selectedIds)&&selectedIds.length<=max&&new Set(selectedIds).size===selectedIds.length&&selectedIds.every(x=>pool.some(c=>id(c)===x)),'INVALID_FOSSIL_STADIUM_SELECTION');
 for(const ident of selectedIds){
  const card=p.deck.find(c=>id(c)===ident);assert(card&&p.active&&p.bench.length<benchLimit(g,p)&&module.exports.fossilCandidate(card),'FOSSIL_STADIUM_SOURCE_CHANGED');
  module.exports.putFossilFromZone(g,p,card,'deck');
  assert(!p.deck.some(c=>id(c)===ident)&&p.bench.some(c=>id(c)===ident),'FOSSIL_STADIUM_PHYSICAL_MOVE_REQUIRED');
 }
 event(g,actor,'SEARCH_DECK',{selectedCount:selectedIds.length,destination:'bench',privateTo:p.id});
 shuffle(g,p);
}
function stadiumCanUse(g,actor){
 const plan=stadiumActivePlan(g),p=player(g,actor);
 if(!plan||g.status!=='active'||g.phase!=='main'||g.turnPlayer!==actor||g.attackUsed||g.pendingPrizeSelection||g.pendingReferenceChoice||p.turnLimits?.abilityUses?.[stadiumUseKey(g)])return false;
 switch(plan.mode){
  case 'psychicDraw':return p.deck.length>0&&p.hand.some(c=>c.kind==='energy')&&p.hand.length-1<stadiumPsychicCount(g,p);
  case 'healEnd':case 'nonRuleHeal':return stadiumHealTargets(p,plan).length>0;
  case 'lightningRecover':return p.discard.some(c=>basicEnergy(c)&&c.energyType==='雷');
  case 'fossilBench':return fossilBridgeReady()&&!!p.active&&p.deck.length>0&&p.bench.length<benchLimit(g,p);
  case 'basicBench':return p.deck.length>0&&p.bench.length<benchLimit(g,p);
  case 'greatTree':return g.turnNumber>2&&p.deck.length>0&&greatTreeTargets(g,p).length>0;
  case 'rocketDraw':return p.deck.length>0&&stadiumSupporterUsed(g,actor,true);
  case 'discardDraw':return p.deck.length>0&&p.hand.length>=plan.cost;
  case 'waterSwitch':return !!p.active&&effectiveTypes(g,p.active).includes('水')&&p.bench.some(c=>effectiveTypes(g,c).includes('水'));
  case 'marnieSearch':return p.deck.length>0;
  case 'handTop':return p.hand.length>0;
  case 'supporterHeal':return stadiumHealTargets(p,plan).length>0&&stadiumSupporterUsed(g,actor);
  default:return false;
 }
}
function stadiumActiveRequests(g,actor){
 const plan=stadiumActivePlan(g),p=player(g,actor);
 if(!plan||!stadiumCanUse(g,actor))return [];
 const request=(key,pool,min,max,inspect=false)=>[{key,kind:'CARD',min,max,candidates:copy(pool),...(inspect&&(actor==='you'||g.onlineSeatSymmetric)?{inspection:{privateTo:actor,cards:copy(p.deck)}}:{})}];
 switch(plan.mode){
  case 'psychicDraw':return request('discard',p.hand.filter(c=>c.kind==='energy'),1,1);
  case 'discardDraw':return request('discard',p.hand,plan.cost,plan.cost);
  case 'lightningRecover':{const pool=p.discard.filter(c=>basicEnergy(c)&&c.energyType==='雷');return request('cards',pool,1,Math.min(plan.amount,pool.length));}
  case 'greatTree':return greatTreeRequests(g,actor);
  case 'fossilBench':{const {pool,max}=fossilStadiumSelection(g,p,plan);return request('cards',pool,0,max,true);}
  case 'basicBench':{const pool=p.deck.filter(c=>c.kind==='pokemon'&&record(c).facts.basic);return request('cards',pool,0,Math.min(plan.amount,pool.length),true);}
  case 'marnieSearch':{const pool=p.deck.filter(c=>c.kind==='pokemon'&&record(c).name.startsWith('マリィの'));return request('cards',pool,0,Math.min(plan.amount,pool.length),true);}
  case 'waterSwitch':return request('bench',p.bench.filter(c=>effectiveTypes(g,c).includes('水')),1,1);
  case 'handTop':return request('cards',p.hand,1,1);
  default:return [];
 }
}
function checkStadiumAction(g,actor,action){
 assert(id(g.stadium)===action.sourceInstanceId&&stadiumCanUse(g,actor),'STADIUM_EFFECT_NOT_AVAILABLE');
 const req=stadiumActiveRequests(g,actor);
 assert(Object.keys(action.selections||{}).every(key=>req.some(r=>r.key===key)),'UNEXPECTED_STADIUM_SELECTION');
 assert(!action.targetIds?.length,'UNEXPECTED_STADIUM_TARGET');
 for(const original of req){const r=stadiumActivePlan(g).mode==='greatTree'?Selection.resolve(original,req,action.selections||{}):original;const chosen=selected(action,r.key);assert(chosen.length>=r.min&&chosen.length<=r.max&&new Set(chosen).size===chosen.length&&chosen.every(i=>r.candidates.some(c=>id(c)===i)),'INVALID_STADIUM_SELECTION:'+r.key);}
}
function executeStadiumAction(g,actor,action){
 checkStadiumAction(g,actor,action);
 const p=player(g,actor),plan=stadiumActivePlan(g),source=g.stadium,ids=key=>selected(action,key);
 p.turnLimits||={};p.turnLimits.abilityUses||={};p.turnLimits.abilityUses[stadiumUseKey(g)]=true;
 g.history.push({turnNumber:g.turnNumber,player:actor,type:'stadium_used',details:{sourceInstanceId:id(source),sourceOfficialCardId:record(source).officialCardId,mode:plan.mode}});
 switch(plan.mode){
  case 'psychicDraw':moveChosen(g,p,'hand',ids('discard'),'discard',false);draw(g,p,stadiumPsychicCount(g,p)-p.hand.length);break;
  case 'discardDraw':moveChosen(g,p,'hand',ids('discard'),'discard',false);draw(g,p,plan.amount);break;
  case 'rocketDraw':draw(g,p,plan.amount);break;
  case 'healEnd':case 'nonRuleHeal':case 'supporterHeal':for(const mon of stadiumHealTargets(p,plan))heal(g,actor,mon,plan.amount);break;
  case 'lightningRecover':moveChosen(g,p,'discard',ids('cards'),'hand');break;
  case 'greatTree':executeGreatTree(g,actor,action);break;
  case 'fossilBench':executeFossilStadium(g,actor,p,plan,ids('cards'));break;
  case 'basicBench':searchSelectedDeck(g,actor,p,ids('cards'),{destination:'bench'});break;
  case 'marnieSearch':searchSelectedDeck(g,actor,p,ids('cards'));break;
  case 'waterSwitch':chooseBenchSwitch(g,actor,p,ids('bench')[0]);break;
  case 'handTop':{const i=p.hand.findIndex(c=>id(c)===ids('cards')[0]),c=p.hand.splice(i,1)[0];p.deck.unshift(c);event(g,actor,'RETURN_TO_DECK',{cardIds:[id(c)],fromZone:'hand',position:'top',privateTo:actor});break;}
  default:throw Error('UNKNOWN_STADIUM_ACTIVE_MODE');
 }
 refresh(g);functions().Core.resolveKnockouts(g,actor);
 if(plan.endTurn&&g.status==='active'&&!g.pendingReferenceChoice&&!g.pendingPrizeSelection)requestEndTurn(g,actor);
 else if(plan.endTurn&&g.status==='active')g.referenceAttackTurnPending=actor;
}
function stadiumActions(g,actor){
 if(!stadiumCanUse(g,actor))return [];
 const r=record(g.stadium);
 // Reuse the existing declaration menu renderer and request picker. This
 // action is not a Pokémon Ability, and is not subject to Ability lock.
 return [{kind:'ability',label:'スタジアム：'+r.name,action:{type:'use_stadium',sourceInstanceId:id(g.stadium)},requests:stadiumActiveRequests(g,actor),referenceEffect:{name:r.name,effectId:'stadium:'+r.officialCardId,plan:r.mainPlan,text:r.text}}];
}
function openingAttackAllowed(g,actor,action){
 if(!g.referenceEffectValidation||action.type!=='attack_turn'||g.turnPlayer!==actor)return false;
 const mon=player(g,actor).active,effect=mon&&attackForAction(g,mon,action);
 return Boolean(effect&&(effect.plan?.firstTurnAllowed||enabledAbilities(g,mon).some(a=>a.plan.mechanic==='PASSIVE_EARLY_ATTACK')));
}
function alternateEvolutionAllowed(g,actor,target,child){
 if(!g.referenceEffectValidation||g.turnPlayer!==actor||!field(player(g,actor)).includes(target))return false;
 const next=record(child);
 return Boolean(next?.facts.rulePokemon&&next.name.endsWith('ex')&&enabledAbilities(g,target).some(a=>a.plan.mechanic==='PASSIVE_ALTERNATE_EVOLUTION'&&next.facts.evolvesFrom===a.plan.baseName));
}
function earlyEvolutionAllowed(g,actor,target){
 if(!g.referenceEffectValidation||g.turnPlayer!==actor||target.evolvedTurn===g.turnNumber)return false;
 const own=player(g,actor),ownField=field(own);
 if(!ownField.includes(target))return false;
 if(inPlay(g).some(({card})=>record(card)?.abilities.some(a=>a.name==='しんげつ'&&abilityEnabled(g,card,a))))return false;
 return enabledAbilities(g,target).some(a=>a.plan.mechanic==='PASSIVE_EARLY_EVOLUTION'&&
  (a.plan.opponentActiveEx?record(opponent(g,actor).active)?.name.endsWith('ex'):a.plan.requiredPartner?ownField.some(c=>record(c)?.name===a.plan.requiredPartner):target===own.active));
}

const trainerCoinBypass=new WeakSet();
const trainerCoinTypes=new Set(['play_item','play_supporter','play_stadium','attach_tool']);
function trainerCoinActive(g,actor){return g.referenceTrainerCoinGate?.turn===g.turnNumber&&g.referenceTrainerCoinGate.target===actor;}
function trainerCoinPairRequests(req){return req.filter(r=>['stadiumPartner','swapPair'].includes(r.key));}
function trainerCoinBase(action){
 const a={type:action.type,cardId:action.cardId};
 if(action.type==='attach_tool')a.targetInstanceId=action.targetInstanceId;
 if(action.selections?.stadiumPartner||action.selections?.swapPair)a.selections={...Object.fromEntries(Object.entries(action.selections).filter(([k])=>['stadiumPartner','swapPair'].includes(k)))};
 return a;
}
function trainerCoinPairIds(g,actor,base){
 const p=player(g,actor),card=p.hand.find(c=>id(c)===base.cardId),plan=record(card)?.mainPlan;
 assert(card&&plan&&trainerCoinTypes.has(base.type),'TRAINER_COIN_CARD_MISSING');
 const key=plan.paired?'stadiumPartner':plan.pairRequired?'swapPair':null;
 const pair=key?selected(base,key):[];
 assert(key?pair.length===1:!Object.keys(base.selections||{}).length,'TRAINER_COIN_PAIR_REQUIRED');
 if(key){const pool=key==='stadiumPartner'?stadiumPartners(p,card):swapPairPool(p,card,plan);assert(pool.some(c=>id(c)===pair[0]),'TRAINER_COIN_PAIR_INVALID');}
 return [id(card),...pair];
}
function trainerCoinFullOption(g,actor,base){
 const card=player(g,actor).hand.find(c=>id(c)===base.cardId);
 assert(card,'TRAINER_COIN_CARD_MISSING');
 const req=requests(g,actor,card,{plan:record(card).mainPlan});
 return {action:copy(base),requests:req.filter(r=>!['stadiumPartner','swapPair'].includes(r.key))};
}
function trainerCoinCheck(g,actor,action){
 trainerCoinBypass.add(g);
 try{return preflight(g,actor,action);}finally{trainerCoinBypass.delete(g);}
}
function trainerCoinChoice(g,actor,base){
 const option=trainerCoinFullOption(g,actor,base);
 const autoAction=completeAction(g,actor,option);
 return {kind:'ATTACK_TRAINER_COIN_CHOICE',playerId:actor,turn:g.turnNumber,base:copy(base),requests:option.requests,autoAction,options:[base.cardId]};
}
function trainerCoinResolvedAction(choice,action){
 assert(action.trainerCardId===choice.base.cardId,'TRAINER_COIN_SOURCE_CHANGED');
 const base=copy(choice.base),selections={...(action.selections||{}),...(base.selections||{})};
 return {...base,...(Object.keys(selections).length?{selections}:{}),...(action.targetIds?{targetIds:action.targetIds}:{})};
}
function trainerCoinStart(g,actor,action){
 const base=trainerCoinBase(action),p=player(g,actor),cards=trainerCoinPairIds(g,actor,base);
 const heads=coin(g,actor,{mechanic:'ATTACK_TRAINER_COIN_GATE',cardIds:cards,trainerType:base.type});
 if(!heads){
  for(const ident of cards){const i=p.hand.findIndex(c=>id(c)===ident);assert(i>=0,'TRAINER_COIN_CARD_CHANGED');p.discard.push(p.hand.splice(i,1)[0]);}
  event(g,actor,'DISCARD',{mechanic:'ATTACK_TRAINER_COIN_GATE',cardIds:cards,fromZone:'hand',notUsed:true});
  return;
 }
 g.pendingReferenceChoice=trainerCoinChoice(g,actor,base);
}

function handActionLocked(p,key,turn){return p.referenceHandActionLocks?.[key]===turn;}
const aceSpecOfficialPrints=new Set(["45208","45212","45217","45279","45280","45281","45320","45373","45640","45641","45642","45783","45784","45792","45929","45930","45938","46033","46035","46040","46197","46220","46281","46285","46293","46435","46437","46438","46803","46807","46809","46810","46813","46820","46845","46848","47195","47202","47220","47870","47881","47888","47890","48274","48300","49349","49358","49362","49363","49366","49372","49374","49377","49380","49387","49396","49400","49403","49407","49456","49457"]);
function aceSpecPrint(card){
 const r=record(card);return !!r&&(r.aceSpec===true||aceSpecOfficialPrints.has(String(r.officialCardId)));
}
function aceSpecHandLocked(g,actor,card){
 return aceSpecPrint(card)&&field(opponent(g,actor)).some(holder=>
  (holder.tools||[]).length>0&&enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_ACE_SPEC_HAND_LOCK'));
}
function handEnergyAllowed(g,p,target,energy){return !aceSpecHandLocked(g,p.id,energy)&&target.referenceHandEnergyLockTurn!==g.turnNumber&&(!energy.isSpecial||!handActionLocked(p,'specialEnergy',g.turnNumber));}
function preflight(g,actor,action){
 if(!g.referenceEffectValidation)return null;
 try{
  if(g.referenceRngState!==undefined)assert(Number.isInteger(g.referenceRngState)&&g.referenceRngState>=0&&g.referenceRngState<=0xffffffff,'INVALID_REFERENCE_RNG_STATE');
  if(g.pendingReferenceChoice&&action.type!=='take_prizes'){
   const choice=g.pendingReferenceChoice;
   assert(action.type==='resolve_reference_choice'&&choice.playerId===actor,'REFERENCE_CHOICE_REQUIRED');
   if(choice.kind==='ATTACK_DEFERRED_COPY_CHOICE'){lateCopyValidateChoice(g,choice,action);return {handled:true,errors:[]};}
   if(choice.kind==='ATTACK_TRAINER_COIN_CHOICE'){
    const actual=trainerCoinResolvedAction(choice,action),state={...g};delete state.pendingReferenceChoice;
    const checked=trainerCoinCheck(state,actor,actual);assert(checked?.handled&&!checked.errors.length,checked?.errors.join(';')||'TRAINER_COIN_RESOLUTION_INVALID');return {handled:true,errors:[]};
   }
   const matching=choice.options.some(value=>{
    const expected=referenceChoiceAction(choice,value);
    return Object.keys(expected).every(key=>expected[key]===action[key]);
   });
   assert(matching,'INVALID_REFERENCE_CHOICE');
   return {handled:true,errors:[]};
  }
  const automatic=unconnectedAutomatic(g);if(automatic)throw Error('UNCONNECTED_EFFECT:'+JSON.stringify(automatic));
  const p=player(g,actor),o=opponent(g,actor);
  if(['evolve','bench_basic','play_active_basic'].includes(action.type)){
   const entering=p.hand.find(c=>id(c)===action.cardId);
   assert(!mightySoulRestricted(entering),'MIGHTY_SOUL_ENTRY_RESTRICTED');
   assert(!handPokemonEntryLocked(g,p,entering),'POKEMON_HAND_ENTRY_LOCKED');
  }
  if(action.type==='attack_turn')assert(!handActionLocked(p,'attack',g.turnNumber),'ALL_ATTACKS_LOCKED_THIS_TURN');
  if(action.type==='evolve')assert(!handActionLocked(p,'evolve',g.turnNumber),'HAND_EVOLUTION_LOCKED_THIS_TURN');
  if(action.type==='play_stadium')assert(!handActionLocked(p,'stadium',g.turnNumber),'HAND_STADIUM_LOCKED_THIS_TURN');
  if(g.referenceRepeatAttack?.phase==='ready')assert(['attack_turn','end_turn'].includes(action.type),'REPEAT_ATTACK_OR_END_TURN_REQUIRED');
  if(!handles(action))return {handled:false,errors:[]};
  assert(g.status==='active'&&g.phase==='main'&&g.turnPlayer===actor&&!g.attackUsed,'REFERENCE_ACTION_NOT_ALLOWED');
  if(action.referenceTrainerCoinStart||trainerCoinTypes.has(action.type)&&trainerCoinActive(g,actor)&&!trainerCoinBypass.has(g)){
   assert(action.referenceTrainerCoinStart===true&&trainerCoinTypes.has(action.type)&&trainerCoinActive(g,actor)&&!trainerCoinBypass.has(g),'TRAINER_COIN_START_REQUIRED');
   const base=trainerCoinBase(action);
   assert(!action.targetIds&&Object.keys(action.selections||{}).every(k=>['stadiumPartner','swapPair'].includes(k)),'TRAINER_COIN_PREMATURE_SELECTION');
   trainerCoinPairIds(g,actor,base);
   const candidate=completeAction(g,actor,trainerCoinFullOption(g,actor,base)),checked=trainerCoinCheck(g,actor,candidate);
   assert(checked?.handled&&!checked.errors.length,checked?.errors.join(';')||'TRAINER_COIN_NOT_LEGAL');return {handled:true,errors:[]};
  }
  if(action.type==='end_turn'){assert(!g.pendingPrizeSelection,'PRIZE_SELECTION_REQUIRED');return {handled:true,errors:[]};}
  if(action.type==='attack'||action.type==='effect_attack')throw Error('REFERENCE_ATTACK_TURN_ACTION_REQUIRED');
  if(action.type==='attack_turn'){
   const mon=p.active,a=attackForAction(g,mon,action);assert(mon&&a,'ATTACK_MISSING');requirePlan(mon,a);
   assert(g.turnNumber!==1||openingAttackAllowed(g,actor,action),'FIRST_PLAYER_FIRST_TURN_ATTACK');assert(!a.plan.secondFirstTurn||g.turnNumber===2,'SECOND_PLAYER_FIRST_TURN_REQUIRED');assert(!(a.plan.noSecondPlayerFirstTurn&&g.turnNumber===2),'SECOND_PLAYER_FIRST_TURN_ATTACK_RESTRICTED');assert(mon.referenceCannotAttackTurn!==g.turnNumber,'ATTACK_DISABLED_THIS_TURN');assert(!(mon.referenceNamedAttackLock?.turn===g.turnNumber&&mon.referenceNamedAttackLock.attackName===a.name),'NAMED_ATTACK_LOCKED_THIS_TURN');assert(mon.referenceAttackLockUntilSwitch?.attackName!==a.name,'ATTACK_LOCKED_UNTIL_SWITCH');
   const energyLock=p.referenceEnergyThresholdLock;
   assert(energyLock?.turn!==g.turnNumber||energyLock.exemptIds.includes(id(mon))||energyUnits(mon).length>energyLock.maxEnergy,'ATTACK_DISABLED_BY_ENERGY_THRESHOLD');
   if(a.plan.previousNamedAttack)assert(!previousDeclaredNamedAttack(g,actor,a.plan.previousNamedAttack),'PREVIOUS_NAMED_ATTACK_LOCK');
   if(a.plan.requiresPreviousOwnNamedAttack)assert(previousDeclaredNamedAttack(g,actor,a.plan.name,id(mon)),'PREVIOUS_OWN_NAMED_ATTACK_REQUIRED');
   assert(!['ASLEEP','PARALYZED'].includes(mon.statusCondition),'ATTACK_BLOCKED_BY_STATUS');
   if(!a.cost.every(t=>[...basicTypes,'無色'].includes(t)))stop(mon,a,'UNREVIEWED_ENERGY_SYMBOL');
   // Continuous Rocket Team ability: include the attacking Pokemon itself.
   // Suppressed abilities must not block a legitimate attack.
   for(const ability of enabledAbilities(g,mon)){
    if(ability.plan.mechanic==='PASSIVE_CONTEXT_ATTACK_GATE'){
     const plan=ability.plan;
     const eligible=plan.mode==='ownHand'?p.hand.length>=plan.required:field(opponent(g,actor)).some(c=>record(c).name.endsWith('ex')||/V(?:MAX|STAR)?$/.test(record(c).name));
     assert(eligible,'CONTEXT_ATTACK_REQUIREMENT');
    }
    if(ability.plan.mechanic==='PASSIVE_ROCKET_TEAM_ATTACK_GATE'){
     const available=field(p).filter(c=>record(c).name.startsWith('ロケット団の')).length;
     assert(available>=ability.plan.required,'ROCKET_TEAM_ATTACK_REQUIREMENT');
    }
   }
   assert(pays(mon,cost(g,mon,a)),'INSUFFICIENT_VERIFIED_ENERGY');verifyRequests(g,actor,mon,a,action);

  }else if(action.type==='use_stadium'){
   checkStadiumAction(g,actor,action);
  }else if(action.type==='evolve'){
   const errors=withForestTiming(copy(g),actor,action,state=>require('./pokeca_mobile_rules').check(state,actor,action));assert(!errors.length,errors.join(' / '));
  }else if(action.type==='use_ability'){
   const mon=[...field(p),...p.hand].find(c=>id(c)===action.sourceInstanceId),a=record(mon)?.abilities.find(a=>a.effectId===action.abilityId);assert(mon&&a,'ABILITY_MISSING');requirePlan(mon,a);abilityCheck(g,actor,mon,a,action);
  }else if(action.type==='attach_energy'){
   const card=p.hand[action.cardIndex],mon=action.target==='active'?p.active:p.bench[action.target],r=record(card);assert(card?.kind==='energy'&&mon&&!p.normalEnergyAttached,'ENERGY_ATTACHMENT_NOT_ALLOWED');
   assert(handEnergyAllowed(g,p,mon,card),'HAND_ENERGY_ATTACHMENT_LOCKED_THIS_TURN');
   if(!connected(r?.mainPlan))stop(card,{name:r?.name||card.name},'SPECIAL_ENERGY_EFFECT_NOT_CONNECTED');if(r.mainPlan.mechanic==='ROCKET_ENERGY')assert(record(mon).name.startsWith('ロケット団の'),'ROCKET_POKEMON_ONLY');
   verifyHandAttachBench(g,actor,card,mon,action);
  }else if(action.type==='discard_fossil'){
   assert(field(p).some(c=>id(c)===action.sourceInstanceId&&fossilInPlay(c)),'FOSSIL_DISCARD_TARGET');
  }else if(action.type==='retreat'){
   assert(!fossilInPlay(p.active),'FOSSIL_CANNOT_RETREAT');
   assert(p.active&&p.bench.some(c=>id(c)===action.benchInstanceId)&&!g.retreatUsed,'RETREAT_NOT_ALLOWED');
   assert(p.active.referenceCannotRetreatTurn!==g.turnNumber&&!poisonRetreatLocked(g,p,p.active),'RETREAT_DISABLED_THIS_TURN');
   assert(!['ASLEEP','PARALYZED'].includes(p.active.statusCondition),'STATUS_PREVENTS_RETREAT');
   const energies=action.energyIds||[],available=(p.active.energyCards||[]).filter(c=>energies.includes(id(c)));
   assert(new Set(energies).size===energies.length&&available.length===energies.length,'RETREAT_ENERGY_IDS');
   // Validate against the effective retreat cost, not the cached field:
   // generation, the legality guard and execution each see a different
   // snapshot of the cache, and a cost-changing aura entering or leaving
   // play mid-turn otherwise makes every payment simultaneously too
   // little (for one reader) and too much (for another).
   const required=effectiveRetreatCost(g,p,p.active);
   const count=energyUnits({...p.active,energyCards:available}).length;assert(count>=required&&(required>0||energies.length===0),'RETREAT_PAYMENT');
   for(let i=0;i<available.length;i++)assert(energyUnits({...p.active,energyCards:available.filter((_,j)=>i!==j)}).length<required,'RETREAT_EXCESS_PAYMENT');
  }else {
   const card=p.hand.find(c=>id(c)===action.cardId),r=record(card);assert(card&&r,'HAND_CARD_MISSING');requirePlan(card,{name:r.name,plan:r.mainPlan});
   assert(!aceSpecHandLocked(g,actor,card),'ACE_SPEC_HAND_LOCKED');
   if(action.type==='attach_tool'){assert(!activeTrainerLocked(g,actor,'tool'),'TOOL_LOCKED');assert(card.kind==='tool'&&field(p).some(c=>id(c)===action.targetInstanceId&&(c.tools||[]).length<toolCapacity(g,c)),'TOOL_ATTACHMENT_NOT_ALLOWED');}
   if(action.type==='play_item'){assert(card.cardType==='ITEM','ITEM_NOT_ALLOWED');assert(!itemLocked(g,actor),'ITEM_LOCKED');}
   if(action.type==='play_supporter')assert(!g.referenceSupporterLock?.some(x=>x.playerId===actor&&x.turnNumber===g.turnNumber),'SUPPORTER_LOCKED_THIS_TURN');
   if(action.type==='play_supporter')assert(card.cardType==='SUPPORTER'&&(g.turnNumber!==1||r.mainPlan.mechanic==='SUPPORTER_FIRST_TURN_DISCARD_HAND_DRAW'||r.mainPlan.firstTurnAllowed===true)&&!p.turnLimits?.supporterUsed,'SUPPORTER_NOT_ALLOWED');
   if(action.type==='play_stadium'){assert(!activeTrainerLocked(g,actor,'stadium'),'STADIUM_LOCKED');assert(stadiumPlacementAllowed(g,card,r.mainPlan,record(g.stadium)?.name),'STADIUM_NOT_ALLOWED');}
   const m=r.mainPlan.mechanic;
   if(m==='TRAINER_PRIZE_AGREEMENT'){assert(!g.pendingPrizeSelection,'PRIZE_SELECTION_PENDING');prizeLayout(p);prizeLayout(o);}
   if(m==='TRAINER_PRIZE_HAND_SWAP'){assert(!g.pendingPrizeSelection,'PRIZE_SELECTION_PENDING');assert(hiddenPrizeOptions(o).length||o.hand.length,'NO_PRIZE_OR_HAND_TO_INSPECT');}
   if(m==='TRAINER_RESET_PRIZES'){assert(!g.pendingPrizeSelection,'PRIZE_SELECTION_PENDING');prizeLayout(p);}
   if(m==='TRAINER_ATTACK_PRIZE_BONUS')assert(trainerPrizeCondition(p,o,r.mainPlan),'TRAINER_PRIZE_CONDITION');
   if(m==='TRAINER_STAGE_CHANGE')assert(trainerStageTargets(g,p,r.mainPlan.mode).length>0,'NO_STAGE_CHANGE_TARGET');
   if(m==='TRAINER_EX_ATTACK_PROTECTION')assert(o.prizes<=2&&field(p).length>0,'OPPONENT_PRIZES_MUST_BE_TWO_OR_LESS');
   if(m==='TRAINER_OGERPON_SWAP'){const plan=r.mainPlan;assert(field(p).some(c=>swapBasicCandidate(c,plan))&&p.discard.some(c=>swapBasicCandidate(c,plan)),'OGERPON_SWAP_NOT_ALLOWED');if(plan.pairRequired)assert(swapPairPool(p,card,plan).length>0,'SWAP_PAIR_REQUIRED');}
   if(m==='TRAINER_OPPONENT_TOP_BENCH')assert(o.deck.length>0&&o.bench.length<benchLimit(g,o),'OPPONENT_TOP_BENCH_NOT_ALLOWED');
   if(m==='TRAINER_TOP_TYPED_BENCH')assert(g.turnNumber>2&&p.deck.length>0&&p.bench.length<5,'TOP_TYPED_BENCH_NOT_ALLOWED');
   if(m==='TRAINER_HP_QUIZ')assert(p.hand.some(c=>c.kind==='pokemon'&&Number.isInteger(record(c)?.facts.hp))&&(p.deck.length||o.deck.length),'NO_HP_QUIZ_TARGET_OR_DRAW');
   if(m==='TRAINER_COIN_ENERGY')assert(p.deck.length>0&&field(p).length>0,'NO_ENERGY_SEARCH');
   if(m==='TRAINER_POKEMON_EXCHANGE')assert(p.hand.some(c=>c.kind==='pokemon'),'NO_POKEMON_TO_EXCHANGE');
   if(m==='TRAINER_HAND_TRIM')assert(o.hand.length>r.mainPlan.limit||r.mainPlan.both&&p.hand.length-1>r.mainPlan.limit,'NO_HAND_TRIM_TARGET');
   if(m==='SUPPORTER_DISCARD_ONE_DRAW_TO_SIX')
    assert(p.hand.some(c=>id(c)!==id(card)),'SUPPORTER_DISCARD_COST_REQUIRED');
   if(m==='SUPPORTER_ORDERED_BOTTOM_DRAW')assert(p.hand.filter(c=>id(c)!==id(card)).length>=r.mainPlan.count,'SUPPORTER_BOTTOM_COST_REQUIRED');
   if(r.mainPlan.secondFirstTurn)assert(g.turnNumber===2,'SECOND_PLAYER_FIRST_TURN_REQUIRED');
   if(m==='TRAINER_RETURN_OWN_STACK')assert(stackReturnTargets(g,p,r.mainPlan).length>0,'NO_RETURN_STACK_TARGET');
   if(m==='TRAINER_SCOPED_ATTACK_BOOST'&&r.mainPlan.onlyHandCard)assert(p.hand.length===1&&id(p.hand[0])===id(card),'ONLY_HAND_CARD_REQUIRED');
   if(m==='TRAINER_HEAL_DISCARD_ENERGY')assert(field(p).some(c=>c.damage>0),'NO_DAMAGED_POKEMON');
   if(m==='TRAINER_TOP_ORDER_OR_BOTTOM')assert(p.deck.length>0,'TOP_SEARCH_DECK_EMPTY');
   if(m==='TRAINER_RETURN_OPPONENT_ENERGY')assert(field(o).some(c=>c.energyCards?.length),'NO_OPPONENT_ENERGY_TARGET');
   if(m==='DISCARD_TO_SEARCH_DISTINCT_CATEGORIES'){
    if(!r.mainPlan.discardAll)assert(p.hand.length-1>=r.mainPlan.cost,'HAND_DISCARD_COST_REQUIRED');
    else assert(p.hand.length>1||p.deck.length>0,'NO_DISCARD_OR_SEARCH_POSSIBLE');
    assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   }
   if(m==='MASS_ATTACHED_ENERGY_MOVE')assert(attachedMovePool(p,o,card,r.mainPlan).pool.length>0,'NO_ATTACHED_ENERGY_MOVE');
   if(m==='MASS_ENERGY_ROUTE'){
    assert(massRouteTargets(g,p,card,r.mainPlan).length&&(r.mainPlan.zone==='deck'?p.deck.length>0:massRouteEnergy(p,r.mainPlan).length>0),'NO_MASS_ENERGY_ROUTE');
    if(r.mainPlan.requiresTera)assert(field(p).some(c=>record(c).facts.teraBenchProtection===true),'TERA_POKEMON_REQUIRED');
   }
   if(m==='SUPPORTER_MEGA_HEAL_RETURN_ENERGY')assert(field(p).some(c=>isMegaEvolutionEx(c)&&c.damage>0),'NO_DAMAGED_MEGA_EVOLUTION_EX');
   if(r.mainPlan.previousKnockoutType)assert(wasTypedKnockout(g,actor,r.mainPlan.previousKnockoutType),'PREVIOUS_TYPED_KNOCKOUT_REQUIRED');
   if(m==='TRAINER_TYPED_KO_RESET')assert(p.hand.length>1||p.deck.length||o.hand.length||o.deck.length,'NO_HAND_RESET_POSSIBLE');
   if(r.mainPlan.previousKnockout)assert(wasKnockedOut(g,actor),'PREVIOUS_OPPONENT_KNOCKOUT_REQUIRED');
   if(m==='MASS_ZONE_TRANSFER'){
    if(r.mainPlan.discardCost)assert(p.hand.filter(c=>id(c)!==id(card)).length>=r.mainPlan.discardCost,'HAND_DISCARD_COST_REQUIRED');
    assert(!r.mainPlan.onlyHandCard||p.hand.length===1&&id(p.hand[0])===id(card),'SEARCH_ONLY_HAND_CARD_REQUIRED');
    assert(r.mainPlan.zone==='deck'?p.deck.length>0:p.discard.some(c=>massTransferCandidate(c,r.mainPlan)),'NO_MASS_TRANSFER_SOURCE');
   }
   if(m==='MASS_HEAL_SCOPE')assert(scopeHealTargets(g,p,o,r.mainPlan).some(c=>c.damage>0),'NO_SCOPE_HEAL_TARGET');
   if(m==='MASS_HAND_FLOW')assert(handFlowAvailable(p,o,r.mainPlan),'NO_HAND_FLOW_CHANGE');
   if(m==='MASS_HEAL_OWN')assert(massHealTargets(g,p,r.mainPlan).some(c=>c.damage>0),'NO_MASS_HEAL_TARGET');
   if(m==='TRAINER_FOSSIL_BASIC')assert(p.active&&p.bench.length<benchLimit(g,p)&&fossilCandidate(card),'FOSSIL_BENCH_NOT_ALLOWED');
   if(m==='TRAINER_OPPONENT_NAME_SEARCH')assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(m==='TRAINER_TYPED_SPLIT_RECOVER'){const pools=typedSplitRecovery(p,r.mainPlan);assert(pools.pokemon.length+pools.energy.length>0,'NO_TYPED_RECOVERY_SOURCE');}
   if(m==='TRAINER_DRAW_END_DISCARD')assert(p.deck.length>0,'DRAW_DECK_EMPTY');
   if(m==='MASS_PRIZE_DRAW')assert(p.deck.length>0,'DRAW_DECK_EMPTY');
   if(m==='SEARCH_BASIC_TO_BENCH_ATTACK'&&r.mainPlan.trainer)assert(p.deck.length>0&&p.bench.length<benchLimit(g,p),'NO_BASIC_BENCH_SEARCH_POSSIBLE');
   if(m==='DECK_ORDER_SELECT')assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(m==='TRAINER_SEARCH_TERA')assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(m==='TRAINER_SWITCH_MOVE_ENERGY')assert(p.active&&p.bench.length>0,'NO_OWN_BENCH');
   if(['TRAINER_DRAW_RETURN_SELF','TRAINER_DECK_DISCARD'].includes(m))assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(m==='TRAINER_DISCARD_FIELD_CARDS'){
    assert(fieldDiscardPool(g,p,o,r.mainPlan).length>0,'NO_FIELD_DISCARD_TARGET');
    if(r.mainPlan.costType)assert(fieldDiscardCost(p,card,r.mainPlan).length>0,'FIELD_DISCARD_COST_REQUIRED');
    fieldDiscardSelection(g,p,o,card,r.mainPlan,action);
   }
   if(m==='TRAINER_DISCARD_SPECIAL_ENERGY')assert(field(o).some(c=>(c.energyCards||[]).some(e=>r.mainPlan.anyEnergy||e.isSpecial)),'NO_OPPONENT_ENERGY_TARGET');
   if(m==='TRAINER_OPPONENT_ACTIVE_STATUSES')assert(trainerActiveStatusChanges(o.active,r.mainPlan),'NO_NEW_ACTIVE_SPECIAL_CONDITION');
   if(m==='TRAINER_BOTH_ACTIVE_CONFUSE')assert(trainerConfusionTargets(g,p,o,r.mainPlan).length>0,'NO_ELIGIBLE_ACTIVE_CONFUSION_TARGET');
   if(m==='TRAINER_SWITCH_BOTH')assert(o.bench.length>0,'NO_OPPONENT_BENCH');
   if(m==='SUPPORTER_ROCKET_SWITCH_BOTH')assert(record(p.active).name.startsWith('ロケット団の')&&p.bench.some(c=>record(c).name.startsWith('ロケット団の')),'ROCKET_SWITCH_REQUIREMENT');
   if(m==='SUPPORTER_BASIC_SWITCH_CONFUSE')assert(o.bench.some(c=>record(c).facts.basic),'NO_OPPONENT_BASIC_BENCH');
   if(m==='SUPPORTER_SWITCH_EX_HEAL')assert(p.bench.length>0,'NO_OWN_BENCH');
   if(m==='SUPPORTER_SWITCH_THEN_DRAW_TO_LIMIT')assert(p.bench.length>0,'NO_OWN_BENCH');
   if(m==='SUPPORTER_SEARCH_BY_STAGE')assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(m==='INSPECTED_OPPONENT_HAND_TRANSFER')assert(o.hand.length>0,'NO_OPPONENT_HAND_TO_INSPECT');
   if(m==='SUPPORTER_NON_RULE_DISCARD_DRAW')assert(p.deck.length>0&&p.hand.some(c=>c.kind==='pokemon'&&!record(c).facts.rulePokemon),'NO_NON_RULE_DRAW_COST');
   if(m==='DISCARD_ONE_DRAW_OPP_BENCH')assert(p.hand.some(c=>id(c)!==id(card)),'SUPPORTER_DISCARD_COST_REQUIRED');
   if(m==='HEAL_ACTIVE_DAMAGE'){assert(p.active&&(p.active.damage||0)>0,'NO_DAMAGED_ACTIVE_POKEMON');assert(!r.mainPlan.minimumEnergy||energyUnits(p.active).length>=r.mainPlan.minimumEnergy,'ACTIVE_ENERGY_MINIMUM_REQUIRED');}
   if(m==='HEAL_AND_CLEAR_STATUS')assert(healStatusTargets(p,r.mainPlan).length>0,'NO_HEAL_OR_STATUS_TARGET');
   if(m==='RECYCLE_BASIC_ENERGY')assert(p.discard.some(basicEnergy),'NO_RECOVERABLE_BASIC_ENERGY');
   if(['DISCARD_DECK_TOP','SEARCH_MEGA_EVOLUTION_EX','COIN_SEARCH_POKEMON'].includes(m))assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');
   if(['TRAINER_TOP_SELECT_DISCARD','TRAINER_TOP_TYPED_SEARCH','TRAINER_TOP_POKEMON_TRAINER'].includes(m))assert(p.deck.length>0,'TOP_SEARCH_DECK_EMPTY');
   if(m==='RECOVER_NON_RULE_AND_ENERGY')assert(p.discard.some(nonRuleRecovery),'NO_RECOVERABLE_NON_RULE_CARD');
   if(m==='HEAL_LOW_HP_FULL')assert(field(p).some(c=>lowHpHeal(c,r.mainPlan)),'NO_LOW_HP_HEAL_TARGET');
   if(m==='RECOVER_TYPED_DISCARD')assert(p.discard.some(c=>typedRecoveryCandidate(c,r.mainPlan)),'NO_RECOVERABLE_TYPED_CARD');if(m==='RECOVER_BASIC_ENERGY')assert(p.discard.some(basicEnergy),'NO_RECOVERABLE_BASIC_ENERGY');if(m==='DISCARD_HAND_DRAW')assert(p.deck.length>0||p.hand.some(c=>id(c)!==id(card)),'NO_DISCARD_OR_DRAW_POSSIBLE');if(m==='HEAL_DAMAGE')assert(field(p).some(c=>c.damage>0),'NO_DAMAGED_POKEMON');if(m==='COIN_FORCE_SWITCH')assert(o.bench.length>0,'NO_OPPONENT_BENCH');if(m==='HAMMER')assert(field(o).some(c=>c.energyCards.length),'NO_OPPONENT_ENERGY');if(m==='REPELLENT')assert(o.bench.length>0,'NO_OPPONENT_BENCH');if(m==='POFFIN')assert(p.bench.length<benchLimit(g,p),'BENCH_FULL');if(['ULTRA_BALL','CYRANO','HILDA','BROCK','POKEPAD','POFFIN','AKAMATSU','TOP_SUPPORTER_SEARCH'].includes(m))assert(p.deck.length>0,'NO_DECK_SEARCH_POSSIBLE');if(m==='RED_CARD')assert(o.prizes<=3,'OPPONENT_PRIZES_MUST_BE_THREE_OR_LESS');
   if(m==='UNFAIR')assert(wasKnockedOut(g,actor),'PREVIOUS_OPPONENT_KNOCKOUT_REQUIRED');
   if(m==='ROSA')assert(p.prizes>o.prizes,'MORE_REMAINING_PRIZES_REQUIRED');
   if(['play_item','play_supporter'].includes(action.type))verifyRequests(g,actor,card,{plan:r.mainPlan},action);
  }
  return {handled:true,errors:[]};
 }catch(e){return {handled:handles(action),errors:[e.message]};}
}
function bench(g,p,card,fromHand,zone=fromHand?'hand':'deck'){
 assert(!mightySoulRestricted(card),'MIGHTY_SOUL_ENTRY_RESTRICTED');
 const index=p[zone].findIndex(c=>id(c)===id(card));assert(index>=0&&p.bench.length<benchLimit(g,p),'BENCH_SOURCE');
 p[zone].splice(index,1);Object.assign(card,{cardId:id(card),damage:0,energies:[],energyCards:[],enteredTurn:g.turnNumber});p.bench.push(card);onBench(g,p,card,fromHand);
}
function onBench(g,p,card,fromHand){
 if(p.turnLimits?.referenceSwapAbilityNames)delete p.turnLimits.referenceSwapAbilityNames[id(card)];
 for(const key of Object.keys(p.turnLimits?.abilityUses||{}))if(key.startsWith(id(card)+':'))delete p.turnLimits.abilityUses[key];
 card.entryWindow=fromHand?g.referenceActionSequence+1:-1;
 if(stadium(g)==='RUINS'&&record(card).facts.basic&&!effectiveTypes(g,card).includes('悪'))counters(g,p.id,card,2,{sourceType:'STADIUM'});
}
function moveChosen(g,p,zone,ids,destination,reveal=true){
 assert(Array.isArray(ids)&&new Set(ids).size===ids.length,'DUPLICATE_ZONE_SELECTION');
 const moved=ids.map(ident=>{const c=p[zone].find(x=>id(x)===ident);assert(c,'SELECTED_CARD_MISSING');assert((zone!=='discard'||!['hand','deck'].includes(destination)||discardReturnAllowed(c))&&discardRecoveryAllowed(c,{zone,destination}),'DISCARD_RETURN_PROHIBITED');return c;});
 for(const c of moved){p[zone].splice(p[zone].indexOf(c),1);p[destination].push(c);}
 if(reveal)event(g,p.id,'REVEAL',{cardIds:ids,toPlayer:opponent(g,p.id).id});event(g,p.id,destination==='hand'?'ADD_TO_HAND':destination==='discard'?'DISCARD':'RETURN_TO_DECK',{cardIds:ids,fromZone:zone,...(!reveal?{privateTo:p.id}:{})});return moved;
}
function discardHandAndDraw(g,actor,p,amount){
 const cards=p.hand.splice(0);
 p.discard.push(...cards);
 event(g,actor,'DISCARD',{cardIds:cards.map(id)});
 draw(g,p,amount);
}
function searchSelectedDeck(g,actor,owner,selectedIds,{destination='hand',reveal=true}={}){
 assert(Array.isArray(selectedIds)&&new Set(selectedIds).size===selectedIds.length,'DECK_SEARCH_DUPLICATE_SELECTION');
 const selected=selectedIds.map(ident=>owner.deck.find(c=>id(c)===ident));
 assert(selected.every(Boolean),'DECK_SEARCH_SELECTION_CHANGED');
 if(destination==='hand')moveChosen(g,owner,'deck',selectedIds,'hand',reveal);
 else if(destination==='discard')moveChosen(g,owner,'deck',selectedIds,'discard',true);
 else if(destination==='bench')for(const card of selected)bench(g,owner,card,false);
 else throw Error('DECK_SEARCH_DESTINATION_INVALID');
 event(g,actor,'SEARCH_DECK',{selectedCount:selectedIds.length,destination,privateTo:owner.id});
 shuffle(g,owner);
}
function inspectDeckTopToHand(g,p,scope,chosenIds){
 assert(chosenIds.length<=1,'DECK_INSPECTION_SELECTION_COUNT_INVALID');
 const top=p.deck.splice(0,scope.limit);
 const chosen=top.find(c=>id(c)===chosenIds[0]);
 assert(!chosenIds.length||(chosen&&topDeckCandidate(chosen,scope)),'DECK_INSPECTION_SELECTION_CHANGED');
 if(chosen)p.hand.push(chosen);
 const rest=top.filter(c=>c!==chosen);
 if(scope.remainder==='shuffleBottom'){
  for(let i=rest.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[rest[i],rest[j]]=[rest[j],rest[i]];}
  event(g,p.id,'SHUFFLE_DECK',{scope:'inspectedRemainder',count:rest.length});
  event(g,p.id,'RETURN_TO_DECK',{bottomOnly:true,count:rest.length});
 }
 p.deck.push(...rest);
 if(chosen&&scope.reveal)event(g,p.id,'REVEAL',{cardIds:[id(chosen)],toPlayer:opponent(g,p.id).id});
 event(g,p.id,'ADD_TO_HAND',{cardIds:chosen?[id(chosen)]:[],...(!scope.reveal?{privateTo:p.id}:{}),fromZone:'deck'});
 if(scope.remainder==='shuffle')shuffle(g,p);
}
function resolveMixedTop(g,actor,p,plan,chosenIds){
 const top=p.deck.splice(0,plan.limit);
 const chosen=chosenIds.map(ident=>top.find(c=>id(c)===ident));
 assert(chosen.every(c=>c&&mixedTopCategory(c,plan)),'TOP_SEARCH_SELECTION_CHANGED');
 p.hand.push(...chosen);
 p.deck.push(...top.filter(c=>!chosenIds.includes(id(c))));
 event(g,actor,'SEARCH_DECK',{selectedCount:chosenIds.length,inspectedCount:top.length,privateTo:actor});
 if(chosen.length)event(g,actor,'REVEAL',{cardIds:chosenIds,toPlayer:opponent(g,actor).id});
 event(g,actor,'ADD_TO_HAND',{cardIds:chosenIds,fromZone:'deck'});
 shuffle(g,p);
}
function finishAttack(g,actor){
 if(g.status==='finished'){lateCopyReturnWindow(g);delete g.referenceLateCopyResolved;delete g.referenceAttackTurnPending;delete g.pendingReferenceChoice;return;}
 g.attackUsed=true;g.referenceAttackTurnPending=actor;
 // A return-to-zone attack must promote its own replacement before resolving
 // the defender's knockout (official Speed Break ruling). Preserve that choice
 // instead of allowing Core.resolveKnockouts to overwrite it.
 if(g.pendingReferenceChoice?.kind==='PROMOTE'&&g.pendingReferenceChoice.playerId===actor&&!player(g,actor).active){g.referenceAttackAwaitingPromotion=true;return;}
 delete g.referenceAttackAwaitingPromotion;
 if(g.pendingReferenceChoice?.kind==='COIN_POST_SELECTION')return;
 if(g.pendingReferenceChoice&&(g.pendingReferenceChoice.kind==='ATTACK_DEFERRED_COPY_CHOICE'||g.referenceLateCopyResolved))return;
 if(g.pendingReferenceChoice?.kind==='ABILITY_COIN_FORCE_SWITCH'&&g.pendingReferenceChoice.attackCoin||g.pendingReferenceChoice?.kind==='SWITCH'&&g.pendingReferenceChoice.attackEffectId||['ATTACK_COIN_BENCH_KNOCKOUT','ATTACK_COIN_BENCH_RETURN','ATTACK_COIN_STATUS_CHOICE','ATTACK_PRIVATE_DECK_CHOICE','ATTACK_BOTH_HAND_ENERGY','ATTACK_COIN_SELF_SWAP'].includes(g.pendingReferenceChoice?.kind)||g.pendingReferenceChoice?.kind==='TRAINER_OPPONENT_TOP_BENCH'&&g.pendingReferenceChoice.effectId||g.pendingReferenceChoice?.kind==='DECK_POKEMON_SEARCH'&&g.pendingReferenceChoice.searchMode==='bench'||g.pendingReferenceChoice?.kind==='TRAINER_HAND_TRIM'&&g.pendingReferenceChoice.effectId)return;
 lateCopyReturnWindow(g);delete g.referenceLateCopyResolved;
 while(g.referenceReactions?.length){
  const reaction=g.referenceReactions.shift(),attacker=find(g,reaction.attackerId);
  if(reaction.kind==='ABILITY_KO_MILL'){
   const holder=find(g,reaction.holderId);
   if(!holder||holder.player.id!==reaction.playerId||holder.player.active!==holder.card||holder.card.damage<holder.card.hp||!enabledAbilities(g,holder.card).some(a=>a.effectId===reaction.effectId&&a.plan.mechanic==='ABILITY_EVOLVE_OR_KO_MILL'))continue;
   g.pendingReferenceChoice={...reaction,options:['use','skip']};return;
  }
  if(['PASSIVE_TEAM_KO_ENERGY_RETURN','PASSIVE_HIT_NAMED_BENCH'].includes(reaction.kind)){
   const choice={...reaction,...(reaction.kind==='PASSIVE_HIT_NAMED_BENCH'?{picked:[]}:{})};choice.options=finalHitOptions(g,choice);
   if(choice.options.some(v=>v!==null)){g.pendingReferenceChoice=choice;return;}
   if(choice.kind==='PASSIVE_HIT_NAMED_BENCH'&&choice.options.includes(null))finishFinalHit(g,choice,{deckCardId:null});
   continue;
  }
  if(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(reaction.kind)){
 const choice={...reaction,...(reaction.kind==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE'?{moved:0,benchInstanceId:null}:{})};choice.options=postHitEnergyOptions(g,choice);
 if(choice.options.some(o=>o.energyId!==null)){g.pendingReferenceChoice=choice;return;}
 continue;
}
  if(reaction.kind==='TOOL_HEAVY_BATON'){
   const choice={...reaction,moved:0};choice.options=heavyBatonOptions(g,choice);
   if(choice.options.length){g.pendingReferenceChoice=choice;return;}
   continue;
  }
  if(reaction.kind==='TOOL_KO_SEARCH'){
   const plan=toolKoSearchPlan(g,reaction);
   if(!plan)continue;
   const owner=player(g,reaction.playerId);
   if(!owner.deck.length){searchSelectedDeck(g,owner.id,owner,[],{reveal:false});continue;}
   const choice={...reaction,selectedIds:[]};
   choice.options=toolKoSearchOptions(owner,choice);
   g.pendingReferenceChoice=choice;return;
  }
  if(reaction.kind==='ATTACHED_ACTIVE_HIT'){
   const owner=player(g,reaction.playerId);
   if(reaction.drawCount)draw(g,owner,reaction.drawCount);
   if(attacker&&reaction.counterCount)command(g,owner.id,{command:'PLACE_DAMAGE_COUNTERS',counterCount:reaction.counterCount},{targetIds:[id(attacker.card)],sourceType:'TRAINER',actionType:'TRAINER'});
   if(attacker&&reaction.status&&attacker.player.active===attacker.card){
    applySpecialStatus(g,owner.id,attacker.card,reaction.status,{sourceOfficialCardId:reaction.sourceOfficialCardId});
   }
   if(reaction.consume){
    const holder=find(g,reaction.holderId)?.card,i=holder?.tools?.findIndex(t=>id(t)===reaction.attachmentId)??-1;
    if(i>=0){owner.discard.push(holder.tools.splice(i,1)[0]);event(g,owner.id,'DISCARD',{cardIds:[reaction.attachmentId],sourceOfficialCardId:reaction.sourceOfficialCardId});}
   }
   event(g,owner.id,'ADD_STATE',{mechanic:reaction.kind,sourceOfficialCardId:reaction.sourceOfficialCardId});
   continue;
  }
  if(!attacker)continue;
  if(reaction.kind==='ACTIVE_HIT_RETALIATION'){
   if(reaction.coinKnockout){
    const heads=coin(g,reaction.playerId,{mechanic:'PASSIVE_ACTIVE_HIT_RETALIATION',sourceInstanceId:reaction.sourceInstanceId,targetInstanceId:id(attacker.card),effectId:reaction.effectId});
    if(heads)markDirectKnockout(g,reaction.playerId,attacker.card,'PASSIVE_ACTIVE_HIT_RETALIATION',false,true);
   }else if(reaction.status){
    if(attacker.player.active!==attacker.card||fossilStatusImmune(attacker.card)||opponentPokemonEffectBlocked(g,reaction.playerId,attacker.card))continue;
    applySpecialStatus(g,reaction.playerId,attacker.card,reaction.status,{effectId:reaction.effectId,mechanic:'PASSIVE_ACTIVE_HIT_RETALIATION'});
   }else{
    counters(g,reaction.playerId,attacker.card,reaction.counterCount);
    event(g,reaction.playerId,'ADD_STATE',{mechanic:reaction.mechanic||'PASSIVE_ACTIVE_HIT_RETALIATION',targetInstanceId:id(attacker.card),counterCount:reaction.counterCount,effectId:reaction.effectId});
   }
   continue;
  }
  const choices=attacker.card.energyCards.flatMap(e=>attacker.player.bench.filter(c=>c!==attacker.card).map(c=>({energyId:id(e),benchInstanceId:id(c)})));
  if(choices.length){g.pendingReferenceChoice={...reaction,options:choices};return;}
 }
 delete g.referenceReactions;
 applyAttackPrizeReductions(g,actor);
 // Both sides must finish the knockout/prize sequence before deciding the winner.
 const coinRetaliation=g.history.some(h=>h.turnNumber===g.turnNumber&&h.details?.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&h.details?.directKnockout===true);
 resolveAbilityKnockouts(g,actor,{selfKnockout:coinRetaliation});
 if(g.status==='finished'){delete g.referenceAttackTurnPending;delete g.pendingReferenceChoice;return;}
 if(!g.pendingPrizeSelection&&!g.pendingReferenceChoice)continueAttackTurn(g,actor);
}
function chooseBenchSwitch(g,actor,owner,selectedId){
 assert(owner&&owner.active,'SWITCH_ACTIVE_REQUIRED');
 assert(owner.bench.some(c=>id(c)===selectedId),'SWITCH_BENCH_TARGET_INVALID');
 const origin=trainerEffectOrigins.get(g);
 if(origin?.actor===actor&&trainerEffectBlocked(g,actor,owner.bench.find(c=>id(c)===selectedId),origin.category))return false;
 switchMon(g,owner,selectedId);
 event(g,actor,'SELECT_BENCH_SWITCH',{playerId:owner.id,benchInstanceId:selectedId});
}
function allCounterTokens(side){return field(side).flatMap(mon=>Array.from({length:Math.floor(mon.damage/10)},(_,i)=>({id:id(mon)+'-counter-'+i,name:mon.name+'のダメカン '+(i+1),sourceId:id(mon)})));}
function benchCounterTokens(side){
 return side.bench.flatMap(mon=>Array.from({length:Math.floor(mon.damage/10)},(_,i)=>({id:id(mon)+'-counter-'+i,name:mon.name+'のダメカン '+(i+1),sourceId:id(mon)})));
}
function counterMovesPrevented(g){
 return inPlay(g).some(({card})=>enabledAbilities(g,card).some(a=>a.plan.mechanic==='PASSIVE_COUNTER_MOVE_PREVENTION'));
}
function moveDamageCounters(g,actor,source,target,count,{attack=false,max=3}={}){
 assert(source&&target&&source!==target,'COUNTER_MOVE_TARGET_INVALID');
 assert(Number.isInteger(count)&&count>=1&&count<=max,'COUNTER_MOVE_COUNT_INVALID');
 assert((source.damage||0)>=count*10,'COUNTER_MOVE_SOURCE_INSUFFICIENT');
 if(counterMovesPrevented(g))return;
 if(benchCounterGuard(g,actor,target)||attack&&(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target)))return;
 if(attack&&energyAttackEffectGuard(g,actor,source))return;
 if(opponentPokemonEffectBlocked(g,actor,source))return;
 // Official Adrena Brain ruling: remove the chosen counters even if the
 // intended recipient is protected. counters() prevents their placement.
 source.damage-=count*10;
 if(attack&&energyAttackEffectGuard(g,actor,target)){event(g,actor,'MOVE_DAMAGE_COUNTERS',{sourceInstanceId:id(source),targetInstanceId:id(target),counterCount:count,prevented:true});return;}
 counters(g,actor,target,count,{attack});
 event(g,actor,'MOVE_DAMAGE_COUNTERS',{sourceInstanceId:id(source),targetInstanceId:id(target),counterCount:count});
}
function moveAttachedEnergy(g,actor,source,target,energyId){
 assert(source&&target&&source!==target,'ENERGY_MOVE_TARGET_INVALID');
 const attached=source.energyCards||[],index=attached.findIndex(e=>id(e)===energyId);
 assert(index>=0,'ENERGY_MOVE_SOURCE_CHANGED');
 target.energyCards||=[];
 const [energy]=attached.splice(index,1);
 target.energyCards.push(energy);
 event(g,actor,'MOVE_ENERGY',{energyId:id(energy),sourceInstanceId:id(source),targetInstanceId:id(target)});
}
function reactToHandEnergy(g,actor,target){
 const own=player(g,actor),other=opponent(g,actor);
 for(const ability of enabledAbilities(g,own.active)){
  const plan=ability.plan;
  if(plan.mechanic==='PASSIVE_HAND_ENERGY_REACTION'&&plan.heal&&target.damage>0)heal(g,actor,target,plan.amount);
 }
 let counterReaction=false;
 for(const holder of field(other))for(const ability of enabledAbilities(g,holder)){
  const plan=ability.plan;
  if(plan.mechanic!=='PASSIVE_HAND_ENERGY_REACTION'||plan.heal)continue;
  counters(g,other.id,target,plan.amount);
  counterReaction=true;
 }
 if(target.referenceHandEnergyEndTurn?.turn===g.turnNumber){g.referenceHandEnergyEndTurnPending={actor,turn:g.turnNumber};event(g,actor,'ADD_STATE',{mechanic:'ATTACK_HAND_ENERGY_END_TURN',targetInstanceId:id(target)});}
 const trap=target.referenceHandEnergyTrap;
 if(trap?.turn===g.turnNumber){
  counters(g,other.id,target,trap.amount,{attack:true});
  counterReaction=true;
 }
 return counterReaction;
}
function energyAttached(g,actor,target,details){
 if(details.fromZone==='hand'){
  const physical=target.energyCards.find(c=>id(c)===(details.energyId??details.cardId));
  if(physical)assert(!aceSpecHandLocked(g,actor,physical),'ACE_SPEC_HAND_LOCKED');
 }
 event(g,actor,'ATTACH_ENERGY',{...details,targetInstanceId:id(target)});
 return details.fromZone==='hand'&&reactToHandEnergy(g,actor,target);
}
function heal(g,actor,mon,requested){assert(mon&&find(g,id(mon))?.player.id===actor&&Number.isSafeInteger(requested)&&requested>0,'INVALID_HEAL_TARGET');if(find(g,id(mon)).player.active===mon&&field(opponent(g,actor)).some(holder=>enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_OPPONENT_ACTIVE_HEAL_LOCK'))){event(g,actor,'HEAL',{targetInstanceId:id(mon),amount:0,prevented:true,mechanic:'PASSIVE_OPPONENT_ACTIVE_HEAL_LOCK'});return 0;}const amount=Math.min(mon.damage||0,stadium(g)==='STADIUM_PAIRED_DOUBLE_HEAL'?requested*2:requested);mon.damage-=amount;event(g,actor,'HEAL',{targetInstanceId:id(mon),amount});return amount;}
function attackBonusApplies(predicate,own,defender){
 const print=record(defender);
 switch(predicate){
  case 'opponentEx':return print.name.endsWith('ex');
  case 'opponentExOrV':return print.name.endsWith('ex')||/V(?:MAX|STAR|-UNION)?$/.test(print.name);
  case 'opponentEvolved':return print.facts.stage>0;
  case 'opponentDamaged':return defender.damage>0;
  case 'ownBenchDamaged':return own.bench.some(card=>card.damage>0);
  default:throw Error('UNKNOWN_ATTACK_BONUS_PREDICATE');
 }
}
function attackMetric(g,plan,own,other){
 if(plan.metric==='opponentCounters')return (other.active.damage||0)/10;
 if(plan.metric==='ownCounters')return (own.active.damage||0)/10;
 if(plan.metric==='ownHand')return own.hand.length;
 if(plan.metric==='opponentHand')return other.hand.length;
 if(plan.metric==='opponentHandEnergyCount')return other.hand.filter(c=>c.kind==='energy').length;
 if(plan.metric==='opponentHandTrainerCount')return other.hand.filter(c=>['item','supporter','tool','stadium'].includes(record(c)?.category)).length;
 if(plan.metric==='ownPrizesTaken')return 6-own.prizes;
 if(plan.metric==='ownDiscardPrismCount')return own.discard.filter(c=>hasPrism(record(c),plan.prism)).length;
 if(plan.metric==='ownPrismCount')return field(own).filter(c=>hasPrism(record(c),plan.prism)).length;
 if(plan.metric==='ownBasicCount')return field(own).filter(c=>record(c).facts.basic).length;
 if(plan.metric==='opponentBasicCount')return field(other).filter(c=>record(c).facts.basic).length;
 if(plan.metric==='ownStageOneCount')return field(own).filter(c=>record(c).facts.stage===1).length;
 if(plan.metric==='ownEvolvedCount')return field(own).filter(c=>record(c).facts.stage>0).length;
 if(plan.metric==='opponentEvolvedCount')return field(other).filter(c=>record(c).facts.stage>0).length;
 if(plan.metric==='ownBenchStageTwoCount')return own.bench.filter(c=>record(c).facts.stage===2).length;
 if(plan.metric==='ownDamagedBenchCount')return own.bench.filter(c=>c.damage>0).length;
 if(plan.metric==='opponentTeamCounters')return field(other).reduce((n,c)=>n+(c.damage||0)/10,0);
 if(plan.metric==='ownDiscardNamedCard')return own.discard.filter(c=>record(c)?.name===plan.name).length;
 if(plan.metric==='ownDiscardSupporterContains')return own.discard.filter(c=>record(c)?.category==='supporter'&&record(c).name.includes(plan.name)).length;
 if(plan.metric==='ownNamedOrExCount')return field(own).filter(c=>[plan.name,plan.name+'ex'].includes(record(c).name)).length;
 if(plan.metric==='bothNameContainsCount')return [...field(own),...field(other)].filter(c=>[plan.name,plan.secondName].some(n=>record(c).name.includes(n))).length;
 if(plan.metric==='ownBenchNameContainsCount')return own.bench.filter(c=>record(c)?.name.includes(plan.name)).length;
 if(plan.metric==='ownBenchMegaCount')return own.bench.filter(isMegaEvolutionEx).length;
 if(plan.metric==='ownBenchNamedCount')return own.bench.filter(c=>record(c).name===plan.name).length;
 if(plan.metric==='ownBenchTypedCounters')return own.bench.filter(c=>effectiveTypes(g,c).includes(plan.type)).reduce((n,c)=>n+(c.damage||0)/10,0);
 if(plan.metric==='ownBenchTeamCounters')return own.bench.filter(c=>record(c).name.startsWith(plan.team+'の')).reduce((n,c)=>n+(c.damage||0)/10,0);
 if(plan.metric==='ownNamedTeamEnergy')return field(own).filter(c=>record(c).name.startsWith(plan.team+'の')).flatMap(energyUnits).filter(unit=>unit.includes(plan.type)).length;
 if(plan.metric==='ownBenchWithTypedEnergy')return own.bench.filter(c=>energyUnits(c).some(unit=>unit.includes(plan.type))).length;
 if(plan.metric==='ownBenchNamedCounters')return own.bench.filter(c=>record(c).name===plan.name).reduce((n,c)=>n+(c.damage||0)/10,0);
 if(plan.metric==='ownAttachedBasicCards')return own.active.energyCards.filter(basicEnergy).length;
 if(plan.metric==='ownAttachedSpecialCards')return own.active.energyCards.filter(c=>c.isSpecial).length;
 if(plan.metric==='opponentAttachedSpecialCards')return field(other).flatMap(c=>c.energyCards).filter(c=>c.isSpecial).length;
 if(plan.metric==='ownDistinctBasicTypes')return new Set(field(own).flatMap(c=>c.energyCards).filter(basicEnergy).map(c=>c.energyType)).size;
 if(plan.metric==='ownTypedPokemonCount')return field(own).filter(c=>effectiveTypes(g,c).includes(plan.type)).length;
 if(plan.metric==='ownPokemon')return field(own).length;
 if(plan.metric==='opponentPrizesTaken')return 6-other.prizes;
 if(plan.metric==='opponentRetreat')return other.active.retreatCost;
 if(plan.metric==='ownDiscardEnergy')return own.discard.filter(card=>card.kind==='energy').length;
 if(plan.metric==='opponentDiscardBasic')return other.discard.filter(basicEnergy).length;
 if(plan.metric==='opponentDiscardItem')return other.discard.filter(c=>record(c)?.category==='item').length;
 if(plan.metric==='opponentExVCount')return field(other).filter(c=>/ex$|V(?:MAX|STAR|-UNION)?$/.test(record(c).name)).length;
 if(plan.metric==='ownDamagedCount')return field(own).filter(c=>c.damage>0).length;
 if(plan.metric==='ownDamagedNameContains')return field(own).filter(c=>c.damage>0&&record(c).name.includes(plan.name)).length;
 if(plan.metric==='ownBenchMaxHpCount')return own.bench.filter(c=>c.hp===plan.hp).length;
 if(plan.metric==='opponentAbilityCount')return field(other).filter(c=>record(c).abilities.length>0).length;
 if(plan.metric==='ownNamedAttackCount')return field(own).filter(c=>record(c).attacks.some(a=>a.name===plan.name)).length;
 if(plan.metric==='ownTeamNameCount')return field(own).filter(c=>record(c).name.startsWith(plan.name+'の')).length;
 if(plan.metric==='ownDiscardTypedPokemon')return own.discard.filter(c=>c.kind==='pokemon'&&record(c).facts.types.includes(plan.type)).length;
 if(plan.metric==='ownDiscardNamedAttack')return own.discard.filter(c=>c.kind==='pokemon'&&record(c).attacks.some(a=>a.name===plan.name)).length;
 const holders={ownEnergy:[own.active],ownTeamEnergy:field(own),opponentEnergy:[other.active],opponentTeamEnergy:field(other),bothActiveEnergy:[own.active,other.active],bothTeamEnergy:[...field(own),...field(other)]}[plan.metric];
 assert(holders,'UNKNOWN_ATTACK_DAMAGE_METRIC');
 return holders.flatMap(energyUnits).filter(unit=>!plan.type||unit.includes(plan.type)||Boolean(plan.secondType&&unit.includes(plan.secondType))).length;
}
function contextBonus(g,effect,own,other){
 const p=effect.plan,source=own.active,defender=other.active;
 switch(p.predicate){
  case 'opponentPoisoned':return hasSpecialCondition(defender,'POISONED');
  case 'ownPoisoned':return hasSpecialCondition(source,'POISONED');
  case 'ownDamaged':return source.damage>0;
  case 'ownTool':return source.tools.length>0;
  case 'opponentTool':return defender.tools.length>0;
  case 'ownMorePrizes':return own.prizes>other.prizes;
  case 'opponentPrizes':return other.prizes<=p.threshold;
  case 'opponentHand':return other.hand.length<=p.threshold;
  case 'opponentStage':return record(defender).facts.stage===p.threshold;
  case 'extraEnergy':return pays(source,[...cost(g,source,effect),...Array(p.threshold).fill('無色')]);
  case 'ownEnergyType':return energyUnits(source).some(unit=>unit.includes(p.type));
  default:throw Error('UNKNOWN_ATTACK_CONTEXT_BONUS');
 }
}
function counterMoveSources(own,plan){
 return own.bench.filter(c=>c.damage>0&&(!plan.team||record(c).name.startsWith(plan.team+'の'))&&(!plan.prism||hasPrism(record(c),plan.prism)));
}
function spreadTargets(g,effect,own,other){
 const plan=effect.plan;
 if(plan.discardStadiumAfterSpread&&!g.stadium)return [];
 if(plan.extraEnergy&&!pays(own.active,[...cost(g,own.active,effect),...Array(plan.extraEnergy).fill('無色')]))return [];
 if(plan.ownDeckLimit!==undefined&&own.deck.length>plan.ownDeckLimit)return [];
 if(plan.discardBasicThreshold!==undefined&&own.discard.filter(c=>basicEnergy(c)&&c.energyType===plan.discardBasicType).length<plan.discardBasicThreshold)return [];
 const pool=plan.scope==='bothExceptAttacker'?[...own.bench,...field(other)]:plan.scope==='ownBench'?own.bench:plan.scope==='bothBench'?[...own.bench,...other.bench]:plan.scope==='opponentBench'?other.bench:field(other);
 return pool.filter(mon=>{
  if(plan.requiresDamage||plan.filter==='damaged')return mon.damage>0;
  if(plan.filter==='specialEnergy')return mon.energyCards.some(c=>c.isSpecial);
  if(plan.filter==='ex'||plan.filter==='exV'){const name=record(mon)?.name||'';return name.endsWith('ex')||plan.filter==='exV'&&/V(?:MAX|STAR|-UNION)?$/.test(name);}
  return true;
 });
}
function postCoinEnergyMode(mode){return ['selfEnergyDiscard','opponentEnergyDiscard','deckRoute','discardRoute'].includes(mode);}
function postCoinEnergyContext(g,actor,source,plan,heads,picked=[]){
 const p=player(g,actor),o=opponent(g,actor),mode=plan.mode;
 const route=mode==='deckRoute'||mode==='discardRoute';
 if(route){
  const zone=mode==='deckRoute'?'deck':'discard',pool=p[zone].filter(c=>basicEnergy(c)&&(!plan.type||c.energyType===plan.type)),targets=mode==='deckRoute'?field(p):p.bench;
  const limit=Math.min(heads*(plan.multiplier||1),pool.length),used=new Set(picked.map(v=>JSON.parse(v)[0]));
  const entries=pool.filter(c=>!used.has(id(c))).flatMap(energy=>targets.map(target=>({value:JSON.stringify([id(energy),id(target)]),energyId:id(energy),energyName:record(energy)?.name||energy.name,targetId:id(target),targetName:record(target)?.name||target.name})));
  return {limit,options:picked.length<limit&&entries.length?[...entries.map(e=>e.value),null]:[],inspection:entries};
 }
 const target=mode==='selfEnergyDiscard'?source:o.active;
 const pool=(target?.energyCards||[]).map(c=>({value:id(c),energyName:record(c)?.name||c.name,units:selectedAttachmentUnits(target,c,plan)})).filter(e=>e.units>0);
 const limit=Math.min(heads,pool.reduce((n,e)=>n+e.units,0)),chosen=pool.filter(e=>picked.includes(e.value)),sum=chosen.reduce((n,e)=>n+e.units,0);
 // The official FAQ (9597) permits selecting a basic card and a two-unit
 // special Energy for a two-unit discard. Stop after satisfying the quota,
 // but permit the final physical card to overshoot it.
 const entries=pool.filter(e=>!picked.includes(e.value));
 return {limit,options:sum<limit?entries.map(e=>e.value):[],inspection:entries};
}
function postCoinPool(g,actor,mode){
 const p=player(g,actor),o=opponent(g,actor);
 if(mode==='recover')return p.discard.filter(discardReturnAllowed).map(id);
 if(mode==='visibleDeck')return o.hand.map(id);
 return blindPrizeHandOptions(o).map(id);
}
function postCoinChoice(g,actor,source,effect,heads,picked=[]){
 const mode=effect.plan.mode;
 if(postCoinEnergyMode(mode)){
  const ctx=postCoinEnergyContext(g,actor,source,effect.plan,heads,picked);
  if(!ctx.options.length)return null;
  return {kind:'COIN_POST_SELECTION',playerId:actor,sourceId:id(source),effectId:effect.effectId,turn:g.turnNumber,mode,heads,limit:ctx.limit,picked,options:ctx.options,inspection:ctx.inspection};
 }
 const pool=postCoinPool(g,actor,mode),limit=Math.min(heads,pool.length);
 if(limit<=picked.length)return null;
 const options=pool.filter(x=>!picked.includes(x));
 if(mode==='recover')options.push(null);
 return {kind:'COIN_POST_SELECTION',playerId:actor,sourceId:id(source),effectId:effect.effectId,turn:g.turnNumber,mode,heads,limit,picked,options,...(mode==='visibleDeck'?{inspection:opponent(g,actor).hand.map(c=>({id:id(c),name:record(c)?.name||c.name,officialCardId:record(c)?.officialCardId}))}:{})};
}
function postCoinSource(g,choice){
 const p=player(g,choice.playerId),source=field(p).find(c=>id(c)===choice.sourceId);
 const effect=source&&[...record(source).attacks,...record(source).abilities].find(e=>e.effectId===choice.effectId&&e.plan?.mechanic===choice.kind);
 return {p,source,effect};
}
function finishPostCoinSelection(g,actor,choice,value){
 const {p,source,effect}=postCoinSource(g,choice),o=opponent(g,actor);
 assert(source&&effect&&choice.turn===g.turnNumber&&choice.options.includes(value),'COIN_POST_SOURCE_CHANGED');
 const picked=value===null?choice.picked:[...choice.picked,value];
 event(g,actor,'ADD_STATE',{mechanic:choice.kind,sourceId:choice.sourceId,effectId:choice.effectId,picked:value,privateTo:actor});
 const next=value===null?null:postCoinChoice(g,actor,source,effect,choice.heads,picked);
 if(next){g.pendingReferenceChoice=next;return;}
 delete g.pendingReferenceChoice;
 if(postCoinEnergyMode(choice.mode)){
  if(choice.mode==='deckRoute'||choice.mode==='discardRoute'){
   const zone=choice.mode==='deckRoute'?'deck':'discard';
   for(const value of picked){
    const [energyId,targetId]=JSON.parse(value),target=field(p).find(c=>id(c)===targetId),index=p[zone].findIndex(c=>id(c)===energyId&&basicEnergy(c)&&(!effect.plan.type||c.energyType===effect.plan.type));
    assert(target&&index>=0&&(zone==='deck'||p.bench.includes(target)),'COIN_ENERGY_ROUTE_CHANGED');
    target.energyCards||=[];target.energyCards.push(p[zone].splice(index,1)[0]);
    energyAttached(g,actor,target,{cardId:energyId,energyId,fromZone:zone});
   }
   if(zone==='deck'){event(g,actor,'SEARCH_DECK',{selectedCount:picked.length,destination:'attached',privateTo:actor});shuffle(g,p);}
  }else{
   const owner=choice.mode==='selfEnergyDiscard'?p:o,target=choice.mode==='selfEnergyDiscard'?source:o.active;
   discardSelectedAttachment(g,actor,owner,[target],picked);
  }
  refresh(g);
 }else if(choice.mode==='recover')moveChosen(g,p,'discard',picked,'hand',true);
 else if(choice.mode==='visibleDeck'){
  moveChosen(g,o,'hand',picked,'deck',false);shuffle(g,o);
 }else resolveBlindHand(g,actor,o,picked,choice.mode==='blindDeck'?'deck':'discard');
 if(!effect.plan.ability)finishAttack(g,actor);
}
function resolveBlindHand(g,actor,opposing,slots,destination){
 const hidden=opposing.hand.map(id);
 for(let i=hidden.length-1;i>0;i--){
  const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));
  [hidden[i],hidden[j]]=[hidden[j],hidden[i]];
 }
 const chosen=slots.map(slot=>hidden[Number(slot.slice('hand-slot-'.length))]);
 if(!chosen.length)return;
 if(destination==='deck'){
  event(g,actor,'REVEAL',{cardIds:chosen,fromZone:'hand',privateTo:actor});
  moveChosen(g,opposing,'hand',chosen,'deck',false);
  shuffle(g,opposing);
 }else moveChosen(g,opposing,'hand',chosen,'discard',false);
}
function discardSelectedAttachment(g,actor,owner,eligible,selection,{pokemonEffect=false}={}){
 for(const ident of selection){
  const mon=eligible.find(card=>card.energyCards.some(energy=>id(energy)===ident));
  const index=mon?.energyCards.findIndex(energy=>id(energy)===ident)??-1;
  assert(index>=0,'SELECTED_ATTACHMENT_CHANGED');
  if((pokemonEffect||trainerEffectOrigins.get(g)?.actor===actor)&&opponentPokemonEffectBlocked(g,actor,mon))continue;
  owner.discard.push(mon.energyCards.splice(index,1)[0]);
  event(g,actor,'DISCARD',{cardIds:[ident],sourceInstanceId:id(mon),fromZone:'attached'});
 }
}
function leastRemainingHpTargets(own,other,attacker){
 const pool=[...field(own),...field(other)].filter(c=>c!==attacker);
 const min=Math.min(...pool.map(c=>c.hp-c.damage));
 return pool.filter(c=>c.hp-c.damage===min);
}
function directKnockoutEligible(mon,plan){
 if(!mon)return false;
 switch(plan.mode){
  case 'both':return true;
  case 'status':return Boolean(mon.statusCondition);
  case 'basic':return record(mon).facts.basic===true;
  case 'specialEnergy':return (mon.energyCards||[]).some(c=>c.isSpecial===true);
  case 'counters':case 'chosenCounters':return mon.damage===plan.count*10;
  case 'remainingHpAll':return mon.hp-mon.damage<=plan.threshold;
  default:throw Error('UNKNOWN_DIRECT_KNOCKOUT_PREDICATE');
 }
}
function markDirectKnockout(g,actor,mon,mechanic,attack=false,ability=false){
 if(find(g,id(mon))?.player.id!==actor&&((!ability&&(mon.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,mon)||energyAttackEffectGuard(g,actor,mon)))||opponentPokemonEffectBlocked(g,actor,mon,'POKEMON',!ability&&(attack||attackEffectActors.get(g)===actor))))return;
 mon.damage=Math.max(mon.damage||0,mon.hp);
 event(g,actor,'ADD_STATE',{targetInstanceId:id(mon),mechanic,directKnockout:true});
}
function basicBenchKnockoutTargets(side){return side.bench.filter(mon=>record(mon).facts.basic===true);}
function applyPlan(g,actor,card,effect,action,skipConfusion=false,skipDeclarationGate=false){
 const category=action.type==='play_item'?'item':action.type==='play_supporter'?'supporter':null;
 if(!category)return applyPlanBody(g,actor,card,effect,action,skipConfusion,skipDeclarationGate);
 trainerEffectOrigins.set(g,{actor,category});
 try{return applyPlanBody(g,actor,card,effect,action,skipConfusion,skipDeclarationGate);}finally{trainerEffectOrigins.delete(g);}
}
function applyPlanBody(g,actor,card,effect,action,skipConfusion=false,skipDeclarationGate=false){
 const p=player(g,actor),o=opponent(g,actor),plan=effect.plan,m=plan.mechanic,ids=key=>selected(action,key),target=()=>find(g,action.targetIds?.[0])?.card;
 // Confusion is an attack-wide rule, not a property of one damage mechanic.
 // Apply it before dispatching any attack Effect Command, including switching
 // and energy movement attacks. Abilities and Trainers never flip here.
 if(!skipConfusion&&action.type==='attack_turn'&&card.statusCondition==='CONFUSED'&&!coin(g,actor)){
  counters(g,actor,card,card.statusConditionInfo?.referenceConfusionCounters===8?8:3);
  event(g,actor,'CONFUSION_ATTACK_FAILED',{targetInstanceId:id(card)});
  return;
 }
 if(!skipDeclarationGate&&action.type==='attack_turn'&&card.referenceNextCoinGate?.turn===g.turnNumber){
  let allHeads=true;
  for(let i=0;i<card.referenceNextCoinGate.flips;i++)if(!coin(g,actor))allHeads=false;
  if(!allHeads){event(g,actor,'ATTACK_FAILED',{effectId:effect.effectId,predicate:'nextCoinGate'});return;}
 }
 if(m==='SEARCH_BASIC_TO_BENCH_ATTACK'&&plan.trainer){
  assert(card.kind==='trainer'&&card.cardType==='ITEM'&&p.bench.length<benchLimit(g,p),'INVALID_BASIC_BENCH_ITEM');
  searchSelectedDeck(g,actor,p,ids('cards'),{destination:'bench'});
  return;
 }
 switch(m){
  case 'ABILITY_MIGHTY_CHANGE':mightyChange(g,p,card,ids('cards'));break;
  case 'ABILITY_ENTRY_SEARCH_SELF_TOOL':{
   const chosen=ids('cards');
   assert(chosen.length<=1&&(card.tools||[]).length<toolCapacity(g,card),'ABILITY_TOOL_ATTACHMENT_CHANGED');
   if(chosen.length){
    const index=p.deck.findIndex(c=>id(c)===chosen[0]&&record(c)?.category==='tool');
    assert(index>=0,'ABILITY_TOOL_SEARCH_CHANGED');
    const tool=p.deck[index],recorded=record(tool);
    requirePlan(tool,{name:recorded.name,plan:recorded.mainPlan});
    (card.tools||=[]).push(p.deck.splice(index,1)[0]);
    event(g,actor,'ADD_STATE',{mechanic:m,cardId:id(tool),targetInstanceId:id(card),fromZone:'deck'});
   }
   event(g,actor,'SEARCH_DECK',{selectedCount:chosen.length,destination:'attached',privateTo:actor});
   shuffle(g,p);break;
  }
  case 'ATTACK_NEXT_HIT_RETALIATION':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   card.referenceNextHitRetaliation={turn:g.turnNumber+1,counterCount:plan.counterCount,reflect:plan.reflect,effectId:effect.effectId};
   break;
  }
  case 'ATTACK_COIN_DECK_SELECT':{
   let heads=0;
   if(plan.allFlips){let all=true;for(let i=0;i<plan.allFlips;i++)if(!coin(g,actor))all=false;heads=all?1:0;if(plan.mode==='bench'&&p.bench.length>=benchLimit(g,p))return;}
   else if(plan.single)heads=coin(g,actor)?1:0;
   else while(coin(g,actor))assert(++heads<1000,'COIN_SEQUENCE_LIMIT_SAFE_STOP');
   if(heads===0)return;
   const choice={kind:'DECK_POKEMON_SEARCH',playerId:actor,searchMode:plan.mode,energyType:plan.type,sourceId:id(card),limit:heads,remaining:heads,picked:[]};
   const options=coinDeckOptions(p,choice);
   if(options.length){choice.options=[...options,null];g.pendingReferenceChoice=choice;}
   else{event(g,actor,'SEARCH_DECK',{selectedCount:0,destination:plan.mode,privateTo:actor});shuffle(g,p);}
   return;
  }
  case 'ATTACK_DISCARD_ENERGY_TAKE_PRIZE':{
   const energy=card.energyCards.splice(0);
   p.discard.push(...energy);
   if(energy.length)event(g,actor,'DISCARD',{cardIds:energy.map(id),fromZone:'attached',sourceInstanceId:id(card)});
   const count=Math.min(plan.count,p.prizeCards.length);
   const taken=takeReferencePrizes(g,p,count);
   event(g,actor,'ADD_STATE',{mechanic:m,prizesTaken:count,cardIds:taken,privateTo:actor});
   if(p.prizes===0){g.status='finished';g.winner=actor;}
   break;
  }
  case 'ATTACK_DIRECT_KNOCKOUT':{
   if(plan.mode==='coinAllChoice'){
    let all=true;for(let i=0;i<plan.flips;i++)if(!coin(g,actor))all=false;
    if(all&&field(o).length)g.pendingReferenceChoice={kind:'ATTACK_COIN_BENCH_KNOCKOUT',playerId:actor,sourceId:id(card),effectId:effect.effectId,allTargets:true,options:field(o).map(id)};
    break;
   }
   if(plan.mode==='leastRemainingHp'){
    const chosen=leastRemainingHpTargets(p,o,card).find(c=>id(c)===action.targetIds?.[0]);
    if(chosen)markDirectKnockout(g,actor,chosen,m,true);
    break;
   }
   if(plan.mode==='coinBasic'){
    if(coin(g,actor)){
     if(record(o.active).facts.basic)markDirectKnockout(g,actor,o.active,m);
    }else{
     const options=basicBenchKnockoutTargets(o).map(id);
     if(options.length)g.pendingReferenceChoice={kind:'ATTACK_COIN_BENCH_KNOCKOUT',playerId:actor,sourceId:id(card),effectId:effect.effectId,options};
    }
    break;
   }
   const targets=plan.mode==='both'?[card,o.active]:plan.mode==='chosenCounters'?field(o).filter(mon=>action.targetIds?.includes(id(mon))):plan.mode==='remainingHpAll'?field(o):[o.active];
   // Mark every target before finishAttack resolves knockouts, prizes and wins.
   // No DAMAGE command or damage-trigger reaction is executed.
   for(const mon of targets){
    if(directKnockoutEligible(mon,plan))markDirectKnockout(g,actor,mon,m);
   }
   break;
  }
  case 'ATTACK_HAND_ACTION_LOCK':{
   const defender=o.active;
   if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
   const set=(side,key,turn)=>{(side.referenceHandActionLocks??={})[key]=turn;event(g,actor,'ADD_STATE',{mechanic:m,mode:plan.mode,key,targetPlayerId:side.id,turn,sourceOfficialCardId:record(card).officialCardId});};
   if(plan.mode==='opponentStadiumDiscard'){
    if(g.stadium&&g.stadiumOwner===o.id){discardCurrentStadium(g,actor);set(o,'stadium',g.turnNumber+1);}
   }else if(plan.mode==='evolve')set(o,'evolve',g.turnNumber+1);
   else if(plan.mode==='specialEnergyStadium'){set(o,'specialEnergy',g.turnNumber+1);set(o,'stadium',g.turnNumber+1);}
   else if(plan.mode==='ownAttacks')set(p,'attack',g.turnNumber+2);
   else if(plan.mode==='targetEnergy'){
    if(defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender)){
     if(plan.poison)applySpecialStatus(g,actor,defender,'POISONED',{attack:true});
     defender.referenceHandEnergyLockTurn=g.turnNumber+1;
     event(g,actor,'ADD_STATE',{mechanic:m,mode:plan.mode,targetInstanceId:id(defender),targetPlayerId:o.id,turn:g.turnNumber+1,sourceOfficialCardId:record(card).officialCardId});
    }
   }else throw Error('UNKNOWN_HAND_ACTION_LOCK');
   break;
  }
  case 'ATTACK_ENERGY_THRESHOLD_LOCK':{
   // The official Mist Energy ruling distinguishes protection present when
   // the effect is received from protection attached on the following turn.
   const exemptIds=field(o).filter(c=>energyAttackEffectGuard(g,actor,c)||opponentPokemonEffectBlocked(g,actor,c)||exAttackProtected(g,actor,c)||c.referenceProtection?.opponentTurn===g.turnNumber).map(id);
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   o.referenceEnergyThresholdLock={turn:g.turnNumber+1,maxEnergy:plan.maxEnergy,exemptIds};
   event(g,actor,'ADD_STATE',{mechanic:m,targetPlayerId:o.id,turn:g.turnNumber+1,maxEnergy:plan.maxEnergy});
   break;
  }
  case 'ATTACK_NEXT_COIN_GATE':{
   const defender=o.active;
   if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
   if(defender.referenceProtection?.opponentTurn!==g.turnNumber&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender)){
    defender.referenceNextCoinGate={turn:g.turnNumber+1,flips:plan.flips};
    event(g,actor,'ADD_STATE',{targetInstanceId:id(defender),mechanic:m,flips:plan.flips});
   }
   break;
  }
  case 'ATTACK_NAMED_DISCARD_BENCH':{
   const chosen=ids('cards');
   assert((!plan.required||chosen.length===1)&&chosen.length<=Math.min(plan.limit,benchLimit(g,p)-p.bench.length)&&new Set(chosen).size===chosen.length,'DISCARD_BENCH_SELECTION');
   assert(chosen.every(ident=>p.discard.some(c=>id(c)===ident&&discardBenchCandidate(c,plan))),'DISCARD_BENCH_WRONG_PRINT');
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   for(const ident of chosen){
    const index=p.discard.findIndex(c=>id(c)===ident&&discardBenchCandidate(c,plan));
    assert(index>=0,'DISCARD_BENCH_WRONG_PRINT');
    const mon=p.discard.splice(index,1)[0];
    Object.assign(mon,{cardId:id(mon),damage:0,energies:[],energyCards:[],tools:[],enteredTurn:g.turnNumber});
    p.bench.push(mon);onBench(g,p,mon,false);
    event(g,actor,'BENCH_FROM_ZONE',{cardIds:[ident],fromZone:'discard',targetInstanceId:ident});
   }
   break;
  }
  case 'ABILITY_SELF_EVOLUTION':{
   const chosen=ids('cards');
   assert(chosen.length===1,'SELF_EVOLUTION_SELECTION');
   trainerStageChange(g,p,card,'ability',chosen[0],'hand',plan);
   if(plan.counters)counters(g,actor,card,plan.counters);
   break;
  }
  case 'ABILITY_EVOLVE_OR_KO_MILL':{
   const moved=o.deck.splice(0,plan.amount);o.discard.push(...moved);
   event(g,actor,'DISCARD',{mechanic:m,effectId:effect.effectId,cardIds:moved.map(id),fromZone:'deck',owner:o.id});
   break;
  }
  case 'ABILITY_EVOLVE_MULTI_COUNTERS':{
   const selected=ids('target'),targets=field(o);
   assert(selected.length===Math.min(plan.count,targets.length)&&new Set(selected).size===selected.length,'EVOLVE_COUNTER_SELECTION');
   for(const ident of selected){
    const target=targets.find(mon=>id(mon)===ident);assert(target,'EVOLVE_COUNTER_TARGET');
    counters(g,actor,target,plan.amount);
   }
   break;
  }
  case 'ATTACK_OPTIONAL_RETURN_POKEMON':{
   damage(g,actor,o.active,Number(effect.damage)||0);
   if(ids('mode')[0]==='return'){
    const attached=[...(card.energyCards||[]),...(card.tools||[])];
    card.energyCards=[];card.energies=[];card.tools=[];
    p.discard.push(...attached);
    if(attached.length)event(g,actor,'DISCARD',{cardIds:attached.map(id),sourceInstanceId:id(card),fromZone:'attached'});
    returnStack(g,p,card,'hand');
   }
   break;
  }
  case 'TRAINER_SWITCH_OR_EX_V_BOOST':
   if(ids('mode')[0]==='switch')chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);
   else p.referenceExVDamageBoost={turn:g.turnNumber,amount:plan.amount};
   break;
  case 'MASS_EFFECT_SEQUENCE':{
   const defender=o.active,amount=action.type==='attack_turn'&&Number(effect.damage)>0?damage(g,actor,defender,Number(effect.damage)):0;
   for(const step of plan.steps){
    const target=step.side==='opponent'?defender:card;
    const protectedTarget=step.side==='opponent'&&action.type==='attack_turn'&&(defender.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,defender));
    const protectedPokemon=protectedTarget||action.type==='attack_turn'&&energyAttackEffectGuard(g,actor,target)||['attack_turn','use_ability'].includes(action.type)&&opponentPokemonEffectBlocked(g,actor,target);
    switch(step.op){
     case 'discardOwnHand':moveChosen(g,p,'hand',ids('sequenceDiscard'),'discard',false);break;
     case 'blindDiscardOpponent':if(!(step.side==='opponent'&&action.type==='attack_turn'&&defender.referenceProtection?.opponentTurn===g.turnNumber))resolveBlindHand(g,actor,o,ids('sequenceBlind'),'discard');break;
     case 'draw':draw(g,p,step.amount);break;
     case 'drawIfHand':if(p.hand.length>=step.threshold)draw(g,p,step.amount);break;
     case 'drawToLimit':if(p.hand.length<step.limit)draw(g,p,Math.min(p.deck.length,step.limit-p.hand.length));break;
     case 'revealHand':event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});break;
     case 'peekTop':event(g,actor,'REVEAL',{cardIds:o.deck.slice(0,step.amount).map(id),fromZone:'deck',privateTo:actor});break;
     case 'mill':{const side=step.side==='opponent'?o:p,discarded=side.deck.splice(0,step.amount);side.discard.push(...discarded);event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'deck',playerId:side.id});break;}
     case 'healSelf':if(card.damage>0)heal(g,actor,card,step.amount);break;
     case 'drain':if(amount>0&&card.damage>0)heal(g,actor,card,amount);break;
     case 'status':if(!protectedPokemon){applySpecialStatus(g,actor,target,step.status,{attack:action.type==='attack_turn'});}break;
     case 'retreatLock':if(!protectedPokemon)target.referenceCannotRetreatTurn=g.turnNumber+step.offset;break;
     case 'attackLock':card.referenceCannotAttackTurn=g.turnNumber+step.offset;break;
     case 'reduce':card.referenceDamageReduction={turn:g.turnNumber+1,amount:step.amount};break;
     case 'discardAttached':discardSelectedAttachment(g,actor,p,[card],card.energyCards.map(id));break;
     case 'itemLock':g.referenceItemLock||=[];g.referenceItemLock.push({playerId:o.id,turnNumber:g.turnNumber+1});break;
     case 'selfCounterBoost':{
      const before=card.damage||0;
      counters(g,actor,card,step.count);
      if((card.damage||0)-before===step.count*10){card.referenceNamedNextDamageBoost={turn:g.turnNumber,attackName:null,amount:step.amount};event(g,actor,'MODIFY_DAMAGE',{targetInstanceId:id(card),amount:step.amount,turn:g.turnNumber});}
      break;
     }
     case 'noWeakness':card.referenceNoWeaknessTurn=g.turnNumber+1;break;
     default:throw Error('UNKNOWN_SEQUENCE_STEP');
    }
   }
   break;
  }
  case 'ABILITY_ENTRY_DISCARD_STADIUM':assert(g.stadium,'ABILITY_STADIUM_REQUIRED');discardCurrentStadium(g,actor);break;
  case 'ABILITY_TOP_CARD_OPERATION':{
   assert(p.deck.length,'TOP_CARD_OPERATION_EMPTY');
   const top=p.deck[0],chosen=ids('cards');
   if(plan.mode==='peekDiscard'){
    assert(chosen.length<=1&&(!chosen.length||chosen[0]===id(top)),'TOP_CARD_DISCARD_CHANGED');
    event(g,actor,'REVEAL',{cardIds:[id(top)],fromZone:'deck',privateTo:actor});
    if(chosen.length){p.discard.push(p.deck.shift());event(g,actor,'DISCARD',{cardIds:chosen,fromZone:'deck'});}
   }else{
    const index=p.hand.findIndex(c=>id(c)===chosen[0]);assert(chosen.length===1&&index>=0,'TOP_SWAP_HAND_CHANGED');
    const hand=p.hand[index];p.hand[index]=top;p.deck[0]=hand;
    event(g,actor,'RETURN_TO_DECK',{cardIds:[id(hand)],topOnly:true,privateTo:actor});
    event(g,actor,'ADD_TO_HAND',{cardIds:[id(top)],fromZone:'deck',privateTo:actor});
   }
   break;
  }
  case 'TOOL_ATTACK_TERA_HEAL':{
    discardSelectedAttachment(g,actor,p,[card],(card.energyCards||[]).map(id));
    for(const mon of field(p))if(record(mon)?.facts.teraBenchProtection===true&&mon.damage>0)heal(g,actor,mon,mon.damage);
    break;
   }
   case 'ATTACK_LIMITED_TYPE_ENERGY_ROUTE':{
   const targets=limitedRouteTargets(p,plan),seen=new Set(),routes=[];
   for(const [i,group] of plan.groups.entries()){
    const pool=limitedRoutePool(p.deck,group),chosen=ids('routeEnergy'+i);
    assert(chosen.length<=limitedRouteMax(pool,group),'ROUTE_ENERGY_LIMIT');
    const types=new Set();
    for(const [j,ident] of chosen.entries()){
     const energy=pool.find(c=>id(c)===ident),target=targets.find(c=>id(c)===ids('routeTarget'+i+'_'+j)[0]);
     assert(energy&&target&&!seen.has(ident)&&(!group.distinct||!types.has(energy.energyType)),'INVALID_LIMITED_ENERGY_ROUTE');
     seen.add(ident);types.add(energy.energyType);routes.push({energy,target});
    }
   }
   for(const {energy,target} of routes){
    const index=p.deck.findIndex(c=>id(c)===id(energy));assert(index>=0,'LIMITED_ENERGY_ROUTE_CHANGED');
    target.energyCards.push(p.deck.splice(index,1)[0]);
    event(g,actor,'ATTACH_ENERGY',{energyId:id(energy),targetInstanceId:id(target),fromZone:'deck'});
   }
   event(g,actor,'SEARCH_DECK',{selectedCount:routes.length,destination:'attached',privateTo:actor});shuffle(g,p);
   break;
  }
  case 'MASS_ENERGY_ROUTE':{
   if(plan.previousKnockoutType)assert(wasTypedKnockout(g,actor,plan.previousKnockoutType),'PREVIOUS_TYPED_KNOCKOUT_REQUIRED');
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const energy=ids('energy'),targets=massRouteTargets(g,p,card,plan),healed=new Set();
   const inspected=plan.topWindow?p.deck.splice(0,plan.topWindow):null,source=inspected||p[plan.zone];
   assert(new Set(energy).size===energy.length&&energy.length<=massRouteLimit(o,plan)&&energy.every(ident=>source.some(c=>id(c)===ident&&massRouteEnergyEligible(c,plan))),'MASS_ENERGY_ROUTE_SELECTION_CHANGED');
   if(plan.distinctEnergyTypes)assert(new Set(energy.map(ident=>source.find(c=>id(c)===ident).energyType)).size===energy.length,'MASS_ROUTE_DUPLICATE_ENERGY_TYPE');
   if(plan.windowCount)assert(energy.length<=plan.limit&&new Set(energy).size===energy.length&&energy.every(ident=>massRouteEnergy(p,plan).some(c=>id(c)===ident)),'MASS_ENERGY_WINDOW_SELECTION');
   if(plan.selfKnockout)markDirectKnockout(g,actor,card,m);
   for(const [i,ident] of energy.entries()){
    const target=plan.target==='self'?card:targets.find(c=>id(c)===ids('attachTo'+(plan.multi?i:0))[0]);
    const index=source.findIndex(c=>id(c)===ident&&massRouteEnergyEligible(c,plan));
    assert(target&&index>=0,'MASS_ENERGY_ROUTE_CHANGED');
    assert(plan.zone!=='hand'||handEnergyAllowed(g,p,target,source[index]),'HAND_ENERGY_ATTACHMENT_LOCKED_THIS_TURN');
    target.energyCards.push(source.splice(index,1)[0]);
    energyAttached(g,actor,target,{energyId:ident,fromZone:plan.zone});
    healed.add(target);
   }
   if(plan.zone==='deck'){
    event(g,actor,'SEARCH_DECK',{selectedCount:energy.length,destination:'attached',privateTo:actor});
    if(inspected&&plan.remainder==='shuffleBottom'){
     for(let i=inspected.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[inspected[i],inspected[j]]=[inspected[j],inspected[i]];}
     p.deck.push(...inspected);event(g,actor,'SHUFFLE_DECK',{scope:'inspectedRemainder',count:inspected.length});event(g,actor,'RETURN_TO_DECK',{bottomOnly:true,count:inspected.length});
    }else{if(inspected)p.deck.push(...inspected);shuffle(g,p);}
   }
   if(plan.healWithoutAttachment)healed.add(card);
   if(plan.heal)for(const target of healed)if(target.damage>0)heal(g,actor,target,plan.heal==='all'?target.damage:plan.heal);
   if(plan.afterAttachCounters)for(const target of healed)counters(g,actor,target,plan.afterAttachCounters);
   if(plan.poisonActive&&healed.has(p.active)){applySpecialStatus(g,actor,p.active,'POISONED');}
   break;
  }
  case 'SUPPORTER_MEGA_HEAL_RETURN_ENERGY':{
   const target=field(p).find(c=>id(c)===ids('cards')[0]);
   assert(target&&isMegaEvolutionEx(target)&&target.damage>0,'MEGA_HEAL_TARGET_CHANGED');
   heal(g,actor,target,target.damage);
   if(fieldHandReturnBlocked(g,p))break;
   const returned=target.energyCards.splice(0);p.hand.push(...returned);
   event(g,actor,'RETURN_TO_HAND',{cardIds:returned.map(id),fromZone:'attached',targetInstanceId:id(target)});
   break;
  }
  case 'MASS_CONTEXT_BONUS':damage(g,actor,o.active,plan.base+(massContext(g,plan,p,o)?plan.bonus:0));break;
  case 'MASS_ZONE_TRANSFER':
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.previousKnockout)assert(wasKnockedOut(g,actor),'PREVIOUS_OPPONENT_KNOCKOUT_REQUIRED');
   if(plan.secondFirstTurn)assert(g.turnNumber===2,'SECOND_PLAYER_FIRST_TURN_REQUIRED');
   if(plan.windowCount||plan.discardCost||plan.secondFirstTurn){
    const chosen=ids('cards'),pool=transferWindow(p,plan).filter(c=>massTransferCandidate(c,plan));
    assert(chosen.length<=plan.limit&&new Set(chosen).size===chosen.length&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'TRANSFER_SELECTION_CHANGED');
   }
   if(plan.discardCost){
    const cost=ids('discardCost');
    assert(cost.length===plan.discardCost&&new Set(cost).size===cost.length&&cost.every(ident=>p.hand.some(c=>id(c)===ident&&ident!==id(card))),'HAND_DISCARD_COST_REQUIRED');
    for(const ident of cost)p.discard.push(p.hand.splice(p.hand.findIndex(c=>id(c)===ident),1)[0]);
    event(g,actor,'DISCARD',{cardIds:cost,fromZone:'hand'});
   }
   if(plan.zone==='deck')searchSelectedDeck(g,actor,p,ids('cards'),{destination:plan.destination,reveal:!plan.privateSearch});
   else {moveChosen(g,p,'discard',ids('cards'),plan.destination);if(plan.destination==='deck')shuffle(g,p);}
   if(plan.sharedSearchName){p.turnLimits.abilityNames||={};p.turnLimits.abilityNames[plan.sharedSearchName]=true;}
   break;
  case 'MASS_HAND_FLOW':
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.mode==='resetOpponent')resetHand(g,o,plan.amount,plan.bottom);
   if(plan.mode==='resetOpponentCount')resetHand(g,o,o.hand.length,true);
   if(plan.mode==='opponentMegaCount')draw(g,p,field(o).filter(isMegaEvolutionEx).length);
   if(plan.mode==='ownPrismCount')draw(g,p,field(p).filter(c=>hasPrism(record(c),plan.prism)).length);
   if(plan.mode==='optionalDiscardLimit'){
    const discard=ids('discard');assert(new Set(discard).size===discard.length&&discard.every(ident=>p.hand.some(c=>id(c)===ident&&ident!==id(card))),'INVALID_OPTIONAL_HAND_DISCARD');
    for(const ident of discard)p.discard.push(p.hand.splice(p.hand.findIndex(c=>id(c)===ident),1)[0]);
    if(discard.length)event(g,actor,'DISCARD',{cardIds:discard,fromZone:'hand'});
    draw(g,p,Math.max(0,plan.amount-p.hand.length));
   }
   if(plan.mode==='resetBothSingleCoin'){
    // Complete both returns and shuffles before the single actor-owned coin.
    for(const side of [p,o]){
     const cards=side.hand.splice(0);side.deck.push(...cards);
     event(g,side.id,'RETURN_TO_DECK',{cardIds:cards.map(id),bottomOnly:false});
     shuffle(g,side);
    }
    const heads=coin(g,actor);
    draw(g,p,heads?plan.amount:plan.tails);
    draw(g,o,heads?plan.opponentHeads:plan.opponentTails);
   }
   if(plan.mode==='bothDraw'){draw(g,p,plan.amount);draw(g,o,plan.amount);}
   if(plan.mode==='resetOwnMatch')resetHand(g,p,o.hand.length);
   if(plan.mode==='revealCount'){event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});draw(g,p,o.hand.filter(c=>c.kind==='pokemon').length);}
   if(plan.mode==='rocketLimit')draw(g,p,Math.max(0,(field(p).every(c=>record(c).name.startsWith('ロケット団の'))?plan.bonus:plan.amount)-p.hand.length));
   if(plan.mode==='resetBothCoin'){
    // Both hands are returned before either player flips or draws.
    for(const side of [p,o]){
     const cards=side.hand.splice(0);
     for(let i=cards.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];}
     side.deck.push(...cards);event(g,side.id,'RETURN_TO_DECK',{cardIds:cards.map(id),bottomOnly:true});
    }
    for(const side of [p,o])draw(g,side,coin(g,side.id)?plan.amount:plan.tails);
   }
   break;
  case 'MASS_HEAL_SCOPE':
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.discardSourceEnergy)discardSelectedAttachment(g,actor,p,[card],card.energyCards.map(id));
   for(const mon of scopeHealTargets(g,p,o,plan))if(mon.damage>0&&(!plan.choice||ids('cards').includes(id(mon))))heal(g,find(g,id(mon)).player.id,mon,plan.amount==='all'?mon.damage:plan.amount);
   break;
  case 'MASS_HEAL_OWN':{
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const healed=[];
   for(const mon of massHealTargets(g,p,plan))if(mon.damage>0&&(plan.target!=='choice'||ids('cards').includes(id(mon))))if(heal(g,actor,mon,plan.amount==='all'?mon.damage:plan.amount)>0)healed.push(mon);
   if(plan.discardHealedEnergy)for(const mon of healed)discardSelectedAttachment(g,actor,p,[mon],mon.energyCards.map(id));
   break;
  }
  case 'MASS_PRIZE_DRAW':
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   draw(g,p,plan.amount+(o.prizes<=plan.threshold?plan.extra:0));break;
  case 'MASS_COUNTER_GRAMMAR':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const targets=plan.scope==='active'?[o.active]:plan.scope==='bench'?o.bench:plan.scope==='choice'?field(o).filter(c=>ids('target').includes(id(c))):field(o);
   for(const mon of targets){
    const count=plan.mode==='remaining'?Math.max(0,(mon.hp-mon.damage-plan.remaining)/10):plan.mode==='allocation'?(action.selections?.allocation?.[id(mon)]||0):plan.mode==='hand'?p.hand.length*plan.unit:plan.mode==='multiply'?(mon.damage||0)/10*plan.unit:plan.amount;
    assert(Number.isInteger(count)&&count>=0,'INVALID_COUNTER_GRAMMAR_QUANTITY');
    if(count)counters(g,actor,mon,count,{attack:true});
   }
   break;
  }
  case 'TRAINER_TYPED_KO_RESET':{
   assert(wasTypedKnockout(g,actor,plan.previousKnockoutType),'PREVIOUS_TYPED_KNOCKOUT_REQUIRED');
   for(const side of [p,o]){const cards=side.hand.splice(0);side.deck.push(...cards);event(g,side.id,'RETURN_TO_DECK',{cardIds:cards.map(id),bottomOnly:false});shuffle(g,side);}
   draw(g,p,plan.amount);draw(g,o,plan.opponentAmount);break;
  }
  case 'TRAINER_PRIZE_AGREEMENT':g.pendingReferenceChoice=agreementChoice(g,actor,id(card));event(g,actor,'ADD_STATE',{mechanic:m,sourceId:id(card),stage:'ask'});break;
  case 'TRAINER_PRIZE_HAND_SWAP':inspectPrizeAndHand(g,actor,o,id(card),ids('prizeSlot'),ids('blindHand'));break;
  case 'TRAINER_RESET_PRIZES':resetPrizes(g,p,ids('prizeOrder'));break;
  case 'TRAINER_ATTACK_PRIZE_BONUS':{
   assert(trainerPrizeCondition(p,o,plan),'TRAINER_PRIZE_CONDITION');
   p.referenceAttackPrizeBonus={turn:g.turnNumber,scope:plan.scope,amount:plan.amount,teamPrefix:plan.teamPrefix||null,sourceOfficialCardId:record(card).officialCardId};break;
  }
   case 'TRAINER_STAGE_CHANGE':{
    if(plan.mode==='attackSearch'){
     if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
     const chosen=ids('stageCard0');assert(chosen.length<=1,'ATTACK_EVOLUTION_SELECTION');
     event(g,actor,'SEARCH_DECK',{selectedCount:chosen.length,destination:'evolution',privateTo:actor});
     trainerStageChange(g,p,card,plan.mode,chosen[0]);break;
    }
    const targets=trainerStageTargets(g,p,plan.mode),i=targets.findIndex(c=>id(c)===ids('stageTarget')[0]);
   assert(i>=0,'STAGE_CHANGE_SELECTION');
   trainerStageChange(g,p,targets[i],plan.mode,ids('stageCard'+i)[0]);break;
  }
  case 'TRAINER_EX_ATTACK_PROTECTION':protectFromExAttack(g,actor,field(p).find(c=>id(c)===ids('cards')[0]));break;
  case 'TRAINER_OGERPON_SWAP':{
   if(plan.pairRequired){const pair=swapPairPool(p,card,plan);assert(ids('swapPair').length===1&&pair.some(c=>id(c)===ids('swapPair')[0]),'SWAP_PAIR_INVALID');moveChosen(g,p,'hand',ids('swapPair'),'discard',false);}
   swapOgerpon(g,actor,p,ids('swapTarget')[0],ids('swapDiscard')[0],plan);break;
  }
  case 'ATTACK_OPPONENT_TOP_BENCH':
  case 'TRAINER_OPPONENT_TOP_BENCH':{
   const choice=opponentTopBenchChoice(g,actor,id(card),[],m==='ATTACK_OPPONENT_TOP_BENCH'?effect.effectId:null);
   event(g,actor,'REVEAL',{mechanic:choice.kind,sourceId:id(card),cards:choice.revealed,fromZone:'deck',targetPlayerId:o.id});
   if(choice.options.length>1)g.pendingReferenceChoice=choice;else finishOpponentTopBench(g,actor,choice);
   break;
  }
  case 'TRAINER_TOP_TYPED_BENCH':resolveTopTypedBench(g,actor,p,plan,ids('cards'));break;
  case 'TRAINER_HP_QUIZ':{
   const selected=ids('quizCard');assert(selected.length===1,'HP_QUIZ_SELECTION');
   g.pendingReferenceChoice=hpQuizChoice(g,actor,id(card),selected[0]);
   event(g,actor,'REVEAL',{mechanic:m,sourceId:id(card),name:g.pendingReferenceChoice.name,nameOnly:true});
   event(g,actor,'ADD_STATE',{mechanic:m,sourceId:id(card),quizCardId:selected[0],privateTo:actor});
   break;
  }
  case 'TRAINER_COIN_ENERGY':{
   const first=coin(g,actor),second=coin(g,actor);
   if(first&&second)g.pendingReferenceChoice=coinEnergyChoice(p,id(card));
   break;
  }
  case 'TRAINER_POKEMON_EXCHANGE':{
   const returned=ids('returnCards');assert(returned.length>0&&returned.length<=plan.limit&&returned.every(ident=>p.hand.some(c=>id(c)===ident&&c.kind==='pokemon')),'POKEMON_EXCHANGE_RETURN_CHANGED');
   moveChosen(g,p,'hand',returned,'deck');
   event(g,actor,'RETURN_TO_DECK',{mechanic:'TRAINER_POKEMON_EXCHANGE',sourceId:id(card),returned:[...returned]});
   g.pendingReferenceChoice=pokemonExchangeChoice(p,id(card),returned,[]);
   break;
  }
  case 'TRAINER_HAND_TRIM':{
   const choice=handTrimChoice(g,actor,id(card),plan);assert(choice,'NO_HAND_TRIM_TARGET');
   g.pendingReferenceChoice=choice;break;
  }
  case 'TRAINER_COIN_COUNTER':{
   if(coin(g,actor)){
    const targets=field(o).map(id);assert(targets.length,'NO_COUNTER_TARGET');
    g.pendingReferenceChoice={kind:'TRAINER_COIN_COUNTER',playerId:actor,sourceId:id(card),options:targets};
   }else counters(g,actor,p.active,plan.amount,{sourceType:'TRAINER'});
   break;
  }
  case 'MASS_PLACE_COUNTERS':{
   if(plan.predicate==='discardAbilityThreshold'&&!boardBonusApplies(g,p,o,plan))break;
   const statusApplies=plan.predicate!=='opponentActiveStatus'||specialConditions(o.active).length>0;
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(!statusApplies)break;
   const targets=plan.target==='active'?[o.active]:plan.target==='damagedOpponent'?field(o).filter(c=>c.damage>0):plan.target==='bothAbility'?[...field(p),...field(o)].filter(c=>record(c).abilities.length>0):field(o).filter(c=>plan.target==='all'||ids('target').includes(id(c)));
   if(plan.selfKnockout)markDirectKnockout(g,actor,card,m);
   if(plan.discardSourceEnergy)discardSelectedAttachment(g,actor,p,[card],card.energyCards.map(id));
   for(const mon of targets)counters(g,actor,mon,plan.amount,{attack:action.type==='attack_turn'});
   break;
  }
  case 'ABILITY_HAND_COST_EFFECT':{
   const index=p.hand.findIndex(c=>id(c)===ids('discard')[0]&&handCostMatches(c,plan));assert(index>=0,'HAND_ABILITY_COST_CHANGED');
   const paid=p.hand.splice(index,1)[0];p.discard.push(paid);event(g,actor,'DISCARD',{cardIds:[id(paid)],fromZone:'hand',sourceInstanceId:id(card)});
   if(plan.mode==='switch'){
    const chosen=o.bench.find(c=>id(c)===ids('target')[0]);
    if(!opponentPokemonEffectBlocked(g,actor,chosen))switchMon(g,o,ids('target')[0]);
   }
   else if(!opponentPokemonEffectBlocked(g,actor,o.active)){applySpecialStatus(g,actor,o.active,'BURNED');}
   break;
  }
  case 'ABILITY_TYPED_COST_COUNTER':{
   const index=p.hand.findIndex(c=>id(c)===ids('discard')[0]&&basicEnergy(c)&&c.energyType===plan.type);
   assert(index>=0,'COUNTER_COST_CHANGED');
   const target=field(o).find(c=>id(c)===ids('target')[0]);assert(target,'COUNTER_TARGET_CHANGED');
   const energy=p.hand.splice(index,1)[0];p.discard.push(energy);
   event(g,actor,'DISCARD',{cardIds:[id(energy)],fromZone:'hand',sourceInstanceId:id(card)});
   counters(g,actor,target,plan.amount);break;
  }
  case 'ABILITY_INSPECTED_OPPONENT_ENERGY_ATTACH':{
   event(g,actor,'REVEAL',{mechanic:m,cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});
   const chosen=ids('opponentEnergy');
   if(!chosen.length){assert(!o.hand.some(c=>c.kind==='energy'),'OPPONENT_ENERGY_SELECTION_REQUIRED');break;}
   const i=o.hand.findIndex(c=>id(c)===chosen[0]&&c.kind==='energy'),target=field(o).find(c=>id(c)===ids('opponentHolder')[0]);
   assert(i>=0&&target,'OPPONENT_ENERGY_ATTACH_CHANGED');
   if(!opponentPokemonEffectBlocked(g,actor,target)){
    target.energyCards.push(o.hand.splice(i,1)[0]);
    event(g,actor,'ATTACH_ENERGY',{mechanic:m,effectId:effect.effectId,energyId:chosen[0],targetInstanceId:id(target),fromZone:'hand',sourceOfficialCardId:record(card).officialCardId});
   }
   break;
  }
  case 'INSPECTED_OPPONENT_HAND_TRANSFER':{
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(action.type==='attack_turn'&&o.active.referenceProtection?.opponentTurn===g.turnNumber)break;
   event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});
   const chosen=ids('opponentCards'),moved=[];
   if(plan.destination==='bench'){
    for(const ident of chosen){
     const card=o.hand.find(c=>id(c)===ident&&inspectedHandCandidate(c,plan));
     assert(card,'INSPECTED_HAND_SELECTION_CHANGED');
     bench(g,o,card,false,'hand');
    }
    break;
   }
   for(const ident of chosen){
    const index=o.hand.findIndex(c=>id(c)===ident&&inspectedHandCandidate(c,plan));
    assert(index>=0,'INSPECTED_HAND_SELECTION_CHANGED');moved.push(o.hand.splice(index,1)[0]);
   }
   if(plan.destination==='discard')o.discard.push(...moved);else o.deck.push(...moved);
   event(g,actor,plan.destination==='discard'?'DISCARD':'RETURN_TO_DECK',{cardIds:chosen,fromZone:'hand',...(plan.destination==='bottom'?{position:'bottom',privateTo:actor}:{})});
   break;
  }
  case 'COIN_POST_SELECTION':{
   let heads=0;
   const details={mechanic:m,sourceId:id(card),effectId:effect.effectId};
   if(plan.untilTails){while(coin(g,actor,details)){assert(++heads<1000,'COIN_SEQUENCE_LIMIT_SAFE_STOP');}}
   else for(let i=0;i<postCoinCount(p,plan);i++)if(coin(g,actor,details)!==Boolean(plan.tails))heads++;
   if(!plan.ability&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.mode==='mill'){
    const discarded=o.deck.splice(0,heads*2);o.discard.push(...discarded);
    event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'deck',playerId:o.id});
   }else{
    const target=o.active,blocked=plan.mode==='opponentEnergyDiscard'&&(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target)||energyAttackEffectGuard(g,actor,target)||opponentPokemonEffectBlocked(g,actor,target));
    const choice=blocked?null:postCoinChoice(g,actor,card,effect,heads);
    if(!choice&&plan.mode==='deckRoute'&&heads>0){event(g,actor,'SEARCH_DECK',{selectedCount:0,destination:'attached',privateTo:actor});shuffle(g,p);}
    if(choice){
     if(plan.mode==='visibleDeck')event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});
     event(g,actor,'ADD_STATE',{...details,heads,limit:choice.limit,privateTo:actor});
     g.pendingReferenceChoice=choice;
    }
   }
   break;
  }
  case 'ATTACK_BLIND_HAND_CHOICE':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!opponentPokemonEffectBlocked(g,actor,o.active))
    resolveBlindHand(g,actor,o,ids('blindHand'),plan.destination);
   break;
  case 'ATTACK_PAID_ACTIVE_STACK_DISCARD':{
   const index=card.energyCards.findIndex(c=>id(c)===ids('energy')[0]&&record(c)?.name===plan.energyName);
   if(index<0)break;
   const energy=card.energyCards.splice(index,1)[0];
   p.discard.push(energy);
   event(g,actor,'DISCARD',{cardIds:[id(energy)],fromZone:'attached',sourceInstanceId:id(card)});
   const defender=o.active;
   if(defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender))
    returnStack(g,o,defender,'discard');
   break;
  }
  case 'ATTACK_REDISTRIBUTE_BENCH_COUNTERS':{
   const selected=new Set(ids('moveCounters')),counts=new Map();
   for(const token of benchCounterTokens(o))if(selected.has(token.id))counts.set(token.sourceId,(counts.get(token.sourceId)||0)+1);
   for(const [source,amount] of counts)moveDamageCounters(g,actor,o.bench.find(c=>id(c)===source),o.active,amount,{attack:true,max:amount});
   break;
  }
  case 'ATTACK_MOVE_BENCH_COUNTERS':{
   const source=counterMoveSources(p,plan).find(c=>id(c)===ids('counterSource')[0]);
   const defender=plan.targetActive?o.active:target();
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(source&&defender){
    const count=source.damage/10;
    moveDamageCounters(g,actor,source,defender,count,{attack:true,max:count});
   }
   break;
  }
  case 'ATTACK_SELECTED_ENERGY_DAMAGE':{
   const mon=field(o).find(c=>id(c)===action.targetIds?.[0]);
   assert(mon,'SELECTED_DAMAGE_TARGET_REQUIRED');
   const amount=plan.unit?energyUnits(card).filter(unit=>!plan.type||unit.includes(plan.type)).length*plan.unit:plan.amount;
   damage(g,actor,mon,amount,{bench:mon!==o.active,skipWeakness:plan.skipWeakness,skipResistance:plan.skipResistance});
   break;
  }
  case 'ATTACK_COIN_PER_TARGET':{
   // Roll once per physical opponent Pokemon before applying damage; damage
   // prevention and its own coin effects must not change the target-roll order.
   const targets=field(o).filter(mon=>coin(g,actor));
   for(const mon of targets)damage(g,actor,mon,plan.amount,{bench:mon!==o.active});
   break;
  }
  case 'ATTACK_NAMED_STADIUM_SPREAD':{
   damage(g,actor,o.active,Number(effect.damage));
   if(g.stadium&&record(g.stadium).name.includes(plan.name))
    for(const mon of o.bench)damage(g,actor,mon,plan.amount,{bench:true});
   break;
  }
  case 'ATTACK_REPEAT_TARGET_DAMAGE':{
   const allocation=action.selections?.allocation||{};
   // One damage calculation per chosen Pokemon, not one hit per selection.
   // The common allocation gate validates exact count and opponent-only IDs.
   for(const mon of field(o)){
    const count=allocation[id(mon)]||0;
    if(count)damage(g,actor,mon,count*plan.unit,{bench:mon!==o.active,skipWeakness:true,skipResistance:true});
   }
   break;
  }
  case 'ATTACK_MULTI_STATUS':{
   const target=o.active;
   damage(g,actor,target,Number(effect.damage)||0);
   const statuses=plan.coin&&!coin(g,actor)?plan.tailsStatuses:plan.statuses;
   // Damage-and-effect protection must block the opponent's statuses, not
   // the attack's coin or its subsequent self-switch.
   const protectedTarget=target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target);
   for(const status of statuses){
    if(protectedTarget){event(g,actor,'STATUS_CONDITION',{attack:true,status,targetInstanceId:id(target),prevented:true});continue;}
    if(applySpecialStatus(g,actor,target,status,{attack:true})&&orientationConditions.includes(status))delete target.statusConditionInfo;
   }
   if(plan.switchSelf&&p.bench.length){
    assert(action.targetIds?.length===1,'MULTI_STATUS_SWITCH_REQUIRED');
    switchMon(g,p,action.targetIds[0]);
   }
   break;
  }
  case 'ATTACK_KO_PROTECT':{
   const defender=o.active,prior=defender.damage||0;
   const actual=damage(g,actor,defender,Number(effect.damage));
   if(actual>0&&prior<defender.hp&&defender.damage>=defender.hp){
    card.referenceProtection={opponentTurn:g.turnNumber+1};
    event(g,actor,'ADD_STATE',{mechanic:m,targetInstanceId:id(card),knockoutTargetInstanceId:id(defender),opponentTurn:g.turnNumber+1});
   }
   break;
  }
  case 'ATTACK_SPREAD_DAMAGE':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.discardAttached!==undefined){
    const chosen=plan.discardAttached==='all'?(card.energyCards||[]).filter(c=>!plan.type||selectedAttachmentUnits(card,c,plan)>0).map(id):ids('energy');
    discardSelectedAttachment(g,actor,p,[card],chosen);
   }
   const targets=spreadTargets(g,effect,p,o);
   const amount=plan.prizeUnit===undefined?plan.amount:(6-o.prizes)*plan.prizeUnit;
   for(const mon of targets)
    if(plan.count===null||action.targetIds?.includes(id(mon)))damage(g,actor,mon,plan.counterUnit?mon.damage/10*plan.counterUnit:amount,
      {bench:mon!==o.active,ignore:plan.ignoreDefense,skipWeakness:plan.ignoreDefense||plan.skipWeakness,skipResistance:plan.ignoreDefense||plan.skipResistance});
   if(plan.discardStadiumAfterSpread&&g.stadium)discardCurrentStadium(g,actor);
   if(plan.activeStatus&&o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active))
    applySpecialStatus(g,actor,o.active,plan.activeStatus,{attack:true});
   if(plan.recoil)command(g,actor,{command:'DAMAGE',amount:plan.recoil},{targetIds:[id(card)]});
   break;
  }
  case 'CONTEXT_ATTACK_BONUS':
   damage(g,actor,o.active,plan.base+(contextBonus(g,effect,p,o)?plan.bonus:0));
   break;
  case 'ATTACK_PRIZE_BONUS_RECOIL':
   assert(Number.isInteger(o.prizes)&&o.prizes>=0&&o.prizes<=6,'INVALID_OPPONENT_PRIZE_STATE');
   damage(g,actor,o.active,plan.base+(6-o.prizes)*plan.unit);
   command(g,actor,{command:'DAMAGE',amount:plan.recoil},{targetIds:[id(card)]});
   break;
  case 'MASS_ENERGY_COUNT_DISCARD':{
   const pool=energyCountPool(p,card,plan),chosen=plan.all?pool.map(id):ids('energy');
   assert(chosen.length<=plan.limit&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'ENERGY_COUNT_DISCARD_CHANGED');
   if(plan.zone==='hand'){
    for(const ident of chosen){const index=p.hand.findIndex(c=>id(c)===ident);p.discard.push(p.hand.splice(index,1)[0]);event(g,actor,'DISCARD',{cardIds:[ident],fromZone:'hand'});}
   }else discardSelectedAttachment(g,actor,p,field(p),chosen);
   damage(g,actor,o.active,plan.base+chosen.length*plan.unit);break;
  }
  case 'ATTACK_DISCARD_FIELD_BASIC': {
   const energy=ids('energy');
   discardSelectedAttachment(g,actor,p,field(p),energy);
   damage(g,actor,o.active,energy.length*plan.unit);
   break;
  }
  case 'MASS_HAND_ACQUISITION':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.benchLimitSearch){
    const selected=ids('cards');assert(selected.length<=Math.min(p.bench.length,p.deck.length),'BENCH_LIMIT_SEARCH_COUNT');
    searchSelectedDeck(g,actor,p,selected,{reveal:false});
   }else if(plan.mode==='bottom'){
    const n=Math.min(p.deck.length,plan.amount);
    if(n){p.deck.unshift(...p.deck.splice(p.deck.length-n,n).reverse());draw(g,p,n);}
   }else if(ids('acquire')[0]==='do'){
    if(plan.mode==='search')searchSelectedDeck(g,actor,p,ids('cards'),{reveal:false});
    else draw(g,p,Math.min(plan.amount,p.deck.length));
   }
   break;
  }
  case 'ATTACK_OPTIONAL_DRAW_TO_LIMIT':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(ids('drawChoice')[0]==='draw')draw(g,p,Math.max(0,plan.limit-p.hand.length));
   break;
  case 'ATTACK_CONDITIONAL_DAMAGE_PROTECTION':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   card.referenceBasicDamageProtection={turn:g.turnNumber+1,...(plan.allAttackers?{allAttackers:true,exceptType:null}:plan.prism?{prism:plan.prism}:plan.attackerCondition?{attackerCondition:plan.attackerCondition}:plan.evolvedOnly?{evolvedOnly:true,...(plan.reduction?{reduction:plan.reduction}:{})}:{threshold:plan.threshold})};
   break;
  case 'ATTACK_PEEK_OPTIONAL_DISCARD':{
   const chosen=ids('peekDiscard'),top=p.deck[0];
   assert(chosen.length<=1&&(!chosen.length||id(top)===chosen[0]),'PEEK_DISCARD_TARGET_CHANGED');
   event(g,actor,'SEARCH_DECK',{inspectedCount:top?1:0,selectedCount:chosen.length,privateTo:actor});
   if(chosen.length){p.discard.push(p.deck.shift());event(g,actor,'DISCARD',{cardIds:chosen,fromZone:'deck',playerId:p.id});}
   break;
  }
  case 'ATTACK_BASIC_DAMAGE_PROTECTION':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   card.referenceBasicDamageProtection={turn:g.turnNumber+1,exceptType:plan.exceptType};
   break;
  case 'ATTACK_BOTH_SLEEP_BOOST':
   damage(g,actor,o.active,Number(effect.damage));
   applySpecialStatus(g,actor,card,'ASLEEP',{attack:true});
   if(o.active.damage<o.active.hp)applySpecialStatus(g,actor,o.active,'ASLEEP',{attack:true});
   card.referenceNamedNextDamageBoost={turn:g.turnNumber+2,attackName:null,amount:plan.amount};break;
  case 'ATTACK_NAMED_FIELD_RECOIL':{
   const affected=field(p).filter(c=>plan.names.includes(record(c).name));
   damage(g,actor,o.active,affected.length*plan.unit);
   for(const mon of affected)command(g,actor,{command:'DAMAGE',amount:plan.recoil},{targetIds:[id(mon)]});
   break;
  }
  case 'ATTACK_OPTIONAL_TYPED_BENCH_SPREAD':{
   damage(g,actor,o.active,Number(effect.damage));
   const chosen=ids('energy');
   assert(chosen.length<=1&&chosen.every(ident=>(card.energyCards||[]).some(c=>id(c)===ident&&selectedAttachmentUnits(card,c,plan)>0)),'INVALID_OPTIONAL_SPREAD_ENERGY');
   if(chosen.length){discardSelectedAttachment(g,actor,p,[card],chosen);for(const mon of o.bench)damage(g,actor,mon,plan.amount,{bench:true});}
   break;
  }
  case 'ATTACK_CHOSEN_DECK_ORDER':{
   const side=ids('mode')[0];assert(['own','opponent'].includes(side),'DECK_ORDER_SIDE');
   const owner=side==='own'?p:o,window=owner.deck.slice(0,plan.count);
   if(window.length){const choice={kind:'ATTACK_PRIVATE_DECK_CHOICE',mode:'order',playerId:actor,ownerId:owner.id,sourceId:id(card),effectId:effect.effectId,window:window.map(id),picked:[],options:window.map(id),revealed:window.map(c=>({id:id(c),name:record(c).name,officialCardId:record(c).officialCardId}))};g.pendingReferenceChoice=choice;event(g,actor,'REVEAL',{cards:choice.revealed,privateTo:actor});}
   break;
  }
  case 'ATTACK_SELF_RETURN_SEARCH':{
   const sourceId=id(card);returnStack(g,p,card,'deck');
   if(g.status==='finished')break;
   const promote=g.pendingReferenceChoice?.kind==='PROMOTE';
   g.pendingReferenceChoice={kind:'ATTACK_PRIVATE_DECK_CHOICE',mode:'search',playerId:actor,ownerId:p.id,sourceId,effectId:effect.effectId,limit:plan.limit,picked:[],options:[...p.deck.map(id),null],promote:!!promote};
   break;
  }
  case 'ATTACK_BOTH_HAND_ENERGY':{
   g.pendingReferenceChoice=bothHandEnergyChoice(g,actor,id(card),effect.effectId,o.id);break;
  }
  case 'ATTACK_DEFERRED_COPY':lateCopyStart(g,actor,card,effect);break;
  case 'ATTACK_COIN_SELF_SWAP':{
   if(coin(g,actor,{mechanic:m,sourceId:id(card),effectId:effect.effectId})){
    if(selfSwapCandidates(p).length)g.pendingReferenceChoice=selfSwapChoice(g,actor,card,effect.effectId);else shuffle(g,p);
   }break;
  }
  case 'ATTACK_TRAINER_COIN_GATE':{
   damage(g,actor,o.active,Number(effect.damage));
   g.referenceTrainerCoinGate={actor,target:o.id,turn:g.turnNumber+1,sourceId:id(card),effectId:effect.effectId};
   event(g,actor,'ADD_STATE',{mechanic:m,targetPlayer:o.id,turn:g.turnNumber+1,sourceId:id(card),effectId:effect.effectId});
   break;
  }
  case 'ATTACK_DELAYED_PRIZE_BONUS':
  case 'ATTACK_HAND_ENERGY_END_TURN':{
   const target=o.active;damage(g,actor,target,Number(effect.damage));
   if(target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target)&&!energyAttackEffectGuard(g,actor,target)&&!opponentPokemonEffectBlocked(g,actor,target,'POKEMON',true)){
    if(m==='ATTACK_DELAYED_PRIZE_BONUS')target.referenceDelayedPrizeBonus={actor,turn:g.turnNumber+2,amount:plan.amount};
    else target.referenceHandEnergyEndTurn={turn:g.turnNumber+1};
    event(g,actor,'ADD_STATE',{mechanic:m,targetInstanceId:id(target),turn:g.turnNumber+(m==='ATTACK_DELAYED_PRIZE_BONUS'?2:1)});
   }
   break;
  }
  case 'ATTACK_OPPONENT_DISCARD_ENERGY_ROUTE':{
   const chosen=ids('energy');assert(chosen.length<=plan.limit&&new Set(chosen).size===chosen.length,'OPPONENT_ENERGY_COUNT');
   for(const [i,ident] of chosen.entries()){
    const index=o.discard.findIndex(c=>id(c)===ident&&c.kind==='energy'),target=field(o).find(c=>id(c)===ids('attachTo'+i)[0]);assert(index>=0&&target,'OPPONENT_ENERGY_ROUTE_CHANGED');
    if(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target)||energyAttackEffectGuard(g,actor,target)||opponentPokemonEffectBlocked(g,actor,target,'POKEMON',true))continue;
    target.energyCards.push(o.discard.splice(index,1)[0]);energyAttached(g,o.id,target,{energyId:ident,fromZone:'discard',sourcePlayerId:actor});
   }
   break;
  }
  case 'ATTACK_NEXT_COST_INCREASE':{
   const target=o.active;damage(g,actor,target,Number(effect.damage));
   if(target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target)&&!energyAttackEffectGuard(g,actor,target)&&!opponentPokemonEffectBlocked(g,actor,target))target.referenceNextCostIncrease={turn:g.turnNumber+1,amount:plan.amount};
   break;
  }
  case 'ATTACK_FUTURE_TEAM_GUARD':
   damage(g,actor,o.active,Number(effect.damage));card.referenceFutureTeamGuard={turn:g.turnNumber+1};break;
  case 'ABILITY_DRAW_OPTIONAL_BOTTOM':{
   draw(g,p,1);
   g.pendingReferenceChoice={kind:m,playerId:actor,sourceId:id(card),effectId:effect.effectId,options:[...p.hand.map(id),null]};
   break;
  }
  case 'ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS':{
   const target=p.active,choice=ids('statusChoice')[0];
   heal(g,actor,target,plan.amount);
   if(choice){
    removeSpecialCondition(target,choice);
    event(g,actor,'STATUS_CONDITION',{targetInstanceId:id(target),status:null,previous:choice});
   }
   break;
  }
  case 'ABILITY_COIN_CHOOSE_STATUS':{
   assert(o.active,'NO_OPPONENT_ACTIVE');
   if(coin(g,actor,{mechanic:m,sourceInstanceId:id(card),effectId:effect.effectId}))
    g.pendingReferenceChoice={kind:m,playerId:actor,sourceId:id(card),targetId:id(o.active),effectId:effect.effectId,options:['POISONED','BURNED','CONFUSED']};
   break;
  }
  case 'ATTACK_COIN_STATUS_CHOICE':{
   const target=o.active;damage(g,actor,target,Number(effect.damage));
   if(coin(g,actor)&&target.damage<target.hp&&target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target)&&!energyAttackEffectGuard(g,actor,target)&&!opponentPokemonEffectBlocked(g,actor,target))g.pendingReferenceChoice={kind:'ATTACK_COIN_STATUS_CHOICE',playerId:actor,sourceId:id(card),effectId:effect.effectId,targetId:id(target),options:[...specialConditionOrder]};
   break;
  }
  case 'ATTACK_BENCH_SEARCH_MOVE_ENERGY':{
   const chosen=ids('cards'),energies=ids('energy'),pool=p.bench.length<benchLimit(g,p)?p.deck.filter(c=>c.kind==='pokemon'&&record(c)?.facts.basic):[];
   assert(chosen.length<=1&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'BENCH_SEARCH_MOVE_CARD_CHANGED');
   assert(energies.length===(chosen.length&&card.energyCards.length?1:0)&&energies.every(ident=>card.energyCards.some(c=>id(c)===ident)),'BENCH_SEARCH_MOVE_ENERGY_CHANGED');
   searchSelectedDeck(g,actor,p,chosen,{destination:'bench'});
   if(energies.length)moveAttachedEnergy(g,actor,card,p.bench.find(c=>id(c)===chosen[0]),energies[0]);
   break;
  }
  case 'ATTACK_OPPONENT_COUNTER_ROUTE':{
   const defender=o.active;if(defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender))applySpecialStatus(g,actor,defender,'CONFUSED',{attack:true});
   const tokens=allCounterTokens(o),chosen=new Set(ids('moveCounters')),routes=[];
   for(let i=0;i<tokens.length;i++)if(chosen.has(tokens[i].id)){
    const source=field(o).find(c=>id(c)===tokens[i].sourceId),target=field(o).find(c=>id(c)===ids('counterTo'+i)[0]);assert(source&&target&&source!==target,'COUNTER_ROUTE_TARGET_CHANGED');routes.push({source,target});
   }
   assert(routes.length===chosen.size,'COUNTER_ROUTE_SOURCE_CHANGED');
   const activeRoutes=routes.filter(({source,target})=>!energyAttackEffectGuard(g,actor,source)&&!opponentPokemonEffectBlocked(g,actor,source)&&source.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,source)&&!benchCounterGuard(g,actor,target)&&target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target));
   for(const {source} of activeRoutes){assert(source.damage>=10,'COUNTER_ROUTE_SOURCE_INSUFFICIENT');source.damage-=10;}
   for(const {source,target} of activeRoutes){counters(g,actor,target,1,{attack:true});event(g,actor,'MOVE_DAMAGE_COUNTERS',{sourceInstanceId:id(source),targetInstanceId:id(target),counterCount:1});}
   break;
  }
  case 'ATTACK_HAND_ATTACH_SCALE':{
   const chosen=ids('energy');
   assert(new Set(chosen).size===chosen.length&&chosen.every(ident=>p.hand.some(c=>id(c)===ident&&basicEnergy(c)&&c.energyType===plan.type)),'HAND_ATTACH_SCALE_SELECTION_CHANGED');
   for(const ident of chosen){const i=p.hand.findIndex(c=>id(c)===ident);card.energyCards.push(p.hand.splice(i,1)[0]);energyAttached(g,actor,card,{energyId:ident,fromZone:'hand'});}
   damage(g,actor,o.active,energyUnits(card).filter(u=>u.includes(plan.type)).length*plan.unit);break;
  }
  case 'ATTACK_DISCARD_DISTINCT_TYPED_ENERGY':{
   const chosen=typedDiscardOptions(card,plan.types).find(c=>c.id===ids('energySet')[0]);assert(chosen,'TYPED_ENERGY_SET_CHANGED');
   damage(g,actor,o.active,Number(effect.damage));discardSelectedAttachment(g,actor,p,[card],chosen.energyIds);break;
  }
  case 'ATTACK_MODIFIED_CONFUSION':{
   const target=o.active;
   if(target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target)&&applySpecialStatus(g,actor,target,'CONFUSED',{attack:true}))target.statusConditionInfo={referenceConfusionCounters:plan.count};
   break;
  }
  case 'ATTACK_PEEK_HIDDEN_PRIZE':{
   const choice=ids('prizeSlot')[0];if(!choice)break;
   assert(hiddenPrizeOptions(o).some(c=>id(c)===choice),'HIDDEN_PRIZE_CHANGED');
   const slot=Number(choice.slice('prize-slot-'.length)),prize=o.prizeCards.find(c=>id(c)===prizeLayout(o)[slot]);
   assert(prize,'HIDDEN_PRIZE_MISSING');event(g,actor,'REVEAL',{mechanic:m,zone:'prize',slot,card:publicPrizeCard(prize),privateTo:actor});break;
  }
  case 'ATTACK_OPPONENT_SWITCH_DAMAGE':{
   const defender=o.active;
   if(o.bench.length&&defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender))g.pendingReferenceChoice={kind:'SWITCH',playerId:o.id,attackEffectId:effect.effectId,attackSwitchDamage:plan.amount,options:o.bench.map(id)};
   break;
  }
  case 'ATTACK_HAND_COUNT_PRIZES':{
   if(p.hand.length===plan.threshold){
    const count=Math.min(plan.count,p.prizeCards.length),taken=takeReferencePrizes(g,p,count);
    event(g,actor,'ADD_STATE',{mechanic:m,prizesTaken:count,cardIds:taken,privateTo:actor});
    if(g.pendingPrizeSelection?.playerId===actor||g.pendingPrizeSelectionQueue?.some(q=>q.playerId===actor)){g.referenceHandResetAfterPrize={actor,turn:g.turnNumber};break;}
   }
   resetHand(g,p,0);
   if(p.prizes===0){g.status='finished';g.winner=actor;}
   break;
  }
  case 'ATTACK_TOP_DISCARD_RECOVER':{
   const top=deckWindow(p.deck,plan),chosen=ids('cards');
   assert(chosen.length===Math.min(plan.amount,top.length)&&chosen.every(ident=>top.some(c=>id(c)===ident)),'TOP_DISCARD_RECOVER_SELECTION_CHANGED');
   p.deck.splice(0,top.length);p.discard.push(...top);
   if(top.length)event(g,actor,'DISCARD',{cardIds:top.map(id),fromZone:'deck'});
   if(chosen.length){const i=p.discard.findIndex(c=>id(c)===chosen[0]);assert(i>=0,'TOP_DISCARD_RECOVER_MISSING');p.hand.push(p.discard.splice(i,1)[0]);event(g,actor,'REVEAL',{cardIds:chosen,fromZone:'discard'});event(g,actor,'ADD_TO_HAND',{cardIds:chosen,fromZone:'discard'});}
   break;
  }
  case 'ATTACK_PREVIOUS_OTHER_PRISM_BONUS':{
   const events=g.history.filter(h=>h.turnNumber===g.turnNumber-2&&h.player===actor);
   const used=events.some(h=>h.type==='attack'&&h.details?.attackerInstanceId&&h.details.attackerInstanceId!==id(card)&&hasPrism(records.get(String(h.details.referenceOfficialCardId)),plan.prism));
   const failed=events.some(h=>h.details?.command==='ATTACK_FAILED'||h.details?.command==='CONFUSION_ATTACK_FAILED');
   damage(g,actor,o.active,plan.base+(used&&!failed?plan.bonus:0));break;
  }
  case 'ATTACK_PREVIOUS_PRIZE_BONUS':
   damage(g,actor,o.active,plan.base+plan.unit*(o.referencePrizeTakenByTurn?.[g.turnNumber-1]||0));break;
  case 'ATTACK_PRIZE_COUNT_WIN':
   if(p.prizes===plan.threshold){g.status='finished';g.winner=actor;event(g,actor,'ADD_STATE',{mechanic:m,win:true});}
   break;
  case 'ATTACK_ATTACHED_TYPE_SEARCH':{
   const chosen=ids('cards'),pool=attachedTypeSearchPool(p,card);
   assert(chosen.length<=plan.limit&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'INVALID_ATTACHED_TYPE_SEARCH');
   searchSelectedDeck(g,actor,p,chosen);break;
  }
  case 'ATTACK_DISCARD_ABILITY_COUNTER_MULTIPLY':{
   if(discardAbilityCount(g,p,plan.name)<plan.threshold)break;
   for(const mon of field(o).filter(c=>action.targetIds?.includes(id(c)))){const count=mon.damage/10*(plan.multiplier-1);if(count)counters(g,actor,mon,count,{attack:true});}
   break;
  }
  case 'ATTACK_OWN_TOOL_COST':{
   const chosen=ids('ownToolCost'),tools=card.tools||[];
   if(!tools.length){event(g,actor,'ATTACK_FAILED',{effectId:effect.effectId,predicate:'ownTool'});break;}
   assert(chosen.length===1&&tools.some(t=>id(t)===chosen[0]),'INVALID_OWN_TOOL_COST');
   p.discard.push(tools.splice(tools.findIndex(t=>id(t)===chosen[0]),1)[0]);
   event(g,actor,'DISCARD',{cardIds:chosen,sourceInstanceId:id(card),fromZone:'attached'});
   refresh(g);
   damage(g,actor,o.active,Number(effect.damage));break;
  }
  case 'ATTACK_NAMED_SUPPORTER_REVEAL_BONUS':{
   const chosen=ids('revealCards'),cards=chosen.map(ident=>p.hand.find(c=>id(c)===ident&&record(c)?.category==='supporter'&&record(c).name===plan.name));
   assert(cards.every(Boolean)&&new Set(chosen).size===chosen.length&&chosen.length<=(plan.limit??p.hand.length),'INVALID_NAMED_SUPPORTER_REVEAL');
   if(cards.length)event(g,actor,'REVEAL',{cardIds:chosen,fromZone:'hand'});
   damage(g,actor,o.active,plan.base+cards.length*plan.unit);
   if(plan.returnDeck&&cards.length){moveChosen(g,p,'hand',chosen,'deck',false);shuffle(g,p);}
   break;
  }
  case 'ATTACK_DISCARD_TOOL_BEFORE_DAMAGE':{
   const defender=o.active;
   let discardedTool=false;
   if((defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender))&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender)){
    const tools=(defender.tools||[]).splice(0);
    discardedTool=tools.length>0;
    const special=plan.specialEnergy?(defender.energyCards||[]).filter(c=>c.isSpecial):[];
    if(plan.specialEnergy)defender.energyCards=(defender.energyCards||[]).filter(c=>!c.isSpecial);
    const removed=[...tools,...special];
    o.discard.push(...removed);
    if(removed.length)event(g,actor,'DISCARD',{cardIds:removed.map(id),sourceInstanceId:id(defender),fromZone:'attached'});
    refresh(g);
   }
   damage(g,actor,defender,Number(effect.damage));
   if(plan.paralyzeOnDiscard&&discardedTool&&defender.damage<defender.hp)applySpecialStatus(g,actor,defender,'PARALYZED',{attack:true});
   break;
  }
  case 'ATTACK_EVOLUTION_BONUS_DISCARD':{
   const evolved=record(o.active).facts.stage>0;
   damage(g,actor,o.active,plan.base+(evolved?plan.bonus:0));
   if(evolved)discardSelectedAttachment(g,actor,p,[card],(card.energyCards||[]).map(id));
   break;
  }
  case 'ATTACK_PRIZE_BONUS_DISCARD':
   damage(g,actor,o.active,plan.base+(6-o.prizes)*plan.unit);
   discardSelectedAttachment(g,actor,p,[card],ids('energy'));
   break;
  case 'ATTACK_DISCARD_DEFENDER_ENERGY':
  case 'ATTACK_COIN_DISCARD_DEFENDER_ENERGY':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if((m!=='ATTACK_COIN_DISCARD_DEFENDER_ENERGY'||coin(g,actor))&&
      (o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active))&&!energyAttackEffectGuard(g,actor,o.active)){
    if(plan.status)applySpecialStatus(g,actor,o.active,plan.status,{attack:true});
    discardSelectedAttachment(g,actor,o,[o.active],ids('energy'),{pokemonEffect:true});
   }
   break;
  case 'ATTACK_HEAL_OWN_TARGET':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   {const target=find(g,ids('healTarget')[0])?.card;if(target)heal(g,actor,target,plan.amount);}
   break;
  case 'ATTACK_SPLASH_OWN_BENCH':
   damage(g,actor,o.active,Number(effect.damage));
   for(const bench of p.bench)damage(g,actor,bench,plan.benchDamage,{bench:true});
   break;
  case 'ATTACK_DISABLE_SELECTED_MOVE': {
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const move=record(o.active).attacks.find(attack=>attack.effectId===ids('attackChoice')[0]);
   if(move&&(o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active))&&!energyAttackEffectGuard(g,actor,o.active)&&!opponentPokemonEffectBlocked(g,actor,o.active))
    o.active.referenceNamedAttackLock={turn:g.turnNumber+1,attackName:move.name};
   break;
  }
  case 'ATTACK_ATTACH_BASIC_FROM_HAND': {
   const energyId=ids('energy')[0];
   if(energyId){
    const index=p.hand.findIndex(c=>id(c)===energyId&&basicEnergy(c));
    const target=plan.target==='self'?card:field(p).find(c=>id(c)===ids('attachTo')[0]);
    assert(index>=0&&target,'HAND_BASIC_ENERGY_ATTACHMENT_CHANGED');
    assert(handEnergyAllowed(g,p,target,p.hand[index]),'HAND_ENERGY_ATTACHMENT_LOCKED_THIS_TURN');
    const energy=p.hand.splice(index,1)[0];
    target.energyCards||=[];target.energyCards.push(energy);
    energyAttached(g,actor,target,{energyId,fromZone:'hand',sourceOfficialCardId:record(card).officialCardId});
   }
   break;
  }
  case 'ATTACK_LOCK_UNTIL_SWITCH':
   damage(g,actor,o.active,Number(effect.damage));
   card.referenceAttackLockUntilSwitch={attackName:plan.attackName};
   break;
  case 'CONDITIONAL_ATTACK_BONUS':
   damage(g,actor,o.active,plan.base+(attackBonusApplies(plan.predicate,p,o.active)?plan.bonus:0));
   break;
  case 'MASS_COUNT_COIN_DAMAGE':{
   const count=plan.metric==='fixed'?plan.flips:
    plan.metric==='ownNamedBoard'?field(p).filter(c=>record(c).name.includes(plan.name)).length:plan.metric==='ownTypedBoard'?field(p).filter(c=>effectiveTypes(g,c).includes(plan.type)).length:
    plan.metric==='ownTypedEnergy'?energyUnits(card).filter(unit=>unit.includes(plan.type)).length:
    plan.metric==='bothActiveEnergy'?energyUnits(card).length+energyUnits(o.active).length:
    plan.metric==='opponentBench'?o.bench.length:null;
   assert(Number.isInteger(count)&&count>=0,'INVALID_BOARD_COIN_COUNT');
   let hits=0;
   for(let i=0;i<count;i++){
    const heads=coin(g,plan.tails?o.id:actor);
    if(plan.tails?!heads:heads)hits++;
   }
   const target=plan.selectedTarget?field(o).find(c=>id(c)===action.targetIds?.[0]):o.active;
   assert(target,'MISSING_COIN_DAMAGE_TARGET');
   damage(g,actor,target,plan.base+(plan.bonuses?plan.bonuses[hits]:hits*plan.unit),{
    bench:o.bench.includes(target),skipWeakness:!!plan.skipWeakness,skipResistance:!!plan.skipResistance});
   break;
  }
  case 'ATTACK_ATTACHED_ENERGY_COINS':{
   let heads=0;
   for(const unit of energyUnits(card))if(coin(g,actor))heads++;
   damage(g,actor,o.active,heads*plan.unit);
   break;
  }
  case 'COIN_UNTIL_TAILS_MILL':{
   let heads=0;
   while(coin(g,actor))assert(++heads<1000,'COIN_SEQUENCE_LIMIT_SAFE_STOP');
   damage(g,actor,o.active,plan.base);
   const moved=o.deck.splice(0,heads);
   o.discard.push(...moved);
   if(moved.length)event(g,actor,'DISCARD',{cardIds:moved.map(id),fromZone:'deck',owner:o.id});
   break;
  }
  case 'MASS_COIN_OUTCOME':{
   if(plan.initialRecoil)command(g,actor,{command:'DAMAGE',amount:plan.initialRecoil},{targetIds:[id(card)]});
   let heads=0;
   for(let i=0;i<plan.flips;i++)if(coin(g,actor))heads++;
   const met=plan.when==='all'?heads===plan.flips:plan.when==='none'?heads===0:heads>=plan.threshold;
   const target=o.active,protectedTarget=(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target))||energyAttackEffectGuard(g,actor,target)||opponentPokemonEffectBlocked(g,actor,target);
   const amount=plan.failOnTails&&!met?0:plan.base+(plan.unit||0)*heads+(met?(plan.bonus||0):0);
   damage(g,actor,target,amount);
   if(met){
    if(plan.status&&!protectedTarget){applySpecialStatus(g,actor,target,plan.status,{attack:true});}
    if(plan.recoil)command(g,actor,{command:'DAMAGE',amount:plan.recoil},{targetIds:[id(card)]});
    if(plan.healTarget){const recipient=field(p).find(c=>id(c)===ids('healTarget')[0]);if(recipient?.damage>0)heal(g,actor,recipient,recipient.damage);}
    else if(plan.heal)heal(g,actor,card,plan.heal);
    if(plan.knockout)markDirectKnockout(g,actor,target,m,true);
    if(plan.mill){const discarded=o.deck.splice(0,heads);o.discard.push(...discarded);event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'deck',playerId:o.id});}
    if(plan.lock==='selfAttack')card.referenceCannotAttackTurn=g.turnNumber+2;
    if(plan.lock==='opponentAttack'&&!protectedTarget)target.referenceCannotAttackTurn=g.turnNumber+1;
    if(plan.lock==='opponentRetreat'&&!protectedTarget)target.referenceCannotRetreatTurn=g.turnNumber+1;
    if(plan.protect==='damageOnly')card.referenceBasicDamageProtection={turn:g.turnNumber+1,allAttackers:true,exceptType:null};
    else if(plan.protect)card.referenceProtection={opponentTurn:g.turnNumber+1};
   }
   break;
  }
  case 'ATTACK_CHOSEN_SELF_COUNTERS':{
   const chosen=ids('selfCounters')[0],count=chosen?Number(chosen.slice(9)):0;
   const before=card.damage||0;
   if(count)counters(g,actor,card,count,{attack:true});
   damage(g,actor,o.active,((card.damage||0)-before)/10*plan.unit);
   break;
  }
  case 'ATTACK_ZONE_DISCARD_DAMAGE':{
   let amount=plan.base;
   if(plan.mode==='optionalEnergyTarget'){
    const chosen=ids('discardHand'),defender=field(o).find(c=>id(c)===ids('damageTarget')[0]);
    assert(defender&&chosen.every(ident=>p.hand.some(c=>id(c)===ident&&c.kind==='energy')),'INVALID_ENERGY_DAMAGE_SELECTION');
    moveChosen(g,p,'hand',chosen,'discard',false);
    if(chosen.length)damage(g,actor,defender,chosen.length*plan.unit,{bench:defender!==o.active});
    break;
   }
   if(plan.mode==='requiredBasicHand'){
    const pool=p.hand.filter(c=>basicEnergy(c)&&c.energyType===plan.type),chosen=ids('discardHand');
    if(pool.length<plan.count){assert(chosen.length===0,'FAILED_HAND_COST_SELECTION');event(g,actor,'ATTACK_FAILED',{effectId:effect.effectId,predicate:'requiredBasicHand'});break;}
    assert(chosen.length===plan.count&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'REQUIRED_HAND_COST_SELECTION');
    moveChosen(g,p,'hand',chosen,'discard',false);
    if(plan.knockout)markDirectKnockout(g,actor,o.active,m,true);
   }else if(plan.mode==='optionalEnergyBonus'){
    const chosen=ids('discardHand');
    assert(chosen.length<=plan.limit&&new Set(chosen).size===chosen.length&&chosen.every(ident=>p.hand.some(c=>id(c)===ident&&c.kind==='energy')),'INVALID_ENERGY_DAMAGE_SELECTION');
    if(chosen.length)moveChosen(g,p,'hand',chosen,'discard',false);
    amount+=chosen.length*plan.unit;
   }else if(plan.mode==='optionalNamedSupporterDamage'){
    const chosen=ids('discardHand');
    assert(new Set(chosen).size===chosen.length&&chosen.every(ident=>p.hand.some(c=>id(c)===ident&&record(c)?.category==='supporter'&&record(c).name.includes(plan.nameContains))),'INVALID_NAMED_SUPPORTER_DAMAGE_SELECTION');
    if(chosen.length)moveChosen(g,p,'hand',chosen,'discard',false);
    amount+=chosen.length*plan.unit;
   }else if(plan.mode==='anyHand'){
    moveChosen(g,p,'hand',ids('discardHand'),'discard',false);
   }else if(plan.mode==='optionalAllHand'){
    if(ids('discardAll').length&&p.hand.length){moveChosen(g,p,'hand',p.hand.map(id),'discard',false);amount+=plan.bonus;}
   }else if(plan.mode==='optionalDeckTop'){
    const choice=ids('discardCount'),n=choice.length?Number(choice[0].slice(5)):0;
    assert(choice.length<=1&&Number.isInteger(n)&&n>=0&&n<=Math.min(plan.limit,p.deck.length)&&(!choice.length||choice[0]==='mill-'+n&&n>0),'INVALID_DECK_DISCARD_COUNT');
    if(n){const moved=p.deck.splice(0,n);p.discard.push(...moved);event(g,actor,'DISCARD',{cardIds:moved.map(id),fromZone:'deck',playerId:p.id});amount+=n*plan.unit;}
   }
   if(amount>0)damage(g,actor,o.active,amount);
   break;
  }
  case 'ATTACK_GUARDED_DAMAGE':{
   if(!attackGuardApplies(g,p,o,plan)){
    event(g,actor,'ATTACK_FAILED',{effectId:effect.effectId,predicate:plan.predicate});
    break;
   }
   if(plan.discardStadium)discardCurrentStadium(g,actor);
   damage(g,actor,o.active,Number(effect.damage),{skipWeakness:plan.skipWeakness,skipResistance:plan.skipResistance});
   break;
  }
  case 'MASS_BOARD_BONUS':{
   const applies=boardBonusApplies(g,p,o,plan)&&(!plan.optional||ids('stadiumBonus').length>0);
   if(applies&&plan.discardStadium&&plan.optional)discardCurrentStadium(g,actor);
   damage(g,actor,o.active,plan.base+(applies?plan.bonus:0),{skipWeakness:plan.skipWeakness});
   if(applies&&plan.discardStadium&&!plan.optional)discardCurrentStadium(g,actor);
   break;
  }
  case 'ATTACK_OPTIONAL_RECOIL_BONUS':{
   const accepted=ids('recoilBonus').length>0;
   damage(g,actor,o.active,plan.base+(accepted?plan.bonus:0));
   if(accepted){
    if(plan.consequence==='lock')card.referenceCannotAttackTurn=g.turnNumber+2;
    else if(plan.consequence==='return'){returnStack(g,p,card,'deck');shuffle(g,p);}
    else command(g,actor,{command:'DAMAGE',amount:plan.recoil},{targetIds:[id(card)]});
    if(plan.status&&o.active.damage<o.active.hp&&o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active)&&!energyAttackEffectGuard(g,actor,o.active)&&!opponentPokemonEffectBlocked(g,actor,o.active))applySpecialStatus(g,actor,o.active,plan.status,{attack:true});
   }
   break;
  }
  case 'SCALED_ATTACK_DAMAGE':
   if(['opponentHandEnergyCount','opponentHandTrainerCount'].includes(plan.metric))event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});
   damage(g,actor,o.active,Math.max(0,plan.base+(plan.subtract?-1:1)*plan.unit*attackMetric(g,plan,p,o)),{skipWeakness:plan.skipWeakness===true,skipResistance:plan.skipResistance===true});
   break;
  case 'ATTACK_RESET_HAND':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   resetHand(g,p,plan.amount);
   break;
  case 'ATTACK_HAND_REVEAL_COUNT':{
   const selected=ids('revealCards'),cards=selected.map(ident=>p.hand.find(c=>id(c)===ident&&handRevealCountCandidate(c,plan)));
   assert(cards.every(Boolean)&&new Set(selected).size===selected.length,'INVALID_HAND_REVEAL_SELECTION');
   if(cards.length)event(g,actor,'REVEAL',{cardIds:cards.map(id),fromZone:'hand'});
   damage(g,actor,o.active,revealCount(cards,plan)*plan.unit);break;
  }
  case 'ATTACK_PRIOR_DAMAGE_BONUS':{
   const amount=g.history.filter(h=>h.turnNumber===g.turnNumber-1&&h.player===o.id&&h.details?.command==='DAMAGE'&&h.details.attackDamageTargetPlayerId===p.id&&h.details.targetInstanceId===id(card)).reduce((sum,h)=>sum+h.details.amount,0);
   damage(g,actor,o.active,plan.base+amount);break;
  }
  case 'ATTACK_EXTRA_PRIZE':
   damage(g,actor,o.active,Number(effect.damage));break;
  case 'ATTACK_DELAYED_END_TURN_EFFECT':{
   const defender=o.active;
   if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
   if(plan.discardEnergy){
    const removed=card.energyCards.splice(0);
    p.discard.push(...removed);
    if(removed.length)event(g,actor,'DISCARD',{cardIds:removed.map(id),fromZone:'attached',sourceInstanceId:id(card)});
   }
   if(!opponentPokemonEffectBlocked(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!exAttackProtected(g,actor,defender)&&defender.referenceProtection?.opponentTurn!==g.turnNumber){
    defender.referenceDelayedEndTurn={turn:g.turnNumber+1,amount:plan.amount,...(plan.discardStack?{discardStack:true}:{})};
    event(g,actor,'ADD_STATE',{targetInstanceId:id(defender),turn:g.turnNumber+1});
   }
   break;
  }
  case 'ATTACK_HAND_ENERGY_TRAP':{
   const defender=o.active;
   if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
   if(!opponentPokemonEffectBlocked(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!exAttackProtected(g,actor,defender)&&defender.referenceProtection?.opponentTurn!==g.turnNumber){
    defender.referenceHandEnergyTrap={turn:g.turnNumber+1,amount:plan.amount};
    event(g,actor,'ADD_STATE',{targetInstanceId:id(defender),turn:g.turnNumber+1});
   }
   break;
  }
  case 'ATTACK_ZONE_BENCH':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const pool=zoneBenchPool(p,plan),chosen=ids('zoneBench');
   if(plan.zone==='deck')event(g,actor,'SEARCH_DECK',{selectedCount:chosen.length,inspectedCount:Math.min(p.deck.length,plan.window),privateTo:actor});
   for(const ident of chosen){
    const card=pool.find(c=>id(c)===ident);assert(card,'ZONE_BENCH_CARD_CHANGED');
    bench(g,p,card,false,plan.zone);
   }
   if(chosen.length)event(g,actor,'BENCH_FROM_ZONE',{cardIds:chosen,fromZone:plan.zone});
   if(plan.zone==='deck')shuffle(g,p);
   break;
  }
  case 'ATTACK_FIELD_EVOLUTION':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const targets=fieldEvolutionTargets(g,p,plan),chosen=ids('evolveTargets');
   for(const [i,mon] of targets.entries()){
    const physical=ids('fieldEvolution'+i)[0];
    if(physical&&(plan.benchAll||chosen.includes(id(mon))))trainerStageChange(g,p,mon,'attackFieldSearch',physical);
   }
   shuffle(g,p);
   break;
  }
  case 'OPPONENT_STAGE_CHANGE':{
   const attack=action.type==='attack_turn';
   if(attack&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const selected=trainerStageTargets(g,o,'forcedDevolve').filter(mon=>plan.scope==='all'||(plan.scope==='active'?mon===o.active:id(mon)===ids('devolveTarget')[0]));
   for(const mon of selected){
    if(opponentPokemonEffectBlocked(g,actor,mon)||attack&&(mon.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,mon)||energyAttackEffectGuard(g,actor,mon)))continue;
    trainerStageChange(g,o,mon,'forcedDevolve',id(mon.evolutionCards.at(-1)),plan.destination);
   }
   if(plan.destination==='deck')shuffle(g,o);
   break;
  }
  case 'ATTACK_OPPONENT_CHOOSES_DISCARD':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const ownCard=ids('ownDiscard')[0];
   if(ownCard){
    const index=p.hand.findIndex(c=>id(c)===ownCard);assert(index>=0,'ATTACK_HAND_DISCARD_CHANGED');
    p.discard.push(p.hand.splice(index,1)[0]);event(g,actor,'DISCARD',{cardIds:[ownCard],fromZone:'hand'});
   }
   const extra=plan.evolvedFrom&&boardBonusApplies(g,p,o,{predicate:'evolvedFromThisTurn',name:plan.evolvedFrom})?plan.extra:0;
   const details={mechanic:m,sourceId:id(card),effectId:effect.effectId,amount:Math.min(o.hand.length,plan.amount+extra),...(plan.destination?{destination:plan.destination}:{})};
   event(g,actor,'ADD_STATE',details);
   const choice=attackHandTrimChoice(g,actor,details.sourceId,details.effectId);
   if(choice)g.pendingReferenceChoice=choice;
   else if(plan.destination==='deck')shuffle(g,o);
   break;
  }
  case 'ATTACK_SUPPORTER_LOCK':
   g.referenceSupporterLock=[{playerId:o.id,turnNumber:g.turnNumber+1}];
   event(g,actor,'ADD_STATE',{mechanic:m,playerId:o.id,turnNumber:g.turnNumber+1});
   break;
  case 'ATTACK_PRIZE_REVEAL_BONUS':{
   const selected=ids('prizeReveal')[0];
   if(selected){
    p.prizeSlots||=prizeLayout(p);
    const slot=Number(selected.slice('prize-slot-'.length)),ident=p.prizeSlots[slot],prize=p.prizeCards.find(c=>id(c)===ident);
    assert(prize&&!p.referenceFaceUpPrizes?.[ident],'PRIZE_REVEAL_SELECTION_CHANGED');
    const visible=publicPrizeCard(prize);
    p.referenceFaceUpPrizes||={};p.referenceFaceUpPrizes[ident]=visible;
    event(g,actor,'REVEAL',{mechanic:m,prizeOwnerId:p.id,prizeInstanceId:ident,slot,zone:'prize',card:visible});
   }
   damage(g,actor,o.active,plan.base+(selected?plan.bonus:0));
   break;
  }
  case 'ATTACK_PRISM_REVEAL_COUNT':{
   const window=p.deck.slice(0,plan.limit),matching=window.filter(c=>hasPrism(record(c),plan.prism));
   event(g,actor,'REVEAL',{cardIds:window.map(id),fromZone:'deck',position:'top'});
   damage(g,actor,o.active,matching.length*plan.unit);
   for(const c of matching)p.discard.push(p.deck.splice(p.deck.indexOf(c),1)[0]);
   if(matching.length)event(g,actor,'DISCARD',{cardIds:matching.map(id),fromZone:'deck',playerId:p.id});
   const rest=window.filter(c=>!matching.includes(c));
   if(rest.length)event(g,actor,'RETURN_TO_DECK',{cardIds:rest.map(id),fromZone:'deck'});
   shuffle(g,p);
   break;
  }
  case 'ATTACK_BOTTOM_REVEAL_COUNT':{
   const groups=bottomRevealGroups(p.deck,plan);
   event(g,actor,'REVEAL',{cardIds:groups.window.map(id),fromZone:'deck',position:'bottom'});
   damage(g,actor,o.active,groups.count*plan.unit);
   p.deck.splice(p.deck.length-groups.window.length,groups.window.length);
   p.deck.push(...groups.pokemon);
   if(groups.pokemon.length)event(g,actor,'RETURN_TO_DECK',{cardIds:groups.pokemon.map(id),fromZone:'deck'});
   shuffle(g,p);
   p.discard.push(...groups.rest);
   if(groups.rest.length)event(g,actor,'DISCARD',{cardIds:groups.rest.map(id),fromZone:'deck',playerId:p.id});
   break;
  }
  case 'MASS_MILL_COUNT_DAMAGE':{
   let count=0;
   for(const side of plan.scope==='both'?[p,o]:[p]){
    const discarded=side.deck.splice(0,plan.limit);
    side.discard.push(...discarded);
    count+=discarded.filter(c=>plan.filter==='typedBasic'?basicEnergy(c)&&c.energyType===plan.type:plan.filter==='energy'?c.kind==='energy':plan.filter==='trainer'?['item','supporter','tool','stadium'].includes(record(c)?.category):c.kind==='pokemon'&&record(c).name.startsWith(plan.team+'の')).length;
    event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'deck',playerId:side.id});
   }
   damage(g,actor,o.active,plan.base+plan.unit*count);
   break;
  }
  case 'ATTACK_DISCARD_OWN_DECK_TOP':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const cards=p.deck.splice(0,plan.amount);
   p.discard.push(...cards);
   event(g,actor,'DISCARD',{cardIds:cards.map(id),fromZone:'deck'});
   break;
  }
  case 'ATTACK_RETURN_ENERGY_SPREAD':{
   const chosen=plan.optional?ids('energy'):(card.energyCards||[]).map(id);
   if(plan.optional)damage(g,actor,o.active,Number(effect.damage));
   if(chosen.length){
    for(const ident of chosen){
     const index=card.energyCards.findIndex(c=>id(c)===ident);
     assert(index>=0,'RETURN_ENERGY_NOT_ATTACHED');
     p.deck.push(card.energyCards.splice(index,1)[0]);
    }
    event(g,actor,'RETURN_TO_DECK',{cardIds:chosen,sourceInstanceId:id(card),fromZone:'attached'});
    shuffle(g,p);
   }
   const mon=(plan.optional?o.bench:field(o)).find(c=>id(c)===ids('returnTarget')[0]);
   if(mon&&(!plan.optional||chosen.length))damage(g,actor,mon,plan.amount,{bench:mon!==o.active});
   break;
  }
  case 'ATTACK_RECYCLE_BASIC_ENERGY':{
   const cards=p.discard.filter(c=>basicEnergy(c)&&c.energyType===plan.type),amount=cards.length*plan.unit;
   if(cards.length)event(g,actor,'REVEAL',{cardIds:cards.map(id),fromZone:'discard',toPlayer:o.id});
   if(plan.counters){
    if(amount)counters(g,actor,target(),amount,{attack:true});
   }else damage(g,actor,o.active,amount);
   if(cards.length){
    moveChosen(g,p,'discard',cards.map(id),'deck',false);
    shuffle(g,p);
   }
   break;
  }
  case 'ATTACK_DISCARD_OPPONENT_ATTACHMENTS':{
   const targets=field(o);
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   for(const mon of targets){
    if((mon.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,mon))||energyAttackEffectGuard(g,actor,mon)||opponentPokemonEffectBlocked(g,actor,mon))continue;
    const energies=mon.energyCards.filter(c=>c.isSpecial);
    const tools=plan.tools?mon.tools.splice(0):[];
    mon.energyCards=mon.energyCards.filter(c=>!c.isSpecial);
    const cards=[...energies,...tools];
    o.discard.push(...cards);
    if(cards.length)event(g,actor,'DISCARD',{cardIds:cards.map(id),sourceInstanceId:id(mon),fromZone:'attached'});
   }
   break;
  }
  case 'ATTACK_NEXT_NAMED_DAMAGE_SET':
   if(Number(effect.damage)>0){const prev=card.referenceNextNamedDamageSet;damage(g,actor,o.active,prev?.turn===g.turnNumber&&prev.attackName===effect.name?prev.amount:Number(effect.damage));}
   card.referenceNextNamedDamageSet={turn:g.turnNumber+2,attackName:plan.attackName,amount:plan.amount};
   event(g,actor,'ADD_STATE',{mechanic:m,targetInstanceId:id(card),turn:g.turnNumber+2});
   break;
  case 'ATTACK_TEMPORARY_WEAKNESS':{
   const defender=o.active;
   if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
   if(opponentPokemonEffectBlocked(g,actor,defender)||energyAttackEffectGuard(g,actor,defender)||exAttackProtected(g,actor,defender)||defender.referenceProtection?.opponentTurn===g.turnNumber)break;
   defender.referenceTemporaryWeakness={through:g.turnNumber+2,type:plan.type};
   event(g,actor,'ADD_STATE',{mechanic:m,targetInstanceId:id(defender),through:g.turnNumber+2,type:plan.type});
   break;
  }
  case 'ATTACK_NEXT_INCOMING_BOOST':{
   const target=plan.side==='own'?card:o.active;
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.side==='opponent'&&(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target)||energyAttackEffectGuard(g,actor,target)||opponentPokemonEffectBlocked(g,actor,target)))break;
   const turn=g.turnNumber+(plan.side==='own'?1:2);
   target.referenceIncomingDamageBoost={turn,amount:plan.amount};
   if(plan.retreatLock)target.referenceCannotRetreatTurn=g.turnNumber+1;
   event(g,actor,'ADD_STATE',{mechanic:m,targetInstanceId:id(target),turn,amount:plan.amount,retreatLock:plan.retreatLock});
   break;
  }
  case 'ATTACK_WEAKEN_DEFENDER':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if((o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active))&&!energyAttackEffectGuard(g,actor,o.active)&&!opponentPokemonEffectBlocked(g,actor,o.active))
    o.active.referenceOutgoingDamagePenalty={turn:g.turnNumber+1,amount:plan.amount};
   break;
  case 'ATTACK_DISABLE_DEFENDER':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if((!plan.basicOnly||record(o.active).facts.basic===true)&&(o.active.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,o.active))&&!energyAttackEffectGuard(g,actor,o.active)&&!opponentPokemonEffectBlocked(g,actor,o.active))
    o.active.referenceCannotAttackTurn=g.turnNumber+1;
   break;
  case 'RECOIL_DAMAGE':case 'HEAL_SELF_ATTACK':case 'COIN_UNTIL_TAILS_DAMAGE':case 'FIXED_COIN_HITS':case 'VANILLA_DAMAGE':case 'ATTACK_APPLY_STATUS':case 'ATTACK_HEAL_TEAM':case 'ATTACK_TAKEN_PRIZES_DAMAGE':case 'ATTACK_NAMED_NEXT_TURN_LOCK':case 'ATTACK_NAMED_NEXT_DAMAGE_BOOST':case 'ATTACK_STATUS_BONUS_DAMAGE':case 'ATTACK_UNDAMAGED_BONUS':case 'ATTACK_ATTACHED_TOOL_COUNT':case 'ATTACK_DISCARD_STADIUM':case 'FULL_BENCH_REQUIRED_DAMAGE':case 'BENCH_COUNT_DAMAGE':case 'SELF_COUNTER_DAMAGE':case 'COIN_FAILURE_DAMAGE':case 'COIN_BONUS_DAMAGE':case 'COIN_PARALYZE_ATTACK':case 'DISCARD_ALL_SELF_ENERGY_ATTACK':case 'DISCARD_ONE_SELF_ENERGY_ATTACK':case 'ATTACK_DISCARD_MULTIPLE_SELF_ENERGY':case 'ATTACK_DRAW':case 'COMBO':case 'NO_NEXT_ATTACK':case 'RETREAT_LOCK_ATTACK':case 'ATTACK_DAMAGE_REDUCTION':case 'ATTACK_REVEAL_OPPONENT_HAND':case 'MOON_RONDO':case 'CONFUSION':case 'BENCH_COUNTER_DAMAGE':case 'BENCH_EX_DAMAGE':case 'RETURN_SELF_HAND':case 'SEARCH_REVEAL_TO_HAND_ATTACK':case 'SEARCH_BASIC_TO_BENCH_ATTACK':case 'HUNT':case 'PHANTOM':case 'ITEM_LOCK':case 'ANY_DAMAGE':case 'EX_COUNT_DAMAGE':case 'COIN_PROTECT':case 'IGNORE_DEFENDER_EFFECTS':{
   let amount=Number.parseInt(effect.damage,10)||0,mon=o.active,options={};
   if(m==='ATTACK_NAMED_NEXT_DAMAGE_BOOST'&&card.referenceNamedNextDamageBoost?.turn===g.turnNumber&&card.referenceNamedNextDamageBoost.attackName===effect.name)amount+=card.referenceNamedNextDamageBoost.amount;
   if(m==='FIXED_COIN_HITS'){amount=plan.base||0;for(let i=0;i<plan.flips;i++)if(coin(g,actor))amount+=plan.unit;}
   const damageSet=card.referenceNextNamedDamageSet;
   if(damageSet?.turn===g.turnNumber&&damageSet.attackName===effect.name)amount=damageSet.amount;
   if(m==='COIN_FAILURE_DAMAGE')amount=coin(g,actor)?amount:0;
   if(m==='COIN_BONUS_DAMAGE')amount=plan.base+(coin(g,actor)?plan.bonus:0);
   if(m==='BENCH_COUNT_DAMAGE')amount=plan.base+plan.unit*(plan.side==='own'?p:o).bench.length;
   if(m==='SELF_COUNTER_DAMAGE')amount=plan.base+(card.damage||0)/10*plan.perCounter;
   if(m==='ATTACK_TAKEN_PRIZES_DAMAGE'){
    assert(Number.isInteger(o.prizes)&&o.prizes>=0&&o.prizes<=6,'INVALID_OPPONENT_PRIZE_STATE');
    amount=plan.unit*(6-o.prizes);
   }
   if(m==='ATTACK_STATUS_BONUS_DAMAGE'){const count=specialConditions(o.active).length;amount=plan.base+(plan.statusUnit?count*plan.statusUnit:count?plan.bonus:0);}
   if(m==='ATTACK_UNDAMAGED_BONUS')amount=plan.base+((card.damage||0)===0?plan.bonus:0);
   if(m==='ATTACK_ATTACHED_TOOL_COUNT'){
    const pokemon=plan.bothSides?[...field(p),...field(o)]:field(p);
    amount=plan.unit*pokemon.reduce((total,c)=>total+(c.tools||[]).length,0);
   }
   if(m==='COMBO'||m==='COIN_UNTIL_TAILS_DAMAGE'){
    amount=m==='COMBO'?Number.parseInt(effect.damage,10):plan.base;
    const unit=m==='COMBO'?50:plan.unit;
    let heads=0;
    while(coin(g,actor)){amount+=unit;assert(++heads<1000,'COIN_SEQUENCE_LIMIT_SAFE_STOP');}
   }
   if(m==='MOON_RONDO')amount=Number.parseInt(effect.damage,10)+20*(p.bench.length+o.bench.length);
   if(m==='EX_COUNT_DAMAGE')amount=60*field(o).filter(c=>record(c).facts.prizeCount>=2).length;
   if(['BENCH_COUNTER_DAMAGE','BENCH_EX_DAMAGE','ANY_DAMAGE'].includes(m)){mon=target();assert(mon,'TARGET_REQUIRED');options.bench=o.active!==mon;amount=m==='BENCH_COUNTER_DAMAGE'?(mon.damage||0)*2:m==='BENCH_EX_DAMAGE'?60:plan.amount??100;}
   if(m==='IGNORE_DEFENDER_EFFECTS')options.ignore=true;
   if(m==='FULL_BENCH_REQUIRED_DAMAGE'&&(plan.requiresStadium?!g.stadium:p.bench.length<plan.minimum))break;
   damage(g,actor,mon,amount,options);
   if(m==='RECOIL_DAMAGE'){
    const recoil=plan.perCounter===undefined?plan.amount:(card.damage||0)/10*plan.perCounter;
    if(recoil>0)command(g,actor,{command:'DAMAGE',amount:recoil},{targetIds:[id(card)]});
   }
   if(m==='HEAL_SELF_ATTACK')heal(g,actor,card,plan.amount);
   if(m==='ATTACK_HEAL_TEAM')for(const own of field(p))heal(g,actor,own,plan.amount);
   if(m==='ATTACK_APPLY_STATUS'&&plan.selfDamage)command(g,actor,{command:'DAMAGE',amount:plan.selfDamage},{targetIds:[id(card)]});
   if(m==='ATTACK_APPLY_STATUS'&&o.active===mon&&!opponentPokemonEffectBlocked(g,actor,mon)&&(!plan.defenderType||effectiveTypes(g,mon).includes(plan.defenderType))&&(plan.ownPrizesExact===undefined||p.prizes===plan.ownPrizesExact)){
    for(const status of plan.statuses||[plan.status])applySpecialStatus(g,actor,mon,status,{attack:true,...(plan.poisonCounters?{poisonCounters:plan.poisonCounters}:{})});
   }
   if(m==='ATTACK_DRAW')draw(g,p,plan.draw);
   if(m==='ATTACK_DISCARD_STADIUM'&&g.stadium&&(!plan.optional||ids('stadiumDiscard').length>0))discardCurrentStadium(g,actor);
   if(m==='ATTACK_REVEAL_OPPONENT_HAND')
    event(g,actor,'REVEAL',{cardIds:o.hand.map(id),fromZone:'hand',privateTo:actor});
   if(m==='NO_NEXT_ATTACK')card.referenceCannotAttackTurn=g.turnNumber+2;
   if(m==='ATTACK_NAMED_NEXT_TURN_LOCK')card.referenceNamedAttackLock={turn:g.turnNumber+2,attackName:plan.attackName};
   if(m==='ATTACK_NAMED_NEXT_DAMAGE_BOOST')card.referenceNamedNextDamageBoost={turn:g.turnNumber+2,attackName:plan.attackName,amount:plan.amount};
   if(m==='RETREAT_LOCK_ATTACK'&&!energyAttackEffectGuard(g,actor,mon)&&!exAttackProtected(g,actor,mon)&&!opponentPokemonEffectBlocked(g,actor,mon))mon.referenceCannotRetreatTurn=g.turnNumber+1;
   if(m==='ATTACK_DAMAGE_REDUCTION')card.referenceDamageReduction={turn:g.turnNumber+1,amount:plan.amount};
   if(m==='COIN_PARALYZE_ATTACK'&&coin(g,actor)){applySpecialStatus(g,actor,o.active,'PARALYZED',{attack:true});}
   if(m==='DISCARD_ALL_SELF_ENERGY_ATTACK'){
    const discarded=(card.energyCards||[]).splice(0);
    p.discard.push(...discarded);
    event(g,actor,'DISCARD',{cardIds:discarded.map(id),sourceInstanceId:id(card)});
   }
   if(m==='ATTACK_DISCARD_MULTIPLE_SELF_ENERGY'){
    const chosen=ids('energy'),attached=card.energyCards||[];
    assert(Number.isInteger(plan.count)&&plan.count>=(plan.type?1:2)&&plan.count<=9,
      'INVALID_PRINTED_SELF_ENERGY_DISCARD_COUNT');
    const contribution=energy=>selectedAttachmentUnits(card,energy,plan);
    const target=Math.min(plan.count,attached.reduce((sum,e)=>sum+contribution(e),0));
    const selectedEnergy=chosen.map(ident=>attached.find(e=>id(e)===ident));
    assert(selectedEnergy.every(e=>e&&contribution(e)>0)&&
      selectedEnergy.reduce((sum,e)=>sum+contribution(e),0)>=target,
      'PRINTED_SELF_ENERGY_DISCARD_COUNT_CHANGED');
    for(const ident of chosen){
     const index=attached.findIndex(energy=>id(energy)===ident);
     assert(index>=0,'SELF_ENERGY_DISCARD_TARGET_CHANGED');
     const [discarded]=attached.splice(index,1);
     p.discard.push(discarded);
     event(g,actor,'DISCARD',{cardIds:[id(discarded)],sourceInstanceId:id(card)});
    }
   }
   if(m==='DISCARD_ONE_SELF_ENERGY_ATTACK'){
    const attached=card.energyCards,energyIndex=attached.findIndex(energy=>id(energy)===ids('energy')[0]);
    assert(energyIndex>=0,'SELF_ENERGY_DISCARD_TARGET_CHANGED');
    const [discarded]=attached.splice(energyIndex,1);
    p.discard.push(discarded);
    event(g,actor,'DISCARD',{cardIds:[id(discarded)],sourceInstanceId:id(card)});
   }
   if(m==='CONFUSION'){applySpecialStatus(g,actor,o.active,'CONFUSED',{attack:true});}
   if(m==='ITEM_LOCK'){g.referenceItemLock||=[];g.referenceItemLock.push({playerId:o.id,turnNumber:g.turnNumber+1});}
   if(m==='RETURN_SELF_HAND')returnStack(g,p,card,'hand');
   if(m==='SEARCH_BASIC_TO_BENCH_ATTACK')searchSelectedDeck(g,actor,p,ids('cards'),{destination:'bench'});
   if(m==='SEARCH_REVEAL_TO_HAND_ATTACK'&&(!plan.optional||ids('searchMode')[0]==='search'))
    searchSelectedDeck(g,actor,p,ids('cards'),{reveal:plan.reveal!==false});
   if(m==='HUNT'&&ids('searchMode')[0]==='search')searchSelectedDeck(g,actor,p,ids('cards'),{reveal:false});
   if(m==='PHANTOM')for(const [ident,count] of Object.entries(action.selections?.allocation||{}))counters(g,actor,find(g,ident).card,count,{attack:true});
   if(m==='COIN_PROTECT'&&coin(g,actor))card.referenceProtection={opponentTurn:g.turnNumber+1};
   break;
  }
  case 'ACTIVE_AND_BENCH_DAMAGE':damage(g,actor,o.active,Number.parseInt(effect.damage,10)||0);if(action.targetIds?.length)damage(g,actor,target(),Number.parseInt(effect.damage,10)||0,{bench:true});break;
  case 'ATTACK_SPLASH_DAMAGE':
   damage(g,actor,o.active,Number(effect.damage)||0);
   if(action.targetIds?.length)damage(g,actor,target(),plan.benchDamage,{bench:true});
   break;
  case 'ATTACK_IGNORE_DAMAGE_RULES':damage(g,actor,o.active,Number(effect.damage)||0,plan);break;
  case 'ATTACK_DISCARD_ENERGY_EFFECT':{
   const chosen=ids('energy'),defender=o.active,applied=!plan.optional||chosen.length>0;
   assert(exactEnergyEffectSelection(card,plan,chosen),'INVALID_ENERGY_EFFECT_SELECTION');
   if(plan.bonus!==undefined){
    if(chosen.length)discardSelectedAttachment(g,actor,p,[card],chosen);
    damage(g,actor,defender,plan.base+(applied?plan.bonus:0));
   }else{
    if(plan.base>0)damage(g,actor,defender,plan.base);
    if(chosen.length)discardSelectedAttachment(g,actor,p,[card],chosen);
    if(applied&&plan.status&&defender.referenceProtection?.opponentTurn!==g.turnNumber){
     applySpecialStatus(g,actor,defender,plan.status,{attack:true});
    }
    if(applied&&plan.reduction)card.referenceDamageReduction={turn:g.turnNumber+1,amount:plan.reduction};
   }
   break;
  }
  case 'ATTACK_OPTIONAL_ENERGY_BONUS':{
   const chosen=plan.all?(ids('mode')[0]==='bonus'?(card.energyCards||[]).map(id):[]):ids('energy');
   const moved=[];
   for(const ident of chosen){
    const index=card.energyCards.findIndex(c=>id(c)===ident&&(plan.all||energyUnits({...card,energyCards:[c]}).some(unit=>unit.includes(plan.type))));
    assert(index>=0,'OPTIONAL_ENERGY_COST_CHANGED');moved.push(card.energyCards.splice(index,1)[0]);
   }
   if(moved.length){
    p[plan.destination].push(...moved);
    event(g,actor,plan.destination==='discard'?'DISCARD':plan.destination==='hand'?'RETURN_TO_HAND':'RETURN_TO_DECK',{cardIds:chosen,fromZone:'attached',sourceInstanceId:id(card)});
    if(plan.destination==='deck')shuffle(g,p);
   }
   damage(g,actor,o.active,plan.base+(moved.length?plan.bonus:0));break;
  }
  case 'ATTACK_DISCARD_BENCH_ENERGY_BONUS':{
    const chosen=ids('energy');
    assert(chosen.length<=plan.maxDiscard,'BENCH_ENERGY_TOO_MANY');
    for(const energyId of chosen){
     const source=p.bench.find(mon=>(mon.energyCards||[]).some(e=>id(e)===energyId));
     assert(source,'BENCH_ENERGY_SELECTION_CHANGED');
     const i=source.energyCards.findIndex(e=>id(e)===energyId);
     const [discarded]=source.energyCards.splice(i,1);
     p.discard.push(discarded);
     event(g,actor,'DISCARD',{cardIds:[energyId],sourceInstanceId:id(source),fromZone:'attached'});
    }
    damage(g,actor,o.active,plan.base+chosen.length*plan.unit);
    break;
   }
   case 'ATTACK_DISCARD_OPPONENT_DECK_TOP':{
   damage(g,actor,o.active,Number(effect.damage)||0);
   const bonus=(plan.supporterPrism||plan.supporterName)&&g.history.some(e=>{
    if(e.type!=='supporter_used'||e.player!==actor||e.turnNumber!==g.turnNumber)return false;
    const supporter=records.get(String(e.details?.referenceOfficialCardId));
    return supporter?.category==='supporter'&&(plan.supporterName?supporter.name===plan.supporterName:hasPrism(supporter,plan.supporterPrism));
   })?plan.bonus:0;
   if(plan.supporterName&&!bonus)break;
   const moved=o.deck.splice(0,plan.amount+bonus);
   o.discard.push(...moved);
   event(g,actor,'DISCARD',{cardIds:moved.map(id),fromZone:'deck',owner:o.id});
   break;
  }
  case 'ATTACK_DISCARD_HAND_DRAW':damage(g,actor,o.active,Number(effect.damage)||0);
   discardHandAndDraw(g,actor,p,plan.amount);break;
  case 'ATTACK_ACCELERATE_BASIC_ENERGY':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const energy=ids('energy'),target=plan.target==='self'?card:find(g,ids('attachTo')[0])?.card;
   if(energy.length){
    assert(target&&field(p).includes(target)&&(plan.target!=='bench'||p.bench.includes(target))&&(!plan.holderType||effectiveTypes(g,target).includes(plan.holderType)),'ACCELERATION_TARGET_CHANGED');
    for(const ident of energy){
     const index=p[plan.zone].findIndex(c=>id(c)===ident&&basicEnergy(c)&&(!plan.type||c.energyType===plan.type));
     assert(index>=0,'ACCELERATION_ENERGY_CHANGED');
     assert(plan.zone!=='hand'||handEnergyAllowed(g,p,target,p[plan.zone][index]),'HAND_ENERGY_ATTACHMENT_LOCKED_THIS_TURN');
     target.energyCards.push(p[plan.zone].splice(index,1)[0]);
     energyAttached(g,actor,target,{energyId:ident,fromZone:plan.zone});
    }
   }
   if(plan.zone==='deck'){event(g,actor,'SEARCH_DECK',{selectedCount:energy.length,destination:'attached',privateTo:actor});shuffle(g,p);}
   break;
  }
  case 'DECK_ENERGY_TO_GRASS_BENCH':{
   if(ids('energy').length){const energyId=ids('energy')[0],benchId=ids('attachTo')[0];
    const target=p.bench.find(c=>id(c)===benchId&&effectiveTypes(g,c).includes('草'));
    const index=p.deck.findIndex(c=>id(c)===energyId&&c.kind==='energy');
    assert(target&&index>=0,'DECK_ENERGY_SELECTION_CHANGED');
    target.energyCards||=[];target.energyCards.push(p.deck.splice(index,1)[0]);
    event(g,actor,'ATTACH_ENERGY',{energyId,targetInstanceId:benchId,fromZone:'deck'});
   }
   shuffle(g,p);break;
  }
  case 'MASS_ATTACHED_ENERGY_MOVE':{
   if(action.type==='attack_turn'&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   const {pool,targets}=attachedMovePool(p,o,card,plan,action.type==='attack_turn'?g.turnNumber:null);
   if(plan.switchBeforeMove){assert(p.bench.includes(card)&&p.active,'ENTRY_SWITCH_REQUIRED');chooseBenchSwitch(g,actor,p,id(card));}
   for(const [i,ident] of ids('energy').entries()){
    const entry=pool.find(c=>id(c)===ident),source=find(g,entry?.containerId)?.card;
    const target=plan.target==='self'?card:plan.target==='ownActive'?p.active:targets.find(c=>id(c)===ids('moveTo'+(plan.multi?i:0))[0]);
    assert(source&&target&&source!==target,'ATTACHED_ENERGY_MOVE_CHANGED');
    if(action.type==='attack_turn'||action.type==='use_ability'){
     if(opponentPokemonEffectBlocked(g,actor,source)||opponentPokemonEffectBlocked(g,actor,target))continue;
    }
    if(action.type==='attack_turn'&&energyAttackEffectGuard(g,actor,source))continue;
    if(action.type==='attack_turn'&&energyAttackEffectGuard(g,actor,target)){
     const i=source.energyCards.findIndex(c=>id(c)===ident);assert(i>=0,'ENERGY_MOVE_SOURCE_CHANGED');
     find(g,id(source)).player.discard.push(source.energyCards.splice(i,1)[0]);
     event(g,actor,'DISCARD',{cardIds:[ident],sourceInstanceId:id(source),fromZone:'attached',prevented:true});continue;
    }
    moveAttachedEnergy(g,actor,source,target,ident);
   }
   break;
  }
  case 'ATTACK_BASIC_ENERGY_MOVE':{
   damage(g,actor,o.active,Number(effect.damage)||0);
   const energy=ids('energy')[0],to=ids('attachTo')[0];
   if(energy){assert(card.energyCards.some(c=>id(c)===energy&&basicEnergy(c)),'BASIC_MOVE_WRONG_ENERGY');moveAttachedEnergy(g,actor,card,p.bench.find(c=>id(c)===to),energy);}
   break;
  }
  case 'ATTACK_DAMAGE_MOVE_ENERGY':{
   damage(g,actor,o.active,Number.parseInt(effect.damage,10)||0);
   if(p.bench.length){const energyId=ids('energy')[0],benchId=ids('attachTo')[0];
    const target=p.bench.find(c=>id(c)===benchId),index=card.energyCards.findIndex(e=>id(e)===energyId);
    assert(target&&index>=0,'ENERGY_MOVE_SELECTION_CHANGED');
    moveAttachedEnergy(g,actor,card,target,energyId);
   }
   break;
  }
  case 'SWITCH_SELF_ATTACK':{
   if(plan.scaleEnergyType)damage(g,actor,o.active,energyUnits(card).filter(u=>u.includes(plan.scaleEnergyType)).length*plan.unit);
   else if((plan.optional||plan.type||plan.opponentChoosesAfter)&&Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   // Resolve immunity against the declared attacker before that attacker leaves.
   const allowOpponentSwitch=plan.opponentChoosesAfter&&o.bench.length&&
    !opponentPokemonEffectBlocked(g,actor,o.active)&&!energyAttackEffectGuard(g,actor,o.active)&&
    !exAttackProtected(g,actor,o.active)&&o.active.referenceProtection?.opponentTurn!==g.turnNumber;
   if(action.targetIds?.length)switchMon(g,p,action.targetIds[0]);
   if(plan.attachZone){const chosen=ids('energy'),pool=p[plan.attachZone];assert(chosen.length<=plan.attachLimit&&chosen.every(ident=>pool.some(c=>id(c)===ident&&basicEnergy(c)&&c.energyType===plan.attachType)),'INVALID_SWITCH_ATTACH');for(const ident of chosen){card.energyCards.push(pool.splice(pool.findIndex(c=>id(c)===ident),1)[0]);energyAttached(g,actor,card,{energyId:ident,fromZone:plan.attachZone});}}
   if(allowOpponentSwitch)g.pendingReferenceChoice={kind:'SWITCH',playerId:o.id,options:o.bench.map(id),attackEffectId:effect.effectId,attackSwitchAfter:true};
   break;
  }
  case 'ATTACK_SELF_STATUS_CLEAR':{
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(specialConditions(card).length||card.statusConditionInfo){
    const previous=card.statusCondition;
    clearSpecialConditions(card);
    event(g,actor,'STATUS_CONDITION',{targetInstanceId:id(card),status:null,previous});
   }
   break;
  }
  case 'ATTACK_BENCH_STACK_RETURN':{
   if(plan.coin){
    const pool=plan.allTargets?field(o):o.bench;
    if(coin(g,actor)&&pool.length)g.pendingReferenceChoice={kind:'ATTACK_COIN_BENCH_RETURN',playerId:actor,sourceId:id(card),effectId:effect.effectId,...(plan.allTargets?{allTargets:true}:{}),options:pool.map(id)};
   }else if(plan.side==='opponent'){
    if(previousDeclaredNamedAttack(g,actor,plan.previousNamedAttack))break;
    const chosen=ids('returnBench'),count=Math.min(plan.count,o.bench.length);
    assert(chosen.length===count&&new Set(chosen).size===count&&chosen.every(ident=>o.bench.some(c=>id(c)===ident)),'RETURN_BENCH_TARGET_CHANGED');
    const targets=o.bench.filter(c=>chosen.includes(id(c))!==Boolean(plan.keepUnreturned));
    let moved=false;
    for(const target of targets){
     if(target.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,target)||energyAttackEffectGuard(g,actor,target)||opponentPokemonEffectBlocked(g,actor,target))continue;
     returnStack(g,o,target,plan.zone);moved=true;
    }
    if(moved&&plan.zone==='deck')shuffle(g,o);
   }else if(p.bench.length){
    const target=p.bench.find(c=>id(c)===ids('returnBench')[0]);assert(target,'RETURN_BENCH_TARGET_CHANGED');
    returnStack(g,p,target,plan.zone);if(plan.zone==='deck')shuffle(g,p);
   }
   break;
  }
  case 'ATTACK_SELF_STACK_DISCARD':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   returnStack(g,p,card,'discard');
   break;
  case 'ATTACK_RETURN_SELF_DECK':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(!plan.optional||ids('mode')[0]==='return'){returnStack(g,p,card,'deck');shuffle(g,p);}
   break;
  case 'ATTACK_SWITCH_THEN_DAMAGE':
   if(plan.supporterName&&!namedSupporterPlayedThisTurn(g,p,plan.supporterName)){event(g,actor,'ATTACK_FAILED',{effectId:effect.effectId,predicate:'playedSupporter'});break;}
   if(action.targetIds?.length&&!energyAttackEffectGuard(g,actor,o.active)){
    const selected=o.bench.find(c=>id(c)===action.targetIds[0]);
    if(!opponentPokemonEffectBlocked(g,actor,selected)){chooseBenchSwitch(g,actor,o,action.targetIds[0]);damage(g,actor,o.active,plan.amount);}
   }
   break;
  case 'ATTACK_RETURN_DEFENDER_ENERGY':{
   const target=o.active,chosen=ids('energy');
   assert(validDefenderEnergyReturn(target,plan,chosen),'INVALID_DEFENDER_ENERGY_RETURN');
   if(Number(effect.damage)>0)damage(g,actor,target,Number(effect.damage));
   if(chosen.length&&target.referenceProtection?.opponentTurn!==g.turnNumber&&!opponentPokemonEffectBlocked(g,actor,target)&&!energyAttackEffectGuard(g,actor,target)){
    const moved=[];
    for(const ident of chosen){const i=target.energyCards.findIndex(c=>id(c)===ident);assert(i>=0,'DEFENDER_ENERGY_RETURN_CHANGED');moved.push(target.energyCards.splice(i,1)[0]);}
    o[plan.zone].push(...moved);
    event(g,actor,plan.zone==='hand'?'RETURN_TO_HAND':'RETURN_TO_DECK',{cardIds:chosen,fromZone:'attached',sourceInstanceId:id(target),playerId:o.id});
    if(plan.zone==='deck')shuffle(g,o);
   }
   break;
  }
  case 'ATTACK_DISCARD_SELECTED_OPPONENT_TOOLS':{
   const chosen=ids('tools');
   assert(chosen.length<=plan.limit&&new Set(chosen).size===chosen.length&&chosen.every(ident=>opponentToolPool(o).some(c=>id(c)===ident)),'INVALID_TOOL_DISCARD_SELECTION');
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   for(const ident of chosen){
    const target=field(o).find(c=>(c.tools||[]).some(tool=>id(tool)===ident));assert(target,'TOOL_DISCARD_TARGET_CHANGED');
    if(target.referenceProtection?.opponentTurn===g.turnNumber||opponentPokemonEffectBlocked(g,actor,target)||energyAttackEffectGuard(g,actor,target))continue;
    o.discard.push(target.tools.splice(target.tools.findIndex(tool=>id(tool)===ident),1)[0]);
    event(g,actor,'DISCARD',{cardIds:[ident],fromZone:'attached',sourceInstanceId:id(target),playerId:o.id});
   }
   break;
  }
  case 'ATTACK_RETURN_SELF_ENERGY':
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(fieldHandReturnBlocked(g,p))break;
   for(const ident of ids('energy')){
    const index=card.energyCards.findIndex(energy=>id(energy)===ident);
    assert(index>=0,'SELF_ENERGY_RETURN_TARGET_CHANGED');
    p.hand.push(card.energyCards.splice(index,1)[0]);
    event(g,actor,'RETURN_TO_HAND',{cardIds:[ident],sourceInstanceId:id(card),fromZone:'attached'});
   }
   break;
  case 'HAND_LIMIT_DRAW_ATTACK':if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));draw(g,p,Math.max(0,plan.limit-p.hand.length));break;
  case 'HAND_LIMIT_DRAW_ABILITY':draw(g,p,Math.max(0,plan.limit-p.hand.length));break;
  case 'ABILITY_SWITCH_OWN':chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);if(plan.opponentChoosesAfter&&o.bench.length)g.pendingReferenceChoice={kind:'SWITCH',playerId:o.id,options:o.bench.map(id)};break;
  case 'ABILITY_DARK_CHAIN_SWITCH':{
   const target=darkChainTargets(g,p).find(c=>id(c)===ids('ownBench')[0]);
   assert(target&&p.active&&!p.turnLimits?.abilityNames?.[plan.sharedUseName],'DARK_CHAIN_TARGET_OR_USAGE_INVALID');
   chooseBenchSwitch(g,actor,p,id(target));
   applySpecialStatus(g,actor,p.active,'POISONED');
   p.turnLimits.abilityNames||={};p.turnLimits.abilityNames[plan.sharedUseName]=true;
   break;
  }
  case 'ABILITY_SEARCH_TYPED_EVOLUTION':case 'TRAINER_SEARCH_TERA':searchSelectedDeck(g,actor,p,ids('cards'));break;
  case 'TRAINER_TEAM_DAMAGE_REDUCTION':
   p.referenceTeamDamageReductions=(p.referenceTeamDamageReductions||[]).filter(x=>x.turn===g.turnNumber+1);
   p.referenceTeamDamageReductions.push({turn:g.turnNumber+1,type:plan.type,amount:plan.amount});
   break;
  case 'TRAINER_TYPED_DAMAGE_BOOST':
   p.referenceTypedDamageBoosts||=[];
   p.referenceTypedDamageBoosts=p.referenceTypedDamageBoosts.filter(boost=>boost.turn===g.turnNumber);
   p.referenceTypedDamageBoosts.push({turn:g.turnNumber,type:plan.type,amount:plan.amount});
   break;
  case 'ABILITY_DRAW_CARDS':draw(g,p,plan.amount);break;
  case 'ABILITY_TYPED_COST_DRAW_LIMIT':{
   const pool=plan.zone==='attached'?card.energyCards:p.hand,ident=ids('discard')[0];
   const index=pool.findIndex(c=>id(c)===ident&&basicEnergy(c)&&c.energyType===plan.type);
   assert(index>=0,'TYPED_DRAW_COST_CHANGED');
   p.discard.push(pool.splice(index,1)[0]);
   event(g,actor,'DISCARD',{cardIds:[ident],fromZone:plan.zone,sourceInstanceId:id(card)});
   draw(g,p,plan.amount??Math.max(0,plan.limit-p.hand.length));
   if(plan.sharedUseName){p.turnLimits.abilityNames||={};p.turnLimits.abilityNames[plan.sharedUseName]=true;}
   break;
  }
  case 'SUPPORTER_NON_RULE_DISCARD_DRAW':{
   const chosen=ids('discard');
   for(const ident of chosen){
    const index=p.hand.findIndex(c=>id(c)===ident&&c.kind==='pokemon'&&!record(c).facts.rulePokemon);
    assert(index>=0,'NON_RULE_DRAW_COST_CHANGED');p.discard.push(p.hand.splice(index,1)[0]);
   }
   event(g,actor,'DISCARD',{cardIds:chosen,fromZone:'hand'});draw(g,p,chosen.length*plan.unit);break;
  }
  case 'ABILITY_DISCARD_DRAW':{
   const chosen=ids('discard');
   for(const ident of chosen){
    const index=p.hand.findIndex(c=>id(c)===ident);
    assert(index>=0,'ABILITY_DISCARD_COST_CHANGED');
    (plan.bottom?p.deck:p.discard).push(p.hand.splice(index,1)[0]);
   }
   event(g,actor,plan.bottom?'RETURN_TO_DECK':'DISCARD',{cardIds:chosen,fromZone:'hand',sourceInstanceId:id(card),...(plan.bottom?{position:'bottom',privateTo:actor}:{})});
   draw(g,p,plan.bottom?Math.max(0,plan.limit-p.hand.length):plan.amount);break;
  }
  case 'ABILITY_ATTACH_SELF_DRAW':{
   const index=p.hand.findIndex(c=>id(c)===ids('energy')[0]&&basicEnergy(c)&&c.energyType===plan.type);
   assert(index>=0,'ABILITY_TYPED_ENERGY_CHANGED');
   assert(handEnergyAllowed(g,p,card,p.hand[index]),'HAND_ENERGY_ATTACHMENT_LOCKED_THIS_TURN');
   const energy=p.hand.splice(index,1)[0];
   card.energyCards||=[];card.energyCards.push(energy);
   energyAttached(g,actor,card,{energyId:id(energy),fromZone:'hand',sourceOfficialCardId:record(card).officialCardId});
   if(p.deck.length)draw(g,p,plan.amount);
   break;
  }
  case 'ABILITY_HEAL_SELF':heal(g,actor,card,plan.amount);break;
  case 'DASH':draw(g,p,2);p.turnLimits.abilityNames||={};p.turnLimits.abilityNames.DASH=true;break;
  case 'REVERSAL_DRAW':draw(g,p,3);p.turnLimits.abilityNames||={};p.turnLimits.abilityNames.REVERSAL_DRAW=true;break;
  case 'EXCITE_DIVE':bench(g,p,card,true);break;
  case 'ABILITY_HAND_PEEK_DISCARD':{
   const i=p.hand.indexOf(card);assert(i>=0&&p.deck.length>0,'HAND_PEEK_SOURCE');
   p.discard.push(p.hand.splice(i,1)[0]);
   event(g,actor,'DISCARD',{cardIds:[id(card)],fromZone:'hand'});
   const top=record(p.deck[0]);
   event(g,actor,'REVEAL',{mechanic:m,cardIds:[id(p.deck[0])],cardName:top?.name??p.deck[0].name,
     cardNumber:top?.cardNumber,fromZone:'deck',privateTo:actor,topOnly:true});
   // The viewed card never leaves the deck or changes its position.
   break;
  }
  case 'ABILITY_BENCH_SELF_TOP':{
   const i=p.bench.indexOf(card);assert(i>=0&&p.deck.length>0&&record(card).facts.basic&&!card.evolutionCards?.length,'BENCH_SELF_TOP_SOURCE');
   const bottom=p.deck.pop(),attached=[...(card.energyCards||[]),...(card.tools||[])];
   p.discard.push(bottom);event(g,actor,'DISCARD',{cardIds:[id(bottom)],fromZone:'deck',position:'bottom'});
   p.discard.push(...attached);if(attached.length)event(g,actor,'DISCARD',{cardIds:attached.map(id),fromZone:'attached',sourceInstanceId:id(card)});
   p.bench.splice(i,1);p.deck.unshift(reduced(card));
   event(g,actor,'RETURN_TO_DECK',{cardIds:[id(card)],fromZone:'bench',position:'top'});
   break;
  }
  case 'ADRENA_BRAIN':{
   const source=find(g,ids('source')[0]).card,to=find(g,ids('target')[0]).card,count=action.selections.count;moveDamageCounters(g,actor,source,to,count,{max:plan.ownRocket?1:3});break;
  }
  case 'ACTIVE_TOP_SUPPORTER_SEARCH':case 'ACTIVE_TOP_ENERGY_SEARCH':case 'RECON':case 'TOP_SUPPORTER_SEARCH':inspectDeckTopToHand(g,p,topDeckEffects[m],ids('cards'));break;
  case 'RUN_AWAY_DRAW':if(!plan.noDraw)draw(g,p,3);returnStack(g,p,card,'deck');shuffle(g,p);break;
  case 'MEOWTH_ENTRY':searchSelectedDeck(g,actor,p,ids('cards'));p.turnLimits.abilityNames||={};p.turnLimits.abilityNames.MEOWTH_ENTRY=true;break;
  case 'TRAINER_OPPONENT_ACTIVE_STATUSES':applyTrainerActiveStatuses(g,actor,o.active,plan);break;
  case 'TRAINER_BOTH_ACTIVE_CONFUSE':{
   const targets=trainerConfusionTargets(g,p,o,plan);
   assert(targets.length>0,'NO_ELIGIBLE_ACTIVE_CONFUSION_TARGET');
   for(const target of targets){applySpecialStatus(g,actor,target,'CONFUSED');}
   break;
  }
  case 'TRAINER_SWITCH_BOTH':
   chooseBenchSwitch(g,actor,o,ids('opponentBench')[0]);
   if(p.bench.length)chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);
   break;
  case 'SUPPORTER_ROCKET_SWITCH_BOTH':
   chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);
   if(o.bench.length)chooseBenchSwitch(g,actor,o,ids('opponentBench')[0]);
   break;
  case 'SUPPORTER_BASIC_SWITCH_CONFUSE':
   if(chooseBenchSwitch(g,actor,o,ids('opponentBench')[0])!==false)applySpecialStatus(g,actor,o.active,'CONFUSED');
   break;
  case 'SUPPORTER_SWITCH_EX_HEAL':{
   const previous=p.active;
   chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);
   if(record(previous).name.endsWith('ex')&&previous.damage>0)heal(g,actor,previous,Math.min(previous.damage,plan.amount));
   break;
  }
  case 'SUPPORTER_SWITCH_THEN_DRAW_TO_LIMIT':
   chooseBenchSwitch(g,actor,p,ids('ownBench')[0]);
   draw(g,p,Math.max(0,plan.limit-p.hand.length));
   break;
  case 'SUPPORTER_SEARCH_BY_STAGE':
   searchSelectedDeck(g,actor,p,ids('cards'));
   break;
  case 'DISCARD_TO_SEARCH_DISTINCT_CATEGORIES':
   if(plan.discardAll){
    const chosen=ids('cards'),categories=chosen.map(ident=>distinctSearchCategory(p.deck.find(c=>id(c)===ident)));
    assert(categories.every(c=>plan.categories.includes(c))&&new Set(categories).size===chosen.length,'DECK_SEARCH_DUPLICATE_CATEGORY');
    const discarded=p.hand.splice(0);p.discard.push(...discarded);
    event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'hand'});
    searchSelectedDeck(g,actor,p,chosen);break;
   }
   // Fixed cost trainer uses the same physical search path.
  case 'ULTRA_BALL':moveChosen(g,p,'hand',ids('discard'),'discard',false);searchSelectedDeck(g,actor,p,ids('cards'));break;
  case 'CYRANO':case 'HILDA':case 'BROCK':case 'POKEPAD':searchSelectedDeck(g,actor,p,ids('cards'));break;
  case 'POFFIN':searchSelectedDeck(g,actor,p,ids('cards'),{destination:'bench'});break;
  case 'STRETCHER':moveChosen(g,p,'discard',ids('cards'),'hand');break;
  case 'ENERGY_SWITCH':{
   const source=field(p).find(c=>(c.energyCards||[]).some(e=>id(e)===ids('energy')[0])),to=find(g,ids('attachTo')[0]).card;assert(source!==to,'ENERGY_SWITCH_SAME_POKEMON');moveAttachedEnergy(g,actor,source,to,ids('energy')[0]);break;
  }
  case 'BOOST_EX_DAMAGE_THIS_TURN':p.referenceExDamageBoost={turn:g.turnNumber,amount:plan.amount};break;
  case 'DISCARD_ONE_DRAW_OPP_BENCH':{
   const discardId=ids('discard')[0],index=p.hand.findIndex(c=>id(c)===discardId);
   assert(index>=0,'SUPPORTER_DISCARD_COST_MISSING');
   p.discard.push(p.hand.splice(index,1)[0]);
   event(g,actor,'DISCARD',{cardIds:[discardId],fromZone:'hand',privateTo:actor});
   if(o.bench.length>0)draw(g,p,o.bench.length);
   break;
  }
  case 'DECK_ORDER_SELECT':{
   const owner=plan.side==='own'?p:o,chosen=ids('cards'),count=Math.min(plan.count,owner.deck.length),window=owner.deck.slice(0,count);
   assert(chosen.length===count&&new Set(chosen).size===count,'DECK_ORDER_COUNT');
   if(Number(effect.damage)>0)damage(g,actor,o.active,Number(effect.damage));
   if(plan.search){
    const moved=chosen.map(ident=>{const index=owner.deck.findIndex(c=>id(c)===ident);assert(index>=0,'DECK_ORDER_CARD_MISSING');return owner.deck.splice(index,1)[0];});
    event(g,actor,'SEARCH_DECK',{selectedCount:count,privateTo:actor});shuffle(g,owner);owner.deck.unshift(...moved);
   }else{
    const moved=chosen.map(ident=>window.find(c=>id(c)===ident));assert(moved.every(Boolean),'DECK_ORDER_WINDOW');
    event(g,actor,'REVEAL',{cardIds:window.map(id),fromZone:'deck',privateTo:actor});
    owner.deck.splice(0,count,...moved);
   }
   event(g,actor,'RETURN_TO_DECK',{cardIds:chosen,position:'top',playerId:owner.id,privateTo:actor});
   if(plan.peekShuffle&&ids('peekShuffle')[0]==='shuffle'&&count)shuffle(g,owner);
   break;
  }
  case 'SUPPORTER_ORDERED_BOTTOM_DRAW':{
   const chosen=ids('cards'),moved=[];
   for(const ident of chosen){const index=p.hand.findIndex(c=>id(c)===ident);assert(index>=0,'SUPPORTER_BOTTOM_CARD_MISSING');moved.push(p.hand.splice(index,1)[0]);}
   p.deck.push(...moved);
   event(g,actor,'RETURN_TO_DECK',{cardIds:chosen,fromZone:'hand',position:'bottom',privateTo:actor});
   draw(g,p,plan.draw);break;
  }
  case 'SUPPORTER_DISCARD_ONE_DRAW_TO_SIX':{
   const discardId=ids('discard')[0],index=p.hand.findIndex(c=>id(c)===discardId);
   assert(index>=0,'SUPPORTER_DISCARD_COST_MISSING');
   p.discard.push(p.hand.splice(index,1)[0]);
   event(g,actor,'DISCARD',{cardIds:[discardId],fromZone:'hand',privateTo:actor});
   const count=Math.max(0,plan.limit-p.hand.length);
   if(count>0)draw(g,p,count);
   break;
  }
  case 'RETURN_HAND_PRIZE_DRAW':resetHand(g,p,o.prizes<=plan.threshold?plan.bonus:plan.normal);break;
  case 'RETURN_HAND_COIN_DRAW':resetHand(g,p,()=>coin(g,actor)?plan.heads:plan.tails);break;
  case 'COIN_DRAW_CARDS':draw(g,p,coin(g,actor)?plan.heads:plan.tails);break;
  case 'COIN_SEARCH_POKEMON':{
   const heads=coin(g,actor);
   if(!heads&&!plan.rocketCoin)return;
   const filter=plan.rocketCoin?{rocketCoin:true,heads}:null;
   const options=p.deck.filter(candidate=>coinPokemonCandidate(candidate,filter)).map(id);
   if(options.length)g.pendingReferenceChoice={kind:'DECK_POKEMON_SEARCH',playerId:actor,options:[...options,null],...(filter?{...filter,sourceId:id(card)}:{})};
   else finishCoinPokemonSearch(g,p,null,filter);
   return;
  }
  case 'HEAL_ACTIVE_DAMAGE':{
   assert(!plan.minimumEnergy||energyUnits(p.active).length>=plan.minimumEnergy,'ACTIVE_ENERGY_MINIMUM_REQUIRED');
   const amount=plan.tailsAmount!==undefined?(coin(g,actor)?plan.amount:plan.tailsAmount):plan.team&&record(p.active).name.startsWith(plan.team+'の')?plan.teamAmount:plan.amount;
   heal(g,actor,p.active,amount+(plan.discardName?p.discard.filter(c=>id(c)!==id(card)&&record(c)?.name===plan.discardName).length*plan.discardUnit:0));break;
  }
  case 'TRAINER_OPPONENT_NAME_SEARCH':{
   const chosen=ids('cards'),pool=opponentNameCandidates(p,o);
   assert(chosen.length<=plan.limit&&chosen.every(ident=>pool.some(c=>id(c)===ident)),'OPPONENT_NAME_SEARCH_CHANGED');
   searchSelectedDeck(g,actor,p,chosen);break;
  }
  case 'TRAINER_TYPED_SPLIT_RECOVER':{
   const pools=typedSplitRecovery(p,plan),chosen=[...ids('pokemon'),...ids('energy')];
   assert(chosen.length>0&&new Set(chosen).size===chosen.length&&['pokemon','energy'].every(key=>ids(key).length<=plan.limit&&ids(key).every(ident=>pools[key].some(c=>id(c)===ident))),'INVALID_SPLIT_RECOVERY');
   moveChosen(g,p,'discard',chosen,'deck');shuffle(g,p);break;
  }
  case 'TRAINER_POISON_RETREAT_LOCK':
   o.referencePoisonRetreatLock={turn:g.turnNumber+1,sourceOfficialCardId:record(card).officialCardId};
   event(g,actor,'ADD_STATE',{mechanic:m,playerId:o.id,turn:g.turnNumber+1});
   break;
  case 'TRAINER_DRAW_END_DISCARD':
   draw(g,p,plan.amount);
   p.referenceEndHandDiscard={turn:g.turnNumber,threshold:plan.threshold,sourceOfficialCardId:record(card).officialCardId};
   event(g,actor,'ADD_STATE',{mechanic:m,turn:g.turnNumber,threshold:plan.threshold});
   break;
  case 'DRAW_CARDS':draw(g,p,plan.amount);break;
  case 'DISCARD_HAND_DRAW':case 'SUPPORTER_FIRST_TURN_DISCARD_HAND_DRAW':discardHandAndDraw(g,actor,p,plan.amount);break;
  case 'TRAINER_TOP_SELECT_DISCARD':{
   const top=deckWindow(p.deck,plan),selected=ids('cards');
   assert(selected.length===Math.min(plan.amount,top.length)&&new Set(selected).size===selected.length&&selected.every(ident=>top.some(c=>id(c)===ident)),'TOP_DISCARD_SELECTION_CHANGED');
   p.deck.splice(0,top.length);
   const chosen=selected.map(ident=>top.find(c=>id(c)===ident)),rest=top.filter(c=>!selected.includes(id(c)));
   p.hand.push(...chosen);p.discard.push(...rest);
   event(g,actor,'SEARCH_DECK',{selectedCount:selected.length,inspectedCount:top.length,privateTo:actor});
   event(g,actor,'ADD_TO_HAND',{cardIds:selected,fromZone:'deck',privateTo:actor});
   event(g,actor,'DISCARD',{cardIds:rest.map(id),fromZone:'deck'});
   break;
  }
  case 'TRAINER_TOP_TYPED_SEARCH':case 'TRAINER_TOP_POKEMON_TRAINER':resolveMixedTop(g,actor,p,plan,ids('cards'));break;
  case 'RECOVER_NON_RULE_AND_ENERGY':moveChosen(g,p,'discard',ids('cards'),'hand');break;
  case 'HEAL_LOW_HP_FULL':{
   const mon=find(g,ids('cards')[0])?.card;
   assert(mon&&lowHpHeal(mon,plan),'LOW_HP_TARGET_CHANGED');
   heal(g,actor,mon,mon.damage);break;
  }
  case 'RECOVER_TYPED_DISCARD':moveChosen(g,p,'discard',ids('cards'),'hand');break;
  case 'RECOVER_BASIC_ENERGY':moveChosen(g,p,'discard',ids('cards'),'hand');break;
  case 'HEAL_AND_CLEAR_STATUS':{
   const target=find(g,ids('cards')[0]).card;
   assert(healStatusTargets(p,plan).includes(target),'INVALID_HEAL_STATUS_TARGET');
   heal(g,actor,target,plan.amount);
   const statuses=specialConditions(target);
   if(plan.oneStatus&&statuses.length){
    const status=statuses.length===1?statuses[0]:ids('status')[0];
    assert(statuses.includes(status),'HEAL_STATUS_SELECTION_CHANGED');
    removeSpecialCondition(target,status);
    event(g,actor,'STATUS_CONDITION',{targetInstanceId:id(target),status,cleared:true,remainingConditions:specialConditions(target)});
   }else if(statuses.length){
    const previous=target.statusCondition;
    clearSpecialConditions(target);
    event(g,actor,'STATUS_CONDITION',{targetInstanceId:id(target),status:null,previous});
   }
   break;
  }
  case 'DISCARD_DECK_TOP':{
   const moved=p.deck.splice(0,plan.amount);
   p.discard.push(...moved);
   event(g,actor,'DISCARD',{cardIds:moved.map(id),fromZone:'deck'});
   break;
  }
  case 'RECYCLE_BASIC_ENERGY':moveChosen(g,p,'discard',ids('cards'),'deck');shuffle(g,p);break;
  case 'SEARCH_MEGA_EVOLUTION_EX':searchSelectedDeck(g,actor,p,ids('cards'));break;
  case 'HEAL_DAMAGE':{const mon=find(g,ids('cards')[0]);assert(mon?.player===p&&Number.isSafeInteger(plan.amount)&&plan.amount>0,'INVALID_HEAL_TARGET');heal(g,actor,mon.card,plan.amount);break;}
  case 'ABILITY_COIN_ROUTE_ENERGY':
   if(coin(g,actor,{sourceInstanceId:id(card),effectId:effect.effectId}))g.pendingReferenceChoice=abilityCoinEnergyChoice(actor,card,effect,o.active);
   break;
  case 'ABILITY_COIN_FORCE_SWITCH':
   // The target is not chosen until the actual coin is heads; tails never opens a choice.
   if(coin(g,actor,plan.attackCoin?{sourceInstanceId:id(card),effectId:effect.effectId}:{} )&&o.bench.length)g.pendingReferenceChoice={kind:'ABILITY_COIN_FORCE_SWITCH',playerId:actor,sourceInstanceId:id(card),effectId:effect.effectId,options:o.bench.map(id),...(plan.attackCoin?{attackCoin:true}:{})};
   return;
  case 'COIN_FORCE_SWITCH':if(coin(g,actor))chooseBenchSwitch(g,actor,o,ids('bench')[0]);break;
  case 'SWITCH':chooseBenchSwitch(g,actor,p,ids('bench')[0]);break;
  case 'ABILITY_EVOLVE_FORCE_SWITCH':{
   const chosen=o.bench.find(c=>id(c)===ids('bench')[0]);
   assert(chosen&&(!plan.maxRemainingHp||(chosen.hp-(chosen.damage||0)>0&&chosen.hp-(chosen.damage||0)<=plan.maxRemainingHp)),'SWITCH_BENCH_TARGET_INVALID');
   if(!opponentPokemonEffectBlocked(g,actor,chosen))chooseBenchSwitch(g,actor,o,id(chosen));break;
  }
  case 'BOSS':chooseBenchSwitch(g,actor,o,ids('bench')[0]);break;
  case 'REPELLENT':{
   if(action.type==='attack_turn'){
    const defender=o.active;
    if(Number(effect.damage)>0)damage(g,actor,defender,Number(effect.damage));
    // Resolve the attack's switch before knockouts, even at zero remaining HP.
    if((!plan.attackOptional||ids('opponentSwitch')[0]==='do')&&o.bench.length&&defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender))
     g.pendingReferenceChoice={kind:'SWITCH',playerId:o.id,options:o.bench.map(id),attackEffectId:effect.effectId};
   }else{assert(o.bench.length>0,'NO_OPPONENT_BENCH');if(!opponentPokemonEffectBlocked(g,actor,o.active))g.pendingReferenceChoice={kind:'SWITCH',playerId:o.id,options:o.bench.map(id)};}
   break;
  }
  case 'RED_CARD':resetHand(g,o,3,true);break;
  case 'LILLIE':resetHand(g,p,p.prizes===6?8:6);break;
  case 'JUDGE':{const a=p.hand.splice(0),b=o.hand.splice(0);p.deck.push(...a);o.deck.push(...b);shuffle(g,p);shuffle(g,o);draw(g,p,4);draw(g,o,4);break;}
  case 'UNFAIR':{const a=p.hand.splice(0),b=o.hand.splice(0);p.deck.push(...a);o.deck.push(...b);shuffle(g,p);shuffle(g,o);draw(g,p,5);draw(g,o,2);break;}
  case 'AKAMATSU':{
   const hand=ids('toHand');moveChosen(g,p,'deck',hand,'hand');for(const ident of ids('cards').filter(i=>!hand.includes(i))){const index=p.deck.findIndex(c=>id(c)===ident);event(g,p.id,'REVEAL',{cardIds:[ident],toPlayer:o.id});find(g,ids('attachTo')[0]).card.energyCards.push(p.deck.splice(index,1)[0]);}shuffle(g,p);break;
  }
  case 'ROSA':for(const ident of ids('cards')){const i=p.discard.findIndex(c=>id(c)===ident);find(g,ids('attachTo')[0]).card.energyCards.push(p.discard.splice(i,1)[0]);}break;
  case 'TRAINER_RETURN_OWN_STACK':{
   const chosen=ids('cards'),target=stackReturnTargets(g,p,plan).find(c=>id(c)===chosen[0]);
   assert(chosen.length===1&&target,'RETURN_STACK_TARGET_CHANGED');
   returnStack(g,p,target,plan.destination);if(plan.destination==='deck')shuffle(g,p);break;
  }
  case 'TRAINER_SCOPED_ATTACK_BOOST':
   assert(!plan.onlyHandCard||p.hand.length===0,'ONLY_HAND_CARD_REQUIRED');
   p.referenceScopedAttackBoosts=(p.referenceScopedAttackBoosts||[]).filter(x=>x.turn===g.turnNumber);
   p.referenceScopedAttackBoosts.push({turn:g.turnNumber,scope:plan.scope,amount:plan.amount??null,unit:plan.unit??null});
   break;
  case 'TRAINER_HEAL_DISCARD_ENERGY':{
   const holders=field(p).filter(c=>c.damage>0),target=holders.find(c=>id(c)===ids('holder')[0]);
   assert(ids('holder').length===1&&target,'HEAL_ENERGY_TARGET_CHANGED');
   const chosen=ids('energy'+holders.indexOf(target));
   assert(chosen.length===Math.min(1,target.energyCards.length)&&chosen.every(ident=>target.energyCards.some(c=>id(c)===ident)),'HEAL_ENERGY_SELECTION_CHANGED');
   heal(g,actor,target,plan.amount);
   if(chosen.length)discardSelectedAttachment(g,actor,p,[target],chosen);
   break;
  }
  case 'TRAINER_TOP_ORDER_OR_BOTTOM':{
   const count=Math.min(plan.count,p.deck.length),window=p.deck.slice(0,count),mode=ids('mode'),chosen=ids('cards');
   assert(mode.length===1&&['top','bottom'].includes(mode[0]),'TOP_ORDER_MODE_INVALID');
   assert(mode[0]==='top'?chosen.length===count&&new Set(chosen).size===count&&chosen.every(ident=>window.some(c=>id(c)===ident)):chosen.length===0,'TOP_ORDER_SELECTION_INVALID');
   event(g,actor,'REVEAL',{cardIds:window.map(id),fromZone:'deck',privateTo:actor});
   if(mode[0]==='top'){
    p.deck.splice(0,count,...chosen.map(ident=>window.find(c=>id(c)===ident)));
   }else{
    p.deck.splice(0,count);
    for(let i=window.length-1;i>0;i--){const j=g.referenceEffectPreview?i:Math.floor(referenceRandom(g)*(i+1));[window[i],window[j]]=[window[j],window[i]];}
    p.deck.push(...window);
   }
   event(g,actor,'RETURN_TO_DECK',{cardIds:mode[0]==='top'?chosen:window.map(id),position:mode[0],privateTo:actor});break;
  }
  case 'TRAINER_RETURN_OPPONENT_ENERGY':{
   assert(g.turnNumber===2,'SECOND_PLAYER_FIRST_TURN_REQUIRED');
   const chosen=ids('energy'),holder=field(o).find(c=>c.energyCards.some(e=>id(e)===chosen[0]));
   assert(chosen.length===1&&holder,'RETURN_ENERGY_SELECTION_INVALID');
   if(fieldHandReturnBlocked(g,o)||opponentPokemonEffectBlocked(g,actor,holder))break;
   o.hand.push(holder.energyCards.splice(holder.energyCards.findIndex(c=>id(c)===chosen[0]),1)[0]);
   event(g,actor,'RETURN_TO_HAND',{cardIds:chosen,sourceInstanceId:id(holder),fromZone:'attached'});break;
  }
  case 'TRAINER_SWITCH_MOVE_ENERGY':{
   const source=p.active,bench=ids('bench'),energy=ids('energy'),pool=source?.energyCards||[],max=plan.optional?pool.length:Math.min(1,pool.length);
   assert(source&&bench.length===1&&p.bench.some(c=>id(c)===bench[0]),'SWITCH_BENCH_TARGET_INVALID');
   assert(energy.length>=(plan.optional?0:max)&&energy.length<=max&&new Set(energy).size===energy.length&&energy.every(ident=>pool.some(c=>id(c)===ident)),'SWITCH_ENERGY_SELECTION_INVALID');
   chooseBenchSwitch(g,actor,p,bench[0]);for(const ident of energy)moveAttachedEnergy(g,actor,source,p.active,ident);
   break;
  }
  case 'TRAINER_DRAW_RETURN_SELF':{
   const name=record(g.stadium)?.name,matched=!!name&&(plan.stadiumName?name===plan.stadiumName:name.includes(plan.stadiumContains));
   draw(g,p,plan.amount);
   if(matched){
    const i=p.discard.findIndex(c=>id(c)===id(card));assert(i>=0,'TRAINER_RETURN_SOURCE_MISSING');
    p[plan.destination].push(p.discard.splice(i,1)[0]);
    event(g,actor,plan.destination==='hand'?'RETURN_TO_HAND':'RETURN_TO_DECK',{cardIds:[id(card)],fromZone:'discard'});
    if(plan.destination==='deck')shuffle(g,p);
   }
   break;
  }
  case 'TRAINER_DECK_DISCARD':{
   const chosen=ids('cards');assert(chosen.length<=plan.limit&&new Set(chosen).size===chosen.length&&chosen.every(ident=>p.deck.some(c=>id(c)===ident)),'DECK_DISCARD_SELECTION_INVALID');
   event(g,actor,'SEARCH_DECK',{selectedCount:chosen.length,destination:'discard',privateTo:actor});
   for(const ident of chosen)p.discard.push(p.deck.splice(p.deck.findIndex(c=>id(c)===ident),1)[0]);
   event(g,actor,'DISCARD',{cardIds:chosen,fromZone:'deck'});shuffle(g,p);break;
  }
  case 'TRAINER_DISCARD_FIELD_CARDS':{
   const chosen=fieldDiscardSelection(g,p,o,card,plan,action);
   if(plan.costType){
    const ident=ids('discardCost')[0];p.discard.push(p.hand.splice(p.hand.findIndex(c=>id(c)===ident),1)[0]);
    event(g,actor,'DISCARD',{cardIds:[ident],fromZone:'hand'});
   }
   for(const x of chosen){
    if(x.holder&&opponentPokemonEffectBlocked(g,actor,x.holder))continue;
    const ident=id(x.card);
    const cardIds=x.zone==='stadium'?moveStadiumToDiscard(g):[ident];
    if(x.zone!=='stadium')x.owner.discard.push(x.holder[x.zone].splice(x.holder[x.zone].findIndex(c=>id(c)===ident),1)[0]);
    event(g,actor,'DISCARD',{cardIds,fromZone:x.zone==='stadium'?'stadium':'attached',ownerId:x.owner.id,...(x.holder?{sourceInstanceId:id(x.holder)}:{})});
   }
   break;
  }
  case 'TRAINER_DISCARD_SPECIAL_ENERGY':{
   if(plan.previousKnockout)assert(wasKnockedOut(g,actor),'PREVIOUS_OPPONENT_KNOCKOUT_REQUIRED');
   const selected=ids('energy');assert(selected.length===1&&field(o).some(c=>c.energyCards.some(e=>id(e)===selected[0]&&(plan.anyEnergy||e.isSpecial))),'SELECTED_ATTACHMENT_CHANGED');
   discardSelectedAttachment(g,actor,o,field(o),selected);break;
  }
  case 'HAMMER':if(coin(g,actor)){const e=ids('energy')[0];if(e){const mon=field(o).find(c=>c.energyCards.some(c=>id(c)===e));if(!opponentPokemonEffectBlocked(g,actor,mon))o.discard.push(mon.energyCards.splice(mon.energyCards.findIndex(c=>id(c)===e),1)[0]);}}break;
  default:throw Error('UNCONNECTED_EFFECT:'+m);
 }
 if(!effect.toolAttackId)emit(g,actor,plan,{sourceOfficialCardId:effect.evolutionSourceOfficialCardId||record(card).officialCardId,effectId:effect.effectId||record(card).officialCardId});
}
function hpQuizChoice(g,actor,sourceId,quizCardId){
 const p=player(g,actor),source=p.discard.find(c=>id(c)===sourceId),target=p.hand.find(c=>id(c)===quizCardId),r=record(target);
 assert(record(source)?.mainPlan?.mechanic==='TRAINER_HP_QUIZ'&&target?.kind==='pokemon'&&Number.isInteger(r?.facts.hp)&&r.facts.hp>0&&r.facts.hp<=500&&r.facts.hp%10===0,'HP_QUIZ_SOURCE_CHANGED');
 return {kind:'TRAINER_HP_QUIZ',playerId:opponent(g,actor).id,sourceActor:actor,sourceId,quizCardId,name:r.name,options:Array.from({length:51},(_,i)=>i*10)};
}
function coinDeckOptions(p,choice){
 return p.deck.filter(c=>choice.searchMode==='hand'||(choice.searchMode==='bench'?c.kind==='pokemon':basicEnergy(c)&&(!choice.energyType||c.energyType===choice.energyType))).map(id);
}
function finishCoinAttackSearch(g,p,choice,cardId){
 assert(p.active&&id(p.active)===choice.sourceId,'COIN_DECK_SOURCE_CHANGED');
 if(cardId!==null){
  assert(choice.remaining>0&&coinDeckOptions(p,choice).includes(cardId),'COIN_DECK_SEARCH_TARGET_CHANGED');
  const card=p.deck.splice(p.deck.findIndex(c=>id(c)===cardId),1)[0];
  if(choice.searchMode==='bench'){
   p.deck.unshift(card);bench(g,p,card,false);event(g,p.id,'BENCH_FROM_ZONE',{cardIds:[cardId],fromZone:'deck'});
  }else if(choice.searchMode==='hand'){
   p.hand.push(card);
   event(g,p.id,'ADD_TO_HAND',{cardIds:[cardId],fromZone:'deck',privateTo:p.id});
  }else{
   p.active.energyCards.push(card);
   event(g,p.id,'ATTACH_ENERGY',{energyId:cardId,targetInstanceId:choice.sourceId,fromZone:'deck'});
  }
  choice.picked.push(cardId);choice.remaining--;
  const options=coinDeckOptions(p,choice);
  if(choice.remaining>0&&options.length){choice.options=[...options,null];return false;}
 }
 event(g,p.id,'SEARCH_DECK',{selectedCount:choice.picked.length,destination:choice.searchMode,privateTo:p.id});
 shuffle(g,p);
 return true;
}
function abilityCoinEnergyChoice(actor,source,effect,target){
 return {kind:'ABILITY_COIN_ROUTE_ENERGY',playerId:actor,sourceInstanceId:id(source),effectId:effect.effectId,targetInstanceId:id(target),options:target.energyCards.map(id)};
}
function coinEnergyChoice(p,sourceId,energyId=null){
 if(energyId===null){const options=p.deck.filter(basicEnergy).map(id);return {kind:'TRAINER_COIN_ENERGY',playerId:p.id,sourceId,energyId:null,options:[...options,null]};}
 assert(p.deck.some(c=>id(c)===energyId&&basicEnergy(c)),'COIN_ENERGY_CHANGED');
 return {kind:'TRAINER_COIN_ENERGY',playerId:p.id,sourceId,energyId,options:field(p).map(id)};
}
function pokemonExchangeChoice(p,sourceId,returned,picked){
 const options=p.deck.filter(c=>c.kind==='pokemon').map(id);
 return picked.length<returned.length&&options.length?{kind:'DECK_POKEMON_SEARCH',playerId:p.id,exchange:true,sourceId,returned:[...returned],picked:[...picked],options:[...options,null]}:null;
}
function coinPokemonCandidate(c,filter){
 if(c.kind!=='pokemon')return false;
 if(!filter?.rocketCoin)return true;
 const r=record(c);return !!r&&r.name.startsWith('ロケット団の')&&(filter.heads?r.facts.stage>0:r.facts.basic===true);
}
function finishCoinPokemonSearch(g,p,cardId,filter=null){
 if(cardId!==null){
  assert(p.deck.some(c=>id(c)===cardId&&coinPokemonCandidate(c,filter)),'DECK_POKEMON_SEARCH_TARGET_CHANGED');
  searchSelectedDeck(g,p.id,p,[cardId]);
 }else{
  event(g,p.id,'SEARCH_DECK',{selectedCount:0,destination:'hand',privateTo:p.id});
  shuffle(g,p);
 }
}
function selfAttackRecycleCandidates(g,card){
 return (card.energyCards||[]).filter(e=>{const p=record(e)?.mainPlan;return p?.mechanic==='ENERGY_SELF_ATTACK_RECYCLE'&&matchesNamedType(g,card,p);}).map(e=>({energyId:id(e),holderId:id(card),destination:record(e).mainPlan.destination,sourceOfficialCardId:record(e).officialCardId}));
}
function resolveSelfAttackRecycle(g,actor,candidates,historyStart){
 const owner=player(g,actor),discarded=new Set();
 for(const e of g.history.slice(historyStart)){
  if(e.player!==actor||e.details?.command!=='DISCARD')continue;
  for(const c of candidates)if(e.details.sourceInstanceId===c.holderId&&e.details.cardIds?.includes(c.energyId))discarded.add(c.energyId);
 }
 for(const c of candidates){
  if(!discarded.has(c.energyId))continue;
  const i=owner.discard.findIndex(e=>id(e)===c.energyId);
  if(i<0)continue;
  const holder=find(g,c.holderId);
  if(c.destination==='attached'&&holder?.player.id!==actor)continue;
  const [energy]=owner.discard.splice(i,1);
  if(c.destination==='hand')owner.hand.push(energy);
  else holder.card.energyCards.push(energy);
  event(g,actor,c.destination==='hand'?'RETURN_TO_HAND':'ATTACH_ENERGY',{cardIds:[c.energyId],cardId:c.energyId,sourceOfficialCardId:c.sourceOfficialCardId,fromZone:'discard',targetInstanceId:c.holderId});
 }
}
function finishTrainerTurn(g,actor){
 if(g.status==='finished')return;
 assert(g.turnPlayer===actor,'TRAINER_TURN_CHANGED_BEFORE_END');
 if(g.pendingPrizeSelection||g.pendingReferenceChoice){g.referenceAttackTurnPending=actor;return;}
 requestEndTurn(g,actor);
}
const deckDiscardEffectAction=new WeakMap();
 function execute(g,actor,action){
  const prior=deckDiscardEffectAction.get(g);
  const isAttack=['attack','attack_turn','effect_attack'].includes(action.type);
  const isCardEffect=isAttack||['use_ability','play_item','play_supporter'].includes(action.type);
  if(isCardEffect)deckDiscardEffectAction.set(g,actor);
  else if(action.type==='resolve_reference_choice'&&g.referenceAttackTurnPending===g.turnPlayer)deckDiscardEffectAction.set(g,g.turnPlayer);
  try{return executeFinalSixInner(g,actor,action);}finally{if(prior===undefined)deckDiscardEffectAction.delete(g);else deckDiscardEffectAction.set(g,prior);}
 }
 function executeFinalSixInner(g,actor,action){

 const check=preflight(g,actor,action);assert(check?.handled&&!check.errors.length,check?.errors.join(';')||'NOT_REFERENCE_ACTION');
 const p=player(g,actor);p.turnLimits||={supporterUsed:false,abilityUses:{}};
 if(action.referenceTrainerCoinStart){trainerCoinStart(g,actor,action);return {referenceEffect:true,adoptedPrint:false};}
 if(action.type==='end_turn'){
  requestEndTurn(g,actor);
 }else if(action.type==='resolve_reference_choice'){
  const choice=g.pendingReferenceChoice;
  if(choice.kind==='ATTACK_DEFERRED_COPY_CHOICE'){lateCopyExecute(g,actor,choice,action);return {referenceEffect:true,adoptedPrint:false};}
  if(choice.kind==='ATTACK_TRAINER_COIN_CHOICE'){
   const actual=trainerCoinResolvedAction(choice,action);delete g.pendingReferenceChoice;
   trainerCoinBypass.add(g);try{return execute(g,actor,actual);}finally{trainerCoinBypass.delete(g);}
  }
  if(choice.kind==='COIN_POST_SELECTION'){finishPostCoinSelection(g,actor,choice,action.coinSelection);return {referenceEffect:true,adoptedPrint:false};}
  if(choice.kind==='TOOL_RETRY_BADGE'){resolveRetryChoice(g,actor,choice,action.retryDecision);return {referenceEffect:true,adoptedPrint:false};}
   if(choice.kind==='TOOL_END_TURN_ENERGY'){resolveEndTurnEnergy(g,actor,choice,action.energyId);return {referenceEffect:true,adoptedPrint:false};}
   if(choice.kind==='ZERO_BENCH_DISCARD'){finishZeroDiscard(g,actor,choice,action.benchInstanceId);return {referenceEffect:true,adoptedPrint:false};}
  if(choice.kind==='CIRCULATOR'){
   const attacker=find(g,choice.attackerId),target=attacker.player.bench.find(c=>id(c)===action.benchInstanceId);assert(target,'CIRCULATOR_TARGET_CHANGED');
   const i=attacker.card.energyCards.findIndex(e=>id(e)===action.energyId);assert(i>=0,'CIRCULATOR_ENERGY_CHANGED');target.energyCards.push(attacker.card.energyCards.splice(i,1)[0]);event(g,actor,'MOVE_ENERGY',{energyId:action.energyId,targetInstanceId:id(target),effect:'CIRCULATOR',sourceOfficialCardId:choice.sourceOfficialCardId});
  }
  else if(g.pendingReferenceChoice.kind==='MULLIGAN'){draw(g,p,action.drawCount);}
  else if(g.pendingReferenceChoice.kind==='PROMOTE'){
   promoteReferenceBench(g,p,p.bench.findIndex(c=>id(c)===action.benchInstanceId));
  }
  else if(choice.kind==='ATTACK_BOTH_HAND_ENERGY'){
   const value=action.routeChoice;assert(choice.options.includes(value),'BOTH_HAND_ENERGY_OPTION_CHANGED');
   if(value!==null){
    choice.picked.push(JSON.parse(value));
    if(choice.picked.length<3){g.pendingReferenceChoice=bothHandEnergyChoice(g,choice.sourceActor,choice.sourceId,choice.effectId,actor,choice.picked);return {referenceEffect:true,adoptedPrint:false};}
   }
   bothHandEnergyCommit(g,choice);
   if(actor!==choice.sourceActor){g.pendingReferenceChoice=bothHandEnergyChoice(g,choice.sourceActor,choice.sourceId,choice.effectId,choice.sourceActor);return {referenceEffect:true,adoptedPrint:false};}
   delete g.pendingReferenceChoice;finishAttack(g,choice.sourceActor);return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ATTACK_COIN_SELF_SWAP'){
   finishSelfSwap(g,actor,choice,action.deckCardId);delete g.pendingReferenceChoice;refresh(g);finishAttack(g,actor);return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ATTACK_PRIVATE_DECK_CHOICE'){
   const owner=player(g,choice.ownerId),selected=action.deckCardId;
   assert(choice.options.includes(selected),'PRIVATE_DECK_CHOICE_CHANGED');
   if(choice.mode==='order'){
    choice.picked.push(selected);choice.options=choice.window.filter(x=>!choice.picked.includes(x));
    if(choice.options.length)return {referenceEffect:true,adoptedPrint:false};
    const window=owner.deck.slice(0,choice.window.length);
    assert(window.map(id).join(',')===choice.window.join(','),'PRIVATE_DECK_WINDOW_CHANGED');
    owner.deck.splice(0,window.length,...choice.picked.map(ident=>window.find(c=>id(c)===ident)));
    event(g,actor,'RETURN_TO_DECK',{cardIds:choice.picked,playerId:owner.id,position:'top',privateTo:actor});
   }else{
    if(selected!==null){assert(owner.deck.some(c=>id(c)===selected),'PRIVATE_SEARCH_CHANGED');moveChosen(g,owner,'deck',[selected],'hand',false);choice.picked.push(selected);}
    if(selected!==null&&choice.picked.length<choice.limit&&owner.deck.length){choice.options=[...owner.deck.map(id),null];return {referenceEffect:true,adoptedPrint:false};}
    shuffle(g,owner);event(g,actor,'SEARCH_DECK',{selectedCount:choice.picked.length,privateTo:actor});
   }
   delete g.pendingReferenceChoice;
   if(choice.promote&&!owner.active&&owner.bench.length>1){g.pendingReferenceChoice={kind:'PROMOTE',playerId:actor,options:owner.bench.map(id)};g.referenceAttackAwaitingPromotion=true;return {referenceEffect:true,adoptedPrint:false};}
   finishAttack(g,actor);return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ABILITY_COIN_CHOOSE_STATUS'){
   const target=opponent(g,actor).active;
   assert(id(target)===choice.targetId&&choice.options.includes(action.statusChoice),'ABILITY_COIN_STATUS_CHANGED');
   if(!opponentPokemonEffectBlocked(g,actor,target))applySpecialStatus(g,actor,target,action.statusChoice);
  }
  else if(choice.kind==='ATTACK_COIN_STATUS_CHOICE'){
   const target=opponent(g,actor).active;assert(id(target)===choice.targetId&&id(p.active)===choice.sourceId&&specialConditionOrder.includes(action.statusChoice),'ATTACK_COIN_STATUS_CHANGED');
   if(target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target))applySpecialStatus(g,actor,target,action.statusChoice,{attack:true});
   delete g.pendingReferenceChoice;finishAttack(g,actor);return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ATTACK_COIN_BENCH_KNOCKOUT'){
   const target=(choice.allTargets?field(opponent(g,actor)):basicBenchKnockoutTargets(opponent(g,actor))).find(c=>id(c)===action.benchInstanceId);
   assert(target&&id(p.active)===choice.sourceId,'COIN_BENCH_KNOCKOUT_TARGET_CHANGED');
   markDirectKnockout(g,actor,target,'ATTACK_DIRECT_KNOCKOUT',true);
  }
  else if(choice.kind==='ATTACK_COIN_BENCH_RETURN'){
   const other=opponent(g,actor),target=(choice.allTargets?field(other):other.bench).find(c=>id(c)===action.benchInstanceId);
   assert(target&&id(p.active)===choice.sourceId,'COIN_BENCH_RETURN_TARGET_CHANGED');
   // Protection prevents attack effects; it does not invalidate the selection.
   delete g.pendingReferenceChoice;
   if(target.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,target)&&!energyAttackEffectGuard(g,actor,target)&&!opponentPokemonEffectBlocked(g,actor,target,'POKEMON',true)){returnStack(g,other,target,'deck');shuffle(g,other);}
   if(g.pendingReferenceChoice?.kind==='PROMOTE'){g.referenceAttackAwaitingPromotion=true;return {referenceEffect:true,adoptedPrint:false};}
   finishAttack(g,actor);return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ABILITY_COIN_ROUTE_ENERGY'){
   const o=opponent(g,actor),target=o.active,source=find(g,choice.sourceInstanceId);
   const effect=source&&record(source.card).abilities.find(a=>a.effectId===choice.effectId);
   assert(source?.player===p&&effect?.plan?.mechanic===choice.kind&&used(p,source.card,effect)&&id(target)===choice.targetInstanceId,'COIN_ENERGY_SOURCE_CHANGED');
   const index=target.energyCards.findIndex(c=>id(c)===action.energyId);
   assert(index>=0,'COIN_ENERGY_TARGET_CHANGED');
   if(!opponentPokemonEffectBlocked(g,actor,target)){
    if(effect.plan.destination==='hand'){
     if(!fieldHandReturnBlocked(g,o)){
      o.hand.push(target.energyCards.splice(index,1)[0]);
      event(g,actor,'RETURN_TO_HAND',{cardIds:[action.energyId],sourceInstanceId:id(target),fromZone:'attached',toPlayer:o.id});
     }
    }else discardSelectedAttachment(g,actor,o,[target],[action.energyId]);
   }
  }
  else if(choice.kind==='ABILITY_COIN_FORCE_SWITCH'){
   const o=opponent(g,actor),source=find(g,choice.sourceInstanceId),effect=source&&(choice.attackCoin?record(source.card).attacks:record(source.card).abilities).find(a=>a.effectId===choice.effectId);
   assert(source?.player===p&&effect?.plan?.mechanic==='ABILITY_COIN_FORCE_SWITCH'&&(choice.attackCoin?effect.plan.attackCoin&&source.card===p.active&&g.referenceAttackTurnPending===actor:used(p,source.card,effect)),'INVALID_COIN_SWITCH_SOURCE');
   const defender=o.active;
   if(!choice.attackCoin||defender.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,defender)&&!energyAttackEffectGuard(g,actor,defender)&&!opponentPokemonEffectBlocked(g,actor,defender)){
    chooseBenchSwitch(g,actor,o,action.benchInstanceId);
    event(g,actor,'FORCE_SWITCH',{playerId:o.id,targetInstanceId:id(o.active),sourceOfficialCardId:record(source.card).officialCardId,effectId:effect.effectId});
   }
   if(effect.plan.confuse&&!opponentPokemonEffectBlocked(g,actor,o.active)){
    applySpecialStatus(g,actor,o.active,'CONFUSED');
   }
  }
  else if(choice.kind==='DECK_POKEMON_SEARCH'&&choice.exchange){
   const picked=[...choice.picked],target=action.deckCardId;
   if(target!==null){
    assert(p.deck.some(c=>id(c)===target&&c.kind==='pokemon'),'POKEMON_EXCHANGE_SEARCH_CHANGED');
    moveChosen(g,p,'deck',[target],'hand');picked.push(target);
    event(g,actor,'ADD_TO_HAND',{mechanic:'TRAINER_POKEMON_EXCHANGE',sourceId:choice.sourceId,picked:target});
   }
   const next=target===null?null:pokemonExchangeChoice(p,choice.sourceId,choice.returned,picked);
   if(next)g.pendingReferenceChoice=next;
   else{delete g.pendingReferenceChoice;event(g,actor,'SEARCH_DECK',{selectedCount:picked.length,destination:'hand',privateTo:actor});shuffle(g,p);}
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ROTOM_EXCESS_TOOL'){
   const target=find(g,choice.targetInstanceId);
   assert(target?.player===p&&target.card.tools.length>toolCapacity(g,target.card),'ROTOM_TOOL_CHOICE_CHANGED');
   const i=target.card.tools.findIndex(t=>id(t)===action.toolId);assert(i>=0,'ROTOM_TOOL_ID_CHANGED');
   p.discard.push(target.card.tools.splice(i,1)[0]);
   event(g,actor,'DISCARD',{cardIds:[action.toolId],fromZone:'attached',targetInstanceId:id(target.card),mechanic:'PASSIVE_ROTOM_TOOL_CAP'});
   delete g.pendingReferenceChoice;refresh(g);functions().Core.resolveKnockouts(g,g.turnPlayer);queueExcessToolChoice(g);
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='DECK_POKEMON_SEARCH'){
   if(choice.searchMode){if(!finishCoinAttackSearch(g,p,choice,action.deckCardId)){refresh(g);return {referenceEffect:true,adoptedPrint:false};}if(choice.searchMode==='bench'){delete g.pendingReferenceChoice;refresh(g);finishAttack(g,actor);return {referenceEffect:true,adoptedPrint:false};}}
   else finishCoinPokemonSearch(g,p,action.deckCardId,choice);
  }
  else if(choice.kind==='TRAINER_COIN_ENERGY'){
   const source=p.discard.find(c=>id(c)===choice.sourceId);
   assert(record(source)?.mainPlan?.mechanic==='TRAINER_COIN_ENERGY','COIN_ENERGY_SOURCE_CHANGED');
   if(choice.energyId===null&&action.deckCardId!==null){
    g.pendingReferenceChoice=coinEnergyChoice(p,choice.sourceId,action.deckCardId);
    return {referenceEffect:true,adoptedPrint:false};
   }
   if(choice.energyId!==null){
    const target=field(p).find(c=>id(c)===action.targetInstanceId),i=p.deck.findIndex(c=>id(c)===choice.energyId&&basicEnergy(c));
    assert(target&&i>=0,'COIN_ENERGY_TARGET_CHANGED');
    target.energyCards.push(p.deck.splice(i,1)[0]);
    event(g,actor,'ATTACH_ENERGY',{energyId:choice.energyId,targetInstanceId:id(target),fromZone:'deck'});
   }
   delete g.pendingReferenceChoice;
   event(g,actor,'SEARCH_DECK',{selectedCount:choice.energyId===null?0:1,destination:'attached',privateTo:actor});shuffle(g,p);refresh(g);
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='TRAINER_OPPONENT_TOP_BENCH'){
   const verified=opponentTopBenchChoice(g,actor,choice.sourceId,choice.picked,choice.effectId),target=action.deckCardId;
   assert(JSON.stringify(choice)===JSON.stringify(verified)&&verified.options.includes(target),'OPPONENT_TOP_BENCH_SELECTION_CHANGED');
   const next=opponentTopBenchChoice(g,actor,choice.sourceId,target===null?choice.picked:[...choice.picked,target],choice.effectId);
   if(target!==null)event(g,actor,'ADD_STATE',{mechanic:choice.kind,sourceId:choice.sourceId,picked:target});
   if(target!==null&&next.options.length>1)g.pendingReferenceChoice=next;
   else{finishOpponentTopBench(g,actor,next);refresh(g);if(choice.effectId)finishAttack(g,actor);else referenceCoreStep(g,actor,'resolveKnockouts');}
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='TRAINER_PRIZE_HAND_SWAP'){finishPrizeSwap(g,actor,choice,action.prizeSwap);return {referenceEffect:true,adoptedPrint:false};}
  else if(choice.kind==='TRAINER_PRIZE_AGREEMENT'){
   const verified=agreementChoice(g,choice.sourceActor,choice.sourceId,choice.stage,choice.firstSlot);
   const value=action.agreementChoice;assert(JSON.stringify(verified)===JSON.stringify(choice)&&verified.options.includes(value),'INVALID_PRIZE_AGREEMENT');
   const owner=player(g,choice.sourceActor),other=opponent(g,choice.sourceActor);
   if(choice.stage==='ask'&&value==='decline'){delete g.pendingReferenceChoice;if(owner.deck.length)draw(g,owner,4);}
   else if(choice.stage==='ask'){g.pendingReferenceChoice=agreementChoice(g,owner.id,choice.sourceId,'first');event(g,owner.id,'ADD_STATE',{mechanic:choice.kind,sourceId:choice.sourceId,stage:'first'});}
   else if(choice.stage==='first'){g.pendingReferenceChoice=agreementChoice(g,owner.id,choice.sourceId,'second',value);event(g,owner.id,'ADD_STATE',{mechanic:choice.kind,sourceId:choice.sourceId,stage:'second',firstSlot:value});}
   else{agreementTake(g,owner,other,choice.firstSlot,value);delete g.pendingReferenceChoice;}
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='TRAINER_HP_QUIZ'){
   const verified=hpQuizChoice(g,choice.sourceActor,choice.sourceId,choice.quizCardId);
   assert(JSON.stringify(verified)===JSON.stringify(choice)&&verified.options.includes(action.answerHp),'INVALID_HP_QUIZ_ANSWER');
   const owner=player(g,choice.sourceActor),target=owner.hand.find(c=>id(c)===choice.quizCardId),r=record(target),correct=action.answerHp===r.facts.hp;
   delete g.pendingReferenceChoice;
   event(g,choice.sourceActor,'REVEAL',{mechanic:'TRAINER_HP_QUIZ',cardIds:[id(target)],officialCardId:r.officialCardId,name:r.name,hp:r.facts.hp,answerHp:action.answerHp,correct});
   draw(g,correct?p:owner,4);
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ABILITY_DRAW_OPTIONAL_BOTTOM'){
   const chosen=action.handCardId;
   assert(choice.options.includes(chosen),'DRAW_BOTTOM_HAND_CHANGED');
   if(chosen!==null){
    const index=p.hand.findIndex(c=>id(c)===chosen);
    assert(index>=0,'DRAW_BOTTOM_HAND_CHANGED');
    p.deck.push(...p.hand.splice(index,1));
    event(g,actor,'RETURN_TO_DECK',{cardIds:[chosen],position:'bottom',fromZone:'hand',privateTo:actor});
   }
  }
  else if(choice.kind==='TRAINER_HAND_TRIM'){
   if(choice.effectId){
    const index=p.hand.findIndex(c=>id(c)===action.handCardId);assert(index>=0,'HAND_TRIM_CARD_CHANGED');
    const toDeck=choice.destination==='deck';
    p[toDeck?'deck':'discard'].push(p.hand.splice(index,1)[0]);
    event(g,actor,toDeck?'RETURN_TO_DECK':'DISCARD',{cardIds:[action.handCardId],fromZone:'hand',mechanic:'ATTACK_OPPONENT_CHOOSES_DISCARD',sourceId:choice.sourceId,effectId:choice.effectId,...(toDeck?{privateTo:actor}:{})});
    const next=attackHandTrimChoice(g,choice.sourceActor,choice.sourceId,choice.effectId);
    if(next)g.pendingReferenceChoice=next;
    else{delete g.pendingReferenceChoice;if(toDeck)shuffle(g,p);finishAttack(g,choice.sourceActor);}
    return {referenceEffect:true,adoptedPrint:false};
   }
   const owner=player(g,choice.sourceActor),source=owner.discard.find(c=>id(c)===choice.sourceId),plan=record(source)?.mainPlan;
   assert(plan?.mechanic==='TRAINER_HAND_TRIM'&&p.hand.length>plan.limit,'HAND_TRIM_SOURCE_CHANGED');
   const i=p.hand.findIndex(c=>id(c)===action.handCardId);assert(i>=0,'HAND_TRIM_CARD_CHANGED');
   p.discard.push(p.hand.splice(i,1)[0]);event(g,actor,'DISCARD',{cardIds:[action.handCardId],fromZone:'hand'});
   const next=handTrimChoice(g,choice.sourceActor,choice.sourceId,plan);
   if(next)g.pendingReferenceChoice=next;else delete g.pendingReferenceChoice;
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='TRAINER_COIN_COUNTER'){
   const source=p.discard.find(c=>id(c)===choice.sourceId),plan=record(source)?.mainPlan,target=field(opponent(g,actor)).find(c=>id(c)===action.targetInstanceId);
   assert(plan?.mechanic==='TRAINER_COIN_COUNTER'&&target,'COIN_COUNTER_TARGET_CHANGED');
   delete g.pendingReferenceChoice;
   if(!trainerEffectBlocked(g,actor,target,record(source)?.category))counters(g,actor,target,plan.amount,{sourceType:'TRAINER'});
   refresh(g);functions().Core.resolveKnockouts(g,actor);
   return {referenceEffect:true,adoptedPrint:false};
  }
  else if(choice.kind==='ABILITY_KO_MILL'){
   const holder=find(g,choice.holderId),a=holder&&enabledAbilities(g,holder.card).find(a=>a.effectId===choice.effectId&&a.plan.mechanic==='ABILITY_EVOLVE_OR_KO_MILL');
   assert(a&&holder.player===p&&p.active===holder.card&&holder.card.damage>=holder.card.hp,'KO_MILL_SOURCE_CHANGED');
   if(action.millDecision==='use'){const other=opponent(g,actor),moved=other.deck.splice(0,a.plan.amount);other.discard.push(...moved);event(g,actor,'DISCARD',{mechanic:a.plan.mechanic,effectId:a.effectId,cardIds:moved.map(id),fromZone:'deck',owner:other.id});}
  }
  else if(choice.kind==='TOOL_KO_SEARCH'){if(!finishToolKoSearch(g,p,choice,action.deckCardId))return {referenceEffect:true,adoptedPrint:false};}
  else if(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(choice.kind)){if(!finishPostHitEnergy(g,choice,action))return {referenceEffect:true,adoptedPrint:false};}
  else if(choice.kind==='TOOL_HEAVY_BATON'){if(!finishHeavyBaton(g,choice,action))return {referenceEffect:true,adoptedPrint:false};}
  else if(['PASSIVE_TEAM_KO_ENERGY_RETURN','PASSIVE_HIT_NAMED_BENCH'].includes(choice.kind)){if(!finishFinalHit(g,choice,action))return {referenceEffect:true,adoptedPrint:false};}
  else if(choice.kind==='SWITCH'&&choice.attackSwitchDamage!==undefined){const a=g.referenceAttackTurnPending;chooseBenchSwitch(g,a,p,action.benchInstanceId);attackEffectActors.set(g,a);try{damage(g,a,p.active,choice.attackSwitchDamage);}finally{attackEffectActors.delete(g);}}
  else if(choice.kind==='SWITCH'&&choice.attackSwitchAfter){chooseBenchSwitch(g,g.referenceAttackTurnPending,p,action.benchInstanceId);}
  else switchMon(g,p,action.benchInstanceId);
  delete g.pendingReferenceChoice;
  if(choice.kind==='ABILITY_COIN_FORCE_SWITCH'&&choice.attackCoin||choice.kind==='SWITCH'&&choice.attackEffectId||choice.kind==='ATTACK_COIN_BENCH_KNOCKOUT'||choice.kind==='CIRCULATOR'||choice.kind==='TOOL_KO_SEARCH'||choice.kind==='TOOL_HEAVY_BATON'||choice.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN'||choice.kind==='PASSIVE_HIT_NAMED_BENCH'||choice.kind==='PASSIVE_ACTIVE_HIT_DISCARD_ENERGY'||choice.kind==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE'||choice.kind==='ABILITY_KO_MILL'||choice.kind==='PROMOTE'&&g.referenceAttackAwaitingPromotion)finishAttack(g,g.referenceAttackTurnPending);
 }else if(action.type==='use_stadium'){
  executeStadiumAction(g,actor,action);
 }else if(action.type==='evolve'){
  withForestTiming(g,actor,action,state=>require('./pokeca_mobile_rules').execute(state,actor,action));
 }else if(action.type==='discard_fossil'){
  discardFossil(g,p,field(p).find(c=>id(c)===action.sourceInstanceId));refresh(g);
 }else if(action.type==='attach_energy'){
  const card=p.hand.splice(action.cardIndex,1)[0],mon=action.target==='active'?p.active:p.bench[action.target];mon.energyCards.push(card);p.normalEnergyAttached=true;
  const counterReaction=energyAttached(g,actor,mon,{cardId:id(card),fromZone:'hand'});
  const plan=record(card)?.mainPlan;if(plan?.mechanic==='ENERGY_HAND_ATTACH_DRAW')draw(g,p,plan.amount);
  if(handAttachBenchTriggered(g,card,mon)&&p.bench.length<benchLimit(g,p)){searchSelectedDeck(g,actor,p,selected(action,'cards'),{destination:'bench'});refresh(g);if(!counterReaction)functions().Core.resolveKnockouts(g,actor);}
  if(counterReaction)referenceCoreStep(g,opponent(g,actor).id,'resolveKnockouts');
 }else if(action.type==='retreat'){
  const guard=field(opponent(g,actor)).flatMap(c=>enabledAbilities(g,c)).find(a=>a.plan.mechanic==='PASSIVE_RETREAT_COIN');
  if(guard&&!coin(g,actor)){
   g.retreatUsed=true;
   event(g,actor,'ADD_STATE',{mechanic:'PASSIVE_RETREAT_COIN',effectId:guard.effectId,retreatFailed:true,targetInstanceId:id(p.active)});
   return {referenceEffect:true,adoptedPrint:false};
  }
  for(const ident of action.energyIds||[]){const i=p.active.energyCards.findIndex(c=>id(c)===ident);p.discard.push(p.active.energyCards.splice(i,1)[0]);}const placedCounters=switchMon(g,p,action.benchInstanceId);g.retreatUsed=true;
  if(placedCounters)referenceCoreStep(g,opponent(g,actor).id,'resolveKnockouts');
 }else if(action.type==='attack_turn'){
  const card=p.active,effect=attackForAction(g,card,action);beginRetryAttack(g,actor,card,effect,action);
 }else if(action.type==='use_ability'){
  const card=[...field(p),...p.hand].find(c=>id(c)===action.sourceInstanceId),effect=record(card).abilities.find(a=>a.effectId===action.abilityId);applyPlan(g,actor,card,effect,action);if(!effect.plan.repeated)mark(p,card,effect);g.history.push({turnNumber:g.turnNumber,player:actor,type:'ability_used',details:{effectId:effect.effectId}});if(g.pendingReferenceChoice?.kind!=='COIN_POST_SELECTION')resolveAbilityKnockouts(g,actor,effect.plan);
 }else{
  const i=p.hand.findIndex(c=>id(c)===action.cardId),card=p.hand[i],r=record(card);
  if(action.type==='play_item'&&r.mainPlan.mechanic==='TRAINER_FOSSIL_BASIC'){putFossilFromZone(g,p,card,'hand');refresh(g);functions().Core.resolveKnockouts(g,actor);return {referenceEffect:true,adoptedPrint:false};}
  p.hand.splice(i,1);
  if(action.type==='attach_tool'){(find(g,action.targetInstanceId).card.tools||=[]).push(card);if(['TOOL_KO_SEARCH','TOOL_HEAVY_BATON','TOOL_END_TURN_ENERGY','TOOL_RETRY_BADGE'].includes(r.mainPlan.mechanic))event(g,actor,'ADD_STATE',{sourceOfficialCardId:r.officialCardId,toolAttached:true});else emit(g,actor,r.mainPlan,{sourceOfficialCardId:r.officialCardId});g.history.push({turnNumber:g.turnNumber,player:actor,type:'attach_tool',details:{cardId:id(card),targetInstanceId:action.targetInstanceId}});}
  else if(action.type==='play_stadium'){
   if(g.stadium)moveStadiumToDiscard(g);
   if(r.mainPlan.paired){
    const mateIndex=p.hand.findIndex(part=>id(part)===selected(action,'stadiumPartner')[0]);
    assert(mateIndex>=0&&pairedStadiumCards(card,p.hand[mateIndex]),'STADIUM_PARTNER_CHANGED');
    g.referenceStadiumPair=p.hand.splice(mateIndex,1)[0];
   }
   g.stadium=card;g.stadiumOwner=actor;g.stadiumPlayedTurn=g.turnNumber;g.stadiumPlayedBy=actor;
   if(r.mainPlan.mechanic==='STADIUM_ACTIVE')event(g,actor,'ADD_STATE',{sourceOfficialCardId:r.officialCardId,stadiumPlaced:true});else emit(g,actor,r.mainPlan,{sourceOfficialCardId:r.officialCardId});
   g.history.push({turnNumber:g.turnNumber,player:actor,type:'stadium_played',details:{cardId:id(card),cardName:card.name,...(g.referenceStadiumPair?{partnerId:id(g.referenceStadiumPair)}:{})}});
  }else {p.discard.push(card);if(action.type==='play_supporter'){p.turnLimits||={};p.turnLimits.supporterUsed=true;}applyPlan(g,actor,card,{plan:r.mainPlan},action);if(action.type==='play_supporter')g.history.push({turnNumber:g.turnNumber,player:actor,type:'supporter_used',details:{cardId:id(card),cardName:r.name,referenceOfficialCardId:r.officialCardId}});}
  refresh(g);functions().Core.resolveKnockouts(g,actor);
  if(['play_item','play_supporter'].includes(action.type)&&r.mainPlan.endTrainerTurn)finishTrainerTurn(g,actor);
 }
 return {referenceEffect:true,adoptedPrint:false};
}
function applyHandEvolutionCounters(g,before,actor){
 const prior=player(before,actor),own=player(g,actor),other=opponent(g,actor);
 const watchers=field(other).flatMap(holder=>enabledAbilities(g,holder)).filter(a=>a.plan.mechanic==='PASSIVE_OPPONENT_HAND_EVOLUTION_COUNTERS');
 if(!watchers.length)return;
 const hand=new Set(prior.hand.map(id));
 let applied=false;
 for(const mon of field(own)){
  const previous=field(prior).find(card=>id(card)===id(mon));
  if(!previous||record(previous)?.facts.stage>=record(mon)?.facts.stage||!hand.has(id(current(mon))))continue;
  const seen=new Set();
  for(const ability of watchers){
   if(seen.has(ability.name))continue;
   seen.add(ability.name);applied=true;
   const start=g.history.length;
   counters(g,other.id,mon,ability.plan.amount);
   for(const entry of g.history.slice(start))if(entry.details?.command==='PLACE_DAMAGE_COUNTERS')
    Object.assign(entry.details,{mechanic:ability.plan.mechanic,effectId:ability.effectId});
  }
 }
 if(applied)referenceCoreStep(g,other.id,'resolveKnockouts');
}
function afterAction(g,before,actor,action){
 if(!g.referenceEffectValidation)return;
 // All action routes, including non-reference evolution handlers, pass the
 // transactional post-action check. Throwing here rolls an illegal move back.
 assertMightySoulTransitions(g,before,actor,action);
 assertHandPokemonEntryTransitions(g,before);
 queueExcessToolChoice(g);
 annotateReferenceKnockouts(g,before.history.length,knockoutFieldSnapshot(before));
 g.referenceActionSequence=(g.referenceActionSequence||0)+1;
 // Only a real own-turn bench-to-active transition opens this one-action window.
 if(g.turnPlayer===actor&&before.turnPlayer===actor&&g.turnNumber===before.turnNumber&&!g.referenceAttackTurnPending&&!['attack','attack_turn','effect_attack'].includes(action.type)){
  const active=player(g,actor).active,prior=player(before,actor);
  const returned=player(g,actor).bench.find(c=>id(c)===id(prior.active));
  if(returned&&record(returned)?.abilities.some(a=>a.plan?.origin==='benchReturn')){
   returned.referenceBenchReturnWindow=g.referenceActionSequence;returned.referenceBenchReturnTurn=g.turnNumber;
  }
  if(active&&prior.active?.id!==id(active)&&prior.bench.some(c=>id(c)===id(active))){
   for(const holder of field(player(g,actor)))if(record(holder)?.abilities.some(a=>a.plan?.origin==='namedActiveEntry'&&a.plan.entryName===record(active)?.name)){
    holder.referenceNamedActiveEntryWindow=g.referenceActionSequence;holder.referenceNamedActiveEntryTurn=g.turnNumber;
   }
  }
  if(active&&prior.active?.id!==id(active)&&prior.bench.some(c=>id(c)===id(active))&&record(active)?.abilities.some(a=>a.plan?.origin==='activeEntry')){
   active.referenceActiveEntryWindow=g.referenceActionSequence;active.referenceActiveEntryTurn=g.turnNumber;
  }
 }
 if(['bench_basic','play_active_basic'].includes(action.type)){
  const c=field(player(g,actor)).find(c=>id(c)===action.cardId);if(c&&action.type==='bench_basic'){onBench(g,player(g,actor),c,true);c.entryWindow=g.referenceActionSequence;}
 }
 if(action.type==='evolve'){
  const c=find(g,action.targetInstanceId)?.card;if(c){clearSpecialConditions(c);c.referenceEvolutionWindow=g.referenceActionSequence;c.validationBase||=reduced(current(find(before,action.targetInstanceId).card));for(const k of ['referenceProtection','referenceExAttackProtection','referenceBasicDamageProtection','referenceNextCoinGate','referenceNextHitRetaliation','referenceCannotAttackTurn','referenceNamedAttackLock','referenceTemporaryWeakness','referenceNextNamedDamageSet','referenceNamedNextDamageBoost','referenceCannotRetreatTurn','referenceDamageReduction','referenceIncomingDamageBoost','referenceOutgoingDamagePenalty','referenceAttackLockUntilSwitch','referenceDelayedEndTurn','referenceHandEnergyLockTurn','referenceHandEnergyTrap','referenceDelayedPrizeBonus','referenceHandEnergyEndTurn','referenceNextCostIncrease','referenceFutureTeamGuard','referenceNoWeaknessTurn'])delete c[k];}
 }
 applyHandEvolutionCounters(g,before,actor);
 // Record actual prize acquisition, not printed knockout prize value.
 for(const side of g.players){
  const prior=player(before,side.id),taken=prior.prizes-side.prizes;
  if(taken>0&&Number.isInteger(taken)){
   side.referencePrizeTakenByTurn||={};
   const turn=before.turnNumber;
   side.referencePrizeTakenByTurn[turn]=(side.referencePrizeTakenByTurn[turn]||0)+taken;
   for(const key of Object.keys(side.referencePrizeTakenByTurn))if(Number(key)<turn-3)delete side.referencePrizeTakenByTurn[key];
  }
 }
 if(g.referenceHandResetAfterPrize&&action.type==='take_prizes'&&g.referenceHandResetAfterPrize.actor===actor&&g.pendingPrizeSelection?.playerId!==actor&&!g.pendingPrizeSelectionQueue?.some(q=>q.playerId===actor)){
  const pending=g.referenceHandResetAfterPrize;delete g.referenceHandResetAfterPrize;
  assert(pending.actor===actor&&pending.turn===before.turnNumber,'HAND_RESET_PRIZE_ACTOR_MISMATCH');
  resetHand(g,player(g,pending.actor),0);
 }
 if(g.referenceSimultaneousKnockout&&(action.type==='take_prizes'||action.type==='resolve_reference_choice'||(!g.pendingPrizeSelection&&!g.pendingReferenceChoice)))finishSimultaneousKnockouts(g);
 retainEvolutionConfusion(g,before);
 for(const p of g.players)for(const c of p.bench)if(c.referenceExtraStatuses||c.referencePoisonCounters||c.statusConditionInfo?.referenceConfusionCounters!==undefined)clearSpecialConditions(c);
 if(record(before.stadium)?.mainPlan?.mechanic==='STADIUM_ZERO_AREA')g.referenceZeroOwner=before.stadiumOwner;
 if(stadium(g)==='STADIUM_ZERO_AREA')g.referenceZeroOwner=g.stadiumOwner;
 if(g.referenceHandEnergyEndTurnPending){const pending=g.referenceHandEnergyEndTurnPending;delete g.referenceHandEnergyEndTurnPending;if(g.status==='active'&&g.turnNumber===pending.turn&&g.turnPlayer===pending.actor&&!g.referenceAttackTurnPending){if(g.pendingPrizeSelection||g.pendingReferenceChoice)g.referenceAttackTurnPending=pending.actor;else requestEndTurn(g,pending.actor);}}
 if(g.status==='active')queueZeroDiscard(g);
 if(g.status==='finished'){delete g.pendingReferenceChoice;delete g.referenceAttackTurnPending;delete g.referenceAttackAwaitingPromotion;delete g.referenceRepeatAttack;}
 if(g.referenceAttackTurnPending&&!g.pendingReferenceChoice&&!g.pendingPrizeSelection&&g.status==='active'){
  const a=g.referenceAttackTurnPending;if(g.referenceLateCopyResolved||g.referenceLateCopyWindow)finishAttack(g,a);else continueAttackTurn(g,a);
 }
 refresh(g);
 if(['bench_basic','evolve','play_active_basic'].includes(action.type))referenceCoreStep(g,actor,'resolveKnockouts');
 for(const side of g.players)pruneFaceUpPrizes(side);
}
function endTurnEnergyContext(g,actor){
 const owner=player(g,actor),holder=owner.active;
 if(!holder||holder.damage>=holder.hp||!toolEnabled(g))return null;
 const attached=(holder.tools||[]).find(t=>record(t)?.mainPlan?.mechanic==='TOOL_END_TURN_ENERGY');
 if(!attached)return null;
 return {owner,holder,attached,options:owner.discard.filter(basicEnergy).map(id)};
}
function requestEndTurn(g,actor){
 delete g.referenceRepeatAttack;
 if(queueZeroDiscard(g)){g.referenceAttackTurnPending=actor;return;}
 if(g.referenceCheckupTurn===g.turnNumber){completeReferenceTurn(g,actor);return;}
 const ctx=endTurnEnergyContext(g,actor);
 if(ctx?.options.length){
  g.referenceAttackTurnPending=actor;
  g.pendingReferenceChoice={kind:'TOOL_END_TURN_ENERGY',playerId:actor,turn:g.turnNumber,holderId:id(ctx.holder),attachmentId:id(ctx.attached),sourceOfficialCardId:record(ctx.attached).officialCardId,options:[...ctx.options,null]};
  return;
 }
 completeReferenceTurn(g,actor);
}
function applyCheckupAbilities(g){
 let changed=false;
 for(const owner of g.players)for(const holder of field(owner))for(const ability of enabledAbilities(g,holder)){
  const plan=ability.plan;
  if(plan.mechanic!=='PASSIVE_CHECKUP_COUNTERS'||plan.activeOnly&&owner.active!==holder)continue;
  const affected=plan.target==='opponentBasic'
   ? field(opponent(g,owner.id)).filter(mon=>record(mon).facts.basic)
   : g.players.flatMap(field).filter(mon=>{
     const target=record(mon);
     return target.name!==plan.exceptName&&target.abilities.some(a=>abilityEnabled(g,mon,a));
    });
  for(const mon of affected){
   const before=mon.damage;
   counters(g,owner.id,mon,plan.amount);
   if(mon.damage===before)continue;
   changed=true;
   event(g,owner.id,'ADD_STATE',{mechanic:plan.mechanic,effectId:ability.effectId,sourceOfficialCardId:record(holder).officialCardId,sourceInstanceId:id(holder),targetInstanceId:id(mon),counterCount:plan.amount});
  }
 }
 return changed;
}
function completeReferenceTurn(g,actor){
 const target=player(g,actor).active,delayed=target?.referenceDelayedEndTurn;
 if(delayed?.turn===g.turnNumber){
  delete target.referenceDelayedEndTurn;
  const source=opponent(g,actor).id;
  if(delayed.discardStack)returnStack(g,player(g,actor),target,'discard');
  else {
   if(delayed.amount)counters(g,source,target,delayed.amount,{attack:true});
   else markDirectKnockout(g,source,target,'ATTACK_DELAYED_END_TURN_EFFECT',true);
   referenceCoreStep(g,source,'resolveKnockouts');
  }
  if(g.status==='finished'){delete g.referenceAttackTurnPending;return;}
  if(g.pendingReferenceChoice||g.pendingPrizeSelection){g.referenceAttackTurnPending=actor;return;}
 }
 // Checkup is a rule, not an attack or Stadium damage. Apply counters to both
 // active Pokémon before resolving any knockout. Dark Pokémon take normal poison.
 if(g.referenceCheckupTurn!==g.turnNumber){
  g.referenceCheckupTurn=g.turnNumber;
  const plan=record(g.stadium)?.mainPlan;
  let changed=false;
  for(const p of g.players){
   const mon=p.active;if(!mon||!mon.statusCondition||statusGuard(g,mon))continue;
   const counters=(n,mechanic)=>{
    mon.damage=(mon.damage||0)+n*10;changed=true;
    event(g,p.id,'PLACE_DAMAGE_COUNTERS',{targetInstanceId:id(mon),counterCount:n,sourceType:'RULE',mechanic});
   };
   // Checkup coin flips are rules, not attack rolls; never consume a Retry Badge replay.
   const checkCoin=status=>{
    const heads=g.referenceEffectPreview?false:rawCoin(g);
    event(g,p.id,'CHECKUP_COIN_FLIP',{heads,status,targetInstanceId:id(mon),sourceType:'RULE'});return heads;
   };
   const recover=status=>{
    removeSpecialCondition(mon,status);
    event(g,p.id,'STATUS_CONDITION',{targetInstanceId:id(mon),status,cleared:true,remainingConditions:specialConditions(mon),sourceType:'RULE'});
   };
   if(hasSpecialCondition(mon,'POISONED')){
    const n=(mon.referencePoisonCounters||1)+(plan?.mechanic==='STADIUM_POISON_BOOST'&&!effectiveTypes(g,mon).includes(plan.exceptType)?plan.amount:0);
    const source=opponent(g,p.id).active;
    const passiveBonus=source?enabledAbilities(g,source).filter(a=>a.plan.mechanic==='PASSIVE_CHECKUP_POISON_BOOST').reduce((sum,a)=>sum+a.plan.amount,0):0;
    counters(n+passiveBonus,'POKEMON_CHECKUP_POISON');
   }
   if(hasSpecialCondition(mon,'BURNED')){
    const burnBonus=field(opponent(g,p.id)).reduce((sum,holder)=>sum+enabledAbilities(g,holder).filter(a=>a.plan.mechanic==='PASSIVE_CHECKUP_BURN_BOOST').reduce((n,a)=>n+a.plan.amount,0),0);
    counters(2+burnBonus,'POKEMON_CHECKUP_BURN');
    if(checkCoin('BURNED'))recover('BURNED');
   }
   if(hasSpecialCondition(mon,'ASLEEP')){
    if(checkCoin('ASLEEP'))recover('ASLEEP');
    else if(mon.damage>0){
     const ability=enabledAbilities(g,mon).find(a=>a.plan.mechanic==='PASSIVE_CHECKUP_SLEEP_HEAL');
     if(ability){
      const amount=heal(g,p.id,mon,mon.damage);
      event(g,p.id,'ADD_STATE',{mechanic:ability.plan.mechanic,effectId:ability.effectId,sourceOfficialCardId:record(mon).officialCardId,targetInstanceId:id(mon),amount});
     }
    }
   }
   if(hasSpecialCondition(mon,'PARALYZED')&&p.id===actor)recover('PARALYZED');
  }
  if(applyCheckupAbilities(g)||changed){
   const start=g.history.length;
   functions().Core.resolveKnockouts(g,actor);
   for(const e of g.history.slice(start))if(e.type==='knockout')e.details.knockoutPhase='pokemon_checkup';
  }
 }
 if(g.status==='finished'){delete g.referenceCheckupTurn;delete g.referenceAttackTurnPending;return;}
 if(g.pendingReferenceChoice||g.pendingPrizeSelection||queueZeroDiscard(g)){g.referenceAttackTurnPending=actor;return;}
 delete g.referenceCheckupTurn;
 functions().Core.endTurn(g,actor);
}
function resolveEndTurnEnergy(g,actor,choice,energyId){
 const ctx=endTurnEnergyContext(g,actor);
 assert(ctx&&choice.turn===g.turnNumber&&choice.holderId===id(ctx.holder)&&choice.attachmentId===id(ctx.attached)&&choice.sourceOfficialCardId===record(ctx.attached).officialCardId&&(energyId===null||ctx.options.includes(energyId)),'END_TURN_ENERGY_SOURCE_CHANGED');
 if(energyId!==null){
  const i=ctx.owner.discard.findIndex(c=>id(c)===energyId);
  ctx.holder.energyCards.push(ctx.owner.discard.splice(i,1)[0]);
  event(g,actor,'ATTACH_ENERGY',{cardId:energyId,targetInstanceId:id(ctx.holder),fromZone:'discard',sourceOfficialCardId:choice.sourceOfficialCardId});
 }
 delete g.pendingReferenceChoice;delete g.referenceAttackTurnPending;
 completeReferenceTurn(g,actor);
}
function resolveTrainerEndHandDiscard(g,actor){
 const p=player(g,actor),state=p.referenceEndHandDiscard;
 if(!state||state.turn>g.turnNumber)return;
 delete p.referenceEndHandDiscard;
 if(state.turn!==g.turnNumber||p.hand.length<state.threshold)return;
 const discarded=p.hand.splice(0);p.discard.push(...discarded);
 event(g,actor,'DISCARD',{cardIds:discarded.map(id),fromZone:'hand',mechanic:'TRAINER_DRAW_END_DISCARD',sourceOfficialCardId:state.sourceOfficialCardId});
}
function onEndTurn(g,actor){
 if(!g.referenceEffectValidation)return;
 if(toolEnabled(g))for(const c of field(player(g,actor)))for(const t of [...(c.tools||[])]){
  const plan=record(t)?.mainPlan;
  if(plan?.mechanic!=='TOOL_GRANTED_ATTACK'||!plan.endTurnDiscard)continue;
  c.tools.splice(c.tools.indexOf(t),1);player(g,actor).discard.push(t);
  event(g,actor,'DISCARD',{cardIds:[id(t)],sourceInstanceId:id(c),sourceOfficialCardId:record(t).officialCardId,fromZone:'attached'});
 }
 for(const {card} of inPlay(g))if(card.referenceExAttackProtection?.opponentTurn<=g.turnNumber)delete card.referenceExAttackProtection;
 resolveTrainerEndHandDiscard(g,actor);
 if(g.referenceTrainerCoinGate?.turn<=g.turnNumber)delete g.referenceTrainerCoinGate;
 const p=player(g,actor);
 if(p.referenceHandActionLocks){for(const key of Object.keys(p.referenceHandActionLocks))if(p.referenceHandActionLocks[key]<=g.turnNumber)delete p.referenceHandActionLocks[key];if(!Object.keys(p.referenceHandActionLocks).length)delete p.referenceHandActionLocks;}
 for(const mon of field(p))if(mon.referenceHandEnergyLockTurn<=g.turnNumber)delete mon.referenceHandEnergyLockTurn;
 if(p.referenceAttackPrizeBonus?.turn<=g.turnNumber)delete p.referenceAttackPrizeBonus;
 if(g.referencePrizeBonusCandidate?.turn<=g.turnNumber)delete g.referencePrizeBonusCandidate;
 if(p.referenceEnergyThresholdLock?.turn<=g.turnNumber)delete p.referenceEnergyThresholdLock;
 if(p.referencePoisonRetreatLock&&p.referencePoisonRetreatLock.turn<=g.turnNumber)delete p.referencePoisonRetreatLock;
 for(const c of field(player(g,actor)))for(const energy of [...c.energyCards])if(record(energy)?.mainPlan?.mechanic==='IGNITION'){
  c.energyCards.splice(c.energyCards.indexOf(energy),1);player(g,actor).discard.push(energy);event(g,actor,'DISCARD',{cardIds:[id(energy)]});
 }
}
// Produce complete effect-specific choices only; the existing inspector checks every candidate.
function abilityActions(g,actor,card){return (record(card)?.abilities||[]).filter(a=>!passive.has(a.plan?.mechanic)).map(a=>({kind:'ability',label:a.name,action:{type:'use_ability',sourceInstanceId:id(card),abilityId:a.effectId},requests:requests(g,actor,card,a),referenceEffect:a}));}
// The stored retreatCost on a field card is a cached derived value: auras
// (e.g. a free-retreat Ability entering or leaving play), tools, Stadiums
// and cost increases change the effective cost, and not every action path
// refreshes the cache afterwards. Generating the retreat payment from the
// stale cache produces actions the preflight (which validates against the
// refreshed cost) rejects, silently removing every retreat option. Derive
// the effective cost from a refreshed probe copy so generation and
// validation always agree.
function effectiveRetreatCost(g,p,mon){
 if(!g.referenceEffectValidation)return mon.retreatCost;
 try{
  const probe=copy(g);refresh(probe);
  const probePlayer=probe.players.find(x=>x.id===p.id);
  const probeMon=probePlayer&&field(probePlayer).find(c=>id(c)===id(mon));
  const cost=probeMon?.retreatCost;
  return Number.isInteger(cost)?cost:mon.retreatCost;
 }catch{return mon.retreatCost;}
}
function pokemonActions(g,actor,ident){
 if(g.stadium&&id(g.stadium)===ident)return stadiumActions(g,actor);
 const p=player(g,actor),mon=field(p).find(c=>id(c)===ident);if(!mon)return [];
 const out=abilityActions(g,actor,mon);
 if(fossilInPlay(mon))out.push({kind:'fossil_discard',label:'化石をトラッシュする',action:{type:'discard_fossil',sourceInstanceId:id(mon)},requests:[]});
 if(p.active===mon){
  out.push(...stadiumActions(g,actor));
  usableAttacks(g,mon).forEach((a,index)=>out.push({kind:'attack',label:a.name,damage:Number.parseInt(a.damage,10)||0,action:{type:'attack_turn',attackIndex:index,...(a.toolAttackId?{toolAttackId:a.toolAttackId}:{}),...(a.evolutionAttackId?{evolutionAttackId:a.evolutionAttackId}:{})},requests:requests(g,actor,mon,a),referenceEffect:a}));
  for(const target of p.bench){
   if(fossilInPlay(mon)||mon.referenceCannotRetreatTurn===g.turnNumber||poisonRetreatLocked(g,p,mon))break;
   const cards=mon.energyCards||[],required=effectiveRetreatCost(g,p,mon);
   // Search by number of physical cards; a special energy can provide several units.
   // A payment is valid only if removing any one selected card makes it insufficient.
   let choices=required===0?[]:null;
   if(required>0){
    // Retreat costs are colorless units. Selecting highest-yield physical
    // energy cards first minimizes the number discarded without exponential
    // subset enumeration. Preserve attachment order for equal-yield cards.
    const ranked=cards.map((energy,index)=>({
     energy,index,units:energyUnits({...mon,energyCards:[energy]}).length
    })).filter(entry=>entry.units>0).sort((a,b)=>b.units-a.units||a.index-b.index);
    const payment=[];let supplied=0;
    for(const entry of ranked){
     if(supplied>=required)break;
     payment.push(entry.energy);supplied+=entry.units;
    }
    if(supplied>=required)choices=payment.map(id);
   }
   if(choices!==null)out.push({kind:'retreat',label:'にげる → '+target.name,action:{type:'retreat',benchInstanceId:id(target),energyIds:choices},requests:[]});
  }
 }
 return out;
}
function handOptions(g,actor,ident){
 const p=player(g,actor),card=p.hand.find(c=>id(c)===ident);if(!card||aceSpecHandLocked(g,actor,card))return [];
 const out=[];
 if(card.kind==='pokemon'&&!mightySoulRestricted(card)){
  if(card.basic){out.push({key:'bench',label:'ベンチに出す',action:{type:'bench_basic',cardId:ident}});out.push({key:'active',label:'バトル場に出す',action:{type:'play_active_basic',cardId:ident}});}
  else for(const c of field(p))out.push({key:id(c),label:'進化する',action:{type:'evolve',cardId:ident,targetInstanceId:id(c)}});
  for(const a of abilityActions(g,actor,card))if(abilityOrigin(a.referenceEffect).zones.includes('HAND'))out.push({...a,key:'hand-ability:'+a.action.abilityId});
 }
 if(['trainer','stadium'].includes(card.kind)){
  const type=card.kind==='stadium'?'play_stadium':card.cardType==='SUPPORTER'?'play_supporter':'play_item',effect={plan:record(card).mainPlan};
  out.push({key:card.kind==='stadium'?'stadium':'trainer',label:'カードを使う',action:{type,cardId:ident},requests:requests(g,actor,card,effect)});
 }
 for(const c of field(p)){
  if(card.kind==='tool'&&(c.tools||[]).length<toolCapacity(g,c))out.push({key:id(c),label:'どうぐをつける',action:{type:'attach_tool',cardId:ident,targetInstanceId:id(c)}});
  if(card.kind==='energy')out.push({key:id(c),label:'エネルギーをつける',action:{type:'attach_energy',cardIndex:p.hand.indexOf(card),target:p.active===c?'active':p.bench.indexOf(c)},requests:handAttachBenchRequests(g,actor,card,c)});
 }
 if(trainerCoinActive(g,actor))for(const option of out)if(trainerCoinTypes.has(option.action.type)){
  option.action.referenceTrainerCoinStart=true;
  option.requests=trainerCoinPairRequests(option.requests||[]);
  option.label='コインを投げてから'+option.label;
 }
 return out;
}
// Public allocation search. The gateway supplies requests, but all values used
// in ranking come from the redacted observation and verified effect plans.
// Equal counter tokens are interchangeable; enumerate counts, not permutations.
const publicEvolutionSpecies=new Set(fullCatalog.records.map(r=>r.facts?.evolvesFrom).filter(Boolean));
function rankPublicDamageSelections(g,actor,option){
 const p=player(g,actor),o=opponent(g,actor),a=option.action,req=option.requests||[],effect=option.referenceEffect;
 const plan=effect?.plan,m=plan?.mechanic,attack=a.type==='attack_turn';
 if(!p.active||!o.active||!plan||!req.length||a.referenceTrainerCoinStart||
   Object.hasOwn(g,'referenceRngState')||g.players.some(s=>s.deck?.length||s.prizeCards?.length||s.id!==actor&&(s.hand?.length||s.strategyDeckProfile)))return null;
 const foes=field(o),all=[...field(p),...foes],byId=new Map(all.map(c=>[id(c),c]));
 const publicId=c=>c.instanceId||id(c);
 const placement=plan.commands?.includes('PLACE_DAMAGE_COUNTERS'),transfer=plan.commands?.includes('MOVE_DAMAGE_COUNTERS');
 if(!placement&&!transfer&&!plan.commands?.includes('DAMAGE'))return null;
 // Never expand hidden, payment, energy, or random selections under this policy.
 const redistribution=m==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS';
 const valid=req.every(r=>!r.hiddenUntilActivation&&(['COUNTERS','COUNT'].includes(r.kind)||r.candidates.every(c=>byId.has(publicId(c))||redistribution&&r.key==='moveCounters'&&o.bench.some(mon=>id(mon)===c.sourceId))));
 if(!valid)return null;
 const counterAllowed=(c,isAttack)=>!opponentPokemonEffectBlocked(g,actor,c,'POKEMON',isAttack)&&!benchCounterGuard(g,actor,c)&&
   (!isAttack||c.referenceProtection?.opponentTurn!==g.turnNumber&&!energyAttackEffectGuard(g,actor,c));
 const cache=new Map();
 const hit=(c,n,opts={})=>{
  if(!n||n<0)return 0;
  const key=JSON.stringify([id(c),n,opts]);if(cache.has(key))return cache.get(key);
  const previous=attackEffectActors.get(g);attackEffectActors.set(g,actor);
  let value;try{value=damages(g,actor,c,n,{bench:c!==o.active,...opts});}
  finally{if(previous===undefined)attackEffectActors.delete(g);else attackEffectActors.set(g,previous);}
  // Don't confuse damage protection with counter placement. Discount uncertain
  // survival rather than promising a prize on a coin-dependent outcome.
  const abilities=enabledAbilities(g,c),types=effectiveTypes(g,p.active);
  if(!opts.ignore){
   for(const t of c.tools||[]){const q=record(t)?.mainPlan;if(toolEnabled(g)&&q?.mechanic==='TOOL_TYPED_DAMAGE_REDUCTION_DISCARD'&&types.includes(q.attackerType))value=Math.max(0,value-q.amount);}
   if(abilities.some(x=>x.plan.mechanic==='PASSIVE_MIN_DAMAGE_IMMUNITY'&&value>=x.plan.threshold))value=0;
   if(abilities.some(x=>x.plan.mechanic==='PASSIVE_COIN_DAMAGE_GUARD'))value*=.5;
   if(c.damage===0&&value>=c.hp){const survival=abilities.find(x=>x.plan.mechanic==='PASSIVE_FULL_HP_SURVIVAL')?.plan||
     (toolEnabled(g)&&(c.tools||[]).map(t=>record(t)?.mainPlan).find(q=>q?.mechanic==='TOOL_FULL_HP_SURVIVAL'));
    if(survival)value=Math.max(0,c.hp-survival.remainingHp);}
   if(c.damage+value>=c.hp&&abilities.some(x=>x.plan.mechanic==='PASSIVE_COIN_KO_SURVIVAL'))value=Math.max(0,c.hp-c.damage-10);
  }
  cache.set(key,value);return value;
 };
 const dmg=Number(effect.damage)||0,base=new Map();
 const add=(map,c,n)=>{if(c&&n)map.set(id(c),(map.get(id(c))||0)+n);};
 const spreadOptions={ignore:plan.ignoreDefense,skipWeakness:plan.ignoreDefense||plan.skipWeakness,skipResistance:plan.ignoreDefense||plan.skipResistance};
 const alloc=req.find(r=>r.kind==='COUNTERS'),targets=req.find(r=>['target','targetIds'].includes(r.key));
 const singleDamage=['ANY_DAMAGE','BENCH_COUNTER_DAMAGE','BENCH_EX_DAMAGE','ATTACK_SELECTED_ENERGY_DAMAGE'].includes(m);
 const splash=['ATTACK_SPLASH_DAMAGE','ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPREAD_DAMAGE'].includes(m);
 const fixedCounter=['PHANTOM','MASS_COUNTER_GRAMMAR','MASS_PLACE_COUNTERS','ABILITY_EVOLVE_MULTI_COUNTERS'].includes(m);
 const moving=['ADRENA_BRAIN','ATTACK_MOVE_BENCH_COUNTERS'].includes(m);
 if(!(alloc&&(fixedCounter||m==='ATTACK_REPEAT_TARGET_DAMAGE')||targets&&(singleDamage||splash||fixedCounter)||moving||redistribution))return null;
 if(!moving&&req.length!==1)return null;
 if(attack&&(splash||fixedCounter||m==='ATTACK_MOVE_BENCH_COUNTERS'))add(base,o.active,hit(o.active,dmg));
 if(plan.selfKnockout){const source=byId.get(a.sourceInstanceId);if(source)add(base,source,source.hp);}
 const counterPass=new Map(foes.map(c=>[id(c),counterAllowed(c,attack)]));
 const raw=(c,n)=>m==='ATTACK_REPEAT_TARGET_DAMAGE'?hit(c,n*plan.unit,{skipWeakness:true,skipResistance:true}):counterPass.get(id(c))?n*10:0;
 const ready=(c)=> (record(c)?.attacks||[]).filter(x=>Array.isArray(x.cost)&&pays(c,x.cost));
 const abilityPlans=c=>enabledAbilities(g,c).map(x=>x.plan);
 const roles=new Map(foes.map(c=>{
  const r=record(c),aps=abilityPlans(c),moves=ready(c);
  const damage=Math.max(0,...moves.map(x=>strategyDamageEstimate(x).damage||0));
  const draw=aps.some(x=>x.commands?.includes('DRAW')||x.commands?.includes('SEARCH_DECK')||/RECON|DRAW/.test(x.mechanic));
  const control=aps.some(x=>/LOCK|DISRUPT|PROTECTION|COUNTER/.test(x.mechanic))||moves.some(x=>/LOCK|DISRUPT/.test(x.plan?.mechanic));
  const evolution=publicEvolutionSpecies.has(c.species||r?.deckName);
  const transfer=aps.some(x=>x.commands?.includes('MOVE_DAMAGE_COUNTERS')&&!x.ownRocket)&&energyUnits(c).some(u=>u.includes('悪'));
  const heal=Math.max(0,...aps.filter(x=>x.commands?.includes('HEAL')).map(x=>Number(x.amount)||30));
  return [id(c),{counterBlocked:!counterAllowed(c,true),damageBlocked:!!(c!==o.active&&benchDamagePrevention(g,actor,c,true)),value:Math.min(36,damage/7)+(draw?24:0)+(control?18:0)+(evolution?16:0)+Math.min(12,energyUnits(c).length*4),evolution,transfer,heal,damage}];
 }));
 // Future allocation is a bounded integer knapsack: choose which surviving
 // targets to finish with the next spread, not an independent KO per target.
 const future=[];
 for(const mon of field(p))for(const x of ready(mon)){
  if(mon!==p.active&&(p.active.retreatCost||0)>energyUnits(p.active).length)continue;
  const q=x.plan;if(!q||q.commands?.some(y=>['COIN_FLIP','DISCARD'].includes(y)))continue;
  const n=Number(x.damage)||0;
  if(q.mechanic==='PHANTOM'||q.mechanic==='MASS_COUNTER_GRAMMAR'&&q.mode==='allocation'||q.mechanic==='ATTACK_REPEAT_TARGET_DAMAGE'){
   const count=q.counterCount??q.count??q.amount??6,unit=q.mechanic==='ATTACK_REPEAT_TARGET_DAMAGE'?q.unit:10;
   if(Number.isInteger(count)&&count>0&&count<=60)future.push({mon,n,count,unit,benchOnly:q.mechanic==='PHANTOM',counter:q.mechanic!=='ATTACK_REPEAT_TARGET_DAMAGE'});
  }else if(['ATTACK_SPLASH_DAMAGE','ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPREAD_DAMAGE','ANY_DAMAGE','BENCH_EX_DAMAGE','ATTACK_SELECTED_ENERGY_DAMAGE'].includes(q.mechanic)){
   const sniper=['ANY_DAMAGE','BENCH_EX_DAMAGE','ATTACK_SELECTED_ENERGY_DAMAGE'].includes(q.mechanic);
   const amount=q.benchDamage??q.amount??n;
   if(amount>0)future.push({mon,n:sniper?0:n,count:q.count===null?foes.length:q.count??1,unit:amount,benchOnly:!sniper,counter:false,single:true});
  }else if(n>0)future.push({mon,n,count:0,unit:0,benchOnly:true});
 }
 let examined=0,best=null,second=null;
 const score=(delta)=>{
  const hp=c=>Math.max(0,c.hp-(c.damage||0)-(delta.get(id(c))||0));
  const dead=foes.filter(c=>hp(c)<=0),alive=foes.filter(c=>hp(c)>0);
  const taken=dead.reduce((s,c)=>s+(c.prizeCount??1),0),lost=field(p).filter(c=>hp(c)<=0).reduce((s,c)=>s+(c.prizeCount??1),0);
  if(lost>=o.prizes&&! (taken>=p.prizes))return -1e6;
  if(taken>=p.prizes||!alive.length)return 1e6-lost*100;
  const transferBudget=alive.filter(c=>roles.get(id(c)).transfer).length*30;
  const healBudget=alive.reduce((s,c)=>Math.max(s,roles.get(id(c)).heal),0);
  const remaining=c=>hp(c)+Math.min(c.hp-hp(c),transferBudget+healBudget)+(roles.get(id(c)).evolution&&c!==o.active?15:0);
  const threat=Math.max(0,...alive.map(c=>roles.get(id(c)).damage));
  const ownRisk=hp(p.active)<=threat?(p.active.prizeCount??1):0;
  let next=0;
  for(const route of future){
   if(route.mon===p.active&&ownRisk&&field(p).length>1||hp(route.mon)<=0)continue;
   // When Active is knocked out, opponent chooses the replacement. Evaluate
   // all public promotions and take the least favorable next prize route.
   const promotions=alive.includes(o.active)?[o.active]:alive;
   let worst=Infinity;
   for(const active of promotions){
    let guaranteed=0;const costs=[];
    for(const c of alive){
     const rem=remaining(c)-(c===active?route.n:0),prize=c.prizeCount??1;
     if(rem<=0){guaranteed+=prize;continue;}
     if(!route.count||route.benchOnly&&c===active||route.counter&&roles.get(id(c)).counterBlocked||!route.counter&&c!==active&&roles.get(id(c)).damageBlocked)continue;
     const need=route.single?(rem<=route.unit?1:Infinity):Math.ceil(rem/route.unit);
     if(need<=route.count)costs.push([need,prize]);
    }
    const dp=Array(route.count+1).fill(0);
    for(const [need,value] of costs)for(let k=route.count;k>=need;k--)dp[k]=Math.max(dp[k],dp[k-need]+value);
    worst=Math.min(worst,guaranteed+dp[route.count]);
   }
   next=Math.max(next,Number.isFinite(worst)?worst:0);
  }
  const progress=alive.reduce((sum,c)=>{const added=delta.get(id(c))||0;return sum+added*(.22+roles.get(id(c)).value/180)*(hp(c)<=70?1.2:1)-Math.min(Math.max(0,added),transferBudget)*.10;},0);
  const healed=field(p).reduce((s,c)=>s-Math.min(0,delta.get(id(c))||0)*(c===p.active?1:.65),0);
  return 115*taken+dead.reduce((s,c)=>s+roles.get(id(c)).value,0)+60*Math.min(next,p.prizes-taken)+progress+healed*.55-130*lost-25*ownRisk-(ownRisk>=o.prizes?500:0);
 };
 const consider=(action,delta)=>{examined++;const value=score(delta),row={action,value};if(!best||value>best.value){second=best;best=row;}else if(!second||value>second.value)second=row;};
 const withSelection=(key,value)=>key==='targetIds'?{...a,targetIds:value}:{...a,selections:{...a.selections,[key]:value}};
 attackEffectActors.set(g,actor);
 try{
  if(alloc){
   const cards=alloc.candidates.map(c=>byId.get(publicId(c)));if(cards.some(c=>!foes.includes(c))||alloc.min!==alloc.max||!Number.isInteger(alloc.max)||alloc.max<0)return null;
   let combinations=1;for(let i=1;i<cards.length;i++)combinations=combinations*(alloc.max+i)/i;
   // Refuse unsupported astronomical menus rather than presenting a partial
   // enumeration as complete. Current 6-counter/8-bench requests fit.
   if(combinations>20000)return null;
   const allocation={};
   const walk=(i,left,delta)=>{
    if(i===cards.length){if(!left)consider(withSelection(alloc.key,{...allocation}),delta);return;}
    const c=cards[i];for(let k=i===cards.length-1?left:0;k<=left;k++){
     if(k)allocation[id(c)]=k;else delete allocation[id(c)];
     const d=new Map(delta);add(d,c,raw(c,k));walk(i+1,left-k,d);
    }
   };walk(0,alloc.max,base);
  }else if(redistribution){
   const r=req.find(x=>x.key==='moveCounters');if(!r)return null;
   const grouped=o.bench.map(c=>({c,tokens:r.candidates.filter(t=>t.sourceId===id(c))})).filter(x=>x.tokens.length);
   if(grouped.reduce((n,x)=>n*(x.tokens.length+1),1)>20000)return null;
   const blocked=counterMovesPrevented(g)||o.active.referenceProtection?.opponentTurn===g.turnNumber||exAttackProtected(g,actor,o.active);
   const walk=(i,chosen,delta)=>{
    if(i===grouped.length){if(chosen.length>=r.min&&chosen.length<=r.max)consider(withSelection(r.key,chosen),delta);return;}
    const {c,tokens}=grouped[i];for(let k=0;k<=tokens.length&&chosen.length+k<=r.max;k++){
     const d=new Map(delta);
     if(!blocked&&!energyAttackEffectGuard(g,actor,c)&&!opponentPokemonEffectBlocked(g,actor,c)){
      add(d,c,-k*10);if(counterAllowed(o.active,true))add(d,o.active,k*10);
     }
     walk(i+1,chosen.concat(tokens.slice(0,k).map(id)),d);
    }
   };walk(0,[],base);
  }else if(moving){
   const sources=req.find(r=>['source','counterSource'].includes(r.key)),dest=req.find(r=>['target','targetIds'].includes(r.key));
   if(!sources)return null;
   for(const from of sources.candidates.map(c=>byId.get(publicId(c))))for(const to of dest?dest.candidates.map(c=>byId.get(publicId(c))):[o.active]){
    if(!from||!to||from===to)continue;
    const max=m==='ADRENA_BRAIN'?Math.min(req.find(r=>r.kind==='COUNT').max,Math.floor(from.damage/10)):Math.floor(from.damage/10);
    for(let k=m==='ADRENA_BRAIN'?1:max;k<=max&&k>0;k++){
     const d=new Map(base);
     if(!counterMovesPrevented(g)&&!benchCounterGuard(g,actor,to)&&(!attack||to.referenceProtection?.opponentTurn!==g.turnNumber&&!exAttackProtected(g,actor,to)&&!energyAttackEffectGuard(g,actor,from))&&!opponentPokemonEffectBlocked(g,actor,from)){
      add(d,from,-k*10);if(counterAllowed(to,attack))add(d,to,k*10);
     }
     const action=m==='ADRENA_BRAIN'?{...a,selections:{source:[id(from)],target:[id(to)],count:k}}:{...a,selections:{...a.selections,counterSource:[id(from)]},...(dest?{targetIds:[id(to)]}:{})};
     consider(action,d);
    }
   }
  }else{
   const cards=targets.candidates.map(c=>byId.get(publicId(c)));if(cards.some(c=>!foes.includes(c)))return null;
   const walk=(i,selected,delta)=>{
    if(selected.length>=targets.min)consider(withSelection(targets.key,selected),delta);
    if(selected.length===targets.max)return;
    for(let j=i;j<cards.length;j++){
     const c=cards[j],d=new Map(delta);let amount=0;
     if(fixedCounter)amount=raw(c,plan.mode==='remaining'?Math.max(0,(c.hp-c.damage-plan.remaining)/10):plan.mode==='multiply'?c.damage/10*plan.unit:plan.mode==='hand'?p.hand.length*plan.unit:plan.amount||0);
     else if(m==='ATTACK_SPREAD_DAMAGE')amount=hit(c,plan.counterUnit?c.damage/10*plan.counterUnit:plan.prizeUnit===undefined?plan.amount:(6-o.prizes)*plan.prizeUnit,spreadOptions);
     else if(splash)amount=hit(c,m==='ATTACK_SPLASH_DAMAGE'?plan.benchDamage:dmg);
     else amount=hit(c,m==='BENCH_COUNTER_DAMAGE'?c.damage*2:m==='BENCH_EX_DAMAGE'?60:m==='ANY_DAMAGE'?plan.amount??100:plan.unit?energyUnits(p.active).filter(u=>!plan.type||u.includes(plan.type)).length*plan.unit:plan.amount,{skipWeakness:plan.skipWeakness,skipResistance:plan.skipResistance});
     add(d,c,amount);walk(j+1,[...selected,id(c)],d);
    }
   };walk(0,[],base);
  }
  return best&&{best:best.action,alternative:second?.action,examined,score:best.value};
 }finally{attackEffectActors.delete(g);}
}
function completeAction(g,actor,option){
 const action=copy(option.action),p=player(g,actor);
 for(const original of option.requests||[]){
  const r=Selection.resolve(original,option.requests,action.selections);
  if(r.kind==='POKEMON')action.targetIds=r.candidates.slice(0,r.min).map(c=>c.instanceId);
  else if(r.kind==='COUNTERS'){action.selections||={};action.selections.allocation=r.candidates.length?{[r.candidates[0].id]:r.min}:{};}
  else if(r.kind==='COUNT'){action.selections||={};const source=find(g,action.selections.source?.[0])?.card;action.selections.count=Math.min(r.max,Math.floor((source?.damage||0)/10));}
  else {
   action.selections||={};
   const eligible=[];
   // A whole-deck search reveals eligible identities, not their shuffled positions.
   // Keep explicitly bounded top/bottom windows and the manual selection UI unchanged.
   let candidates=r.unorderedDeckSearch?[...r.candidates].sort((a,b)=>{const x=String(id(a)),y=String(id(b));return x<y?-1:x>y?1:0;}):r.candidates;
   // Select costs solely from visible own hand; private deck order/contents
   // cannot affect which resource is discarded to initiate a search.
   const source=p.hand.find(c=>id(c)===action.cardId),sourcePlan=source&&record(source)?.mainPlan;
   if(actor==='ai'&&!g.onlineSeatSymmetric&&['discard','discardCost'].includes(r.key)&&!r.hiddenUntilActivation&&
      sourcePlan?.commands?.includes('SEARCH_DECK')&&sourcePlan.commands.includes('DISCARD')&&
      candidates.every(c=>p.hand.some(h=>id(h)===id(c)))){
    const value=require('./pokeca_ai_strategy').discardResourceCost;
    candidates=[...candidates].sort((a,b)=>value(p,p.hand.find(h=>id(h)===id(a)),source,{record})-value(p,p.hand.find(h=>id(h)===id(b)),source,{record}));
   }
   // The resolver already receives the eligible own-deck search pool.
   // Do not expose identities or shuffled positions to the policy.
   const stadiumSearch=action.type==='use_stadium'&&stadiumActivePlan(g)?.mode==='marnieSearch';
   const ability=action.type==='use_ability'&&record(field(p).find(c=>id(c)===action.sourceInstanceId))?.abilities?.find(a=>a.effectId===action.abilityId);
   const plan=option.referenceEffect?.plan||ability?.plan||sourcePlan;
   const commands=plan?.commands||[];
   const benchSearch=commands.includes('BENCH_FROM_ZONE');
   // Cards searched out of the deck and placed on top of it (in the chosen
   // order) are next draws, so they are picked by the same board-need
   // ranking as cards searched into the hand, not by internal card order.
   const deckTopSearch=plan?.mechanic==='DECK_ORDER_SELECT'&&plan.search&&plan.side==='own';
   if(actor==='ai'&&!g.onlineSeatSymmetric&&r.unorderedDeckSearch&&r.key==='cards'&&
      (stadiumSearch||benchSearch||deckTopSearch||commands.includes('ADD_TO_HAND')||action.type==='use_ability')){
    const spent=new Set([action.cardId,...(action.selections.discard||[]),...(action.selections.discardCost||[])]);
    const held=p.hand.filter(c=>!spent.has(id(c)));
    const choose=require('./pokeca_ai_strategy').rankSearchPool(candidates,field(p),held,p.strategyDeckProfile||{},
      {record,energyUnits,space:p.bench.length<benchLimit(g,p),turn:g.turnNumber,bench:benchSearch,stadium:stadiumSearch});
    const picked=[];
    while(eligible.length<r.max){
     const remaining=candidates.filter(c=>!picked.includes(c)&&Selection.allows(r.candidates,[...eligible,id(c)],r.constraints));
     const {best,value}=choose(remaining,picked);
     const bar=benchSearch?14+8*Math.max(0,p.bench.length+picked.length-2):0;
     if(!best||(eligible.length>=r.min&&value<=bar&&eligible.length))break;
     if(benchSearch&&value<=bar&&eligible.length>=r.min)break;
     picked.push(best);
     eligible.push(id(best));
    }
   }else if(actor==='ai'&&!g.onlineSeatSymmetric&&r.key==='cards'&&
      ((plan?.mechanic==='DECK_ORDER_SELECT'&&!plan.search)||plan?.mechanic==='TRAINER_TOP_ORDER_OR_BOTTOM'||
       plan?.mechanic==='ABILITY_TOP_CARD_OPERATION'||plan?.mechanic==='SUPPORTER_ORDERED_BOTTOM_DRAW'||
       (plan?.mechanic==='STADIUM_ACTIVE'&&plan.mode==='handTop'))){
    // Deck-top family: the order cards are chosen in becomes the order on
    // top of the deck. Order a revealed window by board need (own deck:
    // most needed first; opponent deck: least useful first), put the most
    // needed hand card on top, and send the least needed hand cards to the
    // bottom or swap them for the top card. General criteria only.
    const strategy=require('./pokeca_ai_strategy');
    const rankWindow=(pool,owner,held,profile)=>{
     const choose=strategy.rankSearchPool(pool,field(owner),held,profile||{},
       {record,energyUnits,space:owner.bench.length<benchLimit(g,owner),turn:g.turnNumber});
     const picked=[],values=new Map();
     while(picked.length<pool.length){
      const {best,value}=choose(pool.filter(c=>!picked.includes(c)),picked);
      if(!best)break;
      picked.push(best);values.set(best,value);
     }
     return {picked,values};
    };
    if(plan.mechanic==='DECK_ORDER_SELECT'||plan.mechanic==='TRAINER_TOP_ORDER_OR_BOTTOM'){
     const own=plan.mechanic!=='DECK_ORDER_SELECT'||plan.side==='own';
     const owner=own?p:opponent(g,actor);
     const spent=new Set([action.cardId,...(action.selections.discard||[]),...(action.selections.discardCost||[])]);
     const {picked,values}=rankWindow(candidates,owner,own?p.hand.filter(c=>!spent.has(id(c))):[],
       own?p.strategyDeckProfile:{});
     const ordered=own?picked:[...picked].sort((a,b)=>values.get(a)-values.get(b));
     eligible.push(...ordered.slice(0,r.max).map(id));
    }else if(plan.mechanic==='STADIUM_ACTIVE'){
     const {picked}=rankWindow(candidates,p,[],p.strategyDeckProfile);
     eligible.push(...picked.slice(0,r.max).map(id));
    }else if(plan.mechanic==='ABILITY_TOP_CARD_OPERATION'&&plan.mode==='peekDiscard'){
     // Discard the revealed top card only when the board does not need it.
     const {values}=rankWindow(candidates,p,p.hand,p.strategyDeckProfile);
     if(candidates.length&&values.get(candidates[0])<=25)eligible.push(id(candidates[0]));
    }else{
     const cost=c=>strategy.discardResourceCost(p,p.hand.find(h=>id(h)===id(c))||c,source,{record});
     const ascending=[...candidates].sort((a,b)=>cost(a)-cost(b));
     const chosen=ascending.slice(0,r.max);
     // Bottom order: the last card chosen sits deepest, so the most useful
     // of the sent cards stays closest to the next draws.
     if(plan.mechanic==='SUPPORTER_ORDERED_BOTTOM_DRAW')chosen.reverse();
     eligible.push(...chosen.map(id));
    }
   }else for(const candidate of candidates){
    if(eligible.length>=r.max)break;
    const next=[...eligible,id(candidate)];
    if(Selection.allows(r.candidates,next,r.constraints))eligible.push(id(candidate));
   }
   action.selections[r.key]=eligible;
  }
 }
 if(action.type==='use_stadium'||action.referenceTrainerCoinStart)return action;
 const card=option.copyResolutionCard||(action.type==='attach_energy'?p.hand[action.cardIndex]:action.cardId?p.hand.find(c=>id(c)===action.cardId):action.sourceInstanceId?[...field(p),...p.hand].find(c=>id(c)===action.sourceInstanceId):p.active);
 const effect=option.copyResolutionEffect||(action.type==='attack_turn'?attackForAction(g,card,action):action.type==='use_ability'?record(card)?.abilities.find(a=>a.effectId===action.abilityId):{plan:record(card)?.mainPlan});
 const m=effect?.plan?.mechanic;
 if(actor==='ai'&&!g.onlineSeatSymmetric&&m==='TRAINER_TOP_ORDER_OR_BOTTOM'){
  // Keep the revealed window on top (already ordered by need above) only
  // when something in it is actually needed; otherwise shuffle it to the
  // bottom instead of fixing weak draws.
  const window=p.deck.slice(0,Math.min(effect.plan.count,p.deck.length));
  const choose=require('./pokeca_ai_strategy').rankSearchPool(window,field(p),
    p.hand.filter(c=>id(c)!==action.cardId),p.strategyDeckProfile||{},
    {record,energyUnits,space:p.bench.length<benchLimit(g,p),turn:g.turnNumber});
  const {value}=choose(window,[]);
  if(!(value>25)){action.selections.mode=['bottom'];action.selections.cards=[];}
 }
 // AI completion of a legally initiated typed whole-deck evolution search.
 // This is the resolver boundary: no identities or exact deck counts are
 // returned to policy. Manual selections and non-evolution routes unchanged.
 if(actor==='ai'&&!g.onlineSeatSymmetric&&action.type==='use_ability'&&m==='MASS_ENERGY_ROUTE'){
  const plan=effect.plan;
  if(plan.origin==='evolve'&&plan.zone==='deck'&&plan.target==='own'&&plan.team&&plan.type&&plan.multi&&plan.limit>=2&&
     plan.commands?.join(',')==='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK'&&
     !plan.anyEnergy&&!plan.topWindow&&!plan.windowCount&&!plan.holderType&&!plan.holderTypes&&!plan.holderNames&&!plan.holderNameContains&&!plan.holderPrism&&!plan.toolName&&!plan.oneEach&&!plan.allHolders&&!plan.heal&&!plan.selfKnockout&&!plan.opponentEnergyLimit&&!plan.distinctEnergyTypes){
   const poolRequest=option.requests?.find(q=>q.key==='energy'&&q.unorderedDeckSearch);
   if(poolRequest){
    const pool=[...poolRequest.candidates].filter(c=>massRouteEnergyEligible(c,plan)).sort((a,b)=>String(id(a)).localeCompare(String(id(b))));
    const targets=massRouteTargets(g,p,card,plan);
    // Only demand for actual printed, single-type attacks is counted.
    const need=c=>{
     const units=energyUnits(c).filter(u=>u.includes(plan.type)).length;
     const cost=Math.max(0,...(record(c)?.attacks||[]).filter(a=>a.cost?.length&&a.cost.every(t=>t===plan.type)&&strategyDamageEstimate(a).damage>0&&!a.plan?.costOverride).map(a=>a.cost.length));
     return Math.max(0,cost-units);
    };
    const allocations=[];
    const limit=Math.min(poolRequest.max,plan.limit,pool.length);
    const current=targets.includes(card)?need(card):0;
    for(let i=0;i<Math.min(limit,current);i++)allocations.push(card);
    // A future copy in the known starting list is not a known deck identity.
    // Retain at least two remaining basic energy for another acceleration
    // whenever another evolution may still be available.
    const line=record(card)?.facts.evolvesFrom;
    const total=p.strategyDeckProfile?.evolutionLines?.[line];
    const spent=[...field(p),...p.discard].filter(c=>record(c)?.name===record(card)?.name).length;
    const reserve=!Number.isInteger(total)||total>spent?2:0;
    const extra=Math.min(limit-allocations.length,Math.max(0,pool.length-allocations.length-reserve));
    const ordered=targets.filter(c=>c!==card).sort((a,b)=>Number(b===p.active)-Number(a===p.active)||need(b)-need(a)||String(id(a)).localeCompare(String(id(b))));
    let n=0;
    for(const target of ordered){for(let k=0;k<need(target)&&n<extra;k++,n++)allocations.push(target);}
    action.selections||={};action.selections.energy=pool.slice(0,allocations.length).map(id);
    for(let i=0;i<poolRequest.max;i++)action.selections['attachTo'+i]=allocations[i]?[id(allocations[i])]:[];
   }
  }
 }
 if(m==='SWITCH_SELF_ATTACK'&&effect.plan.optional&&p.bench.length)action.targetIds=[id(p.bench[0])];
 if(m==='MASS_ATTACHED_ENERGY_MOVE'&&effect.plan.anyCount){
  const {pool}=attachedMovePool(p,opponent(g,actor),card,effect.plan,action.type==='attack_turn'?g.turnNumber:null);
  action.selections||={};action.selections.energy=pool.map(id);
 }
 if(m==='MASS_ATTACHED_ENERGY_MOVE'&&effect.plan.count!==null){
  const plan=effect.plan,{pool,targets}=attachedMovePool(p,opponent(g,actor),card,plan,action.type==='attack_turn'?g.turnNumber:null);
  const chosen=[];let covered=0;
  for(const c of [...pool].sort((a,b)=>b.moveUnits-a.moveUnits)){if(covered>=plan.count)break;chosen.push(c);covered+=c.moveUnits;}
  action.selections||={};action.selections.energy=chosen.map(id);
  if(!['self','ownActive'].includes(plan.target)){
   const target=targets.find(t=>!chosen.some(c=>c.containerId===id(t)));
   for(let i=0;i<(plan.multi?Math.min(plan.count,pool.length):1);i++)action.selections['moveTo'+i]=chosen.length>i&&target?[id(target)]:[];
  }
 }
 if(m==='TRAINER_SWITCH_OR_EX_V_BOOST'&&action.selections.mode[0]==='boost')action.selections.ownBench=[];
 if(m==='ATTACK_RETURN_DEFENDER_ENERGY'){
  const target=opponent(g,actor).active,plan=effect.plan,entries=(plan.stage!==undefined&&record(target)?.facts.stage!==plan.stage?[]:(target.energyCards||[])).map(c=>({c,units:selectedAttachmentUnits(target,c,plan)})).filter(x=>x.units>0).sort((a,b)=>b.units-a.units);
  const chosen=[];let supplied=0;
  for(const {c,units} of entries){if(supplied>=plan.count)break;chosen.push(id(c));supplied+=units;}
  action.selections||={};action.selections.energy=chosen;
 }
 if(m==='ATTACK_DISCARD_ENERGY_EFFECT'){
  const plan=effect.plan,entries=(card.energyCards||[]).map(c=>({c,units:selectedAttachmentUnits(card,c,plan)})).filter(x=>x.units>0).sort((a,b)=>b.units-a.units);
  const chosen=[];let supplied=0;
  for(const {c,units} of entries){if(supplied>=plan.count)break;chosen.push(id(c));supplied+=units;}
  action.selections||={};action.selections.energy=plan.optional&&supplied<plan.count?[]:chosen;
 }
 if(['ATTACK_DISCARD_MULTIPLE_SELF_ENERGY','ATTACK_RETURN_SELF_ENERGY'].includes(m)||m==='ATTACK_SPREAD_DAMAGE'&&Number.isInteger(effect.plan.discardAttached)){
  const entries=(card.energyCards||[]).map((energy,index)=>({
    energy,index,units:selectedAttachmentUnits(card,energy,effect.plan)
  })).filter(e=>e.units>0).sort((a,b)=>b.units-a.units||a.index-b.index);
  const chosen=[];let covered=0;
  for(const entry of entries){
   if(covered>=(m==='ATTACK_SPREAD_DAMAGE'?effect.plan.discardAttached:effect.plan.count))break;
   chosen.push(entry.energy);covered+=entry.units;
  }
  action.selections||={};
  action.selections.energy=chosen.map(id);
 }
 if(m==='ATTACK_RETURN_ENERGY_SPREAD'){
  const plan=effect.plan,other=opponent(g,actor);
  action.selections||={};
  if(plan.optional){
   const chosen=[];let supplied=0;
   for(const energy of [...(card.energyCards||[])].sort((a,b)=>selectedAttachmentUnits(card,b,plan)-selectedAttachmentUnits(card,a,plan))){
    if(supplied>=plan.count)break;
    const units=selectedAttachmentUnits(card,energy,plan);if(units>0){chosen.push(id(energy));supplied+=units;}
   }
   action.selections.energy=supplied>0&&other.bench.length?chosen:[];
   if(action.selections.energy.length)action.selections.returnMode=['return'];
   else action.selections.returnMode=['skip'];
   // Prefer a Bench target that can actually take the damage; a protected
   // target (e.g. Terastal rule) would silently waste the snipe.
   const snipeTarget=other.bench.find(c=>!benchDamagePrevention(g,actor,c,true))||other.bench[0];
   action.selections.returnTarget=action.selections.energy.length?[id(snipeTarget)]:[];
  }else action.selections.returnTarget=[id(other.active)];
 }
 if(m==='AKAMATSU'){
  // Choose the pair, the hand card and the attachment target by need, not
  // by deck order and the Active spot: attaching to a Pokemon whose
  // attacks are already payable (a zero-cost disruption Active, a ready
  // main attacker) wastes the Energy while a Bench line is still short.
  // General criteria only: attack-cost deficit, printed damage, lock
  // value, known evolutions in hand, deck evolution lines, self-KO role.
  const candidates=requests(g,actor,card,effect).find(r=>r.key==='cards').candidates;
  const byType=new Map();
  for(const c of candidates)if(!byType.has(c.energyType))byType.set(c.energyType,c);
  const deficit=(cost,units)=>{
   const typed=cost.filter(t=>t!=='無色'&&t!=='C'),assigned=Array(units.length).fill(-1);
   const place=(i,seen)=>units.some((u,j)=>{if(seen.has(j)||!u.includes(typed[i]))return false;seen.add(j);
    if(assigned[j]>=0&&!place(assigned[j],seen))return false;assigned[j]=i;return true;});
   let matched=0;for(let i=0;i<typed.length;i++)if(place(i,new Set()))matched++;
   return typed.length-matched+Math.max(0,cost.length-typed.length-(units.length-matched));
  };
  const attachScore=(target,type)=>{
   const units=energyUnits(target),after=[...units,[type]];
   const attacks=[...(record(target)?.attacks||[])];
   for(const h of p.hand)if(h.kind==='pokemon'&&h.evolvesFrom===(target.species||target.name))
    attacks.push(...(record(h)?.attacks||[]));
   let score=0,payable=false;
   for(const a of attacks){
    if(!Array.isArray(a.cost))continue;
    const before=deficit(a.cost,units),missing=deficit(a.cost,after);
    const damage=strategyDamageEstimate(a).damage||0;
    const lock=['ITEM_LOCK','ATTACK_SUPPORTER_LOCK','ATTACK_HAND_ACTION_LOCK','ATTACK_LOCK_UNTIL_SWITCH','RETREAT_LOCK_ATTACK'].includes(a.plan?.mechanic);
    if(before===0&&(damage>=80||lock))payable=true;
    if(missing<before)score=Math.max(score,(damage||(lock?68:20))*(missing===0?1:0.55)/(1+missing));
   }
   if(payable)score-=60;
   const bestDamage=Math.max(0,...attacks.map(a=>strategyDamageEstimate(a).damage||0));
   if(record(target)?.abilities?.some(a=>a.plan?.selfKnockout===true)&&bestDamage<80)score-=80;
   // A wall/support Pokemon whose attacks (including a known evolution
   // in hand) top out weak, with no lock and no evolution line in the
   // deck, should not absorb the searched Energy; keep it for the main
   // line or in hand. An Energy-gated Ability type is exempt.
   const hasLock=attacks.some(a=>['ITEM_LOCK','ATTACK_SUPPORTER_LOCK','ATTACK_HAND_ACTION_LOCK','ATTACK_LOCK_UNTIL_SWITCH','RETREAT_LOCK_ATTACK'].includes(a.plan?.mechanic));
   const abilityType=record(target)?.abilities?.some(a=>(a.plan?.type===type||a.plan?.mechanic==='ADRENA_BRAIN'&&type==='悪')
    &&!units.some(u=>u.includes(type)));
   const supportWall=record(target)?.abilities?.some(a=>/DRAW|SEARCH|ADRENA_BRAIN/.test(a.plan?.mechanic||''));
   // Conditional/scaling damage (damage-counter-proportional, Bench
   // snipes, count-scaled prints) makes a role a real attacker, not a
   // wall; charging a reserve on a knockout turn is preparation too.
   const conditional=attacks.some(a=>{const mechanic=a.plan?.mechanic||'';
    return /^BENCH_.*DAMAGE$/.test(mechanic)||/COUNTER_DAMAGE|COUNT_DAMAGE/.test(mechanic)
     ||String(a.damage??'').includes('×')||/数×\d+ダメージ/.test(a.text||'');});
   const foe=opponent(g,actor);
   const knockoutReady=target!==p.active&&p.active&&foe?.active
    &&(record(p.active)?.attacks||[]).some(a=>Array.isArray(a.cost)
     &&deficit(a.cost,energyUnits(p.active))===0
     &&(strategyDamageEstimate(a).damage||0)>=Math.max(0,(foe.active.hp||0)-(foe.active.damage||0)));
   if((bestDamage<80||supportWall&&bestDamage<120)&&!hasLock&&!abilityType&&!conditional&&!knockoutReady
    &&!(p.strategyDeckProfile?.evolutionLines?.[target.species||target.name]>0))score-=30;
   if(score>0&&(p.strategyDeckProfile?.evolutionLines?.[target.species||target.name]||0)>0)score+=12;
   if(score>0&&target===p.active)score+=4;
   const retreat=record(target)?.facts?.retreatCost;
   if(Number.isFinite(retreat)&&retreat>units.length&&after.length>=retreat)score+=8;
   return score;
  };
  const types=[...byType.keys()];
  let best=null;
  for(const attachType of types)for(const handType of types){
   if(handType===attachType)continue;
   for(const target of field(p)){
    const attach=attachScore(target,attachType);
    const score=attach
     +0.35*Math.max(0,...field(p).map(t=>attachScore(t,handType)));
    if(!best||score>best.score)best={score,attach,attachType,handType,target};
   }
  }
  if(best&&best.attach>0){
   const chosen=[byType.get(best.handType),byType.get(best.attachType)];
   action.selections.cards=chosen.map(id);action.selections.toHand=[id(chosen[0])];
   action.selections.attachTo=[id(best.target)];
  }else{
   // Every attachment target is a wall/self-KO role: take one Energy
   // to hand only (the card allows up to two) instead of wasting one.
   const handType=best?best.handType:types[0];
   const chosen=handType?[byType.get(handType)]:[];
   action.selections.cards=chosen.map(id);action.selections.toHand=chosen.map(id);action.selections.attachTo=[];
  }
 }
 if(m==='HILDA'&&actor!=='ai'){const candidates=requests(g,actor,card,effect).find(r=>r.key==='cards').candidates;action.selections.cards=[candidates.find(c=>c.kind==='pokemon'&&!record(c).facts.basic),candidates.find(c=>c.kind==='energy')].filter(Boolean).map(id);}
 if(m==='BROCK'){const candidates=requests(g,actor,card,effect).find(r=>r.key==='cards').candidates,basics=candidates.filter(c=>record(c).facts.basic).slice(0,2);action.selections.cards=basics.length?basics.map(id):candidates.slice(0,1).map(id);}
 if(m==='ENERGY_SWITCH'){
  const source=field(p).find(c=>(c.energyCards||[]).some(e=>id(e)===action.selections.energy[0]));action.selections.attachTo=field(p).filter(c=>c!==source).slice(0,1).map(id);
 }
 return action;
}
function blockers(g,actor){
 const automatic=unconnectedAutomatic(g);if(automatic)return [automatic];
 const p=player(g,actor),out=[];
 for(const c of [...field(p),...p.hand]){
  const r=record(c);if(!r){out.push(blocked(c,{name:'参照情報'},'MISSING_PRINT_REFERENCE'));continue;}
  if(p.hand.includes(c)&&c.kind!=='pokemon'&&!connected(r.mainPlan))out.push(blocked(c,{name:r.name}));
  if(c===p.active)for(const a of r.attacks)if(!connected(a.plan)&&pays(c,a.cost))out.push(blocked(c,a));
 }
 return out;
}
function validateGame(g){
 const repeat=g.referenceRepeatAttack;
 if(repeat){
  const source=player(g,g.turnPlayer).active;
  assert(g.status==='active'&&repeat.turn===g.turnNumber&&repeat.actor===g.turnPlayer&&['resolving','ready'].includes(repeat.phase),'INVALID_REPEAT_ATTACK_STATE');
  if(repeat.phase==='ready')assert(!g.attackUsed&&id(source)===repeat.sourceId&&repeatAttackAbility(g,source,{enabled:true})&&g.history.some(h=>h.type==='attack'&&h.turnNumber===repeat.turn&&h.player===repeat.actor&&h.details?.attackerInstanceId===repeat.sourceId),'INVALID_REPEAT_ATTACK_SOURCE');
 }

 if(g.referenceEffectValidation&&g.referenceRngState!==undefined)assert(Number.isInteger(g.referenceRngState)&&g.referenceRngState>=0&&g.referenceRngState<=0xffffffff,'INVALID_REFERENCE_RNG_STATE');
 const cards=g.players.flatMap(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.discard,...(p.prizeCards||[])].filter(Boolean));
 if(g.stadium)cards.push(g.stadium);
 if(g.referenceStadiumPair)cards.push(g.referenceStadiumPair);
 if(g.referenceLateCopyWindow)cards.push(...g.referenceLateCopyWindow.cards);
 if(record(g.stadium)?.mainPlan?.paired||g.referenceStadiumPair)
  assert(g.referenceEffectValidation&&g.players.some(p=>p.id===g.stadiumOwner)&&pairedStadiumCards(g.stadium,g.referenceStadiumPair),'INVALID_COMBINED_STADIUM_STATE');
 const nested=cards.flatMap(c=>[c,...(c.evolutionCards||[]),...(c.energyCards||[]),...(c.tools||[])]);
 if(!g.referenceEffectValidation){assert(!nested.some(c=>c.validationReference),'REFERENCE_MODE_REQUIRED');return;}
 assert(g.referenceEffectValidation.adoptedPrints===0,'REFERENCE_ADOPTION_FORBIDDEN');
 for(const p of g.players){
  validateFaceUpPrizes(g,p);
  if(p.referenceHandActionLocks!==undefined){
   assert(p.referenceHandActionLocks&&typeof p.referenceHandActionLocks==='object'&&!Array.isArray(p.referenceHandActionLocks),'INVALID_HAND_ACTION_LOCK_STATE');
   for(const [key,turn] of Object.entries(p.referenceHandActionLocks)){
    assert(['attack','evolve','stadium','specialEnergy'].includes(key)&&Number.isSafeInteger(turn)&&turn>=g.turnNumber&&turn<=g.turnNumber+2,'INVALID_HAND_ACTION_LOCK_STATE');
    assert(g.history.some(h=>h.details?.mechanic==='ATTACK_HAND_ACTION_LOCK'&&h.details.key===key&&h.details.targetPlayerId===p.id&&h.details.turn===turn),'INVALID_HAND_ACTION_LOCK_SOURCE');
   }
  }
  for(const mon of field(p))if(mon.referenceHandEnergyLockTurn!==undefined){
   const turn=mon.referenceHandEnergyLockTurn;
   assert(Number.isSafeInteger(turn)&&turn>=g.turnNumber&&turn<=g.turnNumber+1&&g.history.some(h=>h.details?.mechanic==='ATTACK_HAND_ACTION_LOCK'&&h.details.mode==='targetEnergy'&&h.details.targetInstanceId===id(mon)&&h.details.turn===turn),'INVALID_HAND_ENERGY_LOCK_STATE');
  }
 }
 const choice=g.pendingReferenceChoice;
 if(choice?.kind==='ATTACK_DEFERRED_COPY_CHOICE')lateCopyValidateChoice(g,choice);
 if(choice?.kind==='ROTOM_EXCESS_TOOL'){
  const target=find(g,choice.targetInstanceId);
  assert(target?.player.id===choice.playerId&&target.card.tools.length>toolCapacity(g,target.card)&&JSON.stringify(choice.options)===JSON.stringify(target.card.tools.map(id)),'INVALID_ROTOM_TOOL_CHOICE');
 }

 if(g.referenceLateCopyWindow){const w=g.referenceLateCopyWindow,proof=g.history.findLast(h=>h.player===w.actor&&h.turnNumber===w.turn&&h.details?.mechanic==='ATTACK_DEFERRED_COPY'&&h.details.command==='REVEAL'&&h.details.scope==='opponentTop10');assert(w.turn===g.turnNumber&&w.actor===g.referenceAttackTurnPending&&w.ownerId===opponent(g,w.actor).id&&w.cards.length<=10&&new Set(w.cards.map(id)).size===w.cards.length&&JSON.stringify(proof?.details.cardIds)===JSON.stringify(w.cards.map(id)),'INVALID_COPY_WINDOW');}
 if(g.referenceLateCopyResolved){const x=g.referenceLateCopyResolved,proof=g.history.findLast(h=>h.player===x.actor&&h.turnNumber===x.turn&&h.details?.mechanic==='ATTACK_DEFERRED_COPY'&&h.details.command==='ADD_STATE');assert(x.turn===g.turnNumber&&x.actor===g.referenceAttackTurnPending&&proof?.details.sourceId===x.sourceId&&proof.details.sourceOfficialCardId===x.sourceOfficialCardId&&proof.details.sourceEffectId===x.sourceEffectId,'INVALID_COPY_RESOLVED_STATE');}
 const gate=g.referenceTrainerCoinGate;
 if(gate){
  const proof=g.history.findLast(h=>h.turnNumber===gate.turn-1&&h.player===gate.actor&&h.details?.mechanic==='ATTACK_TRAINER_COIN_GATE'&&h.details.command==='ADD_STATE'&&h.details.sourceId===gate.sourceId&&h.details.effectId===gate.effectId);
  assert(g.players.some(p=>p.id===gate.actor)&&opponent(g,gate.actor).id===gate.target&&Number.isInteger(gate.turn)&&gate.turn>=g.turnNumber&&gate.turn<=g.turnNumber+1&&proof?.details.targetPlayer===gate.target&&proof.details.turn===gate.turn,'INVALID_TRAINER_COIN_GATE');
 }
 if(choice?.kind==='ATTACK_TRAINER_COIN_CHOICE'){
  const cards=trainerCoinPairIds(g,choice.playerId,choice.base),proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===choice.playerId&&h.details?.mechanic==='ATTACK_TRAINER_COIN_GATE'&&h.details.command==='COIN_FLIP');
  assert(choice.playerId===g.turnPlayer&&trainerCoinActive(g,choice.playerId)&&choice.turn===g.turnNumber&&proof?.details.heads===true&&proof.details.trainerType===choice.base.type&&JSON.stringify(proof.details.cardIds)===JSON.stringify(cards)&&JSON.stringify(choice)===JSON.stringify(trainerCoinChoice(g,choice.playerId,choice.base)),'INVALID_TRAINER_COIN_CHOICE');
 }
 if(g.referenceHandResetAfterPrize){const h=g.referenceHandResetAfterPrize;assert(h.actor===g.turnPlayer&&h.turn===g.turnNumber&&(g.pendingPrizeSelection?.playerId===h.actor||g.pendingPrizeSelectionQueue?.some(q=>q.playerId===h.actor))&&g.referenceAttackTurnPending===h.actor,'INVALID_HAND_RESET_AFTER_PRIZE_STATE');}
 for(const {card} of inPlay(g))if(card.statusConditionInfo?.referenceConfusionCounters!==undefined)assert(g.players.some(p=>p.active===card)&&card.statusCondition==='CONFUSED'&&card.statusConditionInfo.referenceConfusionCounters===8,'INVALID_MODIFIED_CONFUSION_STATE');
 if(choice?.kind==='COIN_POST_SELECTION'){
  const {p,source,effect}=postCoinSource(g,choice);
  assert(source&&effect&&choice.turn===g.turnNumber&&choice.playerId===g.turnPlayer,'INVALID_COIN_POST_SOURCE');
  assert(effect.plan.ability?used(p,source,effect):g.referenceAttackTurnPending===p.id&&p.active===source,'INVALID_COIN_POST_DECLARATION');
  const history=g.history.filter(h=>h.player===p.id&&h.turnNumber===g.turnNumber&&h.details?.mechanic===choice.kind&&h.details.sourceId===choice.sourceId&&h.details.effectId===choice.effectId&&!h.details.reference);
  const receipt=history.findLastIndex(h=>h.details.command==='ADD_STATE'&&Number.isInteger(h.details.heads));
  assert(receipt>=0,'INVALID_COIN_POST_RECEIPT');
  const rolls=history.slice(0,receipt).filter(h=>h.details.command==='COIN_FLIP').map(h=>h.details.heads);
  const spec=effect.plan.untilTails?{untilTails:true}:{count:postCoinCount(p,effect.plan)};
  const group=spec.untilTails?rolls.slice(-(choice.heads+1)):rolls.slice(-spec.count);
  assert(validRetryGroup(group,spec)&&group.filter(v=>v!==Boolean(effect.plan.tails)).length===choice.heads,'INVALID_COIN_POST_ROLLS');
  const picked=history.slice(receipt+1).filter(h=>h.details.command==='ADD_STATE').map(h=>h.details.picked);
  let prior=[];
  for(const value of picked){const candidate=postCoinChoice(g,p.id,source,effect,choice.heads,prior);assert(value!==null&&candidate?.options.includes(value),'INVALID_COIN_POST_PICK');prior.push(value);}
  assert(new Set(picked).size===picked.length&&JSON.stringify(choice)===JSON.stringify(postCoinChoice(g,p.id,source,effect,choice.heads,picked)),'INVALID_COIN_POST_SELECTION');
 }
 if(choice?.kind==='ABILITY_COIN_ROUTE_ENERGY'){
  const owner=player(g,choice.playerId),source=find(g,choice.sourceInstanceId),target=opponent(g,choice.playerId).active;
  const effect=source&&record(source.card).abilities.find(a=>a.effectId===choice.effectId);
  const usedIndex=g.history.findLastIndex(h=>h.type==='ability_used'&&h.player===choice.playerId&&h.turnNumber===g.turnNumber&&h.details?.effectId===choice.effectId);
  const flip=usedIndex>0?g.history.slice(0,usedIndex).findLast(h=>h.player===choice.playerId&&h.turnNumber===g.turnNumber&&h.details?.command==='COIN_FLIP'&&h.details.sourceInstanceId===choice.sourceInstanceId&&h.details.effectId===choice.effectId):null;
  assert(choice.playerId===g.turnPlayer&&source?.player===owner&&effect?.plan?.mechanic===choice.kind&&used(owner,source.card,effect)&&target?.energyCards.length&&flip?.player===choice.playerId&&flip.turnNumber===g.turnNumber&&flip.details?.command==='COIN_FLIP'&&flip.details.heads===true&&JSON.stringify(choice)===JSON.stringify(abilityCoinEnergyChoice(owner.id,source.card,effect,target)),'INVALID_ABILITY_COIN_ENERGY_STATE');
 }
 if(choice?.kind==='ABILITY_COIN_FORCE_SWITCH'){
  const owner=player(g,choice.playerId),source=find(g,choice.sourceInstanceId),effect=source&&(choice.attackCoin?record(source.card).attacks:record(source.card).abilities).find(a=>a.effectId===choice.effectId),options=opponent(g,choice.playerId).bench.map(id);
  const attack=g.history.findLast(h=>h.type==='attack'&&h.player===owner.id&&h.turnNumber===g.turnNumber&&h.details?.effectId===choice.effectId&&h.details?.attackerInstanceId===choice.sourceInstanceId);
  const flip=attack&&g.history.slice(0,g.history.lastIndexOf(attack)).findLast(h=>h.player===owner.id&&h.turnNumber===g.turnNumber&&h.details?.command==='COIN_FLIP'&&h.details.effectId===choice.effectId&&h.details.sourceInstanceId===choice.sourceInstanceId);
  assert(choice.playerId===g.turnPlayer&&source?.player===owner&&effect?.plan?.mechanic==='ABILITY_COIN_FORCE_SWITCH'&&(choice.attackCoin?effect.plan.attackCoin&&source.card===owner.active&&g.referenceAttackTurnPending===owner.id&&flip?.details.heads===true:used(owner,source.card,effect))&&options.length>0&&JSON.stringify(choice.options)===JSON.stringify(options),'INVALID_COIN_SWITCH_STATE');
 }
 if(g.referenceZeroOwner)assert(g.players.some(p=>p.id===g.referenceZeroOwner),'INVALID_ZERO_OWNER');
 if(zeroOverflow(g).length)assert(g.referenceZeroOwner&&(choice||g.pendingPrizeSelection||g.status==='finished')&&zeroOverflow(g).every(p=>p.bench.length<=8),'INVALID_ZERO_OVERFLOW');
 if(choice?.kind==='ZERO_BENCH_DISCARD'){
  const p=zeroDiscardOwner(g);assert(p?.id===choice.playerId&&JSON.stringify(choice.options)===JSON.stringify(p.bench.map(id)),'INVALID_ZERO_CHOICE');
 }
 if(g.referenceCheckupTurn!==undefined)assert(g.referenceCheckupTurn===g.turnNumber&&g.referenceAttackTurnPending===g.turnPlayer,'INVALID_CHECKUP_RESUME');
 if(choice?.kind==='TOOL_RETRY_BADGE')assert(retryChoiceContext(g,choice),'INVALID_RETRY_BADGE_STATE');
 if(choice?.kind==='SWITCH'&&(choice.attackEffectId!==undefined||g.referenceAttackTurnPending!==undefined)){
  const attacker=player(g,g.turnPlayer),target=opponent(g,g.turnPlayer);
  const declared=g.history.findLast(h=>h.type==='attack'&&h.turnNumber===g.turnNumber&&h.player===attacker.id);
  const ordered=choice.attackSwitchAfter===true;
  const source=ordered?field(attacker).find(c=>id(c)===declared?.details?.attackerInstanceId):attacker.active;
  const effect=record(source)?.attacks.find(a=>a.effectId===choice.attackEffectId);
  const ownSwitch=declared&&g.history.slice(0,g.history.lastIndexOf(declared)).findLast(h=>h.player===attacker.id&&h.turnNumber===g.turnNumber&&h.details?.command==='SWITCH'&&!h.details.reference&&h.details.activeInstanceId);
  const validPlan=ordered?effect?.plan?.mechanic==='SWITCH_SELF_ATTACK'&&effect.plan.opponentChoosesAfter===true&&(source===attacker.active?attacker.bench.length===0:attacker.bench.includes(source)&&ownSwitch?.details.activeInstanceId===id(attacker.active)):choice.attackSwitchAfter===undefined&&(choice.attackSwitchDamage===undefined?effect?.plan?.mechanic==='REPELLENT':effect?.plan?.mechanic==='ATTACK_OPPONENT_SWITCH_DAMAGE'&&choice.attackSwitchDamage===effect.plan.amount);
  const options=target.bench.map(id);
  assert(g.attackUsed&&g.referenceAttackTurnPending===attacker.id&&choice.playerId===target.id&&
    validPlan&&declared?.details?.effectId===effect.effectId&&
    declared.details.attackerInstanceId===id(source)&&target.active&&
    options.length>0&&JSON.stringify(options)===JSON.stringify(choice.options),'INVALID_ATTACK_SWITCH_STATE');
 }

 if(choice?.kind==='TOOL_END_TURN_ENERGY'){
  const ctx=endTurnEnergyContext(g,choice.playerId);
  assert(ctx&&ctx.options.length>0&&choice.playerId===g.turnPlayer&&g.referenceAttackTurnPending===g.turnPlayer&&choice.turn===g.turnNumber&&choice.holderId===id(ctx.holder)&&choice.attachmentId===id(ctx.attached)&&choice.sourceOfficialCardId===record(ctx.attached).officialCardId&&JSON.stringify(choice.options)===JSON.stringify([...ctx.options,null]),'INVALID_END_TURN_ENERGY_STATE');
 }
 if(['PASSIVE_TEAM_KO_ENERGY_RETURN','PASSIVE_HIT_NAMED_BENCH'].includes(choice?.kind)){
  const x=finalHitContext(g,choice);assert(x&&JSON.stringify(choice.options)===JSON.stringify(finalHitOptions(g,choice)),'INVALID_FINAL_HIT_CHOICE');
  if(choice.kind==='PASSIVE_HIT_NAMED_BENCH')assert(Array.isArray(choice.picked)&&choice.picked.length<x.plan.limit&&new Set(choice.picked).size===choice.picked.length,'INVALID_FINAL_HIT_SEARCH_COUNT');
 }
 if(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(choice?.kind)){
 const x=postHitEnergyContext(g,choice);assert(x&&JSON.stringify(choice.options)===JSON.stringify(postHitEnergyOptions(g,choice))&&choice.options.some(o=>o.energyId!==null),'INVALID_POST_HIT_ENERGY_CHOICE');
 if(choice.kind==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE'){
  const moved=g.history.filter(h=>h.turnNumber===g.turnNumber&&h.player===choice.playerId&&h.details?.command==='MOVE_ENERGY'&&h.details.mechanic===choice.kind&&h.details.effectId===choice.effectId&&h.details.holderId===choice.holderId&&h.details.attackerId===choice.attackerId);
  assert(Number.isInteger(choice.moved)&&choice.moved===moved.length&&choice.moved>=0&&choice.moved<x.plan.limit&&(!choice.moved?choice.benchInstanceId===null:moved.every(h=>h.details.targetInstanceId===choice.benchInstanceId)),'INVALID_POST_HIT_ROUTE_COUNT');
 }
}
 if(choice?.kind==='TOOL_HEAVY_BATON'){
  const options=heavyBatonOptions(g,choice);
  assert(g.referenceAttackTurnPending===g.turnPlayer&&choice.playerId!==g.turnPlayer&&Number.isInteger(choice.moved)&&choice.moved>=0&&choice.moved<choice.limit&&options.length>0&&JSON.stringify(choice.options)===JSON.stringify(options),'INVALID_HEAVY_BATON_STATE');
 }
 if(choice?.kind==='ABILITY_KO_MILL'){
  const holder=find(g,choice.holderId),effect=holder&&enabledAbilities(g,holder.card).find(a=>a.effectId===choice.effectId&&a.plan.mechanic==='ABILITY_EVOLVE_OR_KO_MILL');
  assert(effect&&holder.player.id===choice.playerId&&holder.player.active===holder.card&&holder.card.damage>=holder.card.hp&&g.referenceAttackTurnPending===g.turnPlayer&&choice.playerId!==g.turnPlayer&&JSON.stringify(choice.options)===JSON.stringify(['use','skip']),'INVALID_KO_MILL_CHOICE');
 }
 if(choice?.kind==='TOOL_KO_SEARCH'){
  const owner=player(g,choice.playerId),plan=toolKoSearchPlan(g,choice),selected=choice.selectedIds;
  assert(plan&&g.referenceAttackTurnPending===g.turnPlayer&&choice.playerId!==g.turnPlayer&&choice.min===plan.min&&choice.limit===plan.limit&&Array.isArray(selected)&&selected.length<choice.limit&&selected.length<owner.deck.length&&new Set(selected).size===selected.length&&selected.every(x=>owner.deck.some(c=>id(c)===x))&&JSON.stringify(choice.options)===JSON.stringify(toolKoSearchOptions(owner,choice)),'INVALID_TOOL_KO_SEARCH_STATE');
 }
 if(choice?.kind==='TRAINER_COIN_ENERGY'){
  const owner=player(g,choice.playerId),source=owner.discard.find(c=>id(c)===choice.sourceId);
  const flips=g.history.filter(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.command==='COIN_FLIP'&&typeof e.details.heads==='boolean'&&!e.details.reference).slice(-2);
  assert(choice.playerId===g.turnPlayer&&record(source)?.mainPlan?.mechanic==='TRAINER_COIN_ENERGY'&&flips.length===2&&flips.every(e=>e.details.heads)&&JSON.stringify(choice)===JSON.stringify(coinEnergyChoice(owner,choice.sourceId,choice.energyId)),'INVALID_COIN_ENERGY_STATE');
 }
 if(choice?.kind==='ABILITY_DRAW_OPTIONAL_BOTTOM'){
  const owner=player(g,choice.playerId),source=find(g,choice.sourceId),effect=source&&record(source.card).abilities.find(a=>a.effectId===choice.effectId);
  assert(choice.playerId===g.turnPlayer&&source?.player===owner&&effect?.plan?.mechanic===choice.kind&&used(owner,source.card,effect)&&JSON.stringify(choice.options)===JSON.stringify([...owner.hand.map(id),null]),'INVALID_DRAW_BOTTOM_CHOICE');
 }
 if(choice?.kind==='TRAINER_HAND_TRIM'){
  if(choice.effectId){
   assert(g.referenceAttackTurnPending===choice.sourceActor&&g.history.some(h=>h.type==='attack'&&h.turnNumber===g.turnNumber&&h.player===choice.sourceActor&&h.details?.effectId===choice.effectId&&h.details.attackerInstanceId===choice.sourceId)&&JSON.stringify(choice)===JSON.stringify(attackHandTrimChoice(g,choice.sourceActor,choice.sourceId,choice.effectId)),'INVALID_ATTACK_HAND_TRIM_STATE');
  }else{
  const owner=player(g,choice.sourceActor),source=owner.discard.find(c=>id(c)===choice.sourceId),plan=record(source)?.mainPlan;
  assert(choice.sourceActor===g.turnPlayer&&plan?.mechanic==='TRAINER_HAND_TRIM'&&JSON.stringify(choice)===JSON.stringify(handTrimChoice(g,choice.sourceActor,choice.sourceId,plan)),'INVALID_TRAINER_HAND_TRIM_STATE');
  }
 }
 if(choice?.kind==='ATTACK_BOTH_HAND_ENERGY'){
  const a=choice.sourceActor,p=player(g,a),source=p.active,plan=record(source)?.attacks.find(x=>x.effectId===choice.effectId)?.plan,proof=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===a&&h.type==='attack'&&h.details.effectId===choice.effectId&&h.details.attackerInstanceId===choice.sourceId);
  const owner=player(g,choice.playerId),completed=g.history.some(h=>h.turnNumber===g.turnNumber&&h.player===a&&h.details?.mechanic===choice.kind&&h.details.sourceId===choice.sourceId&&h.details.completedPlayer===opponent(g,a).id);
  assert(g.referenceAttackTurnPending===a&&g.turnPlayer===a&&id(source)===choice.sourceId&&plan?.mechanic===choice.kind&&proof&&completed===(choice.playerId===a)&&choice.picked.length<3&&new Set(choice.picked.map(x=>x[0])).size===choice.picked.length&&choice.picked.every(([e,t])=>owner.hand.some(c=>id(c)===e&&basicEnergy(c))&&field(owner).some(c=>id(c)===t))&&JSON.stringify(choice)===JSON.stringify(bothHandEnergyChoice(g,a,choice.sourceId,choice.effectId,choice.playerId,choice.picked)),'INVALID_BOTH_HAND_ENERGY');
 }
 if(choice?.kind==='ATTACK_COIN_SELF_SWAP'){
  const p=player(g,choice.playerId),plan=record(p.active)?.attacks.find(x=>x.effectId===choice.effectId)?.plan,flip=g.history.findLast(h=>h.turnNumber===g.turnNumber&&h.player===p.id&&h.details?.mechanic===choice.kind&&h.details.command==='COIN_FLIP'&&h.details.sourceId===choice.sourceId&&h.details.effectId===choice.effectId);
  assert(g.referenceAttackTurnPending===p.id&&g.turnPlayer===p.id&&id(p.active)===choice.sourceId&&plan?.mechanic===choice.kind&&flip?.details.heads===true&&JSON.stringify(choice)===JSON.stringify(selfSwapChoice(g,p.id,p.active,choice.effectId)),'INVALID_COIN_SELF_SWAP');
 }
 if(choice?.kind==='ATTACK_PRIVATE_DECK_CHOICE'){
  const owner=player(g,choice.ownerId),sourceOwner=player(g,choice.playerId),attack=g.history.findLast(h=>h.type==='attack'&&h.player===choice.playerId&&h.turnNumber===g.turnNumber);
  assert(g.referenceAttackTurnPending===choice.playerId&&choice.playerId===g.turnPlayer&&attack?.details.effectId===choice.effectId&&attack.details.attackerInstanceId===choice.sourceId&&Array.isArray(choice.picked)&&new Set(choice.picked).size===choice.picked.length,'INVALID_PRIVATE_DECK_CHOICE');
  const source=choice.mode==='order'?sourceOwner.active:[...sourceOwner.deck,...sourceOwner.hand].find(c=>id(c)===choice.sourceId),plan=record(source)?.attacks.find(a=>a.effectId===choice.effectId)?.plan;
  if(choice.mode==='order'){
   const window=owner.deck.slice(0,plan?.count||0);
   assert(plan?.mechanic==='ATTACK_CHOSEN_DECK_ORDER'&&JSON.stringify(choice.window)===JSON.stringify(window.map(id))&&choice.picked.every(x=>choice.window.includes(x))&&JSON.stringify(choice.options)===JSON.stringify(choice.window.filter(x=>!choice.picked.includes(x)))&&JSON.stringify(choice.revealed)===JSON.stringify(window.map(c=>({id:id(c),name:record(c).name,officialCardId:record(c).officialCardId})))&&choice.options.length>0,'INVALID_PRIVATE_DECK_ORDER');
  }else{
   assert(choice.mode==='search'&&owner===sourceOwner&&choice.limit===3&&choice.picked.length<3&&choice.picked.every(x=>owner.hand.some(c=>id(c)===x))&&JSON.stringify(choice.options)===JSON.stringify([...owner.deck.map(id),null])&&Boolean(choice.promote)===(!owner.active&&owner.bench.length>1),'INVALID_PRIVATE_DECK_SEARCH');
  }
 }
 if(choice?.kind==='ABILITY_COIN_CHOOSE_STATUS'){
  const owner=player(g,choice.playerId),source=find(g,choice.sourceId),effect=source&&record(source.card).abilities.find(a=>a.effectId===choice.effectId);
  const flip=g.history.findLast(h=>h.player===choice.playerId&&h.turnNumber===g.turnNumber&&h.details?.command==='COIN_FLIP'&&h.details?.mechanic===choice.kind&&h.details?.sourceInstanceId===choice.sourceId&&h.details?.effectId===choice.effectId);
  assert(choice.playerId===g.turnPlayer&&source?.player===owner&&effect?.plan?.mechanic===choice.kind&&used(owner,source.card,effect)&&id(opponent(g,choice.playerId).active)===choice.targetId&&flip?.details.heads===true&&JSON.stringify(choice.options)===JSON.stringify(['POISONED','BURNED','CONFUSED']),'INVALID_ABILITY_COIN_STATUS_STATE');
 }
 if(choice?.kind==='ATTACK_COIN_STATUS_CHOICE'){
  const owner=player(g,choice.playerId),other=opponent(g,choice.playerId),source=owner.active,attack=g.history.findLast(h=>h.type==='attack'&&h.player===owner.id&&h.turnNumber===g.turnNumber),plan=record(source)?.attacks.find(a=>a.effectId===choice.effectId)?.plan;
  const flip=g.history.slice(0,g.history.lastIndexOf(attack)).findLast(h=>h.player===owner.id&&h.turnNumber===g.turnNumber&&h.details?.command==='COIN_FLIP'&&typeof h.details.heads==='boolean');
  assert(g.referenceAttackTurnPending===owner.id&&id(source)===choice.sourceId&&id(other.active)===choice.targetId&&plan?.mechanic===choice.kind&&attack?.details.effectId===choice.effectId&&flip?.details.heads===true&&JSON.stringify(choice.options)===JSON.stringify(specialConditionOrder),'INVALID_ATTACK_COIN_STATUS_STATE');
 }
 if(choice?.kind==='TRAINER_COIN_COUNTER'){
  const owner=player(g,choice.playerId),source=owner.discard.find(c=>id(c)===choice.sourceId);
  const flip=g.history.findLast(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.command==='COIN_FLIP'&&typeof e.details.heads==='boolean'&&!e.details.reference);
  const targets=field(opponent(g,choice.playerId)).map(id);
  assert(choice.playerId===g.turnPlayer&&record(source)?.mainPlan?.mechanic==='TRAINER_COIN_COUNTER'&&flip?.details.heads===true&&targets.length&&JSON.stringify(choice.options)===JSON.stringify(targets),'INVALID_TRAINER_COIN_COUNTER_STATE');
 }
 if(['ATTACK_COIN_BENCH_RETURN','ATTACK_COIN_BENCH_KNOCKOUT'].includes(choice?.kind)){
  const owner=player(g,choice.playerId),source=owner.active,other=opponent(g,choice.playerId);
  const attack=g.history.findLast(h=>h.type==='attack'&&h.player===owner.id&&h.turnNumber===g.turnNumber);
  const plan=record(source)?.attacks.find(a=>a.effectId===choice.effectId)?.plan;
  const rolls=g.history.slice(0,g.history.lastIndexOf(attack)).filter(h=>h.player===owner.id&&h.turnNumber===g.turnNumber&&h.details?.command==='COIN_FLIP'&&typeof h.details.heads==='boolean');
  const knockout=choice.kind==='ATTACK_COIN_BENCH_KNOCKOUT';
  const all=choice.allTargets===true;
  const validPlan=knockout?plan?.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&plan.mode===(all?'coinAllChoice':'coinBasic'):plan?.mechanic==='ATTACK_BENCH_STACK_RETURN'&&plan.coin&&Boolean(plan.allTargets)===all;
  const targets=knockout?(all?field(other):basicBenchKnockoutTargets(other)):(all?field(other):other.bench);
  assert(validPlan&&attack?.details?.effectId===choice.effectId&&id(source)===choice.sourceId&&choice.playerId===g.turnPlayer&&g.referenceAttackTurnPending===choice.playerId&&(all&&knockout?rolls.length>=plan.flips&&rolls.slice(-plan.flips).every(r=>r.details.heads===true):rolls.at(-1)?.details.heads===!knockout)&&targets.length>0&&JSON.stringify(choice.options)===JSON.stringify(targets.map(id)),'INVALID_COIN_BENCH_CHOICE_STATE');
 }
 if(choice?.kind==='TRAINER_OPPONENT_TOP_BENCH'){
  const history=g.history.filter(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.mechanic===choice.kind&&e.details.sourceId===choice.sourceId);
  const reveal=history.findLast(e=>e.details.command==='REVEAL')?.details.cards,picked=history.filter(e=>e.details.command==='ADD_STATE').map(e=>e.details.picked);
  if(choice.effectId)assert(g.referenceAttackTurnPending===choice.playerId&&g.history.some(h=>h.type==='attack'&&h.player===choice.playerId&&h.turnNumber===g.turnNumber&&h.details?.effectId===choice.effectId&&h.details.attackerInstanceId===choice.sourceId),'INVALID_ATTACK_OPPONENT_TOP_BENCH_SOURCE');
  assert(choice.playerId===g.turnPlayer&&choice.options.length>1&&JSON.stringify(reveal)===JSON.stringify(choice.revealed)&&JSON.stringify(picked)===JSON.stringify(choice.picked)&&JSON.stringify(choice)===JSON.stringify(opponentTopBenchChoice(g,choice.playerId,choice.sourceId,picked,choice.effectId)),'INVALID_OPPONENT_TOP_BENCH_STATE');
 }
 if(choice?.kind==='TRAINER_PRIZE_HAND_SWAP'){
  const receipt=g.history.findLast(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.mechanic===choice.kind&&e.details.sourceId===choice.sourceId&&e.details.command==='ADD_STATE'&&!e.details.reference);
  assert(receipt?.details.prizeSlot===choice.prizeSlot&&receipt.details.handId===choice.handId&&JSON.stringify(choice)===JSON.stringify(prizeSwapChoice(g,choice.playerId,choice.sourceId,choice.prizeSlot,choice.handId)),'INVALID_PRIZE_SWAP_STATE');
 }
 if(choice?.kind==='TRAINER_PRIZE_AGREEMENT'){
  const receipt=g.history.findLast(e=>e.turnNumber===g.turnNumber&&e.player===choice.sourceActor&&e.details?.mechanic===choice.kind&&e.details.sourceId===choice.sourceId&&e.details.stage);
  assert(receipt?.details.stage===choice.stage&&(receipt.details.firstSlot??null)===choice.firstSlot&&JSON.stringify(choice)===JSON.stringify(agreementChoice(g,choice.sourceActor,choice.sourceId,choice.stage,choice.firstSlot)),'INVALID_PRIZE_AGREEMENT_STATE');
 }
 if(choice?.kind==='TRAINER_HP_QUIZ'){
  const owner=player(g,choice.sourceActor),receipt=g.history.findLast(e=>e.turnNumber===g.turnNumber&&e.player===choice.sourceActor&&e.details?.mechanic==='TRAINER_HP_QUIZ'&&e.details?.command==='ADD_STATE'&&e.details?.sourceId===choice.sourceId);
  assert(choice.sourceActor===g.turnPlayer&&owner.turnLimits?.supporterUsed&&receipt?.details.quizCardId===choice.quizCardId&&JSON.stringify(choice)===JSON.stringify(hpQuizChoice(g,choice.sourceActor,choice.sourceId,choice.quizCardId)),'INVALID_HP_QUIZ_STATE');
 }
 if(choice?.kind==='DECK_POKEMON_SEARCH'){
  const owner=player(g,choice.playerId);
  if(choice.exchange){
   const source=owner.discard.find(c=>id(c)===choice.sourceId),plan=record(source)?.mainPlan;
   const history=g.history.filter(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.mechanic==='TRAINER_POKEMON_EXCHANGE'&&e.details.sourceId===choice.sourceId);
   const returned=history.find(e=>e.details.command==='RETURN_TO_DECK')?.details.returned,picked=history.filter(e=>e.details.command==='ADD_TO_HAND').map(e=>e.details.picked);
   assert(plan?.mechanic==='TRAINER_POKEMON_EXCHANGE'&&Array.isArray(returned)&&returned.length>0&&returned.length<=plan.limit&&new Set(returned).size===returned.length&&new Set(picked).size===picked.length&&picked.every(ident=>owner.hand.some(c=>id(c)===ident&&c.kind==='pokemon'))&&JSON.stringify(choice)===JSON.stringify(pokemonExchangeChoice(owner,choice.sourceId,returned,picked)),'INVALID_POKEMON_EXCHANGE_STATE');
  }
  if(choice.rocketCoin){
   const source=owner.discard.find(c=>id(c)===choice.sourceId);
   const flip=g.history.findLast(e=>e.turnNumber===g.turnNumber&&e.player===choice.playerId&&e.details?.command==='COIN_FLIP'&&typeof e.details.heads==='boolean'&&!e.details.reference);
   assert(!choice.searchMode&&record(source)?.mainPlan?.rocketCoin===true&&typeof choice.heads==='boolean'&&flip?.details.heads===choice.heads,'INVALID_ROCKET_COIN_SEARCH_STATE');
  }
  const options=choice.searchMode?coinDeckOptions(owner,choice):owner.deck.filter(card=>coinPokemonCandidate(card,choice)).map(id);
  if(choice.searchMode){
   const source=owner.active,attackEvent=g.history.findLast(h=>h.type==='attack'&&h.player===owner.id&&h.turnNumber===g.turnNumber);
   const attack=record(source)?.attacks.find(a=>a.effectId===attackEvent?.details?.effectId);
   const plan=attack?.plan;
   assert(plan?.mechanic==='ATTACK_COIN_DECK_SELECT'&&plan.mode===choice.searchMode&&plan.type===choice.energyType&&id(source)===choice.sourceId&&g.referenceAttackTurnPending===owner.id,'INVALID_COIN_DECK_SOURCE');
   assert(Number.isInteger(choice.limit)&&choice.limit>0&&choice.limit<1000&&Number.isInteger(choice.remaining)&&choice.remaining>0&&Array.isArray(choice.picked)&&new Set(choice.picked).size===choice.picked.length&&choice.remaining+choice.picked.length===choice.limit,'INVALID_COIN_DECK_LIMIT');
   const events=g.history.filter(h=>h.turnNumber===g.turnNumber&&h.player===owner.id);
   const attackIndex=events.lastIndexOf(attackEvent);
   const rolls=events.slice(0,attackIndex).filter(h=>h.details?.command==='COIN_FLIP'&&typeof h.details.heads==='boolean');
   if(plan.allFlips)assert(choice.limit===1&&rolls.length>=plan.allFlips&&rolls.slice(-plan.allFlips).every(h=>h.details.heads===true)&&owner.bench.length<benchLimit(g,owner),'INVALID_COIN_DECK_ALL_PROOF');
   else if(plan.single)assert(choice.limit===1&&rolls.at(-1)?.details.heads===true,'INVALID_COIN_DECK_PROOF');
   else {
    const last=rolls.slice(-(choice.limit+1));
    assert(last.length===choice.limit+1&&last.slice(0,-1).every(h=>h.details.heads)&&last.at(-1).details.heads===false,'INVALID_COIN_DECK_PROOF');
   }
   const destination=choice.searchMode==='hand'?owner.hand:choice.searchMode==='bench'?owner.bench:source.energyCards;
   assert(choice.picked.every(ident=>destination.some(c=>id(c)===ident)),'INVALID_COIN_DECK_PICKED');
  }
  assert(choice.playerId===g.turnPlayer&&options.length>0&&JSON.stringify(choice.options)===JSON.stringify([...options,null]),
   'INVALID_DECK_POKEMON_SEARCH_STATE');
 }
 for(const c of nested){if(c.referencePoisonCounters!==undefined){assert(g.players.some(p=>p.active===c)&&hasSpecialCondition(c,'POISONED')&&Number.isInteger(c.referencePoisonCounters)&&c.referencePoisonCounters>1&&c.referencePoisonCounters<=99,'INVALID_POISON_COUNTERS');}if(c.referenceExtraStatuses!==undefined){const list=c.referenceExtraStatuses,all=specialConditions(c);assert(g.players.some(p=>p.active===c)&&Array.isArray(list)&&list.length>0&&list.every(x=>specialConditionOrder.includes(x)&&x!==c.statusCondition)&&new Set(list).size===list.length&&all.length===list.length+1&&all.filter(x=>orientationConditions.includes(x)).length<=1&&c.statusCondition===(all.find(x=>orientationConditions.includes(x))||all.find(x=>x==='BURNED')||all[0]),'INVALID_MULTIPLE_SPECIAL_STATUS');}const r=record(c);assert(r,'REFERENCE_SOURCE_REQUIRED');assert(c.officialCardId==null&&c.catalogCardId==null,'REFERENCE_ADOPTION_FORBIDDEN');}
 for(const {card} of inPlay(g)){
  const r=record(card);
  if(card.referenceFossilBase){
   const base=card.referenceFossilBase;
   assert(fossilCandidate(base)&&id(base)===id(card)&&base.validationReference.officialCardId===card.validationReference.officialCardId,'FOSSIL_BASE_CONFLICT');
   if(fossilInPlay(card))assert(card.kind==='pokemon'&&!card.statusCondition&&card.species===base.name,'FOSSIL_FIELD_CONFLICT');
  }
  assert(card.hp===r.facts.hp+maxHpBonus(g,card),'REFERENCE_HP_CONFLICT');
  assert(card.basic===r.facts.basic&&card.stage===r.facts.stage,'REFERENCE_STAGE_CONFLICT');
 }
}
function projectView(view,viewer){
 if(!view.referenceEffectValidation)return view;
 // The future random stream is private engine state, never a player observation.
 delete view.referenceRngState;
 for(const side of view.players)if(side.id!==viewer)delete side.strategyDeckProfile;
 const choice=view.pendingReferenceChoice;
 if(choice?.kind==='COIN_POST_SELECTION'){
  if(choice.playerId!==viewer)view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId};
  else if(choice.mode==='visibleDeck'){
   // Only the selecting viewer may see this hand; do not depend on redacted opponent cards.
   const reveal=view.history.findLast(h=>h.player===viewer&&h.turnNumber===choice.turn&&h.details?.command==='REVEAL'&&h.details.privateTo===viewer);
   view.pendingReferenceChoice={...choice,revealedIds:reveal?.details.cardIds||[]};
  }
 }
 if(choice?.kind==='TRAINER_PRIZE_HAND_SWAP')view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId,...(choice.playerId===viewer?{options:choice.options,prize:choice.prize,hand:choice.hand}:{prize:choice.prize})};
 if(choice?.kind==='TRAINER_PRIZE_AGREEMENT')view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId,stage:choice.stage,...(choice.playerId===viewer?{options:choice.options}:{})};
 if(choice?.kind==='TRAINER_HP_QUIZ')view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId,name:choice.name,...(choice.playerId===viewer?{options:choice.options}:{})};
 if(choice?.kind==='ATTACK_DEFERRED_COPY_CHOICE'&&choice.playerId!==viewer)view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId,...(choice.scope==='opponentHandSupporter'?{}:{revealed:choice.revealed})};
 if(view.referenceLateCopyWindow)delete view.referenceLateCopyWindow;
 if(view.referenceLateCopyResolved)delete view.referenceLateCopyResolved;
 if(choice?.kind==='ATTACK_TRAINER_COIN_CHOICE'&&choice.playerId!==viewer)view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId};
 if(choice?.kind==='TOOL_RETRY_BADGE'&&choice.playerId!==viewer)delete choice.attackAction;
 if(['ATTACK_COIN_SELF_SWAP','ATTACK_BOTH_HAND_ENERGY','ATTACK_PRIVATE_DECK_CHOICE','DECK_POKEMON_SEARCH','TOOL_KO_SEARCH','TRAINER_HAND_TRIM','TRAINER_COIN_ENERGY','ABILITY_DRAW_OPTIONAL_BOTTOM'].includes(choice?.kind)&&choice.playerId!==viewer)view.pendingReferenceChoice={kind:choice.kind,playerId:choice.playerId};
 for(const p of view.players){if(p.prizeSlots){if(p.referenceFaceUpPrizes)p.faceUpPrizes=p.prizeSlots.map(x=>x?p.referenceFaceUpPrizes[x]||null:null);p.prizeSlots=p.prizeSlots.map(x=>x?true:null);}delete p.referenceFaceUpPrizes;}
 for(const e of view.history){
  // Knockout receipts can contain prize IDs even before a prize is revealed.
  if(e.type==='knockout'&&e.details&&e.details.playerId!==viewer){
   delete e.details.prizeCardId;
   delete e.details.prizeCardIds;
  }
  if(['TRAINER_PRIZE_HAND_SWAP','ATTACK_PRIZE_REVEAL_BONUS'].includes(e.details?.mechanic)){delete e.details.prizeInstanceId;delete e.details.previousPrizeInstanceId;}
  if(e.details?.privateTo&&e.details.privateTo!==viewer)e.details={command:e.details.command,privateTo:e.details.privateTo,redacted:true};
  if(e.type==='draw'&&e.details?.playerId!==viewer)e.details={playerId:e.details?.playerId,count:e.details?.count,redacted:true};
 }
 return view;
}
function plannedCommands(g,actor,action){
 if(!g.referenceEffectValidation||action.type==='end_turn')return [];
 const p=player(g,actor),card=action.type==='use_stadium'?g.stadium:action.type==='attach_energy'?p.hand[action.cardIndex]:action.cardId?p.hand.find(c=>id(c)===action.cardId):action.sourceInstanceId?[...field(p),...p.hand].find(c=>id(c)===action.sourceInstanceId):p.active;
 const r=record(card);if(!r)return [];
 const effect=action.type==='attack_turn'?attackForAction(g,card,action):action.type==='use_ability'?r.abilities.find(a=>a.effectId===action.abilityId):{name:r.name,text:r.text,plan:r.mainPlan};
 if(!connected(effect?.plan))return [];
 return ((action.type==='play_stadium'&&effect.plan.mechanic==='STADIUM_ACTIVE'||action.type==='attach_tool'&&['TOOL_KO_SEARCH','TOOL_HEAVY_BATON','TOOL_END_TURN_ENERGY','TOOL_RETRY_BADGE'].includes(effect.plan.mechanic))?['ADD_STATE']:effect.plan.commands).map((command,i)=>({order:i+1,command,mechanic:effect.plan.mechanic,referenceOfficialCardId:effect.toolSourceOfficialCardId||effect.evolutionSourceOfficialCardId||r.officialCardId,sourceText:effect.text||r.text}));
}
function statuses(g){
 if(!g.referenceEffectValidation)return [];
 const out=[];
 for(const {player:p,card} of inPlay(g)){
  const r=record(card),add=(suffix,label,effect,duration)=>out.push({id:'reference-'+id(card)+'-'+suffix,short:label,label,scope:'POKEMON',targetInstanceId:id(card),playerId:p.id,sourceCard:r.name,sourceEffect:effect,start:'公式参照版の効果解決時',duration,removal:'ベンチへの移動・進化・期限終了など、エンジンの条件に従う',condition:'参照ID '+r.officialCardId,description:label});
  if(card.referenceHandEnergyLockTurn>=g.turnNumber)add('hand-energy-lock','手札からのエネルギー装着不可','前の番のワザ','対象の番の終わりまで');
  if(card.referenceExtraStatuses)for(const status of card.referenceExtraStatuses)add('special-'+status,specialConditionNames[status],'特殊状態','特殊状態の解除まで');
  if(card.referenceExAttackProtection&&g.turnNumber<=card.referenceExAttackProtection.opponentTurn)add('ex-attack-protection','ポケモンexのワザのダメージ・効果を受けない','アセロラのいたずら','次の相手の番の終わりまで');
  if(card.referenceProtection&&g.turnNumber<=card.referenceProtection.opponentTurn)add('protection','ワザのダメージ・効果を受けない','あなをほる','次の相手の番の終わりまで');
  if(card.referenceBasicDamageProtection&&g.turnNumber<=card.referenceBasicDamageProtection.turn)add('basic-protection',card.referenceBasicDamageProtection.prism==='ancient'?'古代のポケモンからワザのダメージを受けない':card.referenceBasicDamageProtection.attackerCondition==='ability'?'特性を持つポケモンのワザのダメージを受けない':card.referenceBasicDamageProtection.attackerCondition==='burned'?'やけどのポケモンのワザのダメージを受けない':card.referenceBasicDamageProtection.evolvedOnly?(card.referenceBasicDamageProtection.reduction?'進化ポケモンのワザのダメージ-'+card.referenceBasicDamageProtection.reduction:'進化ポケモンのワザのダメージを受けない'):Number.isInteger(card.referenceBasicDamageProtection.threshold)?card.referenceBasicDamageProtection.threshold+'以下のワザのダメージを受けない':card.referenceBasicDamageProtection.allAttackers?'ワザのダメージを受けない':card.referenceBasicDamageProtection.exceptType?card.referenceBasicDamageProtection.exceptType+'以外のたねポケモンのワザのダメージを受けない':'たねポケモンのワザのダメージを受けない','前の番のワザ','次の相手の番の終わりまで');
  if(card.referenceNextHitRetaliation?.turn===g.turnNumber)add('next-hit-retaliation',card.referenceNextHitRetaliation.reflect?'受けたダメージぶんのダメカンを返す':'ダメカン'+card.referenceNextHitRetaliation.counterCount+'個で反撃','前の番のワザ','この番の終わりまで');
  if(card.referenceNextCoinGate?.turn===g.turnNumber)add('next-coin-gate','ワザ使用時コイン'+card.referenceNextCoinGate.flips+'回すべてオモテ','相手のワザ','この番の終わりまで');
  if(card.referenceIncomingDamageBoost&&g.turnNumber<=card.referenceIncomingDamageBoost.turn)add('attack-incoming-boost','受けるワザのダメージ ＋'+card.referenceIncomingDamageBoost.amount,'前の番のワザ','対象の番の終わりまで');
  if(card.referenceDamageReduction?.turn===g.turnNumber)add('attack-damage-reduction','受けるワザのダメージ −'+card.referenceDamageReduction.amount,'前の番のワザ','この番の終わりまで');
  if(card.referenceCannotRetreatTurn===g.turnNumber)add('retreat-lock','この番はにげられない','相手のワザ','この番の終わりまで');
  if(card.referenceCannotAttackTurn&&g.turnNumber<=card.referenceCannotAttackTurn)add('attack-lock','次の自分の番はワザ使用不可','むげんのやいば','次の自分の番の終わりまで');
 }
 for(const p of g.players)if(p.referenceEndHandDiscard?.turn===g.turnNumber)out.push({id:'reference-end-hand-discard-'+p.id,short:'番の終わりに手札確認',label:'手札5枚以上なら全トラッシュ',scope:'PLAYER',playerId:p.id,sourceCard:'ネリネ',sourceEffect:'サポート',start:'カード使用時',duration:'この番の終わり',removal:'番終了時に解決',condition:'手札5枚以上',description:'この番の終わりに手札が5枚以上あるなら、すべてトラッシュする'});
 for(const p of g.players)if(p.referencePoisonRetreatLock?.turn===g.turnNumber)out.push({id:'reference-poison-retreat-lock-'+p.id,short:'どくならにげられない',label:'どくのポケモンはにげられない',scope:'PLAYER',playerId:p.id,sourceCard:'ホミカの演奏',sourceEffect:'サポート',start:'次の相手の番',duration:'この番の終わりまで',removal:'番終了時',condition:'にげる時点でどく',description:'この番、どくのポケモンはにげられない'});
 for(const state of g.referenceItemLock||[])if(g.turnNumber===state.turnNumber)out.push({id:'reference-item-lock-'+state.playerId,short:'グッズ不可',label:'グッズ使用不可',scope:'PLAYER',playerId:state.playerId,sourceCard:'スボミー',sourceEffect:'むずむずかふん',start:'前の番のワザ解決時',duration:'この番の終わりまで',removal:'期限終了',condition:'このプレイヤーの番',description:'手札からグッズを出して使えない'});
 for(const p of g.players){
  const holder=opponent(g,p.id).active;
  if(!holder)continue;
  for(const a of enabledAbilities(g,holder)){
   if(a.plan.mechanic!=='PASSIVE_ACTIVE_TRAINER_LOCK')continue;
   const locked=a.plan.stadiumOnly?['スタジアムを出せない']:a.plan.itemsOnly?['グッズを使えない']:['グッズを使えない','どうぐをつけられない'];
   const label=locked.join('・');
   out.push({id:'reference-active-trainer-lock-'+p.id+'-'+a.effectId,short:label,label,scope:'PLAYER',playerId:p.id,sourceCard:record(holder).name,sourceEffect:a.name,start:'相手のバトルポケモンがバトル場にいる間',duration:'相手のバトルポケモンがバトル場にいるかぎり',removal:'相手のバトルポケモンがバトル場を離れる',condition:'相手の特性がはたらいている間',description:'手札から'+label});
  }
 }
 if(g.referenceTrainerCoinGate?.turn===g.turnNumber)out.push({id:'reference-trainer-coin-gate',short:'トレーナーズ使用前にコイン',label:'ウラなら使わずトラッシュ',scope:'PLAYER',playerId:g.referenceTrainerCoinGate.target,sourceCard:'ガマゲロゲ',sourceEffect:'ゆさぶるこぶし',duration:'この番の終わりまで',description:'手札からトレーナーズを使う前にコインを投げる'});
 const lockNames={attack:'ワザ使用不可',evolve:'手札からの進化不可',stadium:'手札からスタジアム不可',specialEnergy:'手札から特殊エネルギー装着不可'};
 for(const p of g.players)for(const [key,turn] of Object.entries(p.referenceHandActionLocks||{}))if(turn>=g.turnNumber)out.push({id:'reference-hand-action-lock-'+p.id+'-'+key,short:lockNames[key],label:lockNames[key],scope:'PLAYER',playerId:p.id,sourceCard:'前の番のワザ',sourceEffect:'行動制限',start:'ワザ解決時',duration:'対象の番の終わりまで',removal:'期限終了',condition:'対象の番',description:lockNames[key]});
 const name={WATCHTOWER:'無色ポケモンの特性なし',NIGHT_MINE:'テラスタルのワザの無色コスト＋1',RUINS:'悪以外のたねをベンチに出すとダメカン2個',JAMMING:'どうぐの効果なし',SUPPRESS_RULE_ABILITIES:'ルールを持つポケモンの特性なし'}[stadium(g)];
 if(name)out.push({id:'reference-stadium',short:name,label:name,scope:'FIELD',sourceCard:g.stadium.name,sourceEffect:'スタジアム',start:'スタジアムが場に出たとき',duration:'このスタジアムが場にあるかぎり',removal:'場を離れたとき',condition:'公式参照版',description:name});
 return out;
}
function cardInfo(g,actor,ident){
 const p=player(g,actor),card=[...field(p),...p.hand,...p.discard].find(c=>id(c)===ident),r=record(card);if(!r)return null;
 const entries=[...r.attacks.map(e=>({...e,type:'ATTACK'})),...r.abilities.map(e=>({...e,type:'ABILITY'})),...(r.category!=='pokemon'?[{name:r.name,text:r.text,plan:r.mainPlan,type:'CARD'}]:[])].map(e=>({id:e.effectId||r.officialCardId,name:e.name,type:e.type,officialText:e.text,damage:e.damage??null,cost:e.cost||[],active:e.type==='ABILITY'&&passive.has(e.plan?.mechanic)?abilityOrigin(e).zones.includes(abilityZone(p,card))&&abilityEnabled(g,card,e):null,inactiveReasons:e.type==='ABILITY'&&passive.has(e.plan?.mechanic)&&(!field(p).includes(card)||!abilityEnabled(g,card,e))?[field(p).includes(card)?'特性無効化中':'場にいません']:[],description:e.text||'印刷されたダメージ',condition:'印刷版 '+r.officialCardId+' / '+r.set+' / '+(r.cardNumber||'番号無印字'),usage:'公式テキストと合法手判定に従う',removal:'公式テキストと期限の判定に従う',resolution:connected(e.plan)?e.plan.commands.join(' → '):'未接続・使用時に停止'}));
 for(const entry of entries.filter(e=>e.type==='ABILITY'&&e.active===false&&!e.inactiveReasons.length))entry.inactiveReasons=['ABILITY_SOURCE_ZONE:'+abilityOrigin(r.abilities.find(a=>a.effectId===entry.id)).zones.join('|')];
 for(const entry of entries.filter(e=>e.type==='ABILITY'&&e.active===null)){
  const effect=r.abilities.find(a=>a.effectId===entry.id),option=abilityActions(g,actor,card).find(o=>o.action.abilityId===entry.id);
  entry.activationOrigin=abilityOrigin(effect);
  const action=completeAction(g,actor,option),check=preflight(g,actor,action);
  entry.actionAvailable=check.errors.length===0;entry.inactiveReasons=check.errors;
 }
 return {instanceId:ident,entries,referenceOfficialCardId:r.officialCardId,officialPageUrl:r.officialPageUrl,deckPrintAdopted:false};
}
function coverage(){return {prints:catalog.records.length,defaults:Object.entries(catalog.defaultValidationReferences).map(([name,ident])=>{const r=records.get(ident);return {name,officialCardId:ident,deckPrintAdopted:false,unconnected:[...r.attacks,...r.abilities].filter(e=>!connected(e.plan)).map(e=>e.name),mainConnected:r.category==='pokemon'||connected(r.mainPlan)};})};}

// Read-only AI estimate: reuse the real damage rules on a redacted copy.
// Never execute effects, reveal a card, consume RNG or alter the live board.
// The exact same damage formula as live SCALED_ATTACK_DAMAGE. Only
// metrics derived from visible zones or public counts are permitted.
function publicScaledAttackAmount(g,plan,own,other){
 const allowed=new Set(['opponentCounters','ownCounters','ownHand','opponentHand','ownPrizesTaken','ownDiscardPrismCount','ownPrismCount','ownBasicCount','opponentBasicCount','ownStageOneCount','ownEvolvedCount','opponentEvolvedCount','ownBenchStageTwoCount','ownDamagedBenchCount','opponentTeamCounters','ownDiscardNamedCard','ownDiscardSupporterContains','ownNamedOrExCount','bothNameContainsCount','ownBenchNameContainsCount','ownBenchMegaCount','ownBenchNamedCount','ownBenchTypedCounters','ownBenchTeamCounters','ownNamedTeamEnergy','ownBenchWithTypedEnergy','ownBenchNamedCounters','ownAttachedBasicCards','ownAttachedSpecialCards','opponentAttachedSpecialCards','ownDistinctBasicTypes','ownTypedPokemonCount','ownPokemon','opponentPrizesTaken','opponentRetreat','ownDiscardEnergy','opponentDiscardBasic','opponentDiscardItem','opponentExVCount','ownDamagedCount','ownDamagedNameContains','ownBenchMaxHpCount','opponentAbilityCount','ownNamedAttackCount','ownTeamNameCount','ownDiscardTypedPokemon','ownDiscardNamedAttack','ownEnergy','ownTeamEnergy','opponentEnergy','opponentTeamEnergy','bothActiveEnergy','bothTeamEnergy']);
 if(!allowed.has(plan.metric)||!Number.isFinite(plan.base)||!Number.isFinite(plan.unit))return null;
 let metric;
 try{
  if(plan.metric==='ownHand'||plan.metric==='opponentHand'){
   const side=plan.metric==='ownHand'?own:other;
   if(!Number.isInteger(side.handCount)||side.handCount<0)return null;
   metric=side.handCount;
  }else metric=attackMetric(g,plan,own,other);
 }catch(_){return null;}
 if(!Number.isFinite(metric)||metric<0)return null;
 return Math.max(0,plan.base+(plan.subtract?-1:1)*plan.unit*metric);
}
// Bounded field-energy payments: retain active energy where possible,
// and include every affordable payment count up to the search budget.
function isFieldEnergyPaymentAttack(g,actor,action){
 return action?.type==='attack_turn'&&attackForAction(g,player(g,actor)?.active,action)?.plan?.mechanic==='ATTACK_DISCARD_FIELD_BASIC';
}
function publicFieldEnergyPayments(g,actor,action,limit=12){
 const p=player(g,actor),effect=attackForAction(g,p.active,action);
 if(effect?.plan?.mechanic!=='ATTACK_DISCARD_FIELD_BASIC')return [];
 const pool=[...p.bench,p.active].flatMap(c=>(c.energyCards||[]).filter(basicEnergy));
 const max=Math.min(pool.length,Math.max(1,limit-1)),counts=[...Array(max+1).keys()];
 if(pool.length>max)counts[counts.length-1]=pool.length;
 return counts.map(n=>({...action,selections:{...action.selections,energy:pool.slice(0,n).map(id)}}))
   .filter(a=>!preflight(g,actor,a).errors.length);
}
function previewAIAttack(observation,actor,action,options={}){
 return previewAIAttackEffect(observation,actor,action,options);
}
// Only the internal public-copy preview can supply an already selected effect.
function previewAIAttackEffect(observation,actor,action,{evaluateKnockout=false,publicEnergyMove=false}={},copiedEffect=null){
 const g=copy(observation),p=player(g,actor),o=opponent(g,actor),source=p.active,target=o.active,unknown={damage:null,exact:false};
 if(!source||!target)return unknown;
 if(Number.isInteger(o.handCount)&&o.handCount>=0&&o.handCount<=120)o.hand=Array(o.handCount).fill(null);
 const effect=copiedEffect||attackForAction(g,source,action),plan=effect?.plan,m=plan?.mechanic;
 if(!effect||!plan)return unknown;
 const fixed=new Set(['VANILLA_DAMAGE','ATTACK_DRAW','HAND_LIMIT_DRAW_ATTACK','PHANTOM','ATTACK_APPLY_STATUS','ATTACK_HEAL_TEAM','HEAL_SELF_ATTACK','ATTACK_DAMAGE_REDUCTION','COIN_PROTECT','ITEM_LOCK','NO_NEXT_ATTACK','RETREAT_LOCK_ATTACK','ATTACK_DISABLE_DEFENDER','IGNORE_DEFENDER_EFFECTS','ATTACK_IGNORE_DAMAGE_RULES','ATTACK_NAMED_NEXT_TURN_LOCK','ATTACK_NAMED_NEXT_DAMAGE_BOOST']);
 let amount=Number(effect.damage),options={},energyAfterAttack;
 if(m==='BENCH_COUNT_DAMAGE')amount=plan.base+plan.unit*(plan.side==='own'?p:o).bench.length;
 else if(m==='SELF_COUNTER_DAMAGE')amount=plan.base+(source.damage||0)/10*plan.perCounter;
 else if(m==='MOON_RONDO')amount=Number.parseInt(effect.damage,10)+20*(p.bench.length+o.bench.length);
 else if(m==='EX_COUNT_DAMAGE')amount=60*field(o).filter(c=>record(c).facts.prizeCount>=2).length;
 else if(m==='ATTACK_TAKEN_PRIZES_DAMAGE')amount=plan.unit*(6-o.prizes);
 else if(m==='SCALED_ATTACK_DAMAGE'){
  // Do not inspect a private hand's contents or rely on live random state.
  if(Object.hasOwn(observation,'referenceRngState')||observation.players.some(side=>side.deck?.length||side.prizeCards?.length))return unknown;
  if(source.referenceNextNamedDamageSet?.turn===g.turnNumber)return unknown;
  amount=publicScaledAttackAmount(g,plan,p,o);
  if(amount===null)return unknown;
  options={skipWeakness:plan.skipWeakness===true,skipResistance:plan.skipResistance===true};
 }else if(publicEnergyMove&&m==='ATTACK_DISCARD_FIELD_BASIC'){
  if(Object.hasOwn(observation,'referenceRngState')||observation.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return unknown;
  if(source.referenceNextNamedDamageSet?.turn===g.turnNumber||preflight(observation,actor,action).errors.length)return unknown;
  const chosen=selected(action,'energy'),pool=field(p).flatMap(c=>(c.energyCards||[]).filter(basicEnergy));
  if(new Set(chosen).size!==chosen.length||chosen.some(ident=>!pool.some(e=>id(e)===ident)))return unknown;
  // Live effect pays the cost before damage (including energy-based modifiers).
  discardSelectedAttachment(g,actor,p,field(p),chosen);
  amount=chosen.length*plan.unit;
  energyAfterAttack={field:true,energyIds:chosen};
 }else if(publicEnergyMove&&['DISCARD_ALL_SELF_ENERGY_ATTACK','DISCARD_ONE_SELF_ENERGY_ATTACK','ATTACK_DISCARD_MULTIPLE_SELF_ENERGY'].includes(m)){
  if(Object.hasOwn(observation,'referenceRngState')||observation.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return unknown;
  if(source.referenceNextNamedDamageSet?.turn===g.turnNumber||preflight(observation,actor,action).errors.length)return unknown;
  const chosen=m==='DISCARD_ALL_SELF_ENERGY_ATTACK'?(source.energyCards||[]).map(id):selected(action,'energy');
  if(new Set(chosen).size!==chosen.length||chosen.some(ident=>!(source.energyCards||[]).some(e=>id(e)===ident&&basicEnergy(e))))return unknown;
  amount=Number.parseInt(effect.damage,10);
  energyAfterAttack={fromId:id(source),energyIds:chosen};
 }else if(m==='ATTACK_DAMAGE_MOVE_ENERGY'&&publicEnergyMove){
  if(Object.hasOwn(observation,'referenceRngState')||observation.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return unknown;
  if(preflight(observation,actor,action).errors.length)return unknown;
  if(p.bench.length&&(!p.bench.some(c=>id(c)===action.selections?.attachTo?.[0])||!source.energyCards?.some(e=>id(e)===action.selections?.energy?.[0])))return unknown;
  if(p.bench.length){
   const energy=source.energyCards.find(e=>id(e)===action.selections.energy[0]);
   if(basicEnergy(energy))energyAfterAttack={fromId:id(source),energyIds:[id(energy)],toId:action.selections.attachTo[0]};
  }
 }else if(!fixed.has(m))return unknown;
 if(!Number.isFinite(amount)||amount<0)return unknown;
 if(m==='ATTACK_NAMED_NEXT_DAMAGE_BOOST'&&source.referenceNamedNextDamageBoost?.turn===g.turnNumber&&source.referenceNamedNextDamageBoost.attackName===effect.name)amount+=source.referenceNamedNextDamageBoost.amount;
 if(source.referenceNextNamedDamageSet?.turn===g.turnNumber&&source.referenceNextNamedDamageSet.attackName===effect.name)amount=source.referenceNextNamedDamageSet.amount;
 if(m==='IGNORE_DEFENDER_EFFECTS')options.ignore=true;
 if(m==='ATTACK_IGNORE_DAMAGE_RULES')options={...plan};
 const bypass=enabledAbilities(g,source).filter(a=>a.plan.mechanic==='PASSIVE_IGNORE_ACTIVE_DEFENSE');
 if(bypass.length)options={...options,ignore:true,skipResistance:options.skipResistance||bypass.some(a=>a.plan.ignoreResistance)};
 attackEffectActors.set(g,actor);
 try{
  let value=damages(g,actor,target,amount,options),exact=!hasSpecialCondition(source,'CONFUSED')&&!source.referenceNextCoinGate;
  if(!options.ignore&&value>0){
   if(enabledAbilities(g,target).some(a=>a.plan.mechanic==='PASSIVE_COIN_DAMAGE_GUARD'))exact=false;
   for(const t of target.tools||[]){const q=record(t)?.mainPlan;if(toolEnabled(g)&&q?.mechanic==='TOOL_TYPED_DAMAGE_REDUCTION_DISCARD'&&effectiveTypes(g,source).includes(q.attackerType))value=Math.max(0,value-q.amount);}
  }
  if(m==='ATTACK_APPLY_STATUS'&&plan.selfDamage||m==='HAND_LIMIT_DRAW_ATTACK'||m==='ATTACK_DRAW')exact=false;
  const estimate={damage:value,exact,...(exact&&energyAfterAttack?{energyAfterAttack}:{})};
  if(!evaluateKnockout||!exact||(target.damage||0)+value<target.hp)return estimate;
  publicAIPreviewGames.add(g);
  try{
   // Use the live damage and prize-reduction rules on the redacted copy.
   // Reactions requiring another choice or unknown outcome cannot prove victory.
   estimate.damage=damage(g,actor,target,amount,options);
   if(target.damage<target.hp||g.referenceReactions?.length)return {...estimate,exact:false};
   applyAttackPrizeReductions(g,actor);
   const denial=handCountPrizeDenial(g,o,target);
   estimate.prizes=denial?0:target.prizeCount??1;
   estimate.win=!o.bench.length||Number.isInteger(p.prizes)&&estimate.prizes>=p.prizes;
   return estimate;
  }catch(_){return {...estimate,exact:false};}
  finally{publicAIPreviewGames.delete(g);}
 }finally{attackEffectActors.delete(g);}
}


 // Evaluate one already-legal preparatory action on a private copy. The engine's
 // actual attack preflight is required; nothing is dispatched or randomized.
// A deliberately narrow preview: evaluate deterministic damage from visible
// public-copy candidates only. Other effects retain the existing AI choice.
// Find a finite exit from a public copy graph before choosing an attack.
 // Infinity means every reachable branch is a closed public-copy cycle.
 // null means the analysis could not be proven; never inspect hidden zones.
function publicCopyAIDistance(observation,actor,action){
 if(!observation?.referenceEffectValidation||Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return null;
 try{
  const own=player(observation,actor),mon=own.active,choice=observation.pendingReferenceChoice;
  const isPublic=plan=>plan?.mechanic==='ATTACK_COPY_PUBLIC_MOVE'||plan?.mechanic==='ATTACK_DEFERRED_COPY'&&plan.scope==='publicCopy';
  let initial;
  if(choice){
   if(choice.kind!=='ATTACK_DEFERRED_COPY_CHOICE'||choice.scope!=='publicCopy'||choice.stage!=='pick'||choice.playerId!==actor||action.type!=='resolve_reference_choice')return null;
   const selected=lateCopyEntriesFor(observation,choice).find(e=>lateCopyKey(e)===action.copyChoice);
   if(!selected)return null;
   if(!lateCopyCondition(observation,actor,selected)||!isPublic(selected.move.plan))return 0;
   initial=selected.move;
  }else{
   if(action.type!=='attack_turn'||observation.turnPlayer!==actor)return null;
   initial=attackForAction(observation,mon,action);
   if(!isPublic(initial?.plan))return null;
  }
  const queue=[{move:initial,depth:1}],seen=new Set();
  for(let i=0;i<queue.length;i++){
   const {move,depth}=queue[i],key=move.copySourceEffectId||move.effectId;
   if(!key)return null;
   if(seen.has(key))continue;
   seen.add(key);
   if(seen.size>64)return null;
   const next=publicCopyMoves(observation,mon,move);
   if(!next.length)return depth;
   for(const e of next){
    if(!e.move.plan)return null;
    if(!lateCopyCondition(observation,actor,e)||!isPublic(e.move.plan))return depth;
    queue.push({move:e.move,depth:depth+1});
   }
  }
  return Infinity;
 }catch(_){return null;}
}
function previewAIPublicCopy(observation,actor,action){
 const unknown={damage:null,exact:false};
 const choice=observation?.pendingReferenceChoice;
 if(choice?.kind!=='ATTACK_DEFERRED_COPY_CHOICE'||choice.scope!=='publicCopy'||choice.stage!=='pick'||choice.playerId!==actor||
    action?.type!=='resolve_reference_choice'||typeof action.copyChoice!=='string'||!choice.options?.includes(action.copyChoice))return unknown;
 if(Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return unknown;
 try{
  const g=copy(observation);
  const selected=lateCopyEntriesFor(g,choice).find(e=>lateCopyKey(e)===action.copyChoice);
  if(!selected||selected.trainer||!choice.entries?.some(e=>e.key===action.copyChoice&&e.id===id(selected.holder)))return unknown;
  const plan=selected.move.plan;
  if(!plan||!Array.isArray(plan.commands)||!lateCopyCondition(g,actor,selected))return unknown;
  // Public prize-count win: e.g. N's Sigilyph. Do not assign a speculative
  // value to the effect when the exact printed win condition is not met.
  if(plan.mechanic==='ATTACK_PRIZE_COUNT_WIN'&&plan.commands.length===1&&plan.commands[0]==='ADD_STATE'){
   const own=player(g,actor);
   return Number.isInteger(plan.threshold)&&own.prizes===plan.threshold&&
     !hasSpecialCondition(own.active,'CONFUSED')&&!own.active.referenceNextCoinGate?
     {damage:0,exact:true,win:true}:unknown;
  }
  // The original attacker supplies damage counters and energy, not the
  // benched Pokemon whose move is copied. The shared preview uses that attacker.
  const damageOnly=new Set(['VANILLA_DAMAGE','SELF_COUNTER_DAMAGE','BENCH_COUNT_DAMAGE','MOON_RONDO','EX_COUNT_DAMAGE','ATTACK_TAKEN_PRIZES_DAMAGE','SCALED_ATTACK_DAMAGE','IGNORE_DEFENDER_EFFECTS','ATTACK_IGNORE_DAMAGE_RULES']);
  const terminalOnly=plan.mechanic==='NO_NEXT_ATTACK'&&plan.commands.every(c=>['DAMAGE','ADD_STATE'].includes(c));
  if(!terminalOnly&&(!damageOnly.has(plan.mechanic)||plan.commands.some(c=>c!=='DAMAGE')))return unknown;
  const x=lateCopyEffective(g,choice,selected);
  const hit=previewAIAttackEffect(g,actor,{type:'attack_turn'},{evaluateKnockout:true},x.effect);
  // Do not ignore the downside of an attack lock except when it ends the game.
  return terminalOnly&&hit.win!==true?unknown:hit;
 }catch(_){return unknown;}
}
// A legal public-copy declaration may have a winning direct branch even
// though its own printed damage is zero. Prove only deterministic wins.
function previewAIPublicCopyWin(observation,actor,action){
 if(!observation?.referenceEffectValidation||observation.pendingReferenceChoice||observation.pendingPrizeSelection||
    observation.turnPlayer!==actor||action?.type!=='attack_turn'||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return false;
 try{
  const own=player(observation,actor),source=own.active;
  if(!source||hasSpecialCondition(source,'CONFUSED')||source.referenceNextCoinGate)return false;
  const declaration=attackForAction(observation,source,action);
  if(declaration?.plan?.mechanic!=='ATTACK_DEFERRED_COPY'||declaration.plan.scope!=='publicCopy')return false;
  const g=copy(observation);
  const active=player(g,actor).active;
  const printId=declaration.evolutionSourceOfficialCardId||record(active).officialCardId;
  const moves=publicCopyMoves(g,active,declaration);
  const base={kind:'ATTACK_DEFERRED_COPY_CHOICE',playerId:actor,sourceId:id(active),declarationId:declaration.effectId,declarationPrintId:printId,scope:'publicCopy',poolIds:[...new Set(moves.map(m=>id(m.holder)))],depth:1,copyPrintId:printId,copyEffectId:declaration.effectId};
  g.pendingReferenceChoice=lateCopyPickChoice(g,base);
  return g.pendingReferenceChoice.options.some(copyChoice=>{
   const hit=previewAIPublicCopy(g,actor,{type:'resolve_reference_choice',copyChoice});
   return hit.exact===true&&hit.win===true;
  });
 }catch(_){return false;}
}
function previewAIFollowup(observation,actor,action){
 const g=copy(observation),p=player(g,actor),source=p.active;
 if(!source)return null;
 if(action.type==='attach_energy'&&action.target==='active'){
  const card=p.hand[action.cardIndex];if(!basicEnergy(card))return null;
  p.hand.splice(action.cardIndex,1);source.energyCards.push(card);source.energies.push(card.energyType);p.normalEnergyAttached=true;
 }else if(action.type==='retreat'){
  const i=p.bench.findIndex(c=>id(c)===action.benchInstanceId);if(i<0)return null;
  const ids=new Set(action.energyIds||[]);source.energyCards=source.energyCards.filter(c=>!ids.has(id(c)));source.energies=source.energyCards.map(c=>c.energyType);
  clearActiveEffects(source);p.active=p.bench[i];p.bench[i]=source;
 }else return null;
 let best=null;
 for(const [attackIndex,a] of usableAttacks(g,p.active).entries()){
  const move={type:'attack_turn',attackIndex,...(a.toolAttackId?{toolAttackId:a.toolAttackId}:{}),...(a.evolutionAttackId?{evolutionAttackId:a.evolutionAttackId}:{})};
  const check=preflight(g,actor,move);if(!check?.handled||check.errors.length)continue;
  const result=previewAIAttack(g,actor,move);
  if(result.damage!==null&&(!best||result.damage>best.damage))best=result;
 }
 return best;
}
// Bounded search uses public observations only. Only deterministic actions
// whose entire transition is visible are replayed on an isolated copy.
// Unordered printed counts only. Never sample, preflight or execute a hidden zone.
function publicExpectation(g,actor,plan){
 if(!g?.referenceEffectValidation||g.turnPlayer!==actor||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=player(g,actor),profile=own?.strategyDeckProfile;
 const commands=plan?.commands||[],search=commands.includes('SEARCH_DECK');
 if(!profile?.inventory||!own.deckCount||(!search&&!commands.includes('DRAW'))||commands.includes('COIN_FLIP'))return null;
 const left=new Map(profile.inventory.map(row=>[row.print,{...row}]));
 const visible=[...own.hand,...(own.discard||[]),...field(own).flatMap(c=>[c,...(c.evolutionCards||[]),...(c.energyCards||[]),...(c.tools||[])])];
 if(g.stadium?.ownerId===actor)visible.push(g.stadium.card||g.stadium);
 for(const c of visible){
  const row=left.get(String(c.validationReference?.officialCardId??c.officialCardId));
  if(row&&row.count>0)row.count--;
 }
 const total=[...left.values()].reduce((n,c)=>n+c.count,0);
 if(!total||total<own.deckCount)return null;
 const draws=Math.min(own.deckCount,search?own.deckCount:Math.max(1,Number(plan.drawCount||plan.draw||plan.count)||1));
 function hit(k){
  let miss=1;
  for(let i=0;i<Math.min(k,draws);i++)miss*=1-(k<draws?draws:k)/(total-i);
  return Math.min(1,1-Math.max(0,miss));
 }
 const group=[],roster=field(own);
 for(const c of left.values()){
  if(!c.count)continue;
  const type=plan.mechanic||'';
  if(search){
   if(/ENERGY/.test(type)?c.kind!=='energy':c.kind!=='pokemon')continue;
   if((/BASIC|BENCH/.test(type)||plan.basic)&&c.kind==='pokemon'&&!c.basic)continue;
   if(plan.maxHp&&c.hp>plan.maxHp||plan.energyType&&c.energyType!==plan.energyType)continue;
  }
  const line=profile.evolutionLines?.[c.name];
  const value=c.kind==='energy'?(own.hand.some(x=>x.kind==='energy')?8:42):
   c.kind!=='pokemon'?0:c.basic?(own.bench.length>=5?0:line||c.power>=120?68:16):
   roster.some(x=>(x.species||x.name)===c.from)?82:0;
  if(value)group.push({...c,value});
 }
 group.sort((a,b)=>b.value-a.value);
 // Distribution of the best useful card available, without replacement.
 let seen=0,prob=0,score=0;
 for(const c of group){
  seen+=c.count;
  const next=hit(seen);
  c.probability=next-prob;
  score+=c.value*c.probability;
  prob=next;
 }
 return {score,search,group,total,draws};
}
function publicAIPreparation(g,actor,action,tactical=false){
 const p=player(g,actor),other=opponent(g,actor);
 const abilities=side=>field(side).flatMap(c=>enabledAbilities(g,c)).map(a=>a.plan.mechanic);
 if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||!p.active)return false;
 if(action.type==='attach_energy'){
  const card=p.hand[action.cardIndex],target=action.target==='active'?p.active:p.bench[action.target];
  return Boolean(target&&basicEnergy(card)&&!target.referenceHandEnergyTrap&&!target.referenceHandEnergyEndTurn&&
   !abilities(other).includes('PASSIVE_HAND_ENERGY_REACTION'));
 }
 if(action.type==='bench_basic'){
  // Same preflight as the real action gateway; never simulate unknown entry choices.
  return tactical&&g.phase==='main'&&!g.attackUsed&&require('./pokeca_legality_guard').checkAction(g,actor,action).legal;
 }
 if(action.type==='retreat')return !abilities(other).some(m=>['PASSIVE_RETREAT_COIN','PASSIVE_OPPONENT_SWITCH_REACTION'].includes(m));
 if(action.type==='evolve'){
  const card=p.hand.find(c=>id(c)===action.cardId);
  return Boolean(record(card)?.category==='pokemon'&&!abilities(other).some(m=>m.includes('EVOLUTION')));
 }
 if(action.type==='use_ability'){
  const source=field(p).find(c=>id(c)===action.sourceInstanceId);
  const plan=record(source)?.abilities.find(a=>a.effectId===action.abilityId)?.plan;
  if(tactical&&(publicAcceleration(plan,action)||publicRepeatedEnergyMove(plan,action)))return true;
  // Only deterministic public counter transfer. Nonterminal only: the
  // existing projection rejects pending prize/promote choices and private draws.
  if(tactical&&plan?.mechanic==='ADRENA_BRAIN'&&!plan.ownRocket){
   const from=field(p).find(c=>id(c)===action.selections?.source?.[0]),to=field(other).find(c=>id(c)===action.selections?.target?.[0]),count=action.selections?.count;
   return Boolean(from&&to&&Number.isInteger(count)&&count>=1&&count<=3&&from.damage>=count*10&&
     (to.damage||0)+count*10<to.hp);
  }
  return plan?.mechanic==='ABILITY_SWITCH_OWN'&&!plan.opponentChoosesAfter&&
   !abilities(other).includes('PASSIVE_OPPONENT_SWITCH_REACTION');
 }
 if(action.type==='play_item'||action.type==='play_supporter'){
  const plan=record(p.hand.find(c=>id(c)===action.cardId))?.mainPlan;
  if(tactical&&publicAcceleration(plan,action))return true;
  return ['HEAL_DAMAGE','ENERGY_SWITCH','BOOST_EX_DAMAGE_THIS_TURN'].includes(plan?.mechanic)||
   ['SWITCH','BOSS','TRAINER_SWITCH_OR_EX_V_BOOST'].includes(plan?.mechanic)&&!abilities(other).includes('PASSIVE_OPPONENT_SWITCH_REACTION');
 }
 return false;
}
function publicRepeatedEnergyMove(plan,action){
 return plan?.mechanic==='MASS_ATTACHED_ENERGY_MOVE'&&plan.repeated&&plan.count===1&&!plan.switchBeforeMove&&
  ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.source)&&
  ['self','ownBench','ownField','ownOther','ownActive'].includes(plan.target)&&
  action.selections?.energy?.length===1;
}
function publicAcceleration(plan,action){
 return plan?.mechanic==='MASS_ENERGY_ROUTE'&&['discard','hand'].includes(plan.zone)&&
  !plan.topWindow&&!plan.windowCount&&!plan.selfKnockout&&Array.isArray(action.selections?.energy)&&
  action.selections.energy.length>0;
}

 // END-MXNXT-001. Scope: public, currently payable direct attacks only.
 // Absence of a proof is not safety against an unknown hand or ability.
function previewAIReplyThreat(observation,actor,{expired=()=>false,limit=24,budget={remaining:limit}}={}){
 if(!observation?.referenceEffectValidation||observation.turnPlayer!==actor||observation.status!=='active'||
    observation.pendingReferenceChoice||observation.pendingPrizeSelection||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return 'unknown';
 const g=copy(observation),p=player(g,actor),o=opponent(g,actor);
 if(!p.active||!o.active||!Number.isSafeInteger(p.handCount)||p.handCount<0||p.handCount>120)return 'unknown';
 p.hand=Array.from({length:p.handCount},(_,i)=>({id:'ai-reply-hand:'+i,kind:'unknown'}));
 let used=0,unknown=false;
 const check=a=>{
  if(expired()||used>=limit||budget.remaining<=0){unknown=true;return false;}
  used++;budget.remaining--;
  const pre=preflight(g,actor,a);
  if(expired()||!pre.handled){unknown=true;return false;}
  if(pre.errors.length)return false;
  const result=previewAITerminal(g,actor,a,{strictPublic:true});
  if(expired()||!result){unknown=true;return false;}
  return result.outcome==='win';
 };
 for(const [attackIndex,effect] of usableAttacks(g,p.active).entries()){
  if(expired())return 'unknown';
  const base={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),
   ...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};
  const req=requests(g,actor,p.active,effect);
  if(!req.length){if(check(base))return 'win';continue;}
  // Selection-dependent attacks cannot be replies when canonical preflight
  // has already proved their energy payment impossible. Never suppress an
  // unknown or a payable selection-dependent attack.
  const payment=preflight(g,actor,base);
  if(expired())return 'unknown';
  if(payment?.handled&&payment.errors.length===1&&payment.errors[0]==='INSUFFICIENT_VERIFIED_ENERGY')continue;
  if(['ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPLASH_DAMAGE'].includes(effect.plan?.mechanic)&&req.length===1&&req[0].kind==='POKEMON'&&req[0].key==='targetIds'&&req[0].min===req[0].max&&req[0].max<=1){
   const targets=req[0].max?req[0].candidates.map(c=>[c.instanceId]):[[]];
   for(const targetIds of targets){if(check({...base,targetIds}))return 'win';if(expired())return 'unknown';}
   continue;
  }
  if(effect.plan?.mechanic!=='PHANTOM'||req.length!==1||req[0].kind!=='COUNTERS'||req[0].key!=='allocation'){
   unknown=true;continue;
  }
  const n=req[0].min,targets=req[0].candidates;
  if(!Number.isInteger(n)||n<1||n>6||n!==req[0].max||!targets.length||targets.length>8){unknown=true;continue;}
  const rows=[];
  let interrupted=false;
  const walk=(i,left,allocation,score)=>{
   if(expired()){interrupted=true;return;}
   if(i===targets.length){if(!left)rows.push({allocation,score});return;}
   const t=targets[i],mon=o.bench.find(c=>id(c)===t.id);
   for(let k=0;k<=left&&!interrupted;k++)walk(i+1,left-k,k?{...allocation,[t.id]:k}:allocation,
    score+(mon&&(mon.damage||0)+k*10>=mon.hp?(mon.prizeCount??1):0));
  };
  walk(0,n,{},0);
  if(interrupted||expired())return 'unknown';
  rows.sort((a,b)=>b.score-a.score);
  for(const row of rows){
   if(expired()||used>=limit||budget.remaining<=0){unknown=true;break;}
   if(check({...base,selections:{allocation:row.allocation}}))return 'win';
  }
 }
 // A pass can win at the following Pokémon check without a payable attack.
 if(typeof field==='function'&&[...field(p),...field(o)].some(mon=>mon.statusCondition||enabledAbilities(g,mon).some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'))){
  if(check({type:'end_turn'}))return 'win';
 }
 return unknown||expired()?'unknown':'no_direct_win_found';
}

// END-MXNXT-001: one public self-KO counter ability, then a payable attack.
// Both branches share the proof budget; no hypothetical hand or second ability.
function previewAIReplyThreatWithAbilities(observation,actor,{expired=()=>false,limit=24,budget={remaining:limit}}={}){
 const direct=previewAIReplyThreat(observation,actor,{expired,limit,budget});
 if(direct==='win'||expired())return expired()?'unknown':direct;
 if(!observation?.referenceEffectValidation||observation.turnPlayer!==actor||observation.status!=='active'||
    observation.pendingReferenceChoice||observation.pendingPrizeSelection||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return 'unknown';
 const g=copy(observation),p=player(g,actor),o=opponent(g,actor);
 if(!p.active||!o.active||!Number.isSafeInteger(p.handCount)||p.handCount<0||p.handCount>120)return 'unknown';
 p.hand=Array.from({length:p.handCount},(_,i)=>({id:'ai-reply-hand:'+i,kind:'unknown'}));
 let unknown=direct==='unknown';
 for(const holder of field(p))for(const effect of enabledAbilities(g,holder)){
  if(expired())return 'unknown';
  const plan=effect.plan;
  if(plan?.mechanic!=='MASS_PLACE_COUNTERS'||plan.selfKnockout!==true||
     plan.commands?.join(',')!=='ADD_STATE,PLACE_DAMAGE_COUNTERS'||plan.target!=='choice'||
     plan.predicate||plan.discardSourceEnergy)continue;
  const req=requests(g,actor,holder,effect);
  if(req.length!==1||req[0].key!=='target'||req[0].kind!=='CARD'||req[0].min!==1||req[0].max!==1){unknown=true;continue;}
  for(const target of req[0].candidates){
   if(expired()||budget.remaining<=0)return 'unknown';
   if(!field(o).some(mon=>id(mon)===id(target))){unknown=true;continue;}
   budget.remaining--;
   const a={type:'use_ability',sourceInstanceId:id(holder),abilityId:effect.effectId,selections:{target:[id(target)]}};
   const pre=preflight(g,actor,a);
   if(expired())return 'unknown';
   if(!pre?.handled){unknown=true;continue;}
   if(pre.errors.length)continue;
   const hit=previewAITerminal(g,actor,a,{includeContinuation:true});
   if(expired())return 'unknown';
   if(!hit){unknown=true;continue;}
   if(hit.outcome==='win')return 'win';
   if(hit.outcome==='loss'||hit.outcome==='draw')continue;
   if(!hit.continuation){unknown=true;continue;}
   const follow=previewAIReplyThreat(hit.continuation,actor,{expired,limit,budget});
   if(expired())return 'unknown';
   if(follow==='win')return 'win';
   // More than one ability could still be required; do not prove safety.
   unknown=true;
  }
 }
 return unknown||expired()?'unknown':'no_direct_win_found';
}

// END-MXO7-001: bounded public counter-transfer chains. Every transition
// goes through the canonical engine, with no guessed evolution/hand identity.
// A truncated branch is unknown, never a proof that the position is safe.
function previewAIReplyThreatWithCounters(observation,actor,{expired=()=>false,limit=24,budget={remaining:limit},depth=0}={}){
 if(expired()||!observation?.referenceEffectValidation||observation.turnPlayer!==actor||observation.status!=='active'||
    observation.pendingReferenceChoice||observation.pendingPrizeSelection||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return 'unknown';
 const direct=previewAIReplyThreatWithAbilities(observation,actor,{expired,limit,budget});
 if(direct==='win'||expired())return expired()?'unknown':direct;
 const g=copy(observation),p=player(g,actor),o=opponent(g,actor);
 if(!p.active||!o.active||!Number.isSafeInteger(p.handCount)||p.handCount<0||p.handCount>120)return 'unknown';
 p.hand=Array.from({length:p.handCount},(_,i)=>({id:'ai-reply-hand:'+i,kind:'unknown'}));
 let uncertain=direct==='unknown';
 const candidates=[];
 for(const holder of field(p))for(const effect of enabledAbilities(g,holder)){
  const plan=effect.plan;
  if(plan?.mechanic!=='ADRENA_BRAIN'||plan.ownRocket||plan.commands?.join(',')!=='MOVE_DAMAGE_COUNTERS'||used(p,holder,effect))continue;
  for(const source of field(p))for(const target of field(o)){
   if(expired())return 'unknown';
   const max=Math.min(3,Math.floor((source.damage||0)/10));
   for(let count=max;count>=1;count--){
    const a={type:'use_ability',sourceInstanceId:id(holder),abilityId:effect.effectId,selections:{source:[id(source)],target:[id(target)],count}};
    const ko=(target.damage||0)+count*10>=target.hp;
    candidates.push({a,score:(ko?1000+100*(target.prizeCount??1):0)-4*Math.max(0,target.hp-(target.damage||0)-count*10)+(target===o.active?1:0)+count*10});
   }
  }
 }
 candidates.sort((a,b)=>b.score-a.score);
 for(const {a} of candidates){
  if(expired()||budget.remaining<=0)return 'unknown';
  budget.remaining--;
  const pre=preflight(g,actor,a);
  if(expired())return 'unknown';
  if(!pre?.handled){uncertain=true;continue;}
  if(pre.errors.length)continue;
  if(depth>=3){uncertain=true;continue;}
  const hit=previewAITerminal(g,actor,a,{includeContinuation:true,strictPublic:true});
  if(expired())return 'unknown';
  if(!hit){uncertain=true;continue;}
  if(hit.outcome==='win')return 'win';
  if(hit.outcome==='loss'||hit.outcome==='draw')continue;
  if(!hit.continuation){uncertain=true;continue;}
  const follow=previewAIReplyThreatWithCounters(hit.continuation,actor,{expired,limit,budget,depth:depth+1});
  if(expired())return 'unknown';
  if(follow==='win')return 'win';
  if(follow==='unknown')uncertain=true;
 }
 return uncertain?'unknown':'no_direct_win_found';
}

// Conditional public gust: one unknown hand card is hypothetically a Boss-like supporter.
function previewAIConditionalGustThreat(observation,actor,{expired=()=>false,limit=24}={}){
 if(expired()||!observation?.referenceEffectValidation||observation.status!=='active'||observation.phase!=='main'||
    observation.turnPlayer!==actor||observation.attackUsed||observation.pendingReferenceChoice||observation.pendingPrizeSelection||
    Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return 'unknown';
 const p=player(observation,actor),o=opponent(observation,actor);
 if(!p.active||!o.active||!Number.isSafeInteger(p.handCount)||p.handCount<0||p.handCount>120)return 'unknown';
 if(!p.handCount||!o.bench.length||observation.turnNumber===1||p.turnLimits?.supporterUsed||
    observation.referenceSupporterLock?.some(x=>x.playerId===actor&&x.turnNumber===observation.turnNumber))return 'not_applicable';
 if(trainerCoinActive(observation,actor))return 'unknown';
 const budget={remaining:limit};
 let unknown=false;
 for(const target of o.bench){
  if(expired()||budget.remaining<=0)return 'unknown';
  if(trainerEffectBlocked(observation,actor,target,'supporter'))continue;
  budget.remaining--;
  const g=copy(observation),own=player(g,actor),other=opponent(g,actor);
  try{
   // Canonical switch primitive; no invented hand or discard identity.
   const before=copy(g);
   chooseBenchSwitch(g,actor,other,id(target));
   own.handCount--;
   own.turnLimits||={};own.turnLimits.supporterUsed=true;
   if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||
      g.turnPlayer!==actor||id(other.active)!==id(target)||
      field(own).some(c=>enabledAbilities(g,c).some(a=>a.plan?.mechanic==='PASSIVE_OPPONENT_SWITCH_REACTION'))||
      g.history.slice(before.history.length).some(e=>privateAIPreviewCommands.has(e.details?.command))) {unknown=true;continue;}
   const v=previewAIReplyThreatWithCounters(g,actor,{expired,limit,budget});
   if(expired())return 'unknown';
   if(v==='win')return 'conditional_win';
   if(v==='unknown')unknown=true;
  }catch(_){unknown=true;}
 }
 return unknown||expired()?'unknown':'no_gust_win_found';
}

// END-MXO7-001: conditional ordinary evolution of a visible field Pokemon,
// plus its immediate typed deck-acceleration ability. Hypothetical prints
// come only from the public catalog, never the opponent's actual hand/deck.
// The result is deliberately NOT a public terminal proof.
function previewAIConditionalEvolutionThreat(observation,actor,{expired=()=>false,limit=24}={}){
 if(expired()||!observation?.referenceEffectValidation||observation.status!=='active'||observation.phase!=='main'||
    observation.turnPlayer!==actor||observation.attackUsed||observation.pendingReferenceChoice||observation.pendingPrizeSelection||
    Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.hand?.length||p.strategyDeckProfile))return 'unknown';
 const p=player(observation,actor),active=p.active;
 if(!active||!record(active)||!opponent(observation,actor).active||!Number.isSafeInteger(p.handCount)||p.handCount<0||p.handCount>120||
    !Number.isSafeInteger(p.deckCount)||p.deckCount<0||p.deckCount>60)return 'unknown';
 if(!p.handCount||observation.turnNumber<=2||handActionLocked(p,'evolve',observation.turnNumber))return 'not_applicable';
 const candidates=[],seen=new Set();
 for(const holder of field(p)){
  const base=record(holder);
  if(!base||holder.enteredTurn>=observation.turnNumber||holder.evolvedTurn===observation.turnNumber)continue;
  for(const print of records.values()){
  if(expired())return 'unknown';
  if(print.category!=='pokemon'||print.facts.stage!==base.facts.stage+1||print.facts.evolvesFrom!==base.name||
     !print.attacks?.every(a=>connected(a.plan))||!print.abilities?.every(a=>connected(a.plan)))continue;
  const acceleration=print.abilities.find(a=>a.plan?.origin==='evolve'&&a.plan.mechanic==='MASS_ENERGY_ROUTE'&&
    a.plan.zone==='deck'&&['self','own'].includes(a.plan.target)&&basicTypes.includes(a.plan.type)&&
    !a.plan.anyEnergy&&!a.plan.topWindow&&!a.plan.windowCount&&!a.plan.selfKnockout&&!a.plan.heal&&
    a.plan.commands?.join(',')==='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK');
  if(!acceleration)continue;
  const key=JSON.stringify([id(holder),print.name,print.facts,print.attacks.map(a=>[a.cost,a.damage,a.plan]),acceleration.plan]);
  if(seen.has(key))continue;
  seen.add(key);candidates.push({holderId:id(holder),print,acceleration});
  }
 }
 if(!candidates.length)return 'not_applicable';
 const budget={remaining:Math.max(0,Math.min(24,limit))};
 const opaque=(zone,n)=>Array.from({length:n},(_,i)=>({id:'ai-evo-hypothesis:'+zone+':'+i,kind:'unknown'}));
 const physical=(r,ident)=>({
  id:ident,name:r.deckName,kind:r.category,verified:true,
  verificationScope:'EXACT_REFERENCE_FACTS_NOT_DECK_ADOPTION',identityStatus:'UNCONFIRMED',
  validationReference:{officialCardId:String(r.officialCardId),officialName:r.name,set:r.set,cardNumber:r.cardNumber,
    imageSourceUrl:r.imageSourceUrl,sourceSha256:r.source.sha256,adopted:false},
  ...(r.category==='pokemon'?{...copy(r.facts),species:r.deckName,attacks:copy(r.attacks),abilities:copy(r.abilities)}:{energyType:r.facts.basicEnergyType||r.mainPlan?.energyType||r.name.match(/^基本([草炎水雷超闘悪鋼])エネルギー$/)?.[1]})
 });
 const redact=g=>{
  for(const side of g.players){side.deckCount=side.deck.length||side.deckCount;side.deck=[];side.prizeCards=[];side.hand=[];delete side.strategyDeckProfile;}
  delete g.referenceEffectPreview;return g;
 };
 let uncertain=false;
 // The only extra switch route here is a verified ordinary retreat, paid by
 // the visible active. Unknown switch cards are not assumed or examined.
 const evaluate=(state,holderId)=>{
  const direct=previewAIReplyThreatWithCounters(redact(copy(state)),actor,{expired,limit,budget});
  if(expired()||direct==='win')return expired()?'unknown':direct;
  const g=redact(copy(state)),side=player(g,actor);
  if(id(side.active)===holderId)return direct;
  if(!side.bench.some(c=>id(c)===holderId))return 'unknown';
  side.hand=opaque('hand',side.handCount);
  const retreat=pokemonActions(g,actor,id(side.active)).find(a=>a.kind==='retreat'&&a.action.benchInstanceId===holderId)?.action;
  if(!retreat)return direct;
  if(expired()||budget.remaining<=0)return 'unknown';
  budget.remaining--;
  const next=previewAITransition(g,actor,retreat,{tactical:true});
  if(!next||expired())return 'unknown';
  const reply=previewAIReplyThreatWithCounters(redact(next),actor,{expired,limit,budget});
  if(expired()||reply==='unknown'||direct==='unknown'&&reply!=='win')return 'unknown';
  return reply;
 };
 for(const {holderId,print,acceleration} of candidates){
  if(expired()||budget.remaining<=0)return 'unknown';
  budget.remaining--;
  const g=copy(observation),own=player(g,actor),card=physical(print,'ai-evo-hypothesis:evolution');
  own.hand=[card,...opaque('hand',p.handCount-1)];
  const a={type:'evolve',cardId:id(card),targetInstanceId:holderId};
  const next=previewAITransition(g,actor,a,{tactical:true});
  if(expired())return 'unknown';
  if(!next){uncertain=true;continue;}
  const evolved=player(next,actor),holder=field(evolved).find(c=>id(c)===holderId),plan=acceleration.plan;
  if(!holder){uncertain=true;continue;}
  // Without the energy search the evolved Pokemon may already be ready.
  const direct=evaluate(next,holderId);
  if(expired())return 'unknown';
  if(direct==='win')return 'conditional_win';
  if(direct==='unknown')uncertain=true;
  if(!p.deckCount)continue;
  const energy=[...records.values()].find(r=>r.category==='energy'&&r.mainPlan?.mechanic==='BASIC_ENERGY'&&
    (r.facts.basicEnergyType||r.mainPlan.energyType||r.name.match(/^基本([草炎水雷超闘悪鋼])エネルギー$/)?.[1])===plan.type);
  if(!energy){uncertain=true;continue;}
  const max=Math.min(p.deckCount,massRouteLimit(opponent(next,actor),plan),3);
  if(!Number.isInteger(max)||max<=0)continue;
  if(!massRouteTargets(next,evolved,holder,plan).includes(holder)){uncertain=true;continue;}
  // Assume up to the printed limit of matching basic Energy in an otherwise
  // opaque deck. Only the deterministic search/attachment is simulated.
  const branch=copy(next),bp=player(branch,actor);
  bp.deck=[...Array.from({length:max},(_,i)=>physical(energy,'ai-evo-hypothesis:energy:'+i)),...opaque('deck',p.deckCount-max)];
  const ids=bp.deck.slice(0,max).map(id),selections={energy:ids};
  if(plan.target!=='self')for(let i=0;i<(plan.multi?max:1);i++)selections['attachTo'+i]=[holderId];
  const move={type:'use_ability',sourceInstanceId:holderId,abilityId:acceleration.effectId,selections};
  const pre=preflight(branch,actor,move);
  if(expired())return 'unknown';
  if(!pre?.handled||pre.errors.length){uncertain=true;continue;}
  branch.referenceEffectPreview=true;
  publicAIPreviewGames.add(branch);
  try{
   execute(branch,actor,move);afterAction(branch,next,actor,move);
   if(branch.status!=='active'||branch.turnPlayer!==actor||branch.pendingReferenceChoice||branch.pendingPrizeSelection||
      branch.history.slice(next.history.length).some(e=>['DRAW','REVEAL','COIN_FLIP','CHECKUP_COIN_FLIP'].includes(e.details?.command))){uncertain=true;continue;}
   bp.deckCount=bp.deck.length;bp.handCount=bp.hand.length;
   const hit=evaluate(branch,holderId);
   if(expired())return 'unknown';
   if(hit==='win')return 'conditional_win';
   if(hit==='unknown')uncertain=true;
  }catch(_){uncertain=true;}
  finally{publicAIPreviewGames.delete(branch);}
 }
 return uncertain||expired()?'unknown':'no_evolution_win_found';
}

function previewAITerminal(observation,actor,action,{followup=null,includeReply=false,includeContinuation=false,includePromotionReplies=false,strictPublic=false}={}){
 if(!observation?.referenceEffectValidation||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=player(observation,actor);
 const type=action.type;
 const ability=type==='use_ability'&&record(field(own).find(mon=>id(mon)===action.sourceInstanceId))
   ?.abilities.find(a=>a.effectId===action.abilityId)?.plan;
 const attack=type==='attack_turn'&&attackForAction(observation,own.active,action)?.plan;
 // Effects needing hidden identities or chance cannot prove an outcome.
 const publicCommands=['ADD_STATE','PLACE_DAMAGE_COUNTERS','DAMAGE','DISCARD','ATTACH_ENERGY','SWITCH'];
 const publicMultiAttack=attack?.commands?.some(command=>['DAMAGE','PLACE_DAMAGE_COUNTERS','KNOCKOUT'].includes(command))&&
  attack.commands.every(command=>publicCommands.includes(command)||command==='KNOCKOUT')&&
  !attack.mechanic?.includes('COIN')&&!action.referenceTrainerCoinStart;
 // Public counter-transfer can trigger immediate KOs; use opaque prizes.
 const counter=ability?.mechanic==='ADRENA_BRAIN'&&!ability.ownRocket&&ability.commands?.join(',')==='MOVE_DAMAGE_COUNTERS'&&!action.referenceTrainerCoinStart;
 const eligible=type==='end_turn'||type==='discard_fossil'||counter||
   ability?.selfKnockout&&ability.commands.every(command=>publicCommands.includes(command))||
   attack&&previewAIAttack(observation,actor,action,{evaluateKnockout:true,publicEnergyMove:true}).exact;
 if(!eligible&&!publicMultiAttack)return null;
 const next=copy(observation);
 const opaque=(side,zone,count)=>Array.from({length:count},(_,i)=>({id:'ai-preview:'+side.id+':'+zone+':'+i,kind:'unknown'}));
 for(const side of next.players){
  if(!Number.isSafeInteger(side.deckCount)||side.deckCount<0||!Number.isSafeInteger(side.handCount)||side.handCount<0)return null;
  side.deck=opaque(side,'deck',side.deckCount);
  side.prizeCards=opaque(side,'prize',side.prizes);
  if(side.id!==actor)side.hand=opaque(side,'hand',side.handCount);
  if(side.prizeSlots){
   let index=0;
   side.prizeSlots=side.prizeSlots.map(slot=>slot?side.prizeCards[index++]?.id:null);
  }
 }
 publicAIPreviewGames.add(next);
 try{
  execute(next,actor,action);
  afterAction(next,observation,actor,action);
  // Full-pile selection remains deterministic. For reply forecasting only,
  // also resolve a mandatory partial selection when every slot is opaque
  // and the current attack is waiting only for the prize count.
  const publicSelfCounter=ability?.mechanic==='MASS_PLACE_COUNTERS'&&ability.selfKnockout===true&&ability.commands?.join(',')==='ADD_STATE,PLACE_DAMAGE_COUNTERS'&&ability.target==='choice'&&!ability.predicate&&!ability.discardSourceEnergy;
  let partialPrizeResolved=false;
  for(let i=0;i<2;i++){
   const pending=next.pendingPrizeSelection;
   if(!pending)break;
   const recipient=player(next,pending.playerId);
   let slots=recipient.prizeSlots?.flatMap((slot,i)=>slot?[i]:[])||[];
   if(pending.count!==recipient.prizes){
    const replyPrize=includeReply&&pending.playerId===actor&&next.referenceAttackTurnPending===actor;
    const abilityPrize=includeContinuation&&(publicSelfCounter||counter)&&!next.attackUsed;
    if(!(replyPrize||abilityPrize)||next.turnPlayer!==actor||next.pendingReferenceChoice||
       next.referenceHandResetAfterPrize||!Number.isSafeInteger(pending.count)||
       pending.count<=0||pending.count>=recipient.prizes||
       next.players.some(side=>side.faceUpPrizes?.some(Boolean)||Object.values(side.referenceFaceUpPrizes||{}).some(Boolean))||
       recipient.prizeCards.length!==recipient.prizes||slots.length!==recipient.prizes)break;
    const ids=new Set(recipient.prizeCards.map(c=>id(c)));
    if(ids.size!==recipient.prizes||recipient.prizeCards.some(c=>c.kind!=='unknown'||!id(c)?.startsWith('ai-preview:'+recipient.id+':prize:'))||
       new Set(slots.map(i=>recipient.prizeSlots[i])).size!==recipient.prizes||
       slots.some(i=>!ids.has(recipient.prizeSlots[i])))break;
    slots=slots.slice(0,pending.count);
    partialPrizeResolved=true;
   }
   const before=copy(next);
   functions().Core.takeSelectedPrizes(next,recipient.id,slots);
   afterAction(next,before,recipient.id,{type:'take_prizes',slots});
  }
  // Do not infer a result from a chance-dependent or hidden effect after
  // taking arbitrary opaque slots. Ordinary automatic draw uses opaque cards.
  if(strictPublic&&next.history.slice(observation.history.length).some(e=>['CHECKUP_COIN_FLIP','COIN_FLIP'].includes(e.details?.command)))return null;
  if((partialPrizeResolved||includeContinuation&&(publicSelfCounter||counter))&&next.history.slice(observation.history.length).some(e=>
     privateAIPreviewCommands.has(e.details?.command)||e.details?.command==='CHECKUP_COIN_FLIP'))return null;
  let outcome=next.status==='finished'?(next.winner===null?'draw':next.winner===actor?'win':'loss'):null;
  // For simultaneous KOs the remaining mandatory prize count, not card
  // identity, determines the two public victory conditions.
  const mandatory=next.pendingPrizeSelection;
  if(!outcome&&next.referenceSimultaneousKnockout===true&&mandatory&&!next.pendingReferenceChoice&&!next.referenceHandResetAfterPrize){
   const recipient=next.players.find(p=>p.id===mandatory.playerId);
   if(recipient&&Number.isInteger(mandatory.count)&&mandatory.count>0&&mandatory.count<=recipient.prizes){
    const scores=next.players.map(side=>Number(side.prizes-(side===recipient?mandatory.count:0)===0)+Number(field(opponent(next,side.id)).length===0));
    if(scores.some(Boolean))outcome=scores[0]===scores[1]?'draw':next.players[scores[0]>scores[1]?0:1].id===actor?'win':'loss';
   }
  }
  const pending=next.pendingPrizeSelection;
  const taken=own.prizes-player(next,actor).prizes+(pending?.playerId===actor?pending.count:0);
  const knockouts=next.history.slice(observation.history.length).filter(row=>row.type==='knockout');
  let follow=null;
  // Only a verified, nonterminal bench KO with unchanged active Pokemon
  // can be compared against the original attack. No hidden card is supplied.
  if(counter&&followup&&taken>0&&knockouts.length===1&&!outcome&&next.status==='active'&&
     !next.pendingPrizeSelection&&!next.pendingReferenceChoice&&next.turnPlayer===actor&&!next.attackUsed&&
     id(player(next,actor).active)===id(own.active)&&id(opponent(next,actor).active)===id(opponent(observation,actor).active)&&
     !next.history.slice(observation.history.length).some(e=>privateAIPreviewCommands.has(e.details?.command))){
   const projected=copy(next);
   for(const side of projected.players){
    side.deckCount=side.deck.length;side.handCount=side.hand.length;side.deck=[];side.prizeCards=[];
    if(side.id!==actor)side.hand=[];
   }
   const check=preflight(projected,actor,followup);
   if(check.handled&&!check.errors.length){
    const hit=previewAIAttack(projected,actor,followup,{evaluateKnockout:true,publicEnergyMove:true});
    if(hit.exact&&Number.isFinite(hit.damage))follow={damage:hit.damage,prizes:hit.prizes??0,win:hit.win===true};
   }
  }
  let reply=null;
  if(includeReply&&!outcome&&next.status==='active'&&next.turnPlayer!==actor&&next.turnNumber===observation.turnNumber+1&&
     !next.pendingReferenceChoice&&!next.pendingPrizeSelection&&!Object.hasOwn(next,'referenceRngState')){
   reply=copy(next);
   for(const side of reply.players){
    side.deckCount=side.deck.length;side.handCount=side.hand.length;
    side.deck=[];side.prizeCards=[];side.hand=[];delete side.strategyDeckProfile;
   }
  }
  // Optional bounded proof for a forced opposing promotion after a public
  // attack. All visible replacement choices must resolve; never choose one
  // on the opponent's behalf or inspect an actual prize/hand/deck identity.
  let promotionReplies=null;
  const choice=next.pendingReferenceChoice;
  if(includePromotionReplies&&includeReply&&!outcome&&type==='attack_turn'&&
     next.status==='active'&&!next.pendingPrizeSelection&&choice?.kind==='PROMOTE'&&
     choice.playerId===opponent(next,actor).id&&next.referenceAttackTurnPending===actor&&
     Array.isArray(choice.options)&&choice.options.length>0&&choice.options.length<=5&&
     !next.referenceHandResetAfterPrize&&!Object.hasOwn(next,'referenceRngState')&&
     !next.history.slice(observation.history.length).some(e=>privateAIPreviewCommands.has(e.details?.command)||e.details?.command==='CHECKUP_COIN_FLIP')){
   const rows=[];
   for(const target of choice.options){
    const branch=copy(next),before=copy(branch),who=choice.playerId;
    const a={type:'resolve_reference_choice',benchInstanceId:target};
    publicAIPreviewGames.add(branch);
    try{
     if(!player(branch,who).bench.some(c=>id(c)===target))break;
     const check=preflight(branch,who,a);
     if(!check?.handled||check.errors.length)break;
     execute(branch,who,a);
     afterAction(branch,before,who,a);
     if(branch.status!=='active'||branch.turnPlayer!==who||branch.turnNumber!==observation.turnNumber+1||
       branch.pendingReferenceChoice||branch.pendingPrizeSelection||Object.hasOwn(branch,'referenceRngState')||
       branch.history.slice(before.history.length).some(e=>privateAIPreviewCommands.has(e.details?.command)||e.details?.command==='CHECKUP_COIN_FLIP'))break;
     for(const side of branch.players){
      side.deckCount=side.deck.length;side.handCount=side.hand.length;
      side.deck=[];side.prizeCards=[];side.hand=[];delete side.strategyDeckProfile;
     }
     rows.push(branch);
    }catch(_){break;}
    finally{publicAIPreviewGames.delete(branch);}
   }
   if(rows.length===choice.options.length)promotionReplies=rows;
  }
  let continuation=null;
  if(includeContinuation&&(publicSelfCounter||counter)&&!outcome&&next.status==='active'&&next.turnPlayer===actor&&
     next.turnNumber===observation.turnNumber&&!next.attackUsed&&!next.pendingReferenceChoice&&!next.pendingPrizeSelection&&
     !next.referenceAttackTurnPending&&!Object.hasOwn(next,'referenceRngState')){
   continuation=copy(next);
   for(const side of continuation.players){
    side.deckCount=side.deck.length;side.handCount=side.hand.length;
    side.deck=[];side.prizeCards=[];side.hand=[];delete side.strategyDeckProfile;
   }
  }
  return {outcome,taken,knockouts:knockouts.length,...(follow?{follow}: {}),...(reply?{reply}:{}),...(promotionReplies?{promotionReplies}:{}),...(continuation?{continuation}:{})};
 }catch(_){/* The public projection could not resolve this action. */}
 finally{publicAIPreviewGames.delete(next);}
 return null;
}

function previewAITransition(observation,actor,action,{tactical=false}={}){
 if(!observation.referenceEffectValidation||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return null;
 if(!publicAIPreparation(observation,actor,action,tactical)||preflight(observation,actor,action).errors.length)return null;
 const next=copy(observation);
 // Reject incidental private operations, even if a new passive is later
 // added to a deterministic preparation path.
 const eventsBefore=next.history.length;
 publicAIPreviewGames.add(next);
 try{
  if(action.type==='bench_basic'){
   // The non-reference bench action is implemented by the canonical gateway,
   // not by execute(). Mirror its visible mutation after its full preflight.
   const p=player(next,actor),i=p.hand.findIndex(c=>id(c)===action.cardId&&c.kind==='pokemon'&&c.basic===true);
   assert(i>=0,'AI_BENCH_SOURCE_MISSING');
   const card=p.hand.splice(i,1)[0];
   p.bench.push({...card,cardId:id(card),name:card.name,hp:card.hp,damage:0,enteredTurn:next.turnNumber,energies:[],energyCards:[],attacks:copy(card.attacks||[])});
   next.history.push({turnNumber:next.turnNumber,player:actor,type:'bench_basic',details:{cardId:id(card)}});
  }else execute(next,actor,action);
  afterAction(next,observation,actor,action);
 }catch(_){return null;}
 finally{publicAIPreviewGames.delete(next);}
 if(next.turnPlayer!==actor||next.status!=='active'||next.pendingReferenceChoice||next.pendingPrizeSelection||
    next.history.slice(eventsBefore).some(e=>privateAIPreviewCommands.has(e.details?.command)))return null;
 const p=player(next,actor);
 p.handCount=p.hand.length;
 return next;
}
// Detect a newly payable, public counter-transfer ability without relying
// on the name of a particular Pokemon or inspecting private cards.
function publicCounterTransferReady(g,actor,holderId){
 if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return false;
 const p=player(g,actor),o=opponent(g,actor),holder=field(p).find(c=>id(c)===holderId);
 if(!holder||!o.active)return false;
 for(const a of enabledAbilities(g,holder)){
  if(a.plan?.mechanic!=='ADRENA_BRAIN'||a.plan.ownRocket)continue;
  for(const source of field(p).filter(c=>(c.damage||0)>=10)){
   const action={type:'use_ability',sourceInstanceId:holderId,abilityId:a.effectId,selections:{source:[id(source)],target:[id(o.active)],count:Math.min(3,Math.floor(source.damage/10))}};
   if(!preflight(g,actor,action).errors.length)return true;
  }
 }
 return false;
}
function previewAIRepeatedEnergyMoves(g,actor,limit=48){
 const p=player(g,actor);
 if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||Object.hasOwn(g,'referenceRngState')||
    g.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return [];
  const routes=[];
  routeSources: for(const source of field(p))for(const effect of enabledAbilities(g,source)){
   const plan=effect.plan;
   const base={type:'use_ability',sourceInstanceId:id(source),abilityId:effect.effectId};
   if(!publicRepeatedEnergyMove(plan,{selections:{energy:['probe']}}))continue;
   const {pool,targets}=attachedMovePool(p,opponent(g,actor),source,plan);
   const seen=new Set();
   for(const energy of pool)for(const target of targets){
    if(energy.containerId===id(target))continue;
    const key=JSON.stringify([energy.containerId,id(target),energy.energyType,energy.isSpecial?id(energy):'basic']);
    if(seen.has(key))continue;seen.add(key);
    const action={...base,selections:{energy:[id(energy)],...(!['self','ownActive'].includes(plan.target)?{moveTo0:[id(target)]}:{})}};
    if(!preflight(g,actor,action).errors.length)routes.push(action);
    if(routes.length>=Math.min(48,limit))break routeSources;
   }
  }
 return routes;
}
// Produce visible, canonical preparation alternatives, then interleave
// categories so a hand full of one kind of card cannot starve the search.
function previewAICounterTransferMoves(g,actor,limit=12){
 if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return [];
 const p=player(g,actor),o=opponent(g,actor),routes=[];
 const sources=field(p).filter(c=>(c.damage||0)>=10);
 const targets=field(o);
 for(const holder of field(p))for(const a of enabledAbilities(g,holder)){
  if(a.plan?.mechanic!=='ADRENA_BRAIN'||a.plan.ownRocket)continue;
  for(const source of sources)for(const target of targets){
   const count=Math.min(3,Math.floor(source.damage/10));
   if((target.damage||0)+count*10>=target.hp)continue;
   const action={type:'use_ability',sourceInstanceId:id(holder),abilityId:a.effectId,selections:{source:[id(source)],target:[id(target)],count}};
   if(!publicAIPreparation(g,actor,action,true)||preflight(g,actor,action).errors.length)continue;
   routes.push({action,rank:(target===o.active?30:0)+count*10+(source===p.active?15:0)});
  }
 }
 return routes.sort((a,b)=>b.rank-a.rank).slice(0,Math.max(0,Math.min(12,limit))).map(x=>x.action);
}
function previewAIDiversePreparations(g,actor,limit=16){
 const p=player(g,actor);
 if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||
    Object.hasOwn(g,'referenceRngState')||g.players.some(side=>side.deck?.length||side.prizeCards?.length||side.id!==actor&&side.hand?.length))return [];
 const groups=new Map(),seen=new Set(),energyTypes=new Set();
 const add=a=>{
  const k=JSON.stringify(a);
  if(seen.has(k)||!publicAIPreparation(g,actor,a,true)||preflight(g,actor,a).errors.length)return;
  seen.add(k);
  if(!groups.has(a.type))groups.set(a.type,[]);
  const list=groups.get(a.type);if(list.length<12)list.push(a);
 };
 for(const card of p.hand){
  const r=record(card);
  if(basicEnergy(card)&&!p.normalEnergyAttached&&!energyTypes.has(card.energyType)){
   energyTypes.add(card.energyType);
   for(const target of ['active',...p.bench.map((_,i)=>i)])add({type:'attach_energy',cardIndex:p.hand.indexOf(card),target});
  }else if(r?.category==='pokemon'&&r.facts.basic){
   add({type:'bench_basic',cardId:id(card)});
  }else if(r?.category==='pokemon'&&!r.facts.basic){
   for(const target of field(p))add({type:'evolve',cardId:id(card),targetInstanceId:id(target)});
  }
  for(const option of handOptions(g,actor,id(card))){
   if(!['play_item','play_supporter'].includes(option.action.type)||option.requests?.some(r=>r.hiddenUntilActivation))continue;
   add(completeAction(g,actor,option));
  }
 }
 for(const action of previewAICounterTransferMoves(g,actor,8))add(action);
 for(const source of field(p))for(const option of pokemonActions(g,actor,id(source))){
  if(!['retreat','ability'].includes(option.kind)||option.requests?.some(r=>r.hiddenUntilActivation))continue;
  add(option.kind==='ability'?completeAction(g,actor,option):option.action);
 }
 for(const route of previewAIRepeatedEnergyMoves(g,actor,24))add(route);
 const result=[],lists=[...groups.values()];
 for(let i=0;i<12&&result.length<limit;i++)for(const list of lists){
  if(list[i])result.push(list[i]);
  if(result.length>=limit)break;
 }
 return result;
}
function previewAIOptions(g,actor,{preparations=6,attacks=8,includeEffects=false,tactical=false,publicEnergyMove=false,diverse=false}={}){
 const p=player(g,actor),next=[],moves=[];
 for(const [attackIndex,effect] of usableAttacks(g,p.active).entries()){
  if(moves.length>=attacks)break;
  const a={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),
   ...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};
  const req=requests(g,actor,p.active,effect);
  if(publicEnergyMove&&effect.plan?.mechanic==='ATTACK_DISCARD_FIELD_BASIC')moves.push(...publicFieldEnergyPayments(g,actor,a,Math.min(12,attacks-moves.length)).slice(0,attacks-moves.length));
  else if(!req.length&&!preflight(g,actor,a).errors.length)moves.push(a);
  else if(publicEnergyMove&&(
   effect.plan?.mechanic==='ATTACK_DAMAGE_MOVE_ENERGY'&&req.length===2&&req.every(r=>!r.hiddenUntilActivation&&['energy','attachTo'].includes(r.key))||
   ['DISCARD_ONE_SELF_ENERGY_ATTACK','ATTACK_DISCARD_MULTIPLE_SELF_ENERGY'].includes(effect.plan?.mechanic)&&req.length===1&&req[0].key==='energy'&&!req[0].hiddenUntilActivation
  )){
   const selected=completeAction(g,actor,{action:a,requests:req});
   if(!preflight(g,actor,selected).errors.length)moves.push(selected);
  }
 }
 if(!preparations)return {next,moves};
 if(diverse&&tactical&&includeEffects)return {next:previewAIDiversePreparations(g,actor,preparations),moves};
 // Search the immediate route to an attack before considering bench setup.
 const energyTypes=new Set();
 for(const card of p.hand){
  if(next.length>=preparations)break;
  const r=record(card);
  if(basicEnergy(card)&&!p.normalEnergyAttached){
   if(includeEffects&&energyTypes.has(card.energyType))continue;
   energyTypes.add(card.energyType);
   const targets=['active'];
   if(tactical&&g.history?.at(-1)?.type==='bench_basic'&&p.bench.length)targets.push(p.bench.length-1);
   for(const target of targets){
    if(next.length>=preparations)break;
    const a={type:'attach_energy',cardIndex:p.hand.indexOf(card),target};
    if(publicAIPreparation(g,actor,a)&&!preflight(g,actor,a).errors.length)next.push(a);
   }
  }else if(r?.category==='pokemon'&&!r.facts.basic){
   const a={type:'evolve',cardId:id(card),targetInstanceId:id(p.active)};
   if(publicAIPreparation(g,actor,a)&&!preflight(g,actor,a).errors.length)next.push(a);
  }
 }
 if(includeEffects&&next.length<preparations)for(const card of p.hand){
  for(const option of handOptions(g,actor,id(card))){
   if(next.length>=preparations)break;
   if(!['play_item','play_supporter'].includes(option.action.type)||option.requests?.some(request=>request.hiddenUntilActivation))continue;
   const a=completeAction(g,actor,option);
   if(!publicAIPreparation(g,actor,a,tactical))continue;
   if(!preflight(g,actor,a).errors.length)next.push(a);
  }
  if(next.length>=preparations)break;
 }
 if(tactical&&includeEffects&&next.length<preparations)next.push(...previewAIRepeatedEnergyMoves(g,actor,Math.min(5,preparations-next.length)));
 if(next.length<preparations)for(const option of pokemonActions(g,actor,id(p.active))){
  if(next.length>=preparations)break;
  if(!['retreat','ability'].includes(option.kind))continue;
  const a=option.kind==='ability'?completeAction(g,actor,option):option.action;
  if(publicAIPreparation(g,actor,a,tactical)&&!preflight(g,actor,a).errors.length)next.push(a);
 }
 return {next,moves};
}
module.exports={rankPublicDamageSelections,publicExpectation,previewAIConditionalEvolutionThreat,previewAIConditionalGustThreat,previewAIReplyThreat:previewAIReplyThreatWithCounters,previewAITerminal,previewAICounterTransferMoves,publicCounterTransferReady,isFieldEnergyPaymentAttack,publicFieldEnergyPayments,publicScaledAttackAmount,previewAIDiversePreparations,previewAIRepeatedEnergyMoves,previewAITransition,previewAIOptions,previewAIFollowup,previewAIAttack,previewAIPublicCopy,previewAIPublicCopyWin,publicCopyAIDistance,effectiveTypes,markLiveCoinGame,activeKnockoutPrizeBonus,alternateEvolutionAllowed,openingAttackAllowed,earlyEvolutionAllowed,knockoutBatchDeferred,specialConditions,hasSpecialCondition,addSpecialCondition,removeSpecialCondition,clearSpecialConditions,fossilCandidate,putFossilFromZone,fossilInPlay,fossilStatusImmune,benchLimit,benchAuditLimit,stadiumActions,reduced,promoteReferenceBench,catalog,fullCatalog,referenceRecord:ident=>records.get(String(ident)),record,connected,preflight,handles,execute,refresh,afterAction,onEndTurn,pokemonActions,handOptions,completeAction,blockers,coverage,validateGame,projectView,plannedCommands,statuses,cardInfo,energyUnits,damage,damages,referenceChoiceAction};
