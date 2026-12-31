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
// Deficit of an attack against an explicit unit list (each unit is
// the list of types one attached Energy provides): typed costs are
// matched against units that can supply the type, colourless costs
// against whatever units remain — the same accounting deficit()
// performs for single-type basic Energy, generalized to the
// multi-type units Special Energy provides.
function unitsDeficit(mon,attack,units){
 if(!Array.isArray(attack?.cost)||!attack.cost.every(t=>types.has(t)||t==='C'||t==='無色'))return Infinity;
 const pool=units.map(u=>[...u]);
 let missing=0;
 for(const t of attack.cost.filter(t=>types.has(t))){
  const i=pool.findIndex(u=>u.includes(t));
  if(i<0)missing++;else pool.splice(i,1);
 }
 return missing+Math.max(0,attack.cost.filter(t=>!types.has(t)).length-pool.length);
}
function attachedUnits(mon,runtime){
 try{const u=runtime?.energyUnits?.(mon);if(Array.isArray(u))return u;}catch(_){}
 return (mon.energyCards||[]).filter(c=>!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&types.has(c.energyType)).map(c=>[c.energyType]);
}
// The units a Special Energy adds on this holder, counted by the
// shared runtime exactly as in battle (a team Energy adds two
// dual-type units on its team and nothing off it; a Stage-rainbow
// Energy adds rainbow units on its Stage and one colourless unit off
// it). Returns null when the runtime cannot count them, in which
// case the caller keeps the legacy score of 0.
function specialAttachmentUnits(c,m){
 let rt=null;try{rt=referenceRuntime();}catch(_){rt=null;}
 if(!rt||typeof rt.energyUnits!=='function'||!rt.record(c))return null;
 const before=attachedUnits(m,rt),after=attachedUnits({...m,energyCards:[...(m.energyCards||[]),c]},rt);
 if(after.length<=before.length)return [];
 const gain=after.map(u=>[...u]);
 for(const unit of before){
  const i=gain.findIndex(u=>u.length===unit.length&&u.every((t,j)=>t===unit[j]));
  if(i>=0)gain.splice(i,1);
 }
 return gain;
}
// Conditional/scaling damage (damage-counter-proportional, Bench snipes,
// count-scaled prints) makes a role a real attacker, not a wall, however
// weak its fixed swing is; the fixed printed number undervalues it.
function conditionalDamageAttack(attack){
 const mechanic=attack?.plan?.mechanic||'';
 return /^BENCH_.*DAMAGE$/.test(mechanic)||/COUNTER_DAMAGE|COUNT_DAMAGE/.test(mechanic)
  ||String(attack?.damage??'').includes('×')||/数×\d+ダメージ/.test(attack?.text||'');
}
function reliablePrintedDamage(attack){
 const chance=strategyModule()?.coinDamageProfile?.(attack);
 return chance?chance.minimum:(Number.parseInt(attack?.damage,10)||0);
}
function attachmentScore(a,p,o){
 const c=p.hand?.[a.cardIndex],m=a.target==='active'?p.active:p.bench?.[a.target];
 if(!c||!m)return 0;
 const special=Boolean(c.isSpecial||c.special||c.cardType==='SPECIAL_ENERGY');
 if(!special&&!types.has(c.energyType))return 0;
 // A Special Energy used to score 0 unconditionally, so the fallback
 // never attached one even when it completed an attack. It is now
 // scored by the units it actually adds on this holder (counted by
 // the shared runtime): no units added, no score; units that advance
 // an attack score on the same scale as a basic Energy.
 let gain=null,beforeUnits=null,gainTypes=null;
 if(special){
  gain=specialAttachmentUnits(c,m);
  if(!gain||!gain.length)return 0;
  let rt=null;try{rt=referenceRuntime();}catch(_){rt=null;}
  beforeUnits=attachedUnits(m,rt);
  gainTypes=new Set(gain.flat());
 }
 let best=0,knockout=false;for(const attack of m.attacks||[]){
  let before,after,typed;
  if(special){
   before=unitsDeficit(m,attack,beforeUnits);
   after=unitsDeficit(m,attack,beforeUnits.concat(gain));
   if(after>=before)continue;
   typed=attack.cost.some(t=>gainTypes.has(t));
  }else{
   before=deficit(m,attack);after=deficit(m,attack,c.energyType);if(after>=before)continue;
   typed=attack.cost.filter(t=>t===c.energyType).length>(m.energyCards||[]).filter(e=>!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&e.energyType===c.energyType).length;
  }
  best=Math.max(best,(after===0?120:after===1?85:45)+(a.target==='active'?20:0)+(typed?10:0)-after);
  const damage=reliablePrintedDamage(attack);
  if(a.target==='active'&&after===0&&Number.isFinite(damage)&&o?.active&&damage>=hp(o.active))knockout=true;
 }
 // A wall/support Pokemon with only weak attacks and no known evolution
 // in hand should not absorb the turn's Energy for a weak swing; hold it
 // for the main line. Disruption attacks, an Energy-gated Ability type
 // and a knockout this turn are exempt. Playtest 2026-12-21.
 const locks=['ITEM_LOCK','ATTACK_SUPPORTER_LOCK','ATTACK_HAND_ACTION_LOCK','ATTACK_LOCK_UNTIL_SWITCH','RETREAT_LOCK_ATTACK'];
 const bestDamage=Math.max(0,...(m.attacks||[]).map(reliablePrintedDamage));
 const evolutionInHand=(p.hand||[]).some(x=>x.kind==='pokemon'&&x.evolvesFrom&&(x.evolvesFrom===(m.species||m.name)));
 const abilityType=(m.abilities||[]).some(x=>{
  if(special){
   const covers=t=>gainTypes.has(t)&&!beforeUnits.some(u=>u.includes(t));
   return (x.plan?.type&&covers(x.plan.type))||(x.plan?.mechanic==='ADRENA_BRAIN'&&covers('悪'));
  }
  return (x.plan?.type===c.energyType||x.plan?.mechanic==='ADRENA_BRAIN'&&c.energyType==='悪')
   &&!(m.energyCards||[]).some(e=>e.energyType===c.energyType);
 });
 if((m.abilities||[]).some(x=>x.plan?.selfKnockout===true)&&!knockout&&!evolutionInHand)best-=90;
 // Charging a Bench reserve on a turn the Active already takes a
 // knockout is useful preparation, not wall parking.
 const knockoutReady=a.target!=='active'&&p.active&&o?.active&&(p.active.attacks||[]).some(x=>
  deficit(p.active,x)===0&&reliablePrintedDamage(x)>=hp(o.active));
 if(bestDamage<80&&!knockout&&!knockoutReady&&!evolutionInHand&&!abilityType
  &&p.strategyDeckProfile?.evolutionLines&&!(p.strategyDeckProfile.evolutionLines[m.species||m.name]>0)
  &&!(m.attacks||[]).some(x=>locks.includes(x.plan?.mechanic)||conditionalDamageAttack(x)))best-=90;
 return best;
}
function referenceRuntime(){try{return require('./pokeca_reference_effect_runtime');}catch(_){return require('./pokeca_reference_effect_runtime.cjs');}}
function strategyModule(){
 // The bundle's module loader leaves an empty exports object cached when
 // a load throws, so a returned module is only trusted when it actually
 // carries the estimate functions.
 for(const name of ['./pokeca_ai_strategy.cjs','./pokeca_ai_strategy']){
  try{const m=require(name);
   if(m&&typeof m.printedDamageEstimate==='function'&&typeof m.estimateDamageAgainst==='function')return m;
  }catch(_){}
 }
 return null;
}
function referenceRuntimeOrNull(){try{return referenceRuntime();}catch(_){return null;}}
// Shared printed-damage estimate, priced against the opposing Active with
// the strategy module's weakness/resistance rules — the same exceptions
// the engine preview applies (skip flags, Fairy Zone style grants,
// temporary weakness changes, multiplier Abilities). Used whenever the
// exact preview cannot price an attack; an estimate never proves a
// knockout. Returns null only when the attack itself is unknown.
function estimatePreview(g,p,o,a){
 const attack=p.active.attacks?.[a.attackIndex],target=o.active;
 if(!attack)return null;
 let strategy=strategyModule();
 if(!strategy)return null;
 const counts=typeof strategy.boardScaledCounts==='function'?strategy.boardScaledCounts(p,o,p.active,attack,referenceRuntimeOrNull()):null;
 const estimate=counts?strategy.printedDamageEstimate(attack,{counts,selfCounters:counts.selfCounters}):strategy.printedDamageEstimate(attack);
 if(estimate.kind==='none')return null;
 const adjust=raw=>{
  if(raw<=0||target.referenceProtection?.opponentTurn===g.turnNumber)return 0;
  let value=strategy.estimateDamageAgainst(g,p.active,target,attack,raw,referenceRuntimeOrNull());
  if(target.referenceDamageReduction?.turn===g.turnNumber)value=Math.max(0,value-target.referenceDamageReduction.amount);
  return value;
 };
 const damage=adjust(estimate.damage);
 // Chance is a separate tie-break / last resort, never added to the power
 // used to choose a development line or reported as a proven KO.
 const safeChance=estimate.coin&&!p.active.statusCondition&&!p.active.referenceNextCoinGate&&
  !attack.plan?.initialRecoil&&!attack.plan?.recoil&&!attack.plan?.selectedTarget&&attack.plan?.mechanic!=='ATTACK_COIN_PER_TARGET';
 const chanceToHit=safeChance?strategy.coinDamageChance(estimate.coin,1,adjust):null;
 const chanceToKO=safeChance?strategy.coinDamageChance(estimate.coin,hp(target),adjust):null;
 return {damage,exact:estimate.kind==='fixed'&&!attack.plan&&!attack.commands&&!p.active.statusCondition&&!p.active.referenceNextCoinGate,chanceToHit,chanceToKO};
}
function preview(g,p,o,a,{evaluateKnockout=false}={}){
 const unknown={damage:null,ko:false,win:false};
 if(!p.active||!o?.active)return unknown;
 let damage,exact,evaluated,chanceToHit=null,chanceToKO=null;
 if(g.referenceEffectValidation){
  try{evaluated=referenceRuntime().previewAIAttack(g,p.id,a,{evaluateKnockout});({damage,exact}=evaluated);
  }catch(_){return unknown;}
  if(!Number.isFinite(damage)){
   // The engine preview cannot price this attack (its damage depends on
   // choices or chance the preview does not resolve). Price it with the
   // shared estimate instead of letting it fall to a 1-damage swing in
   // the ranking below; the estimate never proves a knockout.
   const est=estimatePreview(g,p,o,a);
   if(est){damage=est.damage;exact=false;chanceToHit=est.chanceToHit;chanceToKO=est.chanceToKO;}
  }
 }else{
  const est=estimatePreview(g,p,o,a);
  if(!est)return unknown;
  damage=est.damage;exact=est.exact;chanceToHit=est.chanceToHit;chanceToKO=est.chanceToKO;
 }
 const ko=exact&&hp(o.active)>0&&damage>=hp(o.active),prizes=p.prizes??p.prizeCount;
 const win=ko&&(!o.bench?.length||(Number.isInteger(prizes)&&Number.isInteger(o.active.prizeCount)&&o.active.prizeCount>=prizes))&&!(o.active.abilities||[]).length&&!(o.active.tools||[]).length&&!o.active.referenceDelayedPrizeBonus;
 return {damage,ko,chanceToHit,chanceToKO,win:evaluateKnockout&&g.referenceEffectValidation?Boolean(evaluated?.win):win,prizes:evaluated?.prizes,revealCountUsed:evaluated?.revealCountUsed};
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
// A Supporter whose whole effect only modifies this turn's attacks
// (a damage boost, or bonus Prizes for an attack knockout this turn)
// does nothing on a turn when no attack it applies to can be used:
// playing it just spends the turn's Supporter. The type-order fallback
// in chooseBaseline is only reached when no available attack knocks
// out, so a Prize-bonus Supporter never pays there; a damage boost
// pays only when the Active can attack this turn and matches the
// boost's scope. General draw/search Supporters are unaffected, and an
// unknown plan keeps the legacy behaviour.
function supporterEffectiveThisTurn(g,p,a,attackActions){
 const card=p.hand?.find(c=>id(c)===a.cardId);
 if(!card)return true;
 let plan;
 if(g.referenceEffectValidation){try{plan=referenceRuntime().record(card)?.mainPlan;}catch(_){plan=null;}}
 else plan=card.mainPlan;
 if(!plan)return true;
 const commands=plan.commands||[];
 // A pure gust converts only through the attack that follows it:
 // with no attack action at all, or none whose printed damage can
 // reach the dragged target at all, the Supporter is spent for
 // nothing (2026-12-29 playtest, tournament decks; the main
 // strategy judges the same axis with exact estimates).
 const pureGust=commands.length>0&&commands.every(c=>c==='FORCE_SWITCH');
 if(pureGust){
  const o=g.players.find(s=>s.id!==p.id);
  if(!(o?.bench||[]).length)return false;
  if(!attackActions.length)return false;
  const estimate=strategyModule()?.printedDamageEstimate;
  const target=(o.bench||[]).find(c=>id(c)===a.selections?.bench?.[0]);
  if(estimate&&target&&hp(target)>0){
   const canDamage=attackActions.some(act=>{
    const atk=p.active?.attacks?.[act.attackIndex];
    return atk&&(estimate(atk).damage||0)>0;
   });
   if(!canDamage)return false;
  }
  return true;
 }
 const damageBoost=commands.length>0&&commands.every(c=>c==='MODIFY_DAMAGE');
 const prizeBonus=plan.mechanic==='TRAINER_ATTACK_PRIZE_BONUS';
 if(!damageBoost&&!prizeBonus)return true;
 if(prizeBonus)return false;
 if(!attackActions.length||!p.active)return false;
 if(plan.mechanic==='BOOST_EX_DAMAGE_THIS_TURN')return (p.active.prizeCount??1)>=2;
 if(plan.scope==='nonRule')return (p.active.prizeCount??1)<=1;
 if(plan.scope==='mega')return (p.active.prizeCount??1)>=3;
 return true;
}
// Prize selection (2026-12-28 base audit H11). Taking prizes used to
// return the first enumerated slot combination unconditionally, so which
// cards the AI gained was pure slot order. Prizes are face-down, so this
// policy may only use public information: the prizes an effect already
// turned face-up (the observation's faceUpPrizes, carrying only a name
// and print id, resolved through the player's own deck profile or the
// reference records), the player's own visible cards, and the registered
// deck profile. A known prize card is worth what it does for the current
// position — it unlocks an evolution a field Pokemon is waiting for that
// the hand cannot already supply, or it pays the last Energy an attack
// still needs — and a face-down slot is worth the average of that same
// value over the cards not yet accounted for (profile inventory minus
// hand / field / discard / face-up prizes). Cards that fill no current
// need share one floor value, so with nothing needed the choice stays
// the legacy first combination. Hidden prize identities are never read.
const PRIZE_FLOOR=0.5;
function prizeEstimateDamage(attack){
 const strategy=strategyModule();
 const est=strategy?strategy.printedDamageEstimate(attack):null;
 if(est&&Number.isFinite(est.damage))return est.damage;
 const parsed=Number.parseInt(attack?.damage,10);
 return Number.isFinite(parsed)?parsed:0;
}
function prizeEvolutionBonus(p,evolvesFrom,potential,handCopies){
 if(!evolvesFrom)return 0;
 const targets=[p.active,...(p.bench||[])].filter(m=>m&&(m.species||m.name)===evolvesFrom);
 if(!targets.length||targets.length-handCopies<=0)return 0;
 const developed=targets.some(m=>m===p.active||(m.energyCards||[]).length>0)?1:0;
 return 3.5+Math.min(2,Math.max(0,potential)/80)+developed;
}
function prizeEnergyBonus(p,energyType){
 if(!types.has(energyType))return 0;
 let best=0;
 for(const mon of [p.active,...(p.bench||[])].filter(Boolean)){
  for(const attack of mon.attacks||[]){
   const before=deficit(mon,attack),after=deficit(mon,attack,energyType);
   if(!Number.isFinite(before)||after>=before)continue;
   best=Math.max(best,after===0?3.5+Math.min(1.5,prizeEstimateDamage(attack)/100):1.5);
  }
 }
 return best;
}
function prizeCardPlan(g,c){
 if(c?.mainPlan)return c.mainPlan;
 if(g?.referenceEffectValidation){try{return referenceRuntime().record(c)?.mainPlan||null;}catch(_){return null;}}
 return null;
}
function prizeKnownValue(g,p,c){
 if(!c?.kind)return PRIZE_FLOOR;
 let bonus=0;
 if(c.kind==='pokemon'&&c.evolvesFrom){
  const handCopies=(p.hand||[]).filter(h=>h.name===c.name).length;
  const potential=Math.max(0,...(c.attacks||[]).map(prizeEstimateDamage));
  bonus=prizeEvolutionBonus(p,c.evolvesFrom,potential,handCopies);
 }else if(c.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'){
  bonus=prizeEnergyBonus(p,c.energyType);
 }else if(c.kind==='pokemon'){
  const species=c.species||c.name;
  const onField=[p.active,...(p.bench||[])].some(m=>m&&(m.species||m.name)===species);
  if(!onField&&(p.strategyDeckProfile?.evolutionLines?.[species]||0)>0)bonus=1.5;
 }else if(c.kind==='trainer'){
  const plan=prizeCardPlan(g,c);
  if((plan?.commands||[]).some(x=>x==='DRAW'||x==='SEARCH_DECK'))
   bonus=(p.hand||[]).length<=2?2.5:(p.hand||[]).length<=4?1.2:0.3;
 }
 return PRIZE_FLOOR+bonus;
}
// Face-up prize entries in the observation are only {name, officialCardId}.
// Resolve them to a card shape from public sources only: the reference
// record for that print, or the player's own registered deck profile.
function prizeResolveFaceUp(g,p,entry){
 if(!entry)return null;
 if(entry.kind)return entry;
 try{
  const rec=referenceRuntime().referenceRecord?.(entry.officialCardId);
  if(rec)return {kind:rec.category,name:rec.name,species:rec.name,
   evolvesFrom:rec.facts?.evolvesFrom||null,
   energyType:rec.energyType||rec.facts?.energyType||rec.mainPlan?.energyType,
   attacks:rec.attacks||[],mainPlan:rec.mainPlan||null};
 }catch(_){}
 const inventory=p.strategyDeckProfile?.inventory;
 if(Array.isArray(inventory)){
  const hit=inventory.find(x=>x.print===String(entry.officialCardId))||inventory.find(x=>x.name===entry.name);
  if(hit)return {kind:hit.kind,name:hit.name,species:hit.name,evolvesFrom:hit.from||null,
   energyType:hit.energyType,attacks:hit.power?[{damage:String(hit.power)}]:[],mainPlan:null};
 }
 return {name:entry.name};
}
function prizeUnknownExpectation(g,p){
 const profile=p.strategyDeckProfile;
 if(!profile||profile.size!==60||!Array.isArray(profile.inventory))return PRIZE_FLOOR;
 const keyOf=c=>[c?.kind||'',c?.species||c?.name||'',c?.evolvesFrom||'',c?.energyType||''].join('|');
 const remaining=new Map();
 const add=c=>{if(c)remaining.set(keyOf(c),(remaining.get(keyOf(c))||0)+1);};
 for(const c of p.hand||[])add(c);
 for(const m of [p.active,...(p.bench||[])].filter(Boolean)){add(m);for(const e of m.energyCards||[])add(e);}
 for(const c of p.discard||[])add(c);
 for(const c of p.faceUpPrizes||[])add(prizeResolveFaceUp(g,p,c));
 let total=0,weighted=0;
 for(const entry of profile.inventory){
  const key=keyOf({kind:entry.kind,species:entry.name,name:entry.name,evolvesFrom:entry.from,energyType:entry.energyType});
  const accounted=remaining.get(key)||0;
  const unknown=Math.max(0,(entry.count||0)-accounted);
  remaining.set(key,Math.max(0,accounted-(entry.count||0)));
  if(!unknown)continue;
  let value=PRIZE_FLOOR;
  if(entry.kind==='energy')value=PRIZE_FLOOR+prizeEnergyBonus(p,entry.energyType);
  else if(entry.kind==='pokemon'&&entry.from){
   const handCopies=(p.hand||[]).filter(h=>h.name===entry.name).length;
   value=PRIZE_FLOOR+prizeEvolutionBonus(p,entry.from,entry.power||0,handCopies);
  }else if(entry.kind==='pokemon'){
   const onField=[p.active,...(p.bench||[])].some(m=>m&&(m.species||m.name)===entry.name);
   if(!onField&&(profile.evolutionLines?.[entry.name]||0)>0)value=PRIZE_FLOOR+1.5;
  }
  total+=unknown;weighted+=unknown*value;
 }
 return total>0?weighted/total:PRIZE_FLOOR;
}
function choosePrizeSelection(g,p,legalActions){
 const actions=legalActions.filter(a=>a.type==='take_prizes');
 if(!actions.length)return null;
 const faceUp=Array.isArray(p.faceUpPrizes)?p.faceUpPrizes:[];
 const expected=prizeUnknownExpectation(g,p);
 let best=null,bestScore=-Infinity;
 for(const a of actions){
  let score=0;
  for(const slot of a.slots||[])score+=faceUp[slot]?prizeKnownValue(g,p,prizeResolveFaceUp(g,p,faceUp[slot])):expected;
  if(score>bestScore){bestScore=score;best=a;}
 }
 return best;
}
function chooseBaseline({legalActions,observation:g,preAttackPreparation=false}){
 if(!Array.isArray(legalActions)||!legalActions.length)throw Error('No legal AI candidates: cannot invent PASS or end_turn');
 const actor=g?.pendingPrizeSelection?.playerId||g?.pendingReferenceChoice?.playerId||g?.turnPlayer;
 const p=g?.players?.find(x=>x.id===actor),o=g?.players?.find(x=>x.id!==actor);
 if(!p)return legalActions[0];
 if(g.pendingPrizeSelection)return choosePrizeSelection(g,p,legalActions)||legalActions[0];
 if(g.pendingReferenceChoice)return legalActions[0];
 const actions=t=>legalActions.filter(a=>a.type===t);
 const ranked=actions('attack_turn').map(a=>({a,...preview(g,p,o,a)})).sort((a,b)=>Number(b.win)-Number(a.win)||Number(b.ko)-Number(a.ko)||((a.ko&&b.ko&&a.revealCountUsed!==undefined&&b.revealCountUsed!==undefined)?a.revealCountUsed-b.revealCountUsed:0)||(b.damage??1)-(a.damage??1)||(b.chanceToKO??0)-(a.chanceToKO??0)||(b.chanceToHit??0)-(a.chanceToHit??0));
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
 const attachments=actions('attach_energy').sort((a,b)=>attachmentScore(b,p,o)-attachmentScore(a,p,o));
 if(attachments[0]&&attachmentScore(attachments[0],p,o)>=80)return attachments[0];
 const retreats=actions('retreat').map(a=>{const target=p.bench?.find(c=>id(c)===a.benchInstanceId);return {a,target,ready:target&&(g.referenceEffectValidation?(followup(a)?.damage??0)>0:readiness(target)===0),cost:a.energyIds?.length??Infinity};}).filter(x=>x.ready).sort((a,b)=>a.cost-b.cost||hp(b.target)-hp(a.target));
 if(retreats.length&&!best?.ko&&(!best||best.damage===0)&&retreats[0].cost<=2)return retreats[0].a;
 if(best&&best.damage!==0)return best.a;
 if(best){const effect=p.active?.attacks?.[best.a.attackIndex];
  if(effect?.plan&&effect.plan.mechanic!=='VANILLA_DAMAGE'){
   // A non-vanilla plan is not automatically worth the turn: price the
   // effect on this board with the same ruler the main strategy uses
   // (attackPlanBonus). An effect that does nothing here — a hand
   // refresh that gains no cards, a heal with nothing damaged, a
   // status the target already has — must not pre-empt the fallback
   // order below; the attack stays reachable through the final return
   // when it is the only legal action. When the ruler cannot price
   // the effect at all, keep the legacy early return.
   let priced=null;const strategy=strategyModule();
   if(strategy){try{priced=strategy.attackPlanBonus(g,actor,best.a,referenceRuntime());}catch(_){priced=null;}}
   if(priced===null||priced>0)return best.a;
  }}
 for(const type of ['evolve','bench_basic','attach_energy','play_item','play_supporter','play_stadium','use_ability','end_turn']){
  const candidates=type==='attach_energy'?attachments.filter(a=>attachmentScore(a,p,o)>60)
   :type==='play_supporter'?actions(type).filter(a=>supporterEffectiveThisTurn(g,p,a,actions('attack_turn')))
   :actions(type);
  if(type==='end_turn'&&best?.chanceToHit>0)return best.a;
  if(candidates.length)return candidates[0];
 }
 return best?.a||legalActions[0];
}
function choosePreparationCandidate(input){return chooseBaseline({...input,preAttackPreparation:true});}

// Boss's Orders target value (2026-12-28 base audit H4). The old rank
// was remaining HP only (215 - min(130, hp)), which dragged out the
// cheapest damaged Basic and ignored what the target becomes: a
// developing evolution line, an Energy-loaded attacker, or a Bench
// engine Ability is worth removing even at full HP. General form from
// public print/field data only, never card names: extra Prizes beyond
// the first, the target's grown attack potential (its own attacks and
// its publicly revealed evolution, each discounted by the Energy
// still missing to pay for them), attached Energy, and a Bench engine
// Ability, discounted by remaining HP. The followup comparison in
// chooseStandardCandidate is unchanged.
// The rank is gated on the followup attack (2026-12-29 playtest,
// tournament decks): a gust converts only through this turn's attack,
// so with no payable attack that can damage anything the rank is 0,
// a target the attack can knock out earns the knockout itself on
// top of its removal value, and a target it cannot finish is
// discounted when another opposing Pokemon could have been knocked
// out instead. The followup is judged with the printed estimate and
// the basic-Energy deficit, the same approximations this policy
// uses elsewhere; the main strategy judges it exactly.
const BOSS_ENGINE_COMMANDS=['DRAW','SEARCH_DECK','ATTACH_ENERGY','MOVE_DAMAGE_COUNTERS','PLACE_DAMAGE_COUNTERS'];
function bossTargetRank(p,o,action){
 const target=o.bench.find(c=>id(c)===action.selections?.bench?.[0]);
 if(!target)return 0;
 const estimate=strategyModule()?.printedDamageEstimate;
 let followup=null;
 if(estimate&&p?.active){
  followup=0;
  for(const attack of p.active.attacks||[]){
   if(deficit(p.active,attack)>0)continue;
   followup=Math.max(followup,estimate(attack).damage||0);
  }
  if(followup<=0)return 0;
 }
 let grown=0;
 if(estimate){
  const potential=(mon,attack)=>{const missing=deficit(mon,attack);const factor=missing<=0?1:missing===1?0.55:0.3;return (estimate(attack).damage||0)*factor;};
  for(const attack of target.attacks||[])grown=Math.max(grown,potential(target,attack));
  const species=target.species||target.name,revealed=new Map();
  for(const card of [...(o.hand||[]),...(o.discard||[]),o.active,...(o.bench||[])].filter(Boolean))
   if(card.evolvesFrom===species&&!revealed.has(card.name))revealed.set(card.name,card);
  for(const evo of revealed.values()){
   const carrier={...evo,energyCards:target.energyCards||[]};
   for(const attack of evo.attacks||[])grown=Math.max(grown,potential(carrier,attack));
  }
 }
 const engine=(target.abilities||[]).some(a=>(a.plan?.commands||[]).some(c=>BOSS_ENGINE_COMMANDS.includes(c)))?30:0;
 const base=96+((target.prizeCount??1)-1)*48+Math.min(48,grown*0.22)+(target.energyCards||[]).length*8+engine-Math.min(36,hp(target)*0.18);
 if(followup===null)return base;
 if(followup>=hp(target))return base+40;
 const knockoutElsewhere=[o.active,...(o.bench||[])].some(c=>c&&c!==target&&hp(c)>0&&followup>=hp(c));
 return knockoutElsewhere?base*0.45:base;
}
// Release candidate. The current standard policy remains the benchmark control.
function rankPreparation(g,p,o,action,legalActions){
 const planSource=action.type==='use_ability'?[p.active,...p.bench].find(c=>id(c)===action.sourceInstanceId):
  p.hand.find(c=>id(c)===action.cardId);
 if(action.type==='evolve'){
  const target=[p.active,...p.bench].find(c=>id(c)===action.targetInstanceId);
  return target?85+Math.min(25,Math.max(0,(planSource?.hp||0)-target.hp)/3)+(target===p.active?15:0):0;
 }
 if(action.type==='attach_energy'){
  const score=attachmentScore(action,p,o);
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
 if(plan.mechanic==='BOSS')return bossTargetRank(p,o,action);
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
