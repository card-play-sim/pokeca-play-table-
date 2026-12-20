"use strict";
// Local, read-only execution worker. Never calls a model API or edits engine/card data.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  B = require("./shared-effect-batch.cjs");
const bundle = fs.readFileSync("ui/engine.bundle.js", "utf8"),
  context = { window: {}, console, performance, Math, setTimeout };
vm.runInNewContext(bundle, context);
const E = context.window.Pokeca;
const pairedStadiumScenario=require("../../tests/fixtures/paired-stadium-scenario.cjs");
const prismPrints=E.getReferenceEffectCatalog().officialPrismPrints||{};
const hasPrism=(r,tag)=>prismPrints[tag]?.includes(r?.officialCardId)===true;
const extension = JSON.parse(
  fs.readFileSync("data/effect-extensions/compiled.json"),
);
assert.deepEqual(
  require("../build-effect-extensions.cjs").build(
    JSON.parse(fs.readFileSync("data/effect-extensions/intake.json")),
  ),
  extension,
);
const S = vm.runInNewContext(
    fs.readFileSync("tests/fixtures/control-005-scenarios.js", "utf8"),
    { console },
  ),
  fixed = JSON.parse(fs.readFileSync("data/fixed-test-decks.json"));
const F9 = require("../../tests/fixtures/control-009-scenarios.cjs")(E),
  F10 = require("../../tests/fixtures/control-010-scenarios.cjs")(E),
  records = new Map(
    E.getReferenceEffectCatalog({ includeExtensions: true }).records.map(
      (r) => [r.officialCardId, r],
    ),
  );
const legacy = E.getReferenceEffectCatalog({
  includeExtensions: true,
}).records.filter((r) =>
  ["DRAW_CARDS", "HEAL_DAMAGE", "COIN_FORCE_SWITCH"].includes(
    r.mainPlan?.mechanic,
  ),
);
const fileDigests = [
  "ui/engine.bundle.js",
  "engine/pokeca_reference_effect_runtime.cjs",
  "engine/reference-effect-plans.cjs",
  "scripts/lib/shared-effect-engine-worker.cjs",
  "tests/fixtures/control-005-scenarios.js",
  "tests/fixtures/attack-final-worker-integration-20261202.cjs",
  "tests/fixtures/ability-final-worker-integration-20261203.cjs",
  "tests/fixtures/final-six-engine-legal-20261205.cjs",
  "tests/fixtures/final-four-energy-legal-20261205.cjs",
  "tests/fixtures/final-two-energy-release-adapter-20261205.cjs",
  "tests/fixtures/ability-ace-lock-legal-20261203.cjs",
  "tests/fixtures/ability-life-bind-legal-20261203.cjs",
  "tests/fixtures/ability-light-wings-legal-20261203.cjs",
  "tests/fixtures/ability-bench-reload-legal-20261203.cjs",
  "tests/fixtures/ability-hand-peek-legal-20261203.cjs",
  "tests/fixtures/ability-tera-cost-legal-20261203.cjs",
  "tests/fixtures/ability-weakness-multiplier-legal-20261203.cjs",
  "tests/fixtures/ability-mighty-change-legal-20261203.cjs",
  "tests/fixtures/ability-bench-self-top-legal-20261203.cjs",
  "tests/fixtures/ability-rotom-tool-cap-legal-20261203.cjs",
  "tests/fixtures/ability-dual-type-legal-prints-20261202.cjs",
  "tests/fixtures/ability-sync-body-legal-20261202.cjs",
  "tests/fixtures/attack-final-copy-20261202.cjs",
  "tests/fixtures/attack-final-50914-20261202.cjs",
  "tests/fixtures/paired-stadium-scenario.cjs",
  "tests/fixtures/control-009-scenarios.cjs",
  "tests/fixtures/control-010-scenarios.cjs",
  "data/fixed-test-decks.json",
  "data/effect-extensions/compiled.json",
].map((p) => [p, B.hash(fs.readFileSync(p))]);
function port(game) {
  let current = game;
  const p = E.createUIPort({
    getGame: () => current,
    setGame: (g) => (current = g),
  });
  const r = p.loadGame(game);
  assert(r.ok, JSON.stringify(r));
  return p;
}
function batchSearchCandidate(c,plan){
 const r=E.getReferenceEffectRecord(c),pokemon=c.kind==='pokemon',typed=pokemon&&r?.facts.types?.includes(plan.type),basic=c.kind==='energy'&&!c.isSpecial&&['草','炎','水','雷','超','闘','悪','鋼'].includes(c.energyType);
 if(plan.mechanic==='SEARCH_BASIC_TO_BENCH_ATTACK')return pokemon&&r?.facts.basic&&(!plan.type||typed)&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.nameExact||r.name===plan.nameExact);
 if(plan.filter==='any')return true;
 if(plan.filter==='basicEnergy')return basic;
 if(plan.filter==='typedBasicEnergy')return basic&&c.energyType===plan.type;
 if(plan.filter==='typedPokemon')return typed;
 if(plan.filter==='typedPokemonOrBasicEnergy')return typed||basic&&c.energyType===plan.type;
 if(plan.filter==='typedPokemonOrStadium')return typed||r?.category==='stadium';
 return r?.category===plan.filter;
}
function moveMegaFixtureToHand(side,c){
 const stack=c.evolutionCards||[];
 const base={...(stack.length?c.validationBase:c),id:c.id};
 if(stack.length)assert(c.validationBase,'MISSING_MEGA_FIXTURE_BASE');
 for(const key of ['cardId','damage','energyCards','energies','tools','evolutionCards','enteredTurn','evolvedTurn','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow','validationBase'])delete base[key];
 side.bench.splice(side.bench.indexOf(c),1);
 side.hand.push(base,...stack,...(c.energyCards||[]),...(c.tools||[]));
}
function scopedBoostAttack(r,scope){
 if(!r?.facts?.basic||r.abilities?.length)return null;
 return r.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)||(
  scope==='mega'&&verifiedMegaRecord(r)?r.attacks.find(a=>a.plan?.mechanic==='CONDITIONAL_ATTACK_BONUS'&&a.plan.predicate==='ownBenchDamaged'&&a.plan.base>0):null);
}
function boardSupporterMatches(record,plan){
 return record?.category==='supporter'&&(plan.supporterPrism?hasPrism(record,plan.supporterPrism):plan.contains?record.name.includes(plan.name):record.name===plan.name);
}
function inspectedRecordMatches(record,plan){
 const category=record?.category;
 return plan.filter==='basicPokemon'?category==='pokemon'&&record.facts.basic&&
  (plan.maxHp===undefined||record.facts.hp<=plan.maxHp):
  plan.filter==='any'||plan.filter==='itemTool'&&['item','tool'].includes(category)||plan.filter===category;
}
function recoveryRecordAllowed(r,plan){return !(plan.zone==='discard'&&['hand','deck'].includes(plan.destination)&&r?.mainPlan?.discardRecoveryForbidden);}
function massTransferCandidate(c,plan){
 const r=E.getReferenceEffectRecord(c);
 if(!recoveryRecordAllowed(r,plan))return false;
 if(plan.maxHp!==undefined&&!(r?.facts?.hp<=plan.maxHp))return false;
 if(plan.category==='pokemonOrBasicEnergy')return c.kind==='energy'&&!c.isSpecial?(!plan.energyType||c.energyType===plan.energyType):r?.category==='pokemon'&&(!plan.type||r.facts.types.includes(plan.type))&&(!Number.isInteger(plan.stage)||r.facts.stage===plan.stage)&&(!plan.team||r.name.startsWith(plan.team+'の'));
 if(plan.names&&!plan.names.includes(r?.name))return false;
 if(plan.nameExact&&r?.name!==plan.nameExact)return false;
 if(plan.retreatCost!==undefined&&r?.facts?.retreatCost!==plan.retreatCost)return false;
 if(plan.resistanceType&&!r?.facts?.resistance?.types?.includes(plan.resistanceType))return false;
 if(plan.category==='any')return !!r;
 if(plan.nameContains&&(!r||!r.name.includes(plan.nameContains)))return false;
 if(plan.category==='categorySet')return plan.categories.includes(r?.category);
 if(plan.energyTypes&&(c.kind!=='energy'||c.isSpecial||!plan.energyTypes.includes(c.energyType)))return false;
 if(plan.category==='basicEnergy')return c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
 if(plan.category==='trainer')return ['item','supporter','tool','stadium'].includes(r?.category);
 if(r?.category!==plan.category)return false;
 if(plan.type&&!r.facts.types?.includes(plan.type))return false;
 if(plan.stage==='evolved'&&!(r.facts.stage>0))return false;
 if(Number.isInteger(plan.stage)&&r.facts.stage!==plan.stage)return false;
 if(plan.team&&!r.name.startsWith(plan.team+'の'))return false;
 return true;
}
// Try every eligible physical print in deterministic priority order.
// ensure() is transactional on failure; no fabricated cards or failed
// reservations may enter a fixture. A failed preferred print is not proof
// that the requested resource cannot be constructed.
function firstReservable(candidates,predicate,ensure,excludedId){
 const seen=new Set();
 for(const record of candidates){
  if(!record||record.officialCardId===excludedId||seen.has(record.officialCardId))continue;
  seen.add(record.officialCardId);
  if(predicate(record)&&ensure(record))return record;
 }
 return null;
}
// Each requirement consumes a distinct physical card, even when two
// requirements refer to the same registered print in different zones.
function requiredCopies(requirements,side,printId){
 return 1+requirements.filter(r=>r.side===side&&r.printId===printId).length;
}
// Use only fully compiled registered physical Pokemon for discard proofs.
function registeredDiscardAbility(record,name){
 return record?.category==='pokemon'&&record.attacks.length>0&&record.attacks.every(a=>a.plan)&&record.abilities.every(a=>a.plan)&&record.abilities.some(a=>a.name===name);
}
// Select exactly the printed cost from real attached basic Energy; no
// special-energy unit assumptions or manufactured cards in this fixture.
function exactBasicAttackPayment(cards,cost){
 const pool=cards.filter(c=>c.kind==='energy'&&!c.isSpecial),paid=[];
 for(const type of [...cost.filter(t=>t!=='無色'),...cost.filter(t=>t==='無色')]){
  const i=pool.findIndex(c=>type==='無色'||c.energyType===type);
  if(i<0)return null;
  paid.push(pool.splice(i,1)[0]);
 }
 return paid;
}
// A complete evolution line is a single reservation transaction. Restore
// the deck and its protected IDs if any physical parent cannot be reserved.
// Enumerate exact registered parent alternatives. Stage decreases strictly,
// so no cyclic evolution or fabricated print can enter a fixture.
function* evolutionLines(record,candidates,allowFossil=false){
 if(record.facts.basic){yield [record];return;}
 for(const parent of candidates){
  if(parent.name!==record.facts.evolvesFrom)continue;
  if(allowFossil&&record.facts.stage===1&&parent.category==='item'&&parent.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'){
   yield [parent,record];continue;
  }
  if(parent.category!=='pokemon'||parent.facts.stage!==record.facts.stage-1)continue;
  for(const prefix of evolutionLines(parent,candidates,allowFossil))yield [...prefix,record];
 }
}
function tryReserveChain(deck,reservedPrints,index,chain,ensure){
 const original=deck.cards.map(c=>({...c}));
 const had=reservedPrints.has(index),reserved=new Set(reservedPrints.get(index)||[]);
 let ok=false;
 try{ok=chain.every(record=>ensure(index,record));return ok;}
 finally{
  if(!ok){
   deck.cards=original;
   if(had)reservedPrints.set(index,reserved);else reservedPrints.delete(index);
  }
 }
}
// Test manifests use only real, exact registered official prints. Reserve
// physical cards before the scenario allocates prizes, bench and attack costs.
// This helper never changes a release manifest or marks a print as verified.
function verifiedMegaRecord(r){return !!r&&r.category==='pokemon'&&r.facts.rulePokemon&&r.facts.prizeCount===3&&r.name.startsWith('メガ')&&r.name.endsWith('ex');}
function fixtureResources(manifest,deckIndex,source,e){
 const plan=e.plan,m=plan.mechanic,requirements=[];
 const defaults=E.getReferenceEffectCatalog({includeExtensions:true}).defaultValidationReferences;
 const lookup=c=>records.get(c.referenceOfficialCardId||defaults[c.name]);
 const typeOf=r=>r?.facts?.basicEnergyType||r?.name?.match(/^基本(.)エネルギー$/)?.[1];
 const legal=[...records.values()].filter(r=>r.officialCardId!==source.officialCardId&&(r.category==='pokemon'?r.attacks.length>0&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan):r.mainPlan));
 const normalize=c=>({goods:'item',support:'supporter'}[c]||c);
 const sameName=(a,b)=>a===b;
 const reservedPrints=new Map();
 function ensure(index,record,count=1){
  if(!record||!Number.isInteger(count)||count<1)return false;
  const deck=manifest.decks[index],cards=deck.cards.map(c=>({...c}));
  const total=deck.cards.reduce((n,c)=>n+c.count,0);
  const reserved=reservedPrints.get(index)||new Set();
  const protect=c=>lookup(c)?.officialCardId===source.officialCardId||reserved.has(lookup(c)?.officialCardId);
  const mark=()=>{reserved.add(record.officialCardId);reservedPrints.set(index,reserved);};
  const exact=cards.filter(c=>lookup(c)?.officialCardId===record.officialCardId).reduce((n,c)=>n+c.count,0);
  if(exact>=count){mark();return true;}
  let needed=count-exact;
  const named=cards.filter(c=>sameName(c.name,record.deckName));
  // All tentative substitutions are on a private copy. No failed request
  // can remove physical cards or invalidate an earlier successful reservation.
  for(const donor of named.filter(c=>lookup(c)?.officialCardId!==record.officialCardId&&!protect(c))){
   const n=Math.min(needed,donor.count);donor.count-=n;needed-=n;
   if(!needed)break;
  }
  const remainingNamed=cards.filter(c=>c.name===record.deckName).reduce((n,c)=>n+c.count,0);
  if(record.mainPlan?.mechanic!=='BASIC_ENERGY'&&remainingNamed+count-exact>4)return false;
  const donorOK=c=>c.count>0&&!protect(c)&&c.name!==source.deckName&&c.name!==record.deckName&&
   (record.category==='energy'?normalize(c.category)==='energy':normalize(c.category)!=='energy'&&normalize(c.category)!=='pokemon');
  while(needed){
   const donor=cards.filter(donorOK).sort((a,b)=>b.count-a.count)[0];
   if(!donor)return false;
   donor.count--;needed--;
  }
  const existing=cards.find(c=>c.referenceOfficialCardId===record.officialCardId);
  if(existing)existing.count+=count-exact;
  else cards.push({name:record.deckName,category:record.category,count:count-exact,referenceOfficialCardId:record.officialCardId});
  if(cards.reduce((n,c)=>n+c.count,0)!==total||cards.some(c=>!Number.isInteger(c.count)||c.count<0))return false;
  deck.cards=cards.filter(c=>c.count>0);
  mark();
  return true;
 }
 function pick(predicate,index=deckIndex){
  const existing=manifest.decks[index].cards.map(lookup).filter(Boolean);
  return existing.find(r=>r.officialCardId!==source.officialCardId&&predicate(r))||legal.find(predicate);
 }
 function reserve(predicate,zone,side=0){
  const index=side===0?deckIndex:1-deckIndex;
  const existing=manifest.decks[index].cards.map(lookup).filter(Boolean);
  const record=firstReservable([...existing,...legal],predicate,r=>ensure(index,r,requiredCopies(requirements,side,r.officialCardId)),source.officialCardId);
  if(!record)return null;
  requirements.push({side,zone,printId:record.officialCardId});return record;
 }
 function reserveStadium(match){
  const stadium=reserve(r=>r.category==='stadium'&&match(r),'deck');
  if(!stadium?.mainPlan?.paired)return stadium;
  const deck=manifest.decks[deckIndex];
  if(!ensure(deckIndex,stadium,2))return null;
  const entry=deck.cards.find(c=>lookup(c)?.officialCardId===stadium.officialCardId);
  if(!entry||entry.count!==2||entry.referenceCombinedHalf)return null;
  entry.count=1;
  entry.referenceCombinedHalf='left';
  deck.cards.push({...entry,referenceCombinedHalf:'right'});
  requirements.at(-1).zone='hand';
  requirements.push({side:0,zone:'hand',printId:stadium.officialCardId});
  requirements.pairedStadiumPrint=stadium.officialCardId;
  return stadium;
 }
 const mon=(r,type,stage)=>r.category==='pokemon'&&(!type||r.facts.types.includes(type))&&(stage===null||stage===undefined||stage==='evolved'&&r.facts.stage>0||r.facts.stage===stage);
 const isBasicEnergy=r=>r.category==='energy'&&r.mainPlan?.mechanic==='BASIC_ENERGY';
 const vanilla=r=>r.category==='pokemon'&&r.facts.basic&&r.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
 const reserveEnergy=(type,count,index=deckIndex)=>!!firstReservable(
  [...manifest.decks[index].cards.map(lookup).filter(Boolean),...legal],
  r=>isBasicEnergy(r)&&(!type||typeOf(r)===type),r=>ensure(index,r,count),source.officialCardId);
 const ensureAttackCost=(record,index,selectedAttack=null)=>{
  const attack=selectedAttack||vanilla(record);if(!attack)return false;
  const needed=new Map();for(const type of attack.cost)needed.set(type==='無色'?(record.facts.types.find(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t))||'超'):type,(needed.get(type==='無色'?(record.facts.types.find(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t))||'超'):type)||0)+1);
  return [...needed].every(([t,n])=>reserveEnergy(t,n,index));
 };
 if(m==='ATTACK_DEFERRED_COPY'&&plan.publicScope){
  const scope=plan.publicScope,own=scope==='ownNBench';
  const acceptable=r=>r.category==='pokemon'&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)&&
   (own?r.name.startsWith('Nの'):scope==='opponentTera'?r.facts.teraBenchProtection:
    scope==='opponentMega'?r.name.startsWith('メガ')&&r.name.endsWith('ex'):true);
  const basic=reserve(r=>acceptable(r)&&r.facts.basic,own?'bench':'active',own?0:1);
  if(!basic&&['opponentMega','opponentTera'].includes(scope)){
   const index=1-deckIndex;
   outer:for(const r of legal.filter(r=>acceptable(r)&&r.facts.stage>0)){
    for(const chain of evolutionLines(r,legal)){
     if(!tryReserveChain(manifest.decks[index],reservedPrints,index,chain,ensure))continue;
     requirements.push({side:1,zone:'active',printId:chain[0].officialCardId});
     for(const later of chain.slice(1))requirements.push({side:1,zone:'hand',printId:later.officialCardId});
     requirements.publicCopyEvolutionChain=chain.map(x=>x.officialCardId);
     break outer;
    }
   }
  }
  if(!basic&&!requirements.publicCopyEvolutionChain)
   return Object.assign(requirements,{boardBonusBlocked:'NO_EXACT_PUBLIC_COPY_SOURCE'});
 }
 if(m==='ATTACK_DEFERRED_COPY'&&!plan.publicScope){
  const scope=plan.scope;
  const vanilla=r=>mon(r,null,0)&&!r.facts.rulePokemon&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
  const draw=r=>r.category==='supporter'&&r.mainPlan?.mechanic==='DRAW_CARDS'&&Number(r.mainPlan.amount)>0;
  const source=scope==='ownTopPokemon'?reserve(vanilla,'deck'):
   scope==='ownTopSupporter'?reserve(draw,'deck'):
   scope==='opponentHandSupporter'?reserve(draw,'hand',1):
   scope==='coinOpponentActive'?reserve(vanilla,'active',1):null;
  if(scope!=='opponentTop10'&&!source)return Object.assign(requirements,{boardBonusBlocked:'NO_EXACT_DEFERRED_COPY_SOURCE'});
  if(source&&['ownTopPokemon','ownTopSupporter'].includes(scope))requirements.copyTopPrint=source.officialCardId;
 }
 if(e.proofBenchAttack&&!reserve(r=>mon(r,null,0)&&r.attacks.some(a=>
   a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&a.cost.length===1&&a.cost[0]==='無色'),'bench'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_BENCH_ATTACK_DONOR'});
 if(plan.requiresOwnStadium&&!reserveStadium(r=>r.mainPlan?.mechanic==='JAMMING'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_OWN_STADIUM_ABILITY_RESOURCE'});
 if(plan.requiredPrintedAttack){
   const supplies=r=>mon(r,null,0)&&r.attacks.some(a=>a.name===plan.requiredPrintedAttack);
   for(let i=0;i<plan.requiredCount;i++)
    if(!reserve(supplies,'bench'))return Object.assign(requirements,{boardBonusBlocked:'NO_PRINTED_ATTACK_TEAM_RESOURCE'});
 }
 // Reserve a real registered physical print for each counted zone before
 // allocating the test match; never manufacture counters or card identities.
 // Reserve the actual printed Energy type before prize/hand allocation.
 if(m==='ABILITY_DARK_CHAIN_SWITCH'){
  const eligible=reserve(r=>mon(r,'悪',0)&&r.name!=='モモワロウex'&&!r.abilities.length,'bench');
  const excluded=reserve(r=>mon(r,null,0)&&!r.facts.types.includes('悪')&&!r.abilities.length,'bench');
  const next=reserve(r=>mon(r,'悪',0)&&r.name!=='モモワロウex'&&!r.abilities.length,'bench');
  if(!eligible||!next||!excluded||!ensure(deckIndex,source,2))requirements.darkChainBlocked='NO_DARK_CHAIN_PROOF_RESOURCES';
  else requirements.push({side:0,zone:'bench',printId:source.officialCardId});
 }
 if(m==='MASS_ATTACHED_ENERGY_MOVE'&&plan.anyCount){
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench')||!reserveEnergy(plan.type,3))requirements.entryMoveBlocked='NO_ENTRY_MOVE_RESOURCES';
  if(plan.origin==='activeEntry'&&!reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand'))requirements.entryMoveBlocked='NO_ENTRY_MOVE_SWITCH';
 }
 if(m==='MASS_ATTACHED_ENERGY_MOVE'&&plan.type){
  const side=plan.source.startsWith('opponent')?1:0,index=side===0?deckIndex:1-deckIndex;
  const energy=pick(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,index);
  const cost=side===0?kindAttackCost(e,plan.type):0;
  const count=plan.count===null?1:Math.min(plan.count,3);
  if(ensure(index,energy,cost+count))
   for(let i=0;i<count;i++)requirements.push({side,zone:'deck',printId:energy.officialCardId});
 }
 if(m==='ABILITY_COIN_ROUTE_ENERGY'&&plan.activeOnly){
  if(!reserve(r=>mon(r,null,0),'bench',0))return Object.assign(requirements,{teamBoostBlocked:'NO_COIN_ABILITY_BENCH_BOUNDARY'});
 }
 if(m==='PASSIVE_CHECKUP_BURN_BOOST'){
  const eligible=r=>mon(r,null,0)&&r.facts.hp>50&&!r.abilities.length;
  if(!reserve(eligible,'active',1)||!reserve(eligible,'bench',0))return Object.assign(requirements,{teamBoostBlocked:'NO_BURN_BOOST_RECIPIENTS'});
 }
 if(m==='PASSIVE_CHECKUP_COUNTERS'){
  const eligible=r=>mon(r,null,0)&&(plan.target==='opponentBasic'||r.name!==plan.exceptName&&r.abilities.length>0);
  if(!reserve(eligible,'active',1)||!reserve(eligible,'bench',1)||plan.target==='bothWithAbility'&&!reserve(eligible,'bench',0))
   return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_CHECKUP_COUNTER_RECIPIENTS'});
 }
 if(m==='STADIUM_NAMED_UPGRADE_HP'){
  const prior=reserve(r=>r.category==='stadium'&&r.name===plan.replaces&&r.mainPlan,'hand');
  if(!prior)return Object.assign(requirements,{teamBoostBlocked:'NO_UPGRADE_PREDECESSOR_STADIUM'});
  requirements.upgradePriorPrint=prior.officialCardId;
  requirements.upgradeChains=[];
  for(const side of [0,1]){
   const index=side===0?deckIndex:1-deckIndex;
   let chosen=null;
   outer:for(const target of legal.filter(r=>r.category==='pokemon'&&r.name===plan.name)){
    for(const chain of evolutionLines(target,legal)){
     if(!tryReserveChain(manifest.decks[index],reservedPrints,index,chain,(i,r)=>ensure(i,r,requiredCopies(requirements,side,r.officialCardId))))continue;
     requirements.push({side,zone:'bench',printId:chain[0].officialCardId});
     for(const r of chain.slice(1))requirements.push({side,zone:'hand',printId:r.officialCardId});
     chosen=chain.map(r=>r.officialCardId);break outer;
    }
   }
   if(!chosen)return Object.assign(requirements,{teamBoostBlocked:'NO_UPGRADE_NAMED_EVOLUTION_LINE'});
   requirements.upgradeChains.push(chosen);
   if(!reserve(r=>mon(r,null,0)&&r.name!==plan.name&&!r.abilities.length,'active',side))return Object.assign(requirements,{teamBoostBlocked:'NO_UPGRADE_NON_TARGET_FIXTURE'});
  }
 }
 if(m==='STADIUM_STAGE_HP'){
  const eligible=r=>r.category==='pokemon'&&r.facts.stage===plan.stage&&r.facts.hp+plan.amount>0&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  const ineligible=r=>r.category==='pokemon'&&r.facts.stage!==plan.stage&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  for(const side of [0,1]){
   if(!reserve(eligible,'active',side)||!reserve(ineligible,'bench',side))return Object.assign(requirements,{teamBoostBlocked:'NO_STAGE_HP_EXACT_FIXTURE'});
  }
 }
 // Damage-reduction proof needs an attacker which survives the printed
 // attack and can execute a nonzero ordinary return attack.
 if(m==='ATTACK_DAMAGE_REDUCTION'){
  const attacker=reserve(r=>vanilla(r)&&!r.abilities.length&&
   r.facts.hp>Number(e.damage||0)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1)&&
   vanilla(r).cost.length<=3&&Number(vanilla(r).damage)>0,'active',1);
  if(attacker){
   const costs=new Map();
   for(const type of vanilla(attacker).cost){
    const actual=type==='無色'?(attacker.facts.types.find(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t))||'超'):type;
    costs.set(actual,(costs.get(actual)||0)+1);
   }
   for(const [type,count] of costs){
    const energy=pick(r=>isBasicEnergy(r)&&typeOf(r)===type,1-deckIndex);
    if(ensure(1-deckIndex,energy,count))
     for(let i=0;i<count;i++)requirements.push({side:1,zone:'deck',printId:energy.officialCardId});
   }
  }
 }
 if(e.proofTeamBoost){
  const proof=e.proofTeamBoost;
  // Reserve the exact print and every physical evolution parent before setup.
  // All copies must fit within the ordinary 60-card/four-copy deck rules.
  const reserveChain=(ids,side,zone,count=1)=>{
   const index=side===0?deckIndex:1-deckIndex;
   const before=manifest.decks[index].cards.map(c=>({...c}));
   const protectedBefore=new Set(reservedPrints.get(index)||[]);
   const chain=ids.map(id=>records.get(id));
   const needed=r=>count+requirements.filter(q=>q.side===side&&q.printId===r.officialCardId).length+Number(side===0&&r.officialCardId===source.officialCardId);
   if(!chain.length||chain.some(r=>!r)||!chain.every((r,i)=>i===0&&zone==='source'?r.officialCardId===source.officialCardId:ensure(index,r,needed(r)))){
    manifest.decks[index].cards=before;reservedPrints.set(index,protectedBefore);return false;
   }
   for(let n=0;n<count;n++)for(let i=0;i<chain.length;i++){
    if(i===0&&zone==='source')continue;
    requirements.push({side,zone:i===0?zone:'hand',printId:chain[i].officialCardId});
   }
   return true;
  };
  const fossilHolder=records.get(proof.holderChain[0])?.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC';
  if(!reserveChain(proof.holderChain,0,fossilHolder?'hand':'bench',proof.nonStack?2:1))requirements.teamBoostBlocked='NO_TEAM_BOOST_HOLDER_CHAIN';
  if(proof.attackerChain.length>1&&!reserveChain(proof.attackerChain,0,'source'))requirements.teamBoostBlocked='NO_TEAM_BOOST_ATTACKER_CHAIN';
  if(proof.defenderChain.length&&!reserveChain(proof.defenderChain,1,'active'))requirements.teamBoostBlocked='NO_TEAM_BOOST_DEFENDER_CHAIN';
 }
 if(e.proofContextCost){
  const proof=e.proofContextCost;
  if(proof.mode==='discardName')reserve(r=>r.name===proof.name,'discard');
  if(proof.mode==='opponentDiscardNameContains'&&!reserve(r=>r.name.includes(proof.name)&&r.mainPlan&&r.category==='supporter','discard',1))return Object.assign(requirements,{boardBonusBlocked:'NO_OPPONENT_DISCARD_NAME_WITNESS'});
  if(proof.mode==='ownAllNames')for(const name of proof.names)if(source.name!==name)reserve(r=>mon(r,null,0)&&r.name===name,'bench');
 }
 if(m==='ATTACK_REPEAT_TARGET_DAMAGE'){
  const plain=r=>mon(r,null,0)&&!r.abilities.length&&!r.facts.teraBenchProtection;
  if(!reserve(plain,'active',1)||!reserve(plain,'bench',1))return Object.assign(requirements,{boardBonusBlocked:'NO_REPEAT_TARGET_DAMAGE_FIXTURE'});
 }
 if(m==='ATTACK_SPREAD_DAMAGE'&&(plan.filter==='ex'||plan.filter==='exV')){
  if(plan.activeNormalDamage)reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!r.facts.teraBenchProtection&&!r.abilities.length,'active',1);
  reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!r.facts.teraBenchProtection&&!r.abilities.length,'bench',1);
  reserve(r=>mon(r,null,0)&&!r.facts.rulePokemon&&!r.abilities.length,'bench',1);
 }
 if(m==='ATTACK_DISCARD_DEFENDER_ENERGY'&&plan.type){
  reserveEnergy(plan.type,2,1-deckIndex);
  reserve(r=>isBasicEnergy(r)&&typeOf(r)!==plan.type,'deck',1);
 }
 if(m==='ATTACK_MULTI_STATUS'){
  const maxCounters=statuses=>(statuses.includes('POISONED')?10:0)+(statuses.includes('BURNED')?20:0);
  const counters=Math.max(maxCounters(plan.statuses),maxCounters(plan.tailsStatuses||[]));
  const survives=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Math.max(0,Number(e.damage||0)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1))+counters;
  if(!reserve(survives,'active',1))return Object.assign(requirements,{boardBonusBlocked:'NO_MULTI_STATUS_SURVIVING_TARGET'});
  if(plan.switchSelf&&!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',0))return Object.assign(requirements,{boardBonusBlocked:'NO_MULTI_STATUS_SWITCH_FIXTURE'});
 }
 if(m==='ATTACK_APPLY_STATUS'&&(plan.poisonCounters||plan.statuses)){
  const survives=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage||0)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1)+(plan.poisonCounters||1)*10;
  if(!reserve(survives,'active',1))return Object.assign(requirements,{boardBonusBlocked:'NO_MODIFIED_POISON_TARGET'});
 }
 if(m==='ATTACK_APPLY_STATUS'&&plan.ownPrizesExact!==undefined){
  const survives=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage||0)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1);
  if(!reserve(survives,'active',1))return Object.assign(requirements,{boardBonusBlocked:'NO_PRIZE_STATUS_SURVIVING_TARGET'});
 }
 if(m==='ATTACK_APPLY_STATUS'&&plan.defenderType){
  const survives=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage||0)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1);
  reserve(r=>survives(r)&&r.facts.types.includes(plan.defenderType),'active',1);
  reserve(r=>survives(r)&&!r.facts.types.includes(plan.defenderType),'bench',1);
 }
 if(m==='ABILITY_EVOLVE_FORCE_SWITCH'&&plan.maxRemainingHp){
  reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp<=plan.maxRemainingHp,'bench',1);
  reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>plan.maxRemainingHp,'bench',1);
 }
 const contextGate=source.abilities?.find(a=>a.plan?.mechanic==='PASSIVE_CONTEXT_ATTACK_GATE')?.plan;
 if(contextGate?.mode==='opponentExV'){
  reserve(r=>mon(r,null,0)&&!r.facts.rulePokemon&&!r.abilities.length,'active',1);
  reserve(r=>mon(r,null,0)&&(r.name.endsWith('ex')||/V(?:MAX|STAR)?$/.test(r.name))&&!r.abilities.length,'bench',1);
 }
 if(m==='ATTACK_DISCARD_DEFENDER_ENERGY'&&plan.defenderEx)
  reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!r.abilities.length,'active',1);
 if(m==='MASS_COUNT_COIN_DAMAGE'){
  if(plan.metric==='ownNamedBoard'){
   const teammate=reserve(r=>mon(r,null,0)&&r.name.includes(plan.name),'bench');
   const target=reserve(r=>mon(r,null,0)&&!r.facts.teraBenchProtection&&!r.abilities.length,'bench',1);
   if(!teammate||!target)return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_BOARD_COIN_WITNESS'});
  }
  if(plan.metric==='ownTypedBoard')reserve(r=>mon(r,plan.type,0),'bench');
  if(plan.metric==='ownTypedEnergy'){
   const typed=r=>isBasicEnergy(r)&&typeOf(r)===plan.type;
   const energy=firstReservable([...manifest.decks[deckIndex].cards.map(lookup).filter(Boolean),...legal],typed,r=>ensure(deckIndex,r,kindAttackCost(e,plan.type)+2),source.officialCardId);
   if(energy)requirements.push({side:0,zone:'deck',printId:energy.officialCardId});
  }
  if(plan.metric==='bothActiveEnergy')reserveEnergy(null,2,1-deckIndex);
  if(plan.metric==='opponentBench')reserve(r=>mon(r,null,0),'bench',1);
 }
 if(m==='ATTACK_OPTIONAL_ENERGY_BONUS'&&plan.type)reserveEnergy(plan.type,Math.max(1,kindAttackCost(e,plan.type)+1));
 if(m==='ATTACK_DISCARD_ENERGY_EFFECT'&&plan.type)reserveEnergy(plan.type,Math.max(plan.count,kindAttackCost(e,plan.type))+1);
 if(m==='ATTACK_DISCARD_MULTIPLE_SELF_ENERGY'&&plan.type)reserveEnergy(plan.type,Math.min(12,kindAttackCost(e,plan.type)+plan.count));
 if(m==='MASS_ENERGY_COUNT_DISCARD'&&plan.type)
  reserveEnergy(plan.type,Math.min(12,kindAttackCost(e,plan.type)+2));
 if(m==='SCALED_ATTACK_DAMAGE'){
  if(plan.metric==='opponentHandEnergyCount')reserve(r=>r.category==='energy','hand',1);
  if(plan.metric==='opponentHandTrainerCount')reserve(r=>['item','supporter','tool','stadium'].includes(r.category),'hand',1);
  if(plan.metric==='ownDiscardPrismCount')reserve(r=>hasPrism(r,plan.prism),'discard');
  if(plan.metric==='ownPrismCount')reserve(r=>mon(r,null,0)&&hasPrism(r,plan.prism),'bench');
  if(plan.metric==='ownDiscardNamedAttack'){
   const reserved=reserve(r=>r.category==='pokemon'&&r.attacks.some(a=>a.name===plan.name),'discard');
   // A second physical copy of the attacking print is also a valid
   // discarded Pokemon, but must be independently reserved in the 60-card deck.
   if(!reserved&&source.attacks.some(a=>a.name===plan.name)&&ensure(deckIndex,source,2))
    requirements.push({side:0,zone:'discard',printId:source.officialCardId});
  }
  if(plan.metric==='ownDiscardNamedCard')reserve(r=>r.name===plan.name,'discard');
  if(plan.metric==='ownDiscardSupporterContains')reserve(r=>r.category==='supporter'&&r.name.includes(plan.name),'discard');
  if(plan.metric==='ownNamedOrExCount'&&![plan.name,plan.name+'ex'].includes(source.name))reserve(r=>mon(r,null,0)&&[plan.name,plan.name+'ex'].includes(r.name),'bench');
  if(plan.metric==='bothNameContainsCount'&&![plan.name,plan.secondName].some(n=>source.name.includes(n)))reserve(r=>mon(r,null,0)&&[plan.name,plan.secondName].some(n=>r.name.includes(n)),'bench');
  if(plan.metric==='ownBenchNameContainsCount'){
   if(!reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'&&r.name.includes(plan.name),'hand'))return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_FOSSIL_COUNT_FIXTURE'});
   if(!reserve(r=>mon(r,null,0)&&!r.name.includes(plan.name),'bench'))return Object.assign(requirements,{boardBonusBlocked:'NO_ORDINARY_BENCH_COUNT_NEGATIVE_FIXTURE'});
  }
  if(plan.metric==='ownBenchMegaCount'){
   if(!reserve(r=>verifiedMegaRecord(r)&&r.facts.basic,'bench'))return Object.assign(requirements,{boardBonusBlocked:'NO_BASIC_MEGA_COUNT_FIXTURE'});
   if(!reserve(r=>mon(r,null,0)&&r.facts.rulePokemon&&r.facts.prizeCount===2&&r.name.endsWith('ex'),'bench'))return Object.assign(requirements,{boardBonusBlocked:'NO_ORDINARY_EX_COUNT_NEGATIVE_FIXTURE'});
  }
  if(plan.metric==='ownBenchNamedCount'&&!reserve(r=>mon(r,null,0)&&r.name===plan.name,'bench')){
   outer:for(const target of legal.filter(r=>mon(r,null,'evolved')&&r.name===plan.name)){
    for(const chain of evolutionLines(target,legal)){
     if(!tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,chain,(i,r)=>ensure(i,r,requiredCopies(requirements,0,r.officialCardId))))continue;
     requirements.push({side:0,zone:'bench',printId:chain[0].officialCardId});
     for(const record of chain.slice(1))requirements.push({side:0,zone:'hand',printId:record.officialCardId});
     requirements.namedBenchChain=chain.map(record=>record.officialCardId);
     break outer;
    }
   }
  }
  if(['ownBenchTeamCounters','ownNamedTeamEnergy'].includes(plan.metric))
   reserve(r=>mon(r,null,0)&&r.name.startsWith(plan.team+'の'),'bench');
  if(['ownNamedTeamEnergy','ownBenchWithTypedEnergy'].includes(plan.metric))
   reserveEnergy(plan.type,kindAttackCost(e,plan.type)+2);
  if(plan.metric==='ownBenchNamedCounters')reserve(r=>mon(r,null,0)&&r.name===plan.name,'bench');
  if(['ownAttachedSpecialCards','opponentAttachedSpecialCards'].includes(plan.metric))
   reserve(r=>r.category==='energy'&&r.mainPlan?.mechanic==='IGNITION','deck',plan.metric.startsWith('opponent')?1:0);
  if(plan.metric==='ownBenchTypedCounters')reserve(r=>mon(r,plan.type,0),'bench');
  if(plan.metric==='ownDiscardTypedPokemon')reserve(r=>mon(r,plan.type),'discard');
  if(plan.metric==='opponentDiscardBasic')reserve(isBasicEnergy,'discard',1);
  if(plan.metric==='opponentDiscardItem')reserve(r=>r.category==='item','discard',1);
  if(plan.metric==='ownDamagedNameContains'&&!source.name.includes(plan.name))
   reserve(r=>mon(r,null,0)&&r.name.includes(plan.name),'bench');
  if(plan.metric==='ownBenchMaxHpCount'){
   const target=reserve(r=>mon(r,null,0)&&r.facts.hp===plan.hp&&!r.abilities.length,'bench');
   if(!target&&source.facts.basic&&source.facts.hp===plan.hp&&!source.abilities.length&&ensure(deckIndex,source,2))
    requirements.push({side:0,zone:'bench',printId:source.officialCardId});
   else if(!target)return Object.assign(requirements,{boardBonusBlocked:'NO_BENCH_MAX_HP_FIXTURE'});
  }
  if(plan.metric==='ownNamedAttackCount'&&!source.attacks.some(a=>a.name===plan.name))reserve(r=>mon(r,null,0)&&r.attacks.some(a=>a.name===plan.name),'bench');
  if(plan.metric==='ownTeamNameCount'&&!source.name.startsWith(plan.name+'の'))reserve(r=>mon(r,null,0)&&r.name.startsWith(plan.name+'の'),'bench');
  if(plan.metric==='opponentAbilityCount')reserve(r=>mon(r,null,0)&&r.abilities.length>0,'bench',1);
  if(plan.metric==='opponentExVCount')reserve(r=>mon(r,null,0)&&/ex$|V(?:MAX|STAR|-UNION)?$/.test(r.name),'bench',1);
 }
 if(['ATTACK_HEAL_OWN_TARGET','ATTACK_MOVE_BENCH_COUNTERS'].includes(m)&&plan.prism&&!reserve(r=>mon(r,null,0)&&hasPrism(r,plan.prism),'bench'))
  return Object.assign(requirements,{boardBonusBlocked:'NO_PRISM_BENCH_RESOURCE'});
 if(m==='ATTACK_MOVE_BENCH_COUNTERS'&&plan.team)reserve(r=>mon(r,null,0)&&r.name.startsWith(plan.team+'の'),'bench');
 if(m==='ATTACK_PAID_ACTIVE_STACK_DISCARD'&&!reserve(r=>r.category==='energy'&&r.name===plan.energyName,'deck'))
  return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ATTACK_COST_ENERGY'});
 if(m==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS')for(let i=0;i<2;i++)
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',1))return Object.assign(requirements,{teamBoostBlocked:'NO_MULTIPLE_COUNTER_SOURCE_FIXTURE'});
 if(m==='ATTACK_ENERGY_THRESHOLD_LOCK'){
  const candidate=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage)&&!r.facts.weakness?.types.some(t=>source.facts.types.includes(t))&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&a.cost.length<=plan.maxEnergy&&a.cost.every(t=>t==='無色'));
  if(!reserve(candidate,'active',1)||!reserve(candidate,'bench',1)||!reserve(r=>r.category==='energy'&&r.mainPlan?.mechanic==='ENERGY_ATTACK_EFFECT_GUARD'&&!r.mainPlan.holderType,'deck',1))return Object.assign(requirements,{teamBoostBlocked:'NO_THRESHOLD_ATTACKER_PAIR'});
 }
 if(m==='ATTACK_BENCH_STACK_RETURN'){
  const side=plan.side==='opponent'?1:0;
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',side)||!reserve(r=>isBasicEnergy(r),'deck',side))return Object.assign(requirements,{boardBonusBlocked:'NO_BENCH_STACK_RETURN_RESOURCES'});
  if(plan.keepUnreturned)for(let i=1;i<=plan.count;i++)
   if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'deck',side))return Object.assign(requirements,{boardBonusBlocked:'NO_FULL_BENCH_PRUNE_FIXTURE'});
  if(plan.count===2&&(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',side)||!reserve(r=>isBasicEnergy(r),'deck',side)))return Object.assign(requirements,{boardBonusBlocked:'NO_SECOND_BENCH_STACK_RETURN_RESOURCE'});
 }
 if(m==='ATTACK_RETURN_ENERGY_SPREAD'&&plan.optional)reserve(r=>mon(r,null,0),'bench',1);
 if(m==='ATTACK_RECYCLE_BASIC_ENERGY'){
  reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,'discard');
  reserveEnergy(plan.type,kindAttackCost(e,plan.type)+2);
 }
 if(m==='ATTACK_DISABLE_DEFENDER'&&plan.basicOnly){
  const defender=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage)*2,'active',1);
  if(!defender)return Object.assign(requirements,{boardBonusBlocked:'NO_BASIC_LOCK_DEFENDER'});
 }
 if(m==='ATTACK_CONDITIONAL_DAMAGE_PROTECTION'){
  const valid=r=>r.category==='pokemon'&&!r.abilities.length&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)&&r.facts.hp>Number(e.damage)*2;
  if(plan.evolvedOnly){
   const index=1-deckIndex;
   outer:for(const target of legal.filter(r=>valid(r)&&r.facts.stage===1)){
    for(const chain of evolutionLines(target,legal)){
     if(!tryReserveChain(manifest.decks[index],reservedPrints,index,chain,ensure))continue;
     const reply=target.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
     if(!ensureAttackCost(target,index,reply))return Object.assign(requirements,{boardBonusBlocked:'NO_EVOLVED_PROTECTION_ATTACK_COST'});
     requirements.push({side:1,zone:'active',printId:chain[0].officialCardId});
     for(const parent of chain.slice(1))requirements.push({side:1,zone:'hand',printId:parent.officialCardId});
     requirements.protectionAttackerChain=chain.map(x=>x.officialCardId);break outer;
    }
   }
   if(!requirements.protectionAttackerChain)return Object.assign(requirements,{boardBonusBlocked:'NO_EVOLVED_PROTECTION_ATTACKER'});
  }else if(plan.attackerCondition){
   const validAttacker=r=>r.category==='pokemon'&&r.facts.basic&&r.facts.hp>fixtureTypeDamage(e,source,r)+20&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
   const target=reserve(r=>validAttacker(r)&&(plan.attackerCondition==='ability'?r.abilities.length>0&&r.abilities.every(a=>a.plan&&!a.plan.mechanic.startsWith('PASSIVE_')):!r.abilities.length),'active',1);
   if(!target)return Object.assign(requirements,{boardBonusBlocked:'NO_CONDITIONAL_GUARD_ATTACKER'});
   const reply=target.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
   if(!ensureAttackCost(target,1-deckIndex,reply))return Object.assign(requirements,{boardBonusBlocked:'NO_CONDITIONAL_GUARD_PAYMENT'});
   if(plan.attackerCondition==='ability'){
     const normal=reserve(r=>validAttacker(r)&&!r.abilities.length,'bench',1);
     if(!normal)return Object.assign(requirements,{boardBonusBlocked:'NO_NON_ABILITY_ATTACKER_NEGATIVE'});
     const attack=normal.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
     if(!ensureAttackCost(normal,1-deckIndex,attack))return Object.assign(requirements,{boardBonusBlocked:'NO_NON_ABILITY_ATTACKER_PAYMENT'});
     requirements.guardNegativeId=normal.officialCardId;
   }
  }else if(plan.allAttackers){
   const target=reserve(r=>mon(r,null,0)&&!r.abilities.length&&
     r.facts.hp>fixtureTypeDamage(e,source,r)&&positiveRetaliationReply(r,source),'active',1);
   if(!target||!ensureAttackCost(target,1-deckIndex,positiveRetaliationReply(target,source)))
     return Object.assign(requirements,{boardBonusBlocked:'NO_ALL_ATTACKERS_PROTECTION_RESOURCE'});
  }else if(plan.prism){
   const target=reserve(r=>r.category==='pokemon'&&r.facts.basic&&hasPrism(r,plan.prism)&&!r.abilities.length&&r.facts.hp>fixtureTypeDamage(e,source,r)&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0),'active',1);
   if(!target)return Object.assign(requirements,{boardBonusBlocked:'NO_PRISM_PROTECTION_ATTACKER'});
   const reply=target.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
   if(!ensureAttackCost(target,1-deckIndex,reply))return Object.assign(requirements,{boardBonusBlocked:'NO_PRISM_PROTECTION_ATTACK_COST'});
  }else{
   const target=reserve(r=>valid(r)&&r.facts.basic&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)*(source.facts.weakness?.types.some(t=>r.facts.types.includes(t))?2:1)<=plan.threshold),'active',1);
   if(!target)return Object.assign(requirements,{boardBonusBlocked:'NO_LOW_DAMAGE_ATTACKER'});
   const reply=target.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)*(source.facts.weakness?.types.some(t=>target.facts.types.includes(t))?2:1)<=plan.threshold);
   if(!ensureAttackCost(target,1-deckIndex,reply))return Object.assign(requirements,{boardBonusBlocked:'NO_LOW_DAMAGE_ATTACK_COST'});
  }
 }
 if(m==='ATTACK_SPREAD_DAMAGE'&&plan.discardAttached==='all'&&plan.type){
  if(!reserveEnergy(plan.type,Math.max(2,kindAttackCost(e,plan.type)+1))||!reserveEnergy(plan.type==='炎'?'水':'炎',1))return Object.assign(requirements,{boardBonusBlocked:'NO_TYPED_ALL_DISCARD_RESOURCE'});
 }
 if(m==='ATTACK_SPREAD_DAMAGE'&&plan.discardBasicThreshold){
  const typed=r=>isBasicEnergy(r)&&typeOf(r)===plan.discardBasicType;
  const energy=reserve(typed,'discard');
  if(!energy||!ensure(deckIndex,energy,plan.discardBasicThreshold+kindAttackCost(e,plan.discardBasicType)))
   return Object.assign(requirements,{boardBonusBlocked:'NO_SPREAD_DISCARD_THRESHOLD_RESOURCE'});
  for(let i=1;i<plan.discardBasicThreshold;i++)
   requirements.push({side:0,zone:'discard',printId:energy.officialCardId});
 }
 if(m==='ATTACK_RETURN_DEFENDER_ENERGY'){
  let defender;
  if(plan.stage!==undefined){
   const index=1-deckIndex;
   outer:for(const target of legal.filter(r=>r.category==='pokemon'&&r.facts.stage===plan.stage&&!r.abilities.length&&r.facts.hp>Number(e.damage)*2)){
    for(const chain of evolutionLines(target,legal)){
     if(!tryReserveChain(manifest.decks[index],reservedPrints,index,chain,ensure))continue;
     requirements.push({side:1,zone:'active',printId:chain[0].officialCardId});
     for(const parent of chain.slice(1))requirements.push({side:1,zone:'hand',printId:parent.officialCardId});
     requirements.defenderReturnChain=chain.map(x=>x.officialCardId);defender=target;break outer;
    }
   }
  }else defender=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage)*2,'active',1);
  if(!defender||!reserveEnergy(null,plan.count+1,1-deckIndex))return Object.assign(requirements,{boardBonusBlocked:'NO_DEFENDER_RETURN_RESOURCE'});
  for(let i=0;i<plan.count+1;i++)if(!reserve(r=>isBasicEnergy(r),'deck',1))return Object.assign(requirements,{boardBonusBlocked:'NO_DEFENDER_RETURN_ENERGIES'});
 }
 if(m==='ATTACK_DISCARD_SELECTED_OPPONENT_TOOLS'){
  for(let i=0;i<2;i++)if(!reserve(r=>r.category==='tool','deck',1))return Object.assign(requirements,{boardBonusBlocked:'NO_SELECTED_TOOL_RESOURCE'});
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',1))return Object.assign(requirements,{boardBonusBlocked:'NO_SELECTED_TOOL_BENCH'});
 }
 if(m==='ATTACK_SPREAD_DAMAGE'&&plan.extraEnergy)
  reserveEnergy(null,e.cost.length+plan.extraEnergy);
 if(m==='ATTACK_SPREAD_DAMAGE'&&plan.filter==='specialEnergy'){
  if(!reserve(r=>r.mainPlan?.mechanic==='IGNITION','deck',1))return Object.assign(requirements,{boardBonusBlocked:'NO_SPECIAL_ENERGY_SPREAD_RESOURCE'});
 }
 if(m==='ATTACK_DISCARD_OPPONENT_ATTACHMENTS'){
  reserve(r=>r.mainPlan?.mechanic==='IGNITION','deck',1);
  if(plan.tools)reserve(r=>r.category==='tool','deck',1);
 }
 if(m==='ATTACK_PRISM_REVEAL_COUNT'){
  if(!reserve(r=>hasPrism(r,plan.prism),'deck')||!reserve(r=>!hasPrism(r,plan.prism),'deck'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_PRISM_REVEAL_MIXED_RESOURCES'});
 }
 if(m==='ATTACK_BOTTOM_REVEAL_COUNT'){
  const match=r=>r.category==='pokemon'&&r.attacks.some(a=>a.name===plan.name);
  if(!reserve(match,'deck')){
   if(!match(source)||!ensure(deckIndex,source,2))return Object.assign(requirements,{boardBonusBlocked:'NO_NAMED_BOTTOM_REVEAL_RESOURCE'});
   requirements.push({side:0,zone:'deck',printId:source.officialCardId});
  }
  if(!reserve(r=>r.category==='pokemon'&&!match(r),'deck')||!reserve(r=>r.category!=='pokemon'&&r.category!=='energy','deck'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_BOTTOM_REVEAL_NEGATIVE_RESOURCE'});
 }
 if(m==='ATTACK_HAND_REVEAL_COUNT'){
  const eligible=r=>r.category==='pokemon'&&(plan.mode==='types'||plan.names.includes(r.name));
  const first=reserve(eligible,'hand');
  if(!first)return Object.assign(requirements,{boardBonusBlocked:'NO_HAND_REVEAL_RESOURCE'});
  if(plan.mode==='types'){
   if(!reserve(r=>eligible(r)&&r.facts.types.some(t=>!first.facts.types.includes(t)),'hand')||!reserve(r=>eligible(r)&&r.facts.types.join(',')===first.facts.types.join(','),'hand'))
    return Object.assign(requirements,{boardBonusBlocked:'NO_HAND_REVEAL_DISTINCT_TYPE_RESOURCE'});
  }else if(!reserve(eligible,'hand'))return Object.assign(requirements,{boardBonusBlocked:'NO_SECOND_NAMED_HAND_RESOURCE'});
 }
 if(m==='MASS_MILL_COUNT_DAMAGE'){
  const filter=r=>plan.filter==='typedBasic'?isBasicEnergy(r)&&typeOf(r)===plan.type:plan.filter==='energy'?r.category==='energy':plan.filter==='trainer'?['item','supporter','tool','stadium'].includes(r.category):r.category==='pokemon'&&r.name.startsWith(plan.team+'の');
  const chosen=reserve(filter,'deck');
  if(chosen?.category==='energy')reserveEnergy(typeOf(chosen),kindAttackCost(e,typeOf(chosen))+1);
  if(plan.scope==='both')reserve(filter,'deck',1);
 }

 if(m==='ATTACK_NAMED_DISCARD_BENCH'){
  const target=pick(r=>mon(r,null,0)&&(plan.basicAny===true||r.name===plan.name||(!plan.name&&plan.maxHp!==undefined))&&(plan.maxHp===undefined||r.facts.hp<=plan.maxHp));
  if(target){
   for(let n=plan.limit;n>0;n--)if(ensure(deckIndex,target,n)){
    for(let i=0;i<n;i++)requirements.push({side:0,zone:'discard',printId:target.officialCardId});
    break;
   }
  }
 }
 if((['ABILITY_EVOLVE_MULTI_COUNTERS','ABILITY_EVOLVE_OR_KO_MILL','ATTACK_OPTIONAL_RETURN_POKEMON','ATTACK_RETURN_SELF_DECK','ATTACK_SELF_STACK_DISCARD'].includes(m)||(m==='MASS_BOARD_BONUS'&&plan.predicate==='evolvedFromThisTurn'||m==='ATTACK_OPPONENT_CHOOSES_DISCARD'&&plan.evolvedFrom)||e.proofCounterBoost||e.proofEnergyAura||m==='PASSIVE_CHECKUP_COUNTERS'||m==='PASSIVE_CHECKUP_BURN_BOOST'||m==='ABILITY_COIN_ROUTE_ENERGY'&&plan.origin!=='evolve')&&!source.facts.basic){
  for(const line of evolutionLines(source,legal,m==='ABILITY_COIN_ROUTE_ENERGY')){
   if(!tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,line.slice(0,-1),(i,r)=>ensure(i,r,requiredCopies(requirements,0,r.officialCardId))))continue;
   requirements.evolvedSourceChain=line.map(x=>x.officialCardId);
   for(const parent of line.slice(0,-1))requirements.push({side:0,zone:'hand',printId:parent.officialCardId});
   if(line[0].category==='item'){
    const swap=reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand');
    if(!swap)return Object.assign(requirements,{teamBoostBlocked:'NO_FOSSIL_FIXTURE_SWITCH'});
    requirements.evolvedFossilSwitch=swap.officialCardId;
   }
   break;
  }
 }
 if(e.proofDefenseBypass){
  const suppressor=pick(r=>r.category==='stadium'&&r.mainPlan?.mechanic===e.proofDefenseBypass);
  const paired=Boolean(suppressor?.facts.combinedStadium);
  if(!suppressor||!ensure(deckIndex,suppressor,paired?2:1))return Object.assign(requirements,{teamBoostBlocked:'NO_DEFENSE_BYPASS_SUPPRESSION_STADIUM'});
  if(paired){
   const cards=manifest.decks[deckIndex].cards;
   const entry=cards.find(c=>c.referenceOfficialCardId===suppressor.officialCardId);
   assert(entry?.count===2);
   entry.count=1;
   entry.referenceCombinedHalf='left';
   cards.push({...entry,referenceCombinedHalf:'right'});
  }
  for(let i=0;i<(paired?2:1);i++)requirements.push({side:0,zone:'deck',printId:suppressor.officialCardId});
 }
 if(e.proofRepeatAttackStadium&&!reserve(r=>r.category==='stadium'&&r.name===e.proofRepeatAttackStadium,'deck',1))
  return Object.assign(requirements,{boardBonusBlocked:'NO_REPEAT_ATTACK_STADIUM'});
 if(e.proofSelfKnockoutSuppression){
  const holder=records.get(e.proofSelfKnockoutSuppression);
  const chain=holder&&evolutionLines(holder,legal).next().value;
  if(!chain||!tryReserveChain(manifest.decks[1-deckIndex],reservedPrints,1-deckIndex,chain,(i,c)=>ensure(i,c,requiredCopies(requirements,1,c.officialCardId))))
   return Object.assign(requirements,{boardBonusBlocked:'NO_SELF_KNOCKOUT_SUPPRESSOR_LINE'});
  requirements.push({side:1,zone:'bench',printId:chain[0].officialCardId});
  for(const c of chain.slice(1))requirements.push({side:1,zone:'hand',printId:c.officialCardId});
  requirements.selfKnockoutSuppressorChain=chain.map(c=>c.officialCardId);
 }
 if(e.proofSuppression)reserve(r=>mon(r,null,0)&&r.abilities.some(a=>a.plan?.mechanic==='DASH'&&a.name!==e.proofSuppression),'active',1);
 if(e.proofRetreatTeamRecipient)reserve(r=>mon(r,null,0)&&r.facts.retreatCost>0&&!r.abilities.length,'bench');
 function reserveTera(zone){
   // Prefer a real basic Tera. Otherwise reserve the complete physical
   // evolution line, not an evolved card inserted into the field.
   const basic=reserve(r=>mon(r,null,0)&&r.facts.teraBenchProtection===true,zone);
   if(!basic){
    const occupied=new Set(requirements.filter(x=>x.side===0).map(x=>x.printId));
    const options=legal.filter(r=>r.category==='pokemon'&&r.facts.teraBenchProtection===true&&!r.facts.basic).sort((x,y)=>x.facts.stage-y.facts.stage);
    outer:for(const target of options){
     for(const chain of evolutionLines(target,legal)){
      if(chain.some(record=>occupied.has(record.officialCardId)))continue;
      if(tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,chain,ensure)){
       requirements.push({side:0,zone:'bench',printId:chain[0].officialCardId});
       for(const record of chain.slice(1))requirements.push({side:0,zone:'hand',printId:record.officialCardId});
       requirements.teraChain=chain.map(record=>record.officialCardId);break outer;
      }
     }
    }
   }
   return !!basic||!!requirements.teraChain;
  }
 if(m==='INSPECTED_OPPONENT_HAND_TRANSFER'){
  if(plan.filter==='itemTool'){
   reserve(r=>r.category==='item','hand',1);reserve(r=>r.category==='tool','hand',1);
  }else reserve(r=>inspectedRecordMatches(r,plan),'hand',1);
  if(plan.filter!=='any')reserve(r=>plan.destination==='bench'?!inspectedRecordMatches(r,plan):r.category==='pokemon','hand',1);
 }
 if(m==='ABILITY_HAND_COST_EFFECT')reserve(r=>plan.type?isBasicEnergy(r)&&typeOf(r)===plan.type:r.name===plan.costName,'hand');
 if(m==='ABILITY_TYPED_COST_COUNTER')reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,'hand');
 if(m==='MASS_PLACE_COUNTERS'&&plan.predicate==='discardAbilityThreshold'){
  for(let i=0;i<plan.threshold;i++)if(!reserve(r=>r.category==='pokemon'&&r.abilities.some(a=>a.name===plan.name),'discard'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_DISCARD_ABILITY_THRESHOLD_RESOURCE'});
  // Keep both targets free of passive effect protection for the threshold proof.
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'active',1)||!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',1))
   return Object.assign(requirements,{boardBonusBlocked:'NO_UNPROTECTED_COUNTER_TARGETS'});
 }
 if(m==='MASS_PLACE_COUNTERS'&&plan.predicate==='opponentActiveStatus'){
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'active',1)||!reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>plan.amount*10,'bench',1))
   return Object.assign(requirements,{boardBonusBlocked:'NO_STATUS_COUNTER_TARGETS'});
 }
 if(m==='MASS_PLACE_COUNTERS'&&plan.target==='bothAbility'){
  reserve(r=>mon(r,null,0)&&r.abilities.length>0,'bench',1);
  reserve(r=>mon(r,null,0)&&r.abilities.length===0,'bench',1);
 }
 if(m==='ABILITY_TYPED_COST_DRAW_LIMIT'){
  const energy=reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,'hand');
  if(plan.partnerName){
   reserve(r=>mon(r,null,0)&&r.name===plan.partnerName,'bench');
   if(ensure(deckIndex,source,2))requirements.push({side:0,zone:'bench',printId:source.officialCardId});
   if(energy&&ensure(deckIndex,energy,2))requirements.push({side:0,zone:'hand',printId:energy.officialCardId});
  }
 }
 if(plan.requiresPlayedSupporter){
  const supporter=reserve(r=>r.category==='supporter'&&r.name===plan.requiresPlayedSupporter&&r.mainPlan,'hand');
  if(!supporter)return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_RESOURCE'});
  if(plan.requiresPlayedSupporter==='アンズの秘技'){
   if(!reserveEnergy('悪',2))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_ENERGY'});
  }else if(plan.requiresPlayedSupporter==='カナリィ'){
   if(!reserve(r=>mon(r,'雷',0)&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan),'deck')||!reserveEnergy('雷',3))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_SEARCH_RESOURCE'});
  }
 }
 if(m==='ADRENA_BRAIN'&&plan.sharedWording){
  if(!reserve(r=>mon(r,null,0)&&!r.name.startsWith('ロケット団の')&&!r.abilities.length&&r.facts.hp>30,'bench'))return Object.assign(requirements,{teamBoostBlocked:'NO_COUNTER_MOVE_BOUNDARY_PRINT'});
  if(!plan.ownRocket&&!reserveEnergy('悪',1))return Object.assign(requirements,{teamBoostBlocked:'NO_ADRENA_DARK_ENERGY'});
 }
 if(m==='SUPPORTER_NON_RULE_DISCARD_DRAW')reserve(r=>r.category==='pokemon'&&!r.facts.rulePokemon,'hand');
 if(m==='TRAINER_OPPONENT_NAME_SEARCH'){
  const plain=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  const active=reserve(plain,'active',1);
  if(!active||!reserve(r=>plain(r)&&r.name===active.name,'deck')||!reserve(r=>plain(r)&&r.name!==active.name,'deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_NAME_SEARCH_FIXTURE'});
 }
 if(m==='TRAINER_TYPED_SPLIT_RECOVER'){
  for(let i=0;i<plan.limit;i++){
   if(!reserve(r=>mon(r,plan.type,0),'discard')||!reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,'discard'))return Object.assign(requirements,{teamBoostBlocked:'NO_SPLIT_RECOVERY_FIXTURE'});
  }
  if(!reserve(r=>isBasicEnergy(r)&&typeOf(r)!==plan.type,'discard'))return Object.assign(requirements,{teamBoostBlocked:'NO_SPLIT_RECOVERY_NEGATIVE'});
 }
 if(m==='TRAINER_POISON_RETREAT_LOCK'){
  const free=r=>mon(r,null,0)&&!r.abilities.length&&r.facts.retreatCost===0&&r.attacks.every(a=>a.plan);
  if(!reserve(free,'active',1)||!reserve(free,'bench',1))return Object.assign(requirements,{teamBoostBlocked:'NO_FREE_RETREAT_POISON_LOCK_FIXTURE'});
 }
 if(plan.endTrainerTurn){
  const plain=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  if(!reserve(plain,'active',0)||!reserve(plain,'active',1))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_END_TURN_FIXTURE'});
  for(let i=0;i<plan.limit;i++){
   const predicate=m==='MASS_ENERGY_ROUTE'?r=>isBasicEnergy(r)&&typeOf(r)===plan.type:r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH';
   if(!reserve(predicate,'deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_FULL_END_TURN_RESOURCE_FIXTURE'});
  }
 }
 if(m==='MASS_ZONE_TRANSFER'){
  if(plan.requiresTera)reserveTera('bench');
  if(plan.requiresActiveAbility){
   const named=reserve(r=>mon(r,null,0)&&r.abilities.some(a=>a.name===plan.requiresActiveAbility&&a.plan)&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan),'bench');
   if(!named)return Object.assign(requirements,{teamBoostBlocked:'NO_ACTIVE_ABILITY_SEARCH_RESOURCE'});
  }
  const filter=r=>{
   if(!recoveryRecordAllowed(r,plan))return false;
   if(plan.category==='pokemonOrBasicEnergy')return isBasicEnergy(r)?(!plan.energyType||typeOf(r)===plan.energyType):r.category==='pokemon'&&(!plan.type||r.facts.types.includes(plan.type))&&(!Number.isInteger(plan.stage)||r.facts.stage===plan.stage)&&(!plan.team||r.name.startsWith(plan.team+'の'));
   if(plan.names&&!plan.names.includes(r.name))return false;
   if(plan.nameExact&&r.name!==plan.nameExact)return false;
   if(plan.maxHp!==undefined&&!(r.facts?.hp<=plan.maxHp))return false;
   if(plan.retreatCost!==undefined&&r.facts.retreatCost!==plan.retreatCost)return false;
   if(plan.resistanceType&&!r.facts.resistance?.types?.includes(plan.resistanceType))return false;
   if(plan.category==='any')return true;
   if(plan.nameContains&&!r.name.includes(plan.nameContains))return false;
   if(plan.category==='categorySet')return plan.categories.includes(r.category);
   if(plan.energyTypes&&(!isBasicEnergy(r)||!plan.energyTypes.includes(typeOf(r))))return false;
   if(plan.category==='basicEnergy')return isBasicEnergy(r)&&(!plan.type||typeOf(r)===plan.type);
   if(plan.category==='trainer')return ['item','supporter','tool','stadium'].includes(r.category);
   return r.category===plan.category&&(!plan.type||r.category==='energy'&&typeOf(r)===plan.type||r.facts.types?.includes(plan.type))&&
    (plan.stage==null||plan.stage==='evolved'&&r.facts.stage>0||r.facts.stage===plan.stage)&&(!plan.team||r.name.startsWith(plan.team+'の'));
  };
  let target;
  if(plan.names){
   const family=source.officialCardId==='46432'&&plan.names.includes('イッカネズミex');
   for(const name of plan.names){
    if(family&&name==='イッカネズミex'&&!legal.some(r=>r.name===name)){
      if(!ensure(deckIndex,source,3))return Object.assign(requirements,{teamBoostBlocked:'NO_IN_SCOPE_FAMILY_MAX_RESOURCE'});
      console.log('OUT_OF_FIXED_SCOPE_NAMED_TARGET',name);continue;
    }
    const chosen=source.name===name?source:pick(r=>filter(r)&&r.name===name);
    if(!chosen||!ensure(deckIndex,chosen,plan.namedSelfBench?plan.limit+(chosen.officialCardId===source.officialCardId?1:0):chosen.officialCardId===source.officialCardId?2:1))
     return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_BENCH_SEARCH_TARGET:'+name});
    requirements.push({side:0,zone:plan.zone,printId:chosen.officialCardId});
    target||=chosen;
   }
  }else if(plan.category==='categorySet'){
   for(const category of plan.categories){const chosen=reserve(r=>r.category===category&&filter(r),plan.zone);if(!target)target=chosen;}
  }else if(plan.distinctBy==='energyType'){
   const types=plan.energyTypes||['草','炎','水','雷','超','闘','悪','鋼'];
   for(const type of types){
    const chosen=pick(r=>filter(r)&&typeOf(r)===type);
    if(chosen&&ensure(deckIndex,chosen,kindAttackCost(e,type)+1)){
     requirements.push({side:0,zone:plan.zone,printId:chosen.officialCardId});
     if(!target)target=chosen;
    }
   }
  }else if(plan.category==='pokemonOrBasicEnergy'){
   target=reserve(r=>r.category==='pokemon'&&filter(r),plan.zone);
   const energy=reserve(r=>isBasicEnergy(r)&&filter(r),plan.zone);
   if(!target)target=energy;
  }else target=reserve(filter,plan.zone);
  if(target?.category==='energy'&&kindAttackCost(e,typeOf(target))>0)reserveEnergy(typeOf(target),kindAttackCost(e,typeOf(target))+1);
 }
 if(plan.previousKnockoutType){
  const qualifies=r=>r.category==='pokemon'&&(plan.previousKnockoutType==='rocket'?r.name.startsWith('ロケット団の'):verifiedMegaRecord(r));
  if(!reserve(qualifies,'discard'))return Object.assign(requirements,{teamBoostBlocked:'NO_TYPED_KO_PRINT_FIXTURE'});
  if(plan.previousKnockoutType==='mega'){
   const target=reserve(r=>qualifies(r)&&r.facts.basic,'active');
   if(!target)return Object.assign(requirements,{teamBoostBlocked:'NO_MEGA_ENERGY_TARGET_FIXTURE'});
   reserve(isBasicEnergy,'deck');reserve(isBasicEnergy,'deck');
  }
 }
 if(m==='TRAINER_OGERPON_SWAP'){
  const mask=r=>mon(r,null,0)&&(plan.anyBasic||r.facts.rulePokemon&&r.name.includes('オーガポン')&&r.name.endsWith('ex'));
  const active=reserve(mask,'active');
  if(!active||!reserve(r=>mask(r)&&r.facts.hp>20&&(plan.pairRequired?r.name!==active.name:r.name===active.name),'discard'))return Object.assign(requirements,{teamBoostBlocked:'NO_OGERPON_SWAP_FIXTURE'});
  if(plan.pairRequired){if(!ensure(deckIndex,source,2))return Object.assign(requirements,{teamBoostBlocked:'NO_SWAP_PAIR_FIXTURE'});requirements.push({side:0,zone:'hand',printId:source.officialCardId});}
  reserve(isBasicEnergy,'deck');
 }
 if(m==='TRAINER_OPPONENT_TOP_BENCH'){
  for(let i=0;i<3;i++)if(!reserve(r=>mon(r,null,0),'deck',1))return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_TOP_BENCH_FIXTURE'});
 }
 if(m==='TRAINER_TOP_TYPED_BENCH'){
  if(!reserve(r=>mon(r,plan.type,'evolved'),'deck')||!reserve(r=>mon(r,plan.type,0),'deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_TOP_TYPED_BENCH_EXACT_FIXTURE'});
 }
 if(e.plan.batchSearch){
  const filter=r=>m==='SEARCH_BASIC_TO_BENCH_ATTACK'?mon(r,plan.type,0)&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.nameExact||r.name===plan.nameExact):
   plan.filter==='any'?r.category==='item':
   plan.filter==='basicEnergy'?isBasicEnergy(r):
   plan.filter==='typedBasicEnergy'?isBasicEnergy(r)&&typeOf(r)===plan.type:
   plan.filter==='typedPokemon'?mon(r,plan.type):
   plan.filter==='typedPokemonOrBasicEnergy'?mon(r,plan.type):
   plan.filter==='typedPokemonOrStadium'?mon(r,plan.type):r.category===plan.filter;
  const target=reserve(filter,'deck');
  if(target?.category==='energy'&&kindAttackCost(e,typeOf(target))>0)reserveEnergy(typeOf(target),kindAttackCost(e,typeOf(target))+1);
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.opponentEnergyLimit){
  for(let i=0;i<2;i++)if(!reserve(isBasicEnergy,'deck',1))
   return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_ROUTE_ENERGY'});
  if(!reserve(r=>mon(r,null,0),'bench',1))
   return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_ROUTE_BENCH'});
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.energyName){
  const named=reserve(r=>r.category==='energy'&&r.name===plan.energyName&&r.mainPlan,'discard');
  if(!named||!ensure(deckIndex,named,2))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ENERGY_RESOURCE'});
  requirements.push({side:0,zone:'discard',printId:named.officialCardId});
  if(!reserveEnergy('闘',1))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ENERGY_BOUNDARY'});
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.target==='ownActive'){
  if(!reserve(r=>mon(r,null,0)&&r.name.startsWith(plan.team+'の')&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan),'active'))return Object.assign(requirements,{teamBoostBlocked:'NO_ACTIVE_TEAM_ROUTE_RESOURCE'});
  if(!reserve(r=>mon(r,null,0)&&!r.name.startsWith(plan.team+'の')&&!r.abilities.length,'bench'))return Object.assign(requirements,{teamBoostBlocked:'NO_ACTIVE_TEAM_ROUTE_BOUNDARY'});
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.holderNameContains){
  if(!ensure(deckIndex,source,3))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ROUTE_SOURCE_COPIES'});
  requirements.push({side:0,zone:'bench',printId:source.officialCardId},{side:0,zone:'bench',printId:source.officialCardId});
  if(!reserve(r=>mon(r,null,0)&&!r.name.includes(plan.holderNameContains)&&!r.abilities.length,'bench'))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ROUTE_NEGATIVE_HOLDER'});
  if(!reserveEnergy(plan.type,4)||!reserveEnergy('雷',1))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ROUTE_ENERGY_BOUNDARY'});
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.requiresFieldNames){
  for(const name of plan.requiresFieldNames){
   const reserved=reserve(r=>mon(r,null,0)&&r.name===name&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan),'bench');
   if(!reserved)return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_ROUTE_FIELD_RESOURCE'});
  }
 }
 if(m==='MASS_ENERGY_ROUTE'&&!['self','ownActive'].includes(plan.target)&&(plan.holderType||plan.team||plan.holderTypes||plan.holderNames||plan.holderPrism)){
  const valid=r=>mon(r,plan.holderType,0)&&(!plan.team||r.name.startsWith(plan.team+'の'))&&(!plan.holderTypes||plan.holderTypes.some(t=>r.facts.types.includes(t)))&&(!plan.holderNames||plan.holderNames.includes(r.name))&&(!plan.holderPrism||hasPrism(r,plan.holderPrism));
  if(plan.allHolders&&plan.holderPrism){
   const active=reserve(valid,'active');
   if(!active||!reserve(r=>valid(r)&&r.officialCardId!==active.officialCardId,'bench')||!reserve(r=>mon(r,null,0)&&!hasPrism(r,plan.holderPrism),'bench')||!reserveEnergy(null,3))return Object.assign(requirements,{teamBoostBlocked:'NO_ALL_PRISM_ROUTE_RESOURCE'});
  }else if(plan.poisonActive){
   const active=reserve(valid,'active');
   reserve(r=>valid(r)&&r.officialCardId!==active?.officialCardId,'bench');
  }else{
   const first=reserve(valid,'bench');
   if(plan.oneEach&&first)reserve(r=>valid(r)&&r.officialCardId!==first.officialCardId,'bench');
  }
 }
 if(m==='ATTACK_LIMITED_TYPE_ENERGY_ROUTE'){
  const types=plan.groups[0].distinct?['草','雷','水']:plan.groups.map(g=>g.type);
  for(const type of types){
   const count=plan.groups[0].distinct?2:plan.groups.find(g=>g.type===type).limit;
   for(let i=0;i<count;i++)if(!reserve(r=>isBasicEnergy(r)&&typeOf(r)===type,'deck'))
    return Object.assign(requirements,{boardBonusBlocked:'NO_LIMITED_ROUTE_ENERGY_RESOURCE'});
  }
  if(plan.teraTarget&&(!reserveTera('bench')||!reserve(r=>mon(r,null,0)&&!r.facts.teraBenchProtection&&!r.abilities.length,'bench')))
   return Object.assign(requirements,{boardBonusBlocked:'NO_TERA_TARGET_RESOURCE'});
  if(!plan.teraTarget&&!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_ROUTE_BENCH_RESOURCE'});
 }
 if(m==='MASS_ENERGY_ROUTE'&&plan.requiresTera)reserveTera('active');
 if(m==='MASS_ENERGY_ROUTE'&&plan.requiresMegaType)reserveEnergy(plan.type,3);
 if(m==='MASS_ENERGY_ROUTE'&&plan.distinctEnergyTypes){for(const type of plan.energyTypes)if(!reserveEnergy(type,3))return Object.assign(requirements,{teamBoostBlocked:'NO_DUAL_ROUTE_BASIC_ENERGY'});}
 if(m==='MASS_ENERGY_ROUTE'&&plan.origin==='activeEntry')reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand');
 if(m==='SUPPORTER_MEGA_HEAL_RETURN_ENERGY')reserve(r=>mon(r,null,0)&&verifiedMegaRecord(r),'active');
 if(m==='HEAL_ACTIVE_DAMAGE'&&plan.team)reserve(r=>mon(r,null,0)&&r.name.startsWith(plan.team+'の'),'active');
 if(m==='HEAL_ACTIVE_DAMAGE'&&plan.minimumEnergy)for(let i=0;i<plan.minimumEnergy;i++)reserve(isBasicEnergy,'deck');
 if(m==='MASS_HEAL_SCOPE'&&plan.discardSourceEnergy){
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench'))return Object.assign(requirements,{boardBonusBlocked:'NO_DISCARD_HEAL_BENCH_FIXTURE'});
 }
 if(m==='MASS_HEAL_SCOPE'&&plan.type)reserve(r=>mon(r,plan.type,0),plan.scope==='active'&&source.category!=='pokemon'?'active':'bench');
 if(m==='ABILITY_SWITCH_OWN'&&plan.requiresOwnMega&&!reserve(r=>mon(r,null,0)&&!verifiedMegaRecord(r),'bench'))return Object.assign(requirements,{teamBoostBlocked:'NO_NON_MEGA_SWITCH_FIXTURE'});
 const megaType=m==='ABILITY_SWITCH_OWN'&&plan.requiresOwnMega?'*':['MASS_HEAL_OWN','MASS_ENERGY_ROUTE'].includes(m)?plan.requiresMegaType:e.proofConditionalDamage?.mode==='megaType'?e.proofConditionalDamage.type:null;
 if(megaType){
  const exact=r=>verifiedMegaRecord(r)&&(megaType==='*'||r.facts.types.includes(megaType));
  // Prefer a real basic Mega ex; otherwise reserve and legally evolve its
  // full printed evolutionary line, without forging a field card.
  const basic=reserve(r=>exact(r)&&r.facts.basic,'bench');
  if(!basic){
   const chain=r=>{
    if(r.facts.basic)return [r];
    for(const parent of legal.filter(c=>c.category==='pokemon'&&c.name===r.facts.evolvesFrom&&c.facts.stage===r.facts.stage-1)){
     const prefix=chain(parent);if(prefix)return [...prefix,r];
    }
    return null;
   };
   const candidates=legal.filter(exact).map(chain).filter(Boolean).sort((a,b)=>a.length-b.length);
   let reserved=false;
   for(const line of candidates){
    const old=manifest.decks[deckIndex].cards.map(c=>({...c})),oldProtected=new Set(reservedPrints.get(deckIndex)||[]);
    if(!line.every(r=>ensure(deckIndex,r,requiredCopies(requirements,0,r.officialCardId)))){
     manifest.decks[deckIndex].cards=old;reservedPrints.set(deckIndex,oldProtected);continue;
    }
    line.forEach((r,i)=>requirements.push({side:0,zone:i?'hand':'bench',printId:r.officialCardId}));
    requirements.megaTypeChain=line.map(r=>r.officialCardId);reserved=true;break;
   }
   if(!reserved)return Object.assign(requirements,{teamBoostBlocked:'NO_VERIFIED_TYPED_MEGA_EVOLUTION_LINE'});
  }
 }
 if(e.proofTrainerLock){reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand',1);reserve(r=>r.category==='tool'&&r.mainPlan?.mechanic==='CIRCULATOR','hand',1);if(e.proofStadiumLock)reserve(r=>r.category==='stadium'&&r.mainPlan&&r.mainPlan.mechanic!=='SUPPRESS_RULE_ABILITIES','hand',1);}
 if(e.proofRetreatEvolved){
  const target=legal.find(r=>mon(r,null,1)&&!r.abilities.length&&r.facts.retreatCost>0&&legal.some(b=>mon(b,null,0)&&!b.abilities.length&&b.name===r.facts.evolvesFrom));
  const base=target&&legal.find(b=>mon(b,null,0)&&!b.abilities.length&&b.name===target.facts.evolvesFrom);
  if(!base||!ensure(1-deckIndex,base)||!ensure(1-deckIndex,target))requirements.retreatEvolvedBlocked='NO_RETREAT_EVOLVED_RESOURCE';
  else{requirements.push({side:1,zone:'active',printId:base.officialCardId},{side:1,zone:'hand',printId:target.officialCardId});requirements.retreatEvolvedChain=[base.officialCardId,target.officialCardId];}
 }
 if(e.proofAbilityEnergy){
  const energy=pick(r=>isBasicEnergy(r)&&typeOf(r)===e.proofAbilityEnergy);
  if(!ensure(deckIndex,energy,1))return Object.assign(requirements,{teamBoostBlocked:'NO_ABILITY_ENERGY_DECK_RESOURCE'});
  requirements.push({side:0,zone:'deck',printId:energy.officialCardId});
 }

 if(e.proofConditionalDamage?.mode==='opponentAbility'){
  const safe=r=>mon(r,null,0)&&!r.facts.weakness?.types.some(t=>source.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>source.facts.types.includes(t))&&r.facts.hp>Number.parseInt(e.damage,10)+(e.plan.bonus||0)+e.proofConditionalDamage.amount;
  reserve(r=>safe(r)&&r.abilities.length&&r.abilities.every(a=>a.plan?.mechanic==='DASH'),'active',1);
  reserve(r=>safe(r)&&!r.abilities.length,'bench',1);
 }
 if(e.proofConditionalRetreat==='opponentEx'){
  const ex=reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!r.abilities.length,'bench',1);
  if(!ex)return Object.assign(requirements,{teamBoostBlocked:'NO_RETREAT_EX_DECK_RESOURCE'});
  const plain=reserve(r=>mon(r,null,0)&&!r.name.endsWith('ex')&&!r.abilities.length,'active',1);
  if(!plain)return Object.assign(requirements,{teamBoostBlocked:'NO_RETREAT_NON_EX_ACTIVE_RESOURCE'});
 }
 if(e.proofConditionalRetreat==='benchAura')reserve(r=>mon(r,null,0)&&r.facts.retreatCost>0&&!r.abilities.length,'bench');
 if(m==='MASS_HEAL_OWN'&&plan.requiresAttachedType)reserveEnergy(plan.requiresAttachedType,5);
 if(m==='RUN_AWAY_DRAW'&&plan.noDraw){
  if(!reserve(r=>isBasicEnergy(r)&&typeOf(r)==='超','deck')||!reserve(r=>r.category==='tool'&&r.mainPlan?.mechanic==='CIRCULATOR','deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_RETURN_STACK_PHYSICAL_ATTACHMENTS'});
 }
 if(e.proofSpecialHp&&!reserve(r=>r.category==='energy'&&r.mainPlan?.mechanic==='IGNITION','deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_SPECIAL_HP_ENERGY_RESOURCE'});
 if(e.proofHpThreshold){
  const plan=e.proofHpThreshold,energy=pick(r=>isBasicEnergy(r)&&typeOf(r)===plan.type);
  // Reserve only the physically needed cards, not thirteen copies in a deck
  // whose basic-Energy donor pool may contain fewer than thirteen.
  const typedCost=(e.cost||[]).filter(t=>t===plan.type).length;
  const count=Math.max(plan.threshold,typedCost);
  if(!ensure(deckIndex,energy,count))return Object.assign(requirements,{teamBoostBlocked:'NO_HP_THRESHOLD_DECK_RESOURCES'});
  // Colorless requirements need not use this type. Preserve the exact
  // threshold minus typed cost in the deck before the fixture assigns
  // prizes and attaches all other available Energy to the attacker.
  for(let i=0;i<Math.max(0,count-typedCost);i++)requirements.push({side:0,zone:'deck',printId:energy.officialCardId});
 }
 if(m==='MASS_HEAL_OWN'&&plan.type&&!plan.discardHealedEnergy)
  reserve(r=>mon(r,plan.type,0),plan.target==='active'&&source.category!=='pokemon'?'active':'bench');
 if(m==='MASS_HEAL_OWN'&&plan.discardHealedEnergy){
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench')||!reserveEnergy(null,3))requirements.healDiscardBlocked='NO_HEAL_DISCARD_PHYSICAL_RESOURCES';
 }
 if(m==='ATTACK_DISCARD_OPPONENT_DECK_TOP'&&plan.supporterPrism){
  if(!reserve(r=>r.category==='supporter'&&r.mainPlan.mechanic==='TRAINER_TOP_SELECT_DISCARD'&&hasPrism(r,plan.supporterPrism),'hand'))
   return Object.assign(requirements,{teamBoostBlocked:'NO_PLAYABLE_PRISM_SUPPORTER'});
 }
 if(m==='ATTACK_ZONE_DISCARD_DAMAGE'&&plan.mode==='optionalNamedSupporterDamage'){
   for(let i=0;i<2;i++)if(!reserve(r=>r.category==='supporter'&&r.name.includes(plan.nameContains),'hand'))return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_DAMAGE_FIXTURE'});
  }
  if(m==='ATTACK_DISCARD_OPPONENT_DECK_TOP'&&plan.supporterName){
   const supporter=reserve(r=>r.category==='supporter'&&r.name===plan.supporterName&&r.mainPlan,'hand');
   if(!supporter)return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_MILL_FIXTURE'});
   if(supporter.mainPlan.mechanic==='RECOVER_TYPED_DISCARD'){
    const type=supporter.mainPlan.type;
    const recovery=reserve(r=>isBasicEnergy(r)&&typeOf(r)===type,'discard');
    if(!recovery||!ensure(deckIndex,recovery,kindAttackCost(e,type)+1))
      return Object.assign(requirements,{teamBoostBlocked:'NO_NAMED_SUPPORTER_RECOVERY_RESOURCE'});
   }
  }
  if(m==='ATTACK_SWITCH_THEN_DAMAGE'&&plan.supporterName){
   if(!reserve(r=>r.category==='supporter'&&r.name===plan.supporterName&&r.mainPlan?.mechanic==='TRAINER_HAND_TRIM','hand')||
      !reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',1))
    return Object.assign(requirements,{teamBoostBlocked:'NO_FORCED_SWITCH_SUPPORTER_RESOURCES'});
  }
  if(m==='ATTACK_ZONE_DISCARD_DAMAGE'&&['optionalEnergyTarget','optionalEnergyBonus'].includes(plan.mode)){
  for(let i=0;i<plan.limit;i++)if(!reserve(isBasicEnergy,'hand'))return Object.assign(requirements,{teamBoostBlocked:'NO_OPTIONAL_ENERGY_HAND_FIXTURE'});
 }
 if(m==='ATTACK_ZONE_DISCARD_DAMAGE'&&plan.mode==='requiredBasicHand'){
  if(!reserveEnergy(plan.type,plan.count+kindAttackCost(e,plan.type)+2))return Object.assign(requirements,{teamBoostBlocked:'NO_HAND_COST_ENERGY_STOCK'});
  for(let i=0;i<plan.count;i++)if(!reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.type,'hand'))return Object.assign(requirements,{teamBoostBlocked:'NO_HAND_COST_PHYSICAL_CARDS'});
 }
 if(m==='ATTACK_GUARDED_DAMAGE'){
  if(plan.predicate==='ownAttachedNamedEnergy'&&
     !reserve(r=>r.category==='energy'&&r.name===plan.energyName&&r.mainPlan,'deck'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_NAMED_GUARD_ENERGY_RESOURCE'});
  if(plan.predicate==='opponentEx'){
   reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!r.abilities.length,'active',1);
   reserve(r=>mon(r,null,0)&&!r.name.endsWith('ex'),'bench',1);
  }
  if(plan.predicate==='ownBenchedNames')for(const name of plan.names)reserve(r=>mon(r,null,0)&&r.name===name,'bench');
  if(plan.predicate==='stadium')reserve(r=>r.category==='stadium'&&r.mainPlan?.mechanic==='JAMMING','deck');
 }
 if(m==='ATTACK_COIN_DISCARD_DEFENDER_ENERGY'&&plan.status){
  const defender=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&r.facts.hp>Number(e.damage)*2,'active',1);
  if(!defender||!reserveEnergy(null,3,1-deckIndex))return Object.assign(requirements,{boardBonusBlocked:'NO_COIN_STATUS_DISCARD_FIXTURE'});
 }
 if(m==='MASS_BOARD_BONUS'){
  if(plan.predicate==='previousAttackDamageKnockout'){
   const victim=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&(!plan.team||r.name.startsWith(plan.team+'の')),'bench');
   const reply=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&victim&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&fixtureTypeDamage(a,r,victim)>=10),'active',1);
   if(!victim||!reply)return Object.assign(requirements,{boardBonusBlocked:'NO_PREVIOUS_ATTACK_KO_PRINTS'});
   const attack=reply.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&fixtureTypeDamage(a,reply,victim)>=10);
   if(!ensureAttackCost(reply,1-deckIndex,attack))return Object.assign(requirements,{boardBonusBlocked:'NO_PREVIOUS_ATTACK_KO_PAYMENT'});
   requirements.previousAttackKoVictim=victim.officialCardId;
   requirements.previousAttackKoReply=reply.officialCardId;
   requirements.previousAttackKoIndex=reply.attacks.indexOf(attack);
  }
  if(plan.predicate==='ownFieldEnergyThreshold'){
   const type=e.cost.find(t=>t!=='無色')||null;
   const defender=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&r.facts.weakness?.types.some(t=>source.facts.types.includes(t))&&r.facts.hp>plan.base+plan.bonus,'active',1);
   const bench=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan),'bench');
   if(!defender||!bench||!reserveEnergy(type,plan.threshold+2))return Object.assign(requirements,{boardBonusBlocked:'NO_UNTYPED_THRESHOLD_WEAKNESS_RESOURCE'});
  }
  if(plan.predicate==='healedThisTurn')reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='HEAL_DAMAGE','hand');
  if(plan.predicate==='becameActive')reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand');
  if(plan.predicate==='sharedFieldType'){
   reserve(r=>mon(r,null,0)&&r.facts.types.some(type=>source.facts.types.includes(type)),'active',1);
   reserve(r=>mon(r,null,0)&&r.facts.types.every(type=>!source.facts.types.includes(type)),'bench',1);
  }
  if(plan.predicate==='stadiumPresent')reserve(r=>r.category==='stadium'&&r.mainPlan?.mechanic==='JAMMING','deck');
  if(plan.predicate==='ownNamedEnergy')reserve(r=>r.category==='energy'&&r.name===plan.name,'deck');
  if(plan.predicate==='playedSupporter')reserve(r=>boardSupporterMatches(r,plan)&&r.mainPlan?.mechanic===(plan.supporterPrism?'DECK_ORDER_SELECT':'MASS_HAND_FLOW'),'hand');
  if(plan.predicate==='ownBenchNamedEnergy'){
   const energy=reserve(r=>r.category==='energy'&&r.name===plan.name&&r.mainPlan,'deck');
   if(!energy)return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_NAMED_BENCH_ENERGY'});
   const type=energy.mainPlan.energyType;
   if(!reserve(r=>mon(r,type||null,0)&&!r.abilities.length,'bench'))
    return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_NAMED_BENCH_ENERGY_HOLDER'});
  }
  if(['opponentRetreatZero','opponentRetreatAtLeast'].includes(plan.predicate)){
   const match=r=>plan.predicate==='opponentRetreatZero'?r.facts.retreatCost===0:r.facts.retreatCost>=plan.threshold;
   const eligible=r=>mon(r,null,0)&&!r.abilities.length;
   reserve(r=>eligible(r)&&match(r),'active',1);
   reserve(r=>eligible(r)&&!match(r),'bench',1);
  }
  if(plan.predicate==='opponentFieldPrism'&&!reserve(r=>mon(r,null,0)&&hasPrism(r,plan.prism==='古代'?'ancient':'future'),'bench',1))
  return Object.assign(requirements,{boardBonusBlocked:'NO_OPPONENT_PRISM_BENCH'});
 if(plan.predicate==='ownBenchTera')reserveTera('bench');
  if(['ownFieldTypedThreshold','ownActiveTypedThreshold','discardBasicThreshold'].includes(plan.predicate))reserveEnergy(plan.type,plan.threshold+kindAttackCost(e,plan.type));
  if(plan.predicate==='discardAbilityThreshold'){
   for(let i=0;i<plan.threshold;i++){
    if(!reserve(r=>registeredDiscardAbility(r,plan.name),'discard'))
     return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_DISCARD_ABILITY_THRESHOLD_RESOURCE'});
   }
   if(!reserve(r=>mon(r,null,0)&&r.attacks.length&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan)&&!r.abilities.some(a=>a.name===plan.name),'discard'))
    return Object.assign(requirements,{boardBonusBlocked:'NO_DISCARD_ABILITY_NEGATIVE_CONTROL'});
  }
  if(plan.predicate==='discardNamed')reserve(r=>r.name===plan.name,'discard');
  if(plan.predicate==='ownBenchNamedDamaged')reserve(r=>mon(r,null,0)&&r.name===plan.name,'bench');
  if(plan.predicate==='opponentFieldType'){
   reserve(r=>mon(r,null,0)&&!r.facts.types.includes(plan.type),'active',1);
   reserve(r=>mon(r,null,0)&&r.facts.types.includes(plan.type),'bench',1);
  }
  if(plan.predicate==='equalActiveEnergy'){
   // Reserve one physical basic Energy beyond equality before prizes are dealt.
   const needed=(e.cost||[]).length+1;
   for(let i=0;i<needed;i++)if(!reserve(isBasicEnergy,'deck',1))
    return Object.assign(requirements,{boardBonusBlocked:'NO_EQUAL_ENERGY_BOUNDARY_RESOURCE'});
  }else if(plan.predicate==='moreActiveEnergy'){
   const needed=Math.max(1,(e.cost||[]).length);
   reserveEnergy(null,needed+1,1-deckIndex);
  }
  if(plan.predicate==='ownBenchNamed'||plan.predicate==='ownBenchContains'){
   for(const name of plan.names||[plan.name]){
    const named=r=>mon(r,null,null)&&(plan.predicate==='ownBenchNamed'?r.name===name:r.name.includes(name));
    if(reserve(r=>named(r)&&r.facts.basic,'bench'))continue;
    let chain;
    outer:for(const target of legal.filter(r=>named(r)&&!r.facts.basic).sort((a,b)=>a.facts.stage-b.facts.stage)){
     for(const line of evolutionLines(target,legal)){
      if(tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,line,(i,r)=>ensure(i,r,requiredCopies(requirements,0,r.officialCardId)))){
       chain=line;break outer;
      }
     }
    }
    if(!chain)return Object.assign(requirements,{boardBonusBlocked:'NO_NAMED_BENCH_LINE:'+name});
    requirements.push({side:0,zone:'bench',printId:chain[0].officialCardId});
    for(const record of chain.slice(1))requirements.push({side:0,zone:'hand',printId:record.officialCardId});
    (requirements.namedBenchChains||=[]).push(chain.map(record=>record.officialCardId));
   }
  }
  if(plan.predicate==='opponentType'||plan.predicate==='opponentResistance'||plan.predicate==='opponentTera'){
   const matches=r=>plan.predicate==='opponentType'?r.facts.types.includes(plan.type):plan.predicate==='opponentResistance'?!!r.facts.resistance?.types.includes(plan.type):r.facts.teraBenchProtection===true;
   reserve(r=>mon(r,null,0)&&matches(r),'active',1);
   reserve(r=>mon(r,null,0)&&!matches(r),'bench',1);
  }
  if((plan.predicate==='ownStadium'||plan.predicate==='stadiumContains')&&!reserveStadium(r=>plan.predicate==='ownStadium'||r.name.includes(plan.name)))return Object.assign(requirements,{boardBonusBlocked:'NO_REGISTERED_BOARD_BONUS_STADIUM'});
 }
 if(m==='MASS_CONTEXT_BONUS'&&plan.predicate==='ownTypedBench')reserve(r=>mon(r,plan.type,plan.stage),'bench');
 if(m==='ABILITY_SEARCH_TYPED_EVOLUTION')reserve(r=>mon(r,plan.type,'evolved'),'deck');
 if(m==='DISCARD_TO_SEARCH_DISTINCT_CATEGORIES'&&plan.discardAll){
  reserve(r=>mon(r,null,0),'deck');reserve(r=>r.category==='supporter','deck');reserve(isBasicEnergy,'deck');
 }
 if(m==='TRAINER_RETURN_OPPONENT_ENERGY')reserve(isBasicEnergy,'deck',1);
 if(m==='TRAINER_RETURN_OWN_STACK'){
  const plain=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  if(!reserve(r=>plain(r)&&(!plan.type||r.facts.types.includes(plan.type)),'bench')||!reserve(plain,'active')||!reserve(plain,'active',1)||!reserve(r=>r.category==='tool'&&r.mainPlan?.mechanic==='CIRCULATOR','deck')||!reserveEnergy(null,2))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_RETURN_STACK_RESOURCES'});
 }
 if(m==='TRAINER_SCOPED_ATTACK_BOOST'){
  const attacker=reserve(r=>scopedBoostAttack(r,plan.scope)&&(plan.scope==='nonRule'?!r.facts.rulePokemon:verifiedMegaRecord(r)),'active');
  if(!attacker||!ensureAttackCost(attacker,deckIndex,scopedBoostAttack(attacker,plan.scope)))return Object.assign(requirements,{teamBoostBlocked:'NO_SCOPED_BOOST_ATTACKER_RESOURCES'});
  reserve(r=>mon(r,null,0)&&!r.abilities.length,'active',1);
  reserve(r=>mon(r,null,0)&&Boolean(r.facts.rulePokemon)!==(plan.scope==='mega'),'bench');
 }
 if(m==='TRAINER_HEAL_DISCARD_ENERGY'){reserve(r=>mon(r,null,0),'bench');reserveEnergy(null,2);}
 if(m==='TRAINER_SWITCH_MOVE_ENERGY'){reserve(r=>mon(r,null,0),'bench');reserveEnergy(null,3);}
 if(m==='TRAINER_ATTACK_PRIZE_BONUS'){
  const wanted=plan.requiredNames||[],attackOf=r=>r.attacks.find(a=>['VANILLA_DAMAGE','ATTACK_DRAW','RECOIL_DAMAGE','NO_NEXT_ATTACK','ATTACK_APPLY_STATUS'].includes(a.plan?.mechanic)&&Number(a.damage)>0);
  const attacker=legal.filter(r=>r.category==='pokemon'&&(plan.scope==='tera'?r.facts.teraBenchProtection:wanted.includes(r.name))&&attackOf(r)).sort((a,b)=>a.facts.stage-b.facts.stage)[0];
  if(!attacker)return Object.assign(requirements,{teamBoostBlocked:'NO_PRIZE_BONUS_ATTACKER'});
  const lines=[];
  for(const name of [attacker.name,...wanted.filter(n=>n!==attacker.name)]){
   const options=name===attacker.name?[attacker]:legal.filter(r=>r.category==='pokemon'&&r.name===name);
   let line;
   outer:for(const r of options)for(const chain of evolutionLines(r,legal)){
    if(tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,chain,(i,c)=>ensure(i,c,requiredCopies(requirements,0,c.officialCardId)))){line=chain;break outer;}
   }
   if(!line)return Object.assign(requirements,{teamBoostBlocked:'NO_PRIZE_BONUS_EXACT_LINE:'+name});
   const zone=lines.length?'bench':'active';
   requirements.push({side:0,zone,printId:line[0].officialCardId});
   for(const c of line.slice(1))requirements.push({side:0,zone:'hand',printId:c.officialCardId});
   lines.push({zone,chain:line.map(c=>c.officialCardId)});
  }
  const attack=attackOf(attacker),costs=new Map();
  for(const type of attack.cost){
   const actual=type==='無色'?(attacker.facts.types.find(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t))||'超'):type;
   costs.set(actual,(costs.get(actual)||0)+1);
  }
  for(const [type,count] of costs)for(let i=0;i<count;i++)if(!reserve(r=>isBasicEnergy(r)&&typeOf(r)===type,'deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_PRIZE_BONUS_ENERGY'});
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length&&!r.facts.weakness?.types.some(t=>attacker.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>attacker.facts.types.includes(t)),'active',1))return Object.assign(requirements,{teamBoostBlocked:'NO_PRIZE_BONUS_DEFENDER'});
  requirements.prizeBonusLines=lines;requirements.prizeBonusAttack=attacker.attacks.indexOf(attack);requirements.prizeBonusCosts=Array.from(costs);
 }
 if(m==='PASSIVE_OPPONENT_SWITCH_REACTION'){
  if(!reserve(r=>r.category==='item'&&r.mainPlan?.mechanic==='SWITCH','hand',1))
   return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_SWITCH_PRINT_FOR_UI'});
 }
 if(m==='PASSIVE_ATTACK_PRIZE_REDUCTION'){
  const hit=r=>(plan.partner||plan.requiredHandCount!==undefined?r.attacks.slice(0,1):r.attacks).find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&a.cost.length<=2);
  const attacker=reserve(r=>mon(r,null,0)&&!r.abilities.length&&(!plan.exOnly||r.name.endsWith('ex'))&&hit(r),'active',1);
  if(!attacker||!ensureAttackCost(attacker,1-deckIndex,hit(attacker)))return Object.assign(requirements,{teamBoostBlocked:'NO_ATTACK_PRIZE_REDUCTION_ATTACKER'});
  if(plan.partner&&!reserve(r=>r.category==='pokemon'&&r.facts.basic&&r.name===plan.partner,'bench'))return Object.assign(requirements,{teamBoostBlocked:'NO_ATTACK_PRIZE_REDUCTION_PARTNER'});
  if(plan.targetType){
    if(!reserve(r=>mon(r,plan.targetType,0)&&!r.facts.rulePokemon&&!r.abilities.length,'bench')||!reserve(r=>mon(r,null,0)&&!r.facts.types.includes(plan.targetType)&&!r.abilities.length,'bench'))
      return Object.assign(requirements,{teamBoostBlocked:'NO_ATTACK_PRIZE_REDUCTION_TYPED_TARGET'});
  }
  if(plan.denyAll&&plan.requiredHandCount===undefined){
    const alt=reserve(r=>mon(r,null,0)&&!r.name.endsWith('ex')&&!r.abilities.length&&hit(r),'bench',1);
    if(!alt||!ensureAttackCost(alt,1-deckIndex,hit(alt)))return Object.assign(requirements,{teamBoostBlocked:'NO_NON_EX_PRIZE_BOUNDARY'});
  }
 }
 if(m==='PASSIVE_RULE_ABILITY_SUPPRESSION'){
  const test=r=>mon(r,null,0)&&r.facts.rulePokemon&&!hasPrism(r,plan.exceptPrism)&&r.abilities.some(a=>a.plan?.mechanic==='PASSIVE_FULL_HP_SURVIVAL');
  for(const side of [0,1])if(!reserve(test,'bench',side))return Object.assign(requirements,{teamBoostBlocked:'NO_PRISM_SUPPRESSION_RESOURCES'});
 }
 if(m==='ATTACK_PRIOR_DAMAGE_BONUS'){
  const attacker=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&Number(a.damage)<=30&&a.cost.length===1&&a.cost[0]==='無色'),'active',1);
  if(!attacker||!reserveEnergy(null,3,1-deckIndex))return Object.assign(requirements,{teamBoostBlocked:'NO_PRIOR_DAMAGE_ATTACKER'});
 }
 if(m==='PASSIVE_ALTERNATE_EVOLUTION'){
  for(const ex of [true,false])if(!reserve(r=>r.category==='pokemon'&&r.facts.stage===1&&r.facts.evolvesFrom===plan.baseName&&(r.facts.rulePokemon&&r.name.endsWith('ex'))===ex,'hand'))
   return Object.assign(requirements,{teamBoostBlocked:'NO_ALTERNATE_EVOLUTION_PRINTS'});
 }
 if((m==='ATTACK_EXTRA_PRIZE'||e.proofIntrinsicPrize)&&!reserve(r=>mon(r,null,0)&&!r.abilities.length,'active',1))
  return Object.assign(requirements,{teamBoostBlocked:'NO_INTRINSIC_PRIZE_DEFENDER'});
 if(['ATTACK_NEXT_NAMED_DAMAGE_SET','ATTACK_TEMPORARY_WEAKNESS'].includes(m)){
  const types=source.facts.types;
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length&&!r.facts.weakness?.types.some(t=>types.includes(t))&&!r.facts.resistance?.types.some(t=>types.includes(t)),'active',1))
   return Object.assign(requirements,{teamBoostBlocked:'NO_NEUTRAL_FOLLOWUP_DEFENDER'});
 }
 if(m==='ATTACK_DELAYED_END_TURN_EFFECT'){
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage)*2,'active',1))
   return Object.assign(requirements,{teamBoostBlocked:'NO_DELAYED_EFFECT_DEFENDER'});
 }
 if(m==='ATTACK_ZONE_BENCH'){
  const valid=r=>r.category==='pokemon'&&(!plan.type||r.facts.types.includes(plan.type));
  if(!reserve(r=>valid(r)&&r.facts.stage>0,plan.zone)||!reserve(r=>valid(r)&&r.facts.basic,plan.zone))
   return Object.assign(requirements,{teamBoostBlocked:'NO_ZONE_BENCH_MIXED_PRINTS'});
  if(plan.zone==='discard'&&!reserve(r=>r.category==='pokemon'&&!valid(r),'discard'))
   return Object.assign(requirements,{teamBoostBlocked:'NO_ZONE_BENCH_WRONG_TYPE'});
 }
 if(m==='ATTACK_FIELD_EVOLUTION'){
  const target=legal.find(r=>r.category==='pokemon'&&r.facts.stage===1&&evolutionLines(r,legal).next().value?.slice(0,1).every(parent=>!plan.type||parent.facts.types.includes(plan.type)));
  const chain=target&&evolutionLines(target,legal).next().value;
  const copies=plan.benchAll||plan.limit>1?2:1;
  if(!chain||!chain.every(r=>ensure(deckIndex,r,copies)))return Object.assign(requirements,{teamBoostBlocked:'NO_FIELD_EVOLUTION_RESOURCES'});
  requirements.fieldEvolutionPrintId=chain[1].officialCardId;
  for(let n=0;n<copies;n++){
    requirements.push({side:0,zone:'bench',printId:chain[0].officialCardId},{side:0,zone:'deck',printId:chain[1].officialCardId});
  }
 }
 if(m==='OPPONENT_STAGE_CHANGE'){
  const target=legal.find(r=>r.category==='pokemon'&&r.facts.stage===1&&!r.abilities.length&&evolutionLines(r,legal).next().value);
  const chain=target&&evolutionLines(target,legal).next().value;
  const zones=plan.scope==='all'?['active','bench']:['active'];
  if(!chain||!chain.every(r=>ensure(1-deckIndex,r,zones.length)))return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_DEVOLUTION_LINE'});
  requirements.opponentStageChain=chain.map(r=>r.officialCardId);
  for(const zone of zones){
    requirements.push({side:1,zone,printId:chain[0].officialCardId});
    for(const r of chain.slice(1))requirements.push({side:1,zone:'hand',printId:r.officialCardId});
  }
 }
 if(m==='ATTACK_SUPPORTER_LOCK'&&!reserve(r=>r.category==='supporter'&&r.mainPlan?.mechanic==='DRAW_CARDS','hand',1))
  return Object.assign(requirements,{teamBoostBlocked:'NO_SUPPORTER_LOCK_RESOURCE'});
 if(m==='PASSIVE_EARLY_EVOLUTION'&&plan.opponentActiveEx&&
   (!reserve(r=>mon(r,null,0)&&r.name.endsWith('ex'),'active',1)||
    !reserve(r=>mon(r,null,0)&&!r.name.endsWith('ex'),'bench',1)||
    !reserve(r=>mon(r,null,0),'bench')))
  return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_EX_EVOLUTION_FIXTURE'});
 if(m==='PASSIVE_EARLY_EVOLUTION'&&plan.requiredPartner&&
   (!reserve(r=>mon(r,null,0)&&r.name===plan.requiredPartner,'bench')||
    !reserve(r=>mon(r,null,0)&&r.name!==plan.requiredPartner,'bench',1)))
  return Object.assign(requirements,{teamBoostBlocked:'NO_EARLY_EVOLUTION_PARTNER_FIXTURE'});
 if(m==='PASSIVE_EARLY_EVOLUTION'&&!reserve(r=>r.category==='pokemon'&&r.facts.stage===source.facts.stage+1&&r.facts.evolvesFrom===source.name,'hand'))
  return Object.assign(requirements,{teamBoostBlocked:'NO_EARLY_EVOLUTION_CHILD'});
 if(plan.anyEnergy)reserve(r=>r.category==='energy'&&!isBasicEnergy(r),'deck');
 if(m==='TRAINER_STAGE_CHANGE'&&plan.mode==='attackSearch'){
  if(!reserve(r=>r.category==='pokemon'&&r.facts.stage===source.facts.stage+1&&r.facts.evolvesFrom===source.name,'deck'))
   return Object.assign(requirements,{teamBoostBlocked:'NO_REGISTERED_ATTACK_EVOLUTION_CHILD'});
 }else if(m==='TRAINER_STAGE_CHANGE'){
  const mode=plan.mode,eligible=legal.filter(r=>r.category==='pokemon'&&(mode==='search'?r.facts.stage===1&&!r.abilities.length:mode==='skip'?r.facts.stage===2:r.facts.stage>0&&r.facts.types.includes('超'))).sort((a,b)=>b.facts.stage-a.facts.stage);
  outer:for(const child of eligible)for(const line of evolutionLines(child,legal)){
   const physical=mode==='skip'?[line[0],child]:line;
   if(!tryReserveChain(manifest.decks[deckIndex],reservedPrints,deckIndex,physical,(i,r)=>ensure(i,r,requiredCopies(requirements,0,r.officialCardId))))continue;
   requirements.stageChangeChain=line.map(r=>r.officialCardId);
   requirements.push({side:0,zone:mode==='devolve'?'bench':'active',printId:line[0].officialCardId});
   for(const record of physical.slice(1))requirements.push({side:0,zone:mode==='search'?'deck':'hand',printId:record.officialCardId});
   break outer;
  }
  if(!requirements.stageChangeChain)return Object.assign(requirements,{teamBoostBlocked:'NO_REGISTERED_STAGE_CHANGE_CHAIN'});
 }
 if(m==='TRAINER_DRAW_RETURN_SELF'&&!reserveStadium(r=>plan.stadiumName?r.name===plan.stadiumName:r.name.includes(plan.stadiumContains)))return Object.assign(requirements,{teamBoostBlocked:'NO_REGISTERED_DRAW_RETURN_STADIUM'});
 if(m==='MASS_ENERGY_ROUTE'&&plan.windowCount)reserve(isBasicEnergy,'deck');
 if(m==='HEAL_ACTIVE_DAMAGE'&&plan.discardName)ensure(deckIndex,source,3);
 if(m==='MASS_HAND_FLOW'&&plan.mode==='ownPrismCount'){
  const valid=r=>mon(r,null,0)&&hasPrism(r,plan.prism);
  const active=reserve(valid,'active');
  if(!active||!reserve(r=>valid(r)&&r.officialCardId!==active.officialCardId,'bench')||!reserve(r=>mon(r,null,0)&&!hasPrism(r,plan.prism),'bench')||!reserve(valid,'active',1))return Object.assign(requirements,{teamBoostBlocked:'NO_OWN_PRISM_DRAW_RESOURCE'});
 }
 if(m==='MASS_HAND_FLOW'&&plan.mode==='opponentMegaCount'){
  const mega=r=>mon(r,null,0)&&verifiedMegaRecord(r);
  const first=reserve(mega,'active',1);
  if(first&&!reserve(r=>mega(r)&&r.officialCardId!==first.officialCardId,'bench',1))reserve(r=>r.officialCardId===first.officialCardId,'bench',1);
  reserve(r=>mon(r,null,0)&&r.name.endsWith('ex')&&!verifiedMegaRecord(r),'bench',1);
 }
 if(m==='COIN_SEARCH_POKEMON'&&plan.rocketCoin){
  const rocket=r=>r.category==='pokemon'&&r.name.startsWith('ロケット団の');
  if(!reserve(r=>rocket(r)&&r.facts.stage>0,'deck')||!reserve(r=>rocket(r)&&r.facts.basic,'deck')||!reserve(r=>mon(r,null,0)&&!rocket(r),'deck'))return Object.assign(requirements,{teamBoostBlocked:'NO_ROCKET_COIN_SEARCH_RESOURCES'});
 }
 if(m==='MASS_HAND_FLOW'&&plan.mode==='rocketLimit'){
  const valid=r=>mon(r,null,0)&&r.name.startsWith('ロケット団の');
  const active=reserve(valid,'active');
  if(active)reserve(r=>valid(r)&&r.officialCardId!==active.officialCardId,'bench');
  reserve(r=>mon(r,null,0)&&!r.name.startsWith('ロケット団の'),'deck');
 }
 if(m==='SUPPORTER_ROCKET_SWITCH_BOTH'){
  const active=reserve(r=>mon(r,null,0)&&r.name.startsWith('ロケット団の'),'active');
  if(active)reserve(r=>mon(r,null,0)&&r.name.startsWith('ロケット団の')&&r.officialCardId!==active.officialCardId,'bench');
 }
 if(m==='SUPPORTER_BASIC_SWITCH_CONFUSE')reserve(r=>mon(r,null,0),'bench',1);
 if(m==='SUPPORTER_SWITCH_EX_HEAL')reserve(r=>mon(r,null,0)&&r.name.endsWith('ex'),'active');
 if(m==='TRAINER_SEARCH_TERA')reserve(r=>r.category==='pokemon'&&r.facts.teraBenchProtection,'deck');
 if(m==='TRAINER_TEAM_DAMAGE_REDUCTION'){
  const attacker=reserve(r=>vanilla(r),'active',1);
  if(attacker)ensureAttackCost(attacker,1-deckIndex);
  const active=reserve(r=>mon(r,plan.type,0)&&!r.abilities.length,'active');
  const bench=reserve(r=>mon(r,plan.type,0)&&!r.abilities.length&&r.officialCardId!==active?.officialCardId,'bench');
  if(!bench&&active&&ensure(deckIndex,active,2))requirements.push({side:0,zone:'bench',printId:active.officialCardId});
  if(plan.type)reserve(r=>mon(r,null,0)&&!r.facts.types.includes(plan.type)&&!r.abilities.length,'bench');
 }
 if(m==='TRAINER_TYPED_DAMAGE_BOOST'){
  const target=reserve(r=>vanilla(r)&&r.facts.types.includes(plan.type),'active');
  if(target)ensureAttackCost(target,deckIndex);
 }
 if(m==='TOOL_NAMED_TEAM_MAX_HP'){
  reserve(r=>r.category==='pokemon'&&r.facts.basic&&r.name.startsWith(plan.team+'の')&&!r.abilities.length,'active');
  reserve(r=>r.category==='pokemon'&&r.facts.basic&&!r.name.startsWith(plan.team+'の')&&!r.abilities.length,'bench');
 }
 if(m==='TOOL_RETRY_BADGE'){
  const attack=a=>a.plan?.mechanic==='FIXED_COIN_HITS'&&a.plan.flips>=2&&a.plan.flips<=4&&a.plan.unit>0&&(a.plan.base||0)+a.plan.flips*a.plan.unit<=120&&a.cost.length<=3&&a.cost.every(t=>t==='無色');
  const target=reserve(r=>mon(r,'無色',0)&&!r.abilities.length&&r.attacks.some(attack),'active');
  if(!target)return Object.assign(requirements,{teamBoostBlocked:'NO_RETRY_BADGE_COLORLESS_COIN_ATTACK'});
  const trigger=target.attacks.find(attack);
  if(trigger.cost.length&&!reserveEnergy(null,trigger.cost.length))return Object.assign(requirements,{teamBoostBlocked:'NO_RETRY_BADGE_BASIC_PAYMENT'});
  if(!reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>(trigger.plan.base||0)+trigger.plan.unit*trigger.plan.flips&&!r.facts.weakness?.types.some(t=>target.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>target.facts.types.includes(t)),'active',1))return Object.assign(requirements,{teamBoostBlocked:'NO_RETRY_BADGE_SAFE_DEFENDER'});
 }
 if(['TOOL_EX_ATTACK_BOOST','TOOL_PRIZE_COST_DISCOUNT','TOOL_STATUS_ATTACK_BOOST'].includes(m)){
  // The attachment alone proves nothing. Reserve a basic, ability-free attacker
  // whose first ordinary attack has a small colorless cost and real printed damage.
  const target=reserve(r=>r.category==='pokemon'&&r.facts.basic&&!r.facts.rulePokemon&&!r.abilities.length&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=60&&a.cost.length>0&&a.cost.every(t=>t==='無色'))&&r.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)?.cost.every(t=>t==='無色'),'active');
  if(target){
   ensureAttackCost(target,deckIndex);
   const attack=target.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&(m!=='TOOL_PRIZE_COST_DISCOUNT'||a.cost.includes('無色')));
   if(['TOOL_EX_ATTACK_BOOST','TOOL_STATUS_ATTACK_BOOST'].includes(m)&&attack)reserve(r=>r.category==='pokemon'&&r.facts.basic&&(m!=='TOOL_EX_ATTACK_BOOST'||r.name.endsWith('ex'))&&!r.abilities.length&&r.facts.hp>Number(attack.damage)+plan.amount&&!r.facts.weakness?.types.some(t=>target.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>target.facts.types.includes(t)),'active',1);
  }
 }
 if(m==='TRAINER_BOTH_ACTIVE_CONFUSE'){
  for(const side of [0,1]){
   const plain=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
   if(!reserve(r=>plain(r)&&!r.facts.types.includes(plan.exceptType),'active',side)||!reserve(r=>plain(r)&&r.facts.types.includes(plan.exceptType),'bench',side))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_CONFUSION_TYPE_FIXTURE'});
  }
 }
 if(m==='TRAINER_DISCARD_FIELD_CARDS'){
  const plain=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  for(const side of [0,1]){
   if(!reserve(plain,'active',side)||!reserve(r=>r.category==='tool'&&r.mainPlan?.mechanic==='CIRCULATOR','deck',side))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_FIELD_DISCARD_FIXTURE'});
  }
  if(plan.mode!=='bothTools'){
   if(!reserve(r=>r.category==='energy'&&r.mainPlan?.mechanic==='IGNITION','deck',1)||!reserve(isBasicEnergy,'deck',1))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_FIELD_DISCARD_ENERGY_FIXTURE'});
   if(plan.mode!=='opponentHolder'&&!reserve(r=>r.category==='stadium'&&r.mainPlan?.mechanic==='JAMMING','deck',0))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_FIELD_DISCARD_STADIUM_FIXTURE'});
  }
  if(plan.costType&&!reserve(r=>isBasicEnergy(r)&&typeOf(r)===plan.costType,'hand'))return Object.assign(requirements,{teamBoostBlocked:'NO_EXACT_FIELD_DISCARD_COST_FIXTURE'});
 }
 if(m==='ATTACK_DISCARD_TOOL_BEFORE_DAMAGE'){
  reserve(r=>r.category==='tool'&&r.mainPlan?.mechanic==='CIRCULATOR','deck',1);
  if(plan.specialEnergy||plan.paralyzeOnDiscard){
   if(!reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>Number(e.damage)*2&&!r.facts.resistance?.types.some(t=>source.facts.types.includes(t)),'active',1))return Object.assign(requirements,{boardBonusBlocked:'NO_PRE_DISCARD_SURVIVING_DEFENDER'});
  }
  if(plan.specialEnergy&&(!reserve(r=>r.category==='energy'&&r.mainPlan?.mechanic==='IGNITION','deck',1)||!reserve(isBasicEnergy,'deck',1)))return Object.assign(requirements,{boardBonusBlocked:'NO_PRE_DISCARD_MIXED_ENERGY'});
 }
 if(m==='ATTACK_COIN_DECK_SELECT'&&plan.mode==='energy'){
  const eligible=r=>isBasicEnergy(r)&&(!plan.type||typeOf(r)===plan.type);
  const energy=reserve(eligible,'deck');if(energy)ensure(deckIndex,energy,Math.min(3,kindAttackCost(e,plan.type)+2));
 }
 if(m==='ATTACK_COIN_DECK_SELECT'&&plan.mode==='bench'&&
    !reserve(r=>mon(r,null,'evolved')&&r.abilities.every(a=>a.plan)&&r.attacks.every(a=>a.plan),'deck'))
   return Object.assign(requirements,{boardBonusBlocked:'NO_COIN_BENCH_EVOLVED_PRINT'});
 if(m==='SWITCH_SELF_ATTACK'&&plan.opponentChoosesAfter){
  const safe=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.every(a=>a.plan);
  const target=reserve(r=>safe(r)&&r.facts.hp>Number(e.damage)*(r.facts.weakness?.types.some(t=>source.facts.types.includes(t))?2:1),'active',1);
  if(!target||!reserve(safe,'bench')||!reserve(safe,'bench',1))return Object.assign(requirements,{boardBonusBlocked:'NO_DOUBLE_SWITCH_FIXTURE'});
 }
 if(m==='SWITCH_SELF_ATTACK'&&plan.type){
  reserve(r=>mon(r,plan.type,0)&&!r.abilities.length,'bench');
  reserve(r=>mon(r,null,0)&&!r.facts.types.includes(plan.type)&&!r.abilities.length,'bench');
 }
 if(['ATTACK_RETURN_SELF_DECK','ATTACK_SELF_STACK_DISCARD'].includes(m))reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench');
 if(m==='ATTACK_SELECTED_ENERGY_DAMAGE'){
  const valid=r=>mon(r,null,0)&&!r.abilities.length&&!r.facts.teraBenchProtection&&r.attacks.length>0&&r.attacks.every(a=>a.plan);
  if(!reserve(valid,'active',1)||!reserve(valid,'bench',1))return Object.assign(requirements,{selectedDamageBlocked:'NO_SELECTED_DAMAGE_TARGETS'});
  if(plan.unit){
   const type=plan.type||source.facts.types.find(t=>['草','炎','水','雷','超','闘','悪','鋼'].includes(t))||'超';
   const exact=r=>isBasicEnergy(r)&&typeOf(r)===type;
   if(!ensureAttackCost(source,deckIndex,e)||!reserve(exact,'deck')||!reserve(exact,'deck')||!reserveEnergy(type,kindAttackCost(e,type)+2))
    return Object.assign(requirements,{selectedDamageBlocked:'NO_SELECTED_DAMAGE_ENERGY_RESOURCES'});
  }
 }
 if(['ATTACK_COIN_PER_TARGET','ATTACK_NAMED_STADIUM_SPREAD'].includes(m)){
  const valid=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.length>0&&r.attacks.every(a=>a.plan);
  const active=reserve(valid,'active',1),bench=reserve(valid,'bench',1),spare=reserve(valid,'bench',1);
  if(!active||!bench||!spare)return Object.assign(requirements,{spreadBlocked:'NO_SPREAD_TARGET_RESOURCES'});
  if(m==='ATTACK_NAMED_STADIUM_SPREAD'){
   const stadium=reserveStadium(r=>r.name.includes(plan.name));
   if(!stadium)return Object.assign(requirements,{spreadBlocked:'NO_NAMED_STADIUM_RESOURCE'});
  }
 }
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&['basic','coinBasic'].includes(plan.mode)){
  // Reserve an exact, ability-free basic defender before the fixture chooses
  // its default (which may be evolved). Preserve a separate bench for promotion.
  const target=reserve(r=>r.category==='pokemon'&&r.facts.basic===true&&!r.abilities.length&&r.attacks.length>0&&r.attacks.every(a=>a.plan),'active',1);
  if(!target)return Object.assign(requirements,{basicKoBlocked:'NO_REGISTERED_BASIC_KO_DEFENDER'});
  if(plan.mode==='coinBasic'&&!reserve(r=>mon(r,null,0)&&!r.abilities.length,'bench',1))return Object.assign(requirements,{basicKoBlocked:'NO_REGISTERED_BASIC_KO_BENCH'});
 }
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&['chosenCounters','remainingHpAll'].includes(plan.mode)){
  const valid=r=>mon(r,null,0)&&!r.abilities.length&&r.attacks.length>0&&r.attacks.every(a=>a.plan)&&r.facts.hp>(plan.mode==='chosenCounters'?plan.count*10:plan.threshold);
  const active=reserve(valid,'active',1),bench=reserve(valid,'bench',1),spare=reserve(valid,'bench',1);
  if(!active||!bench||!spare)return Object.assign(requirements,{basicKoBlocked:'NO_MULTI_TARGET_KO_RESOURCES'});
 }
 if(m==='ATTACK_DIRECT_KNOCKOUT'&&plan.mode==='specialEnergy')reserve(r=>r.category==='energy'&&r.mainPlan&&!isBasicEnergy(r),'deck',1);
 if(m==='ATTACK_NEXT_INCOMING_BOOST'){
  const target=reserve(r=>mon(r,null,0)&&!r.abilities.length&&r.facts.hp>fixtureTypeDamage(e,source,r)&&(plan.side!=='own'||positiveRetaliationReply(r,source)),'active',1);
  if(!target)return Object.assign(requirements,{boardBonusBlocked:'NO_INCOMING_BOOST_DEFENDER'});
  if(plan.side==='own'){
   if(!ensureAttackCost(target,1-deckIndex,positiveRetaliationReply(target,source)))return Object.assign(requirements,{boardBonusBlocked:'NO_INCOMING_BOOST_REPLY_COST'});
  }else{
   const follow=source.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)||e;
   if(!ensureAttackCost(source,deckIndex,follow))return Object.assign(requirements,{boardBonusBlocked:'NO_INCOMING_BOOST_FOLLOW_COST'});
  }
 }
 if(m==='ATTACK_NEXT_HIT_RETALIATION'){
  const target=reserve(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.facts.hp>fixtureTypeDamage(e,source,r)&&positiveRetaliationReply(r,source),'active',1);
  if(!target||!ensureAttackCost(target,1-deckIndex,positiveRetaliationReply(target,source)))return Object.assign(requirements,{boardBonusBlocked:'NO_EXACT_POSITIVE_RETALIATION_RESOURCE'});
 }else if(m==='ATTACK_NEXT_COIN_GATE'||m==='ATTACK_BASIC_DAMAGE_PROTECTION'||m==='MASS_COIN_OUTCOME'&&plan.protect==='damageOnly'){
  const target=reserve(r=>vanilla(r)&&!r.facts.types.includes(plan.exceptType)&&r.facts.hp>Number(e.damage||0)&&!r.facts.weakness?.types.some(t=>source.facts.types.includes(t)),'active',1);
  if(target)ensureAttackCost(target,1-deckIndex);
 }
 return requirements;
}
// Fixture-only: pay the exact basic energy cost with physical cards.
function payExactFixtureAttack(side,target,attack){
 const available=[...target.energyCards,...side.deck,...side.hand,...side.discard,...side.prizeCards].filter(c=>c.kind==='energy'&&!c.isSpecial);
 const selected=[];
 for(const type of [...attack.cost.filter(t=>t!=='無色'),...attack.cost.filter(t=>t==='無色')]){
  const energy=available.find(c=>!selected.includes(c)&&(type==='無色'||c.energyType===type));
  if(!energy)return false;selected.push(energy);
 }
 const prizeDonors=selected.filter(c=>side.prizeCards.includes(c)).length;
 if([...side.deck,...target.energyCards].filter(c=>!selected.includes(c)).length<prizeDonors)return false;
 side.deck.push(...target.energyCards.splice(0));
 for(const energy of selected){
  const zone=[side.deck,side.hand,side.discard].find(z=>z.includes(energy));
  if(zone){target.energyCards.push(zone.splice(zone.indexOf(energy),1)[0]);continue;}
  const index=side.prizeCards.indexOf(energy),replacement=side.deck.find(c=>!selected.includes(c));
  if(index<0||!replacement)return false;
  side.prizeCards[index]=side.deck.splice(side.deck.indexOf(replacement),1)[0];
  target.energyCards.push(energy);
 }
 target.energies=target.energyCards.map(c=>c.energyType);return true;
}
function fixtureTypeDamage(attack,attacker,defender){
 let value=Number(attack.damage);
 if(defender.facts.weakness?.types.some(t=>attacker.facts.types.includes(t)))value*=2;
 if(defender.facts.resistance?.types.some(t=>attacker.facts.types.includes(t)))value=Math.max(0,value+Number(String(defender.facts.resistance.value).replace('－','-')));
 return value;
}
function positiveRetaliationReply(attacker,holder){
 return attacker.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&fixtureTypeDamage(a,attacker,holder)>0);
}
function kindAttackCost(e,type){return (e.cost||[]).filter(t=>t===type||t==='無色').length;}
function evolveTeraFixture(pp,chain,requireTera=true,side=0,zone='bench',targetId=null){
 const actor=side===0?'you':'ai',other=side===0?'ai':'you';
 const targets=state=>zone==='active'?[state.players[side].active]:state.players[side].bench;
 const base=targets(pp.getSnapshot()).find(c=>c&&E.getReferenceEffectRecord(c).officialCardId===chain[0]&&(!targetId||c.id===targetId));
 if(!base)return {blocked:'NO_TERA_EVOLUTION_BASE'};
 const initial=Array.from(S.identities(pp.getSnapshot()));
 const endTurn=who=>{
  const action=E.getLegalActions(pp.getSnapshot(),who).actions.find(a=>a.type==='end_turn');
  return !!action&&pp.dispatch(who,action).ok;
 };
 if(side===1&&!endTurn('you'))return {blocked:'OPPONENT_EVOLUTION_INITIAL_END_TURN_REJECTED'};
 for(let i=1;i<chain.length;i++){
  const printId=chain[i],state=pp.getSnapshot(),physical=state.players[side].hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===printId);
  if(!physical)return {blocked:'NO_TERA_EVOLUTION_HAND_PRINT'};
  const evolve={type:'evolve',cardId:physical.id,targetInstanceId:base.id};
  if(!pp.dispatch(actor,evolve).ok)return {blocked:'TERA_LEGAL_EVOLUTION_REJECTED'};
  const evolved=targets(pp.getSnapshot()).find(c=>c?.id===base.id);
  assert.equal(E.getReferenceEffectRecord(evolved).officialCardId,printId);
  assert(evolved.evolutionCards.some(c=>c.id===physical.id));
  if(!endTurn(actor))return {blocked:'TERA_EVOLUTION_END_TURN_REJECTED'};
  if((side===0||i<chain.length-1)&&!endTurn(other))return {blocked:'TERA_EVOLUTION_END_TURN_REJECTED'};
 }
 assert.deepEqual(Array.from(S.identities(pp.getSnapshot())),initial);
 assert(targets(pp.getSnapshot()).some(c=>c?.id===base.id&&E.getReferenceEffectRecord(c).officialCardId===chain.at(-1)&&(!requireTera||E.getReferenceEffectRecord(c).facts.teraBenchProtection===true)));
 assert.equal(pp.getSnapshot().turnPlayer,'you');
 return {port:pp};
}
function opponentHandCountFilter(metric){
  if(metric==='opponentHandEnergyCount')return card=>card.kind==='energy';
  if(metric==='opponentHandTrainerCount')return card=>['item','supporter','tool','stadium'].includes(E.getReferenceEffectRecord(card)?.category);
  return null;
}
function checkupTurnFixture(p,sourceId){
 const action=E.getLegalActions(p.getSnapshot(),'you').actions.find(a=>a.type==='end_turn');
 return action?{port:p,sourceId,kind:'ability',option:{ok:true,action}}:{blocked:'NO_LEGAL_CHECKUP_TURN'};
}
function burnBoostFixture(p,sourceId,e){
 const g=p.getSnapshot(),[own,other]=g.players;
 if(own.active.id!==sourceId||!own.bench.length||other.active.hp-other.active.damage<=10*(2+e.plan.amount))return {blocked:'NO_BURN_BOOST_LIVING_TARGET'};
 other.active.statusCondition='BURNED';delete other.active.statusConditionInfo;delete other.active.referenceExtraStatuses;
 g.referenceRngState=682;
 return checkupTurnFixture(port(g),sourceId);
}
function removeStadiumFixture(game,zone='deck'){
 const owner=game.players.find(p=>p.id===game.stadiumOwner);
 owner[zone].push(game.stadium);
 if(game.referenceStadiumPair)owner[zone].push(game.referenceStadiumPair);
 game.stadium=null;
 game.stadiumOwner=null;
 delete game.referenceStadiumPair;
}
function trainerImmunityScenarios(r,e){
  const catalog=[...records.values()];
  const basic=catalog.find(card=>card.facts?.basic&&card.abilities.every(a=>a.plan)&&
    card.attacks.every(a=>a.plan)&&!card.facts.teraBenchProtection&&card.name!==r.name);
  const boss=catalog.find(card=>card.mainPlan?.mechanic==='BOSS');
  const catcher=catalog.find(card=>card.mainPlan?.mechanic==='COIN_FORCE_SWITCH'&&card.category==='item');
  if(!basic||!boss||!catcher)return {blocked:'NO_TRAINER_IMMUNITY_RESOURCES'};
  const team=e.plan.scope==='supporterTeam';
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(
    fixed,[r,basic,boss,catcher],{catalog});
  const scenarios=[];
  for(const trainer of [boss,catcher]){
    const fixtureRequirements=[
      {side:1,zone:'active',printId:(team?r:basic).officialCardId},
      {side:1,zone:'bench',printId:(team?basic:r).officialCardId}];
    const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
      category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,fixtureRequirements});
    if(frame.blocked)return frame;
    for(const control of [false,true]){
      const game=structuredClone(frame.game),other=game.players[1];
      if(team&&control)[other.active,other.bench[0]]=[other.bench[0],other.active];
      if(!team&&control&&other.bench.length>1)[other.bench[0],other.bench[1]]=[other.bench[1],other.bench[0]];
      const gateway=port(game),state=gateway.getSnapshot();
      const target=state.players[1].bench[0];
      if(!target)return {blocked:'NO_TRAINER_IMMUNITY_CONTROL_TARGET'};
      const option=gateway.getHandOptions('you',frame.sourceId).find(o=>o.ok&&
        o.action?.type===(trainer.category==='supporter'?'play_supporter':'play_item'));
      if(!option)return {blocked:'NO_TRAINER_IMMUNITY_LEGAL_OPTION'};
      const action={...option.action,selections:{bench:[target.id]}};
      scenarios.push({before:state,action,option:{...option,action},actor:'you',targetId:target.id,
        prevented:!control&&(!team||trainer.category==='supporter')});
    }
  }
  return {trainerImmunity:scenarios};
}
function pokemonHandLockScenarios(r,e){
  const catalog=[...records.values()],team=e.plan.exceptTeam+'の';
  const usable=card=>card.category==='pokemon'&&card.attacks.every(a=>a.plan)&&card.abilities.every(a=>a.plan);
  const incoming=catalog.find(card=>usable(card)&&card.facts.basic&&card.abilities.length&&!card.name.startsWith(team));
  const ally=catalog.find(card=>usable(card)&&card.facts.basic&&card.abilities.length&&card.name.startsWith(team));
  const neutral=catalog.find(card=>usable(card)&&card.facts.basic&&!card.abilities.length&&!card.name.startsWith(team));
  const evolution=catalog.find(card=>usable(card)&&card.facts.stage===1&&card.abilities.length&&!card.name.startsWith(team)&&
    catalog.some(parent=>usable(parent)&&parent.facts.basic&&parent.name===card.facts.evolvesFrom));
  const parent=catalog.find(card=>usable(card)&&card.facts.basic&&card.name===evolution?.facts.evolvesFrom);
  const trainer=catalog.find(card=>card.mainPlan?.mechanic==='BOSS');
  if(!incoming||!ally||!neutral||!parent||!trainer)return {blocked:'NO_POKEMON_HAND_LOCK_RESOURCES'};
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(
    fixed,[r,incoming,ally,neutral,evolution,parent,trainer],{catalog});
  const fixtureRequirements=[
    {side:1,zone:'active',printId:r.officialCardId},{side:1,zone:'bench',printId:neutral.officialCardId},
    {side:0,zone:'active',printId:parent.officialCardId},
    ...[incoming,ally,neutral,evolution].map(card=>({side:0,zone:'hand',printId:card.officialCardId}))];
  const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
    category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,fixtureRequirements});
  if(frame.blocked)return frame;
  const scenarios=[];
  for(const [card,ok,benched] of [[incoming,false,false],[ally,true,false],[neutral,true,false],
    [evolution,false,false],[incoming,true,true],[evolution,true,true]]){
    const game=structuredClone(frame.game),side=game.players[1];
    if(benched)[side.active,side.bench[0]]=[side.bench[0],side.active];
    const gateway=port(game),state=gateway.getSnapshot(),own=state.players[0];
    const physical=own.hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===card.officialCardId);
    assert(physical);
    const action=card.facts.basic?{type:'bench_basic',cardId:physical.id}:
      {type:'evolve',cardId:physical.id,targetInstanceId:own.active.id};
    const option=gateway.getHandOptions('you',physical.id).find(o=>o.action?.type===action.type&&
      o.action.targetInstanceId===action.targetInstanceId);
    scenarios.push({before:state,action,option:option?{...option,action}:null,actor:'you',ok});
  }
  return {pokemonHandLock:scenarios};
}
function retreatCoinScenarios(r){
  const catalog=[...records.values()];
  const runner=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&c.facts.retreatCost===1&&
    !c.abilities.length&&c.attacks.every(a=>a.plan));
  const trainer=catalog.find(c=>c.mainPlan?.mechanic==='BOSS');
  const energy=catalog.find(c=>c.mainPlan?.mechanic==='BASIC_ENERGY');
  if(!runner||!trainer||!energy)return {blocked:'NO_RETREAT_COIN_RESOURCES'};
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(
    fixed,[r,runner,trainer,energy],{catalog});
  const scenarios=[];
  for(const [hasGuard,seed,heads] of [[true,0,true],[true,682,false],[false,682,null]]){
    const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
      category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,exactOpponentBench:true,
      fixtureRequirements:[{side:0,zone:'active',printId:runner.officialCardId},
        {side:1,zone:'active',printId:(hasGuard?r:runner).officialCardId},
        {side:0,zone:'deck',printId:energy.officialCardId}]});
    if(frame.blocked)return frame;
    const game=structuredClone(frame.game),own=game.players[0];
    const pay=own.deck.findIndex(c=>E.getReferenceEffectRecord(c).officialCardId===energy.officialCardId);
    assert(pay>=0);
    own.active.energyCards.push(own.deck.splice(pay,1)[0]);
    game.referenceRngState=seed;
    const q=port(game),before=q.getSnapshot(),field=before.players[0];
    const option=q.getPokemonActions('you',field.active.id).find(o=>(o.ok??o.enabled)&&o.action?.type==='retreat');
    if(!option||!field.bench.length)return {blocked:'NO_RETREAT_COIN_ACTION'};
    const action={...option.action,benchInstanceId:field.bench[0].id,energyIds:[field.active.energyCards[0].id]};
    scenarios.push({before,action,option:{...option,action},actor:'you',ok:true,heads});
  }
  return {retreatCoin:scenarios};
}
function minimumDamageImmunityScenarios(r,e){
  const catalog=[...records.values()];
  const plainTypes=types=>!(r.facts.weakness?.types||[]).some(t=>types.includes(t))&&
    !(r.facts.resistance?.types||[]).some(t=>types.includes(t));
  const candidates=catalog.filter(c=>c.category==='pokemon'&&c.facts.basic&&c.abilities.every(ability=>ability.plan?.mechanic==='PASSIVE_ALTERNATE_EVOLUTION')&&plainTypes(c.facts.types))
    .flatMap(c=>c.attacks.map((attack,index)=>({c,attack,index})))
    .filter(({attack:a})=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
  const threshold=e.plan.threshold;
  const high=candidates.filter(({attack:a})=>Number(a.damage)>=threshold).sort((a,b)=>Number(a.attack.damage)-Number(b.attack.damage))[0];
  const low=candidates.filter(({attack:a})=>Number(a.damage)<threshold).sort((a,b)=>Number(b.attack.damage)-Number(a.attack.damage))[0];
  if(!high||!low)return {blocked:'NO_THRESHOLD_DAMAGE_WITNESSES'};
  const scenarios=[];
  for(const {c,attack,index} of [high,low]){
    const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,c],{catalog});
    const frame=S.create(E,manifest,{cardName:c.deckName,officialCardId:c.officialCardId,category:c.category,
      kind:'attack',index,locations:[{deck:0}],plan:attack.plan,cost:attack.cost,defenderOfficialCardId:r.officialCardId});
    if(frame.blocked)return frame;
    const q=port(frame.game),before=q.getSnapshot(),option=S.option(E,q,frame);
    if(!(option&&(option.ok??option.enabled)))return {blocked:'NO_THRESHOLD_DAMAGE_ACTION'};
    scenarios.push({before,action:option.action,option,actor:'you',ok:true,amount:Number(attack.damage),threshold});
  }
  return {minimumDamageImmunity:scenarios};
}
function fieldReturnAndBenchDamageScenarios(r,e){
  const catalog=[...records.values()];
  const isReturn=e.plan.mechanic==='PASSIVE_OPPONENT_RETURN_LOCK';
  const witness=catalog.filter(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&
    (isReturn||c.facts.types.includes(e.plan.type))).flatMap(c=>c.attacks.map((attack,index)=>({c,attack,index})))
    .find(({attack:a})=>isReturn?a.plan?.mechanic==='RETURN_SELF_HAND':
      a.plan?.mechanic==='ATTACK_SPREAD_DAMAGE'&&a.plan.scope==='opponentBench'&&a.plan.count===null&&a.plan.amount>0);
  const basic=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.facts.hp>=100&&
    !c.facts.teraBenchProtection&&c.attacks.every(a=>a.plan));
  if(!witness||!basic)return {blocked:'NO_FIELD_AURA_ATTACK_WITNESS'};
  const {c,attack,index}=witness;
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,c,basic],{catalog});
  if(!isReturn)for(const deck of manifest.decks){
    const copy=deck.cards.find(x=>x.referenceOfficialCardId===r.officialCardId);
    const donor=deck.cards.find(x=>['item','supporter','goods','support'].includes(x.category)&&x.count>1);
    if(!copy||!donor)return {blocked:'NO_BENCH_DAMAGE_SECOND_HOLDER'};
    copy.count++;donor.count--;
  }
  const scenarios=[];
  for(const holders of isReturn?[0,1]:[0,1,2]){
    const fixtureRequirements=isReturn?[{side:1,zone:'active',printId:(holders?r:basic).officialCardId}]:
      [{side:1,zone:'bench',printId:basic.officialCardId}];
    if(!isReturn)for(let n=0;n<2;n++)fixtureRequirements.push({side:0,zone:n<holders?'bench':'deck',printId:r.officialCardId});
    if(isReturn&&!holders)fixtureRequirements.push({side:1,zone:'deck',printId:r.officialCardId});
    const frame=S.create(E,manifest,{cardName:c.deckName,officialCardId:c.officialCardId,category:c.category,
      kind:'attack',index,locations:[{deck:0}],plan:attack.plan,cost:attack.cost,fixtureRequirements,
      exactOpponentBench:!isReturn});
    if(frame.blocked)return frame;
    const q=port(frame.game),before=q.getSnapshot(),option=S.option(E,q,frame);
    if(!(option&&(option.ok??option.enabled)))return {blocked:'NO_FIELD_AURA_LEGAL_ATTACK'};
    scenarios.push({before,action:option.action,option,actor:'you',ok:true,holders,
      amount:attack.plan.amount,baseDamage:Number(attack.damage)});
  }
  return {fieldAura:scenarios};
}
function namedTeamAttackCostScenarios(r,e){
  const catalog=[...records.values()];
  const witness=catalog.filter(c=>c.category==='pokemon'&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan))
    .flatMap(c=>c.attacks.map((attack,index)=>({c,attack,index})))
    .find(({attack})=>attack.name===e.plan.attackName&&attack.cost.filter(t=>t==='無色').length>=e.plan.amount);
  if(!witness)return {blocked:'NO_NAMED_TEAM_COST_ATTACK'};
  const {c,attack,index}=witness;
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,c],{catalog});
  const trace=[];
  for(const enabled of [false,true]){
    const frame=S.create(E,manifest,{cardName:c.deckName,officialCardId:c.officialCardId,category:c.category,
      kind:'attack',index,locations:[{deck:0}],plan:attack.plan,cost:attack.cost,
      fixtureRequirements:[{side:0,zone:enabled?'bench':'deck',printId:r.officialCardId}]});
    if(frame.blocked)return frame;
    const game=structuredClone(frame.game),own=game.players[0],cards=own.active.energyCards;
    const typed=attack.cost.filter(t=>t!=='無色');
    const retained=[];
    for(const type of typed){
      const n=cards.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
      if(n<0)return {blocked:'NO_NAMED_TEAM_COST_TYPED_PAYMENT'};
      retained.push(cards.splice(n,1)[0]);
    }
    for(let n=0;n<attack.cost.length-typed.length-e.plan.amount;n++){
      const i=cards.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(i<0)return {blocked:'NO_NAMED_TEAM_COST_COLORLESS_PAYMENT'};
      retained.push(cards.splice(i,1)[0]);
    }
    own.deck.push(...cards);
    own.active.energyCards=retained;
    const q=port(game),before=q.getSnapshot(),option=S.option(E,q,frame);
    if(!option)return {blocked:'NO_NAMED_TEAM_COST_OPTION'};
    trace.push({before,action:option.action,option,actor:'you',ok:enabled,expectedPrint:c.officialCardId});
  }
  return {namedTeamAttackCost:trace};
}
function benchEvolutionSuppressionScenarios(r){
  const catalog=[...records.values()];
  const witness=stage=>catalog.find(c=>c.category==='pokemon'&&c.facts.stage===stage&&c.attacks.every(a=>a.plan)&&
    c.abilities.some(a=>a.plan?.mechanic==='ABILITY_DRAW_CARDS'&&a.plan.amount===1));
  const stageTwo=witness(2),stageOne=witness(1);
  const trainer=catalog.find(c=>c.mainPlan?.mechanic==='BOSS');
  if(!stageTwo||!stageOne||!trainer)return {blocked:'NO_BENCH_SUPPRESSION_WITNESS'};
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,stageTwo,stageOne,trainer],{catalog});
  const trace=[];
  for(const [holderSide,holderZone,sourceZone,stage,ok] of [
    [0,'bench','bench',2,false],[1,'bench','bench',2,false],[1,'bench','active',2,true],
    [1,'active','bench',2,true],[1,'bench','bench',1,true]]){
    const source=stage===2?stageTwo:stageOne;
    const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
      category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,
      fixtureRequirements:[{side:holderSide,zone:holderZone,printId:r.officialCardId},
        {side:0,zone:sourceZone,printId:source.officialCardId}]});
    if(frame.blocked)return frame;
    const q=port(frame.game),before=q.getSnapshot(),own=before.players[0];
    const holder=[own.active,...own.bench].find(c=>E.getReferenceEffectRecord(c).officialCardId===source.officialCardId);
    assert(holder);
    const ability=source.abilities.find(a=>a.plan?.mechanic==='ABILITY_DRAW_CARDS'&&a.plan.amount===1);
    const action={type:'use_ability',sourceInstanceId:holder.id,abilityId:ability.effectId};
    const option=q.getPokemonActions('you',holder.id).find(o=>o.action?.abilityId===ability.effectId);
    trace.push({before,action,option:option?{...option,action}:null,actor:'you',ok,abilityLabel:ability.name});
  }
  return {benchEvolutionSuppression:trace};
}
function selfEvolutionScenarios(r,e){
  const catalog=[...records.values()],plan=e.plan;
  const child=catalog.find(c=>c.category==='pokemon'&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan)&&
    (plan.names?plan.names.includes(c.name):c.facts.evolvesFrom===r.name&&c.facts.stage===r.facts.stage+1));
  const trainer=catalog.find(c=>c.mainPlan?.mechanic==='BOSS');
  if(!child||!trainer)return {blocked:'NO_SELF_EVOLUTION_WITNESS'};
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,child,trainer],{catalog});
  const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
    category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,fixtureRequirements:[
      {side:0,zone:'active',printId:r.officialCardId},{side:0,zone:plan.zone,printId:child.officialCardId}]});
  if(frame.blocked)return frame;
  const trace=[];
  for(const ok of [false,true]){
    const game=structuredClone(frame.game),own=game.players[0],mon=own.active;
    if(plan.zone==='hand'){
      game.turnNumber=ok?3:1;mon.enteredTurn=game.turnNumber;
    }else mon.damage=ok?Math.max(0,mon.hp-plan.maxRemainingHp):0;
    const q=port(game),before=q.getSnapshot();
    const card=before.players[0][plan.zone].find(c=>E.getReferenceEffectRecord(c).officialCardId===child.officialCardId);
    const option=q.getPokemonActions('you',mon.id).find(o=>o.action?.abilityId===e.effectId);
    const action={type:'use_ability',sourceInstanceId:mon.id,abilityId:e.effectId,selections:{cards:[card.id]}};
    trace.push({before,action,option:option?{...option,action}:null,actor:'you',ok,abilityLabel:e.name,
      evolvedPrint:child.officialCardId,zone:plan.zone});
  }
  return {selfEvolution:trace};
}
function opponentEvolutionCounterScenarios(r,e){
  const catalog=[...records.values()];
  const basic=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&
    c.attacks.every(a=>a.plan)&&catalog.some(child=>child.category==='pokemon'&&child.facts.stage===1&&
      child.facts.evolvesFrom===c.name&&!child.abilities.length&&child.attacks.every(a=>a.plan)));
  const child=catalog.find(c=>c.category==='pokemon'&&c.facts.stage===1&&c.facts.evolvesFrom===basic?.name&&
    !c.abilities.length&&c.attacks.every(a=>a.plan));
  const trainer=catalog.find(c=>c.mainPlan?.mechanic==='BOSS');
  if(!basic||!child||!trainer)return {blocked:'NO_OPPONENT_EVOLUTION_COUNTER_WITNESS'};
  const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(
    fixed,[r,basic,child,trainer],{catalog});
  const opponentDeck=manifest.decks[1].cards;
  const print=opponentDeck.find(c=>c.referenceOfficialCardId===r.officialCardId);
  const donor=opponentDeck.find(c=>['item','supporter','goods','support'].includes(c.category)&&c.count>1);
  if(!print||!donor)return {blocked:'NO_SECOND_OPPONENT_EVOLUTION_COUNTER_HOLDER'};
  print.count++;donor.count--;
  const trace=[];
  for(const holders of [0,1,2]){
    const fixtureRequirements=[{side:0,zone:'active',printId:basic.officialCardId},
      {side:0,zone:'hand',printId:child.officialCardId}];
    for(let n=0;n<2;n++)fixtureRequirements.push({side:1,zone:n<holders?'bench':'deck',printId:r.officialCardId});
    const frame=S.create(E,manifest,{cardName:trainer.deckName,officialCardId:trainer.officialCardId,
      category:trainer.category,kind:'main',locations:[{deck:0}],plan:trainer.mainPlan,fixtureRequirements});
    if(frame.blocked)return frame;
    const q=port(frame.game),before=q.getSnapshot(),own=before.players[0];
    const physical=own.hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===child.officialCardId);
    const option=q.getHandOptions('you',physical.id).find(o=>o.ok&&o.action?.type==='evolve'&&o.action.targetInstanceId===own.active.id);
    if(!option)return {blocked:'NO_OPPONENT_EVOLUTION_COUNTER_ACTION'};
    trace.push({before,action:option.action,option,actor:'you',ok:true,expected:holders?e.plan.amount*10:0});
  }
  return {evolutionCounterAura:trace};
}
function prepare(r, e, kind) {
  if(e.plan.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON'){
    const t=prepare(r,{...e,proofKoReturn:true,plan:{mechanic:'PASSIVE_ACTIVE_HIT_RETALIATION',mode:'knockout',counterCount:1}},kind);
    if(t.blocked)return t;
    const g=t.port.getSnapshot(),side=g.players[1],mon=side.active;
    const move=(pred,to)=>{const zone=[side.deck,side.hand].find(z=>z.some(pred));if(!zone)return false;to.push(zone.splice(zone.findIndex(pred),1)[0]);return true;};
    if(!mon.energyCards.length&&!move(c=>c.kind==='energy'&&!c.isSpecial,mon.energyCards))return {blocked:'NO_KO_RETURN_ENERGY'};
    if(!mon.tools.length&&!move(c=>c.kind==='tool'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='TOOL_RETREAT_DISCOUNT_TWO',mon.tools))return {blocked:'NO_KO_RETURN_TOOL'};
    mon.energies=mon.energyCards.map(c=>c.energyType);
    const q=port(g);
    const before=q.getSnapshot(),option=q.getPokemonActions('you',before.players[0].active.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action?.attackIndex===t.trigger.effectIndex);
    if(!option)return {blocked:'NO_KO_RETURN_ATTACK_ACTION'};
    return {...t,port:q,option,koReturnProof:true};
  }

  if(e.plan.mechanic==='PASSIVE_KO_SEARCH'){
    const t=prepare(r,{...e,plan:{mechanic:'PASSIVE_ACTIVE_HIT_RETALIATION',mode:'knockout',counterCount:1}},kind);
    if(t.blocked)return t;
    const before=t.port.getSnapshot(),option=t.port.getPokemonActions('you',before.players[0].active.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action?.attackIndex===t.trigger.effectIndex);
    if(!option)return {blocked:'NO_KO_SEARCH_ATTACK_ACTION'};
    return {...t,option,koSearchAbility:true};
  }
  if(e.plan.mechanic==='PASSIVE_BASIC_ENERGY_MULTIPLIER'){
    const i=r.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE');
    if(i<0)return {blocked:'NO_ENERGY_AURA_ATTACK'};
    const trigger={...r.attacks[i],effectIndex:i,proofEnergyAura:true};
    const t=prepare(r,trigger,'attack');if(t.blocked)return t;
    const game=t.port.getSnapshot(),own=game.players[0],mon=own.active;
    if(E.getReferenceEffectRecord(mon)?.officialCardId!==r.officialCardId)return {blocked:'NO_EXACT_ENERGY_AURA_SOURCE'};
    const grass=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.energyType;
    own.deck.push(...mon.energyCards.splice(0));
    for(let j=0;j<2;j++){
      const zone=[own.deck,own.hand].find(z=>z.some(grass));if(!zone)return {blocked:'NO_TWO_BASIC_GRASS_ENERGY'};
      mon.energyCards.push(zone.splice(zone.findIndex(grass),1)[0]);
    }
    mon.energies=mon.energyCards.map(c=>c.energyType);
    const q=port(game),state=q.getSnapshot();
    const option=q.getPokemonActions('you',mon.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action?.attackIndex===i);
    if(!option)return {blocked:'DOUBLED_ENERGY_ATTACK_NOT_LEGAL'};
    return {...t,port:q,sourceId:mon.id,trigger,option,energyAura:true};
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_HAND_EVOLUTION_COUNTERS')return opponentEvolutionCounterScenarios(r,e);
  if(e.plan.mechanic==='ABILITY_SELF_EVOLUTION')return selfEvolutionScenarios(r,e);
  if(e.plan.mechanic==='PASSIVE_STAGE_TWO_BENCH_SUPPRESSION')return benchEvolutionSuppressionScenarios(r);
  if(e.plan.mechanic==='PASSIVE_NAMED_TEAM_COST')return namedTeamAttackCostScenarios(r,e);
  if(['PASSIVE_OPPONENT_RETURN_LOCK','PASSIVE_BENCH_ATTACK_BOOST'].includes(e.plan.mechanic))return fieldReturnAndBenchDamageScenarios(r,e);
  if(e.plan.mechanic==='PASSIVE_MIN_DAMAGE_IMMUNITY')return minimumDamageImmunityScenarios(r,e);
  if(e.plan.mechanic==='PASSIVE_RETREAT_COIN')return retreatCoinScenarios(r);
  if(e.plan.mechanic==='PASSIVE_ACTIVE_POKEMON_HAND_LOCK')return pokemonHandLockScenarios(r,e);
  if(e.plan.mechanic==='PASSIVE_TRAINER_EFFECT_IMMUNITY')return trainerImmunityScenarios(r,e);
  if(e.plan.mechanic==='PASSIVE_BENCH_ATTACKS'){
    const index=r.attacks.findIndex(a=>a.plan);
    if(index<0)return {blocked:'NO_BENCH_ATTACK_HOLDER_MOVE'};
    const t=prepare(r,{...r.attacks[index],effectIndex:index,proofBenchAttack:true},'attack');
    if(t.blocked)return t;
    const start=t.port.getSnapshot(),own=start.players[0];
    const option=t.port.getPokemonActions(own.id,own.active.id).find(o=>(o.ok??o.enabled)&&
      o.action?.evolutionAttackId?.startsWith('bench:')&&o.referenceEffect?.plan?.mechanic==='VANILLA_DAMAGE'&&Number(o.referenceEffect.damage)>0);
    if(!option)return {blocked:'NO_BENCH_ATTACK_LEGAL_OPTION'};
    return {...t,option,trigger:{...option.referenceEffect,effectIndex:option.action.attackIndex}};
  }
  if(e.plan.paired)return pairedStadiumScenario.prepare(E,fixed,records,r,port);
  if(e.plan.mechanic==='PASSIVE_COUNTER_MOVE_PREVENTION'){
    const catalog=[...records.values()];
    const attacker=catalog.find(c=>c.facts?.basic&&c.attacks?.some(a=>a.plan?.mechanic==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS'));
    const recipient=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&c.facts.hp>20&&!c.abilities.length&&c.attacks.every(a=>a.plan)&&c.name!==attacker?.name);
    if(!attacker||!recipient)return {blocked:'NO_COUNTER_MOVE_PREVENTION_FIXTURE'};
    const attackIndex=attacker.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS');
    const trigger={...attacker.attacks[attackIndex],effectIndex:attackIndex};
    const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[attacker,recipient,r],{catalog});
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',
      index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:recipient.officialCardId,
      fixtureRequirements:[{side:1,zone:'bench',printId:r.officialCardId}]});
    if(frame.blocked)return frame;
    const side=frame.game.players[1],holder=side.bench.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===r.officialCardId);
    const source=side.bench.find(c=>c!==holder&&c.hp>10);
    if(!holder||!source)return {blocked:'NO_COUNTER_MOVE_PREVENTION_BENCH'};
    source.damage=10;
    const battle=port(frame.game),t={port:battle,sourceId:frame.sourceId,kind:'attack',trigger,holderId:holder.id,counterSourceId:source.id};
    const option=effectOption(t,e),token=option?.requests?.find(req=>req.key==='moveCounters')?.candidates.find(c=>c.sourceId===source.id);
    if(!(option?.ok??option?.enabled)||!token)return {blocked:'NO_COUNTER_MOVE_PREVENTION_ACTION'};
    t.option={...option,action:{...option.action,selections:{...option.action.selections,moveCounters:[token.id]}}};
    return t;
  }
  if(e.plan.mechanic==='PASSIVE_ACTIVE_KNOCKOUT_COIN_PRIZE'){
    const catalog=[...records.values()];
    const middle=catalog.find(c=>c.category==='pokemon'&&c.facts.stage===1&&c.name===r.facts.evolvesFrom&&c.attacks.every(a=>a.plan)&&
      catalog.some(root=>root.category==='pokemon'&&root.facts.basic&&root.name===c.facts.evolvesFrom&&root.attacks.every(a=>a.plan)));
    const root=middle&&catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&c.name===middle.facts.evolvesFrom&&c.attacks.every(a=>a.plan));
    const attackOf=c=>c.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&a.cost.length===1&&a.cost[0]==='無色');
    const attacker=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.name!==root?.name&&attackOf(c));
    const target=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.name!==root?.name&&
      c.name!==attacker?.name&&c.facts.prizeCount===1&&!c.facts.resistance?.types.some(type=>attacker?.facts.types.includes(type)));
    const suppressor=catalog.find(c=>c.category==='pokemon'&&c.facts.basic&&c.attacks.every(a=>a.plan)&&
      c.abilities.some(a=>a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'));
    if(!root||!attacker||!target||!suppressor)return {blocked:'NO_REGISTERED_ACTIVE_KNOCKOUT_PRIZE_RESOURCES'};
    const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[root,middle,r,attacker,target,suppressor],{catalog});
    const deck=manifest.decks[0],entry=deck.cards.find(c=>String(c.referenceOfficialCardId)===r.officialCardId);
    if(!entry)return {blocked:'NO_KNOCKOUT_PRIZE_RESOURCE_PRINT'};
    if(entry.count<2){
      const donor=deck.cards.find(c=>c.count>0&&!c.referenceOfficialCardId&&['item','supporter','goods','support'].includes(c.category));
      if(!donor)return {blocked:'NO_SECOND_KNOCKOUT_PRIZE_RESOURCE_DECK_SLOT'};
      donor.count--;entry.count++;
      deck.cards=deck.cards.filter(c=>c.count>0);
    }
    const ids=[root,middle,r].map(c=>c.officialCardId),attack=attackOf(attacker);
    const requirements=[0,1].flatMap(()=>ids.map((printId,i)=>({side:0,zone:i?'hand':'bench',printId})));
    requirements.push({side:1,zone:'active',printId:target.officialCardId},{side:1,zone:'bench',printId:suppressor.officialCardId});
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:attacker.category,officialCardId:attacker.officialCardId,
      kind:'attack',index:attacker.attacks.indexOf(attack),plan:attack.plan,cost:attack.cost,locations:[{deck:0}],fixtureRequirements:requirements});
    if(frame.blocked)return frame;
    let proof=port(frame.game);
    const providers=proof.getSnapshot().players[0].bench.filter(c=>E.getReferenceEffectRecord(c).officialCardId===root.officialCardId).slice(0,2);
    if(providers.length!==2)return {blocked:'NO_TWO_PHYSICAL_KNOCKOUT_PRIZE_PROVIDERS'};
    for(const provider of providers){
      const evolved=evolveTeraFixture(proof,ids,false,0,'bench',provider.id);
      if(evolved.blocked)return evolved;
      proof=evolved.port;
    }
    const game=proof.getSnapshot(),victim=game.players[1].active;
    victim.damage=victim.hp-10;game.referenceRngState=0;
    proof=port(game);
    const option=proof.getPokemonActions('you',game.players[0].active.id).find(o=>o.referenceEffect?.effectId===attack.effectId&&(o.ok??o.enabled));
    if(!option)return {blocked:'NO_LEGAL_ACTIVE_KNOCKOUT_PRIZE_ATTACK'};
    return {port:proof,sourceId:game.players[0].active.id,kind:'attack',option,
      trigger:{...attack,effectIndex:option.action.attackIndex},knockoutPrizeProviders:providers.map(c=>c.id),
      knockoutPrizeSuppressor:suppressor.officialCardId};
  }
  if(e.plan.mechanic==='PASSIVE_EVOLUTION_ATTACKS'){
    const pool=[...records.values()].filter(c=>c.category==='pokemon'&&!c.abilities.length&&c.attacks.every(a=>a.plan));
    const printed=c=>c.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=60&&
      a.cost.length===1&&a.cost[0]==='無色');
    const stageTwo=pool.find(c=>c.facts.stage===2&&pool.some(parent=>parent.facts.stage===1&&parent.name===c.facts.evolvesFrom&&
      printed(parent)&&pool.some(root=>root.facts.basic&&root.name===parent.facts.evolvesFrom&&printed(root))));
    const parent=stageTwo&&pool.find(c=>c.facts.stage===1&&c.name===stageTwo.facts.evolvesFrom&&printed(c)&&
      pool.some(root=>root.facts.basic&&root.name===c.facts.evolvesFrom&&printed(root)));
    const root=parent&&pool.find(c=>c.facts.basic&&c.name===parent.facts.evolvesFrom&&printed(c));
    const target=stageTwo&&pool.find(c=>c.facts.basic&&c.name!==root.name&&c.facts.hp>60&&
      !c.facts.weakness?.types.some(type=>stageTwo.facts.types.includes(type))&&
      !c.facts.resistance?.types.some(type=>stageTwo.facts.types.includes(type)));
    if(!root||!target)return {blocked:'NO_PHYSICAL_EVOLUTION_ATTACK_PROOF'};
    const chain=[root,parent,stageTwo],ids=chain.map(c=>c.officialCardId),attack=printed(root);
    const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[...chain,r,target],{catalog:[...records.values()]});
    const frame=S.create(E,manifest,{cardName:root.deckName,category:root.category,officialCardId:root.officialCardId,
      kind:'attack',index:root.attacks.indexOf(attack),plan:attack.plan,cost:attack.cost,locations:[{deck:0}],
      fixtureRequirements:[...ids.slice(1).map(printId=>({side:0,zone:'hand',printId})),
        {side:0,zone:'bench',printId:r.officialCardId},{side:1,zone:'active',printId:target.officialCardId}]});
    if(frame.blocked)return frame;
    const evolved=evolveTeraFixture(port(frame.game),ids,false,0,'active');
    if(evolved.blocked)return evolved;
    const game=evolved.port.getSnapshot(),own=game.players[0],active=own.active;
    for(const energy of [...active.energyCards])if(energy.isSpecial)own.deck.push(active.energyCards.splice(active.energyCards.indexOf(energy),1)[0]);
    active.energies=active.energyCards.map(c=>c.energyType);
    const proof=port(game),option=proof.getPokemonActions('you',active.id).find(o=>o.referenceEffect?.effectId===attack.effectId&&o.action.evolutionAttackId&&(o.ok??o.enabled));
    if(!option)return {blocked:'NO_LEGAL_INHERITED_PRINTED_ATTACK'};
    const holder=own.bench.find(c=>E.getReferenceEffectRecord(c).officialCardId===r.officialCardId);
    if(!holder)return {blocked:'NO_INHERITED_ATTACK_ABILITY_HOLDER'};
    return {port:proof,sourceId:active.id,kind:'attack',option,trigger:{...option.referenceEffect,effectIndex:option.action.attackIndex},
      evolutionAttackProof:{holderId:holder.id,basePrint:root.officialCardId,middlePrint:parent.officialCardId}};
  }
  const idx = e.effectIndex ?? 0,
    m = e.plan.mechanic;
  if(kind==='ability'&&m==='MASS_EFFECT_SEQUENCE'&&e.plan.steps.some(s=>s.op==='selfCounterBoost')){
    const step=e.plan.steps.find(s=>s.op==='selfCounterBoost'),index=r.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_NAMED_NEXT_TURN_LOCK'&&Number(a.damage)>0);
    if(index<0)return {blocked:'NO_COUNTER_BOOST_ATTACK_TRIGGER'};
    const attack={...r.attacks[index],effectIndex:index,proofCounterBoost:true},t=prepare(r,attack,'attack');if(t.blocked)return t;
    const g=t.port.getSnapshot(),mon=g.players[0].active;
    if(E.getReferenceEffectRecord(mon)?.officialCardId!==r.officialCardId||mon.hp-mon.damage<=step.count*10||r.facts.stage>0&&!mon.evolutionCards?.length)return {blocked:'NO_COUNTER_BOOST_SAFE_EVOLVED_FIXTURE'};
    return {...t,kind:'ability',sourceId:mon.id,option:undefined,action:undefined,trigger:undefined,boostAttack:attack};
  }
  if(m==='PASSIVE_TEAM_MAX_HP'||m==='PASSIVE_ACTIVE_TRAINER_LOCK'){
    const index=r.attacks.findIndex(a=>a.plan);
    if(index<0)return {blocked:'NO_PASSIVE_HP_LOCK_TRIGGER'};
    const trigger={...r.attacks[index],effectIndex:index,proofTrainerLock:m==='PASSIVE_ACTIVE_TRAINER_LOCK',proofStadiumLock:!!e.plan.stadiumOnly},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const g=t.port.getSnapshot(),[own,other]=g.players;
    if(E.getReferenceEffectRecord(own.active)?.officialCardId!==r.officialCardId||!own.bench.length)return {blocked:'NO_PASSIVE_HP_LOCK_SOURCE'};
    if(m==='PASSIVE_TEAM_MAX_HP'){
      for(const mon of [own.active,...own.bench])assert.equal(mon.hp,E.getReferenceEffectRecord(mon).facts.hp+e.plan.amount);
      for(const mon of [other.active,...other.bench])assert.equal(mon.hp,E.getReferenceEffectRecord(mon).facts.hp);
    }else{
      const pp=port(g),end=E.getLegalActions(g,'you').actions.find(a=>a.type==='end_turn');
      if(!end||!pp.dispatch('you',end).ok)return {blocked:'TRAINER_LOCK_END_TURN'};
      const snapshot=pp.getSnapshot(),op=snapshot.players[1],item=op.hand.find(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='SWITCH'),tool=op.hand.find(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='CIRCULATOR');
      if(!item||!tool||op.active.tools?.length)return {blocked:'NO_TRAINER_LOCK_HAND_FIXTURE'};
      const actions=[{type:'play_item',cardId:item.id},{type:'attach_tool',cardId:tool.id,targetInstanceId:op.active.id}];
      if(e.plan.stadiumOnly){
        const stadium=op.hand.find(c=>c.kind==='stadium'&&c.name!==snapshot.stadium?.name);
        if(!stadium||!op.bench.length)return {blocked:'NO_STADIUM_LOCK_FIXTURE'};
        const play={type:'play_stadium',cardId:stadium.id};
        assert(!E.getLegalActions(snapshot,'ai').actions.some(a=>a.type==='play_stadium'&&a.cardId===stadium.id));
        assert.equal(pp.dispatch('ai',play).ok,false);assert.equal(JSON.stringify(pp.getSnapshot()),JSON.stringify(snapshot));
        const itemAllowed=port(snapshot);assert(itemAllowed.dispatch('ai',{...actions[0],selections:{bench:[op.bench[0].id]}}).ok);
        const toolAllowed=port(snapshot);assert(toolAllowed.dispatch('ai',actions[1]).ok);
        const moved=structuredClone(snapshot),side=moved.players[0];[side.active,side.bench[0]]=[side.bench[0],side.active];
        const unlocked=port(moved);assert(unlocked.dispatch('ai',play).ok);assert.equal(unlocked.getSnapshot().stadium.id,stadium.id);
        assert.deepEqual(Array.from(S.identities(snapshot)),Array.from(S.identities(unlocked.getSnapshot())));
        assert(unlocked.restoreSession(unlocked.getResumeSnapshot()).ok);
        return {...t,trigger};
      }
      for(const action of (e.plan.itemsOnly?actions.slice(0,1):actions)){assert.equal(pp.dispatch('ai',action).ok,false);assert.equal(JSON.stringify(pp.getSnapshot()),JSON.stringify(snapshot));}
      if(e.plan.itemsOnly){const allowed=port(snapshot);assert(allowed.dispatch('ai',actions[1]).ok);assert(allowed.getSnapshot().players[1].active.tools.some(c=>c.id===tool.id));assert.deepEqual(Array.from(S.identities(snapshot)),Array.from(S.identities(allowed.getSnapshot())));assert(allowed.restoreSession(allowed.getResumeSnapshot()).ok);}
      const without=structuredClone(snapshot),side=without.players[0];[side.active,side.bench[0]]=[side.bench[0],side.active];
      const unlocked=port(without);assert(unlocked.dispatch('ai',actions[1]).ok);
      if(e.plan.itemsOnly){const itemUnlocked=port(without),target=without.players[1].bench[0];if(!target)return {blocked:'NO_TRAINER_UNLOCK_SWITCH_TARGET'};assert(itemUnlocked.dispatch('ai',{...actions[0],selections:{bench:[target.id]}}).ok);}
    }
    return {...t,trigger};
  }
  if(m==='PASSIVE_CONDITIONAL_DAMAGE'&&e.plan.mode==='attachedEnergy'){
    const index=r.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
    if(index<0)return {blocked:'NO_CONDITIONAL_DAMAGE_ATTACK'};
    const trigger={...r.attacks[index],effectIndex:index,proofAbilityEnergy:e.plan.type},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),side=game.players[0],mon=side.active;
    const zone=[side.deck,side.hand].find(cards=>cards.some(c=>!c.isSpecial&&c.energyType===e.plan.type));
    for(const c of mon.energyCards.filter(c=>c.isSpecial))side.deck.push(mon.energyCards.splice(mon.energyCards.indexOf(c),1)[0]);
    if(!mon.energyCards.some(c=>!c.isSpecial&&c.energyType===e.plan.type)){
      if(!zone)return {blocked:'NO_CONDITIONAL_DAMAGE_ENERGY_FIXTURE'};
      mon.energyCards.push(zone.splice(zone.findIndex(c=>!c.isSpecial&&c.energyType===e.plan.type),1)[0]);
    }
    mon.hp=r.facts.hp+e.plan.hpBonus;mon.energies=mon.energyCards.map(c=>c.energyType);
    const changed=port(game),option=changed.getPokemonActions('you',mon.id).find(o=>o.kind==='attack'&&o.action.attackIndex===index&&(o.ok??o.enabled)===true);
    if(!option)return {blocked:'NO_CONDITIONAL_DAMAGE_LEGAL_ATTACK'};
    return {...t,port:changed,option,trigger};
  }
  if(m==='PASSIVE_CONDITIONAL_DAMAGE'){
    const plan=e.plan,index=r.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'||a.plan?.mechanic==='CONTEXT_ATTACK_BONUS'&&a.plan.predicate==='ownEnergyType'||['handCountsEqual','selfCounters'].includes(plan.mode)&&a.plan?.mechanic==='ATTACK_NAMED_NEXT_TURN_LOCK'||plan.mode==='opponentPrizesTaken'&&a.plan?.mechanic==='RECOIL_DAMAGE');
    if(index<0)return {blocked:'NO_CONDITIONAL_DAMAGE_TRIGGER'};
    const trigger={...r.attacks[index],effectIndex:index,proofConditionalDamage:plan},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),[own,other]=game.players;
    if(E.getReferenceEffectRecord(own.active)?.officialCardId!==r.officialCardId)return {blocked:'NO_EXACT_DAMAGE_SOURCE'};
    if(plan.mode==='megaType'&&!own.bench.some(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type)))return {blocked:'NO_TYPED_MEGA_DAMAGE_FIXTURE'};
    if(plan.mode==='opponentAbility'&&(!E.getReferenceEffectRecord(other.active).abilities.length||!other.bench.some(c=>!E.getReferenceEffectRecord(c).abilities.length)))return {blocked:'NO_ABILITY_AND_NONABILITY_TARGETS'};
    if(plan.mode==='selfCounters'){
      if(own.active.hp<=plan.threshold*10)return {blocked:'NO_SELF_COUNTERS_THRESHOLD_FIXTURE'};
      own.active.damage=plan.threshold*10;
      return {...t,option:undefined,port:port(game),trigger};
    }
    if(plan.mode==='opponentPrizesTaken'){
      if(other.prizes!==6||other.prizeCards.length!==6)return {blocked:'NO_FULL_PRIZE_FIXTURE'};
      for(let n=0;n<2;n++){other.hand.push(other.prizeCards.pop());other.prizes--;}
      return {...t,option:undefined,port:port(game),trigger};
    }
    if(plan.mode==='handCountsEqual'){
      while(own.hand.length>other.hand.length)own.deck.push(own.hand.pop());
      while(other.hand.length>own.hand.length)other.deck.push(other.hand.pop());
      return {...t,option:undefined,port:port(game),trigger};
    }
    return {...t,trigger};
  }
  if(m==='PASSIVE_CONDITIONAL_RETREAT'){
    const index=r.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
    if(index<0)return {blocked:'NO_CONDITIONAL_RETREAT_ATTACK'};
    const trigger={...r.attacks[index],effectIndex:index,proofConditionalRetreat:e.plan.mode},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),[own,other]=game.players,holder=own.active;
    if(E.getReferenceEffectRecord(holder)?.officialCardId!==r.officialCardId)return {blocked:'NO_RETREAT_HOLDER'};
    if(e.plan.mode==='opponentEx'){
      if(!other.bench.some(c=>E.getReferenceEffectRecord(c).name.endsWith('ex'))||E.getReferenceEffectRecord(other.active).name.endsWith('ex'))return {blocked:'NO_EX_BENCH_FIXTURE'};
      assert.equal(holder.retreatCost,0);
      const without=structuredClone(game),op=without.players[1];
      for(const c of op.bench.filter(c=>E.getReferenceEffectRecord(c).name.endsWith('ex'))){
        if(c.evolutionCards?.length||c.energyCards?.length||c.tools?.length)return {blocked:'EX_FIXTURE_STACK'};
        op.bench.splice(op.bench.indexOf(c),1);const bare={...c};for(const key of ['cardId','damage','energyCards','energies','tools','evolutionCards','enteredTurn','statusCondition'])delete bare[key];op.hand.push(bare);
      }
      assert.equal(port(without).getSnapshot().players[0].active.retreatCost,r.facts.retreatCost);
    }else{
      const recipient=own.bench.find(c=>E.getReferenceEffectRecord(c).facts.retreatCost>0&&!E.getReferenceEffectRecord(c).abilities.length&&!c.tools?.length);
      if(!recipient)return {blocked:'NO_RETREAT_AURA_RECIPIENT'};
      assert.equal(holder.retreatCost,r.facts.retreatCost);
      const swapped=structuredClone(game),side=swapped.players[0],i=side.bench.findIndex(c=>c.id===recipient.id);
      [side.active,side.bench[i]]=[side.bench[i],side.active];
      const changed=port(swapped).getSnapshot();
      assert.equal(changed.players[0].active.retreatCost,Math.max(0,E.getReferenceEffectRecord(recipient).facts.retreatCost-e.plan.amount));
      assert.equal(changed.players[0].bench[i].retreatCost,r.facts.retreatCost);
    }
    return {...t,trigger};
  }
  if(m==='PASSIVE_OPPONENT_RETREAT_INCREASE'){
    const attackIndex=r.attacks.findIndex(a=>a.plan?.mechanic==='SCALED_ATTACK_DAMAGE'&&a.plan.metric==='opponentRetreat');
    if(attackIndex<0)return {blocked:'NO_RETREAT_INCREASE_TRIGGER'};
    const trigger={...r.attacks[attackIndex],effectIndex:attackIndex,proofRetreatEvolved:!!e.plan.evolvedOnly},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const start=t.port.getSnapshot(),[own,other]=start.players,holder=own.active;
    if(!holder||E.getReferenceEffectRecord(holder).officialCardId!==r.officialCardId||!other.active||!other.bench.length||!own.bench.length)return {blocked:'NO_RETREAT_INCREASE_FIXTURE'};
    if(other.active.tools?.length||e.plan.evolvedOnly&&!(E.getReferenceEffectRecord(other.active).facts.stage>0))return {blocked:'RETREAT_INCREASE_CONFOUNDED'};
    if(e.plan.evolvedOnly){
      const base=t.retreatBasicSnapshot;
      if(!base)return {blocked:'NO_RETREAT_BASIC_NEGATIVE_FIXTURE'};
      assert(E.getReferenceEffectRecord(base.players[1].active).facts.basic);
      assert.equal(base.players[1].active.retreatCost,E.getReferenceEffectRecord(base.players[1].active).facts.retreatCost);
      assert.deepEqual(Array.from(S.identities(base)),Array.from(S.identities(start)));
      assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);assert.deepEqual(t.port.getSnapshot(),start);
    }
    // Other printed abilities are allowed only if the exact cost and removal checks below pass.
    if(other.active.retreatCost!==E.getReferenceEffectRecord(other.active).facts.retreatCost+e.plan.amount)return {blocked:'RETREAT_INCREASE_CONFOUNDED'};
    assert.equal(other.active.retreatCost,E.getReferenceEffectRecord(other.active).facts.retreatCost+e.plan.amount);
    // The opposing side may also contain the same aura. Check the other active cost independently rather than assuming an unmodified mirror fixture.
    const opposingAuras=[other.active,...other.bench].filter(Boolean).flatMap(c=>E.getReferenceEffectRecord(c).abilities.filter(a=>a.plan?.mechanic==='PASSIVE_OPPONENT_RETREAT_INCREASE'));
    const opposingIncrease=opposingAuras.filter(a=>!a.plan.evolvedOnly||r.facts.stage>0).reduce((sum,a)=>sum+a.plan.amount,0);
    assert.equal(holder.retreatCost,r.facts.retreatCost+opposingIncrease);
    for(const c of other.bench)assert.equal(c.retreatCost,E.getReferenceEffectRecord(c).facts.retreatCost);
    const removed=JSON.parse(JSON.stringify(start)),ours=removed.players[0],mon=ours.active;
    ours.active=ours.bench.shift();ours.deck.push(...(mon.energyCards||[]),...(mon.tools||[]),...(mon.evolutionCards||[]));
    const bare={...(mon.evolutionCards?.length?mon.validationBase:mon),id:mon.id};
    for(const k of ['energyCards','tools','evolutionCards','energies','damage','cardId','enteredTurn','evolvedTurn','statusCondition','validationBase'])delete bare[k];
    ours.hand.push(bare);
    const baseline=port(removed).getSnapshot();
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(baseline)));
    assert.equal(baseline.players[1].active.retreatCost,E.getReferenceEffectRecord(other.active).facts.retreatCost);
    return {...t,trigger};
  }
  if(m==='PASSIVE_DYNAMIC_MAX_HP'){
    const index=r.attacks.findIndex(a=>a.plan);
    if(index<0)return {blocked:'NO_DYNAMIC_HP_ATTACK_TRIGGER'};
    const trigger={...r.attacks[index],effectIndex:index,...(e.plan.mode==='energyThreshold'?{proofHpThreshold:e.plan}:e.plan.mode==='specialAttached'?{proofSpecialHp:true}:{})},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),[own,other]=game.players,mon=own.active,plan=e.plan;
    assert.equal(E.getReferenceEffectRecord(mon)?.officialCardId,r.officialCardId);
    assert(!(mon.tools||[]).length);
    const zero=structuredClone(game),[zown,zother]=zero.players;
    if(plan.mode==='opponentPrizes'){
      if(other.prizeCards.length!==6)return {blocked:'NO_FULL_PRIZE_FIXTURE'};
      other.hand.push(...other.prizeCards.splice(0,2));other.prizes=other.prizeCards.length;
    }else if(plan.mode==='specialAttached'){
      if(!mon.energyCards.some(c=>c.kind==='energy'&&c.isSpecial)){
        const zone=[own.deck,own.hand].find(cards=>cards.some(c=>c.kind==='energy'&&c.isSpecial));
        if(!zone)return {blocked:'NO_PHYSICAL_SPECIAL_HP_ENERGY'};
        mon.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&c.isSpecial),1)[0]);
      }
      for(const c of zown.active.energyCards.filter(c=>c.kind==='energy'&&c.isSpecial))zown.deck.push(zown.active.energyCards.splice(zown.active.energyCards.indexOf(c),1)[0]);
      mon.energies=mon.energyCards.map(c=>c.energyType);zown.active.energies=zown.active.energyCards.map(c=>c.energyType);
    }else{
      // Move real typed cards between zones; never synthesize energy counts.
      zown.deck.push(...zown.active.energyCards.splice(0));
      for(const c of mon.energyCards.filter(c=>c.isSpecial))own.deck.push(mon.energyCards.splice(mon.energyCards.indexOf(c),1)[0]);
      const typed=mon.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type);
      const needed=plan.mode==='energyThreshold'?plan.threshold:1;
      for(let count=typed.length;count<needed;count++){
        const zone=[own.deck,own.hand].find(cards=>cards.some(c=>!c.isSpecial&&c.kind==='energy'&&c.energyType===plan.type));
        if(!zone)return {blocked:'NO_TYPED_HP_ENERGY_FIXTURE'};
        mon.energyCards.push(zone.splice(zone.findIndex(c=>!c.isSpecial&&c.kind==='energy'&&c.energyType===plan.type),1)[0]);
      }
      mon.energies=mon.energyCards.map(c=>c.energyType);
    }
    const n=plan.mode==='opponentPrizes'?6-other.prizeCards.length:plan.mode==='specialAttached'?Number(mon.energyCards.some(c=>c.kind==='energy'&&c.isSpecial)):mon.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type).length;
    zown.active.hp=r.facts.hp;
    if(plan.mode!=='opponentPrizes'&&plan.mode!=='specialAttached')zown.active.energies=[];
    const bonus=plan.amount*(plan.mode==='energyThreshold'?Number(n>=plan.threshold):n);
    mon.hp=r.facts.hp+bonus;
    const empty=port(zero).getSnapshot(),changed=port(game),before=changed.getSnapshot();
    assert.equal(empty.players[0].active.hp,r.facts.hp);
    assert(n>0);assert.equal(before.players[0].active.hp,r.facts.hp+bonus);
    if(plan.mode==='energyThreshold'){
      const below=structuredClone(game),bp=below.players[0],bm=bp.active;
      const indices=bm.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type);
      for(const c of indices.slice(plan.threshold-1))bp.deck.push(bm.energyCards.splice(bm.energyCards.indexOf(c),1)[0]);
      bm.hp=r.facts.hp;bm.energies=bm.energyCards.map(c=>c.energyType);
      const belowSnapshot=port(below).getSnapshot();
      assert.equal(belowSnapshot.players[0].active.hp,r.facts.hp);
      assert.equal(belowSnapshot.players[0].active.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type).length,plan.threshold-1);
      assert.deepEqual(Array.from(S.identities(belowSnapshot)),Array.from(S.identities(game)));
    }
    assert.deepEqual(Array.from(S.identities(empty)),Array.from(S.identities(before)));
    const option=changed.getPokemonActions('you',mon.id).find(o=>o.kind==='attack'&&o.action.attackIndex===index&&(o.ok??o.enabled)===true);
    if(!option)return {blocked:'NO_DYNAMIC_HP_LEGAL_ATTACK'};
    return {...t,port:changed,option,trigger};
  }
  if(m==='SKYLINE'&&!r.facts.basic){
    // An evolved continuous ability must be present via a legal evolution,
    // never the legacy hand-to-bench action for a basic Skyline holder.
    const all=[...records.values()],legal=all.filter(c=>c.category==='pokemon'&&c.attacks?.length&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan));
    const chain=[...evolutionLines(r,legal)][0];
    if(!chain||chain.length<2)return {blocked:'NO_EVOLVED_SKYLINE_LINE'};
    const suitable=c=>c.category==='pokemon'&&c.facts.basic&&c.facts.retreatCost>0&&!c.abilities.length&&c.attacks.every(a=>a.plan)&&!chain.some(h=>h.name===c.name);
    const attacker=legal.find(c=>suitable(c)&&c.attacks.some(a=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=40&&a.cost.length&&a.cost.every(t=>t==='無色')));
    const defender=attacker&&legal.find(c=>suitable(c)&&c.name!==attacker.name&&c.facts.hp>80&&!c.facts.weakness?.types.some(t=>attacker.facts.types.includes(t))&&!c.facts.resistance?.types.some(t=>attacker.facts.types.includes(t)));
    if(!attacker||!defender)return {blocked:'NO_EVOLVED_SKYLINE_ATTACK_PAIR'};
    const index=attacker.attacks.findIndex(a=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=40&&a.cost.length&&a.cost.every(t=>t==='無色'));
    const trigger={...attacker.attacks[index],effectIndex:index};
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed,[...chain,attacker,defender],{catalog:all});
    const requirements=[{side:0,zone:'bench',printId:chain[0].officialCardId},...chain.slice(1).map(c=>({side:0,zone:'hand',printId:c.officialCardId})),{side:1,zone:'active',printId:defender.officialCardId}];
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:defender.officialCardId,fixtureRequirements:requirements});
    if(frame.blocked)return frame;
    const initial=port(frame.game).getSnapshot(),base=initial.players[0].bench.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain[0].officialCardId);
    if(!base||initial.players[0].active.retreatCost!==attacker.facts.retreatCost)return {blocked:'SKYLINE_BASELINE_CONFOUNDED'};
    const evolved=evolveTeraFixture(port(initial),chain.map(c=>c.officialCardId),false,0,'bench',base.id);
    if(evolved.blocked)return evolved;
    const state=evolved.port.getSnapshot(),own=state.players[0],other=state.players[1],holder=own.bench.find(c=>c.id===base.id);
    assert.equal(E.getReferenceEffectRecord(holder).officialCardId,r.officialCardId);
    assert.equal(own.active.retreatCost,0);
    assert.equal(other.active.retreatCost,defender.facts.retreatCost);
    assert.equal(holder.retreatCost,r.facts.retreatCost);
    assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(state)));
    const free=port(state),action=E.getLegalActions(state,'you').actions.find(a=>a.type==='retreat'&&a.benchInstanceId===holder.id&&!(a.energyIds||[]).length);
    if(!action)return {blocked:'NO_EVOLVED_SKYLINE_FREE_RETREAT'};
    assert(free.dispatch('you',action).ok);
    const moved=free.getSnapshot(),original=moved.players[0].bench.find(c=>c.id===own.active.id);
    assert.equal(moved.players[0].active.id,holder.id);
    assert.deepEqual(Array.from(original.energyCards,c=>c.id),Array.from(own.active.energyCards,c=>c.id));
    assert.deepEqual(Array.from(S.identities(state)),Array.from(S.identities(moved)));
    assert(free.restoreSession(free.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(free.getSnapshot()),JSON.stringify(moved));
    const denied=port(initial);
    assert.equal(denied.dispatch('you',action).ok,false);
    assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(initial));
    return {port:evolved.port,sourceId:own.active.id,kind:'attack',trigger,skylineHolderId:holder.id};
  }
  if(['PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT'].includes(m)){
    const attackIndex=r.attacks.findIndex(a=>a.plan);
    if(attackIndex<0)return {blocked:'NO_RETREAT_CONTEXT_TRIGGER'};
    const trigger={...r.attacks[attackIndex],effectIndex:attackIndex,proofRetreatTeamRecipient:m==='PASSIVE_TYPED_TEAM_RETREAT'};
    const t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),own=game.players[0],mon=own.active;
    if(E.getReferenceEffectRecord(mon)?.officialCardId!==r.officialCardId||!own.bench.length||!r.facts.retreatCost)return {blocked:'NO_EXACT_RETREAT_CONTEXT_FIXTURE'};
    const empty=structuredClone(game),side=empty.players[0],holder=side.active;
    const physical=holder.energyCards.splice(0);side.deck.push(...physical);holder.energies=[];
    const zero=port(empty),start=zero.getSnapshot();
    const self=m==='PASSIVE_EMPTY_ENERGY_RETREAT';
    assert.equal(start.players[0].active.retreatCost,self?0:r.facts.retreatCost);
    assert(physical.length,'RETREAT_CONTEXT_REQUIRES_PHYSICAL_ENERGY');
    if(!self&&!physical.some(c=>!c.isSpecial&&c.energyType===e.plan.energyType))return {blocked:'NO_TYPED_RETREAT_ENERGY'};
    assert.equal(mon.retreatCost,self?r.facts.retreatCost:0);
    if(!self){
      // Verify the aura reaches a different Pokémon, not only its source,
      // and neither an untyped recipient nor the opponent is discounted.
      const team=structuredClone(game),ours=team.players[0],holder=ours.active;
      const recipient=ours.bench.find(c=>E.getReferenceEffectRecord(c).facts.retreatCost>0&&!c.tools?.length&&!E.getReferenceEffectRecord(c).abilities.length);
      if(!recipient)return {blocked:'NO_TYPED_RETREAT_TEAM_RECIPIENT'};
      const typed=holder.energyCards.find(c=>!c.isSpecial&&c.energyType===e.plan.energyType);
      assert(typed);
      ours.deck.push(...recipient.energyCards.splice(0));
      const prior=port(team).getSnapshot(),priorRecipient=prior.players[0].bench.find(c=>c.id===recipient.id);
      assert.equal(priorRecipient.retreatCost,E.getReferenceEffectRecord(priorRecipient).facts.retreatCost);
      recipient.energyCards.push(holder.energyCards.splice(holder.energyCards.findIndex(c=>c.id===typed.id),1)[0]);
      const changed=port(team).getSnapshot(),changedRecipient=changed.players[0].bench.find(c=>c.id===recipient.id);
      assert.equal(changedRecipient.retreatCost,0);
      assert(changedRecipient.energyCards.some(c=>c.id===typed.id));
      assert.deepEqual(S.identities(prior),S.identities(changed));
      assert.equal(changed.players[1].active.retreatCost,prior.players[1].active.retreatCost);
    }
    const free=self?zero:port(game),before=free.getSnapshot();
    const retreat=E.getLegalActions(before,'you').actions.find(a=>a.type==='retreat'&&!(a.energyIds||[]).length);
    assert(retreat,'NO_LEGAL_FREE_RETREAT_ACTION');
    assert(free.dispatch('you',retreat).ok);
    const after=free.getSnapshot(),moved=after.players[0].bench.find(c=>c.id===mon.id);
    assert(moved);assert.deepEqual(moved.energyCards.map(c=>c.id),before.players[0].active.energyCards.map(c=>c.id));
    assert.deepEqual(S.identities(before),S.identities(after));
    assert(free.restoreSession(free.getResumeSnapshot()).ok);assert.deepEqual(free.getSnapshot(),after);
    const denied=self?port(game):zero;
    assert.equal(denied.dispatch('you',retreat).ok,false);
    return {...t,trigger};
  }
  if(m==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'){
    const index=r.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
    const chosen=index>=0?index:r.attacks.findIndex(a=>a.plan);
    if(chosen<0)return {blocked:'NO_SUPPRESSION_ATTACK_TRIGGER'};
    const trigger={...r.attacks[chosen],effectIndex:chosen,proofSuppression:e.plan.exceptAbilityName},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),own=game.players[0],other=game.players[1];
    if(!own.bench.length||!E.getReferenceEffectRecord(other.active).abilities.some(a=>a.plan?.mechanic==='DASH'&&a.name!==e.plan.exceptAbilityName))return {blocked:'NO_SUPPRESSION_TARGET_FIXTURE'};
    return {...t,trigger};
  }
  if (["PASSIVE_ROCKET_TEAM_ATTACK_GATE","PASSIVE_CONTEXT_ATTACK_GATE"].includes(m)) {
    const attackIndex = r.attacks.findIndex(attack => attack.plan);
    if (attackIndex < 0) return { blocked: "NO_PASSIVE_TRIGGER_ATTACK" };
    const trigger = { ...r.attacks[attackIndex], effectIndex: attackIndex };
    return { ...prepare(r, trigger, "attack"), trigger };
  }
  if (m === "PASSIVE_TYPED_ATTACK_IMMUNITY" && e.plan.attacker !== "basicEx") {
    const mega=e.plan.attacker==='mega';
    const damageAttack=a=>Number(a.damage)>0&&(a.plan?.mechanic==='VANILLA_DAMAGE'||
      mega&&!e.proofNonMega&&['ATTACK_DAMAGE_REDUCTION','ATTACK_NAMED_NEXT_DAMAGE_BOOST'].includes(a.plan?.mechanic));
    const chosen=mega?[...records.values()].filter(c=>c.category==='pokemon'&&c.facts.basic&&
      c.name.endsWith('ex')&&verifiedMegaRecord(c)!==Boolean(e.proofNonMega)&&
      c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan)&&c.attacks.some(damageAttack))
      .sort((a,b)=>a.attacks.find(damageAttack).cost.length-b.attacks.find(damageAttack).cost.length)[0]:null;
    const attacker=mega?chosen:records.get(e.plan.attacker==='ex'?'49264':'47301');
    if(mega&&!attacker)return {blocked:'NO_EXACT_MEGA_IMMUNITY_ATTACKER'};
    if(!attacker)return {blocked:'NO_IMMUNITY_ATTACKER'};
    const attackIndex=attacker.attacks.findIndex(damageAttack);
    if(attackIndex<0)return {blocked:'NO_IMMUNITY_ATTACK'};
    const trigger={...attacker.attacks[attackIndex],effectIndex:attackIndex};
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(
      fixed,mega?[r,attacker]:[r],mega?{catalog:[...records.values()]}:undefined);
    const deck=manifest.decks[0],existing=deck.cards.find(c=>c.name===attacker.deckName);
    if(existing)existing.referenceOfficialCardId=attacker.officialCardId;
    else{
      const donor=deck.cards.find(c=>c.category==='pokemon'&&c.count>1);
      if(!donor)return {blocked:'NO_IMMUNITY_ATTACKER_DECK_SLOT'};
      donor.count--;deck.cards.push({name:attacker.deckName,category:'pokemon',count:1,referenceOfficialCardId:attacker.officialCardId});
    }
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:r.officialCardId});
    if(frame.blocked)return frame;
    return {port:port(frame.game),sourceId:frame.sourceId,kind:'attack',trigger};
  }
  if(m==='PASSIVE_ATTACK_PRIZE_BONUS'){
    const index=r.attacks.findIndex(a=>a.plan&&Number(a.damage)>0);
    if(index<0)return {blocked:'NO_PRIZE_BONUS_ATTACK'};
    const trigger={...r.attacks[index],effectIndex:index,proofIntrinsicPrize:true};
    return {...prepare(r,trigger,'attack'),trigger};
  }
  if(m==='PASSIVE_EARLY_ATTACK'){
    const index=r.attacks.findIndex(a=>a.plan);
    if(index<0)return {blocked:'NO_OPENING_ATTACK_TRIGGER'};
    const trigger={...r.attacks[index],effectIndex:index,proofOpeningAttack:true};
    return {...prepare(r,trigger,'attack'),trigger};
  }
  if(m==='PASSIVE_STADIUM_REPEAT_ATTACK'){
    const index=r.attacks.findIndex(a=>a.plan);
    if(index<0)return {blocked:'NO_REPEAT_ATTACK_EFFECT'};
    const trigger={...r.attacks[index],effectIndex:index,proofRepeatAttackStadium:e.plan.stadiumName};
    return {...prepare(r,trigger,'attack'),trigger};
  }
  if(m==='PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION'){
    // A fully compiled self-KO energy ability is also a valid suppression
    // witness, including when the counter-placement prints are held back.
    for(const source of records.values()){
      if(source.category!=='pokemon'||!source.attacks.every(a=>a.plan))continue;
      const index=source.abilities.findIndex(a=>a.plan?.selfKnockout&&['MASS_ENERGY_ROUTE','MASS_PLACE_COUNTERS'].includes(a.plan.mechanic));
      if(index<0)continue;
      const trigger={...source.abilities[index],effectIndex:index,proofSelfKnockoutSuppression:r.officialCardId};
      const prepared=prepare(source,trigger,'ability');
      if(!prepared.blocked&&prepared.port)return prepared;
    }
    return {blocked:'NO_SELF_KNOCKOUT_ABILITY_SOURCE'};
  }
  if(m==='PASSIVE_TEAM_ATTACK_BOOST'){
    const plan=e.plan,all=[...records.values()];
    // Prefer the original simple fixtures, but allow alternative fully
    // connected evolution parents and ordinary active abilities. Exact
    // damage, legal evolution and physical identity proofs remain mandatory.
    const legal=all.filter(x=>x.category==='pokemon'&&x.attacks.length&&x.attacks.every(a=>a.plan)&&x.abilities.every(a=>a.plan));
    const simpleFirst=[...legal.filter(x=>!x.abilities.length),...legal.filter(x=>x.abilities.length)];
    const line=record=>{
      const registered=evolutionLines(record,simpleFirst).next().value;
      if(registered)return registered;
      if(!(record.facts.stage>0))return null;
      for(const parent of simpleFirst.filter(x=>x.name===record.facts.evolvesFrom&&x.facts.stage===record.facts.stage-1)){
        const prefix=line(parent);if(prefix)return [...prefix,record];
      }
      const fossil=record.facts.stage===1?all.find(x=>x.category==='item'&&x.name===record.facts.evolvesFrom&&x.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'):null;
      return fossil?[fossil,record]:null;
    };
    const holderChain=line(r);
    if(!holderChain)return {blocked:'NO_TEAM_BOOST_HOLDER_EVOLUTION_LINE'};
    const attackIndex=x=>x.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=150&&a.cost.every(t=>['草','炎','水','雷','超','闘','悪','鋼','無色'].includes(t)));
    // Do not admit continuous abilities as incidental damage modifiers.
    const ordinary=x=>!x.abilities.length||x.abilities.every(a=>a.plan?.origin==='activeEntry'||a.plan?.commands?.includes('DRAW'));
    const matches=x=>x.officialCardId!==r.officialCardId&&x.name!==r.name&&ordinary(x)&&attackIndex(x)>=0&&(!plan.evolvedSource||x.facts.stage>0)&&(!plan.team||x.name.startsWith(plan.team+'の'))&&(!plan.types.length||plan.types.some(t=>x.facts.types.includes(t)))&&(!plan.prism||hasPrism(x,plan.prism)&&x.name!==plan.excludeName);
    const effectiveDamage=(candidate,defender,amount)=>{
      const types=candidate.facts.types;
      if(defender.facts.weakness?.types.some(t=>types.includes(t)))amount*=2;
      if(defender.facts.resistance?.types.some(t=>types.includes(t)))amount=Math.max(0,amount+Number(defender.facts.resistance.value.replace('－','-')));
      return amount;
    };
    const attackers=simpleFirst.filter(matches);
    let attackerChain=null,defenderChain=null;
    for(const candidate of attackers){
      const chain=line(candidate);
      // Separate physical copies of the very same print may legally be
      // attacker and evolution parent. Conflicting same-name prints remain excluded.
      if(!chain||chain[0].category!=='pokemon'||chain.some(x=>holderChain.some(h=>h.deckName===x.deckName&&h.officialCardId!==x.officialCardId)))continue;
      const damage=Number(candidate.attacks[attackIndex(candidate)].damage);
      const defenders=simpleFirst.filter(x=>!x.abilities.length&&(!plan.evolvedTarget||x.facts.stage>0)&&x.facts.hp>effectiveDamage(candidate,x,damage+plan.amount)&&effectiveDamage(candidate,x,damage+plan.amount)>effectiveDamage(candidate,x,damage));
      const opponent=defenders.map(line).find(chain=>chain&&chain[0].category==='pokemon');
      if(opponent){attackerChain=chain;defenderChain=opponent;break;}
    }
    if(!attackerChain||!defenderChain)return {blocked:attackers.length?'NO_TEAM_BOOST_LEGAL_PAIR':'NO_TEAM_BOOST_ATTACKER'};
    const attacker=attackerChain.at(-1),i=attackIndex(attacker);
    const ids=chain=>chain.map(x=>x.officialCardId);
    const trigger={...attacker.attacks[i],effectIndex:i,proofTeamBoost:{holderPrint:r.officialCardId,holderChain:ids(holderChain),attackerChain:ids(attackerChain),defenderChain:ids(defenderChain),nonStack:plan.nonStack}};
    const t=prepare(attackerChain[0],trigger,'attack');
    if(t.blocked)return t;
    const state=t.port.getSnapshot(),holders=state.players[0].bench.filter(c=>E.getReferenceEffectRecord(c)?.officialCardId===r.officialCardId);
    if(holders.length!==(plan.nonStack?2:1))return {blocked:'NO_EXACT_TEAM_BOOST_HOLDERS'};
    assert.equal(E.getReferenceEffectRecord(state.players[0].active).officialCardId,attacker.officialCardId);
    assert.equal(E.getReferenceEffectRecord(state.players[1].active).officialCardId,defenderChain.at(-1).officialCardId);
    return {...t,trigger,boostHolderIds:holders.map(c=>c.id)};
  }
  if(m==='PASSIVE_CONTEXT_COST_DISCOUNT'){
    const plan=e.plan;
    const preferred=r.attacks.findIndex(a=>a.cost.includes('無色')&&['VANILLA_DAMAGE','ATTACK_NAMED_NEXT_TURN_LOCK','NO_NEXT_ATTACK'].includes(a.plan?.mechanic)&&Number(a.damage)>0);
    // A continuous cost modifier applies to every printed attack, not just fixed-damage attacks.
    const attackIndex=plan.attackName?r.attacks.findIndex(a=>a.name===plan.attackName&&a.plan&&(plan.replacementCost||a.cost.every(t=>t==='無色'))):preferred>=0?preferred:r.attacks.findIndex(a=>a.cost.includes('無色')&&a.plan);
    if(attackIndex<0)return {blocked:'NO_CONTEXT_COST_ATTACK_FIXTURE'};
    const trigger={...r.attacks[attackIndex],effectIndex:attackIndex,proofContextCost:plan},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),[own,other]=game.players;
    if(plan.mode==='opponentDiscardNameContains'){
      const eligible=c=>E.getReferenceEffectRecord(c)?.name.includes(plan.name);
      if(!other.discard.some(eligible))return {blocked:'NO_OPPONENT_DISCARD_NAME_WITNESS'};
      const i=own.active.energyCards.findIndex(c=>!c.isSpecial);
      if(i<0)return {blocked:'NO_REPLACEMENT_COST_PAYMENT'};
      const keep=own.active.energyCards.splice(i,1);
      own.deck.push(...own.active.energyCards);own.active.energyCards=keep;own.active.energies=keep.map(c=>c.energyType);
      return {...t,option:undefined,port:port(game),trigger};
    }
    if(plan.mode==='discardName'){
      const eligible=c=>E.getReferenceEffectRecord(c)?.name===plan.name;
      for(const zone of [own.hand,own.deck]){const i=zone.findIndex(eligible);if(i>=0){own.discard.push(zone.splice(i,1)[0]);break;}}
      if(!own.discard.some(eligible))return {blocked:'NO_CONTEXT_COST_DISCARD_FIXTURE'};
    }else if(plan.mode==='handCountsEqual'){
      while(own.hand.length>other.hand.length)own.deck.push(own.hand.pop());
      while(other.hand.length>own.hand.length)other.deck.push(other.hand.pop());
    }else if(plan.mode==='opponentHandExact'){
      while(other.hand.length>plan.count)other.deck.push(other.hand.pop());
      while(other.hand.length<plan.count&&other.deck.length)other.hand.push(other.deck.pop());
      if(other.hand.length!==plan.count)return {blocked:'NO_CONTEXT_COST_HAND_FIXTURE'};
    }else if(plan.mode==='opponentBench'){
      if(!other.bench.length)return {blocked:'NO_CONTEXT_COST_BENCH_FIXTURE'};
    }else if(plan.mode==='ownAllNames'){
      if(!plan.names.every(name=>[own.active,...own.bench].some(c=>E.getReferenceEffectRecord(c)?.name===name)))return {blocked:'NO_CONTEXT_COST_NAMED_FIELD_FIXTURE'};
    }
    const discount=plan.mode==='discardName'?own.discard.filter(c=>E.getReferenceEffectRecord(c)?.name===plan.name).length:plan.mode==='opponentBench'?other.bench.length:trigger.cost.length;
    const keep=[];
    for(const type of trigger.cost.filter(c=>c!=='無色')){
      const i=own.active.energyCards.findIndex(c=>!c.isSpecial&&c.energyType===type);
      if(i<0)return {blocked:'NO_CONTEXT_COST_TYPED_PAYMENT'};
      keep.push(own.active.energyCards.splice(i,1)[0]);
    }
    for(let n=Math.max(0,trigger.cost.filter(c=>c==='無色').length-discount);n>0;n--){
      const i=own.active.energyCards.findIndex(c=>!c.isSpecial);
      if(i<0)return {blocked:'NO_CONTEXT_COST_COLORLESS_PAYMENT'};
      keep.push(own.active.energyCards.splice(i,1)[0]);
    }
    own.deck.push(...own.active.energyCards);own.active.energyCards=keep;
    if(plan.mode==='handCountsEqual'){own.active.energies=keep.map(c=>c.energyType);return {...t,option:undefined,port:port(game),trigger};}
    return {...t,port:port(game),trigger};
  }
  if(m==='PASSIVE_NAMED_PRIZE_DISCOUNT'){
    const attackIndex=r.attacks.findIndex(a=>a.name===e.plan.attackName&&a.cost.includes('無色')&&['VANILLA_DAMAGE','ATTACK_NAMED_NEXT_TURN_LOCK','NO_NEXT_ATTACK'].includes(a.plan?.mechanic)&&Number(a.damage)>0);
    if(attackIndex<0)return {blocked:'NO_NAMED_PRIZE_ATTACK_FIXTURE'};
    const trigger={...r.attacks[attackIndex],effectIndex:attackIndex},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const game=t.port.getSnapshot(),own=game.players[0],other=game.players[1];
    while(other.prizes>1){other.hand.push(other.prizeCards.pop());other.prizes--;}
    const cost=trigger.cost.filter(x=>x!=='無色'),keep=[];
    for(const type of cost){
     const index=own.active.energyCards.findIndex(c=>!c.isSpecial&&c.energyType===type);
     if(index<0)return {blocked:'NO_NAMED_PRIZE_TYPED_PAYMENT'};
     keep.push(own.active.energyCards.splice(index,1)[0]);
    }
    const colorless=Math.max(0,trigger.cost.filter(x=>x==='無色').length-(6-other.prizes));
    for(let i=0;i<colorless;i++){
     const index=own.active.energyCards.findIndex(c=>!c.isSpecial);
     if(index<0)return {blocked:'NO_NAMED_PRIZE_COLORLESS_PAYMENT'};
     keep.push(own.active.energyCards.splice(index,1)[0]);
    }
    own.deck.push(...own.active.energyCards);own.active.energyCards=keep;
    return {...t,port:port(game),trigger};
  }
  if(m==='PASSIVE_IGNORE_ACTIVE_DEFENSE'){
    const attackIndex=r.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_STATUS_BONUS_DAMAGE'||
      (['VANILLA_DAMAGE','RECOIL_DAMAGE'].includes(a.plan?.mechanic)&&/^\d+$/.test(a.damage)&&Number(a.damage)>0));
    if(attackIndex<0)return {blocked:'NO_DEFENSE_BYPASS_ATTACK'};
    const suppression=r.facts.rulePokemon?'SUPPRESS_RULE_ABILITIES':r.facts.stage>0?'STADIUM_PAIRED_EVOLVED_SUPPRESSION':
      r.facts.types.includes('無色')?'WATCHTOWER':null;
    if(!suppression)return {blocked:'NO_DEFENSE_BYPASS_SUPPRESSION_MECHANIC'};
    const trigger={...r.attacks[attackIndex],effectIndex:attackIndex,proofDefenseBypass:suppression},t=prepare(r,trigger,'attack');
    if(t.blocked)return t;
    const g=t.port.getSnapshot(),own=g.players[0],other=g.players[1];
    for(const c of [...own.active.energyCards])if(c.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(c),1);own.deck.push(c);}
    if(!own.deck.some(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic===suppression))return {blocked:'NO_DEFENSE_BYPASS_SUPPRESSION_STADIUM'};
    if(g.stadium)return {blocked:'NO_EMPTY_STADIUM_FIXTURE'};
    other.active.referenceProtection={opponentTurn:g.turnNumber};
    return {...t,port:port(g),trigger};
  }
  if(m==='PASSIVE_STATUS_IMMUNITY'){
    const witness=[...records.values()].filter(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.attacks.every(a=>a.plan)&&c.name!==r.name&&!r.facts.weakness?.types.some(t=>c.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>c.facts.types.includes(t))).flatMap(c=>c.attacks.map((a,i)=>({c,a,i}))).find(({a})=>((a.plan.mechanic==='ATTACK_APPLY_STATUS'&&a.plan.status===e.plan.status&&!a.plan.coin&&!a.plan.statuses&&!a.plan.defenderType)||(a.plan.mechanic==='CONFUSION'&&e.plan.status==='CONFUSED'))&&Number(a.damage)<r.facts.hp&&a.cost.length>0);
    if(!witness)return {blocked:'NO_STATUS_IMMUNITY_ATTACK'};
    const {c:attacker,a:attack,i:attackIndex}=witness,trigger={...attack,effectIndex:attackIndex};
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed,[r,attacker],{catalog:[...records.values()]});
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:r.officialCardId});
    if(frame.blocked)return frame;
    return {port:port(frame.game),sourceId:frame.sourceId,kind:'attack',trigger};
  }
  if(m==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'||m==='PASSIVE_ENERGY_TEAM_REDUCTION'||m==='PASSIVE_OPPONENT_ATTACK_REDUCTION'||m==='PASSIVE_ACTIVE_HIT_RETALIATION'||m==='PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION'&&e.plan.condition||m==='PASSIVE_TYPED_ATTACK_IMMUNITY'&&e.plan.attacker==='basicEx'){
    const effectImmunity=m==='PASSIVE_OPPONENT_EFFECT_IMMUNITY';
    const basicEx=m==='PASSIVE_TYPED_ATTACK_IMMUNITY';
    const candidates=basicEx?[...records.values()].filter(c=>c.category==='pokemon'&&c.facts?.basic&&c.name.endsWith('ex')!==Boolean(e.proofNonEx)&&c.officialCardId!==r.officialCardId&&c.attacks?.length&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan)&&c.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=60&&Array.isArray(a.cost)&&a.cost.length<=2)):[];
    const specialImmunity=effectImmunity&&e.plan.attackerSpecialEnergy;
    const teraImmunity=effectImmunity&&e.plan.attackerTera;
    const teraProof=teraImmunity?[...records.values()].filter(c=>
      c.category==='pokemon'&&c.facts.basic&&Boolean(c.facts.teraBenchProtection)!==Boolean(e.proofNonTera)&&
      c.abilities.every(a=>a.plan)&&c.attacks.every(a=>a.plan)
    ).flatMap(c=>c.attacks.map((a,i)=>({c,a,i}))).find(({a})=>
      a.plan.mechanic==='RETREAT_LOCK_ATTACK'&&Number(a.damage)>0&&Number(a.damage)<=60&&
      a.cost.length>0&&a.cost.every(type=>type==='無色')
    ):null;
    if(teraImmunity&&!teraProof)return {blocked:'NO_TERA_IMMUNITY_RETREAT_LOCK_PROOF'};

    const statusProof=specialImmunity?[...records.values()].filter(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.attacks.every(a=>a.plan)).flatMap(c=>c.attacks.map((a,i)=>({c,a,i}))).find(({a})=>a.plan.mechanic==='ATTACK_APPLY_STATUS'&&!a.plan.defenderType&&Number(a.damage)>0&&Number(a.damage)<=60&&a.cost.length>0&&a.cost.every(t=>t==='無色')):null;
    const specialPayment=specialImmunity?[...records.values()].find(c=>c.category==='energy'&&c.mainPlan?.mechanic==='ENERGY_ATTACK_EFFECT_GUARD'&&!c.mainPlan.holderType):null;
    if(specialImmunity&&(!statusProof||!specialPayment))return {blocked:'NO_SPECIAL_IMMUNITY_STATUS_PROOF'};
    const proofDamageOnly=effectImmunity&&e.proofDamageOnly===true;
    const counterAttacker=effectImmunity&&!proofDamageOnly?records.get('50224'):null;
    const counterIndex=counterAttacker?.attacks.findIndex(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.target==='active'&&a.plan.amount===1&&!(Number(a.damage)>0));
    const immunityAttacks=effectImmunity?[...records.values()].filter(c=>c.category==='pokemon'&&c.facts?.basic&&c.officialCardId!==r.officialCardId&&!c.abilities.length&&c.attacks.length&&c.attacks.every(a=>a.plan)&&!r.facts.weakness?.types.some(t=>c.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>c.facts.types.includes(t))).flatMap(c=>c.attacks.map((a,i)=>({c,a,i}))).filter(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<r.facts.hp&&a.cost.length>0&&a.cost.every(t=>t==='無色')):[];
    const auraReduction=m==='PASSIVE_ENERGY_TEAM_REDUCTION'&&!e.plan.type;
    const outgoingReduction=m==='PASSIVE_OPPONENT_ATTACK_REDUCTION';
    const auraTarget=auraReduction?(e.plan.requiresAnotherName?r:[...records.values()].find(c=>c.category==='pokemon'&&c.facts.basic&&c.officialCardId!==r.officialCardId&&!c.abilities.length&&c.attacks.length&&c.attacks.every(a=>a.plan)&&(!e.plan.team||c.name.startsWith(e.plan.team+'の'))&&(!e.plan.targetType||c.facts.types.includes(e.plan.targetType)))):null;
    if(auraReduction&&!auraTarget)return {blocked:'NO_AURA_REDUCTION_RECIPIENT'};
    const proofTool=outgoingReduction&&e.plan.requiresAttackerTool?[...records.values()].find(c=>c.category==='tool'&&c.mainPlan?.mechanic==='CIRCULATOR'):null;
    if(outgoingReduction&&e.plan.requiresAttackerTool&&!proofTool)return {blocked:'NO_OUTGOING_REDUCTION_TOOL'};
    const typedReduction=m==='PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION'&&e.plan.condition==='attackerTypes';
    const proofType=e.proofAttackType||e.plan.attackerTypes?.[0];
    const typedFixtures=(typedReduction||auraReduction||outgoingReduction)?[...records.values()].filter(c=>c.category==='pokemon'&&c.facts?.basic&&c.name!==r.name&&!c.abilities.length&&c.attacks.length&&c.attacks.every(a=>a.plan)&&!r.facts.weakness?.types.some(t=>c.facts.types.includes(t))&&!r.facts.resistance?.types.some(t=>c.facts.types.includes(t))&&(!typedReduction||(e.proofWrongType?!c.facts.types.some(t=>e.plan.attackerTypes.includes(t)):c.facts.types.includes(proofType)))).flatMap(c=>c.attacks.map((a,i)=>({c,a,i}))).filter(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>(auraReduction?0:e.plan.amount)&&Number(a.damage)<(auraTarget?.facts.hp||r.facts.hp)&&a.cost.length>0&&a.cost.every(t=>t==='無色')):[];
    if((typedReduction||auraReduction||outgoingReduction)&&!typedFixtures.length)return {blocked:'NO_TYPED_REDUCTION_ATTACK_FIXTURE'};
    const attacker=teraImmunity?teraProof.c:specialImmunity?statusProof.c:(typedReduction||auraReduction||outgoingReduction)?typedFixtures[0].c:effectImmunity?(proofDamageOnly?immunityAttacks[0]?.c:counterAttacker):basicEx?candidates.sort((a,b)=>String(a.officialCardId).localeCompare(String(b.officialCardId)))[0]:records.get('45152'),attackIndex=teraImmunity?teraProof.i:specialImmunity?statusProof.i:(typedReduction||auraReduction||outgoingReduction)?typedFixtures[0].i:effectImmunity?(proofDamageOnly?immunityAttacks[0]?.i:counterIndex):attacker?.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&(!basicEx||Number(a.damage)<=60&&Array.isArray(a.cost)&&a.cost.length<=2));
    if(basicEx&&(!attacker?.facts.basic||attacker.name.endsWith('ex')===Boolean(e.proofNonEx)))return {blocked:'NO_EXACT_BASIC_EX_ATTACKER'};
    if(!(attackIndex>=0))return {blocked:'NO_RETALIATION_ATTACK_FIXTURE'};
    const trigger={...attacker.attacks[attackIndex],effectIndex:attackIndex};
    const line=record=>{
      if(record.facts.basic)return [record];
      const parents=[...records.values()].filter(c=>c.category==='pokemon'&&c.name===record.facts.evolvesFrom&&c.facts.stage===record.facts.stage-1&&c.attacks.length&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan));
      // Where the proof attacker is also a legal parent, use its exact print
      // on both sides instead of asking the manifest for two competing prints.
      if(effectImmunity)parents.sort((a,b)=>Number(b.officialCardId===attacker.officialCardId)-Number(a.officialCardId===attacker.officialCardId));
      for(const parent of parents){const previous=line(parent);if(previous)return [...previous,record];}
      const fossil=record.facts.stage===1?[...records.values()].find(c=>c.category==='item'&&c.name===record.facts.evolvesFrom&&c.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'):null;
      return fossil?[fossil,record]:null;
    };
    const chain=line(r);
    if(!chain)return {blocked:'NO_RETALIATION_EVOLUTION_LINE'};
    const fossilRoot=chain[0].category==='item';
    const plain=[...records.values()].find(c=>c.category==='pokemon'&&c.facts?.basic&&!c.abilities.length&&c.attacks.length&&c.attacks.every(a=>a.plan)&&!chain.some(x=>x.name===c.name)&&c.name!==attacker.name);
    const swap=fossilRoot?[...records.values()].find(c=>c.category==='item'&&c.mainPlan?.mechanic==='SWITCH'):null;
    if(fossilRoot&&(!plain||!swap))return {blocked:'NO_FOSSIL_LEGAL_SWITCH_RESOURCE'};
    const koReturnTool=e.proofKoReturn?[...records.values()].find(c=>c.category==='tool'&&c.mainPlan?.mechanic==='TOOL_RETREAT_DISCOUNT_TWO'):null;
    if(e.proofKoReturn&&!koReturnTool)return {blocked:'NO_KO_RETURN_LEGAL_TOOL_PRINT'};
    const resources=[...chain,...(koReturnTool?[koReturnTool]:[]),...(basicEx||effectImmunity||typedReduction||auraReduction||outgoingReduction?[attacker]:[]),...(fossilRoot?[plain,swap]:[]),...(auraTarget?[auraTarget]:[]),...(proofTool?[proofTool]:[]),...(specialPayment?[specialPayment]:[])];
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed,[...new Map(resources.map(c=>[c.officialCardId,c])).values()],{catalog:[...records.values()]});
    const requirements=chain.length>1?(fossilRoot?[{side:1,zone:'active',printId:plain.officialCardId},{side:1,zone:'hand',printId:swap.officialCardId},...chain.map(c=>({side:1,zone:'hand',printId:c.officialCardId}))]:[{side:1,zone:'active',printId:chain[0].officialCardId},...chain.slice(1).map(c=>({side:1,zone:'hand',printId:c.officialCardId}))]):[];
    if(auraTarget){
      if(auraTarget.officialCardId===r.officialCardId){
        const cards=manifest.decks[1].cards,entry=cards.find(c=>String(c.referenceOfficialCardId)===String(r.officialCardId));
        if(!entry)return {blocked:'NO_AURA_PARTNER_PRINT_IN_DECK'};
        if(entry.count<2){const donor=cards.find(c=>c.count>0&&['item','supporter','goods','support'].includes(c.category));if(!donor)return {blocked:'NO_AURA_PARTNER_DECK_DONOR'};donor.count--;entry.count++;manifest.decks[1].cards=cards.filter(c=>c.count>0);}
      }
      requirements.push({side:1,zone:'bench',printId:auraTarget.officialCardId});
    }
    if(specialPayment)requirements.push({side:0,zone:'hand',printId:specialPayment.officialCardId});
    if(proofTool)requirements.push({side:0,zone:'hand',printId:proofTool.officialCardId});
    if(koReturnTool)requirements.push({side:1,zone:'hand',printId:koReturnTool.officialCardId});
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:(fossilRoot?plain:chain[0]).officialCardId,fixtureRequirements:requirements});
    if(frame.blocked)return frame;
    let game=frame.game;
    if(chain.length>1){
      const identities=Array.from(S.identities(game));let baseId=game.players[1].active.id;
      const first=port(game),end=E.getLegalActions(first.getSnapshot(),'you').actions.find(a=>a.type==='end_turn');
      if(!end||!first.dispatch('you',end).ok)return {blocked:'RETALIATION_INITIAL_END_TURN_REJECTED'};
      const pp=first;
      if(fossilRoot){
        const state=pp.getSnapshot(),fossil=state.players[1].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain[0].officialCardId);
        if(!fossil||!pp.dispatch('ai',{type:'play_item',cardId:fossil.id}).ok)return {blocked:'FOSSIL_LEGAL_ITEM_PLAY_REJECTED'};
        baseId=fossil.id;
        const entered=pp.getSnapshot(),base=entered.players[1].bench.find(c=>c.id===baseId);
        assert(base?.referenceFossilBase&&base.hp===60&&base.enteredTurn===entered.turnNumber);
        const child=entered.players[1].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain[1].officialCardId);
        if(!child)return {blocked:'NO_FOSSIL_EVOLUTION_HAND_PRINT'};
        const denied=port(entered);
        assert.equal(denied.dispatch('ai',{type:'evolve',cardId:child.id,targetInstanceId:baseId}).ok,false);
        assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(entered));
        for(const who of ['ai','you']){
          const end=E.getLegalActions(pp.getSnapshot(),who).actions.find(a=>a.type==='end_turn');
          if(!end||!pp.dispatch(who,end).ok)return {blocked:'FOSSIL_ENTRY_END_TURN_REJECTED'};
        }
      }
      for(let i=1;i<chain.length;i++){
        const state=pp.getSnapshot(),child=state.players[1].hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===chain[i].officialCardId);
        if(!child)return {blocked:'NO_RETALIATION_EVOLUTION_HAND_PRINT'};
        const action={type:'evolve',cardId:child.id,targetInstanceId:baseId};
        const early=JSON.parse(JSON.stringify(state));(fossilRoot?early.players[1].bench.find(c=>c.id===baseId):early.players[1].active).enteredTurn=early.turnNumber;
        const denied=port(early);assert.equal(denied.dispatch('ai',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(early));
        if(!pp.dispatch('ai',action).ok)return {blocked:'RETALIATION_LEGAL_EVOLUTION_REJECTED'};
        const evolved=fossilRoot?pp.getSnapshot().players[1].bench.find(c=>c.id===baseId):pp.getSnapshot().players[1].active;
        assert.equal(E.getReferenceEffectRecord(evolved).officialCardId,chain[i].officialCardId);
        assert(evolved.evolutionCards.some(c=>c.id===child.id));
        if(fossilRoot&&i===chain.length-1){
          const item=pp.getSnapshot().players[1].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===swap.officialCardId);
          if(!item||!pp.dispatch('ai',{type:'play_item',cardId:item.id,selections:{bench:[baseId]}}).ok)return {blocked:'FOSSIL_EVOLVED_SWITCH_REJECTED'};
        }
        for(const actor of (i+1<chain.length?['ai','you']:['ai'])){
          const end=E.getLegalActions(pp.getSnapshot(),actor).actions.find(a=>a.type==='end_turn');
          if(!end||!pp.dispatch(actor,end).ok)return {blocked:'RETALIATION_EVOLUTION_END_TURN_REJECTED'};
        }
      }
      game=pp.getSnapshot();
      assert.equal(game.turnPlayer,'you');
      assert.deepEqual(Array.from(S.identities(game)),identities);
      assert.equal(E.getReferenceEffectRecord(game.players[1].active).officialCardId,r.officialCardId);
    }
    if(m==='PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION'&&e.plan.condition){
      const [own,other]=game.players,defender=other.active;
      for(const c of [...own.active.energyCards])if(c.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(c),1);own.deck.push(c);}
      if(e.plan.condition==='hasEnergy'&&!defender.energyCards.length){
        const i=other.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
        if(i<0)return {blocked:'NO_CONDITIONAL_REDUCTION_ENERGY'};
        defender.energyCards.push(other.deck.splice(i,1)[0]);
      }
      if(e.plan.condition==='fullHp')assert.equal(defender.damage,0);
    }
    if(m==='PASSIVE_ACTIVE_HIT_RETALIATION'&&e.plan.mode){
      const side=game.players[1],mon=side.active;
      if(e.plan.mode==='knockout'||e.plan.mode==='coinKnockout')mon.damage=mon.hp-10;
      if(e.plan.mode==='energy'){
        const eligible=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type;
        while(mon.energyCards.filter(eligible).length<2){const zone=[side.deck,side.hand].find(z=>z.some(eligible));if(!zone)return {blocked:'NO_RETALIATION_TYPED_ENERGY'};mon.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);}
        if(mon.energyCards.some(c=>c.isSpecial))return {blocked:'RETALIATION_SPECIAL_ENERGY_CONFOUND'};
      }
    }
    if(auraReduction||outgoingReduction){
      const [own,other]=game.players;
      for(const c of [...own.active.energyCards])if(c.isSpecial)own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(c),1)[0]);
      const holder=other.active;
      if(auraReduction){
        const i=other.bench.findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===auraTarget.officialCardId);
        if(i<0)return {blocked:'NO_AURA_REDUCTION_BENCH_RECIPIENT'};
        [other.active,other.bench[i]]=[other.bench[i],holder];
      }
      if(proofTool){
        const tool=own.hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===proofTool.officialCardId);
        if(!tool||own.active.tools?.length)return {blocked:'NO_OUTGOING_REDUCTION_TOOL_FIXTURE'};
        const attached=port(game);if(!attached.dispatch('you',{type:'attach_tool',cardId:tool.id,targetInstanceId:own.active.id}).ok)return {blocked:'OUTGOING_REDUCTION_LEGAL_TOOL_ATTACH_FAILED'};
        game=attached.getSnapshot();
      }
      return {port:port(game),sourceId:frame.sourceId,kind:'attack',trigger,auraHolderId:holder.id};
    }
    if(m==='PASSIVE_ENERGY_TEAM_REDUCTION'){
      const [own,other]=game.players,mon=other.active;
      for(const c of [...own.active.energyCards])if(c.isSpecial)own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(c),1)[0]);
      if(!mon.energyCards.some(c=>!c.isSpecial&&c.energyType===e.plan.type)){
        const zone=[other.deck,other.hand].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type));
        if(!zone)return {blocked:'NO_TYPED_TEAM_REDUCTION_ENERGY'};
        mon.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type),1)[0]);
      }
      if(mon.energyCards.some(c=>c.isSpecial))return {blocked:'TEAM_REDUCTION_SPECIAL_ENERGY_CONFOUND'};
    }
    if(effectImmunity){
      const side=game.players[0],mon=side.active;
      for(const energy of [...mon.energyCards])if(energy.isSpecial)side.deck.push(mon.energyCards.splice(mon.energyCards.indexOf(energy),1)[0]);
      while(mon.energyCards.length<trigger.cost.length){const zone=[side.deck,side.hand].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial));if(!zone)return {blocked:'NO_EFFECT_IMMUNITY_ATTACK_ENERGY'};mon.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);}
      mon.energies=mon.energyCards.map(c=>c.energyType);
      if(specialPayment){
        const paymentIndex=side.hand.findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===specialPayment.officialCardId);
        if(paymentIndex<0)return {blocked:'NO_SPECIAL_IMMUNITY_PAYMENT_IN_HAND'};
        const trial=port(game),result=trial.dispatch('you',{type:'attach_energy',cardIndex:paymentIndex,target:'active'});
        if(!result.ok)return {blocked:'SPECIAL_IMMUNITY_PAYMENT_REJECTED'};
        game=trial.getSnapshot();
      }
    }
    if(basicEx){
      for(const energy of [...game.players[0].active.energyCards])if(energy.isSpecial){game.players[0].active.energyCards.splice(game.players[0].active.energyCards.indexOf(energy),1);game.players[0].deck.push(energy);}
    }
    return {port:port(game),sourceId:frame.sourceId,kind:'attack',trigger};
  }
  if(['PASSIVE_FULL_HP_SURVIVAL','PASSIVE_COIN_DAMAGE_GUARD','PASSIVE_COIN_KO_SURVIVAL'].includes(m)){
    const attacker=records.get('50359'),attackIndex=attacker?.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&(m!=='PASSIVE_FULL_HP_SURVIVAL'||Number(a.damage)>=r.facts.hp));
    if(!(attackIndex>=0))return {blocked:'NO_SURVIVAL_ATTACK_FIXTURE'};
    const trigger={...attacker.attacks[attackIndex],effectIndex:attackIndex};
    // Resolve the exact legal evolution chain, including stage-two defenders.
    const survivalLine=record=>{
      if(record.facts.basic)return [record];
      const parents=[...records.values()].filter(c=>c.category==='pokemon'&&c.name===record.facts.evolvesFrom&&c.facts.stage===record.facts.stage-1&&c.attacks.length&&c.attacks.every(a=>a.plan)&&c.abilities.every(a=>a.plan));
      for(const candidate of parents){const prefix=survivalLine(candidate);if(prefix)return [...prefix,record];}
      return null;
    };
    const chain=survivalLine(r);
    if(!chain)return {blocked:'NO_SURVIVAL_EVOLUTION_PARENT'};
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed,[...chain,attacker]);
    const deck=manifest.decks[0],water=[...records.values()].find(c=>c.mainPlan?.mechanic==='BASIC_ENERGY'&&(c.facts.basicEnergyType==='水'||c.name==='基本水エネルギー'));
    if(!water)return {blocked:'NO_SURVIVAL_WATER_ENERGY'};
    const available=deck.cards.filter(c=>c.name===water.deckName).reduce((n,c)=>n+c.count,0);
    let need=Math.max(0,trigger.cost.length-available);
    const originalNeed=need;
    for(const donor of deck.cards.filter(c=>c.category==='energy'&&c.name!==water.deckName)){
      const n=Math.min(need,donor.count);donor.count-=n;need-=n;
    }
    if(need)return {blocked:'NO_SURVIVAL_ENERGY_RESOURCES'};
    if(originalNeed){const existing=deck.cards.find(c=>c.name===water.deckName);if(existing){existing.count+=originalNeed;existing.referenceOfficialCardId=water.officialCardId;}else deck.cards.push({name:water.deckName,category:'energy',count:originalNeed,referenceOfficialCardId:water.officialCardId});}
    deck.cards=deck.cards.filter(c=>c.count>0);
    if(e.plan.energyType){
      const energy=[...records.values()].find(c=>c.mainPlan?.mechanic==='BASIC_ENERGY'&&(c.facts.basicEnergyType===e.plan.energyType||c.name==='基本'+e.plan.energyType+'エネルギー'));
      if(!energy)return {blocked:'NO_DEFENSIVE_COIN_ENERGY_PRINT'};
      const side=manifest.decks[1];
      if(!side.cards.some(c=>c.name===energy.deckName)){
        const donor=side.cards.find(c=>c.category==='energy'&&c.count>1);
        if(!donor)return {blocked:'NO_DEFENSIVE_COIN_ENERGY_DONOR'};
        donor.count--;side.cards.push({name:energy.deckName,category:'energy',count:1,referenceOfficialCardId:energy.officialCardId});
      }
    }
    const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:chain[0].officialCardId,fixtureRequirements:chain.length>1?[{side:1,zone:'active',printId:chain[0].officialCardId},...chain.slice(1).map(c=>({side:1,zone:'hand',printId:c.officialCardId}))]:[]});
    if(frame.blocked)return frame;
    let game=frame.game;const own=game.players[0];
    for(const c of [...own.active.energyCards])if(c.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(c),1);own.deck.push(c);}
    if(chain.length>1){
      const identities=Array.from(S.identities(game)),baseId=game.players[1].active.id;
      const evoPort=port(game);
      const firstEnd=E.getLegalActions(evoPort.getSnapshot(),'you').actions.find(a=>a.type==='end_turn');
      if(!firstEnd||!evoPort.dispatch('you',firstEnd).ok)return {blocked:'SURVIVAL_INITIAL_END_TURN_REJECTED'};
      for(let i=1;i<chain.length;i++){
        const state=evoPort.getSnapshot();
        const evolution=state.players[1].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain[i].officialCardId);
        if(!evolution)return {blocked:'NO_SURVIVAL_EVOLUTION_HAND_PRINT'};
        const action={type:'evolve',cardId:evolution.id,targetInstanceId:baseId};
        const illegal=structuredClone(state);illegal.players[1].active.enteredTurn=illegal.turnNumber;
        const denied=port(illegal);assert.equal(denied.dispatch('ai',action).ok,false);
        assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(illegal));
        if(!evoPort.dispatch('ai',action).ok)return {blocked:'SURVIVAL_LEGAL_EVOLUTION_REJECTED'};
        const evolved=evoPort.getSnapshot();
        assert.equal(E.getReferenceEffectRecord(evolved.players[1].active).officialCardId,chain[i].officialCardId);
        assert.equal(evolved.players[1].active.id,baseId);
        assert(evolved.players[1].active.evolutionCards.some(c=>c.id===evolution.id));
        for(const actor of (i+1<chain.length?['ai','you']:['ai'])){
          const end=E.getLegalActions(evoPort.getSnapshot(),actor).actions.find(a=>a.type==='end_turn');
          if(!end||!evoPort.dispatch(actor,end).ok)return {blocked:'SURVIVAL_EVOLUTION_END_TURN_REJECTED'};
        }
      }
      game=evoPort.getSnapshot();
      assert.equal(game.turnPlayer,'you');
      assert.deepEqual(Array.from(S.identities(game)),identities);
      assert.equal(E.getReferenceEffectRecord(game.players[1].active).officialCardId,r.officialCardId);
    }
    assert.equal(game.players[1].active.damage,0);
    if(e.plan.energyType){
      const side=game.players[1],zones=[side.deck,side.hand,side.discard];
      const zone=zones.find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.energyType));
      if(!zone)return {blocked:'NO_PHYSICAL_DEFENSIVE_COIN_ENERGY'};
      side.active.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.energyType),1)[0]);
    }
    // The coin-based survival text does not require full HP. Exercise
    // lethal damage on the already-injured real defender, without changing printed HP.
    if(m==='PASSIVE_COIN_KO_SURVIVAL')game.players[1].active.damage=game.players[1].active.hp-10;
    if(m!=='PASSIVE_FULL_HP_SURVIVAL')game.referenceRngState=0;
    return {port:port(game),sourceId:frame.sourceId,kind:'attack',trigger};
  }
  if (m === "PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION") {
    // A fixed-deck attacker hits the exact verified defender in the browser.
    const attacker = records.get("45152");
    const attackIndex = attacker.attacks.findIndex(attack => attack.plan?.mechanic === "VANILLA_DAMAGE");
    const trigger = { ...attacker.attacks[attackIndex], effectIndex: attackIndex };
    const manifest = require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed, [r]);
    const frame = S.create(E, manifest, {
      cardName: attacker.deckName, category: "pokemon", officialCardId: attacker.officialCardId,
      kind: "attack", index: attackIndex, plan: trigger.plan, cost: trigger.cost,
      locations: [{ deck: 0 }], defenderOfficialCardId: r.officialCardId,
    });
    return { port: port(frame.game), sourceId: frame.sourceId, kind: "attack", trigger };
  }
  if(m==='PASSIVE_TEAM_ATTACK_PROTECTION'&&e.plan.maxAttackerEnergy!==undefined){
    const legal=[...records.values()],max=e.plan.maxAttackerEnergy;
    const line=evolutionLines(r,legal,true).next().value;
    if(!line||line[0].mainPlan?.mechanic!=='TRAINER_FOSSIL_BASIC')return {blocked:'NO_AUTHENTIC_PROTECTION_FOSSIL_LINE'};
    const plain=legal.filter(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&!c.facts.teraBenchProtection&&c.attacks.every(a=>a.plan));
    const hit=entry=>entry.attacks.find(a=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=30&&Number(a.damage)<=60&&a.cost.length>0&&a.cost.length<=max&&a.cost.every(type=>type==='無色'));
    const attacker=plain.find(hit);
    const recipient=attacker&&plain.find(c=>c.name!==attacker.name&&c.facts.hp>Number(hit(attacker).damage)&&!c.facts.weakness?.types.some(type=>attacker.facts.types.includes(type))&&!c.facts.resistance?.types.some(type=>attacker.facts.types.includes(type)));
    if(!recipient)return {blocked:'NO_ENERGY_PROTECTION_ATTACK_WITNESS'};
    const attackIndex=attacker.attacks.indexOf(hit(attacker)),trigger={...hit(attacker),effectIndex:attackIndex};
    const manifest=require("../../tests/fixtures/control-009-extension-manifest.cjs")(fixed,[...line,attacker,recipient],{catalog:legal});
    const fixtureRequirements=line.map(c=>({side:1,zone:'hand',printId:c.officialCardId}));
    const f=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index:attackIndex,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],defenderOfficialCardId:recipient.officialCardId,fixtureRequirements});
    if(f.blocked)return f;
    const pp=port(f.game),initial=Array.from(S.identities(f.game));
    const end=actor=>pp.dispatch(actor,{type:'end_turn'}).ok;
    const card=record=>pp.getSnapshot().players[1].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===record.officialCardId);
    if(!end('you'))return {blocked:'PROTECTION_INITIAL_TURN_REJECTED'};
    const fossil=card(line[0]);
    if(!fossil||!pp.dispatch('ai',{type:'play_item',cardId:fossil.id}).ok)return {blocked:'PROTECTION_FOSSIL_PLAY_REJECTED'};
    for(const print of line.slice(1)){
      if(!end('ai')||!end('you'))return {blocked:'PROTECTION_EVOLUTION_TURN_REJECTED'};
      const child=card(print);
      if(!child||!pp.dispatch('ai',{type:'evolve',cardId:child.id,targetInstanceId:fossil.id}).ok)return {blocked:'PROTECTION_EVOLUTION_REJECTED'};
    }
    if(!end('ai'))return {blocked:'PROTECTION_FINAL_TURN_REJECTED'};
    const start=pp.getSnapshot(),own=start.players[0],attached=own.active.energyCards;
    assert.deepEqual(Array.from(S.identities(start)),initial);
    const hasBasic=c=>c.kind==='energy'&&!c.isSpecial;
    for(const c of [...attached])if(!hasBasic(c))own.deck.push(attached.splice(attached.indexOf(c),1)[0]);
    while(attached.length>max)own.deck.push(attached.pop());
    while(attached.length<max){
      const i=own.deck.findIndex(hasBasic);
      if(i<0)return {blocked:'NO_PROTECTION_THRESHOLD_ENERGY'};
      attached.push(own.deck.splice(i,1)[0]);
    }
    if(!own.deck.some(hasBasic))return {blocked:'NO_PROTECTION_UPPER_BOUND_ENERGY'};
    own.active.energies=attached.map(c=>c.energyType);
    return {port:port(start),kind:'attack',sourceId:f.sourceId,trigger,thresholdHolderId:fossil.id};
  }
  if(m==='PASSIVE_TEAM_ATTACK_PROTECTION'){
    const legal=[...records.values()],proofs=[];
    const line=evolutionLines(r,legal).next().value;
    const recipient=legal.find(c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&!c.facts.teraBenchProtection&&c.name!==r.name&&(e.plan.scope!=='rocketBasic'||c.name.startsWith('ロケット団の')));
    if(!line||!recipient)return {blocked:'NO_TEAM_PROTECTION_PRINTS'};
    for(const id of ['50876','46388']){
      const attacker=records.get(id),index=attacker?.attacks.findIndex(a=>a.plan?.scope==='opponent'||a.plan?.target==='all');
      if(!(index>=0))return {blocked:'NO_TEAM_PROTECTION_ATTACK'};
      const trigger={...attacker.attacks[index],effectIndex:index};
      const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[...line,recipient,attacker],{catalog:legal});
      const fixtureRequirements=[{side:1,zone:'active',printId:line[0].officialCardId},{side:1,zone:'bench',printId:recipient.officialCardId},...line.slice(1).map(c=>({side:1,zone:'hand',printId:c.officialCardId}))];
      const f=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],fixtureRequirements});
      if(f.blocked)return f;
      const evolved=line.length>1?evolveTeraFixture(port(f.game),line.map(c=>c.officialCardId),false,1,'active'):{port:port(f.game)};
      if(evolved.blocked)return evolved;
      proofs.push({...evolved,kind:'attack',sourceId:f.sourceId,trigger,recipient:recipient.officialCardId});
    }
    return {...proofs[0],teamProtectionProofs:proofs};
  }
  if(m==='BENCH_NON_RULE_PROTECTION'||m==='BENCH_DAMAGE_PROTECTION'&&e.plan.opponentAttackEffects){
    const proofs=[];
    for(const attacker of [records.get('47821'),records.get('46388')]){
      if(!attacker)return {blocked:'NO_BENCH_ATTACK_PROTECTION_ATTACKER'};
      const index=attacker.attacks.findIndex(a=>a.plan?.scope==='opponent'||a.plan?.target==='all');
      const trigger={...attacker.attacks[index],effectIndex:index};
      const manifest=require('../../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[attacker,r],{catalog:[...records.values()]});
      const frame=S.create(E,manifest,{cardName:attacker.deckName,category:'pokemon',officialCardId:attacker.officialCardId,kind:'attack',index,plan:trigger.plan,cost:trigger.cost,locations:[{deck:0}],fixtureRequirements:[{side:1,zone:'bench',printId:r.officialCardId}]});
      if(frame.blocked)return {blocked:frame.blocked};
      proofs.push({port:port(frame.game),kind:'attack',sourceId:frame.sourceId,trigger});
    }
    return {...proofs[0],benchProtectionProofs:proofs};
  }
  if (!e.proofTeamBoost && F10.records.some((x) => x.officialCardId === r.officialCardId)) {
    if (m === "BENCH_DAMAGE_PROTECTION") {
      const f = F10.protection(r.officialCardId);
      return {
        port: port(f.game),
        action: {
          type: "attack_turn",
          attackIndex: f.frame.row.index,
          targetIds: [f.targetId],
        },
        passiveTrigger: true,
      };
    }
    const t = F10.create(
      r.officialCardId,
      kind === "energy" ? "energy" : kind,
      idx,
    );
    return { port: t.port, sourceId: t.frame.sourceId, kind };
  }
  if (!e.proofTeamBoost && F9.records.some((x) => x.officialCardId === r.officialCardId)) {
    const t = F9.create(r.officialCardId);
    return { port: t.port, sourceId: t.frame.sourceId, kind };
  }
  if (
    legacy.some((x) => x.officialCardId === r.officialCardId) &&
    JSON.stringify(
      require("../../tests/fixtures/control-008-extension-manifest.cjs")(fixed),
    ).includes(r.officialCardId)
  ) {
    const manifest =
      require("../../tests/fixtures/control-008-extension-manifest.cjs")(fixed);
    let n = 2;
    const result = E.createReferenceValidationMatch(manifest, {
      firstDeck: manifest.decks.findIndex((d) =>
        d.cards.some((c) => c.referenceOfficialCardId === r.officialCardId),
      ),
      rng: () => {
        n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
        return n / 4294967296;
      },
    });
    assert(result.ok);
    const g = result.game;
    delete g.pendingReferenceChoice;
    g.turnNumber = 8;
    g.turnPlayer = "you";
    g.history = [];
    g.referenceRngState = 0;
    const p = g.players[0],
      o = g.players[1],
      pool = p.hand.concat(p.deck, p.prizeCards),
      source = pool.find(
        (c) => c.validationReference.officialCardId === r.officialCardId,
      );
    assert(source);
    if (!p.hand.includes(source)) {
      const zone = p.deck.includes(source) ? p.deck : p.prizeCards;
      zone[zone.indexOf(source)] = p.hand[0];
      p.hand[0] = source;
    }
    p.active.damage = 50;
    p.turnLimits = { supporterUsed: false, abilityUses: {} };
    if (!o.bench.length) {
      const i = o.deck.findIndex((c) => c.kind === "pokemon" && c.basic);
      if (i < 0) return { blocked: "NO_BENCH_FIXTURE_RESOURCE" };
      const mon = o.deck.splice(i, 1)[0];
      Object.assign(mon, {
        cardId: mon.id,
        damage: 0,
        enteredTurn: 0,
        energyCards: [],
        energies: [],
        tools: [],
      });
      o.bench.push(mon);
    }
    return { port: port(g), sourceId: source.id, kind };
  }
  let manifest = JSON.parse(JSON.stringify(fixed));
  if (!manifest.decks.some((d) => d.cards.some((c) => c.name === r.deckName)))
    manifest =
      require("../../tests/fixtures/control-009-extension-manifest.cjs")(
        fixed,
        [r],
      );
  for (const d of manifest.decks)
    for (const card of d.cards)
      if (card.name === r.deckName)
        card.referenceOfficialCardId = r.officialCardId;
  const locations = manifest.decks.flatMap((d, i) =>
    d.cards.filter((c) => c.name === r.deckName).map(() => ({ deck: i })),
  );
  if (!locations.length) return { blocked: "NO_VERIFICATION_DECK_ADAPTER" };
  const rocketTeamCount = kind === "attack"
    ? r.abilities.find(ability => ability.plan?.mechanic === "PASSIVE_ROCKET_TEAM_ATTACK_GATE")?.plan.required
    : undefined;
  if (kind === "attack" || m === "RECOVER_TYPED_DISCARD" || m === "ABILITY_ATTACH_SELF_DRAW" || m==="TRAINER_TOP_TYPED_SEARCH"||m==="MASS_ENERGY_ROUTE") {
    const cards = manifest.decks[locations[0].deck].cards;
    if (rocketTeamCount) {
      const teammate = [...records.values()].find(record =>
        record.name.startsWith("ロケット団の") && record.deckName !== r.deckName &&
        record.facts.basic && !record.abilities.length && record.attacks.every(attack => attack.plan) &&
        !cards.some(card => card.name === record.deckName));
      const remaining = rocketTeamCount - 1;
      const donor = cards.find(card => ["goods", "item", "support", "supporter"].includes(card.category)
        && card.count >= remaining);
      if (!teammate || !donor || remaining > 4) return { blocked: "NO_ROCKET_TEAM_FIXTURE_RESOURCE" };
      donor.count -= remaining;
      cards.push({ name: teammate.deckName, category: "pokemon", count: remaining,
        referenceOfficialCardId: teammate.officialCardId });
    }
    const references = E.getReferenceEffectCatalog({ includeExtensions: true });
    const needed = new Map();
    for (const type of e.cost || []) {
      if (type !== "無色") needed.set(type, (needed.get(type) || 0) + 1);
    }
    if (m === "RECOVER_TYPED_DISCARD") needed.set(e.plan.type, e.plan.amount);
    if(m==="ABILITY_ATTACH_SELF_DRAW"||m==="TRAINER_TOP_TYPED_SEARCH")needed.set(e.plan.type,m==="TRAINER_TOP_TYPED_SEARCH"?e.plan.amount:1);
    if(["ATTACK_ACCELERATE_BASIC_ENERGY","MASS_ENERGY_ROUTE"].includes(m)&&e.plan.type)needed.set(e.plan.type,(needed.get(e.plan.type)||0)+Math.min(e.plan.limit,4));
    if (m === "SCALED_ATTACK_DAMAGE" && e.plan.metric === "ownTeamEnergy")
      for (const type of [e.plan.type, e.plan.secondType].filter(Boolean))
        needed.set(type, (needed.get(type) || 0) + 1);
    const basicType = reference => reference?.mainPlan?.mechanic === "BASIC_ENERGY"
      ? reference.facts.basicEnergyType || reference.name.match(/^基本(.)エネルギー$/)?.[1]
      : null;
    const entryType = entry => basicType(records.get(
      entry.referenceOfficialCardId || references.defaultValidationReferences[entry.name]));
    for (const [type, count] of needed) {
      const available = cards.filter(card => entryType(card) === type)
        .reduce((total, card) => total + card.count, 0);
      if (available >= count) continue;
      const reference = [...records.values()].find(card => basicType(card) === type);
      const donors = cards.filter(card => card.category === "energy" && !needed.has(entryType(card)));
      if (!reference || donors.reduce((total, card) => total + card.count, 0) < count - available) continue;
      let missing = count - available;
      for (const donor of donors) {
        const moved = Math.min(missing, donor.count);
        donor.count -= moved;
        missing -= moved;
      }
      cards.push({name:reference.name, category:"energy", count:count - available,
        referenceOfficialCardId:reference.officialCardId});
    }
    manifest.decks[locations[0].deck].cards = cards.filter(card => card.count);
  }
  if(["ABILITY_SEARCH_TYPED_EVOLUTION","TRAINER_SEARCH_TERA","TRAINER_TYPED_DAMAGE_BOOST"].includes(m)){
    const deck=manifest.decks[locations[0].deck],plan=e.plan;
    const predicate=record=>record.category==="pokemon"&&(m==="TRAINER_SEARCH_TERA"?record.facts.teraBenchProtection===true:m==="ABILITY_SEARCH_TYPED_EVOLUTION"?record.facts.stage>0&&record.facts.types.includes(plan.type):record.facts.types.includes(plan.type)&&record.attacks.some(a=>a.plan?.mechanic==="VANILLA_DAMAGE"&&Number(a.damage)>0));
    const eligible=[...records.values()].filter(record=>predicate(record)&&record.officialCardId!==r.officialCardId);
    const names=new Set(eligible.map(record=>record.deckName));
    if(!deck.cards.some(card=>names.has(card.name))){
      const exact=eligible.find(record=>!deck.cards.some(card=>card.name===record.deckName));
      const donor=deck.cards.find(card=>card.category==="pokemon"&&card.count>1&&!card.referenceOfficialCardId);
      if(exact&&donor){donor.count--;deck.cards.push({name:exact.deckName,category:"pokemon",count:1,referenceOfficialCardId:exact.officialCardId});}
    }
  }
  if (m === "TRAINER_SWITCH_BOTH") {
    const {records: deckCatalog}=require("../../data/deck-building/catalog.json");
    const aceNames=new Set(deckCatalog.filter(card=>card.aceSpec).map(card=>card.source.identityName));
    if(aceNames.has(r.name)){
      const playerDeck=manifest.decks[locations[0].deck];
      const energy=playerDeck.cards.find(card=>card.category==="energy"&&card.name.startsWith("基本"));
      if(!energy)return {blocked:"NO_LEGAL_ACE_SPEC_FIXTURE_RESOURCE"};
      playerDeck.cards=playerDeck.cards.filter(card=>{
        if(!aceNames.has(card.name)||card.name===r.deckName)return true;
        energy.count+=card.count;
        return false;
      });
    }
  }
  if (m==="TRAINER_DISCARD_SPECIAL_ENERGY"||(["ATTACK_DISCARD_DEFENDER_ENERGY","ATTACK_COIN_DISCARD_DEFENDER_ENERGY"].includes(m) && e.plan.specialOnly)) {
    const opponentEntries = manifest.decks[1-locations[0].deck].cards;
    const ignition = [...records.values()].find(record => record.mainPlan?.mechanic === "IGNITION");
    if (!ignition) return {blocked:"NO_DEFENDER_ENERGY_FIXTURE_RESOURCE"};
    if (!opponentEntries.some(card => card.name === ignition.deckName)) {
      const donor = opponentEntries.find(card => card.category === "energy" && card.count > 1);
      if (!donor) return {blocked:"NO_DEFENDER_ENERGY_FIXTURE_RESOURCE"};
      donor.count--;
      opponentEntries.push({name:ignition.deckName,category:"energy",count:1,
        referenceOfficialCardId:ignition.officialCardId});
    }
  }
  if(e.plan.origin==='evolve'&&!['ABILITY_EVOLVE_MULTI_COUNTERS','ABILITY_EVOLVE_OR_KO_MILL'].includes(m)){
    const deck=manifest.decks[locations[0].deck];
    const parent=[...records.values()].find(x=>x.name===r.facts.evolvesFrom&&x.facts.stage===r.facts.stage-1&&x.attacks.every(a=>a.plan)&&x.abilities.every(a=>a.plan));
    if(!parent||e.plan.requiresTera&&!parent.facts.basic)return {blocked:'NO_EXACT_EVOLUTION_PARENT_FIXTURE'};
    if(!deck.cards.some(c=>c.name===parent.deckName)){
      const donor=deck.cards.find(c=>c.category==='pokemon'&&c.name!==r.deckName&&c.count>1);
      if(!donor)return {blocked:'NO_EVOLUTION_PARENT_DECK_SLOT'};
      donor.count--;deck.cards.push({name:parent.deckName,category:'pokemon',count:1,referenceOfficialCardId:parent.officialCardId});
    }
  }
  const fixtureRequirements=fixtureResources(manifest,locations[0].deck,r,e);
  if(fixtureRequirements.teamBoostBlocked)return {blocked:fixtureRequirements.teamBoostBlocked};
  if(fixtureRequirements.basicKoBlocked)return {blocked:fixtureRequirements.basicKoBlocked};
  if(fixtureRequirements.boardBonusBlocked)return {blocked:fixtureRequirements.boardBonusBlocked};
  if(fixtureRequirements.darkChainBlocked)return {blocked:fixtureRequirements.darkChainBlocked};
  if(fixtureRequirements.healDiscardBlocked)return {blocked:fixtureRequirements.healDiscardBlocked};
  if(fixtureRequirements.entryMoveBlocked)return {blocked:fixtureRequirements.entryMoveBlocked};
  if(fixtureRequirements.retreatEvolvedBlocked)return {blocked:fixtureRequirements.retreatEvolvedBlocked};
  const row = {
    fixtureRequirements,
    exactOpponentBench: ['ATTACK_COIN_PER_TARGET','ATTACK_NAMED_STADIUM_SPREAD'].includes(m),
    cardName: r.deckName,
    category: r.category,
    officialCardId: r.officialCardId,
    kind: kind === "attack" || kind === "ability" ? kind : "main",
    index: idx,
    effectId: e.effectId,
    plan: e.plan,
    cost: e.cost || [],
    damage: e.damage || "0",
    rocketTeamCount,
    locations,
  };
  const frame = S.create(E, manifest, row);
  if (frame.blocked) return { blocked: frame.blocked };
  if(fixtureRequirements.pairedStadiumPrint){
    const halves=frame.game.players[0].hand.filter(c=>E.getReferenceEffectRecord(c)?.officialCardId===fixtureRequirements.pairedStadiumPrint);
    const left=halves.find(c=>c.validationReference?.combinedHalf==='left');
    const right=halves.find(c=>c.validationReference?.combinedHalf==='right');
    if(!left||!right)return {blocked:'NO_REGISTERED_PAIRED_STADIUM_HALVES'};
    const replay=port(frame.game);
    const place={type:'play_stadium',cardId:left.id,selections:{stadiumPartner:[right.id]}};
    if(!replay.dispatch('you',place).ok)return {blocked:'PAIRED_STADIUM_FIXTURE_PLAY_REJECTED'};
    frame.game=replay.getSnapshot();
  }
  if(m==='ATTACK_ZONE_BENCH'&&e.plan.zone==='deck'){
    const own=frame.game.players[0],rest=own.deck,valid=c=>c.kind==='pokemon';
    const order=[rest.find(c=>valid(c)&&E.getReferenceEffectRecord(c).facts.stage>0),rest.find(c=>!valid(c)),rest.find(c=>valid(c)&&E.getReferenceEffectRecord(c).facts.basic)];
    if(order.some(c=>!c))return {blocked:'NO_WINDOW_BENCH_ORDER_RESOURCES'};
    own.deck=[...order,...rest.filter(c=>!order.includes(c))];
  }
  if(fixtureRequirements.opponentStageChain){
    for(const zone of e.plan.scope==='all'?['active','bench']:['active']){
      const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.opponentStageChain,false,1,zone);
      if(evolved.blocked)return evolved;
      frame.game=evolved.port.getSnapshot();
    }
  }
  if(fixtureRequirements.selfKnockoutSuppressorChain?.length>1){
    const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.selfKnockoutSuppressorChain,false,1);
    if(evolved.blocked)return evolved;
    frame.game=evolved.port.getSnapshot();
  }

  if(m==='STADIUM_NAMED_UPGRADE_HP'){
    let pp=port(frame.game);
    for(const side of [0,1]){
      const chain=fixtureRequirements.upgradeChains[side];
      if(chain.length>1){
        const evolved=evolveTeraFixture(pp,chain,false,side);
        if(evolved.blocked)return evolved;
        pp=evolved.port;
      }
      const named=pp.getSnapshot().players[side].bench.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain.at(-1));
      if(!named)return {blocked:'NO_UPGRADE_NAMED_FIELD_TARGET'};
    }
    const before=pp.getSnapshot(),own=before.players[0],prior=own.hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===fixtureRequirements.upgradePriorPrint);
    const upgrade=own.hand.find(c=>c.id===frame.sourceId);
    if(!prior||!upgrade||before.stadium)return {blocked:'NO_UPGRADE_PHYSICAL_STADIUM_FIXTURE'};
    const saved=JSON.stringify(before);
    assert.equal(pp.dispatch('you',{type:'play_stadium',cardId:upgrade.id}).ok,false);
    assert.equal(JSON.stringify(pp.getSnapshot()),saved);
    if(!pp.dispatch('you',{type:'play_stadium',cardId:prior.id}).ok)return {blocked:'UPGRADE_PREDECESSOR_PLAY_REJECTED'};
    frame.game=pp.getSnapshot();
    assert.equal(frame.game.stadium.id,prior.id);
    assert.equal(frame.game.turnNumber,before.turnNumber);
    assert.equal(frame.game.stadiumPlayedTurn,before.turnNumber);
  }
  if(fixtureRequirements.retreatEvolvedChain){
    const pp=port(frame.game),initial=structuredClone(pp.getSnapshot());
    const evolved=evolveTeraFixture(pp,fixtureRequirements.retreatEvolvedChain,false,1,'active');
    if(evolved.blocked)return evolved;
    frame.retreatBasicSnapshot=initial;frame.game=evolved.port.getSnapshot();
  }
  if(fixtureRequirements.megaTypeChain){
    const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.megaTypeChain,false,0,'bench');
    if(evolved.blocked)return evolved;
    frame.game=evolved.port.getSnapshot();
  }
  const boostBasePhysical={};
  if(e.proofTeamBoost){
    const proof=e.proofTeamBoost,own=frame.game.players[0];
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){
      own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);
      own.deck.push(energy);
    }
    let pp=port(frame.game);
    const fossilHolder=records.get(proof.holderChain[0])?.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC';
    const bases=(fossilHolder?own.hand:own.bench).filter(c=>E.getReferenceEffectRecord(c)?.officialCardId===proof.holderChain[0]).slice(0,proof.nonStack?2:1);
    if(bases.length!==(proof.nonStack?2:1))return {blocked:'NO_TEAM_BOOST_EVOLUTION_BASE'};
    if(fossilHolder){
      for(const base of bases){
        boostBasePhysical[base.id]=JSON.parse(JSON.stringify(base));
        if(!pp.dispatch('you',{type:'play_item',cardId:base.id}).ok)return {blocked:'TEAM_BOOST_FOSSIL_PLAY_REJECTED'};
        const entered=pp.getSnapshot(),holder=entered.players[0].bench.find(c=>c.id===base.id);
        assert(holder?.referenceFossilBase&&holder.enteredTurn===entered.turnNumber);
        const child=entered.players[0].hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===proof.holderChain[1]);
        if(!child)return {blocked:'NO_TEAM_BOOST_FOSSIL_CHILD'};
        const denied=port(entered);
        assert.equal(denied.dispatch('you',{type:'evolve',cardId:child.id,targetInstanceId:base.id}).ok,false);
        assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(entered));
      }
      for(const who of ['you','ai']){
        const end=E.getLegalActions(pp.getSnapshot(),who).actions.find(a=>a.type==='end_turn');
        if(!end||!pp.dispatch(who,end).ok)return {blocked:'TEAM_BOOST_FOSSIL_END_TURN_REJECTED'};
      }
    }
    for(const base of bases){
      if(!fossilHolder)boostBasePhysical[base.id]=JSON.parse(JSON.stringify(base));
      if(proof.holderChain.length>1){
        const evolved=evolveTeraFixture(pp,proof.holderChain,false,0,'bench',base.id);
        if(evolved.blocked)return evolved;pp=evolved.port;
      }
    }
    if(proof.attackerChain.length>1){
      const evolved=evolveTeraFixture(pp,proof.attackerChain,false,0,'active',own.active.id);
      if(evolved.blocked)return evolved;pp=evolved.port;
    }
    if(proof.defenderChain.length>1){
      const evolved=evolveTeraFixture(pp,proof.defenderChain,false,1,'active');
      if(evolved.blocked)return evolved;pp=evolved.port;
    }
    frame.game=pp.getSnapshot();
  }
  if(m==='MASS_COUNT_COIN_DAMAGE'){
    const [own,other]=frame.game.players,plan=e.plan;
    for(const mon of [own.active,other.active])for(const energy of [...mon.energyCards])if(energy.isSpecial){
      const side=mon===own.active?own:other;
      side.deck.push(mon.energyCards.splice(mon.energyCards.indexOf(energy),1)[0]);
    }
    const attach=(side,type)=>{const valid=c=>c.kind==='energy'&&!c.isSpecial&&(!type||c.energyType===type);
      const zone=[side.deck,side.hand].find(z=>z.some(valid));if(!zone)return false;
      side.active.energyCards.push(zone.splice(zone.findIndex(valid),1)[0]);return true;};
    if(plan.metric==='ownTypedEnergy'&&!attach(own,plan.type))return {blocked:'NO_TYPED_COIN_ENERGY_FIXTURE'};
    if(plan.metric==='bothActiveEnergy'&&!attach(other,null))return {blocked:'NO_OPPONENT_COIN_ENERGY_FIXTURE'};
    if(plan.metric==='ownTypedBoard'&&![own.active,...own.bench].some(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.type)))return {blocked:'NO_TYPED_COIN_BOARD_FIXTURE'};
    if(plan.metric==='opponentBench'&&!other.bench.length)return {blocked:'NO_OPPONENT_COIN_BENCH_FIXTURE'};
  }
  if(m==='ATTACK_ATTACHED_ENERGY_COINS'){
    const own=frame.game.players[0];
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){
      own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);
      own.deck.push(energy);
    }
    while(own.active.energyCards.length<2){
      const index=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(index<0)return {blocked:"NO_ATTACHED_ENERGY_COIN_FIXTURE"};
      own.active.energyCards.push(own.deck.splice(index,1)[0]);
    }
  }
  if(m==='TOOL_STATUS_ATTACK_BOOST'){
    const own=frame.game.players[0],mon=own.active;
    const attack=E.getReferenceEffectRecord(mon).attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&a.cost.every(t=>t==='無色'));
    if(!attack)return {blocked:'NO_STATUS_TOOL_ATTACK_FIXTURE'};
    for(const type of attack.cost){
      const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(i<0)return {blocked:'NO_STATUS_TOOL_PAYMENT_FIXTURE'};
      mon.energyCards.push(own.deck.splice(i,1)[0]);
    }
    mon.statusCondition=e.plan.holderStatus;
  }
  if(m==='ATTACK_NEXT_INCOMING_BOOST'){
    const [own,other]=frame.game.players,printed=E.getReferenceEffectRecord(other.active);
    if(printed.abilities.length||other.active.hp-other.active.damage<=fixtureTypeDamage(e,r,printed))return {blocked:'NO_SURVIVING_INCOMING_BOOST_FIXTURE'};
    if(!payExactFixtureAttack(own,own.active,e))return {blocked:'NO_INCOMING_BOOST_SOURCE_COST'};
    if(e.plan.side==='own'){
     const reply=positiveRetaliationReply(printed,r);
     if(!reply||!payExactFixtureAttack(other,other.active,reply))return {blocked:'NO_INCOMING_BOOST_REPLY_PAYMENT'};
    }
  }
  if(m==='ATTACK_NEXT_HIT_RETALIATION'){
    const other=frame.game.players[1],printed=E.getReferenceEffectRecord(other.active),reply=positiveRetaliationReply(printed,r);
    if(!printed.facts.basic||printed.abilities.length||!reply||printed.facts.hp-other.active.damage<=fixtureTypeDamage(e,r,printed))return {blocked:'NO_EXACT_POSITIVE_RETALIATION_FIXTURE'};
    if(!payExactFixtureAttack(other,other.active,reply))return {blocked:'NO_EXACT_POSITIVE_RETALIATION_PAYMENT'};
  }else if(m==='ATTACK_NEXT_COIN_GATE'||m==='ATTACK_BASIC_DAMAGE_PROTECTION'||m==='MASS_COIN_OUTCOME'&&e.plan.protect==='damageOnly'){
    const other=frame.game.players[1],printed=E.getReferenceEffectRecord(other.active);
    const attack=printed.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
    if(!printed.facts.basic||printed.facts.types.includes(e.plan.exceptType)||!attack)return {blocked:'NO_QUALIFYING_BASIC_ATTACKER_FIXTURE'};
    for(const type of [...attack.cost.filter(t=>t!=='無色'),...attack.cost.filter(t=>t==='無色')]){
     const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type);
     let card;
     for(const zone of [other.deck,other.hand]){
      const i=zone.findIndex(eligible);if(i>=0){card=zone.splice(i,1)[0];break;}
     }
     if(!card){const i=other.prizeCards.findIndex(eligible);if(i>=0&&other.deck.length){card=other.prizeCards[i];other.prizeCards[i]=other.deck.shift();}}
     if(!card)return {blocked:'NO_PROTECTION_ATTACK_PAYMENT'};
     other.active.energyCards.push(card);
    }
  }
  if(m==='ATTACK_ATTACH_BASIC_FROM_HAND'){
    const player=frame.game.players[0];
    const basic=card=>card.kind==='energy'&&!card.isSpecial&&['草','炎','水','雷','超','闘','悪','鋼'].includes(card.energyType);
    if(!player.hand.some(basic)){
      const index=player.deck.findIndex(basic);
      if(index<0)return {blocked:'NO_HAND_ATTACHMENT_FIXTURE_RESOURCE'};
      player.hand.push(player.deck.splice(index,1)[0]);
    }
  }
  if(m==='ABILITY_ATTACH_SELF_DRAW'){
    const own=frame.game.players[0],eligible=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type;
    if(!own.hand.some(eligible)){
      const index=own.deck.findIndex(eligible);
      if(index>=0)own.hand.push(own.deck.splice(index,1)[0]);
      else {
        const prize=own.prizeCards.findIndex(eligible);
        if(prize<0||!own.deck.length)return {blocked:'NO_TYPED_HAND_ENERGY_FIXTURE'};
        own.hand.push(own.prizeCards[prize]);own.prizeCards[prize]=own.deck.shift();
      }
    }
  }
  if(["ABILITY_SEARCH_TYPED_EVOLUTION","TRAINER_SEARCH_TERA"].includes(m)){
    const own=frame.game.players[0],plan=e.plan;
    const eligible=c=>c.kind==="pokemon"&&(m==="TRAINER_SEARCH_TERA"?E.getReferenceEffectRecord(c).facts.teraBenchProtection===true:E.getReferenceEffectRecord(c).facts.stage>0&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
    if(!own.deck.some(eligible)){
      const prize=own.prizeCards.findIndex(eligible);
      if(prize>=0&&own.deck.length){const saved=own.prizeCards[prize];own.prizeCards[prize]=own.deck.shift();own.deck.push(saved);}
      else {
        const index=own.bench.findIndex(eligible);
        if(index<0)return {blocked:"NO_EXACT_TYPED_SEARCH_RESOURCE"};
        const mon=own.bench.splice(index,1)[0];
        own.deck.push(mon);
      }
    }
  }
  if(m==='TRAINER_TEAM_DAMAGE_REDUCTION'){
    const other=frame.game.players[1],attack=E.getReferenceEffectRecord(other.active).attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
    if(!attack)return {blocked:'NO_TEAM_REDUCTION_ATTACKER'};
    for(const energy of other.deck.filter(c=>c.kind==='energy'&&!c.isSpecial))other.active.energyCards.push(other.deck.splice(other.deck.indexOf(energy),1)[0]);
    if(e.plan.type&&!E.getReferenceEffectRecord(frame.game.players[0].active).facts.types.includes(e.plan.type))return {blocked:'NO_TEAM_REDUCTION_TYPED_ACTIVE'};
  }
  if(m==="TRAINER_TYPED_DAMAGE_BOOST"){
    const own=frame.game.players[0];
    const eligible=c=>E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type)&&E.getReferenceEffectRecord(c).attacks.some(a=>a.plan?.mechanic==="VANILLA_DAMAGE"&&Number(a.damage)>0);
    if(!eligible(own.active)){
      const index=own.bench.findIndex(eligible);
      if(index<0)return {blocked:"NO_TYPED_ATTACK_BOOST_FIXTURE"};
      [own.active,own.bench[index]]=[own.bench[index],own.active];
    }
    const attack=E.getReferenceEffectRecord(own.active).attacks.find(a=>a.plan?.mechanic==="VANILLA_DAMAGE"&&Number(a.damage)>0);
    for(const type of [...attack.cost.filter(t=>t!=='無色'),...attack.cost.filter(t=>t==='無色')]){
      const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type);
      let card;
      for(const zone of [own.deck,own.hand]){
       const index=zone.findIndex(eligible);if(index>=0){card=zone.splice(index,1)[0];break;}
      }
      if(!card){const i=own.prizeCards.findIndex(eligible);if(i>=0&&own.deck.length){card=own.prizeCards[i];own.prizeCards[i]=own.deck.shift();}}
      if(!card)return {blocked:'NO_TYPED_ATTACK_PAYMENT_FIXTURE'};
      own.active.energyCards.push(card);
    }
  }
  if(kind==='attack'){
    const gate=r.abilities.find(a=>a.plan?.mechanic==='PASSIVE_CONTEXT_ATTACK_GATE')?.plan;
    if(gate?.mode==='ownHand'){
      const own=frame.game.players[0];
      while(own.hand.length<gate.required&&own.deck.length)own.hand.push(own.deck.shift());
      while(own.hand.length>gate.required)own.deck.unshift(own.hand.pop());
      if(own.hand.length!==gate.required)return {blocked:'NO_CONTEXT_ATTACK_HAND_FIXTURE'};
    }
    if(gate?.mode==='opponentExV'){
      const other=frame.game.players[1],qualifies=c=>{const name=E.getReferenceEffectRecord(c).name;return name.endsWith('ex')||/V(?:MAX|STAR)?$/.test(name);};
      if(qualifies(other.active)||!other.bench.some(qualifies))return {blocked:'NO_CONTEXT_ATTACK_BOARD_FIXTURE'};
    }
  }
  if(m==='ATTACK_OPTIONAL_ENERGY_BONUS'){
    const own=frame.game.players[0],plan=e.plan,eligible=c=>c.kind==='energy'&&(plan.anyEnergy||!c.isSpecial)&&(!plan.type||c.energyType===plan.type);
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);own.deck.push(energy);}
    if(!own.active.energyCards.some(eligible)){
      const i=own.deck.findIndex(eligible);if(i>=0)own.active.energyCards.push(own.deck.splice(i,1)[0]);
    }
    if(!own.active.energyCards.some(eligible))return {blocked:'NO_OPTIONAL_ENERGY_BONUS_FIXTURE'};
  }
  if(m==='SUPPORTER_SWITCH_EX_HEAL'){
    const active=frame.game.players[0].active;
    if(!E.getReferenceEffectRecord(active)?.name.endsWith('ex'))return {blocked:'NO_EX_SWITCH_HEAL_FIXTURE'};
    active.damage=Math.min(active.hp-10,e.plan.amount+10);
  }
  if(m==='SUPPORTER_MEGA_HEAL_RETURN_ENERGY'){
    const own=frame.game.players[0],target=own.active;
    if(!verifiedMegaRecord(E.getReferenceEffectRecord(target)))return {blocked:'NO_EXACT_MEGA_HEAL_FIXTURE'};
    target.damage=Math.min(target.hp-10,100);
    for(const c of own.deck.filter(c=>c.kind==='energy').slice(0,2)){own.deck.splice(own.deck.indexOf(c),1);target.energyCards.push(c);}
    if(!target.energyCards.length)return {blocked:'NO_MEGA_HEAL_ENERGY_FIXTURE'};
  }
  if(m==='MASS_ATTACHED_ENERGY_MOVE'){
    const plan=e.plan,[own,other]=frame.game.players,side=plan.source.startsWith('opponent')?other:own;
    const sources=plan.source==='self'?[own.active]:plan.source==='opponentActive'?[other.active]:plan.source==='ownBench'?own.bench:[side.active,...side.bench];
    const target=plan.target==='self'?[own.active,...own.bench].find(c=>c?.id===frame.sourceId):plan.target==='ownActive'?own.active:null;
    const holder=sources.find(c=>c&&c!==target);
    if(!holder)return {blocked:'NO_MOVE_SOURCE'};
    const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
    const want=Math.min(plan.count??3,3);
    while(holder.energyCards.filter(eligible).length<want){
      const index=side.deck.findIndex(eligible);
      if(index<0)break;
      holder.energyCards.push(side.deck.splice(index,1)[0]);
    }
    if(!holder.energyCards.some(eligible))return {blocked:'NO_MOVE_ENERGY_FIXTURE'};
  }
  if(m==='ATTACK_LIMITED_TYPE_ENERGY_ROUTE'){
    if(e.plan.teraTarget&&fixtureRequirements.teraChain){
      const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.teraChain);
      if(evolved.blocked)return evolved;
      frame.game=evolved.port.getSnapshot();
    }
    const own=frame.game.players[0],plan=e.plan,targets=[own.active,...own.bench].filter(c=>!plan.teraTarget||E.getReferenceEffectRecord(c).facts.teraBenchProtection===true);
    if(!targets.length)return {blocked:'NO_LIMITED_ROUTE_TARGET'};
    for(const group of plan.groups){
     const pool=own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial&&(!group.type||c.energyType===group.type));
     if((group.distinct?new Set(pool.map(c=>c.energyType)).size:pool.length)<group.limit)return {blocked:'NO_LIMITED_ROUTE_FULL_COUNT'};
     if(group.distinct&&!pool.some((c,i)=>pool.slice(i+1).some(x=>x.energyType===c.energyType)))return {blocked:'NO_DUPLICATE_TYPE_NEGATIVE'};
    }
  }
  if(m==='RUN_AWAY_DRAW'&&e.plan.noDraw){
    const own=frame.game.players[0],mon=own.active;
    if(mon.id!==frame.sourceId||!own.bench.length)return {blocked:'NO_RETURN_STACK_ACTIVE_FIXTURE'};
    for(const [key,predicate] of [['energyCards',c=>c.kind==='energy'&&!c.isSpecial&&c.energyType==='超'],['tools',c=>c.kind==='tool'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='CIRCULATOR']]){
      if(mon[key]?.some(predicate))continue;
      const zone=[own.deck,own.hand].find(z=>z.some(predicate));if(!zone)return {blocked:'NO_RETURN_STACK_PHYSICAL_ATTACHMENT'};
      mon[key]||=[];mon[key].push(zone.splice(zone.findIndex(predicate),1)[0]);
    }
    mon.energies=mon.energyCards.map(c=>c.energyType);
  }
  if(m==='MASS_ENERGY_ROUTE'&&e.plan.opponentEnergyLimit){
    const side=frame.game.players[1];
    for(const mon of [side.active,...side.bench])side.deck.push(...mon.energyCards.splice(0));
    for(const mon of [side.active,side.bench[0]]){
      const index=side.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(index<0||!mon)return {blocked:'NO_OPPONENT_ROUTE_ATTACHMENT'};
      mon.energyCards.push(side.deck.splice(index,1)[0]);
    }
  }
  if(m==='MASS_ENERGY_ROUTE'){
    if(e.plan.requiresTera&&fixtureRequirements.teraChain){
      const tera=evolveTeraFixture(port(frame.game),fixtureRequirements.teraChain);
      if(tera.blocked)return tera;
      frame.game=tera.port.getSnapshot();
    }
    const own=frame.game.players[0],plan=e.plan,eligible=c=>c.kind==='energy'&&(plan.anyEnergy||!c.isSpecial)&&(!plan.energyName||E.getReferenceEffectRecord(c)?.name===plan.energyName)&&(!plan.type||c.energyType===plan.type)&&(!plan.energyTypes||plan.energyTypes.includes(c.energyType));
    if(plan.target==='ownActive'&&own.active?.id===frame.sourceId){
      const index=own.bench.findIndex(c=>E.getReferenceEffectRecord(c)?.name.startsWith(plan.team+'の'));
      if(index<0)return {blocked:'NO_ACTIVE_TEAM_ROUTE_FIXTURE'};
      [own.active,own.bench[index]]=[own.bench[index],own.active];
    }
    const targets=(plan.target==='self'?[own.active]:plan.target==='ownActive'?[own.active]:plan.target==='bench'?own.bench:[own.active,...own.bench]).filter(c=>!plan.holderType||E.getReferenceEffectRecord(c).facts.types.includes(plan.holderType)).filter(c=>!plan.team||E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の')).filter(c=>!plan.holderTypes||plan.holderTypes.some(t=>E.getReferenceEffectRecord(c).facts.types.includes(t))).filter(c=>!plan.holderNames||plan.holderNames.includes(E.getReferenceEffectRecord(c).name)).filter(c=>!plan.holderPrism||hasPrism(E.getReferenceEffectRecord(c),plan.holderPrism)).filter(c=>!plan.holderNameContains||E.getReferenceEffectRecord(c).name.includes(plan.holderNameContains));
    if(!targets.length)return {blocked:'NO_MASS_ROUTE_TARGET'};
    if(plan.distinctEnergyTypes){
      for(const type of plan.energyTypes)while(own[plan.zone].filter(c=>eligible(c)&&c.energyType===type).length<2){
        const zone=[own.deck,own.hand,own.discard].filter(z=>z!==own[plan.zone]).find(z=>z.some(c=>eligible(c)&&c.energyType===type));
        if(!zone)break;own[plan.zone].push(zone.splice(zone.findIndex(c=>eligible(c)&&c.energyType===type),1)[0]);
      }
      if(!plan.energyTypes.every(type=>own[plan.zone].filter(c=>eligible(c)&&c.energyType===type).length>=2))return {blocked:'NO_DUAL_ROUTE_DUPLICATE_TYPE_FIXTURE'};
    }
    if(plan.requiresFieldNames&&!plan.requiresFieldNames.every(name=>[own.active,...own.bench].some(c=>E.getReferenceEffectRecord(c)?.name===name)))return {blocked:'NO_NAMED_ROUTE_FIELD_FIXTURE'};
    if(plan.requiresMegaType&&![own.active,...own.bench].some(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(plan.requiresMegaType)))return {blocked:'NO_ROUTE_MEGA_TYPE_FIXTURE'};
    if(plan.zone!=='deck')for(const zone of [own.deck,own.hand,own.discard].filter(zone=>zone!==own[plan.zone])){
     while(own[plan.zone].filter(eligible).length<(plan.requiresMegaType&&plan.repeated?2:Math.min(3,plan.limit))){
      const index=zone.findIndex(eligible);if(index<0)break;own[plan.zone].push(zone.splice(index,1)[0]);
     }
    }
    if(!own[plan.zone].some(eligible)){
     const index=own.prizeCards.findIndex(eligible);
     if(index>=0&&own.deck.length){const saved=own.prizeCards[index];own.prizeCards[index]=own.deck.shift();own[plan.zone].push(saved);}
    }
    if(!own[plan.zone].some(eligible))return {blocked:'NO_MASS_ROUTE_ENERGY'};
    if(plan.requiresMegaType&&plan.repeated&&own[plan.zone].filter(eligible).length<2)return {blocked:'NO_REPEATED_ROUTE_ENERGY'};
    if(plan.afterAttachCounters&&targets.some(c=>c.hp-c.damage<=plan.afterAttachCounters*10))return {blocked:'NO_SAFE_COUNTER_ROUTE_FIXTURE'};
    if(plan.topWindow){const cards=own.deck.filter(eligible);if(cards.length<2||own.deck.length<=plan.topWindow)return {blocked:'NO_TOP_ROUTE_FIXTURE'};for(const [card,pos] of [[cards[0],0],[cards[1],plan.topWindow]]){own.deck.splice(own.deck.indexOf(card),1);own.deck.splice(pos,0,card);}}
    if(plan.topWindow&&plan.anyEnergy){
      // Keep transient Special Energy out of the default action so the
      // end-state proof can require persistent attachments after checkup.
      for(let i=0;i<plan.topWindow;i++){
        if(own.deck[i]?.kind!=='energy'||!own.deck[i].isSpecial)continue;
        const outside=own.deck.findIndex((c,j)=>j>=plan.topWindow&&(c.kind!=='energy'||!c.isSpecial));
        if(outside<0)return {blocked:'NO_STABLE_TOP_ROUTE_WINDOW'};
        [own.deck[i],own.deck[outside]]=[own.deck[outside],own.deck[i]];
      }
      const stable=own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial);
      if(stable.length<3)return {blocked:'NO_STABLE_TOP_ROUTE_ENERGY'};
      for(const [card,pos] of [[stable[0],0],[stable[1],1],[stable[2],plan.topWindow]]){
        own.deck.splice(own.deck.indexOf(card),1);own.deck.splice(pos,0,card);
      }
    }
    if(plan.windowCount){const i=own.deck.findIndex(eligible);own.deck.unshift(own.deck.splice(i,1)[0]);}
    if(plan.oneEach&&targets.length<2)return {blocked:'NO_TWO_DISTINCT_ROUTE_TARGETS'};
    if(plan.oneEach&&own[plan.zone].filter(eligible).length<2)return {blocked:'NO_TWO_PHYSICAL_ROUTE_ENERGIES'};
    if(plan.requiresTera&&![own.active,...own.bench].some(c=>E.getReferenceEffectRecord(c).facts.teraBenchProtection===true))return {blocked:'NO_TERA_ROUTE_FIXTURE'};
    if(plan.heal)for(const target of targets)target.damage=Math.min(target.hp-10,40);
  }
  if(m==='ATTACK_APPLY_STATUS'&&e.plan.ownPrizesExact!==undefined){
    const own=frame.game.players[0],n=e.plan.ownPrizesExact;
    if(own.prizeCards.length<n)return {blocked:'NO_PRIZE_STATUS_FIXTURE'};
    own.hand.push(...own.prizeCards.splice(n));own.prizes=own.prizeCards.length;own.prizeSlots=own.prizeCards.map(c=>c.id);
  }
  if(e.plan.secondFirstTurn)frame.game.turnNumber=2;
  if(m==='TRAINER_RETURN_OPPONENT_ENERGY'){
    const other=frame.game.players[1];if(![other.active,...other.bench].some(c=>c.energyCards.length)){
      const i=other.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_RETURN_ENERGY_FIXTURE'};other.active.energyCards.push(other.deck.splice(i,1)[0]);
    }
  }
  if(m==='TRAINER_EX_ATTACK_PROTECTION'){
    const other=frame.game.players[1];other.hand.push(...other.prizeCards.splice(0,Math.max(0,other.prizeCards.length-2)));other.prizes=other.prizeCards.length;
    if(other.prizes!==2)return {blocked:'NO_EX_PROTECTION_PRIZE_FIXTURE'};
  }
  if(e.plan.previousKnockoutType){
    const g=frame.game,[own,other]=g.players,type=e.plan.previousKnockoutType;
    const eligible=c=>{const r=E.getReferenceEffectRecord(c);return r.category==='pokemon'&&(type==='rocket'?r.name.startsWith('ロケット団の'):verifiedMegaRecord(r));};
    const fallen=own.discard.find(eligible);
    if(!fallen)return {blocked:'NO_TYPED_KO_PRINT_FIXTURE'};
    // A fixture receipt covers condition selection only; the live Core KO
    // annotation must additionally be proven by the integration owner.
    g.history.push({turnNumber:g.turnNumber-1,player:other.id,type:'knockout',details:{targetPlayerId:own.id,cardId:fallen.id,referenceKnockoutInstanceId:fallen.id,referenceKnockoutPrintId:E.getReferenceEffectRecord(fallen).officialCardId}});
    if(type==='mega'&&(!verifiedMegaRecord(E.getReferenceEffectRecord(own.active))||own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).length<2))return {blocked:'NO_MEGA_ENERGY_ROUTE_FIXTURE'};
    if(type==='rocket'&&(own.deck.length+own.hand.length<6||other.deck.length+other.hand.length<3))return {blocked:'NO_TYPED_KO_RESET_DRAW_FIXTURE'};
  }
  if(e.plan.previousKnockout){
    const g=frame.game;
    if(g.turnNumber<2)return {blocked:'NO_PREVIOUS_TURN_FIXTURE'};
    g.history.push({turnNumber:g.turnNumber-1,player:g.players[1].id,type:'knockout',details:{targetPlayerId:g.players[0].id}});
  }
  if(m==='MASS_ZONE_TRANSFER'){
    const own=frame.game.players[0],plan=e.plan,eligible=c=>massTransferCandidate(c,plan);
    if(plan.requiresActiveAbility){
      const named=c=>E.getReferenceEffectRecord(c)?.abilities.some(a=>a.name===plan.requiresActiveAbility&&a.plan);
      if(!named(own.active)){
        const i=own.bench.findIndex(named);
        if(i<0)return {blocked:'NO_ACTIVE_ABILITY_SEARCH_FIXTURE'};
        [own.active,own.bench[i]]=[own.bench[i],own.active];
      }
      if(!own.bench.some(c=>c.id===frame.sourceId&&!named(c)))return {blocked:'NO_SEARCH_SOURCE_ON_BENCH'};
    }
    if(plan.onlyHandCard||plan.emptyHand){
      const moved=own.hand.filter(c=>!plan.onlyHandCard||c.id!==frame.sourceId);
      own.hand=own.hand.filter(c=>!moved.includes(c));own.deck.push(...moved);
    }
    if(plan.zone==='discard'){
      for(const zone of [own.deck,own.hand])while(own.discard.filter(eligible).length<plan.limit){
       const index=zone.findIndex(eligible);if(index<0)break;own.discard.push(zone.splice(index,1)[0]);
      }
    }
    if(!own[plan.zone].some(eligible)){
      const index=own.prizeCards.findIndex(eligible);
      if(index>=0&&own.deck.length){const saved=own.prizeCards[index];own.prizeCards[index]=own.deck.shift();own[plan.zone].push(saved);}
    }
    if(plan.namedSelfBench||r.officialCardId==='46432'&&plan.names?.includes('イッカネズミex')){
      for(const c of [...own.hand])if(eligible(c)){own.hand.splice(own.hand.indexOf(c),1);own.deck.push(c);}
      for(let i=0;i<own.prizeCards.length;i++)if(eligible(own.prizeCards[i])){
        const donor=own.deck.findIndex(c=>!eligible(c));if(donor<0)break;
        [own.prizeCards[i],own.deck[donor]]=[own.deck[donor],own.prizeCards[i]];
      }
      if(own.deck.filter(eligible).length<plan.limit||own.bench.length+plan.limit>5)return {blocked:'NO_NAMED_SELF_BENCH_MAX_FIXTURE'};
    }
    if(!own[plan.zone].some(eligible))return {blocked:'NO_MASS_TRANSFER_FIXTURE'};
    if(plan.requiresAttachedEnergy){
      const holder=[own.active,...own.bench].find(c=>c.id===frame.sourceId);
      if(!holder)return {blocked:'NO_SEARCH_ENERGY_HOLDER'};
      const zone=[own.hand,own.deck,own.discard].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial));
      if(!holder.energyCards.some(c=>!c.isSpecial)){if(!zone)return {blocked:'NO_SEARCH_ENERGY_FIXTURE'};holder.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);}
    }
    if(plan.firstOwnTurn){frame.game.turnNumber=1;own.turnLimits={};}
    if(plan.windowCount){
      const index=own.deck.findIndex(eligible),chosen=own.deck.splice(index,1)[0];
      if(plan.windowBottom)own.deck.push(chosen);else own.deck.unshift(chosen);
    }
    if(plan.discardCost&&!own.hand.some(c=>c.id!==frame.sourceId)){
      const index=own.deck.findIndex(c=>!eligible(c));if(index<0)return {blocked:'NO_DISCARD_COST_FIXTURE'};
      own.hand.push(own.deck.splice(index,1)[0]);
    }
  }
  if(m==='ATTACK_DISCARD_ENERGY_EFFECT'){
    const own=frame.game.players[0],plan=e.plan,attached=own.active.energyCards;
    for(const c of [...attached])if(c.isSpecial){attached.splice(attached.indexOf(c),1);own.deck.push(c);}
    const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
    while(attached.filter(eligible).length<plan.count){
      const i=own.deck.findIndex(eligible);if(i<0)return {blocked:'NO_ENERGY_EFFECT_FIXTURE'};
      attached.push(own.deck.splice(i,1)[0]);
    }
    if(!exactBasicAttackPayment(attached,e.cost||[]))return {blocked:'NO_ENERGY_EFFECT_PAYMENT'};
    own.active.energies=attached.map(c=>c.energyType);
  }
  if(m==='ATTACK_DISCARD_ENERGY_EFFECT'){
    const own=frame.game.players[0],plan=e.plan,attached=own.active.energyCards;
    for(const c of [...attached])if(c.isSpecial){attached.splice(attached.indexOf(c),1);own.deck.push(c);}
    const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
    while(attached.filter(eligible).length<plan.count){
      const i=own.deck.findIndex(eligible);if(i<0)return {blocked:'NO_ENERGY_EFFECT_FIXTURE'};
      attached.push(own.deck.splice(i,1)[0]);
    }
    if(!exactBasicAttackPayment(attached,e.cost||[]))return {blocked:'NO_ENERGY_EFFECT_PAYMENT'};
    own.active.energies=attached.map(c=>c.energyType);
  }
  if(m==='ATTACK_DISCARD_MULTIPLE_SELF_ENERGY'&&e.plan.type){
    const own=frame.game.players[0],plan=e.plan,attached=own.active.energyCards;
    // Typed cost verification uses real basic energies plus a deliberately
    // nonmatching energy; no fabricated energy symbols or physical cards.
    for(const c of [...attached])if(c.isSpecial){attached.splice(attached.indexOf(c),1);own.deck.push(c);}
    for(const type of e.cost.filter(t=>t!=='無色')){
      const required=e.cost.filter(t=>t===type).length;
      while(attached.filter(c=>c.energyType===type).length<required){
        const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
        if(i<0)return {blocked:'NO_TYPED_DISCARD_PAYMENT_FIXTURE'};
        attached.push(own.deck.splice(i,1)[0]);
      }
    }
    while(attached.filter(c=>c.energyType===plan.type).length<plan.count||attached.length<e.cost.length){
      const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type);
      if(i<0)return {blocked:'NO_TYPED_DISCARD_FIXTURE'};
      attached.push(own.deck.splice(i,1)[0]);
    }
    if(!attached.some(c=>c.energyType!==plan.type)){
      const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType!==plan.type);
      if(i<0)return {blocked:'NO_WRONG_TYPE_DISCARD_FIXTURE'};
      attached.push(own.deck.splice(i,1)[0]);
    }
  }
  if(m==='MASS_ENERGY_COUNT_DISCARD'){
    const own=frame.game.players[0],plan=e.plan;
    // Use real basic energies and retain all existing attack payments.
    const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
    const dest=plan.zone==='hand'?own.hand:plan.zone==='bench'?own.bench[0]?.energyCards:own.active.energyCards;
    if(!dest)return {blocked:'NO_ENERGY_COUNT_HOLDER'};
    for(const card of own.deck.filter(eligible).slice(0,Math.min(plan.limit,2))){
      own.deck.splice(own.deck.indexOf(card),1);dest.push(card);
    }
    if(!dest.some(eligible)&&dest!==own.active.energyCards){
      // Older generic attack fixtures attach every Energy to Active. Preserve
      // exact printed attack payment and relocate only surplus physical cards.
      const remaining=[...own.active.energyCards],payment=[];
      const take=predicate=>{const i=remaining.findIndex(predicate);return i<0?null:remaining.splice(i,1)[0];};
      for(const type of (e.cost||[]).filter(t=>t!=='無色')){
        const card=take(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
        if(!card)return {blocked:'NO_ENERGY_COUNT_TYPED_PAYMENT'};
        payment.push(card);
      }
      for(const type of (e.cost||[]).filter(t=>t==='無色')){
        const card=take(c=>c.kind==='energy'&&!c.isSpecial&&!eligible(c))||take(c=>c.kind==='energy'&&!c.isSpecial);
        if(!card)return {blocked:'NO_ENERGY_COUNT_COLORLESS_PAYMENT'};
        payment.push(card);
      }
      const surplus=remaining.filter(eligible).slice(0,Math.min(plan.limit,2));
      for(const card of surplus){
        own.active.energyCards.splice(own.active.energyCards.indexOf(card),1);dest.push(card);
      }
      assert(payment.every(c=>own.active.energyCards.some(x=>x.id===c.id)));
    }
    if(!dest.some(eligible))return {blocked:'NO_ENERGY_COUNT_RESOURCE'};
    // Known special energy types are checked against physical card and holder below.
    // Never silently treat an unrecognised special energy as a basic one.
  }
  if(m==='MASS_HEAL_SCOPE'){
    const [own,other]=frame.game.players,plan=e.plan;
    const targets=plan.scope==='both'?[own.active,...own.bench,other.active,...other.bench]:plan.scope==='active'?[own.active]:plan.scope==='bench'?own.bench:[own.active,...own.bench].filter(c=>E.getReferenceEffectRecord(c).facts.basic);
    const eligible=targets.filter(c=>!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
    if(!eligible.length)return {blocked:'NO_SCOPE_HEAL_FIXTURE'};
    for(const mon of eligible)mon.damage=Math.min(mon.hp-10,plan.amount==='all'?30:plan.amount+10);
  }
  if(m==='TRAINER_COIN_ENERGY'){
    const own=frame.game.players[0];
    if(!own.deck.some(c=>c.kind==='energy'&&!c.isSpecial)){
     const i=own.hand.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
     if(i<0)return {blocked:'NO_COIN_BASIC_ENERGY_FIXTURE'};
     own.deck.push(own.hand.splice(i,1)[0]);
    }
    if(!own.deck.some(c=>c.kind!=='energy')||!own.bench.length)return {blocked:'NO_COIN_ENERGY_NEGATIVE_FIXTURE'};
  }
  if(m==='TRAINER_OGERPON_SWAP'){
    const own=frame.game.players[0],mask=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.basic&&(e.plan.anyBasic||E.getReferenceEffectRecord(c)?.name.includes('オーガポン')&&E.getReferenceEffectRecord(c).name.endsWith('ex'));
    if(e.plan.pairRequired&&!own.hand.some(c=>c.id!==frame.sourceId&&E.getReferenceEffectRecord(c)?.mainPlan?.pairRequired))return {blocked:'NO_PHYSICAL_SWAP_PAIR'};
    if(!mask(own.active)||!own.discard.some(mask))return {blocked:'NO_OGERPON_SWAP_RESOURCES'};
    const index=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
    if(index<0)return {blocked:'NO_OGERPON_SWAP_ENERGY'};
    own.active.energyCards.push(own.deck.splice(index,1)[0]);own.active.damage=20;own.active.statusCondition='CONFUSED';
    own.active.referenceProtection={opponentTurn:frame.game.turnNumber+1};
    const ability=E.getReferenceEffectRecord(own.active).abilities[0];if(ability)own.turnLimits.abilityUses[own.active.id+':'+ability.effectId]=true;
  }
  if(m==='TRAINER_OPPONENT_TOP_BENCH'){
    const other=frame.game.players[1],basic=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.basic;
    const pool=other.deck.filter(basic);
    if(other.bench.length>3||pool.length<3||other.deck.length<6)return {blocked:'NO_OPPONENT_TOP_BENCH_RESOURCES'};
    for(const c of pool.slice(0,3))other.deck.splice(other.deck.indexOf(c),1);
    other.deck.unshift(...pool.slice(0,2));other.deck.push(pool[2]);
  }
  if(m==='TRAINER_TOP_TYPED_BENCH'){
    const own=frame.game.players[0],typed=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.types.includes(e.plan.type);
    if(own.bench.length>=5||own.deck.length<=e.plan.limit)return {blocked:'NO_TOP_TYPED_BENCH_SPACE'};
    const evolved=own.deck.find(c=>typed(c)&&E.getReferenceEffectRecord(c).facts.stage>0),basic=own.deck.find(c=>typed(c)&&E.getReferenceEffectRecord(c).facts.basic);
    if(!evolved||!basic)return {blocked:'NO_TOP_TYPED_BENCH_DARK_PRINTS'};
    own.deck.splice(own.deck.indexOf(evolved),1);own.deck.splice(own.deck.indexOf(basic),1);
    own.deck.unshift(evolved);own.deck.push(basic);
  }
  if(m==='TRAINER_HP_QUIZ'){
    const [own,other]=frame.game.players;
    if(!own.hand.some(c=>c.kind==='pokemon')){const i=own.deck.findIndex(c=>c.kind==='pokemon');if(i<0)return {blocked:'NO_HP_QUIZ_HAND_FIXTURE'};own.hand.push(own.deck.splice(i,1)[0]);}
    if(own.deck.length<4||other.deck.length<4)return {blocked:'NO_HP_QUIZ_DRAW_FIXTURE'};
  }
  if(m==='TRAINER_POKEMON_EXCHANGE'){
    const own=frame.game.players[0];
    while(own.hand.filter(c=>c.kind==='pokemon').length<2){const i=own.deck.findIndex(c=>c.kind==='pokemon');if(i<0)return {blocked:'NO_EXCHANGE_HAND_POKEMON'};own.hand.push(own.deck.splice(i,1)[0]);}
    if(!own.deck.some(c=>c.kind==='pokemon'))return {blocked:'NO_EXCHANGE_DECK_POKEMON'};
  }
  if(m==='TRAINER_HAND_TRIM'){
    const [own,other]=frame.game.players;
    for(const side of [own,other])while(side.hand.length<e.plan.limit+3&&side.deck.length)side.hand.push(side.deck.shift());
    if(other.hand.length<=e.plan.limit||e.plan.both&&own.hand.length-1<=e.plan.limit)return {blocked:'NO_HAND_TRIM_FIXTURE'};
  }
  if(m==='MASS_HAND_FLOW'){
    const [own,other]=frame.game.players,plan=e.plan;
    if(plan.mode==='ownPrismCount'){
      const matches=c=>hasPrism(E.getReferenceEffectRecord(c),plan.prism);
      if(!matches(own.active)||!own.bench.some(matches)||!own.bench.some(c=>!matches(c))||!matches(other.active)||own.deck.length<2)return {blocked:'NO_EXACT_OWN_PRISM_DRAW_FIXTURE'};
    }
    if(plan.mode==='opponentMegaCount'){
      const mega=c=>verifiedMegaRecord(E.getReferenceEffectRecord(c));
      const mons=[other.active,...other.bench];
      if(mons.filter(mega).length<2||!mons.some(c=>!mega(c)&&E.getReferenceEffectRecord(c).name.endsWith('ex')))return {blocked:'NO_EXACT_MEGA_COUNT_FIXTURE'};
      if(own.deck.length<2)return {blocked:'NO_MEGA_DRAW_DECK_FIXTURE'};
    }
    if(plan.mode==='optionalDiscardLimit'){
      while(own.hand.length<4&&own.deck.length)own.hand.push(own.deck.shift());
      if(own.hand.length<4||own.deck.length<5)return {blocked:'NO_OPTIONAL_DISCARD_DRAW_FIXTURE'};
    }
    if(plan.mode==='revealCount'&&!other.hand.some(c=>c.kind==='pokemon')){
     const i=other.deck.findIndex(c=>c.kind==='pokemon');if(i<0)return {blocked:'NO_REVEAL_POKEMON_FIXTURE'};other.hand.push(other.deck.splice(i,1)[0]);
    }
    if(plan.mode==='rocketLimit'){
      const rocket=c=>E.getReferenceEffectRecord(c).name.startsWith('ロケット団の');
      if(!rocket(own.active)||!own.bench.some(rocket))return {blocked:'NO_ROCKET_DRAW_TEAM_FIXTURE'};
      for(const c of own.bench.filter(c=>!rocket(c))){
        if(c.evolutionCards?.length||c.energyCards?.length||c.tools?.length)return {blocked:'ROCKET_DRAW_UNEXPECTED_STACK'};
        own.bench.splice(own.bench.indexOf(c),1);
        const raw=JSON.parse(JSON.stringify(c));
        for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'])delete raw[key];
        own.deck.push(raw);
      }
      if(!own.deck.some(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.basic&&!rocket(c)))return {blocked:'NO_ROCKET_DRAW_MIXED_TEAM_FIXTURE'};
      while(own.hand.length>=plan.amount){
        const index=own.hand.findIndex(c=>c.id!==frame.sourceId);
        if(index<0)return {blocked:'NO_ROCKET_DRAW_HAND_FIXTURE'};
        own.deck.push(own.hand.splice(index,1)[0]);
      }
    }
  }
  if(m==='MASS_HEAL_OWN'&&!e.plan.discardHealedEnergy){
    const own=frame.game.players[0],targets=(e.plan.target==='active'?[own.active]:[own.active,...own.bench]).filter(c=>!e.plan.type||E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type));
    if(!targets.length)return {blocked:'NO_MASS_HEAL_FIXTURE'};
    if(e.plan.requiresMegaType&&!own.bench.some(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(e.plan.requiresMegaType)))return {blocked:'NO_TYPED_MEGA_HEAL_FIXTURE'};
    if(e.plan.requiresAttachedType){
      const source=[own.active,...own.bench].find(c=>c.id===frame.sourceId);
      const zone=[own.deck,own.hand].find(cards=>cards.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.requiresAttachedType));
      if(!source||!zone)return {blocked:'NO_CONDITIONAL_HEAL_ENERGY_FIXTURE'};
      if(!source.energyCards.some(c=>!c.isSpecial&&c.energyType===e.plan.requiresAttachedType))source.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.requiresAttachedType),1)[0]);
    }
    for(const mon of targets)mon.damage=Math.min(mon.hp-10,e.plan.amount==='all'?70:Math.max(10,e.plan.amount+10));
  }
  if(m==='ATTACK_BLIND_HAND_CHOICE'&&e.plan.keep!==undefined){
    const other=frame.game.players[1];while(other.hand.length<e.plan.keep+2&&other.deck.length)other.hand.push(other.deck.shift());
    if(other.hand.length<=e.plan.keep)return {blocked:'NO_BLIND_HAND_KEEP_BOUNDARY'};
  }
  if(m==='ATTACK_ZONE_DISCARD_DAMAGE'){
    const own=frame.game.players[0],plan=e.plan;
    for(const energy of own.active.energyCards.filter(c=>c.isSpecial))own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1)[0]);
    if(!exactBasicAttackPayment(own.active.energyCards,e.cost||[]))return {blocked:'NO_ZONE_DISCARD_ATTACK_PAYMENT'};
    if(plan.mode==='requiredBasicHand'&&own.hand.filter(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type).length<plan.count)return {blocked:'NO_REQUIRED_BASIC_HAND_COST'};
    if(['optionalAllHand','anyHand'].includes(plan.mode)&&!own.hand.length)return {blocked:'NO_HAND_DISCARD_RESOURCE'};
    if(plan.mode==='optionalNamedSupporterDamage'&&own.hand.filter(c=>{const q=E.getReferenceEffectRecord(c);return q?.category==='supporter'&&q.name.includes(plan.nameContains);}).length<2)return {blocked:'NO_NAMED_SUPPORTER_DAMAGE_BOUNDARY'};
    if(plan.mode==='optionalEnergyBonus'&&own.hand.filter(c=>c.kind==='energy').length<plan.limit)return {blocked:'NO_OPTIONAL_ENERGY_BONUS_BOUNDARY'};
    if(plan.mode==='optionalDeckTop'&&own.deck.length<plan.limit)return {blocked:'NO_FULL_DECK_DISCARD_BOUNDARY'};
  }
  if(m==='ATTACK_GUARDED_DAMAGE'){
    const g=frame.game,[own,other]=g.players,plan=e.plan;
    for(const energy of own.active.energyCards.filter(c=>c.isSpecial))
      own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1)[0]);
    if(plan.predicate==='ownAttachedNamedEnergy'){
      const i=own.deck.findIndex(c=>c.kind==='energy'&&E.getReferenceEffectRecord(c)?.name===plan.energyName);
      if(i<0)return {blocked:'NO_NAMED_GUARD_ENERGY_FIXTURE'};
      const energy=own.deck.splice(i,1)[0],energyPlan=E.getReferenceEffectRecord(energy).mainPlan;
      own.active.energyCards.push(energy);
      own.active.energies=own.active.energyCards.filter(c=>!c.isSpecial).map(c=>c.energyType);
      own.active.energies.push(energyPlan.energyType);
    }
    if(plan.predicate==='opponentDamaged')other.active.damage=10;
    if(plan.predicate==='opponentStatus')other.active.statusCondition=plan.status;
    const resizeHand=(side,amount)=>{
      while(side.hand.length<amount&&side.deck.length)side.hand.push(side.deck.shift());
      while(side.hand.length>amount)side.deck.unshift(side.hand.pop());
      return side.hand.length===amount;
    };
    if(plan.predicate==='ownHandCount'&&!resizeHand(own,plan.threshold))return {blocked:'NO_EXACT_HAND_COUNT_FIXTURE'};
    if(plan.predicate==='handCountsEqual'&&!resizeHand(own,other.hand.length))return {blocked:'NO_EQUAL_HAND_COUNTS_FIXTURE'};
    if(plan.predicate==='opponentPrizeCounts'){
      while(other.prizes>plan.prizes[0]){other.hand.push(other.prizeCards.pop());other.prizes--;}
    }
    if(plan.predicate==='stadium'){
      const i=own.deck.findIndex(c=>c.kind==='stadium'&&E.getReferenceEffectRecord(c).mainPlan?.mechanic==='JAMMING');
      if(i<0)return {blocked:'NO_GUARD_STADIUM_FIXTURE'};
      g.stadium=own.deck.splice(i,1)[0];g.stadiumOwner=own.id;
    }
  }
  if(m==='MASS_BOARD_BONUS'){
    // The legacy attack scenario attaches every unreserved Energy to the source.
    // For zone/count predicates retain only exact attack payment, not the entire
    // deck's Energy stock. Physical leftovers remain in the owner's deck.
    if(['discardBasicThreshold','equalActiveEnergy','moreActiveEnergy'].includes(e.plan.predicate)){
      const own=frame.game.players[0],attached=own.active.energyCards,keep=[];
      for(const type of [...e.cost.filter(t=>t!=='無色'),...e.cost.filter(t=>t==='無色')]){
        const i=attached.findIndex(c=>!c.isSpecial&&!keep.includes(c)&&(type==='無色'||c.energyType===type));
        if(i<0)return {blocked:'NO_EXACT_BOARD_BONUS_ATTACK_PAYMENT'};
        keep.push(attached[i]);
      }
      for(const c of [...attached])if(!keep.includes(c))own.deck.push(attached.splice(attached.indexOf(c),1)[0]);
      own.active.energies=keep.map(c=>c.energyType);
    }
    if(e.plan.predicate==='ownBenchTera'&&fixtureRequirements.teraChain){
      const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.teraChain);
      if(evolved.blocked)return evolved;
      frame.game=evolved.port.getSnapshot();
    }
    for(const chain of fixtureRequirements.namedBenchChains||[]){
      const evolved=evolveTeraFixture(port(frame.game),chain,false);
      if(evolved.blocked)return evolved;
      frame.game=evolved.port.getSnapshot();
    }
    const g=frame.game,[own,other]=g.players,plan=e.plan;
    // Only the special-energy predicate keeps a real attached special energy.
    for(const card of [...own.active.energyCards])if(card.isSpecial&&plan.predicate!=='ownSpecialEnergy'){
      own.active.energyCards.splice(own.active.energyCards.indexOf(card),1);own.deck.push(card);
    }
    if(plan.predicate==='ownSpecialEnergy'&&!own.active.energyCards.some(c=>c.isSpecial))return {blocked:'NO_SPECIAL_ENERGY_PREDICATE_FIXTURE'};
    if(plan.predicate==='becameActive'){
      if(!own.bench.length)return {blocked:'NO_BENCH_TO_ACTIVE_FIXTURE'};
      const source=own.active;
      [own.active,own.bench[0]]=[own.bench[0],source];
      const swap=c=>c.cardType==='ITEM'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='SWITCH';
      if(!own.hand.some(swap)){
        const i=own.deck.findIndex(swap);
        if(i<0)return {blocked:'NO_BENCH_TO_ACTIVE_SWITCH_ITEM'};
        own.hand.push(own.deck.splice(i,1)[0]);
      }
      const item=own.hand.find(swap);
      const replay=port(g);
      const moved=replay.dispatch('you',{type:'play_item',cardId:item.id,selections:{bench:[source.id]}});
      if(!moved.ok)return {blocked:'BENCH_TO_ACTIVE_SWITCH_REJECTED'};
      frame.game=replay.getSnapshot();
    }
    if(plan.predicate==='healedThisTurn'){
      const heal=c=>c.cardType==='ITEM'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='HEAL_DAMAGE';
      if(!own.hand.some(heal)){
        const i=own.deck.findIndex(heal);
        if(i<0)return {blocked:'NO_SELF_HEAL_ITEM_FIXTURE'};
        own.hand.push(own.deck.splice(i,1)[0]);
      }
      own.active.damage=10;
      const replay=port(g),item=own.hand.find(heal);
      if(!replay.dispatch('you',{type:'play_item',cardId:item.id,selections:{cards:[own.active.id]}}).ok)
        return {blocked:'SELF_HEAL_ITEM_REJECTED'};
      frame.game=replay.getSnapshot();
    }
    if(plan.predicate==='stadiumPresent'){
      const i=own.deck.findIndex(c=>c.kind==='stadium'&&E.getReferenceEffectRecord(c).mainPlan?.mechanic==='JAMMING');
      if(i<0)return {blocked:'NO_STADIUM_PREDICATE_FIXTURE'};
      g.stadium=own.deck.splice(i,1)[0];g.stadiumOwner=own.id;
    }
    if(plan.predicate==='playedSupporter'){
      const c=own.hand.find(c=>{const r=E.getReferenceEffectRecord(c);return boardSupporterMatches(r,plan);});
      if(!c)return {blocked:'NO_MATCHING_SUPPORTER_FIXTURE'};
      const trainer=E.getReferenceEffectRecord(c).mainPlan;
      if(trainer.mode==='revealCount'&&!other.hand.some(c=>c.kind==='pokemon')){
        const index=other.deck.findIndex(c=>c.kind==='pokemon');
        if(index<0)return {blocked:'NO_OPPONENT_HAND_POKEMON_FIXTURE'};
        other.hand.push(other.deck.splice(index,1)[0]);
      }

      const replay=port(g);
      const option=plan.supporterPrism?
        E.getLegalActions(replay.getSnapshot(),'you').actions.find(a=>a.type==='play_supporter'&&a.cardId===c.id):
        replay.getHandOptions('you',c.id).find(o=>o.action?.type==='play_supporter'&&o.ok)?.action;
      if(!option||!replay.dispatch('you',option).ok)return {blocked:'SUPPORTER_FIXTURE_REJECTED'};
      frame.game=replay.getSnapshot();
    }
    if(plan.predicate==='ownCounterThreshold'){
      if(own.active.hp<=plan.threshold*10)return {blocked:'NO_COUNTER_THRESHOLD_HP'};
      own.active.damage=plan.threshold*10;
    }
    if(plan.predicate==='previousOwnNamedAttack'){
      const attack=E.getReferenceEffectRecord(own.active).attacks.find(a=>a.name===plan.name);
      if(!attack?.plan)return {blocked:'NO_PRIOR_NAMED_ATTACK'};
      const prior=structuredClone(g);prior.turnNumber-=2;
      const replay=port(prior);
      const option=replay.getPokemonActions('you',own.active.id).find(o=>o.referenceEffect?.effectId===attack.effectId||o.action?.type==='attack_turn'&&o.label===attack.name);
      if(!option?.action||!replay.dispatch('you',option.action).ok)return {blocked:'PRIOR_NAMED_ATTACK_REJECTED'};
      const marker=replay.getSnapshot().history.findLast(e=>e.type==='attack'&&e.details?.attackerInstanceId===own.active.id);
      if(!marker)return {blocked:'PRIOR_NAMED_ATTACK_HISTORY_MISSING'};
      if(plan.requiresPreviousOwnNamedAttack){
        const opponentTurn=replay.getSnapshot();
        if(opponentTurn.turnPlayer!=='ai'||opponentTurn.pendingReferenceChoice||opponentTurn.pendingPrizeSelection||
           !replay.dispatch('ai',{type:'end_turn'}).ok)return {blocked:'PREREQUISITE_ATTACK_TURN_DID_NOT_FINISH'};
        frame.game=replay.getSnapshot();
        assert.equal(frame.game.turnNumber,g.turnNumber);
        assert.deepEqual(Array.from(S.identities(frame.game)),Array.from(S.identities(prior)));
      } else g.history.push(marker);
    }
    if(plan.predicate==='ownBenchNamedEnergy'){
      const eligible=c=>c.kind==='energy'&&E.getReferenceEffectRecord(c)?.name===plan.name;
      const zone=[own.deck,own.hand,own.discard].find(cards=>cards.some(eligible));
      if(!zone)return {blocked:'NO_BENCH_NAMED_ENERGY_FIXTURE'};
      const energy=zone.find(eligible),type=E.getReferenceEffectRecord(energy).mainPlan?.energyType;
      const holder=own.bench.find(c=>(!type||E.getReferenceEffectRecord(c).facts.types.includes(type))&&!c.energyCards.length);
      if(!holder)return {blocked:'NO_BENCH_NAMED_ENERGY_HOLDER'};
      holder.energyCards.push(zone.splice(zone.indexOf(energy),1)[0]);
      if(type)holder.energies=[type];
    }
    if(plan.predicate==='ownNamedEnergy'){
      const eligible=c=>c.kind==='energy'&&E.getReferenceEffectRecord(c)?.name===plan.name;
      const zone=[own.deck,own.hand,own.discard].find(cards=>cards.some(eligible));
      if(!zone)return {blocked:'NO_NAMED_ENERGY_PREDICATE_FIXTURE'};
      own.active.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
    }
    if(plan.predicate==='ownHandEmpty')own.deck.push(...own.hand.splice(0));
    if(plan.predicate==='ownDeckAtMost')own.discard.push(...own.deck.splice(plan.threshold));
    if(plan.predicate==='ownPrizesExact'||plan.predicate==='opponentPrizesExact'){
      const side=plan.predicate==='ownPrizesExact'?own:other;
      while(side.prizes>plan.threshold){side.prizes--;side.hand.push(side.prizeCards.pop());}
    }
    if(plan.predicate==='ownFieldEnergyThreshold'){
      if(!own.bench.length||e.cost.length>=plan.threshold)return {blocked:'NO_UNTYPED_THRESHOLD_BOUNDARY_FIXTURE'};
      if(!payExactFixtureAttack(own,own.active,e))return {blocked:'NO_UNTYPED_THRESHOLD_PAYMENT'};
      for(const mon of own.bench){own.deck.push(...mon.energyCards.splice(0));mon.energies=[];}
      const holder=own.bench[0],eligible=c=>c.kind==='energy'&&!c.isSpecial;
      while(own.active.energyCards.length+holder.energyCards.length<plan.threshold){
        const zone=[own.deck,own.hand,own.discard].find(z=>z.some(eligible));
        if(!zone)return {blocked:'NO_UNTYPED_THRESHOLD_EXTRA_ENERGY'};
        holder.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
      }
      holder.energies=holder.energyCards.map(c=>c.energyType);
    }
    if(['ownFieldTypedThreshold','ownActiveTypedThreshold','discardBasicThreshold'].includes(plan.predicate)){
      const eligible=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type;
      const holders=plan.predicate==='ownFieldTypedThreshold'?[own.active,...own.bench]:[own.active];
      const count=()=>plan.predicate==='discardBasicThreshold'?own.discard.filter(eligible).length:holders.reduce((n,c)=>n+c.energyCards.filter(eligible).length,0);
      const target=plan.predicate==='discardBasicThreshold'?own.discard:(plan.predicate==='ownFieldTypedThreshold'&&own.bench.length?own.bench[0]:own.active).energyCards;
      while(count()<plan.threshold){
        const zone=[own.deck,own.hand].find(z=>z.some(eligible));
        if(!zone)return {blocked:'NO_TYPED_THRESHOLD_RESOURCE'};
        target.push(zone.splice(zone.findIndex(eligible),1)[0]);
      }
    }
    if(plan.predicate==='discardAbilityThreshold'){
      const eligible=c=>c.kind==='pokemon'&&registeredDiscardAbility(E.getReferenceEffectRecord(c),plan.name);
      if(own.discard.filter(eligible).length!==plan.threshold)return {blocked:'NO_EXACT_DISCARD_ABILITY_THRESHOLD_RESOURCE'};
      if(!own.discard.some(c=>c.kind==='pokemon'&&!eligible(c)))return {blocked:'NO_DISCARD_ABILITY_NEGATIVE_CONTROL'};
    }
    if(plan.predicate==='discardNamed'&&!own.discard.some(c=>E.getReferenceEffectRecord(c)?.name===plan.name))return {blocked:'NO_NAMED_DISCARD_RESOURCE'};
    if(plan.predicate==='ownBenchNamedDamaged'){
      const matches=own.bench.filter(c=>E.getReferenceEffectRecord(c).name===plan.name);
      if(!matches.length||matches.every(c=>c.hp<=10))return {blocked:'NO_NAMED_DAMAGED_BENCH'};
      for(const c of matches)c.damage=Math.min(10,c.hp-10);
    }
    if(plan.predicate==='opponentFieldType'&&![other.active,...other.bench].some(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.type)))return {blocked:'NO_OPPONENT_FIELD_TYPE_FIXTURE'};
    if(plan.predicate==='ownRemainingHp'){
      if(own.active.hp<=plan.threshold)return {blocked:'NO_HP_THRESHOLD_NEGATIVE_FIXTURE'};
      own.active.damage=own.active.hp-plan.threshold;
    }
    if(['equalActiveEnergy','moreActiveEnergy'].includes(plan.predicate)){
      if(plan.predicate==='equalActiveEnergy'){
        const paid=exactBasicAttackPayment(own.active.energyCards,e.cost||[]);
        if(!paid)return {blocked:'NO_EQUAL_ENERGY_EXACT_PAYMENT'};
        const ids=new Set(paid.map(c=>c.id));
        for(const c of [...own.active.energyCards])if(!ids.has(c.id))own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(c),1)[0]);
        own.active.energies=own.active.energyCards.map(c=>c.energyType);
      }
      for(const c of other.active.energyCards.splice(0))other.deck.push(c);
      const target=own.active.energyCards.length-(plan.predicate==='moreActiveEnergy'?1:0);
      if(target<0)return {blocked:'NO_OWN_ENERGY_FIXTURE'};
      const eligible=c=>c.kind==='energy'&&!c.isSpecial;
      while(other.active.energyCards.length<target){
        const zone=[other.deck,other.hand].find(z=>z.some(eligible));
        if(zone){other.active.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);continue;}
        const i=other.prizeCards.findIndex(eligible);
        if(i<0||!other.deck.length)return {blocked:'NO_COMPARISON_ENERGY_FIXTURE'};
        other.active.energyCards.push(other.prizeCards[i]);other.prizeCards[i]=other.deck.shift();
      }
      other.active.energies=other.active.energyCards.map(c=>c.energyType);
    }
    if(plan.predicate==='allDamagedBench')for(const mon of own.bench)mon.damage=Math.min(10,mon.hp-10);
    if((plan.predicate==='ownStadium'||plan.predicate==='stadiumContains')&&!fixtureRequirements.pairedStadiumPrint){
      const valid=c=>c.kind==='stadium'&&(plan.predicate==='ownStadium'||E.getReferenceEffectRecord(c)?.name.includes(plan.name));
      const zone=[own.deck,own.hand,own.discard].find(z=>z.some(valid));
      if(!zone)return {blocked:'NO_STADIUM_PREDICATE_FIXTURE'};
      g.stadium=zone.splice(zone.findIndex(valid),1)[0];g.stadiumOwner=own.id;
    }
  }
  if(m==='MASS_CONTEXT_BONUS'){
    const own=frame.game.players[0],other=frame.game.players[1],plan=e.plan;
    if(plan.predicate==='opponentStatus')other.active.statusCondition=plan.statuses[0];
    if(plan.predicate==='ownStatus')own.active.statusCondition=plan.statuses[0];
    if(plan.predicate==='equalHand'){while(own.hand.length>other.hand.length)own.deck.push(own.hand.pop());while(other.hand.length>own.hand.length)other.deck.push(other.hand.pop());}
    if(plan.predicate==='opponentBench'){
      for(let i=other.deck.length-1;i>=0&&other.bench.length<plan.threshold;i--){
       const mon=other.deck[i];if(mon.kind==='pokemon'&&E.getReferenceEffectRecord(mon).facts.basic){other.deck.splice(i,1);other.bench.push({...mon,cardId:mon.id,damage:0,enteredTurn:0,energies:[],energyCards:[],tools:[]});}
      }
      if(other.bench.length<plan.threshold)return {blocked:'NO_BENCH_THRESHOLD_FIXTURE'};
    }
    if(plan.predicate==='ownTypedBench'&&!own.bench.some(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.type)&&(plan.stage===null||E.getReferenceEffectRecord(c).facts.stage===plan.stage)))return {blocked:'NO_TYPED_BENCH_FIXTURE'};
    for(const card of [...own.active.energyCards])if(card.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(card),1);own.deck.push(card);}
  }
  if(m==='ABILITY_TYPED_COST_DRAW_LIMIT'){
    const own=frame.game.players[0],plan=e.plan,source=[own.active,...own.bench].find(c=>c?.id===frame.sourceId);
    const valid=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type;
    const target=plan.zone==='attached'?source?.energyCards:own.hand;
    if(!target)return {blocked:'NO_TYPED_DRAW_HOLDER'};
    if(!target.some(valid)){
      for(const zone of [own.hand,own.deck]){
        const i=zone.findIndex(valid);if(i>=0){target.push(zone.splice(i,1)[0]);break;}
      }
    }
    if(!target.some(valid))return {blocked:'NO_TYPED_DRAW_ENERGY'};
    const keep=plan.zone==='hand'?target.find(valid):null;
    while(own.hand.length>=plan.limit){
      const i=own.hand.findIndex(c=>c!==keep);if(i<0)break;own.deck.push(own.hand.splice(i,1)[0]);
    }
  }
  if(m==='SUPPORTER_NON_RULE_DISCARD_DRAW'){
    const own=frame.game.players[0],valid=c=>c.kind==='pokemon'&&!E.getReferenceEffectRecord(c).facts.rulePokemon;
    if(!own.hand.some(valid)){const i=own.deck.findIndex(valid);if(i>=0)own.hand.push(own.deck.splice(i,1)[0]);}
    if(!own.hand.some(valid))return {blocked:'NO_NON_RULE_DRAW_COST_FIXTURE'};
  }
  if(m==='ABILITY_HAND_COST_EFFECT'){
    const own=frame.game.players[0],valid=c=>e.plan.type?c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type:E.getReferenceEffectRecord(c)?.name===e.plan.costName;
    if(!own.hand.some(valid)){const i=own.deck.findIndex(valid);if(i>=0)own.hand.push(own.deck.splice(i,1)[0]);}
    if(!own.hand.some(valid))return {blocked:'NO_HAND_ABILITY_COST'};
  }
  if(m==='ABILITY_TYPED_COST_COUNTER'){
    const own=frame.game.players[0],valid=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type;
    if(!own.hand.some(valid)){const i=own.deck.findIndex(valid);if(i>=0)own.hand.push(own.deck.splice(i,1)[0]);}
    if(!own.hand.some(valid))return {blocked:'NO_TYPED_COUNTER_COST'};
  }
  if(m==='MASS_HAND_ACQUISITION'){
    const own=frame.game.players[0];
    if(!own.deck.length||e.plan.benchLimitSearch&&!own.bench.length)return {blocked:'NO_HAND_ACQUISITION_FIXTURE'};
    const specials=own.active.energyCards.filter(c=>c.isSpecial);
    own.active.energyCards=own.active.energyCards.filter(c=>!c.isSpecial);own.deck.push(...specials);
  }
  if(m==='MASS_COUNTER_GRAMMAR'){
    const plan=e.plan,other=frame.game.players[1],own=frame.game.players[0];
    if(plan.mode==='multiply'){other.active.damage=10;if(other.bench.length)other.bench[0].damage=20;}
    if(plan.mode==='hand'&&!own.hand.length&&own.deck.length)own.hand.push(own.deck.shift());
    if(plan.mode==='remaining'){
      const pool=plan.scope==='active'?[other.active]:plan.scope==='bench'?other.bench:[other.active,...other.bench];
      if(!pool.some(c=>c.hp>plan.remaining))return {blocked:'NO_REMAINING_HP_POSITIVE_FIXTURE'};
      for(const c of pool)c.damage=0;
    }
  }
  if(m==='MASS_PLACE_COUNTERS'&&e.plan.predicate==='opponentActiveStatus'){
    const other=frame.game.players[1];
    other.active.statusCondition='CONFUSED';delete other.active.statusConditionInfo;delete other.active.referenceExtraStatuses;delete other.active.referencePoisonCounters;
  }
  if(m==='MASS_PLACE_COUNTERS'&&e.plan.target==='damagedOpponent'){
    const other=frame.game.players[1];other.active.damage=10;
    for(const mon of other.bench)mon.damage=0;
  }
  if(m==='INSPECTED_OPPONENT_HAND_TRANSFER'){
    const other=frame.game.players[1],plan=e.plan,eligible=c=>inspectedRecordMatches(E.getReferenceEffectRecord(c),plan);
    if(!other.hand.some(eligible)){const i=other.deck.findIndex(eligible);if(i>=0)other.hand.push(other.deck.splice(i,1)[0]);}
    if(!other.hand.some(eligible))return {blocked:'NO_INSPECTED_HAND_POSITIVE_FIXTURE'};
  }
  if(m==='ABILITY_DISCARD_DRAW'){
    const own=frame.game.players[0];
    if(e.plan.bottom){while(own.hand.length>e.plan.limit)own.deck.unshift(own.hand.pop());}
    while(own.hand.length<e.plan.cost&&own.deck.length>(e.plan.amount||0))own.hand.push(own.deck.shift());
    if(own.hand.length<e.plan.cost||!own.deck.length)return {blocked:'NO_ABILITY_COST_FIXTURE'};
  }
  if(m==='COIN_SEARCH_POKEMON'&&kind==='ability'){
    frame.game.referenceRngState=0;
    const own=frame.game.players[0];
    if(!own.deck.some(c=>c.kind==='pokemon')||!own.deck.some(c=>c.kind!=='pokemon'))return {blocked:'NO_COIN_POKEMON_SEARCH_FIXTURE'};
  }
  if(m==='SUPPORTER_ORDERED_BOTTOM_DRAW'){
    const own=frame.game.players[0];
    while(own.hand.filter(c=>c.id!==frame.sourceId).length<e.plan.count){
      const donor=own.deck.shift();if(!donor)return {blocked:'NO_BOTTOM_COST_FIXTURE'};own.hand.push(donor);
    }
    if(own.deck.length<e.plan.draw)return {blocked:'NO_BOTTOM_DRAW_FIXTURE'};
  }
  if(m==='SUPPORTER_DISCARD_ONE_DRAW_TO_SIX'){
    const player=frame.game.players[0];
    if(!player.hand.some(card=>card.id!==frame.sourceId)){
      const donor=player.deck.shift();
      if(!donor)return {blocked:'NO_HAND_DISCARD_FIXTURE_RESOURCE'};
      player.hand.push(donor);
    }
  }
  if (["TRAINER_TOP_TYPED_SEARCH","TRAINER_TOP_POKEMON_TRAINER"].includes(m)){
    const own=frame.game.players[0],plan=e.plan;
    const category=c=>m==="TRAINER_TOP_TYPED_SEARCH"?(c.kind==="pokemon"&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type)?"pokemon":c.kind==="energy"&&!c.isSpecial&&c.energyType===plan.type?"energy":null):c.kind==="pokemon"?"pokemon":["item","supporter","tool","stadium"].includes(E.getReferenceEffectRecord(c)?.category)?"trainer":null;
    const eligible=own.deck.filter(category);
    if(!eligible.length)return {blocked:"NO_TOP_SEARCH_FIXTURE"};
    const selected=m==="TRAINER_TOP_POKEMON_TRAINER"?[eligible.find(c=>category(c)==="pokemon"),eligible.find(c=>category(c)==="trainer")].filter(Boolean):eligible.slice(0,plan.amount);
    own.deck=[...selected,...own.deck.filter(c=>!selected.includes(c))];
  }
  if(m==='TRAINER_RETURN_OWN_STACK'){
    const own=frame.game.players[0],target=own.bench.find(c=>{const r=E.getReferenceEffectRecord(c);return r.facts.basic&&!r.abilities.length&&(!e.plan.type||r.facts.types.includes(e.plan.type));});
    if(!target)return {blocked:'NO_RETURN_STACK_BENCH_FIXTURE'};
    if(!target.energyCards.length){const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_RETURN_STACK_ENERGY_FIXTURE'};target.energyCards.push(own.deck.splice(i,1)[0]);}
    if(!target.tools.length){const i=own.deck.findIndex(c=>c.kind==='tool'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='CIRCULATOR');if(i<0)return {blocked:'NO_RETURN_STACK_TOOL_FIXTURE'};target.tools.push(own.deck.splice(i,1)[0]);}
    if(target.energyCards.some(c=>c.isSpecial)||target.tools.some(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic!=='CIRCULATOR'))return {blocked:'UNEXPECTED_RETURN_STACK_ATTACHMENT'};
    target.energies=Array.from(target.energyCards,c=>c.energyType);
    target.damage=Math.min(20,target.hp-10);
  }
  if(m==='TRAINER_SCOPED_ATTACK_BOOST'){
    const g=frame.game,[own,other]=g.players,q=e.plan,r=E.getReferenceEffectRecord(own.active);
    if(q.scope==='nonRule'&&r.facts.rulePokemon||q.scope==='mega'&&!verifiedMegaRecord(r))return {blocked:'NO_SCOPED_BOOST_ATTACKER'};
    const attack=scopedBoostAttack(r,q.scope);
    if(!attack)return {blocked:'NO_SCOPED_BOOST_PRINTED_ATTACK'};
    const required=[...attack.cost.filter(t=>t!=='無色'),...attack.cost.filter(t=>t==='無色')];
    for(const en of [...own.active.energyCards])own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(en),1)[0]);
    for(const type of required){
      const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type);
      let zone=[own.deck,own.hand,own.discard].find(z=>z.some(eligible));
      if(!zone){const i=own.prizeCards.findIndex(eligible);if(i<0||!own.deck.length)return {blocked:'NO_SCOPED_BOOST_COST_ENERGY'};const en=own.prizeCards[i];own.prizeCards[i]=own.deck.shift();own.active.energyCards.push(en);}
      else own.active.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
    }
    own.active.energies=Array.from(own.active.energyCards,c=>c.energyType);
    if(q.onlyHandCard){const extras=own.hand.filter(c=>c.id!==frame.sourceId);own.hand=own.hand.filter(c=>c.id===frame.sourceId);own.deck.push(...extras);}
    if(q.unit){while(other.prizes>4&&other.prizeCards.length){other.hand.push(other.prizeCards.pop());other.prizes--;}}
  }
  if(m==='TRAINER_HEAL_DISCARD_ENERGY'){
    const own=frame.game.players[0];own.active.damage=Math.min(70,own.active.hp-10);
    if(!own.active.energyCards.length){const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_HEAL_ENERGY_FIXTURE'};own.active.energyCards.push(own.deck.splice(i,1)[0]);}
    if(own.bench.length)own.bench[0].damage=Math.min(30,own.bench[0].hp-10);
  }
  if(m==='TRAINER_SWITCH_MOVE_ENERGY'){
    const own=frame.game.players[0];
    if(!own.bench.length)return {blocked:'NO_SWITCH_ENERGY_BENCH_FIXTURE'};
    while(own.active.energyCards.length<2){const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_SWITCH_ENERGY_FIXTURE'};own.active.energyCards.push(own.deck.splice(i,1)[0]);}
  }
  if(m==='TRAINER_DRAW_RETURN_SELF'){
    const g=frame.game,own=g.players[0],q=e.plan,match=c=>{const r=E.getReferenceEffectRecord(c);return r?.category==='stadium'&&(q.stadiumName?r.name===q.stadiumName:r.name.includes(q.stadiumContains));};
    if(g.stadium&&!match(g.stadium)){g.players.find(p=>p.id===g.stadiumOwner).discard.push(g.stadium);g.stadium=null;g.stadiumOwner=null;}
    if(!g.stadium){const zone=[own.deck,own.hand,own.discard,own.prizeCards].find(z=>z.some(match));if(!zone)return {blocked:'NO_DRAW_RETURN_STADIUM_FIXTURE'};g.stadium=zone.splice(zone.findIndex(match),1)[0];g.stadiumOwner=own.id;
      if(zone===own.prizeCards){if(!own.deck.length)return {blocked:'NO_STADIUM_PRIZE_REPLACEMENT'};own.prizeCards.push(own.deck.shift());}
      g.stadiumPlayedTurn=g.turnNumber-1;g.stadiumPlayedBy=own.id;
    }
    if(!match(g.stadium)||own.deck.length<2)return {blocked:'NO_DRAW_RETURN_CONDITION_FIXTURE'};
  }
  if(m==='TRAINER_DISCARD_FIELD_CARDS'){
    const g=frame.game,[own,other]=g.players,q=e.plan;
    const take=(side,predicate)=>{for(const zone of [side.deck,side.hand]){const i=zone.findIndex(predicate);if(i>=0)return zone.splice(i,1)[0];}return null;};
    const mechanic=c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic;
    for(const side of [own,other]){
      if(!E.getReferenceEffectRecord(side.active).facts.basic||E.getReferenceEffectRecord(side.active).abilities.length)return {blocked:'NO_PLAIN_FIELD_DISCARD_HOLDER'};
      if(side.active.tools.length)return {blocked:'UNEXPECTED_FIELD_DISCARD_TOOL_STACK'};
      const c=take(side,c=>c.kind==='tool'&&mechanic(c)==='CIRCULATOR');if(!c)return {blocked:'NO_FIELD_DISCARD_TOOL_FIXTURE'};side.active.tools.push(c);
    }
    if(q.mode!=='bothTools'){
      const special=take(other,c=>c.kind==='energy'&&c.isSpecial&&mechanic(c)==='IGNITION');if(!special)return {blocked:'NO_FIELD_DISCARD_SPECIAL_FIXTURE'};
      other.active.energyCards.push(special);
      if(!other.active.energyCards.some(c=>!c.isSpecial)){const basic=take(other,c=>c.kind==='energy'&&!c.isSpecial&&mechanic(c)==='BASIC_ENERGY');if(!basic)return {blocked:'NO_FIELD_DISCARD_BASIC_FIXTURE'};other.active.energyCards.push(basic);}
      // S.create produces a validated snapshot. Preserve the derived energy
      // representation when adding exact physical cards to this fixture.
      other.active.energies=other.active.energyCards.flatMap(c=>mechanic(c)==='IGNITION'?['無色']:c.isSpecial?[]:[c.energyType]);
      if(q.mode!=='opponentHolder'&&!g.stadium){const stadium=take(own,c=>c.kind==='stadium'&&mechanic(c)==='JAMMING');if(!stadium)return {blocked:'NO_FIELD_DISCARD_STADIUM_FIXTURE'};g.stadium=stadium;g.stadiumOwner=own.id;g.stadiumPlayedTurn=g.turnNumber-1;g.stadiumPlayedBy=own.id;}
    }
    if(q.costType&&!own.hand.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===q.costType)){const cost=take(own,c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===q.costType);if(!cost)return {blocked:'NO_FIELD_DISCARD_COST_FIXTURE'};own.hand.push(cost);}
  }
  if(m==="ATTACK_DISCARD_TOOL_BEFORE_DAMAGE"){
    const [own,other]=frame.game.players;
    const zone=[other.deck,other.hand,other.prizeCards].find(cards=>cards.some(c=>c.kind==="tool"));
    if(!zone)return {blocked:"NO_TOOL_DISCARD_FIXTURE"};
    other.active.tools.push(zone.splice(zone.findIndex(c=>c.kind==="tool"),1)[0]);
    if(zone===other.prizeCards&&other.deck.length)other.prizeCards.push(other.deck.shift());
    if(e.plan.specialEnergy){
     for(const predicate of [c=>c.kind==='energy'&&c.isSpecial&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='IGNITION',c=>c.kind==='energy'&&!c.isSpecial]){
      const pool=[other.deck,other.hand].find(cards=>cards.some(predicate));
      if(!pool)return {blocked:'NO_PRE_DISCARD_MIXED_ENERGY'};
      other.active.energyCards.push(pool.splice(pool.findIndex(predicate),1)[0]);
     }
    }
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);own.deck.push(energy);}
  }
  if(e.proofRepeatAttackStadium){
    const owner=frame.game.players[1],match=c=>c.kind==='stadium'&&c.name===e.proofRepeatAttackStadium;
    const zone=[owner.deck,owner.hand].find(cards=>cards.some(match));
    if(!zone)return {blocked:'NO_REPEAT_ATTACK_STADIUM_IN_DECK'};
    frame.game.stadium=zone.splice(zone.findIndex(match),1)[0];frame.game.stadiumOwner=owner.id;
  }
  if (m === "ATTACK_DISCARD_STADIUM" || e.plan.requiresStadium || e.plan.discardStadiumAfterSpread) {
    const owner = frame.game.players[1];
    const zone = [owner.deck, owner.hand, owner.prizeCards]
      .find(cards => cards.some(card => card.kind === "stadium"));
    if (!zone) return {blocked:"NO_STADIUM_FIXTURE_RESOURCE"};
    const [stadium] = zone.splice(zone.findIndex(card => card.kind === "stadium"), 1);
    frame.game.stadium = stadium;
    frame.game.stadiumOwner = owner.id;
    if (zone === owner.prizeCards && owner.deck.length) owner.prizeCards.push(owner.deck.shift());
  }
  if (m === "ATTACK_ATTACHED_TOOL_COUNT") {
    const [own, opponent] = frame.game.players;
    let attached = false;
    for (const side of e.plan.bothSides ? [opponent, own] : [own]) {
      if (side.active.tools?.length) {
        attached = true;
        continue;
      }
      const zone = [side.deck, side.hand, side.prizeCards]
        .find(cards => cards.some(card => card.kind === "tool"));
      if (!zone) continue;
      const [tool] = zone.splice(zone.findIndex(card => card.kind === "tool"), 1);
      side.active.tools = [tool];
      attached = true;
    }
    if (!attached) return {blocked:"NO_ATTACHED_TOOL_FIXTURE_RESOURCE"};
  }
  if (["RECOIL_DAMAGE", "HEAL_SELF_ATTACK", "COIN_UNTIL_TAILS_MILL", "COIN_UNTIL_TAILS_DAMAGE", "FIXED_COIN_HITS", "VANILLA_DAMAGE", "ATTACK_UNDAMAGED_BONUS", "ATTACK_ATTACHED_TOOL_COUNT", "BENCH_COUNT_DAMAGE", "FULL_BENCH_REQUIRED_DAMAGE", "SELF_COUNTER_DAMAGE", "COIN_BONUS_DAMAGE", "DISCARD_ONE_SELF_ENERGY_ATTACK", "ATTACK_SPLASH_DAMAGE", "ATTACK_DISCARD_OPPONENT_DECK_TOP", "ATTACK_DISCARD_HAND_DRAW", "ATTACK_IGNORE_DAMAGE_RULES", "ANY_DAMAGE"].includes(m)) {
    const p = frame.game.players[0], active=p.active;
    const special=active.energyCards.filter(energy=>energy.isSpecial);
    for(const energy of special){
      active.energyCards.splice(active.energyCards.indexOf(energy),1);
      p.deck.push(energy);
    }
    if(special.length){
      active.energies=active.energyCards.map(c=>c.energyType);
      const bonus=r.abilities.filter(a=>a.plan?.mechanic==='PASSIVE_DYNAMIC_MAX_HP'&&a.plan.mode==='specialAttached').reduce((sum,a)=>sum+a.plan.amount,0);
      if(bonus&&active.hp===r.facts.hp+bonus)active.hp=r.facts.hp;
    }
  }
  if(m==='ATTACK_COIN_DECK_SELECT'){
    const eligible=c=>e.plan.mode==='hand'||(e.plan.mode==='bench'?c.kind==='pokemon':c.kind==='energy'&&!c.isSpecial&&(!e.plan.type||c.energyType===e.plan.type));
    if(!frame.game.players[0].deck.some(eligible))return {blocked:'NO_COIN_DECK_SELECTION_FIXTURE'};
    frame.game.referenceRngState=0;
  }
  if(m==='ATTACK_DIRECT_KNOCKOUT'){
    const [own,other]=frame.game.players,q=e.plan;
    if(q.mode==='status')other.active.statusCondition='CONFUSED';
    if(q.mode==='counters'){
      if(other.active.hp<=q.count*10)return {blocked:'NO_EXACT_COUNTER_KO_FIXTURE'};
      other.active.damage=q.count*10;
    }
    if(['chosenCounters','remainingHpAll'].includes(q.mode)){
      if(other.bench.length<2)return {blocked:'NO_MULTI_TARGET_KO_BENCH'};
      if(q.mode==='chosenCounters'){
        const n=q.count*10;
        if(other.active.hp<=n||other.bench[0].hp<=n)return {blocked:'NO_COUNTER_TARGET_HP'};
        other.active.damage=0;other.bench[0].damage=n;
        for(const mon of other.bench.slice(1))mon.damage=0;
      }else{
        if(other.active.hp<=q.threshold||other.bench[0].hp<=q.threshold||other.bench.slice(1).some(c=>c.hp<=q.threshold))return {blocked:'NO_REMAINING_HP_BOUNDARY_FIXTURE'};
        other.active.damage=other.active.hp-q.threshold;
        other.bench[0].damage=other.bench[0].hp-Math.max(10,q.threshold-10);
        for(const mon of other.bench.slice(1))mon.damage=0;
      }
    }
    if(q.mode==='basic'&&!E.getReferenceEffectRecord(other.active).facts.basic)return {blocked:'NO_BASIC_KO_FIXTURE'};
    if(q.mode==='specialEnergy'){
      const eligible=c=>c.kind==='energy'&&c.isSpecial===true;
      if(!other.active.energyCards.some(eligible)){
        const zone=[other.deck,other.hand].find(z=>z.some(eligible));
        if(!zone)return {blocked:'NO_SPECIAL_ENERGY_KO_FIXTURE'};
        other.active.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
      }
    }
    if(q.mode==='both'&&(!own.bench.length||!other.bench.length))return {blocked:'NO_SIMULTANEOUS_KO_BENCH_FIXTURE'};
  }
  if (m === "DISCARD_TO_SEARCH_DISTINCT_CATEGORIES") {
    const own = frame.game.players[0];
    if(e.plan.discardAll){
      if(own.hand.length<2&&own.deck.length)own.hand.push(own.deck.pop());
      const category=c=>c.kind==='energy'&&!c.isSpecial?'basicEnergy':E.getReferenceEffectRecord(c)?.category;
      if(!e.plan.categories.every(cat=>own.deck.some(c=>category(c)===cat)))return {blocked:'NO_ALL_DISCARD_SEARCH_CATEGORIES'};
    }
    // Leave the source in hand and add usable costs without hiding deck categories.
    while (own.hand.length <= e.plan.cost) {
      const index = own.deck.findIndex(card => card.kind === "pokemon" || card.kind === "energy");
      if (index < 0) return { blocked: "NO_HAND_DISCARD_FIXTURE_RESOURCE" };
      own.hand.push(own.deck.splice(index, 1)[0]);
    }
  }
  if (m === "SEARCH_REVEAL_TO_HAND_ATTACK" && e.plan.filter === "basicEnergy") {
    const player = frame.game.players[0];
    const attached = player.active.energyCards;
    const required = new Set(e.cost);
    const candidates = attached.filter(card => !card.isSpecial)
      .sort((a, b) => Number(required.has(a.energyType)) - Number(required.has(b.energyType)));
    for (const card of candidates.slice(0, e.plan.limit))
      player.deck.push(attached.splice(attached.indexOf(card), 1)[0]);
  }
  if(m==='ATTACK_KO_PROTECT'){
    const other=frame.game.players[1];
    if(!other.bench.length||other.active.hp<=10)return {blocked:'NO_KO_PROTECTION_FIXTURE'};
    other.active.damage=other.active.hp-10;
  }
  if(m==='ATTACK_SELF_STATUS_CLEAR')frame.game.players[0].active.statusCondition='POISONED';
  if (m === "SELF_COUNTER_DAMAGE"||m==='RECOIL_DAMAGE'&&e.plan.perCounter!==undefined) frame.game.players[0].active.damage = 20;
  if (m === "HEAL_SELF_ATTACK")
    frame.game.players[0].active.damage = Math.min(
      40,
      frame.game.players[0].active.hp - 10,
    );
  if (m === "HEAL_LOW_HP_FULL") {
    const mon=frame.game.players[0].active;
    mon.damage=Math.max(10,mon.hp-e.plan.threshold);
  }
  if (m === "RECOVER_NON_RULE_AND_ENERGY") {
    const own=frame.game.players[0],eligible=c=>c.kind==="pokemon"?!E.getReferenceEffectRecord(c).facts.rulePokemon:c.kind==="energy"&&!c.isSpecial;
    for(const zone of [own.deck,own.hand]){
      while(own.discard.filter(eligible).length<e.plan.amount){
        const i=zone.findIndex(eligible);if(i<0)break;
        own.discard.push(zone.splice(i,1)[0]);
      }
    }
  }
  if (["ATTACK_EVOLUTION_BONUS_DISCARD","ATTACK_PRIZE_BONUS_DISCARD"].includes(m)){
    const own=frame.game.players[0];
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){
      own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);own.deck.push(energy);
    }
    if(m==="ATTACK_PRIZE_BONUS_DISCARD"&&frame.game.players[1].prizes>1){
      frame.game.players[1].prizes--;frame.game.players[1].hand.push(frame.game.players[1].prizeCards.pop());
    }
  }
  if (m === "HEAL_DAMAGE") frame.game.players[0].active.damage = Math.min(frame.game.players[0].active.hp-10,e.plan.discardRecoveryForbidden?160:40);
  if(m==='HEAL_AND_CLEAR_STATUS'){const own=frame.game.players[0];own.active.damage=Math.min(e.plan.oneStatus?30:e.plan.amount,own.active.hp-10);own.active.statusCondition='CONFUSED';if(e.plan.oneStatus&&own.bench.length)own.bench[0].damage=10;}
  if (["RECOVER_TYPED_DISCARD", "RECOVER_BASIC_ENERGY", "RECYCLE_BASIC_ENERGY"].includes(m)) {
    const p = frame.game.players[0],
      eligible = (c) =>
        c.kind === "pokemon"
          ? m === "RECOVER_TYPED_DISCARD" && E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type)
          : c.kind === "energy" && !c.isSpecial && (!e.plan.type || c.energyType === e.plan.type);
    const resources = [p.deck, p.hand, p.prizeCards];
    while (p.discard.filter(eligible).length < e.plan.amount) {
      const zone = resources.find(cards => cards.some(eligible));
      if (!zone) break;
      p.discard.push(zone.splice(zone.findIndex(eligible), 1)[0]);
    }
    while (p.prizeCards.length < p.prizes && p.deck.length) p.prizeCards.push(p.deck.shift());
  }
  if (m === "RETREAT_LOCK_ATTACK") {
    const opponent = frame.game.players[1];
    const cost = opponent.active.retreatCost;
    const payment = opponent.deck.filter(card => card.kind === "energy" && !card.isSpecial).slice(0, cost);
    if (payment.length !== cost) return { blocked: "NO_RETREAT_PAYMENT_FIXTURE" };
    for (const card of payment)
      opponent.active.energyCards.push(opponent.deck.splice(opponent.deck.indexOf(card), 1)[0]);
  }
  if (m === "ATTACK_DAMAGE_REDUCTION"||m==="ATTACK_BASIC_DAMAGE_PROTECTION") {
    const opponent = frame.game.players[1];
    for (const card of opponent.deck.filter(card => card.kind === "energy" && !card.isSpecial))
      opponent.active.energyCards.push(opponent.deck.splice(opponent.deck.indexOf(card), 1)[0]);
  }
  // The official active-only healing supporter needs a damaged Active fixture.
  if(m==="TRAINER_DISCARD_SPECIAL_ENERGY"){
    const other=frame.game.players[1],zone=[other.deck,other.hand,other.prizeCards].find(cards=>cards.some(c=>c.kind==="energy"&&c.isSpecial));
    if(!zone)return {blocked:"NO_SPECIAL_ENERGY_FIXTURE"};
    const target=other.bench[0]||other.active;
    target.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==="energy"&&c.isSpecial),1)[0]);
    if(zone===other.prizeCards&&other.deck.length)other.prizeCards.push(other.deck.shift());
    const basic=other.deck.findIndex(c=>c.kind==="energy"&&!c.isSpecial);
    if(basic>=0)target.energyCards.push(other.deck.splice(basic,1)[0]);
  }
  if(m==="TOOL_LOW_HP_RETREAT_DISCOUNT"){
    const own=frame.game.players[0];
    own.active.damage=Math.max(0,own.active.hp-e.plan.threshold-10);
  }
  if (m === "HEAL_ACTIVE_DAMAGE"){
    const own=frame.game.players[0],plan=e.plan;
    if(plan.discardName){
      for(const zone of [own.deck,own.hand])for(const c of [...zone])if(c.id!==frame.sourceId&&E.getReferenceEffectRecord(c)?.name===plan.discardName){zone.splice(zone.indexOf(c),1);own.discard.push(c);}
      if(own.discard.filter(c=>E.getReferenceEffectRecord(c)?.name===plan.discardName).length<2)return {blocked:'NO_SAME_NAME_HEAL_FIXTURE'};
    }
    own.active.damage=Math.min(own.active.hp-10,Math.max(40,plan.amount+10,plan.teamAmount||0,plan.tailsAmount||0,plan.discardName?plan.amount+2*plan.discardUnit+10:0));
    if(plan.team&&!E.getReferenceEffectRecord(own.active).name.startsWith(plan.team+'の'))return {blocked:'NO_TEAM_HEAL_FIXTURE'};
    if(plan.minimumEnergy){
      while((own.active.energyCards||[]).filter(c=>c.kind==='energy'&&!c.isSpecial).length<plan.minimumEnergy){
        const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
        if(i<0)return {blocked:'NO_HEAL_ENERGY_FIXTURE'};
        own.active.energyCards.push(own.deck.splice(i,1)[0]);
      }
    }
  }
  if (m === "FULL_BENCH_REQUIRED_DAMAGE" && !e.plan.requiresStadium) {
    const player = frame.game.players[0];
    const basics = player.deck.filter(card => card.kind === "pokemon" && E.getReferenceEffectRecord(card).facts.basic);
    for (const card of basics.slice(0, e.plan.minimum - player.bench.length)) {
      player.deck.splice(player.deck.indexOf(card), 1);
      player.bench.push({...card, cardId:card.id, enteredTurn:0, damage:0, energies:[], energyCards:[], tools:[]});
    }
    assert(player.bench.length >= e.plan.minimum);
  }
  if(m==='ABILITY_TOP_CARD_OPERATION'){const own=frame.game.players[0];if(!own.deck.length||e.plan.mode==='swap'&&!own.hand.length)return {blocked:'NO_TOP_CARD_OPERATION_FIXTURE'};}
  if (m === "ACTIVE_TOP_ENERGY_SEARCH") {
    const deck=frame.game.players[0].deck;
    const energy=deck.filter(card=>card.kind==="energy");
    if(energy.length<2||deck.length<7)return {blocked:"NO_TOP_ENERGY_FIXTURE"};
    for(const [card,position] of [[energy[0],0],[energy[1],6]]){deck.splice(deck.indexOf(card),1);deck.splice(position,0,card);}
  }
  if (m === "ACTIVE_TOP_SUPPORTER_SEARCH") {
    const deck=frame.game.players[0].deck;
    const supporters=deck.filter(card=>card.cardType==="SUPPORTER");
    assert(supporters.length>=2);
    for (const [card, position] of [[supporters[0],0],[supporters[1],6]]) {
      deck.splice(deck.indexOf(card),1);
      deck.splice(position,0,card);
    }
  }
  if (m === "CONDITIONAL_ATTACK_BONUS") {
    const [own, opponent] = frame.game.players;
    if (e.plan.predicate === "opponentDamaged") opponent.active.damage = 10;
    if (e.plan.predicate === "ownBenchDamaged" && own.bench.length) own.bench[0].damage = 10;
  }
  if(m==='ATTACK_MOVE_BENCH_COUNTERS'){
    const own=frame.game.players[0],source=own.bench.find(c=>(!e.plan.team||E.getReferenceEffectRecord(c).name.startsWith(e.plan.team+'の'))&&(!e.plan.prism||hasPrism(E.getReferenceEffectRecord(c),e.plan.prism)));
    if(!source||source.hp<=40)return {blocked:'NO_DAMAGED_BENCH_COUNTER_SOURCE_FIXTURE'};
    source.damage=40;
  }
  if(m==='ATTACK_REPEAT_TARGET_DAMAGE'){
    const [own,other]=frame.game.players;
    const paid=exactBasicAttackPayment(own.active.energyCards,e.cost||[]);
    if(!paid||!other.bench.length)return {blocked:'NO_REPEAT_TARGET_DAMAGE_PAYMENT_OR_BENCH'};
    const ids=new Set(paid.map(c=>c.id));
    for(const c of [...own.active.energyCards])if(!ids.has(c.id))own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(c),1)[0]);
    own.active.energies=own.active.energyCards.map(c=>c.energyType);
  }
  if(m==='ATTACK_SPREAD_DAMAGE'&&e.plan.counterUnit)frame.game.players[1].active.damage=20;
  if(m==='ATTACK_SPREAD_DAMAGE'&&e.plan.requiresDamage){
    const bench=frame.game.players[1].bench;
    if(!bench.length)return {blocked:'NO_DAMAGED_BENCH_FIXTURE'};
    bench[0].damage=10;
  }
  if(m==='ATTACK_SPREAD_DAMAGE'&&e.plan.prizeUnit){
    const other=frame.game.players[1];
    if(!other.bench.length||!other.prizeCards.length)return {blocked:'NO_PRIZE_SCALED_BENCH_FIXTURE'};
    other.hand.push(other.prizeCards.pop());other.prizes--;
  }
  if(m==='ATTACK_SELECTED_ENERGY_DAMAGE'){
    const own=frame.game.players[0],other=frame.game.players[1],plan=e.plan;
    const plain=c=>{const r=E.getReferenceEffectRecord(c);return !!r&&!r.abilities.length&&!r.facts.teraBenchProtection;};
    const bench=other.bench.findIndex(plain);
    if(!plain(other.active)||bench<0)return {blocked:'NO_SELECTED_DAMAGE_FIXTURE'};
    [other.bench[0],other.bench[bench]]=[other.bench[bench],other.bench[0]];
    if(plan.unit){
      const attached=own.active.energyCards;
      for(const card of [...attached])if(card.isSpecial)own.deck.push(attached.splice(attached.indexOf(card),1)[0]);
      const payment=exactBasicAttackPayment([...attached,...own.deck,...own.hand],e.cost||[]);
      if(!payment)return {blocked:'NO_PLAIN_SELECTED_DAMAGE_PAYMENT'};
      for(const card of payment)if(!attached.includes(card)){
        const source=[own.deck,own.hand].find(zone=>zone.includes(card));
        attached.push(source.splice(source.indexOf(card),1)[0]);
      }
      const eligible=c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type);
      const extra=own.deck.findIndex(eligible);
      if(extra<0)return {blocked:'NO_EXTRA_ENERGY_DAMAGE_FIXTURE'};
      attached.push(own.deck.splice(extra,1)[0]);
      own.active.energies=attached.map(c=>c.energyType);
    }
  }
  if(['ATTACK_COIN_PER_TARGET','ATTACK_NAMED_STADIUM_SPREAD'].includes(m)){
    const g=frame.game,own=g.players[0],other=g.players[1];
    if(other.bench.length<2||[other.active,...other.bench].some(c=>E.getReferenceEffectRecord(c).abilities.length))return {blocked:'NO_CLEAN_MULTI_TARGET_SPREAD_FIXTURE'};
    if(m==='ATTACK_NAMED_STADIUM_SPREAD'&&!fixtureRequirements.pairedStadiumPrint){
      const eligible=c=>c.kind==='stadium'&&E.getReferenceEffectRecord(c)?.name.includes(e.plan.name);
      const zone=[own.deck,own.hand,own.discard].find(z=>z.some(eligible));
      if(!zone)return {blocked:'NO_NAMED_STADIUM_FIXTURE'};
      if(g.stadium)return {blocked:'EXISTING_STADIUM_FIXTURE'};
      g.stadium=zone.splice(zone.findIndex(eligible),1)[0];g.stadiumOwner=own.id;
    }
  }
  if(m==='ATTACK_PAID_ACTIVE_STACK_DISCARD'){
    const [own,other]=frame.game.players,energy=own.deck.find(c=>E.getReferenceEffectRecord(c)?.name===e.plan.energyName);
    if(!energy||!other.bench.length)return {blocked:'NO_ACTIVE_STACK_DISCARD_FIXTURE'};
    own.deck.splice(own.deck.indexOf(energy),1);own.active.energyCards.push(energy);
    if(!other.active.energyCards.length){
      const index=other.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(index<0)return {blocked:'NO_DEFENDER_STACK_ENERGY'};
      other.active.energyCards.push(other.deck.splice(index,1)[0]);
    }
  }
  if(m==='ATTACK_REDISTRIBUTE_BENCH_COUNTERS'){
    const side=frame.game.players[1];
    if(side.bench.length<2||side.active.hp<=30)return {blocked:'NO_SAFE_MULTI_COUNTER_FIXTURE'};
    side.bench[0].damage=20;side.bench[1].damage=10;
  }
  if(m==='ATTACK_BENCH_STACK_RETURN'){
    const side=frame.game.players[e.plan.side==='opponent'?1:0],targetCount=e.plan.keepUnreturned?e.plan.count+1:e.plan.count||1;
    if(e.plan.keepUnreturned)while(side.bench.length<targetCount){
      const index=side.deck.findIndex(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.basic);
      if(index<0)return {blocked:'NO_BASIC_BENCH_PRUNE_PRINT'};
      const [card]=side.deck.splice(index,1);
      side.bench.push({...card,cardId:card.id,damage:0,energies:[],energyCards:[],tools:[],enteredTurn:0});
    }
    const targets=e.plan.keepUnreturned?side.bench:side.bench.slice(0,targetCount);
    if(targets.length<targetCount)return {blocked:'NO_BENCH_RETURN_TARGET'};
    for(const target of targets){
      if(!target.energyCards.length){const i=side.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_BENCH_RETURN_ATTACHMENT'};target.energyCards.push(side.deck.splice(i,1)[0]);}
      target.energies=target.energyCards.map(c=>c.energyType);
    }
  }
  if(m==='ATTACK_RETURN_ENERGY_SPREAD'){
    const own=frame.game.players[0],other=frame.game.players[1],plan=e.plan;
    if(plan.optional&&(!other.bench.length||own.active.energyCards.length<plan.count))return {blocked:'NO_RETURN_ENERGY_SPREAD_FIXTURE'};
    if(!own.active.energyCards.length)return {blocked:'NO_RETURN_ENERGY_FIXTURE'};
  }
  if(m==='ATTACK_RECYCLE_BASIC_ENERGY'){
    const own=frame.game.players[0],energy=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type;
    if(!own.discard.some(energy)){
      const zone=[own.deck,own.hand].find(cards=>cards.some(energy));
      if(!zone)return {blocked:'NO_RECYCLABLE_TYPED_ENERGY'};
      own.discard.push(zone.splice(zone.findIndex(energy),1)[0]);
    }
  }
  if(m==='ATTACK_CONDITIONAL_DAMAGE_PROTECTION'){
    if(e.plan.evolvedOnly){
      const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.protectionAttackerChain,false,1,'active');
      if(evolved.blocked)return evolved;frame.game=evolved.port.getSnapshot();
    }
    const other=frame.game.players[1],target=other.active,printed=E.getReferenceEffectRecord(target);
    const attack=e.plan.allAttackers?positiveRetaliationReply(printed,r):printed.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&(e.plan.prism?hasPrism(printed,e.plan.prism):e.plan.evolvedOnly||e.plan.attackerCondition||Number(a.damage)*(r.facts.weakness?.types.some(t=>printed.facts.types.includes(t))?2:1)<=e.plan.threshold));
    if(!attack)return {blocked:'NO_CONDITIONAL_PROTECTION_DAMAGE_FIXTURE'};
    if(!payExactFixtureAttack(other,target,attack))return {blocked:'NO_CONDITIONAL_PROTECTION_PAYMENT'};

  }
  if(m==='ATTACK_RETURN_DEFENDER_ENERGY'){
    if(e.plan.stage!==undefined){const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.defenderReturnChain,false,1,'active');if(evolved.blocked)return evolved;frame.game=evolved.port.getSnapshot();}
    const other=frame.game.players[1],own=frame.game.players[0],target=other.active;
    for(const c of [...target.energyCards])if(c.isSpecial){target.energyCards.splice(target.energyCards.indexOf(c),1);other.deck.push(c);}
    while(target.energyCards.length<e.plan.count+1){const i=other.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);if(i<0)return {blocked:'NO_DEFENDER_RETURN_FIXTURE'};target.energyCards.push(other.deck.splice(i,1)[0]);}
    target.energies=target.energyCards.map(c=>c.energyType);
    const special=own.active.energyCards.filter(c=>c.isSpecial);own.active.energyCards=own.active.energyCards.filter(c=>!c.isSpecial);own.deck.push(...special);
    if(!exactBasicAttackPayment(own.active.energyCards,e.cost||[]))return {blocked:'NO_DEFENDER_RETURN_PAYMENT'};
  }
  if(m==='ATTACK_DISCARD_SELECTED_OPPONENT_TOOLS'){
    const other=frame.game.players[1];
    if(!other.bench.length)return {blocked:'NO_TOOL_DISCARD_BENCH'};
    for(const target of [other.active,other.bench[0]])if(!target.tools.length){
      const i=other.deck.findIndex(c=>E.getReferenceEffectRecord(c)?.category==='tool');
      if(i<0)return {blocked:'NO_SELECTED_TOOL_FIXTURE'};target.tools.push(other.deck.splice(i,1)[0]);
    }
  }
  if(m==='ATTACK_DISCARD_OPPONENT_ATTACHMENTS'){
    const other=frame.game.players[1];
    const attach=(test,list)=>{
      const zone=[other.deck,other.hand].find(cards=>cards.some(test));
      if(!zone)return false;
      list.push(zone.splice(zone.findIndex(test),1)[0]);return true;
    };
    if(!other.bench.length)return {blocked:'NO_ATTACHED_DISCARD_BENCH_FIXTURE'};
    if(!attach(c=>c.kind==='energy'&&c.isSpecial,other.active.energyCards))return {blocked:'NO_SPECIAL_ENERGY_DISCARD_FIXTURE'};
    if(!attach(c=>c.kind==='energy'&&!c.isSpecial,other.bench[0].energyCards))return {blocked:'NO_BASIC_ENERGY_PRESERVATION_FIXTURE'};
    if(e.plan.tools&&!attach(c=>c.kind==='tool',other.bench[0].tools))return {blocked:'NO_TOOL_DISCARD_FIXTURE'};
  }
  if (m === "ATTACK_SPREAD_DAMAGE" && e.plan.ignoreDefense)
    frame.game.players[1].active.referenceProtection={opponentTurn:frame.game.turnNumber};
  if(m==='ATTACK_SPREAD_DAMAGE'){
    const [own,other]=frame.game.players,plan=e.plan;
    if(plan.scope==='bothExceptAttacker'){
      own.active.damage=10;
      other.active.damage=10;
    }
    if(plan.filter==='specialEnergy'){
      const eligible=c=>c.kind==='energy'&&c.isSpecial;
      const zone=[other.deck,other.hand].find(cards=>cards.some(eligible));
      if(!zone||!other.bench.length)return {blocked:'NO_SPECIAL_ENERGY_SPREAD_FIXTURE'};
      other.bench[0].energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
    }
    if(plan.extraEnergy){
      const attached=own.active.energyCards,paid=exactBasicAttackPayment(attached,e.cost||[]);
      if(!paid||other.bench.length<plan.count)return {blocked:'NO_EXTRA_ENERGY_SPREAD_FIXTURE'};
      for(const card of attached.filter(c=>c.isSpecial))own.deck.push(attached.splice(attached.indexOf(card),1)[0]);
      while(attached.length<paid.length+plan.extraEnergy){
        const index=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
        if(index<0)return {blocked:'NO_EXTRA_ENERGY_SPREAD_PAYMENT'};
        attached.push(own.deck.splice(index,1)[0]);
      }
      own.active.energies=attached.map(c=>c.energyType);
    }
    if(plan.ownDeckLimit!==undefined){
      if(own.deck.length<=plan.ownDeckLimit||other.bench.length<plan.count)return {blocked:'NO_LOW_DECK_SPREAD_FIXTURE'};
      own.discard.push(...own.deck.splice(plan.ownDeckLimit));
    }
  }
  if(m==='ATTACK_SPREAD_DAMAGE'&&(e.plan.filter||e.plan.metric||e.plan.scope==='bothBench')){
    const own=frame.game.players[0],other=frame.game.players[1],plan=e.plan;
    if(!other.bench.length||['bothBench','bothExceptAttacker'].includes(plan.scope)&&!own.bench.length)return {blocked:'NO_FILTERED_SPREAD_BENCH'};
    if(plan.filter==='damaged'){
      for(const side of ['bothBench','bothExceptAttacker'].includes(plan.scope)?[own,other]:[other]){
        if(side.bench.length<2)return {blocked:'NO_DAMAGED_AND_UNDAMAGED_BENCH'};
        side.bench.forEach((c,i)=>{c.damage=i===0?10:0;});
      }
    }
    if(plan.filter==='ex'||plan.filter==='exV'){
      const eligible=c=>{const name=E.getReferenceEffectRecord(c)?.name||'';return name.endsWith('ex')||plan.filter==='exV'&&/V(?:MAX|STAR|-UNION)?$/.test(name);};
      if(!other.bench.some(eligible)||!other.bench.some(c=>!eligible(c)))return {blocked:'NO_RULE_AND_NON_RULE_SPREAD_FIXTURE'};
    }
    if(plan.metric==='opponentPrizesTaken'){
      while(other.prizes>4){other.hand.push(other.prizeCards.pop());other.prizes--;}
      if(other.prizes!==4)return {blocked:'NO_SPREAD_PRIZE_FIXTURE'};
    }
  }
  if(m==='ATTACK_SPREAD_DAMAGE'&&e.plan.discardAttached!==undefined){
    const own=frame.game.players[0],other=frame.game.players[1],attached=own.active.energyCards;
    const required=Number.isInteger(e.plan.discardAttached)?e.plan.discardAttached:1;
    // Use real physical basic energy and ensure a nonempty discard fixture.
    while(attached.filter(c=>!c.isSpecial).length<required){
      const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
      if(i<0)return {blocked:'NO_COMPOUND_SPREAD_ENERGY_FIXTURE'};
      attached.push(own.deck.splice(i,1)[0]);
    }
    if(e.plan.type&&e.plan.discardAttached==='all'){
      for(const c of [...attached])if(c.isSpecial){attached.splice(attached.indexOf(c),1);own.deck.push(c);}
      for(const type of [e.plan.type,e.plan.type==='炎'?'水':'炎'])while(attached.filter(c=>c.energyType===type).length<(type===e.plan.type?Math.max(2,kindAttackCost(e,type)):1)){
        const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);if(i<0)return {blocked:'NO_TYPED_ALL_SPREAD_ENERGY_FIXTURE'};attached.push(own.deck.splice(i,1)[0]);
      }
      own.active.energies=attached.map(c=>c.energyType);
    }
    if(other.bench.length<Math.min(e.plan.count,e.plan.scope==='opponent'?e.plan.count-1:e.plan.count))return {blocked:'NO_COMPOUND_SPREAD_TARGETS'};
  }
  if(m==='MASS_COIN_OUTCOME'){
    const [own,other]=frame.game.players;
    if(e.plan.healTarget){
      if(!own.bench.length)return {blocked:'NO_COIN_HEAL_BENCH_FIXTURE'};
      own.bench[0].damage=Math.min(40,own.bench[0].hp-10);
    }else if(e.plan.heal)own.active.damage=Math.min(e.plan.heal,own.active.hp-10);
    for(const energy of [...own.active.energyCards])if(energy.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1);own.deck.push(energy);}
  }
  if(m==='ATTACK_PRISM_REVEAL_COUNT'){
  const own=frame.game.players[0],positive=c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism);
  const pair=[own.deck.find(positive),own.deck.find(c=>!positive(c))];
  if(pair.some(c=>!c))return {blocked:'NO_PRISM_REVEAL_EXACT_PAIR'};
  own.deck=[...pair,...own.deck.filter(c=>!pair.includes(c))];
 }
 if(m==='ATTACK_BOTTOM_REVEAL_COUNT'){
    const own=frame.game.players[0],plan=e.plan,match=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).attacks.some(a=>a.name===plan.name);
    const chosen=[own.deck.find(match),own.deck.find(c=>c.kind==='pokemon'&&!match(c)),own.deck.find(c=>c.kind!=='pokemon')];
    if(chosen.some(c=>!c)||own.deck.length<plan.limit)return {blocked:'NO_MIXED_BOTTOM_REVEAL_FIXTURE'};
    own.deck=[...own.deck.filter(c=>!chosen.includes(c)),...chosen];
    const specials=own.active.energyCards.filter(c=>c.isSpecial);
    own.active.energyCards=own.active.energyCards.filter(c=>!c.isSpecial);own.deck.unshift(...specials);
    if(!exactBasicAttackPayment(own.active.energyCards,e.cost||[]))return {blocked:'NO_BOTTOM_REVEAL_BASIC_PAYMENT'};
 }
 if(m==='ATTACK_HAND_REVEAL_COUNT'){
    const own=frame.game.players[0],plan=e.plan,eligible=c=>c.kind==='pokemon'&&(plan.mode==='types'||plan.names.includes(E.getReferenceEffectRecord(c).name));
    const pool=own.hand.filter(eligible);
    if(pool.length<2)return {blocked:'NO_HAND_REVEAL_COUNT_FIXTURE'};
    if(plan.mode==='types'&&(new Set(pool.flatMap(c=>E.getReferenceEffectRecord(c).facts.types)).size<2||!pool.some((c,i)=>pool.slice(i+1).some(x=>JSON.stringify(E.getReferenceEffectRecord(x).facts.types)===JSON.stringify(E.getReferenceEffectRecord(c).facts.types)))))return {blocked:'NO_HAND_TYPE_COUNT_BOUNDARIES'};
    const specials=own.active.energyCards.filter(c=>c.isSpecial);
    own.active.energyCards=own.active.energyCards.filter(c=>!c.isSpecial);own.deck.push(...specials);
    if(!exactBasicAttackPayment(own.active.energyCards,e.cost||[]))return {blocked:'NO_HAND_REVEAL_BASIC_PAYMENT'};
 }
 if(m==='MASS_MILL_COUNT_DAMAGE'){
    const plan=e.plan,own=frame.game.players[0];
    const filter=c=>plan.filter==='typedBasic'?c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type:plan.filter==='energy'?c.kind==='energy':plan.filter==='trainer'?['item','supporter','tool','stadium'].includes(E.getReferenceEffectRecord(c)?.category):c.kind==='pokemon'&&E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の');
    for(const side of plan.scope==='both'?frame.game.players:[own]){
      const index=side.deck.findIndex(filter);
      if(index>=0)side.deck.unshift(side.deck.splice(index,1)[0]);
    }
    if(!(plan.scope==='both'?frame.game.players:[own]).some(side=>side.deck.slice(0,plan.limit).some(filter)))return {blocked:'NO_MILL_POSITIVE_FIXTURE'};
  }
  if (m === "SCALED_ATTACK_DAMAGE") {
    if(e.plan.metric==='ownBenchNameContainsCount'){
      const side=frame.game.players[0],fossil=side.hand.find(c=>{const r=E.getReferenceEffectRecord(c);return r?.mainPlan?.mechanic==='TRAINER_FOSSIL_BASIC'&&r.name.includes(e.plan.name);});
      if(!fossil)return {blocked:'NO_FOSSIL_IN_HAND_COUNT_FIXTURE'};
      const pp=port(frame.game);
      if(!pp.dispatch('you',{type:'play_item',cardId:fossil.id}).ok)return {blocked:'FOSSIL_COUNT_LEGAL_ENTRY_REJECTED'};
      frame.game=pp.getSnapshot();
      assert(frame.game.players[0].bench.some(c=>c.id===fossil.id&&c.referenceFossilBase));
    }
    if(fixtureRequirements.namedBenchChain){
      const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.namedBenchChain,false);
      if(evolved.blocked)return evolved;
      frame.game=evolved.port.getSnapshot();
    }
    const [own, opponent] = frame.game.players;
    const handFilter=opponentHandCountFilter(e.plan.metric);
    if(handFilter&&!opponent.hand.some(handFilter)){
      const index=opponent.deck.findIndex(handFilter);
      if(index<0)return {blocked:'NO_POSITIVE_HAND_COUNT_FIXTURE'};
      opponent.hand.push(opponent.deck.splice(index,1)[0]);
    }
    if(e.plan.metric==="ownTeamEnergy"&&own.bench.length){
      const index=own.active.energyCards.findIndex(energy=>!energy.isSpecial&&[e.plan.type,e.plan.secondType].includes(energy.energyType)
        &&own.active.energyCards.filter(card=>!card.isSpecial&&card.energyType===energy.energyType).length>e.cost.filter(type=>type===energy.energyType).length);
      if(index>=0&&own.active.energyCards.filter(card=>!card.isSpecial).length>e.cost.length)
        own.bench[0].energyCards.push(own.active.energyCards.splice(index,1)[0]);
    }
    if (e.plan.metric === "opponentCounters") opponent.active.damage = 20;
    if (e.plan.metric === "ownCounters") own.active.damage = 20;
    if (e.plan.metric === "opponentTeamCounters") for (const mon of [opponent.active,...opponent.bench]) mon.damage=10;
    if(e.plan.metric==='ownBenchTeamCounters'){
      const targets=own.bench.filter(c=>E.getReferenceEffectRecord(c).name.startsWith(e.plan.team+'の'));
      if(!targets.length)return {blocked:'NO_TEAM_COUNTER_FIXTURE'};
      for(const c of own.bench)c.damage=targets.includes(c)?20:10;
    }
    if(['ownNamedTeamEnergy','ownBenchWithTypedEnergy'].includes(e.plan.metric)){
      const plan=e.plan,eligible=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type;
      const targets=own.bench.filter(c=>plan.metric==='ownBenchWithTypedEnergy'||E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の'));
      if(!targets.length)return {blocked:'NO_TYPED_ENERGY_BENCH_FIXTURE'};
      const zone=[own.deck,own.hand].find(z=>z.some(eligible));
      if(zone)targets[0].energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
      else {
        const attached=own.active.energyCards;
        const typed=attached.filter(eligible).length;
        if(typed<=e.cost.filter(t=>t===plan.type).length||attached.filter(c=>!c.isSpecial).length<=e.cost.length)return {blocked:'NO_EXTRA_TYPED_ENERGY_FIXTURE'};
        targets[0].energyCards.push(attached.splice(attached.findIndex(eligible),1)[0]);
      }
      if(!targets[0].energyCards.some(eligible))return {blocked:'NO_POSITIVE_TYPED_ENERGY_FIXTURE'};
    }
    if(e.plan.metric==='ownBenchNamedCounters')for(const c of own.bench)if(E.getReferenceEffectRecord(c).name===e.plan.name)c.damage=20;
    if(['ownAttachedSpecialCards','opponentAttachedSpecialCards'].includes(e.plan.metric)){
      const side=e.plan.metric.startsWith('opponent')?opponent:own;
      const holders=e.plan.metric.startsWith('opponent')?side.bench:[side.active];
      const special=c=>c.kind==='energy'&&c.isSpecial&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='IGNITION';
      const zone=[side.deck,side.hand].find(cards=>cards.some(special));
      if(!zone||!holders.length)return {blocked:'NO_PHYSICAL_SPECIAL_ENERGY_COUNT_FIXTURE'};
      holders[0].energyCards.push(zone.splice(zone.findIndex(special),1)[0]);
    }
    if(e.plan.metric==='ownDistinctBasicTypes'&&own.bench.length){
      const costs=e.cost.filter(t=>t!=='無色');
      const basics=own.active.energyCards.filter(c=>!c.isSpecial);
      const payment=[];
      for(const type of costs){
        const card=basics.find(c=>c.energyType===type&&!payment.includes(c));
        if(!card)return {blocked:'MISSING_DISTINCT_TYPES_ATTACK_PAYMENT'};
        payment.push(card);
      }
      for(const card of basics.sort((a,b)=>Number(costs.includes(b.energyType))-Number(costs.includes(a.energyType))))
        if(payment.length<e.cost.length&&!payment.includes(card))payment.push(card);
      for(const card of basics)if(!payment.includes(card))own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(card),1)[0]);
      const candidate=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&!payment.some(a=>a.energyType===c.energyType));
      if(candidate>=0)own.bench[0].energyCards.push(own.deck.splice(candidate,1)[0]);
    }
    if(e.plan.metric==='ownBenchTypedCounters')for(const c of own.bench)if(E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type))c.damage=10;
    if (e.plan.metric === "ownDamagedBenchCount" && own.bench.length) own.bench[0].damage=10;
    if (e.plan.metric === "ownPrizesTaken" && own.prizeCards.length>1) {own.prizes--;own.hand.push(own.prizeCards.pop());}
    if (["opponentEnergy", "opponentTeamEnergy", "bothActiveEnergy", "bothTeamEnergy"].includes(e.plan.metric)) {
      const targets = ["opponentEnergy","bothActiveEnergy"].includes(e.plan.metric) ? [opponent.active] : [opponent.active, ...opponent.bench];
      for (const target of targets) {
        const index = opponent.deck.findIndex(card => card.kind === "energy" && !card.isSpecial);
        if (index >= 0) target.energyCards.push(opponent.deck.splice(index, 1)[0]);
      }
    }
    for (const energy of [...own.active.energyCards]) {
      if (!energy.isSpecial||e.plan.metric==='ownAttachedSpecialCards') continue;
      own.active.energyCards.splice(own.active.energyCards.indexOf(energy), 1);
      own.deck.push(energy);
    }
    if (e.plan.metric === "opponentPrizesTaken") {
      opponent.prizes--;
      opponent.hand.push(opponent.prizeCards.pop());
    }
    if(e.plan.metric==='ownDamagedCount')own.active.damage=10;
    if(e.plan.metric==='ownDamagedNameContains'){
      const matches=[own.active,...own.bench].filter(c=>E.getReferenceEffectRecord(c).name.includes(e.plan.name)&&c.hp>10);
      if(!matches.length)return {blocked:'NO_DAMAGED_NAMED_FIXTURE'};
      for(const c of matches)c.damage=10;
    }
    if(e.plan.metric==='ownBenchMaxHpCount'&&!own.bench.some(c=>c.hp===e.plan.hp))
      return {blocked:'NO_BENCH_MAX_HP_FIXTURE'};
    const discardFilters={
      opponentDiscardBasic:c=>c.kind==='energy'&&!c.isSpecial,
      opponentDiscardItem:c=>E.getReferenceEffectRecord(c)?.category==='item',
      ownDiscardPrismCount:c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism),
      ownDiscardNamedCard:c=>E.getReferenceEffectRecord(c)?.name===e.plan.name,
      ownDiscardSupporterContains:c=>E.getReferenceEffectRecord(c)?.category==='supporter'&&E.getReferenceEffectRecord(c).name.includes(e.plan.name),
      ownDiscardTypedPokemon:c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.types.includes(e.plan.type),
      ownDiscardNamedAttack:c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.attacks.some(a=>a.name===e.plan.name)
    };
    const filter=discardFilters[e.plan.metric];
    if(filter){
      const side=e.plan.metric.startsWith('opponent')?opponent:own;
      if(!side.discard.some(filter)){
        for(const zone of [side.deck,side.hand,side.prizeCards]){
          const index=zone.findIndex(filter);
          if(index<0||zone===side.prizeCards&&!side.deck.length)continue;
          side.discard.push(zone.splice(index,1)[0]);
          if(zone===side.prizeCards)side.prizeCards.push(side.deck.shift());
          break;
        }
      }
    }
    if (e.plan.metric === "ownDiscardEnergy") {
      const index = own.deck.findIndex(card => card.kind === "energy");
      if (index >= 0) own.discard.push(own.deck.splice(index, 1)[0]);
    }
  }
  if(m==='ABILITY_COIN_ROUTE_ENERGY'){
    const other=frame.game.players[1],target=other.active;
    while(target.energyCards.length<2){
      const pool=[other.deck,other.hand].find(cards=>cards.some(c=>c.kind==='energy'&&!c.isSpecial));
      if(!pool)return {blocked:'NO_COIN_ABILITY_ENERGY_CHOICES'};
      target.energyCards.push(pool.splice(pool.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);
    }
  }
  if (["ATTACK_OPTIONAL_DRAW_TO_LIMIT","ATTACK_HEAL_OWN_TARGET","ATTACK_DISCARD_DEFENDER_ENERGY",
    "ATTACK_DISCARD_FIELD_BASIC","ATTACK_COIN_DISCARD_DEFENDER_ENERGY","CONTEXT_ATTACK_BONUS","ATTACK_PRIZE_BONUS_RECOIL"].includes(m)) {
    const [own, other] = frame.game.players;
    if (m === "ATTACK_OPTIONAL_DRAW_TO_LIMIT") {
      own.deck.push(...own.hand.splice(Math.max(0,e.plan.limit-1)));
    }
    if(m==='ATTACK_HEAL_OWN_TARGET'){
      const target=e.plan.prism?own.bench.find(c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism)):own.active;
      if(!target)return {blocked:'NO_PRISM_HEAL_TARGET'};
      target.damage=20;
    }
    if (["ATTACK_DISCARD_DEFENDER_ENERGY","ATTACK_COIN_DISCARD_DEFENDER_ENERGY"].includes(m)) {
      const eligible = card => card.kind === "energy" && !!card.isSpecial === e.plan.specialOnly&&(!e.plan.type||card.energyType===e.plan.type);
      if(e.plan.defenderEx&&!E.getReferenceEffectRecord(other.active).name.endsWith('ex'))return {blocked:'NO_EX_DEFENDER_FIXTURE'};
      const zone = [other.deck, other.hand, other.prizeCards].find(cards => cards.some(eligible));
      if (!zone) return {blocked:"NO_DEFENDER_ENERGY_FIXTURE_RESOURCE"};
      other.active.energyCards.push(zone.splice(zone.findIndex(eligible), 1)[0]);
      if (zone === other.prizeCards && other.deck.length) other.prizeCards.push(other.deck.shift());
      if(e.plan.type){
        const wrong=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType!==e.plan.type;
        const otherZone=[other.deck,other.hand].find(z=>z.some(wrong));
        if(!otherZone)return {blocked:'NO_WRONG_TYPE_DEFENDER_ENERGY_FIXTURE'};
        other.active.energyCards.push(otherZone.splice(otherZone.findIndex(wrong),1)[0]);
      }
    }
    if (m === "ATTACK_DISCARD_FIELD_BASIC" && own.bench.length) {
      const energies = own.active.energyCards.filter(card => !card.isSpecial);
      if (energies.length > e.cost.length) {
        const energy = energies.find(card => !e.cost.includes(card.energyType));
        if (energy) own.bench[0].energyCards.push(own.active.energyCards.splice(own.active.energyCards.indexOf(energy),1)[0]);
      }
    }
    if (m === "CONTEXT_ATTACK_BONUS") {
      if (e.plan.predicate === "opponentPoisoned") other.active.statusCondition = "POISONED";
      if (e.plan.predicate === "ownPoisoned") own.active.statusCondition = "POISONED";
      if (e.plan.predicate === "ownDamaged") own.active.damage = 10;
      const side = e.plan.predicate === "ownTool" ? own : e.plan.predicate === "opponentTool" ? other : null;
      if (side) {
        const index = side.deck.findIndex(card => E.getReferenceEffectRecord(card)?.mainPlan?.mechanic === "CIRCULATOR");
        if (index >= 0) side.active.tools.push(side.deck.splice(index,1)[0]);
      }
    }
    if (["CONTEXT_ATTACK_BONUS","ATTACK_PRIZE_BONUS_RECOIL","ATTACK_OPTIONAL_DRAW_TO_LIMIT"].includes(m)) {
      const specials=own.active.energyCards.filter(energy=>energy.isSpecial);
      own.active.energyCards=own.active.energyCards.filter(energy=>!energy.isSpecial);
      own.deck.push(...specials);
    }
  }
  if(m==="ATTACK_ACCELERATE_BASIC_ENERGY"){
    const own=frame.game.players[0],eligible=c=>c.kind==="energy"&&!c.isSpecial&&(!e.plan.type||c.energyType===e.plan.type);
    const targets=(e.plan.target==="self"?[own.active]:e.plan.target==="bench"?own.bench:[own.active,...own.bench]).filter(c=>!e.plan.holderType||E.getReferenceEffectRecord(c).facts.types.includes(e.plan.holderType));
    if(!targets.length)return {blocked:"NO_ACCELERATION_TARGET_FIXTURE"};
    if(e.plan.zone==="discard"){
      for(const zone of [own.deck,own.hand]){
       while(own.discard.filter(eligible).length<e.plan.limit){
        const index=zone.findIndex(eligible);if(index<0)break;
        own.discard.push(zone.splice(index,1)[0]);
       }
      }
    }
    if(!own[e.plan.zone].some(eligible))return {blocked:"NO_ACCELERATION_ENERGY_FIXTURE"};
  }
  if(m==='ATTACK_NAMED_DISCARD_BENCH'){
    const own=frame.game.players[0],plan=e.plan;
    if(own.bench.length>=5||!own.discard.some(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.basic&&(plan.basicAny===true||E.getReferenceEffectRecord(c).name===plan.name||(!plan.name&&plan.maxHp!==undefined))&&(plan.maxHp===undefined||E.getReferenceEffectRecord(c).facts.hp<=plan.maxHp)))return {blocked:'NO_NAMED_DISCARD_BENCH_FIXTURE'};
  }
  if(e.plan.batchSearch){
    const own=frame.game.players[0];
    if(m==='SEARCH_BASIC_TO_BENCH_ATTACK'&&own.bench.length>=5)return {blocked:"NO_BENCH_SEARCH_SPACE"};
    if(!own.deck.some(c=>batchSearchCandidate(c,e.plan)))return {blocked:"NO_EXACT_SEARCH_FIXTURE_RESOURCE"};
  }
  if((['ABILITY_EVOLVE_MULTI_COUNTERS','ABILITY_EVOLVE_OR_KO_MILL','ATTACK_OPTIONAL_RETURN_POKEMON','ATTACK_RETURN_SELF_DECK','ATTACK_SELF_STACK_DISCARD'].includes(m)||(m==='MASS_BOARD_BONUS'&&e.plan.predicate==='evolvedFromThisTurn'||m==='ATTACK_OPPONENT_CHOOSES_DISCARD'&&e.plan.evolvedFrom)||e.proofCounterBoost||e.proofEnergyAura||m==='PASSIVE_CHECKUP_COUNTERS'||m==='PASSIVE_CHECKUP_BURN_BOOST'||m==='ABILITY_COIN_ROUTE_ENERGY'&&e.plan.origin!=='evolve')&&!r.facts.basic){
    const chain=fixtureRequirements.evolvedSourceChain;
    if(!chain)return {blocked:'NO_EVOLVED_SOURCE_FULL_LINE'};
    const own=frame.game.players[0],child=own.active;
    if(child.id!==frame.sourceId)return {blocked:'NO_EVOLVED_SOURCE_PRINT'};
    const initial=Array.from(S.identities(frame.game)),energy=[...(child.energyCards||[])],tools=[...(child.tools||[])];
    const i=own.hand.findIndex(c=>E.getReferenceEffectRecord(c).officialCardId===chain[0]);
    if(i<0)return {blocked:'NO_EVOLVED_SOURCE_BASE'};
    if(fixtureRequirements.evolvedFossilSwitch){
      const root=own.hand[i],benchIndex=own.bench.findIndex(c=>E.getReferenceEffectRecord(c).facts.basic);
      if(benchIndex<0||child.evolutionCards?.length)return {blocked:'NO_EXACT_FOSSIL_OPENING_FIELD'};
      own.active=own.bench.splice(benchIndex,1)[0];
      own.deck.push(...energy,...tools);
      for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','evolutionCards','validationBase','entryWindow','referenceEvolutionWindow'])delete child[key];
      own.hand.push(child);
      const pp=port(frame.game);
      const place={type:'play_item',cardId:root.id};
      if(!pp.dispatch('you',place).ok)return {blocked:'EVOLVED_SOURCE_FOSSIL_ITEM_REJECTED'};
      const placed=pp.getSnapshot(),first=placed.players[0].hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===chain[1]);
      const early={type:'evolve',cardId:first?.id,targetInstanceId:root.id};
      assert(placed.players[0].bench.some(c=>c.id===root.id&&c.referenceFossilBase));
      assert(first&&!pp.dispatch('you',early).ok);
      for(const actor of ['you','ai']){
        const end=E.getLegalActions(pp.getSnapshot(),actor).actions.find(a=>a.type==='end_turn');
        if(!end||!pp.dispatch(actor,end).ok)return {blocked:'EVOLVED_SOURCE_FOSSIL_TURN_REJECTED'};
      }
      const evolved=evolveTeraFixture(pp,chain,false,0,'bench',root.id);
      if(evolved.blocked)return evolved;
      const swap=pp.getSnapshot().players[0].hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===fixtureRequirements.evolvedFossilSwitch);
      if(!swap||!pp.dispatch('you',{type:'play_item',cardId:swap.id,selections:{bench:[root.id]}}).ok)return {blocked:'EVOLVED_SOURCE_FOSSIL_SWITCH_REJECTED'};
      assert.deepEqual(Array.from(S.identities(pp.getSnapshot())),initial);
      return {port:pp,sourceId:root.id,kind};
    }
    const base=own.hand.splice(i,1)[0];
    for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','evolutionCards','validationBase','entryWindow','referenceEvolutionWindow'])delete child[key];
    own.hand.push(child);
    own.active={...base,cardId:base.id,damage:0,enteredTurn:0,energyCards:energy.filter(c=>!c.isSpecial),energies:[],tools};
    own.deck.push(...energy.filter(c=>c.isSpecial));
    let pp=port(frame.game);
    for(let n=1;n<chain.length;n++){
      const current=pp.getSnapshot(),physical=current.players[0].hand.find(c=>E.getReferenceEffectRecord(c).officialCardId===chain[n]);
      if(!physical)return {blocked:'NO_EVOLVED_SOURCE_HAND_PRINT'};
      const action={type:'evolve',cardId:physical.id,targetInstanceId:base.id};
      const early=JSON.parse(JSON.stringify(current));early.players[0].active.enteredTurn=early.turnNumber;
      const denied=port(early);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(early));
      if(!pp.dispatch('you',action).ok)return {blocked:'EVOLVED_SOURCE_ACTION_REJECTED'};
      const now=pp.getSnapshot().players[0].active;
      assert.equal(E.getReferenceEffectRecord(now).officialCardId,chain[n]);
      assert(now.evolutionCards.some(c=>c.id===physical.id));
      if(n+1<chain.length)for(const actor of ['you','ai']){
        const end=E.getLegalActions(pp.getSnapshot(),actor).actions.find(a=>a.type==='end_turn');
        if(!end||!pp.dispatch(actor,end).ok)return {blocked:'EVOLVED_SOURCE_TURN_REJECTED'};
      }
    }
    assert.deepEqual(Array.from(S.identities(pp.getSnapshot())),initial);
    if(m==='PASSIVE_CHECKUP_BURN_BOOST')return burnBoostFixture(pp,base.id,e);
    return m==='PASSIVE_CHECKUP_COUNTERS'?checkupTurnFixture(pp,base.id):{port:pp,sourceId:base.id,kind};
  }
  if(m==='MASS_EFFECT_SEQUENCE'||e.plan.origin==='evolve'){
    const own=frame.game.players[0];
    if((e.plan.steps||[]).some(s=>['healSelf','drain'].includes(s.op))){
      const source=[own.active,...own.bench].find(c=>c.id===frame.sourceId);
      if(source)source.damage=Math.min(source.hp-10,70);
    }
    if(e.plan.origin==='evolve'){
      const eligible=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).name===r.facts.evolvesFrom;
      let parent;
      for(const zone of [own.deck,own.hand,own.bench]){
        const i=zone.findIndex(eligible);
        if(i>=0){parent=zone.splice(i,1)[0];break;}
      }
      if(!parent){const i=own.prizeCards.findIndex(eligible);if(i>=0&&own.deck.length){parent=own.prizeCards[i];own.prizeCards[i]=own.deck.shift();}}
      if(!parent)return {blocked:'NO_PHYSICAL_EVOLUTION_PARENT'};
      const child=own.active;
      if(child.id!==frame.sourceId)return {blocked:'NO_PHYSICAL_EVOLUTION_CHILD'};
      const healDiscard=e.plan.discardHealedEnergy===true;
      const inheritedEnergy=healDiscard?[...(child.energyCards||[])]:[],inheritedTools=healDiscard?[...(child.tools||[])]:[];
      if(healDiscard&&child.evolutionCards?.length)return {blocked:'HEAL_DISCARD_UNEXPECTED_SYNTHETIC_STACK'};
      for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','evolutionCards','validationBase','entryWindow'])delete child[key];
      own.hand.push(child);
      own.active={...parent,cardId:parent.id,damage:0,enteredTurn:0,energyCards:inheritedEnergy,energies:[],tools:inheritedTools};
      if(healDiscard){
        const excluded=own.bench.find(c=>E.getReferenceEffectRecord(c).facts.basic);
        if(!excluded)return {blocked:'NO_HEAL_DISCARD_EXCLUDED_BENCH'};
        const attach=mon=>{
          const zone=[own.deck,own.hand].find(z=>z.some(c=>c.kind==='energy'));
          if(!zone)return false;
          mon.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'),1)[0]);return true;
        };
        if((!own.active.energyCards.length&&!attach(own.active))||(!excluded.energyCards.length&&!attach(excluded)))return {blocked:'NO_HEAL_DISCARD_ENERGY'};
        own.active.damage=Math.min(30,own.active.hp-10);excluded.damage=Math.min(10,excluded.hp-10);
        if(own.active.damage<=0||excluded.damage<=0)return {blocked:'NO_HEAL_DISCARD_DAMAGE'};
      }
      let pp=port(frame.game);
      if(e.plan.requiresTera&&fixtureRequirements.teraChain){
        const tera=evolveTeraFixture(pp,fixtureRequirements.teraChain);
        if(tera.blocked)return tera;
        pp=tera.port;
      }
      const action={type:'evolve',cardId:child.id,targetInstanceId:parent.id};
      if(e.plan.requiresTera){
        const early=JSON.parse(JSON.stringify(pp.getSnapshot()));early.players[0].active.enteredTurn=early.turnNumber;
        const invalid=port(early);assert.equal(invalid.dispatch('you',action).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(early));
      }
      if(!pp.dispatch('you',action).ok)return {blocked:'EVOLUTION_FIXTURE_ACTION_REJECTED'};
      const now=pp.getSnapshot().players[0].active;
      if(E.getReferenceEffectRecord(now).officialCardId!==r.officialCardId)return {blocked:'EVOLUTION_FIXTURE_PRINT_MISMATCH'};
      return {port:pp,sourceId:now.id,kind};
    }
  }
  if(kind==='ability'&&e.plan.selfBenchOnly){
    const own=frame.game.players[0];
    if(own.active?.id===frame.sourceId){
      if(!own.bench.length)return {blocked:'NO_SELF_SWITCH_BENCH_FIXTURE'};
      const index=e.plan.requiresOwnMega?own.bench.findIndex(c=>!verifiedMegaRecord(E.getReferenceEffectRecord(c))):0;
      if(index<0)return {blocked:'NO_NON_MEGA_SWITCH_ACTIVE_FIXTURE'};
      [own.active,own.bench[index]]=[own.bench[index],own.active];
    }
    if(!own.bench.some(c=>c.id===frame.sourceId))return {blocked:'NO_SELF_SWITCH_SOURCE'};
    if(e.plan.requiresOwnMega){
      if(verifiedMegaRecord(E.getReferenceEffectRecord(own.active))){
        const index=own.bench.findIndex(c=>c.id!==frame.sourceId&&!verifiedMegaRecord(E.getReferenceEffectRecord(c)));
        if(index<0)return {blocked:'NO_NON_MEGA_SWITCH_ACTIVE_FIXTURE'};
        [own.active,own.bench[index]]=[own.bench[index],own.active];
      }
      if(!own.bench.some(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))))return {blocked:'NO_OWN_MEGA_SWITCH_FIXTURE'};
    }
  }
  if(kind==='ability'&&e.plan.origin==='activeEntry'){
    const own=frame.game.players[0];
    if(own.active?.id!==frame.sourceId||!own.bench.length)return {blocked:'NO_ACTIVE_ENTRY_FIXTURE'};
    const source=own.active;
    [own.active,own.bench[0]]=[own.bench[0],source];
    const swap=c=>c.cardType==='ITEM'&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='SWITCH';
    if(!own.hand.some(swap)){
      const i=own.deck.findIndex(swap);if(i<0)return {blocked:'NO_ACTIVE_ENTRY_SWITCH_ITEM'};
      own.hand.push(own.deck.splice(i,1)[0]);
    }
    const item=own.hand.find(swap),replay=port(frame.game);
    const moved=replay.dispatch('you',{type:'play_item',cardId:item.id,selections:{bench:[source.id]}});
    if(!moved.ok)return {blocked:'ACTIVE_ENTRY_SWITCH_REJECTED'};
    frame.game=replay.getSnapshot();
  }
  if(kind==='ability'&&e.plan.requiresPlayedSupporter){
    const own=frame.game.players[0],plan=e.plan;
    if(frame.game.turnNumber<=1)return {blocked:'NO_LEGAL_SUPPORTER_TURN_FIXTURE'};
    const supporter=own.hand.find(c=>E.getReferenceEffectRecord(c)?.category==='supporter'&&E.getReferenceEffectRecord(c)?.name===plan.requiresPlayedSupporter);
    if(!supporter)return {blocked:'NO_NAMED_SUPPORTER_FIXTURE'};
    const replay=port(frame.game),option=replay.getHandOptions('you',supporter.id).find(o=>o.ok&&o.action?.type==='play_supporter');
    if(!option||!replay.dispatch('you',option.action).ok)return {blocked:'NAMED_SUPPORTER_ACTION_REJECTED'};
    frame.game=replay.getSnapshot();
    const side=frame.game.players[0];
    if(plan.mechanic==='HAND_LIMIT_DRAW_ABILITY'&&side.hand.length>=plan.limit)return {blocked:'NO_NAMED_SUPPORTER_DRAW_SPACE'};
    if(plan.mechanic==='MASS_ENERGY_ROUTE'&&!side.deck.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type))return {blocked:'NO_NAMED_SUPPORTER_ROUTE_ENERGY'};
  }
  if(m==='ADRENA_BRAIN'&&e.plan.sharedWording){
    const own=frame.game.players[0],source=[own.active,...own.bench].find(c=>c.id===frame.sourceId);
    if(!source||source.hp<=30||!own.bench.length)return {blocked:'NO_COUNTER_MOVE_HOLDER_FIXTURE'};
    source.damage=20;
    if(!e.plan.ownRocket&&!source.energyCards.some(c=>!c.isSpecial&&c.energyType==='悪')){
      const zone=[own.deck,own.hand].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType==='悪'));
      if(!zone)return {blocked:'NO_ADRENA_DARK_ENERGY'};
      source.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType==='悪'),1)[0]);
      source.energies=source.energyCards.map(c=>c.energyType);
    }
  }
  if(m==='TRAINER_ATTACK_PRIZE_BONUS'){
    if(!fixtureRequirements.prizeBonusLines)return {blocked:'NO_PRIZE_BONUS_LINES'};
    let setup=port(frame.game);
    for(const line of fixtureRequirements.prizeBonusLines)if(line.chain.length>1){
      const evolved=evolveTeraFixture(setup,line.chain,false,0,line.zone);
      if(evolved.blocked)return evolved;setup=evolved.port;
    }
    frame.game=setup.getSnapshot();
    const own=frame.game.players[0],other=frame.game.players[1],attacker=E.getReferenceEffectRecord(own.active);
    if(!(Number(attacker.attacks[fixtureRequirements.prizeBonusAttack]?.damage)>0))return {blocked:'NO_PRIZE_BONUS_REAL_ATTACK'};
    for(const [type,count] of fixtureRequirements.prizeBonusCosts)for(let i=0;i<count;i++){
      const zone=['deck','hand','discard'].find(z=>own[z].some(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type));
      if(!zone)return {blocked:'NO_PRIZE_BONUS_PHYSICAL_ENERGY'};
      const index=own[zone].findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
      own.active.energyCards.push(own[zone].splice(index,1)[0]);
    }
    if(e.plan.opponentPrizes!==undefined){
      other.hand.push(...other.prizeCards.splice(0,other.prizeCards.length-e.plan.opponentPrizes));other.prizes=other.prizeCards.length;other.prizeSlots=other.prizeCards.map(c=>c.id);
    }
    if(!other.bench.length)return {blocked:'NO_PRIZE_BONUS_OPPONENT_BENCH'};
    other.active.damage=Math.max(0,other.active.hp-10);
    frame.game.manualPrizeSelection=true;own.prizeSlots=own.prizeCards.map(c=>c.id);
  }
  if(m==='TRAINER_STAGE_CHANGE'&&e.plan.mode==='attackSearch'){
    const [own]=frame.game.players,base=E.getReferenceEffectRecord(own.active);
    if(!own.deck.some(c=>{const child=E.getReferenceEffectRecord(c);return child?.category==='pokemon'&&child.facts.stage===base.facts.stage+1&&child.facts.evolvesFrom===base.name;}))return {blocked:'NO_ATTACK_EVOLUTION_CHILD_IN_DECK'};
  }else if(m==='TRAINER_STAGE_CHANGE'){
    const chain=fixtureRequirements.stageChangeChain;
    if(!chain)return {blocked:'NO_STAGE_CHANGE_CHAIN'};
    const mode=e.plan.mode;
    if(mode==='devolve'){
      const setup=evolveTeraFixture(port(frame.game),chain,false,0,'bench');
      if(setup.blocked)return setup;
      frame.game=setup.port.getSnapshot();
      const target=frame.game.players[0].bench.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===chain.at(-1));
      if(!target)return {blocked:'NO_DEVOLUTION_TARGET'};
      target.referenceExAttackProtection={opponentTurn:frame.game.turnNumber+1};target.damage=10;
    }else{
      const target=frame.game.players[0].active;
      if(E.getReferenceEffectRecord(target)?.officialCardId!==chain[0])return {blocked:'NO_EVOLUTION_BASE_TARGET'};
      target.damage=10;
      if(mode==='search')target.enteredTurn=frame.game.turnNumber;
      else target.enteredTurn=0;
      if(frame.game.turnNumber<=2&&mode==='skip')return {blocked:'NO_LEGAL_CANDY_TURN'};
    }
  }
  if(m==='MASS_BOARD_BONUS'&&e.plan.predicate==='previousAttackDamageKnockout'){
    const g=frame.game,[own,other]=g.players,source=own.active;
    if(source?.id!==frame.sourceId)return {blocked:'NO_REVENGE_SOURCE_FIXTURE'};
    const i=own.bench.findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===fixtureRequirements.previousAttackKoVictim);
    if(i<0||E.getReferenceEffectRecord(other.active)?.officialCardId!==fixtureRequirements.previousAttackKoReply)return {blocked:'NO_EXACT_REVENGE_FIELD'};
    const victim=own.bench[i],targetId=victim.id,sourceId=source.id;
    if(victim.tools.length||victim.statusCondition||victim.referenceExtraStatuses?.length)return {blocked:'NO_CLEAN_REVENGE_VICTIM'};
    [own.active,own.bench[i]]=[victim,source];victim.damage=victim.hp-10;
    const printed=E.getReferenceEffectRecord(other.active),index=fixtureRequirements.previousAttackKoIndex,reply=printed.attacks[index];
    if(!reply||!payExactFixtureAttack(other,other.active,reply))return {blocked:'NO_REVENGE_REPLY_PAYMENT'};
    g.manualPrizeSelection=false;
    const replay=port(g);
    const initial=Array.from(S.identities(replay.getSnapshot()));
    if(!replay.dispatch('you',{type:'end_turn'}).ok)return {blocked:'NO_REVENGE_PRIOR_TURN'};
    const aiStart=replay.getSnapshot(),attack=E.getLegalActions(aiStart,'ai').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===index);
    if(!attack||!replay.dispatch('ai',attack).ok)return {blocked:'NO_REVENGE_PRIOR_ATTACK'};
    let result=replay.getSnapshot();
    if(result.pendingReferenceChoice?.kind==='PROMOTE'&&result.pendingReferenceChoice.playerId==='you'){
     if(!replay.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:sourceId}).ok)return {blocked:'NO_REVENGE_SOURCE_PROMOTION'};
     result=replay.getSnapshot();
    }
    if(result.turnPlayer!=='you'||result.turnNumber!==aiStart.turnNumber+1||result.players[0].active?.id!==sourceId||result.status==='finished')return {blocked:'NO_REVENGE_NEXT_TURN_FIXTURE'};
    const events=result.history.slice(aiStart.history.length);
    assert(events.some(h=>h.player==='ai'&&h.details?.command==='DAMAGE'&&h.details.targetInstanceId===targetId&&h.details.amount>=10));
    assert(events.some(h=>h.player==='ai'&&h.details?.mechanic==='ATTACK_DAMAGE_KO_CAUSE'&&h.details.targetInstanceId===targetId));
    assert(events.some(h=>h.type==='knockout'&&h.details?.targetPlayerId==='you'&&h.details.referenceKnockoutInstanceId===targetId));
    assert.deepEqual(Array.from(S.identities(result)),initial);
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(result));
    frame.game=result;
  }
  if(m==='PASSIVE_CHECKUP_SLEEP_HEAL'){
    const holder=frame.game.players[0].active;
    holder.damage=Math.min(80,holder.hp-10);holder.statusCondition='ASLEEP';
    frame.game.referenceRngState=682;
    return checkupTurnFixture(port(frame.game),frame.sourceId);
  }
  if(e.plan.firstTurnAllowed||e.proofOpeningAttack||m==='PASSIVE_EARLY_EVOLUTION')frame.game.turnNumber=1;
  if(m==='ATTACK_SUPPORTER_LOCK')frame.game.turnNumber=2;
  if(m==='ABILITY_COIN_CHOOSE_STATUS')frame.game.referenceRngState=0;
  if(m==='ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS'){
    const active=frame.game.players[0].active;
    if(!active||active.hp<=30)return {blocked:'NO_ENTRY_HEAL_TARGET'};
    active.damage=Math.min(active.hp-10,50);
    active.statusCondition='BURNED';
    active.referenceExtraStatuses=['POISONED'];
  }
  if(e.plan.requiresOwnStadium){
    const game=frame.game,own=game.players[0];
    const index=own.deck.findIndex(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='JAMMING');
    if(index<0||game.stadium)return {blocked:'NO_OWN_STADIUM_ABILITY_FIXTURE'};
    game.stadium=own.deck.splice(index,1)[0];
    game.stadiumOwner=own.id;
  }
  if(fixtureRequirements.publicCopyEvolutionChain){
    const evolved=evolveTeraFixture(port(frame.game),fixtureRequirements.publicCopyEvolutionChain,e.plan.publicScope==='opponentTera',1,'active');
    if(evolved.blocked)return evolved;
    frame.game=evolved.port.getSnapshot();
  }
  if(m==='ATTACK_DEFERRED_COPY'&&e.plan.publicScope==='opponentFieldEmptyHand'){
    const own=frame.game.players[0];
    own.deck.push(...own.hand.splice(0));
  }
  if(m==='ATTACK_DEFERRED_COPY'&&e.plan.scope==='coinOpponentActive')frame.game.referenceRngState=0;
  if(fixtureRequirements.copyTopPrint){
    const deck=frame.game.players[0].deck,index=deck.findIndex(c=>E.getReferenceEffectRecord(c)?.officialCardId===fixtureRequirements.copyTopPrint);
    if(index<0)return {blocked:'NO_PHYSICAL_COPY_TOP_PRINT'};
    deck.unshift(...deck.splice(index,1));
  }
  if(m==='ATTACK_SWITCH_THEN_DAMAGE'&&e.plan.supporterName){
    const [own,other]=frame.game.players;
    const supporter=own.hand.find(c=>E.getReferenceEffectRecord(c)?.name===e.plan.supporterName);
    if(!supporter)return {blocked:'NO_FORCED_SWITCH_SUPPORTER'};
    const limit=E.getReferenceEffectRecord(supporter).mainPlan.limit;
    if(other.hand.length<=limit&&other.deck.length)
      other.hand.push(...other.deck.splice(0,limit+1-other.hand.length));
    const replay=port(frame.game);
    const option=replay.getHandOptions('you',supporter.id).find(o=>o.ok&&o.action?.type==='play_supporter');
    if(!option||!replay.dispatch('you',option.action).ok)return {blocked:'FORCED_SWITCH_SUPPORTER_REJECTED'};
    const choice=replay.getSnapshot().pendingReferenceChoice;
    if(choice?.kind!=='TRAINER_HAND_TRIM'||choice.playerId!==other.id||
       !replay.dispatch(other.id,{type:'resolve_reference_choice',handCardId:choice.options[0]}).ok||
       replay.getSnapshot().pendingReferenceChoice)
      return {blocked:'FORCED_SWITCH_SUPPORTER_TRIM_REJECTED'};
    frame.game=replay.getSnapshot();
  }
  const p = port(frame.game);
  if(m==='PASSIVE_CHECKUP_BURN_BOOST')return burnBoostFixture(p,frame.sourceId,e);
  if(m==='PASSIVE_CHECKUP_COUNTERS')return checkupTurnFixture(p,frame.sourceId);
  if(kind==='ability'&&e.plan.origin==='bench'){
    if(!p.dispatch('you',{type:'bench_basic',cardId:frame.sourceId}).ok)return {blocked:'BENCH_ENTRY_FIXTURE_ACTION_REJECTED'};
    // The real entry action opens the window. A subsequent harmless action
    // must close it; verify this independently without mutating the fixture.
  }
  if (m === "MEOWTH_ENTRY")
    assert(
      p.dispatch("you", { type: "bench_basic", cardId: frame.sourceId }).ok,
    );
  if (["SKYLINE", "FAIRY_ZONE"].includes(m))
    return {
      port: p,
      sourceId: frame.sourceId,
      kind,
      option: p
        .getHandOptions("you", frame.sourceId)
        .find((o) => o.action.type === "bench_basic"),
    };
  return { port: p, sourceId: frame.sourceId, kind, ...(e.proofTeamBoost?{boostBasePhysical}:{}), ...(frame.retreatBasicSnapshot?{retreatBasicSnapshot:frame.retreatBasicSnapshot}:{}) };
}
// Independent expected damage for the attack slot, not the ability slot.
 // Ability-slot proofs already pass their explicit positive/negative amounts.
function printedAttackConditionalBonus(before){
  const [own,other]=before.players,holder=own.active,attacker=E.getReferenceEffectRecord(holder),defender=E.getReferenceEffectRecord(other.active);
  const stadium=before.stadium&&E.getReferenceEffectRecord(before.stadium)?.mainPlan?.mechanic;
  const suppressed=r=>stadium==='WATCHTOWER'&&r.facts.types.includes('無色')||stadium==='SUPPRESS_RULE_ABILITIES'&&r.facts.rulePokemon;
  if(suppressed(attacker))return 0;
  let bonus=0;
  for(const ability of attacker.abilities){
    const plan=ability.plan;
    if(plan?.mechanic!=='PASSIVE_CONDITIONAL_DAMAGE'||!['attachedEnergy','handCountsEqual'].includes(plan.mode))continue;
    if(!suppressed(defender)&&defender.abilities.some(a=>a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'&&a.plan.exceptAbilityName!==ability.name))continue;
    if(plan.mode==='attachedEnergy'){
      // The ordinary VANILLA_DAMAGE fixture removes special energies. Refuse
      // an ambiguous fixture rather than treating a special card as basic.
      assert(!(holder.energyCards||[]).some(c=>c.isSpecial),'CONDITIONAL_ATTACK_PROOF_REQUIRES_BASIC_ENERGY');
      if((holder.energyCards||[]).some(c=>c.kind==='energy'&&c.energyType===plan.type))bonus+=plan.amount;
    }else if(own.hand.length===other.hand.length)bonus+=plan.amount;
  }
  return bonus;
}
function verifyPrintedAttack(before, after, effect, amount, reduction = 0) {
  const [own, opponent] = before.players;
  const attacker = E.getReferenceEffectRecord(own.active);
  const defender = E.getReferenceEffectRecord(opponent.active);
  const hasType = rule => rule?.types.some(type => attacker.facts.types.includes(type));
  if (!effect.plan.skipWeakness && hasType(defender.facts.weakness)) amount *= 2;
  if (!effect.plan.skipResistance && hasType(defender.facts.resistance))
    amount = Math.max(0, amount + Number(defender.facts.resistance.value.replace("－", "-")));
  amount = Math.max(0, amount - reduction);
  const changes = after.history.slice(before.history.length);
  assert(changes.some(event => event.type === "attack" &&
    event.details.effectId === effect.effectId &&
    event.details.referenceOfficialCardId === (effect.evolutionSourceOfficialCardId||attacker.officialCardId)));
  assert(changes.some(event => event.details?.command === "DAMAGE" &&
    event.details.targetInstanceId === opponent.active.id && event.details.amount === amount));
}

function effectOption(t, e) {
  if (t.option) return t.option;
  e = t.trigger || e;
  const p = t.port;
  if (t.kind === "ability") {
    const inHand = p.getSnapshot().players[0].hand.some(card => card.id === t.sourceId);
    const options = inHand ? p.getHandOptions("you", t.sourceId) : p.getPokemonActions("you", t.sourceId);
    return options.find(o => o.kind === "ability" && o.action.abilityId === e.effectId);
  }
  if (t.kind === "attack") {
    return p.getPokemonActions("you", t.sourceId)
      .find(o => o.kind === "attack" && o.action.attackIndex === e.effectIndex);
  }
  return p.getHandOptions("you", t.sourceId).find(o => o.ok);
}
function verifyCheckupCounters(t,e){
 const p=t.port,start=p.getSnapshot(),plan=e.plan,owner=start.players[0];
 const holder=owner.active,print=E.getReferenceEffectRecord(holder);
 assert.equal(holder.id,t.sourceId);assert(print.abilities.some(a=>a.effectId===e.effectId));
 const field=side=>[side.active,...side.bench];
 const wanted=plan.target==='opponentBasic'
  ?field(start.players[1]).filter(c=>E.getReferenceEffectRecord(c).facts.basic)
  :start.players.flatMap(field).filter(c=>{const r=E.getReferenceEffectRecord(c);return r.name!==plan.exceptName&&r.abilities.length;});
 assert(wanted.length>=2&&wanted.every(c=>c.hp-c.damage>plan.amount*10));
 const auditTurn=(from,side,end)=>{
  const rows=end.history.slice(from.history.length).filter(ev=>ev.details?.mechanic===plan.mechanic&&ev.details.effectId===e.effectId&&ev.details.sourceInstanceId===holder.id);
  assert.deepEqual(Array.from(rows,ev=>ev.details.targetInstanceId).sort(),Array.from(wanted,c=>c.id).sort());
  assert(rows.every(ev=>ev.player===owner.id&&ev.details.counterCount===plan.amount&&ev.details.sourceOfficialCardId===print.officialCardId));
  for(const card of from.players.flatMap(field)){
   const changed=end.players.flatMap(field).find(c=>c.id===card.id);
   assert(changed,'CHECKUP_FIXTURE_MOVED_TARGET');
   assert.equal(changed.damage-card.damage,wanted.some(c=>c.id===card.id)?plan.amount*10:0);
  }
  assert.equal(end.turnNumber,from.turnNumber+1);
  assert.notEqual(end.turnPlayer,side);
  assert.deepEqual(Array.from(S.identities(from)),Array.from(S.identities(end)));
 };
 const invalid={type:'use_ability',sourceInstanceId:holder.id,abilityId:e.effectId};
 assert.equal(p.dispatch('you',invalid).ok,false);
 assert.equal(p.dispatch('ai',t.option.action).ok,false);
 assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(start));
 for(const side of ['you','ai']){
  const before=p.getSnapshot(),action=E.getLegalActions(before,side).actions.find(a=>a.type==='end_turn');
  assert(action&&p.canDispatch(side,action)&&p.dispatch(side,action).ok);
  const end=p.getSnapshot();auditTurn(before,side,end);
  assert(p.restoreSession(p.getResumeSnapshot()).ok);
  assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(end));
 }
 if(plan.activeOnly){
  const benched=structuredClone(start),own=benched.players[0];
  [own.active,own.bench[0]]=[own.bench[0],own.active];
  const negative=port(benched);
  assert(negative.dispatch('you',t.option.action).ok);
  const end=negative.getSnapshot();
  assert(!end.history.slice(benched.history.length).some(ev=>ev.details?.effectId===e.effectId));
  assert.deepEqual(Array.from(S.identities(benched)),Array.from(S.identities(end)));
 }
 return {status:'SUCCEEDED',checks:['LEGAL_ACTION_OR_PASSIVE_GUARD','INVALID_ACTION_ROLLBACK','AI_UI_LEGAL_PARITY','PHYSICAL_CARD_CONSERVATION','EXACT_SAVE_RESTORE']};
}
function verifyCheckupSleepHeal(t,e){
 const start=t.port.getSnapshot(),holder=start.players[0].active;
 assert(holder.id===t.sourceId&&holder.statusCondition==='ASLEEP'&&holder.damage>0);
 for(const [status,seed,wantHeal] of [['ASLEEP',682,true],['ASLEEP',0,false],[null,682,false]]){
  const before=structuredClone(start);
  before.players[0].active.statusCondition=status;before.referenceRngState=seed;
  const p=port(before),action=t.option.action;
  const invalid={type:'use_ability',sourceInstanceId:holder.id,abilityId:e.effectId};
  assert.equal(p.dispatch('you',invalid).ok,false);assert.equal(p.dispatch('ai',action).ok,false);
  assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(before));
  assert(E.getLegalActions(before,'you').actions.some(a=>a.type==='end_turn')&&p.dispatch('you',action).ok);
  const end=p.getSnapshot(),actual=end.players[0].active;
  assert.equal(actual.id,holder.id);assert.equal(actual.damage,wantHeal?0:holder.damage);
  assert.equal(actual.statusCondition,wantHeal?'ASLEEP':null);
  const events=end.history.slice(before.history.length);
  const flips=events.filter(ev=>ev.details?.command==='CHECKUP_COIN_FLIP'&&ev.details.targetInstanceId===holder.id);
  assert.equal(flips.length,status?1:0);
  if(status)assert.equal(flips[0].details.heads,!wantHeal);
  assert.equal(events.filter(ev=>ev.details?.effectId===e.effectId&&ev.details.amount===holder.damage).length,wantHeal?1:0);
  assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
  assert(p.restoreSession(p.getResumeSnapshot()).ok);
  assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(end));
 }
 return {status:'SUCCEEDED',checks:['LEGAL_ACTION_OR_PASSIVE_GUARD','INVALID_ACTION_ROLLBACK','AI_UI_LEGAL_PARITY','PHYSICAL_CARD_CONSERVATION','EXACT_SAVE_RESTORE']};
}
function verifyCase(t, e, captureBrowserProof) {
  if (t.blocked) return { status: "BLOCKED", reason: t.blocked };
  if(t.koReturnProof){
    const initial=t.port.getSnapshot(),trace=[],scenarios=[];
    for(const mode of ['lethal','nonlethal','protected']){
      const start=structuredClone(initial),mon=start.players[1].active;
      if(mode!=='lethal')mon.damage=0;
      if(mode==='protected')mon.referenceProtection={opponentTurn:start.turnNumber};
      const q=port(start),before=q.getSnapshot(),holder=before.players[1].active;
      const option=q.getPokemonActions('you',before.players[0].active.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action?.attackIndex===t.trigger.effectIndex);
      assert(option&&q.canDispatch('you',option.action));
      assert(E.getLegalActions(before,'you').actions.some(a=>JSON.stringify(a)===JSON.stringify(option.action)));
      const stack=[holder.id,...holder.evolutionCards.map(c=>c.id)],attached=[...holder.energyCards,...holder.tools].map(c=>c.id);
      assert(stack.length===3&&attached.length>=2);
      assert(q.dispatch('you',option.action).ok);
      const after=q.getSnapshot(),side=after.players[1],events=after.history.slice(before.history.length);
      const returns=events.filter(h=>h.details?.mechanic==='PASSIVE_ATTACK_KO_RETURN_POKEMON'&&h.details.command==='ADD_TO_HAND'&&h.details.effectId===e.effectId);
      assert.equal(returns.length,mode==='lethal'?1:0);
      if(mode==='lethal'){
        assert(stack.every(id=>side.hand.some(c=>c.id===id)&&!side.discard.some(c=>c.id===id)));
        assert(attached.every(id=>side.discard.some(c=>c.id===id)&&!side.hand.some(c=>c.id===id)));
        assert(![side.active,...side.bench].some(c=>c?.id===holder.id));
        assert(events.some(h=>h.type==='knockout'&&h.details?.cardId===holder.id));
        assert.equal(after.pendingPrizeSelection?.count,holder.prizeCount);
      }else{
        assert(side.active?.id===holder.id);
        if(mode==='protected')assert.equal(side.active.damage,holder.damage);
      }
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.deepEqual(q.getSnapshot(),after);
      trace.push({before,after,actor:'you',action:option.action,option,ok:true});
      scenarios.push({mode,stack,attached});
    }
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios}};
  }
  if(t.koSearchAbility){
    const before=t.port.getSnapshot(),defender=before.players[1].active,action=t.option.action;
    assert(t.port.dispatch('you',action).ok);
    const pending=t.port.getSnapshot(),choice=pending.pendingReferenceChoice;
    assert(choice?.kind==='TOOL_KO_SEARCH'&&choice.abilityEffectId===e.effectId&&choice.playerId==='ai'&&choice.holderId===defender.id);
    assert(choice.options.length>0&&!choice.options.includes(null));
    const picked=choice.options[0];
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    assert(t.port.dispatch('ai',{type:'resolve_reference_choice',deckCardId:picked}).ok);
    const after=t.port.getSnapshot();
    assert(after.players[1].hand.some(c=>c.id===picked));
    assert(!after.players[1].deck.some(c=>c.id===picked));
    assert(after.history.slice(before.history.length).some(h=>h.player==='ai'&&h.details?.command==='SHUFFLE_DECK'));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    for(const protect of [false,true]){
      const negative=structuredClone(before);negative.players[1].active.damage=0;
      if(protect)negative.players[1].active.referenceProtection={opponentTurn:negative.turnNumber};
      const q=port(negative);assert(q.dispatch('you',action).ok);
      assert(q.getSnapshot().pendingReferenceChoice?.abilityEffectId!==e.effectId);
    }
    return {status:'SUCCEEDED',details:{selected:1,privateSearch:true,nonLethalRejected:true,zeroDamageRejected:true,restored:true}};
  }
  if(t.energyAura){
    const before=t.port.getSnapshot(),own=before.players[0],mon=own.active,action=t.option.action;
    assert.equal(mon.energyCards.length,2);
    assert.equal(mon.energies.length,4);
    assert(mon.energies.every(x=>x===e.plan.energyType));
    assert(t.port.canDispatch('you',action));
    assert(E.getLegalActions(before,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
    const fewer=structuredClone(before),side=fewer.players[0];
    side.deck.push(side.active.energyCards.pop());side.active.energies=[e.plan.energyType,e.plan.energyType];
    const denied=port(fewer);assert.equal(denied.canDispatch('you',action),false);
    assert(t.port.dispatch('you',action).ok);
    const after=t.port.getSnapshot();
    assert(after.history.slice(before.history.length).some(h=>h.type==='attack'&&h.details?.effectId===t.trigger.effectId));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    assert.deepEqual(t.port.getSnapshot(),after);
    return {status:'SUCCEEDED',details:{basicCards:2,providedUnits:4,insufficientEnergyRejected:true,restored:true}};
  }
  const exactAttackProof = require("../../tests/fixtures/attack-final-worker-integration-20261202.cjs").verify(E,t,e);
  if(exactAttackProof)return exactAttackProof;
  if(t.pokemonHandLock){
    const trace=t.pokemonHandLock.map(step=>{
      const q=port(step.before),action=step.action;
      const listed=E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&
        a.cardId===action.cardId&&a.targetInstanceId===action.targetInstanceId);
      const enabled=Boolean(step.option&&(step.option.ok??step.option.enabled));
      assert.equal(q.canDispatch('you',action),step.ok);
      assert.equal(listed,step.ok);
      assert.equal(enabled,step.ok);
      const result=q.dispatch('you',action);
      assert.equal(result.ok,step.ok);
      const after=q.getSnapshot();
      if(!step.ok)assert.equal(JSON.stringify(after),JSON.stringify(step.before));
      else{
        const own=after.players[0];
        const entered=action.type==='bench_basic'?own.bench.some(c=>c.id===action.cardId):
          own.active.evolutionCards.some(c=>c.id===action.cardId);
        assert(entered);
      }
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({type:s.action.type,allowed:s.ok}))}};
  }
  if(t.trainerImmunity){
    const trace=t.trainerImmunity.map(step=>{
      const q=port(step.before),action=step.action;
      assert(q.canDispatch('you',action));
      const legal=E.getLegalActions(step.before,'you').actions;
      assert(legal.some(a=>a.type===action.type&&a.cardId===action.cardId&&
        a.selections?.bench?.length===1&&a.selections.bench[0]===step.targetId),'TRAINER_IMMUNITY_AI_TARGET_MISSING');
      assert(q.dispatch('you',action).ok);
      const after=q.getSnapshot();
      assert.equal(after.players[1].active.id,step.prevented?step.before.players[1].active.id:step.targetId);
      assert(after.players[0].discard.some(c=>c.id===action.cardId));
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after,ok:true};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({type:s.action.type,prevented:s.prevented}))}};
  }
  if(t.retreatCoin){
    const trace=t.retreatCoin.map(step=>{
      const q=port(step.before),action=step.action,own=step.before.players[0];
      assert(q.canDispatch('you',action));
      assert(E.getLegalActions(step.before,'you').actions.some(a=>a.type==='retreat'&&
        a.benchInstanceId===action.benchInstanceId&&a.energyIds?.join()===action.energyIds.join()));
      assert(q.dispatch('you',action).ok);
      const after=q.getSnapshot(),next=after.players[0];
      const coins=after.history.slice(step.before.history.length).filter(ev=>ev.details?.command==='COIN_FLIP');
      assert.equal(coins.length,step.heads===null?0:1);
      if(coins.length)assert.equal(coins[0].details.heads,step.heads);
      assert.equal(next.active.id,step.heads===false?own.active.id:action.benchInstanceId);
      if(step.heads===false){
        assert(next.active.energyCards.some(c=>action.energyIds.includes(c.id)));
        assert(after.history.some(ev=>ev.details?.effectId===e.effectId&&ev.details.retreatFailed));
      }else assert(next.discard.some(c=>action.energyIds.includes(c.id)));
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({heads:s.heads}))}};
  }
  if(t.minimumDamageImmunity){
    const trace=t.minimumDamageImmunity.map(step=>{
      const q=port(step.before),action=step.action,target=step.before.players[1].active;
      assert(q.canDispatch('you',action));
      assert(E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
      assert(q.dispatch('you',action).ok);
      const after=q.getSnapshot(),events=after.history.slice(step.before.history.length);
      const prevented=step.amount>=step.threshold;
      const damage=events.find(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===target.id);
      assert.equal(damage?.details.amount,prevented?0:step.amount);
      assert.equal(events.some(ev=>ev.details?.mechanic==='PASSIVE_MIN_DAMAGE_IMMUNITY'&&
        ev.details.targetInstanceId===target.id&&ev.details.amount===step.amount),prevented);
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({expected:s.amount>=s.threshold?0:s.amount}))}};
  }
  if(t.fieldAura){
    const trace=t.fieldAura.map(step=>{
      const q=port(step.before),action=step.action,[own,other]=step.before.players;
      assert(q.canDispatch('you',action));
      assert(E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
      assert(q.dispatch('you',action).ok);
      const after=q.getSnapshot(),events=after.history.slice(step.before.history.length);
      if(e.plan.mechanic==='PASSIVE_OPPONENT_RETURN_LOCK'){
        const returned=after.players[0].hand.map(c=>c.id);
        const physical=[own.active,...own.active.energyCards,...own.active.tools];
        assert(physical.every(c=>returned.includes(c.id)===!step.holders));
        assert.equal(events.some(ev=>ev.details?.mechanic===e.plan.mechanic&&ev.details.prevented),Boolean(step.holders));
      }else{
        const damages=events.filter(ev=>ev.details?.command==='DAMAGE').map(ev=>ev.details);
        assert.equal(damages.find(ev=>ev.targetInstanceId===other.bench[0].id)?.amount,
          step.amount+(step.holders?e.plan.amount:0));
        const active=damages.find(ev=>ev.targetInstanceId===other.active.id);
        if(step.baseDamage>0)assert(active&&active.amount>0);
        else assert(!active);
      }
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({holders:s.holders}))}};
  }
  if(t.namedTeamAttackCost){
    const trace=t.namedTeamAttackCost.map(step=>{
      const q=port(step.before),action=step.action;
      const listed=E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex);
      assert.equal(listed,step.ok);
      assert.equal(q.canDispatch('you',action),step.ok);
      assert.equal(Boolean(step.option.ok??step.option.enabled),step.ok);
      assert.equal(q.dispatch('you',action).ok,step.ok);
      const after=q.getSnapshot();
      if(step.ok)assert(after.history.some(ev=>ev.type==='attack'&&ev.details?.referenceOfficialCardId===step.expectedPrint));
      else assert.equal(JSON.stringify(after),JSON.stringify(step.before));
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({allowed:s.ok}))}};
  }
  if(t.benchEvolutionSuppression){
    const trace=t.benchEvolutionSuppression.map(step=>{
      const q=port(step.before),action=step.action;
      assert.equal(q.canDispatch('you',action),step.ok);
      assert.equal(E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&
        a.abilityId===action.abilityId&&a.sourceInstanceId===action.sourceInstanceId),step.ok);
      assert.equal(Boolean(step.option&&(step.option.ok??step.option.enabled)),step.ok);
      assert.equal(q.dispatch('you',action).ok,step.ok);
      const after=q.getSnapshot();
      if(step.ok)assert.equal(after.players[0].hand.length,step.before.players[0].hand.length+1);
      else assert.equal(JSON.stringify(after),JSON.stringify(step.before));
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({allowed:s.ok}))}};
  }
  if(t.selfEvolution){
    const trace=t.selfEvolution.map(step=>{
      const q=port(step.before),action=step.action,physical=action.selections.cards[0];
      const listed=E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&a.abilityId===action.abilityId&&
        a.sourceInstanceId===action.sourceInstanceId&&a.selections?.cards?.[0]===physical);
      assert.equal(listed,step.ok);
      assert.equal(q.canDispatch('you',action),step.ok);
      assert.equal(Boolean(step.option&&(step.option.ok??step.option.enabled)),step.ok);
      assert.equal(q.dispatch('you',action).ok,step.ok);
      const after=q.getSnapshot(),p=after.players[0],events=after.history.slice(step.before.history.length);
      if(step.ok){
        assert.equal(p.active.id,step.before.players[0].active.id);
        assert.equal(E.getReferenceEffectRecord(p.active).officialCardId,step.evolvedPrint);
        assert.equal(p.active.evolutionCards.at(-1).id,physical);
        assert.equal(p.active.damage,step.before.players[0].active.damage+(e.plan.counters||0)*10);
        assert(events.some(h=>h.details?.command==='EVOLVE'&&h.details.fromZone===step.zone&&h.details.cardId===physical));
        assert.equal(events.filter(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,step.zone==='deck'?1:0);
      }else assert.equal(JSON.stringify(after),JSON.stringify(step.before));
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({allowed:s.ok}))}};
  }
  if(t.evolutionCounterAura){
    const trace=t.evolutionCounterAura.map(step=>{
      const q=port(step.before),action=step.action;
      assert(q.canDispatch('you',action));
      assert(E.getLegalActions(step.before,'you').actions.some(a=>a.type===action.type&&
        a.cardId===action.cardId&&a.targetInstanceId===action.targetInstanceId));
      assert(q.dispatch('you',action).ok);
      const after=q.getSnapshot(),own=after.players[0],events=after.history.slice(step.before.history.length);
      assert.equal(own.active.id,action.targetInstanceId);
      assert.equal(own.active.evolutionCards.at(-1).id,action.cardId);
      assert.equal(own.active.damage,step.expected);
      assert.equal(events.filter(ev=>ev.details?.mechanic===e.plan.mechanic&&ev.details.effectId===e.effectId).length,
        step.expected?1:0);
      assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(step.before)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(after));
      return {...step,after};
    });
    if(captureBrowserProof)captureBrowserProof(trace);
    return {status:'SUCCEEDED',details:{scenarios:trace.map(s=>({expected:s.expected}))}};
  }
  if(t.pairedProof)return pairedStadiumScenario.verify(E,S.identities,t,port);
  if(t.knockoutPrizeProviders){
    const initial=t.port.getSnapshot(),action=t.option.action;
    assert.equal(t.knockoutPrizeProviders.length,2);
    assert(t.knockoutPrizeProviders.every(id=>initial.players[0].bench.some(c=>c.id===id&&
      E.getReferenceEffectRecord(c).abilities.some(a=>a.effectId===e.effectId))));
    const mechanic=e.plan.mechanic;
    const replay=(start,actor,move,expected,manual=true,trigger=true)=>{
      start.manualPrizeSelection=manual;
      const victim=start.players[1].active;
      const q=port(start);assert(q.dispatch(actor,move).ok);
      const end=q.getSnapshot(),events=end.history.slice(start.history.length),base=victim.prizeCount;
      const coins=events.filter(h=>h.details?.command==='COIN_FLIP'&&h.details.mechanic===mechanic);
      assert.equal(coins.length,trigger?1:0);
      if(trigger)assert(coins[0].player==='you'&&coins[0].details.heads===expected&&coins[0].details.targetInstanceId===victim.id);
      const total=base+(trigger&&expected?e.plan.amount:0),knockout=events.find(h=>h.type==='knockout'&&h.details?.cardId===victim.id);
      assert.equal(knockout?.details.prizeCount,total);
      const awarded=Math.min(start.players[0].prizes,total);
      if(manual)assert.equal(end.pendingPrizeSelection?.count,awarded);
      else assert.equal(end.players[0].prizes,start.players[0].prizes-awarded);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(q.getSnapshot()),JSON.stringify(end));
    };
    replay(structuredClone(initial),'you',action,true);
    const tails=structuredClone(initial);tails.referenceRngState=1000;
    replay(tails,'you',action,false);
    const checkup=structuredClone(initial);checkup.players[1].active.statusCondition='POISONED';
    replay(checkup,'you',{type:'end_turn'},true,false);
    const aiTurn=structuredClone(initial);aiTurn.turnPlayer='ai';aiTurn.referenceTurnOwner='ai';
    aiTurn.players[1].active.statusCondition='POISONED';
    replay(aiTurn,'ai',{type:'end_turn'},true,false);
    const last=structuredClone(initial),own=last.players[0];
    own.hand.push(...own.prizeCards.splice(1));
    own.prizes=own.prizeCards.length;
    own.prizeSlots=own.prizeCards.map(c=>c.id);
    replay(last,'you',action,true);
    const suppressed=structuredClone(initial),[player,opponent]=suppressed.players;
    const second=player.bench.findIndex(c=>c.id===t.knockoutPrizeProviders[1]);
    const provider=player.bench.splice(second,1)[0];
    player.discard.push(provider.validationBase,...provider.evolutionCards);
    const first=player.bench.findIndex(c=>c.id===t.knockoutPrizeProviders[0]);
    [player.active,player.bench[first]]=[player.bench[first],player.active];
    const opposing=opponent.bench.findIndex(c=>E.getReferenceEffectRecord(c).officialCardId===t.knockoutPrizeSuppressor);
    assert(opposing>=0);
    [opponent.active,opponent.bench[opposing]]=[opponent.bench[opposing],opponent.active];
    opponent.bench[opposing].damage=0;
    opponent.active.damage=opponent.active.hp-10;
    opponent.active.statusCondition='POISONED';
    replay(suppressed,'you',{type:'end_turn'},false,false,false);
    return {status:'SUCCEEDED',checks:['ACTIVE_KNOCKOUT','NONSTACKING_FAIR_COIN','CHECKUP_BOTH_TURNS','ACTIVE_ABILITY_SUPPRESSION','EXACT_SAVE_RESTORE']};
  }
  if(t.evolutionAttackProof){
    const {holderId,basePrint,middlePrint}=t.evolutionAttackProof;
    const initial=t.port.getSnapshot(),own=initial.players[0],attacker=own.active,attack=t.option.action;
    const holder=own.bench.find(c=>c.id===holderId);
    assert(E.getReferenceEffectRecord(holder).abilities.some(a=>a.effectId===e.effectId));
    const choices=t.port.getPokemonActions('you',attacker.id).filter(o=>o.action?.evolutionAttackId);
    assert(choices.some(o=>o.referenceEffect.evolutionSourceOfficialCardId===basePrint));
    const middle=choices.find(o=>o.referenceEffect.evolutionSourceOfficialCardId===middlePrint&&
      o.referenceEffect.plan.mechanic==='VANILLA_DAMAGE'&&o.referenceEffect.cost.length===1&&
      o.referenceEffect.cost[0]==='無色'&&(o.ok??o.enabled));
    assert(middle,'NO_LEGAL_MIDDLE_EVOLUTION_ATTACK');
    const middleReplay=port(initial);
    assert(middleReplay.dispatch('you',middle.action).ok);
    verifyPrintedAttack(initial,middleReplay.getSnapshot(),middle.referenceEffect,Number(middle.referenceEffect.damage));
    assert(E.getLegalActions(initial,'you').actions.some(a=>a.evolutionAttackId===attack.evolutionAttackId));
    const before=structuredClone(initial),noEnergy=structuredClone(initial),noAbility=structuredClone(initial);
    noEnergy.players[0].deck.push(...noEnergy.players[0].active.energyCards.splice(0));
    noEnergy.players[0].active.energies=[];
    const noProvider=noAbility.players[0],provider=noProvider.bench.splice(noProvider.bench.findIndex(c=>c.id===holderId),1)[0];
    for(const key of ['cardId','damage','enteredTurn','energyCards','energies','tools','evolutionCards','statusCondition','statusConditionInfo'])delete provider[key];
    noProvider.hand.push(provider);
    for(const [state,action] of [[before,{...attack,evolutionAttackId:'forged'}],[noEnergy,attack],[noAbility,attack]]){
      const denied=port(state),snapshot=JSON.stringify(denied.getSnapshot());
      assert(!denied.dispatch('you',action).ok);
      assert.equal(JSON.stringify(denied.getSnapshot()),snapshot);
    }
    const replay=port(initial);
    assert(replay.dispatch('you',attack).ok);
    const after=replay.getSnapshot(),events=after.history.slice(initial.history.length);
    verifyPrintedAttack(initial,after,t.trigger,Number(t.trigger.damage));
    assert(events.some(h=>h.type==='attack'&&h.details.attackerInstanceId===attacker.id&&
      h.details.referenceOfficialCardId===basePrint&&h.details.effectId===t.trigger.effectId));
    assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(after)));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(after));
    return {status:'SUCCEEDED',checks:['PHYSICAL_EVOLUTION_STACK','PRINTED_COST_AND_ATTACK','INVALID_ACTION_ROLLBACK','AI_UI_LEGAL_PARITY','EXACT_SAVE_RESTORE']};
  }
  if(e.plan.mechanic==='ATTACK_DISCARD_ENERGY_TAKE_PRIZE'){
    const initial=t.port.getSnapshot(),option=effectOption(t,e),energy=initial.players[0].active.energyCards;
    if(!(option?.ok??option?.enabled)||!energy.length)return {status:'BLOCKED',reason:'NO_ENERGY_PRIZE_ATTACK'};
    for(const manual of [false,true]){
      const start=structuredClone(initial),own=start.players[0];
      start.manualPrizeSelection=manual;
      if(manual)own.prizeSlots=own.prizeCards.map(c=>c.id);
      const replay=port(start);assert(replay.dispatch('you',option.action).ok);
      const end=replay.getSnapshot(),side=end.players[0],count=e.plan.count;
      assert.equal(side.active.energyCards.length,0);
      assert(energy.every(c=>side.discard.some(d=>d.id===c.id)));
      if(manual)assert.equal(end.pendingPrizeSelection?.count,count);
      else assert.equal(side.prizes,own.prizes-count);
      assert.equal(end.players[1].prizes,start.players[1].prizes);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      const last=structuredClone(start),finalSide=last.players[0];
      finalSide.hand.push(...finalSide.prizeCards.splice(count));
      finalSide.prizes=finalSide.prizeCards.length;
      finalSide.prizeSlots=finalSide.prizeCards.map(c=>c.id);
      const final=port(last);assert(final.dispatch('you',option.action).ok);
      if(manual)assert(final.dispatch('you',{type:'take_prizes',slots:Array.from({length:count},(_,i)=>i)}).ok);
      const won=final.getSnapshot();
      assert.equal(won.status,'finished');assert.equal(won.winner,'you');
      assert.deepEqual(Array.from(S.identities(last)),Array.from(S.identities(won)));
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&e.plan.mode==='leastRemainingHp'){
    const initial=t.port.getSnapshot(),option=effectOption(t,e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_LEAST_HP_ATTACK'};
    const start=structuredClone(initial),[own,op]=start.players;
    if(!own.bench.length)return {status:'BLOCKED',reason:'NO_OWN_BENCH_KO_TARGET'};
    own.bench[0].damage=own.bench[0].hp-10;
    op.active.damage=op.active.hp-10;
    for(const target of [own.bench[0],op.active]){
      const replay=port(start);assert(replay.dispatch('you',{...option.action,targetIds:[target.id]}).ok);
      const end=replay.getSnapshot(),owner=target.id===op.active.id?end.players[1]:end.players[0];
      assert(owner.discard.some(c=>c.id===target.id));
      assert(end.history.slice(start.history.length).some(h=>h.details?.directKnockout&&h.details.targetInstanceId===target.id));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    const invalid=port(start);
    assert.equal(invalid.dispatch('you',{...option.action,targetIds:[own.active.id]}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(start));
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_CHOSEN_SELF_COUNTERS'){
    const start=t.port.getSnapshot(),option=effectOption(t,e),plan=e.plan;
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_SELF_COUNTER_ATTACK'};
    for(const n of [0,1,plan.limit]){
      const replay=port(start),action={...option.action,selections:{selfCounters:n?['counters-'+n]:[]}};
      assert(replay.dispatch('you',action).ok);
      const after=replay.getSnapshot(),events=after.history.slice(start.history.length);
      assert.equal(events.some(h=>h.details?.command==='PLACE_DAMAGE_COUNTERS'&&h.details.targetInstanceId===start.players[0].active.id&&h.details.counterCount===n),n>0);
      if(n)verifyPrintedAttack(start,after,e,n*plan.unit);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(after)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(['ATTACK_PAID_ACTIVE_STACK_DISCARD','ATTACK_REDISTRIBUTE_BENCH_COUNTERS'].includes(e.plan.mechanic)||e.plan.keepUnreturned){
    const start=t.port.getSnapshot(),[own,op]=start.players,option=effectOption(t,e),plan=e.plan;
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_CONNECTED_OPERATION'};
    const action=option.action;
    const replay=port(start);
    if(plan.keepUnreturned){
      const kept=op.bench.slice(0,plan.count),returned=op.bench.slice(plan.count);
      assert(returned.length&&returned.every(c=>c.energyCards.length));
      assert(replay.dispatch('you',{...action,selections:{returnBench:kept.map(c=>c.id)}}).ok);
      const end=replay.getSnapshot(),side=end.players[1];
      assert.deepEqual(Array.from(side.bench,c=>c.id),Array.from(kept,c=>c.id));
      assert(returned.every(c=>[c,...(c.evolutionCards||[]),...c.energyCards,...(c.tools||[])].every(x=>side.deck.some(r=>r.id===x.id))));
      assert.equal(end.history.slice(start.history.length).filter(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,1);
    }else if(plan.mechanic==='ATTACK_PAID_ACTIVE_STACK_DISCARD'){
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),[a,b]=end.players;
      assert(a.discard.some(c=>c.id===action.selections.energy[0]));
      assert([op.active,...op.active.energyCards,...(op.active.evolutionCards||[]),...(op.active.tools||[])].every(c=>b.discard.some(x=>x.id===c.id)));
      assert(!end.pendingPrizeSelection);
      assert.deepEqual(Array.from(end.players,p=>p.prizes),Array.from(start.players,p=>p.prizes));
      const shield=structuredClone(start);shield.players[1].active.referenceProtection={opponentTurn:shield.turnNumber};
      const blocked=port(shield);assert(blocked.dispatch('you',action).ok);
      assert.equal(blocked.getSnapshot().players[1].active.id,op.active.id);
      assert(blocked.getSnapshot().players[0].discard.some(c=>c.id===action.selections.energy[0]));
    }else{
      const tokens=option.requests.find(r=>r.key==='moveCounters').candidates;
      const picks=[op.bench[0],op.bench[1]].map(mon=>tokens.find(x=>x.sourceId===mon.id).id);
      assert(replay.dispatch('you',{...action,selections:{moveCounters:picks}}).ok);
      const end=replay.getSnapshot(),side=end.players[1];
      assert.equal(side.active.damage,op.active.damage+20);
      for(const [i,mon] of op.bench.entries())assert.equal(side.bench[i].damage,mon.damage-(i<2?10:0));
      const invalid=port(start);assert.equal(invalid.dispatch('you',{...action,selections:{moveCounters:[picks[0],picks[0]]}}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(start));
    }
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(replay.getSnapshot())));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_ENERGY_THRESHOLD_LOCK'){
    const option=effectOption(t,e),start=t.port.getSnapshot(),plan=e.plan;
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_THRESHOLD_LOCK_ACTION'};
    assert(t.port.dispatch('you',option.action).ok);
    const locked=t.port.getSnapshot(),enemy=locked.players[1];
    assert.equal(locked.turnPlayer,enemy.id);
    assert.equal(enemy.referenceEnergyThresholdLock?.turn,locked.turnNumber);
    assert.equal(enemy.referenceEnergyThresholdLock?.maxEnergy,plan.maxEnergy);
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    for(const swap of [false,true])for(const count of [plan.maxEnergy,plan.maxEnergy+1]){
      const state=structuredClone(locked),side=state.players[1];
      if(swap)[side.active,side.bench[0]]=[side.bench[0],side.active];
      side.deck.push(...side.active.energyCards.splice(0));
      const energy=side.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).slice(0,count);
      if(energy.length<count)return {status:'BLOCKED',reason:'NO_THRESHOLD_PAYMENT_FIXTURE'};
      side.deck=side.deck.filter(c=>!energy.includes(c));side.active.energyCards.push(...energy);
      const index=E.getReferenceEffectRecord(side.active).attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&a.cost.length<=plan.maxEnergy&&a.cost.every(t=>t==='無色'));
      if(index<0){if(swap)continue;return {status:'BLOCKED',reason:'NO_THRESHOLD_ATTACK_FIXTURE'};}
      const replay=port(state),action={type:'attack_turn',attackIndex:index},above=count>plan.maxEnergy;
      const original=replay.getSnapshot();
      assert.equal(replay.dispatch(enemy.id,action).ok,above);
      if(!above){
        assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(original));
        delete side.referenceEnergyThresholdLock;
        const control=port(state);assert(control.dispatch(enemy.id,action).ok);
      }
    }
    for(const guardedBefore of [true,false]){
      const base=structuredClone(start),side=base.players[1],holder=side.active;
      const guard=side.deck.find(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='ENERGY_ATTACK_EFFECT_GUARD');
      if(!guard)return {status:'BLOCKED',reason:'NO_MIST_ENERGY_THRESHOLD_FIXTURE'};
      const index=E.getReferenceEffectRecord(holder).attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&a.cost.length<=plan.maxEnergy&&a.cost.every(t=>t==='無色'));
      const required=E.getReferenceEffectRecord(holder).attacks[index].cost.length;
      side.deck.push(...holder.energyCards.splice(0));
      const basics=side.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).slice(0,Math.max(0,required-1));
      if(basics.length<required-1)return {status:'BLOCKED',reason:'NO_MIST_ENERGY_PAYMENT'};
      side.deck=side.deck.filter(c=>c!==guard&&!basics.includes(c));
      holder.energyCards.push(...basics);
      if(guardedBefore)holder.energyCards.push(guard);else side.hand.push(guard);
      const trial=port(base);assert(trial.dispatch('you',option.action).ok);
      const mid=trial.getSnapshot(),enemy=mid.players[1];
      if(!guardedBefore){
        const attach={type:'attach_energy',cardIndex:enemy.hand.findIndex(c=>c.id===guard.id),target:'active'};
        assert(trial.dispatch(enemy.id,attach).ok);
      }
      assert.equal(trial.dispatch(enemy.id,{type:'attack_turn',attackIndex:index}).ok,guardedBefore);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_CHECKUP_BURN_BOOST'){
    const initial=t.port.getSnapshot(),holder=initial.players[0].active;
    assert.equal(holder.id,t.sourceId);
    assert(E.getReferenceEffectRecord(holder).abilities.some(a=>a.effectId===e.effectId));
    assert(initial.players[0].bench.length);
    const bad={type:'use_ability',sourceInstanceId:holder.id,abilityId:e.effectId};
    assert.equal(t.port.dispatch('you',bad).ok,false);assert.deepEqual(t.port.getSnapshot(),initial);
    for(const location of ['active','bench','absent']){
      const start=structuredClone(initial),[own,other]=start.players;
      if(location!=='active')[own.active,own.bench[0]]=[own.bench[0],own.active];
      if(location==='absent'){
        const removed=own.bench.shift(),stack=removed.evolutionCards||[],physical=stack.length?{...removed.validationBase}:{...removed};
        assert.equal(physical.id,removed.id);
        for(const k of ['energyCards','energies','tools','evolutionCards','damage','cardId','enteredTurn','evolvedTurn','statusCondition','statusConditionInfo','referenceExtraStatuses','validationBase','referenceEvolutionWindow','entryWindow'])delete physical[k];
        own.hand.push(physical,...stack,...removed.energyCards,...removed.tools);
      }
      own.active.statusCondition='BURNED';delete own.active.statusConditionInfo;delete own.active.referenceExtraStatuses;
      if(own.active.hp-own.active.damage<=20)return {status:'BLOCKED',reason:'NO_BURN_BOOST_OWN_TARGET'};
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(initial)));
      const trial=port(start),action=E.getLegalActions(start,'you').actions.find(a=>a.type==='end_turn');
      assert(action&&trial.canDispatch('you',action)&&trial.dispatch('you',action).ok);
      const end=trial.getSnapshot(),events=end.history.slice(start.history.length);
      for(const [index,n] of [[0,2],[1,location==='absent'?2:2+e.plan.amount]]){
        const target=start.players[index].active,rows=events.filter(h=>h.details?.mechanic==='POKEMON_CHECKUP_BURN'&&h.details.targetInstanceId===target.id);
        assert.equal(rows.length,1);assert.equal(rows[0].details.counterCount,n);
        assert.equal(end.players[index].active.damage,target.damage+n*10);
        assert.equal(events.filter(h=>h.details?.command==='CHECKUP_COIN_FLIP'&&h.details.status==='BURNED'&&h.details.targetInstanceId===target.id).length,1);
      }
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_COUNTER_MOVE_PREVENTION'){
    const start=t.port.getSnapshot(),side=start.players[1],action=effectOption(t,e).action;
    for(const prevention of [true,false]){
      const state=structuredClone(start),op=state.players[1];
      if(!prevention){
        const [holder]=op.bench.splice(op.bench.findIndex(c=>c.id===t.holderId),1);
        const physical={...holder};
        for(const key of ['energyCards','energies','tools','evolutionCards','damage','cardId','enteredTurn','evolvedTurn','statusCondition'])delete physical[key];
        op.hand.push(physical);
      }
      const trial=port(state);
      assert(trial.dispatch('you',action).ok);
      const end=trial.getSnapshot(),result=end.players[1],source=result.bench.find(c=>c.id===t.counterSourceId);
      assert.equal(source.damage,prevention?10:0);
      assert.equal(result.active.damage,side.active.damage+(prevention?0:10));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
      assert.deepEqual(trial.getSnapshot(),end);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_CHECKUP_COUNTERS')return verifyCheckupCounters(t,e);
  if(e.plan.mechanic==='PASSIVE_CHECKUP_SLEEP_HEAL')return verifyCheckupSleepHeal(t,e);
  if(e.plan.mechanic==='PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION'){
    const start=t.port.getSnapshot(),own=start.players[0],other=start.players[1];
    const mon=[own.active,...own.bench].find(c=>c.id===t.sourceId);
    const holder=other.bench.find(c=>E.getReferenceEffectRecord(c).abilities.some(a=>a.effectId===e.effectId));
    const trigger=mon&&E.getReferenceEffectRecord(mon).abilities.find(a=>a.plan?.selfKnockout);
    if(!holder||!trigger)return {status:'BLOCKED',reason:'NO_SELF_KNOCKOUT_SUPPRESSION_FIXTURE'};
    const clean=structuredClone(start),side=clean.players[1],removed=side.bench.splice(other.bench.indexOf(holder),1)[0];
    const stack=removed.evolutionCards||[];
    const physical=stack.length?{...removed.validationBase}:{...removed};
    assert.equal(physical.id,removed.id);
    for(const key of ['energyCards','energies','tools','evolutionCards','damage','cardId','enteredTurn','evolvedTurn','statusCondition'])delete physical[key];
    assert(!removed.energyCards.length&&!removed.tools.length);
    side.hand.push(physical,...stack);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(clean)));
    const baseline=port(clean);
    const option=effectOption({port:baseline,sourceId:mon.id,kind:'ability'},trigger);
    assert(option&&(option.ok??option.enabled));
    const action=option.action;
    assert(!E.getLegalActions(start,'you').actions.some(a=>a.type==='use_ability'&&a.sourceInstanceId===mon.id&&a.abilityId===trigger.effectId));
    assert.equal(t.port.dispatch('you',action).ok,false);
    assert.equal(JSON.stringify(t.port.getSnapshot()),JSON.stringify(start));
    assert(baseline.dispatch('you',action).ok);
    assert(baseline.getSnapshot().history.slice(clean.history.length).some(h=>h.details?.directKnockout&&h.details.targetInstanceId===mon.id));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    assert.equal(t.port.dispatch('you',action).ok,false);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_STADIUM_REPEAT_ATTACK'){
    const start=t.port.getSnapshot(),owner=start.players[0],initial=effectOption(t,e);
    if(!(initial?.ok??initial?.enabled))return {status:'BLOCKED',reason:'NO_FIRST_REPEAT_ATTACK_LEGAL'};
    if(!e.plan.unconditional){
    const removeStadium=structuredClone(start);
    removeStadium.players[1].discard.push(removeStadium.stadium);
    removeStadium.stadium=null;removeStadium.stadiumOwner=null;
    const baseline=port(removeStadium);
    assert(baseline.dispatch('you',initial.action).ok);
    assert(!baseline.getSnapshot().referenceRepeatAttack);
    }else assert(!e.plan.stadiumName,'UNCONDITIONAL_REPEAT_STADIUM_DEPENDENCY');
    assert(t.port.dispatch('you',initial.action).ok);
    let mid=t.port.getSnapshot();
    if(mid.pendingPrizeSelection){
      const slots=mid.players[0].prizeSlots.flatMap((id,i)=>id?[i]:[]).slice(0,mid.pendingPrizeSelection.count);
      assert(t.port.dispatch('you',{type:'take_prizes',slots}).ok);mid=t.port.getSnapshot();
    }
    if(mid.pendingReferenceChoice?.kind==='PROMOTE'){
      const {playerId,options}=mid.pendingReferenceChoice;
      assert(t.port.dispatch(playerId,{type:'resolve_reference_choice',benchInstanceId:options[0]}).ok);mid=t.port.getSnapshot();
    }
    assert.equal(mid.referenceRepeatAttack?.phase,'ready');
    assert.equal(mid.turnNumber,start.turnNumber);
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    assert.equal(t.port.dispatch('you',{type:'draw',count:1}).ok,false);
    const second=effectOption(t,e);
    if(!(second?.ok??second?.enabled))return {status:'BLOCKED',reason:'NO_SECOND_REPEAT_ATTACK_LEGAL'};
    assert(t.port.dispatch('you',second.action).ok);
    const result=t.port.getSnapshot();
    assert(!result.referenceRepeatAttack);
    assert.equal(result.history.filter(h=>h.type==='attack'&&h.turnNumber===start.turnNumber&&h.details?.attackerInstanceId===owner.active.id).length,2);
    if(e.plan.unconditional){
      assert(!t.port.canDispatch('you',second.action),'REPEAT_THIRD_ATTACK_LEGAL');
      const frozen=JSON.stringify(result);assert(!t.port.dispatch('you',second.action).ok);assert.equal(JSON.stringify(t.port.getSnapshot()),frozen);
    }
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
    const firstKo=structuredClone(start),op=firstKo.players[1],original=op.active.id;
    op.active.damage=op.active.hp-10;
    const ko=port(firstKo),firstAction=initial.action;
    const targeted=t.trigger.plan.mechanic==='MASS_PLACE_COUNTERS'?{...firstAction,selections:{...firstAction.selections,target:[original]}}:firstAction;
    assert(ko.dispatch('you',targeted).ok);
    let koState=ko.getSnapshot();
    assert(!koState.players[1].active||koState.players[1].active.id!==original);
    if(koState.pendingPrizeSelection){
      const slots=koState.players[0].prizeSlots.flatMap((id,i)=>id?[i]:[]).slice(0,koState.pendingPrizeSelection.count);
      assert(ko.dispatch('you',{type:'take_prizes',slots}).ok);koState=ko.getSnapshot();
    }
    if(koState.pendingReferenceChoice?.kind==='PROMOTE'){
      const {playerId,options}=koState.pendingReferenceChoice;
      assert(ko.dispatch(playerId,{type:'resolve_reference_choice',benchInstanceId:options[0]}).ok);koState=ko.getSnapshot();
    }
    assert(koState.players[1].active&&koState.players[1].active.id!==original);
    assert.equal(koState.referenceRepeatAttack?.phase,'ready');
    assert(ko.restoreSession(ko.getResumeSnapshot()).ok);
    if(e.plan.unconditional){
      const option=ko.getPokemonActions('you',koState.players[0].active.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action.attackIndex===firstAction.attackIndex);
      assert(option,'NO_REPEAT_ATTACK_AFTER_PROMOTION');
      assert(E.getLegalActions(koState,'you').actions.some(a=>a.type==='attack_turn'&&a.attackIndex===option.action.attackIndex));
      assert(ko.dispatch('you',option.action).ok);
      const done=ko.getSnapshot();assert(!done.referenceRepeatAttack);
      assert.equal(done.history.filter(h=>h.type==='attack'&&h.turnNumber===firstKo.turnNumber&&h.details?.attackerInstanceId===owner.active.id).length,2);
      assert.deepEqual(Array.from(S.identities(firstKo)),Array.from(S.identities(done)));
      assert(!ko.canDispatch('you',option.action));assert(ko.restoreSession(ko.getResumeSnapshot()).ok);
    }else{
      assert(ko.dispatch('you',{type:'end_turn'}).ok);
      assert(!ko.getSnapshot().referenceRepeatAttack);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='BENCH_NON_RULE_PROTECTION'||e.plan.mechanic==='BENCH_DAMAGE_PROTECTION'&&e.plan.opponentAttackEffects){
    for(const proof of t.benchProtectionProofs){
      const start=proof.port.getSnapshot(),side=start.players[1];
      const holder=side.bench.find(c=>E.getReferenceEffectRecord(c).abilities.some(a=>a.effectId===e.effectId));
      const option=effectOption(proof,e),mechanic=proof.trigger.plan.mechanic;
      if(!holder||!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_BENCH_PROTECTION_LEGAL_ATTACK'};
      assert(proof.port.dispatch('you',option.action).ok);
      const result=proof.port.getSnapshot(),affected=result.players[1].bench.find(c=>c.id===holder.id);
      const counterAttack=mechanic==='MASS_PLACE_COUNTERS';
      const unprotectedCounters=counterAttack&&e.plan.mechanic==='BENCH_NON_RULE_PROTECTION';
      assert.equal(affected.damage,holder.damage+(unprotectedCounters?proof.trigger.plan.amount*10:0));
      const event=result.history.slice(start.history.length).find(h=>h.details?.targetInstanceId===holder.id&&h.details?.command===(mechanic==='MASS_PLACE_COUNTERS'?'PLACE_DAMAGE_COUNTERS':'DAMAGE'));
      assert(event);
      if(counterAttack)assert.equal(Boolean(event.details.prevented),!unprotectedCounters);
      else assert.equal(event.details.amount,0);
      const unprotected=structuredClone(start),other=unprotected.players[1],pos=side.bench.indexOf(holder);
      [other.active,other.bench[pos]]=[other.bench[pos],other.active];
      const trial=port(unprotected);assert(trial.dispatch('you',option.action).ok);
      const hit=trial.getSnapshot().history.slice(start.history.length).find(h=>h.details?.targetInstanceId===holder.id&&h.details?.command===event.details.command);
      assert(hit&&!hit.details.prevented&&(hit.details.amount??hit.details.counterCount)>0);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
      assert(proof.port.restoreSession(proof.port.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_TEAM_ATTACK_PROTECTION'&&e.plan.maxAttackerEnergy!==undefined){
    const holder=t.thresholdHolderId,max=e.plan.maxAttackerEnergy;
    const option=effectOption(t,e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_PROTECTION_LEGAL_WITNESS'};
    const action=option.action,before=t.port.getSnapshot(),target=before.players[1].active;
    const protectedTrial=port(before);
    assert(protectedTrial.dispatch('you',action).ok);
    const after=protectedTrial.getSnapshot();
    const effectEvents=after.history.slice(before.history.length).map(ev=>ev.details);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(protectedTrial.restoreSession(protectedTrial.getResumeSnapshot()).ok);
    assert(before.players[1].bench.some(c=>c.id===holder&&E.getReferenceEffectRecord(c).abilities.some(a=>a.effectId===e.effectId)));
    assert.equal(before.players[0].active.energyCards.length,max);
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===target.id&&ev.amount===0));
    assert.equal(after.players[1].active.damage,target.damage);
    for(const mode of ['moreEnergy','holderActive']){
      const start=structuredClone(before),[own,other]=start.players;
      if(mode==='moreEnergy'){
        const index=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
        assert(index>=0);
        own.active.energyCards.push(own.deck.splice(index,1)[0]);
        own.active.energies=own.active.energyCards.map(c=>c.energyType);
      }else{
        const index=other.bench.findIndex(c=>c.id===holder);
        assert(index>=0);
        [other.active,other.bench[index]]=[other.bench[index],other.active];
      }
      const trial=port(start);assert(trial.dispatch('you',action).ok);
      const end=trial.getSnapshot(),events=end.history.slice(start.history.length);
      const damage=events.find(x=>x.details?.command==='DAMAGE'&&x.details.targetInstanceId===other.active.id);
      assert(damage?.details.amount>0);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_TEAM_ATTACK_PROTECTION'){
    for(const proof of t.teamProtectionProofs){
      const state=proof.port.getSnapshot(),side=state.players[1],holder=side.active,recipient=side.bench.find(c=>E.getReferenceEffectRecord(c).officialCardId===proof.recipient);
      const option=effectOption(proof,e),counter=proof.trigger.plan.mechanic==='MASS_PLACE_COUNTERS';
      if(!recipient||!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_TEAM_PROTECTION_LEGAL_ATTACK'};
      for(const enabled of [true,false]){
        const start=structuredClone(state),op=start.players[1];
        if(!enabled){
          const old=op.active,pos=op.bench.findIndex(c=>c.id!==recipient.id);
          if(pos<0)return {status:'BLOCKED',reason:'NO_TEAM_PROTECTION_NEGATIVE_ACTIVE'};
          op.active=op.bench.splice(pos,1)[0];
          const raw={...(old.validationBase||old)};
          for(const key of ['cardId','damage','energies','energyCards','tools','enteredTurn','statusCondition','evolutionCards','validationBase'])delete raw[key];
          op.deck.push(raw,...old.energyCards,...old.tools,...(old.evolutionCards||[]));
        }
        const trial=port(start);assert(trial.dispatch('you',option.action).ok);
        const end=trial.getSnapshot(),events=end.history.slice(start.history.length);
        const hit=events.find(h=>h.details?.targetInstanceId===recipient.id&&h.details?.command===(counter?'PLACE_DAMAGE_COUNTERS':'DAMAGE'));
        assert(hit);
        if(counter)assert.equal(Boolean(hit.details.prevented),enabled);
        else assert.equal(hit.details.amount,enabled&&e.plan.damage?0:proof.trigger.plan.amount);
        assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
      }
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_CHECKUP_POISON_BOOST'){
    const state=t.port.getSnapshot();
    if(!state.players[0].bench.length)return {status:'BLOCKED',reason:'NO_POISON_PASSIVE_BENCH_BOUNDARY'};
    for(const active of [true,false]){
      const start=structuredClone(state),[own,other]=start.players;
      if(!active)[own.active,own.bench[0]]=[own.bench[0],own.active];
      other.active.statusCondition='POISONED';
      const trial=port(start);assert(trial.dispatch('you',{type:'end_turn'}).ok);
      const end=trial.getSnapshot(),event=end.history.slice(start.history.length).find(h=>h.details?.mechanic==='POKEMON_CHECKUP_POISON'&&h.details?.targetInstanceId===other.active.id);
      assert.equal(event?.details.counterCount,1+(active?e.plan.amount:0));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_ATTACK_PRIZE_REDUCTION'){
    const state=t.port.getSnapshot(),[own,other]=state.players,plan=e.plan,holder=own.active;
    state.turnPlayer='ai';
    if(plan.requiredHandCount!==undefined)state.referenceTurnOwner='ai';
    for(const handCount of (plan.requiredHandCount===undefined?[null,null]:[plan.requiredHandCount,plan.requiredHandCount-1,plan.requiredHandCount+1]).entries()){
      const enabled=plan.requiredHandCount===undefined?handCount[0]===0:handCount[1]===plan.requiredHandCount;
      const start=structuredClone(state),[side,opponent]=start.players;
      if(plan.requiredHandCount!==undefined){
        const count=handCount[1];
        if(side.hand.length>count)side.deck.push(...side.hand.splice(count));
        else side.hand.push(...side.deck.splice(0,count-side.hand.length));
        assert.equal(side.hand.length,count);
      }
      if(plan.denyAll&&plan.requiredHandCount===undefined&&!enabled){
        const pos=opponent.bench.findIndex(c=>{const r=E.getReferenceEffectRecord(c);return !r.name.endsWith('ex')&&r.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&a.cost.length<=2);});
        if(pos<0)return {status:'BLOCKED',reason:'NO_NON_EX_BOUNDARY_PRINT'};
        [opponent.active,opponent.bench[pos]]=[opponent.bench[pos],opponent.active];
      }
      const source=E.getReferenceEffectRecord(opponent.active),index=source.attacks.findIndex((a,i)=>(plan.requiredHandCount===undefined||i===0)&&a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&a.cost.length<=2),cost=source.attacks[index]?.cost;
      if(!cost)return {status:'BLOCKED',reason:'NO_EXACT_PRIZE_REDUCTION_ATTACK'};
      for(const type of cost){
        const zone=[opponent.deck,opponent.hand].find(cards=>cards.some(c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type)));
        if(!zone)return {status:'BLOCKED',reason:'NO_PRIZE_REDUCTION_ENERGY'};
        opponent.active.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type)),1)[0]);
      }
      opponent.active.energies=opponent.active.energyCards.map(c=>c.energyType);
      if(plan.targetType){
        const idx=side.bench.findIndex(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.targetType)===enabled&&!E.getReferenceEffectRecord(c).abilities.length&&!E.getReferenceEffectRecord(c).facts.rulePokemon);
        if(idx<0)return {status:'BLOCKED',reason:'NO_PRIZE_REDUCTION_TYPE_BOUNDARY'};
        [side.active,side.bench[idx]]=[side.bench[idx],side.active];
      }else if(plan.partner&&!enabled){
        const idx=side.bench.findIndex(c=>E.getReferenceEffectRecord(c).name===plan.partner);
        if(idx<0)return {status:'BLOCKED',reason:'NO_PRIZE_REDUCTION_PARTNER_BOUNDARY'};
        const partner=side.bench.splice(idx,1)[0],{energyCards,tools,...raw}=partner;
        for(const key of ['cardId','damage','energies','enteredTurn','statusCondition','evolutionCards','validationBase'])delete raw[key];
        side.deck.push(raw,...energyCards,...tools);
      }
      const target=side.active,targetId=target.id,count=target.prizeCount,expected=enabled?(plan.denyAll?0:count-plan.amount):count;
      target.damage=target.hp-10;
      const trial=port(start),action={type:'attack_turn',attackIndex:index},result=trial.dispatch('ai',action);assert(result.ok,JSON.stringify(result));
      const end=trial.getSnapshot(),changes=end.history.slice(start.history.length);
      assert(changes.some(h=>h.type==='knockout'&&h.details?.cardId===targetId&&h.details.prizeCount===expected));
      assert.equal(end.players[1].prizes,start.players[1].prizes-expected);
      assert.equal(changes.some(h=>h.details?.mechanic==='PASSIVE_ATTACK_PRIZE_REDUCTION'&&h.details?.sourceOfficialCardId===E.getReferenceEffectRecord(holder).officialCardId&&h.details.targetInstanceId===targetId),enabled);
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      if(plan.requiredHandCount!==undefined){
        const checkup=structuredClone(start);checkup.players[0].active.statusCondition='POISONED';
        const checkPort=port(checkup);const endAction={type:'end_turn'};
        assert(checkPort.canDispatch('ai',endAction),'HAND_COUNT_CHECKUP_END_TURN_ILLEGAL');
        assert(checkPort.dispatch('ai',endAction).ok,'HAND_COUNT_CHECKUP_END_TURN_FAILED');
        const afterCheck=checkPort.getSnapshot(),checkEvents=afterCheck.history.slice(checkup.history.length);
        assert(checkEvents.some(h=>h.type==='knockout'&&h.details?.cardId===targetId&&h.details.prizeCount===expected),'HAND_COUNT_CHECKUP_PRIZE_BOUNDARY:'+handCount[1]);
        assert.equal(afterCheck.players[1].prizes,checkup.players[1].prizes-expected);
        assert.deepEqual(Array.from(S.identities(checkup)),Array.from(S.identities(afterCheck)));
        assert(checkPort.restoreSession(checkPort.getResumeSnapshot()).ok);
      }
      if(enabled&&captureBrowserProof){
        const event=changes.find(h=>h.details?.mechanic==='PASSIVE_ATTACK_PRIZE_REDUCTION'&&h.details?.sourceOfficialCardId===E.getReferenceEffectRecord(holder).officialCardId&&h.details.targetInstanceId===targetId);
        captureBrowserProof({game:start,action,event,targetId,prizeCount:expected});
      }
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_RULE_ABILITY_SUPPRESSION'){
    const start=t.port.getSnapshot(),own=start.players[0],holder=own.active;
    assert(hasPrism(E.getReferenceEffectRecord(holder),e.plan.exceptPrism));
    assert.equal(t.port.getCardInfo('you',holder.id).entries.find(x=>x.id===e.effectId).active,true);
    const unlocked=structuredClone(start),side=unlocked.players[0];
    [side.active,side.bench[0]]=[side.bench[0],side.active];
    const baseline=port(unlocked);
    for(const player of start.players){
      const target=player.bench.find(c=>E.getReferenceEffectRecord(c).abilities.some(a=>a.plan?.mechanic==='PASSIVE_FULL_HP_SURVIVAL'));
      if(!target)return {status:'BLOCKED',reason:'NO_PRISM_SUPPRESSION_RECIPIENT'};
      const a=E.getReferenceEffectRecord(target).abilities.find(a=>a.plan?.mechanic==='PASSIVE_FULL_HP_SURVIVAL');
      assert.equal(t.port.getCardInfo(player.id,target.id).entries.find(x=>x.id===a.effectId).active,false);
      assert.equal(baseline.getCardInfo(player.id,target.id).entries.find(x=>x.id===a.effectId).active,true);
    }
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_PRIOR_DAMAGE_BONUS'){
    const start=structuredClone(t.port.getSnapshot()),[own,op]=start.players;
    const attacker=E.getReferenceEffectRecord(op.active),index=attacker.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&Number(a.damage)<=30&&a.cost.length===1&&a.cost[0]==='無色');
    if(index<0)return {status:'BLOCKED',reason:'NO_PRIOR_DAMAGE_PRINT'};
    if(!op.active.energyCards.some(c=>!c.isSpecial)){
      const zone=[op.deck,op.hand].find(cards=>cards.some(c=>c.kind==='energy'&&!c.isSpecial));
      if(!zone)return {status:'BLOCKED',reason:'NO_PRIOR_DAMAGE_ENERGY'};
      op.active.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);
      op.active.energies=op.active.energyCards.map(c=>c.energyType);
    }
    start.turnPlayer='ai';start.referenceTurnOwner='ai';
    const trial=port(start),hit=trial.dispatch('ai',{type:'attack_turn',attackIndex:index});assert(hit.ok,JSON.stringify(hit));
    const before=trial.getSnapshot();
    if(!before.players[0].active||before.players[0].active.id!==own.active.id)return {status:'BLOCKED',reason:'NO_SURVIVING_PRIOR_DAMAGE_TARGET'};
    const receipt=before.history.find(h=>h.details?.attackDamageTargetPlayerId==='you'&&h.details.targetInstanceId===own.active.id);
    assert(receipt&&receipt.details.amount>0);
    const option=effectOption({...t,port:trial},e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_LEGAL_PRIOR_DAMAGE_REPLY'};
    assert(trial.dispatch('you',option.action).ok);
    verifyPrintedAttack(before,trial.getSnapshot(),e,e.plan.base+receipt.details.amount);
    const stale=structuredClone(before);stale.history.find(h=>h.details?.attackDamageTargetPlayerId==='you').turnNumber--;
    const baseline=port(stale);assert(baseline.dispatch('you',option.action).ok);
    verifyPrintedAttack(stale,baseline.getSnapshot(),e,e.plan.base);
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(trial.getSnapshot())));
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_ALTERNATE_EVOLUTION'){
    const state=t.port.getSnapshot(),own=state.players[0],mon=own.active,base=e.plan.baseName;
    const candidate=ex=>own.hand.find(c=>{const r=E.getReferenceEffectRecord(c);return r?.facts.evolvesFrom===base&&(r.facts.rulePokemon&&r.name.endsWith('ex'))===ex;});
    const allowed=candidate(true),other=candidate(false);
    if(!allowed||!other)return {status:'BLOCKED',reason:'NO_ALTERNATE_EVOLUTION_LEGAL_PAIR'};
    const action={type:'evolve',cardId:allowed.id,targetInstanceId:mon.id};
    for(const [name,test] of [['first',1],['entry',state.turnNumber]]){
      const invalid=structuredClone(state);invalid.turnNumber=test;if(name==='entry')invalid.players[0].active.enteredTurn=test;
      const pp=port(invalid);assert.equal(pp.dispatch('you',action).ok,false);assert.equal(JSON.stringify(pp.getSnapshot()),JSON.stringify(invalid));
    }
    assert.equal(t.port.dispatch('you',{...action,cardId:other.id}).ok,false);
    assert(t.port.dispatch('you',action).ok);
    const end=t.port.getSnapshot();
    assert(end.players[0].active.evolutionCards.some(c=>c.id===allowed.id));
    assert.deepEqual(Array.from(S.identities(state)),Array.from(S.identities(end)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(['ATTACK_EXTRA_PRIZE','PASSIVE_ATTACK_PRIZE_BONUS'].includes(e.plan.mechanic)){
    const start=structuredClone(t.port.getSnapshot()),[own,op]=start.players;
    assert(E.getReferenceEffectRecord(op.active).facts.basic);
    op.active.damage=op.active.hp-10;
    const actual=port(start),option=effectOption({...t,port:actual},e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_LEGAL_INTRINSIC_PRIZE_ATTACK'};
    const dispatch=actual.dispatch('you',option.action);assert(dispatch.ok,JSON.stringify(dispatch));
    const end=actual.getSnapshot(),changes=end.history.slice(start.history.length);
    assert(changes.some(h=>h.type==='knockout'&&h.details?.cardId===op.active.id));
    assert(changes.some(h=>h.details?.mechanic==='ATTACK_EXTRA_PRIZE'&&h.details.extraPrizes===e.plan.amount));
    assert.equal(end.pendingPrizeSelection?.count,op.active.prizeCount+e.plan.amount);
    assert(actual.restoreSession(actual.getResumeSnapshot()).ok);
    const protectedState=structuredClone(start);protectedState.players[1].active.referenceProtection={opponentTurn:protectedState.turnNumber};
    const trial=port(protectedState);assert(trial.dispatch('you',option.action).ok);
    assert(!trial.getSnapshot().pendingPrizeSelection);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    return {status:'SUCCEEDED'};
  }
  if(['ATTACK_NEXT_NAMED_DAMAGE_SET','ATTACK_TEMPORARY_WEAKNESS'].includes(e.plan.mechanic)){
    const p=t.port,start=p.getSnapshot(),option=effectOption(t,e),plan=e.plan,own=start.players[0];
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_FOLLOWUP_SETUP_ATTACK'};
    const replacement=plan.mechanic==='ATTACK_NEXT_NAMED_DAMAGE_SET';
    const attacks=E.getReferenceEffectRecord(own.active).attacks;
    let index=attacks.findIndex(a=>replacement?a.name===plan.attackName:a.plan.mechanic==='VANILLA_DAMAGE');
    if(index<0&&!replacement&&Number(e.damage)>0)index=attacks.findIndex(a=>a.effectId===e.effectId||a.plan.mechanic==='ATTACK_TEMPORARY_WEAKNESS'&&Number(a.damage)>0);
    assert(index>=0);
    assert(p.dispatch('you',option.action).ok);
    const marked=p.getSnapshot(),op=marked.players[1];
    if(!replacement&&Number(e.damage)>0)verifyPrintedAttack(start,marked,e,Number(e.damage));
    const end=E.getLegalActions(marked,op.id).actions.find(a=>a.type==='end_turn');
    assert(end&&p.dispatch(op.id,end).ok);
    const before=p.getSnapshot();
    assert.equal(before.turnNumber,start.turnNumber+2);
    const side=before.players[0],target=before.players[1].active;
    const need=Math.max(0,attacks[index].cost.length-side.active.energyCards.length);
    const extra=side.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).slice(0,need);
    assert.equal(extra.length,need);
    side.deck=side.deck.filter(c=>!extra.includes(c));side.active.energyCards.push(...extra);
    const action={type:'attack_turn',attackIndex:index};
    for(const heads of replacement?[true,false]:[true]){
      const seed=heads?0:1500;
      const trial=port({...before,referenceRngState:seed});
      const result=trial.dispatch('you',action);assert(result.ok,JSON.stringify(result));
      const after=trial.getSnapshot();
      if(heads){
        const damage=replacement?plan.amount:Number(attacks[index].damage)*2;
        assert(after.history.slice(before.history.length).some(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===target.id&&h.details.amount===damage));
      }else assert(!after.history.slice(before.history.length).some(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===target.id&&h.details.amount>0));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_DELAYED_END_TURN_EFFECT'){
    const start=t.port.getSnapshot(),[own,other]=start.players,option=effectOption(t,e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_DELAYED_EFFECT_ACTION'};
    assert(t.port.dispatch('you',option.action).ok);
    const marked=t.port.getSnapshot(),target=marked.players[1].active;
    assert.equal(marked.turnPlayer,other.id);
    assert.equal(target.id,other.active.id);
    assert.equal(target.referenceDelayedEndTurn?.turn,marked.turnNumber);
    assert.equal(target.referenceDelayedEndTurn?.amount,e.plan.amount);
    assert.equal(Boolean(target.referenceDelayedEndTurn?.discardStack),Boolean(e.plan.discardStack));
    if(e.plan.discardEnergy){
      assert.equal(marked.players[0].active.energyCards.length,0);
      assert(own.active.energyCards.length&&own.active.energyCards.every(c=>marked.players[0].discard.some(d=>d.id===c.id)));
    }
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    const end=E.getLegalActions(marked,other.id).actions.find(a=>a.type==='end_turn');
    assert(end&&t.port.dispatch(other.id,end).ok);
    const after=t.port.getSnapshot(),next=after.players[1].active;
    if(e.plan.discardStack){
      const stack=[target,...(target.evolutionCards||[]),...(target.energyCards||[]),...(target.tools||[])];
      assert(stack.every(c=>after.players[1].discard.some(d=>d.id===c.id)),'DELAYED_DISCARD_STACK_MUST_MOVE_ALL_PHYSICAL_CARDS');
      assert.equal(after.players[0].prizes,marked.players[0].prizes,'DISCARD_IS_NOT_KNOCKOUT');
      assert(!after.pendingPrizeSelection,'DELAYED_DISCARD_MUST_NOT_AWARD_PRIZE');
      assert(after.history.slice(marked.history.length).some(h=>h.details?.command==='DISCARD'&&h.details.sourceInstanceId===target.id&&stack.every(c=>h.details.cardIds.includes(c.id))));
      assert(next?.id!==target.id);
      const escaped=structuredClone(marked),side=escaped.players[1];
      if(side.bench.length){
        const replay=port(escaped),retreat=E.getLegalActions(escaped,other.id).actions.find(a=>a.type==='retreat');
        if(retreat){
          assert(replay.dispatch(other.id,retreat).ok);
          const moved=replay.getSnapshot();assert(moved.players[1].bench.some(c=>c.id===target.id&&!c.referenceDelayedEndTurn));
          const finish=E.getLegalActions(moved,other.id).actions.find(a=>a.type==='end_turn');
          assert(finish&&replay.dispatch(other.id,finish).ok);assert(replay.getSnapshot().players[1].bench.some(c=>c.id===target.id));
        }
      }
    }else if(!e.plan.amount||target.damage+10*e.plan.amount>=target.hp){
      assert(after.players[1].discard.some(c=>c.id===target.id));
      assert.equal(after.pendingPrizeSelection?.count??marked.players[0].prizes-after.players[0].prizes,target.prizeCount);
    }else{
      assert.equal(next.id,target.id);
      assert.equal(next.damage,target.damage+10*e.plan.amount);
      assert.equal(next.referenceDelayedEndTurn,undefined);
    }
    assert.deepEqual(Array.from(S.identities(marked)),Array.from(S.identities(after)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(['PASSIVE_HAND_ENERGY_REACTION','ATTACK_HAND_ENERGY_TRAP'].includes(e.plan.mechanic)){
    const trap=e.plan.mechanic==='ATTACK_HAND_ENERGY_TRAP',heal=e.plan.heal;
    const initial=structuredClone(t.port.getSnapshot()),side=initial.players[heal?0:1];
    if(!trap)assert.equal(initial.players[0].active.id,t.sourceId);
    const actor=side.id,card=side.deck.find(c=>c.kind==='energy'&&!c.isSpecial);
    if(!card)return {status:'BLOCKED',reason:'NO_HAND_ENERGY_REACTION_FIXTURE'};
    side.deck.splice(side.deck.indexOf(card),1);side.hand.push(card);
    if(!trap){initial.turnPlayer=actor;initial.referenceTurnOwner=actor;initial.normalEnergyAttached=false;}
    if(heal)side.active.damage=Math.min(100,side.active.hp-10);
    const replay=port(initial);
    if(trap){
      const option=effectOption({...t,port:replay},e);
      if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_HAND_ENERGY_TRAP_ATTACK'};
      assert(replay.dispatch('you',option.action).ok);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    const before=replay.getSnapshot(),receiver=before.players[heal?0:1],target=receiver.active;
    assert.equal(before.turnPlayer,actor);
    assert(target&&target.id===side.active.id);
    if(trap)assert.equal(target.referenceHandEnergyTrap?.turn,before.turnNumber);
    const action={type:'attach_energy',cardIndex:receiver.hand.findIndex(c=>c.id===card.id),target:'active'};
    const applied=replay.dispatch(actor,action);assert(applied.ok,JSON.stringify(applied));
    const after=replay.getSnapshot(),changed=after.players[heal?0:1].active;
    const damage=heal?Math.max(0,target.damage-e.plan.amount):target.damage+10*e.plan.amount;
    if(damage<target.hp){
      assert.equal(changed.id,target.id);assert.equal(changed.damage,damage);
      assert(changed.energyCards.some(c=>c.id===card.id));
    }else{
      assert(after.players[1].discard.some(c=>c.id===target.id));
      assert(after.players[1].discard.some(c=>c.id===card.id));
      assert.equal(after.pendingPrizeSelection?.count??before.players[0].prizes-after.players[0].prizes,target.prizeCount);
    }
    const rejected=replay.dispatch(actor,action);assert.equal(rejected.ok,false);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    if(!trap){
      const benched=structuredClone(initial),holder=benched.players[0];
      [holder.active,holder.bench[0]]=[holder.bench[0],holder.active];
      const branch=port(benched),victim=heal?holder.active:receiver.active;
      const result=branch.dispatch(actor,action);assert(result.ok,JSON.stringify(result));
      assert.equal(branch.getSnapshot().players[heal?0:1].active.damage,victim.damage+(heal?0:10*e.plan.amount));
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_SWITCH_REACTION'){
    const state=structuredClone(t.port.getSnapshot()),[own,op]=state.players;
    assert.equal(own.active.id,t.sourceId);
    assert(own.bench.length&&op.bench.length);
    state.turnPlayer=op.id;state.referenceTurnOwner=op.id;
    const retreatCost=E.getReferenceEffectRecord(op.active).facts.retreatCost;
    const payment=op.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).slice(0,retreatCost);
    if(payment.length<retreatCost)return {status:'BLOCKED',reason:'NO_RETREAT_ENERGY_FIXTURE'};
    op.deck=op.deck.filter(c=>!payment.includes(c));op.active.energyCards.push(...payment);
    for(const holderBenched of [false,true]){
      const start=structuredClone(state),[holderSide,movingSide]=start.players;
      if(holderBenched)[holderSide.active,holderSide.bench[0]]=[holderSide.bench[0],holderSide.active];
      const replay=port(start),action=E.getLegalActions(replay.getSnapshot(),op.id).actions.find(a=>a.type==='retreat');
      if(!action)return {status:'BLOCKED',reason:'NO_RETREAT_REACTION_FIXTURE'};
      const result=replay.dispatch(op.id,action);assert(result.ok,JSON.stringify(result));
      const end=replay.getSnapshot(),switched=end.players[1],outgoing=switched.bench.find(c=>c.id===movingSide.active.id);
      assert.equal(switched.active.id,action.benchInstanceId);
      const reactionApplies=!e.plan.activeOnly||!holderBenched;
      const counters=reactionApplies?(e.plan.amount??0):0;
      const status=reactionApplies&&!e.plan.amount?(e.plan.status??'CONFUSED'):null;
      assert.equal(outgoing.damage,movingSide.active.damage+10*counters);
      assert.equal(switched.active.statusCondition??null,status);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    if(e.plan.amount){
      const lethal=structuredClone(state),outgoing=lethal.players[1].active;
      outgoing.damage=outgoing.hp-10;
      const replay=port(lethal),action=E.getLegalActions(replay.getSnapshot(),op.id).actions.find(a=>a.type==='retreat');
      assert(action&&replay.dispatch(op.id,action).ok);
      const end=replay.getSnapshot();
      assert(end.players[1].discard.some(c=>c.id===outgoing.id));
      assert.equal(end.pendingPrizeSelection?.count??own.prizes-end.players[0].prizes,outgoing.prizeCount);
      assert.equal(end.players[1].active.id,action.benchInstanceId);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_ZONE_BENCH'){
    const start=t.port.getSnapshot(),option=effectOption(t,e),own=start.players[0],plan=e.plan;
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_ZONE_BENCH_ACTION'};
    const action=option.action,pool=plan.zone==='deck'?own.deck.slice(0,plan.window):own.discard,picked=action.selections.zoneBench;
    const eligible=c=>c.kind==='pokemon'&&(!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
    assert(picked.length>0&&picked.some(id=>pool.some(c=>c.id===id&&E.getReferenceEffectRecord(c).facts.stage>0)));
    assert(t.port.dispatch('you',action).ok);
    const end=t.port.getSnapshot(),changes=end.history.slice(start.history.length);
    assert.deepEqual(Array.from(end.players[0].bench.slice(own.bench.length),c=>c.id),Array.from(picked));
    assert(picked.every(id=>pool.some(c=>c.id===id&&eligible(c))));
    assert.equal(changes.filter(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,plan.zone==='deck'?1:0);
    const invalid=pool.find(c=>!eligible(c));
    if(!invalid)return {status:'BLOCKED',reason:'NO_ZONE_BENCH_REJECTION_RESOURCE'};
    const denied=port(start);
    assert.equal(denied.dispatch('you',{...action,selections:{zoneBench:[invalid.id]}}).ok,false);
    assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(start));
    assert.equal(t.port.getView('ai').history.some(h=>h.details?.inspectedCount!==undefined&&h.details.privateTo==='you'),false);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_FIELD_EVOLUTION'){
    const start=t.port.getSnapshot(),option=effectOption(t,e),plan=e.plan;
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_FIELD_EVOLUTION_ACTION'};
    const action=option.action,selected=Object.entries(action.selections).filter(([k,v])=>k.startsWith('fieldEvolution')&&v.length);
    const expected=plan.benchAll||plan.limit>1?2:1;
    if(selected.length<expected)return {status:'BLOCKED',reason:'NO_FIELD_EVOLUTION_SELECTIONS'};
    assert.equal(new Set(selected.flatMap(([,values])=>values)).size,selected.length);
    assert(t.port.dispatch('you',action).ok);
    const end=t.port.getSnapshot(),events=end.history.slice(start.history.length);
    const evolutions=events.filter(h=>h.type==='evolve');
    assert.equal(evolutions.length,selected.length);
    for(const evt of evolutions){
      const mon=[end.players[0].active,...end.players[0].bench].find(c=>c?.id===evt.details.targetInstanceId);
      assert(mon?.evolutionCards.some(c=>c.id===evt.details.cardId));
      if(plan.benchAll)assert(start.players[0].bench.some(c=>c.id===mon.id));
    }
    if(selected.length>1){
      const invalid=port(start),selections={...action.selections,[selected[1][0]]:selected[0][1]};
      assert.equal(invalid.dispatch('you',{...action,selections}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(start));
    }
    assert.equal(events.filter(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,1);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='OPPONENT_STAGE_CHANGE'){
    const start=t.port.getSnapshot(),[own,other]=start.players,plan=e.plan,option=effectOption(t,e);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_OPPONENT_DEVOLUTION_ACTION'};
    const pool=[other.active,...other.bench].filter(c=>c.evolutionCards?.length);
    const targets=plan.scope==='all'?pool:pool.filter(c=>c.id===(plan.scope==='active'?other.active.id:option.action.selections.devolveTarget[0]));
    assert.equal(targets.length,plan.scope==='all'?2:1);
    assert(t.port.dispatch('you',option.action).ok);
    const end=t.port.getSnapshot(),changes=end.history.slice(start.history.length);
    assert.deepEqual(Array.from(changes.filter(h=>h.details?.command==='DEVOLVE'&&!h.details.reference),h=>h.details.targetInstanceId),targets.map(c=>c.id));
    for(const target of targets){
      const moved=target.evolutionCards.at(-1);
      assert(end.players[1][plan.destination].some(c=>c.id===moved.id));
      const next=[end.players[1].active,...end.players[1].bench].find(c=>c?.id===target.id);
      if(next)assert.equal(E.getReferenceEffectRecord(next).facts.stage,E.getReferenceEffectRecord(target).facts.stage-1);
      else{
        const damage=changes.find(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===target.id)?.details.amount||0;
        assert(target.damage+damage>=E.getReferenceEffectRecord(target.validationBase).facts.hp);
        assert(end.players[1].discard.some(c=>c.id===target.id));
        assert(changes.some(h=>h.type==='knockout'&&h.details?.cardId===target.id));
      }
    }
    if(plan.scope==='choice'){
      const denied=port(start);
      assert.equal(denied.dispatch('you',{...option.action,selections:{...option.action.selections,devolveTarget:[own.active.id]}}).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(start));
    }
    assert.equal(changes.filter(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,plan.destination==='deck'?1:0);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_OPPONENT_CHOOSES_DISCARD'){
    const state=t.port.getSnapshot(),option=effectOption(t,e),plan=e.plan;
    if(!(option?.ok??option?.enabled)||!state.players[1].hand.length)return {status:'BLOCKED',reason:'NO_OPPONENT_HAND_CHOICE_FIXTURE'};
    for(const mode of ['printed','short',...(plan.evolvedFrom?['earlier']:[])]){
      const start=structuredClone(state),[own,other]=start.players;
      if(mode==='short')other.deck.push(...other.hand.splice(1));
      if(mode==='earlier')own.active.evolvedTurn--;
      if(plan.evolvedFrom&&mode==='printed')assert.equal(own.active.evolvedTurn,start.turnNumber);
      const expected=Math.min(other.hand.length,plan.amount+(plan.evolvedFrom&&mode!=='earlier'?plan.extra:0));
      const trial=port(start);assert(trial.dispatch('you',option.action).ok);
      const picked=[];
      for(let index=0;index<expected;index++){
        const mid=trial.getSnapshot(),choice=mid.pendingReferenceChoice;
        assert.equal(choice.playerId,'ai');assert.equal(choice.kind,'TRAINER_HAND_TRIM');
        assert.deepEqual(Array.from(choice.options),Array.from(mid.players[1].hand,c=>c.id));
        assert.equal(trial.getView('you').pendingReferenceChoice.options,undefined);
        const action={type:'resolve_reference_choice',handCardId:choice.options.at(-1)},wrong=port(mid);
        assert.equal(wrong.dispatch('you',action).ok,false);assert.equal(JSON.stringify(wrong.getSnapshot()),JSON.stringify(mid));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
        assert(trial.dispatch('ai',action).ok);picked.push(action.handCardId);
      }
      const end=trial.getSnapshot();
      assert(end.pendingReferenceChoice?.kind!=='TRAINER_HAND_TRIM');
      assert.deepEqual(Array.from(end.players[1].hand,c=>c.id).filter(id=>other.hand.some(c=>c.id===id)&&!(plan.destination==='deck'&&picked.includes(id)&&end.turnNumber>start.turnNumber)),Array.from(other.hand,c=>c.id).filter(id=>!picked.includes(id)));
      if(plan.destination==='deck'){
        assert(picked.every(id=>[...end.players[1].deck,...end.players[1].hand].some(c=>c.id===id)));
        const changes=end.history.slice(start.history.length);
        assert.equal(changes.filter(h=>h.player==='ai'&&h.details?.command==='SHUFFLE_DECK'&&!h.details.reference).length,1);
        const view=trial.getView('you');
        for(const id of picked)assert(!view.history.some(h=>h.details?.command==='RETURN_TO_DECK'&&h.details.cardIds?.includes(id)));
      }else assert(picked.every(id=>end.players[1].discard.some(c=>c.id===id)));

      if(plan.ownCost)assert(end.players[0].discard.some(c=>c.id===option.action.selections.ownDiscard[0]));
      if(Number(e.damage)>0)verifyPrintedAttack(start,end,e,Number(e.damage));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_SUPPORTER_LOCK'){
    const start=t.port.getSnapshot(),option=effectOption(t,e);
    assert.equal(start.turnNumber,2);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_SECOND_OPENING_ATTACK'};
    const late=structuredClone(start);late.turnNumber=4;
    assert.equal(port(late).dispatch('you',option.action).ok,false);
    assert(t.port.dispatch('you',option.action).ok);
    const end=t.port.getSnapshot(),side=end.players[1];
    const supporter=side.hand.find(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='DRAW_CARDS'&&c.cardType==='SUPPORTER');
    if(!supporter)return {status:'BLOCKED',reason:'NO_LEGAL_LOCK_SUPPORTER'};
    const play={type:'play_supporter',cardId:supporter.id};
    assert.equal(t.port.dispatch('ai',play).ok,false);
    const unlocked=structuredClone(end);unlocked.turnNumber+=2;
    assert(port(unlocked).dispatch('ai',play).ok);
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='ATTACK_PRIZE_REVEAL_BONUS'){
    const start=t.port.getSnapshot(),option=effectOption(t,e),own=start.players[0];
    if(!(option?.ok??option?.enabled)||!own.prizeCards.length)return {status:'BLOCKED',reason:'NO_PRIZE_REVEAL_FIXTURE'};
    for(const reveal of [false,true]){
      const pp=port(start),slot='prize-slot-0',action={...option.action,selections:{prizeReveal:reveal?[slot]:[]}};
      assert(pp.dispatch('you',action).ok);
      const end=pp.getSnapshot(),side=end.players[0];
      assert.deepEqual(Array.from(side.prizeCards,c=>c.id),Array.from(own.prizeCards,c=>c.id));
      verifyPrintedAttack(start,end,e,e.plan.base+(reveal?e.plan.bonus:0));
      if(reveal){
        const view=pp.getView('ai').players[0];
        assert.equal(view.faceUpPrizes.filter(Boolean).length,1);
        assert.equal(view.faceUpPrizes[0].officialCardId,E.getReferenceEffectRecord(own.prizeCards[0]).officialCardId);
        assert(pp.restoreSession(pp.getResumeSnapshot()).ok);
      }else assert(!side.referenceFaceUpPrizes);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_EARLY_EVOLUTION'){
    const state=t.port.getSnapshot(),own=state.players[0],mon=own.active,base=E.getReferenceEffectRecord(mon);
    const child=own.hand.find(c=>E.getReferenceEffectRecord(c)?.facts.evolvesFrom===base.name);
    if(!child||!own.bench.length)return {status:'BLOCKED',reason:'NO_OPENING_EVOLUTION_FIXTURE'};
    const action={type:'evolve',cardId:child.id,targetInstanceId:mon.id};
    for(const turn of [1,2,6]){
      const start=structuredClone(state);start.turnNumber=turn;start.players[0].active.enteredTurn=turn;
      const pp=port(start);assert(pp.dispatch('you',action).ok);
      const end=pp.getSnapshot();assert.equal(end.players[0].active.evolvedTurn,turn);
      assert(end.players[0].active.evolutionCards.some(c=>c.id===child.id));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(pp.restoreSession(pp.getResumeSnapshot()).ok);
      const bench=structuredClone(start),side=bench.players[0];
      if(e.plan.opponentActiveEx){
        const other=bench.players[1];
        assert(E.getReferenceEffectRecord(other.active)?.name.endsWith('ex'));
        const opposite=other.bench.findIndex(c=>!E.getReferenceEffectRecord(c)?.name.endsWith('ex'));
        assert(opposite>=0);
        [side.active,side.bench[0]]=[side.bench[0],side.active];
        const onBench=port(bench);assert(onBench.dispatch('you',action).ok);
        assert(onBench.getSnapshot().players[0].bench[0].evolutionCards.some(c=>c.id===child.id));
        assert.deepEqual(Array.from(S.identities(bench)),Array.from(S.identities(onBench.getSnapshot())));
        assert(onBench.restoreSession(onBench.getResumeSnapshot()).ok);
        [other.active,other.bench[opposite]]=[other.bench[opposite],other.active];
        const activeDenied=structuredClone(bench),activeSide=activeDenied.players[0];
        [activeSide.active,activeSide.bench[0]]=[activeSide.bench[0],activeSide.active];
        const trial=port(activeDenied);
        assert.equal(trial.dispatch('you',action).ok,false);
        assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(activeDenied));
      }else if(e.plan.requiredPartner){
        const other=bench.players[1];
        const index=side.bench.findIndex(c=>E.getReferenceEffectRecord(c)?.name===e.plan.requiredPartner);
        const opposite=other.bench.findIndex(c=>E.getReferenceEffectRecord(c)?.name!==e.plan.requiredPartner);
        assert(index>=0&&opposite>=0);
        [side.active,side.bench[index]]=[side.bench[index],side.active];
        const onBench=port(bench);assert(onBench.dispatch('you',action).ok);
        assert(onBench.getSnapshot().players[0].bench[index].evolutionCards.some(c=>c.id===child.id));
        [side.active,other.bench[opposite]]=[other.bench[opposite],side.active];
      }else{
        [side.active,side.bench[0]]=[side.bench[0],side.active];
      }
      const denied=port(bench);assert.equal(denied.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(bench));
    }
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_EARLY_ATTACK'){
    const state=t.port.getSnapshot(),option=effectOption(t,e);
    assert.equal(state.turnNumber,1);
    if(!(option?.ok??option?.enabled))return {status:'BLOCKED',reason:'NO_LEGAL_OPENING_ATTACK'};
    assert(t.port.dispatch('you',option.action).ok);
    assert(t.port.getSnapshot().history.some(h=>h.type==='attack'&&h.turnNumber===1&&h.details?.effectId===t.trigger.effectId));
    const unpaid=structuredClone(state),own=unpaid.players[0];
    own.deck.push(...own.active.energyCards.splice(0));own.active.energies=[];
    assert.equal(port(unpaid).dispatch('you',option.action).ok,false);
    assert(t.port.restoreSession(t.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  const p = t.port,
    before = p.getSnapshot();
  let o = t.option;
  if (t.passive) {
    const bad = {
        type: "use_ability",
        sourceInstanceId: t.sourceId,
        abilityId: e.effectId,
      },
      saved = JSON.stringify(before);
    assert.equal(p.dispatch("you", bad).ok, false);
    assert.equal(JSON.stringify(p.getSnapshot()), saved);
    const info = p
      .getCardInfo("you", t.sourceId)
      .entries.find((x) => x.id === e.effectId);
    assert.equal(info.active, true);
  } else {
    if (!o && !t.action) o = effectOption(t, e);
    if (!t.action && !(o && (o.ok ?? o.enabled)))
      return {
        status: "BLOCKED",
        reason: "NO_LEGAL_VERIFICATION_FIXTURE",
        details: o?.errors || o?.disabledReasons || [],
      };
    const action = t.action || o.action;
    const legal = E.getLegalActions(before, "you").actions;
    assert(
      legal.every((a) => p.canDispatch("you", a)),
      "AI_PROPOSED_ILLEGAL_ACTION",
    );
    assert(
      t.passiveTrigger
        ? legal.some(
            (a) =>
              a.type === action.type && a.attackIndex === action.attackIndex,
          )
        : legal.some(
            (a) =>
              JSON.stringify(B.canonical(a)) ===
              JSON.stringify(B.canonical(action)),
          ),
      "AI_UI_LEGAL_PARITY",
    );
    const rejected = JSON.stringify(p.getSnapshot());
    assert.equal(p.dispatch("ai", action).ok, false);
    assert.equal(JSON.stringify(p.getSnapshot()), rejected);
    const forged =
      action.type === "attack_turn"
        ? { ...action, attackIndex: 999 }
        : action.type === "use_ability"
          ? { ...action, sourceInstanceId: "invalid-source" }
          : action.type === "attach_energy"
            ? { ...action, target: "invalid-target" }
            : { ...action, cardId: "invalid-source" };
    assert.equal(p.dispatch("you", forged).ok, false);
    assert.equal(JSON.stringify(p.getSnapshot()), rejected);
    assert(p.dispatch("you", action).ok);
  }
  const after = p.getSnapshot();
  const [attackingSide, defendingSide] = before.players;
  const effectEvents = after.history.slice(before.history.length).map(event => event.details);
  if(e.plan.mechanic==='ABILITY_DRAW_OPTIONAL_BOTTOM'){
    const own=before.players[0],mid=after.players[0],drawn=own.deck[0],pending=after.pendingReferenceChoice;
    assert(drawn&&pending?.kind===e.plan.mechanic);
    assert.deepEqual(Array.from(mid.deck,c=>c.id),Array.from(own.deck.slice(1),c=>c.id));
    assert(mid.hand.some(c=>c.id===drawn.id));
    assert.equal(p.getView('ai').pendingReferenceChoice.options,undefined);
    for(const handCardId of [drawn.id,null]){
      const replay=port(after),resolve={type:'resolve_reference_choice',handCardId};
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert(E.getLegalActions(after,own.id).actions.some(a=>a.type===resolve.type&&a.handCardId===handCardId));
      assert.equal(replay.dispatch(own.id,{...resolve,handCardId:'forged'}).ok,false);
      assert(replay.dispatch(own.id,resolve).ok);
      const end=replay.getSnapshot(),side=end.players[0];
      assert.equal(side.hand.some(c=>c.id===drawn.id),handCardId===null);
      assert.deepEqual(Array.from(side.deck,c=>c.id),[...Array.from(mid.deck,c=>c.id),...(handCardId?[handCardId]:[])]);
      const events=end.history.slice(after.history.length);
      assert.equal(events.filter(h=>h.details?.command==='RETURN_TO_DECK'&&!h.details.reference).length,handCardId?1:0);
      assert(!events.some(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS'){
    const own=before.players[0],target=own.active,action=t.action||o.action;
    const checks=new Map([['BURNED','POISONED'],['POISONED','BURNED']]);
    for(const [choice,remaining] of checks){
      const start=port(before),move={...action,selections:{...action.selections,statusChoice:[choice]}};
      assert(start.dispatch(own.id,move).ok);
      const end=start.getSnapshot(),active=end.players[0].active;
      assert.equal(active.id,target.id);
      assert.equal(active.damage,Math.max(0,target.damage-e.plan.amount));
      assert.equal(active.statusCondition,remaining);
      assert(!active.referenceExtraStatuses);
      assert(start.restoreSession(start.getResumeSnapshot()).ok);
    }
    const invalid=port(before);
    for(const statusChoice of [[],['ASLEEP'],['BURNED','POISONED']]){
      assert.equal(invalid.dispatch(own.id,{...action,selections:{...action.selections,statusChoice}}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='ABILITY_COIN_CHOOSE_STATUS'){
    const owner=before.players[0],target=before.players[1].active,move=t.action||o.action;
    const pending=after.pendingReferenceChoice;
    assert.equal(pending?.kind,e.plan.mechanic);
    for(const statusChoice of ['POISONED','BURNED','CONFUSED']){
      const replay=port(after),resolve={type:'resolve_reference_choice',statusChoice};
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert(E.getLegalActions(after,owner.id).actions.some(a=>a.type===resolve.type&&a.statusChoice===statusChoice));
      assert(!replay.dispatch(owner.id,{...resolve,statusChoice:'ASLEEP'}).ok);
      assert(replay.dispatch(owner.id,resolve).ok);
      const end=replay.getSnapshot();
      assert.equal(end.turnPlayer,owner.id);
      assert.equal(end.turnNumber,before.turnNumber);
      assert(end.history.slice(after.history.length).some(h=>h.details?.targetInstanceId===target.id&&h.details?.status===statusChoice&&!h.details.prevented));
      assert(!replay.dispatch(owner.id,move).ok);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    const tails=port({...structuredClone(before),referenceRngState:682});
    assert(tails.dispatch(owner.id,move).ok);
    const end=tails.getSnapshot();
    assert(!end.pendingReferenceChoice);
    const events=end.history.slice(before.history.length);
    const flips=events.filter(h=>h.details?.command==='COIN_FLIP'&&h.details?.mechanic===e.plan.mechanic);
    assert.equal(flips.length,1);
    assert.equal(flips[0].details.heads,false);
    assert(!events.some(h=>h.details?.command==='STATUS_CONDITION'&&!h.details.reference));
  }
  if(e.plan.requiresOwnStadium){
    const [own,other]=before.players,move=t.action||o.action;
    assert.equal(before.stadiumOwner,own.id);
    for(const step of e.plan.steps.filter(s=>s.op==='status'))
      assert(effectEvents.some(h=>h?.command==='STATUS_CONDITION'&&h.status===step.status&&h.targetInstanceId===other.active.id&&!h.prevented));
    const negative=structuredClone(before);
    negative.stadiumOwner=other.id;
    const trial=port(negative);
    assert.equal(trial.dispatch(own.id,move).ok,false);
    assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(negative));
  }
  if(e.plan.requiredPrintedAttack){
    const own=before.players[0],move=t.action||o.action;
    const supplies=c=>E.getReferenceEffectRecord(c)?.attacks.some(a=>a.name===e.plan.requiredPrintedAttack);
    const providers=own.bench.filter(supplies);
    assert.equal(providers.length,e.plan.requiredCount);
    assert(own.deck.slice(0,e.plan.amount).every(c=>after.players[0].hand.some(h=>h.id===c.id)));
    const state=structuredClone(before),player=state.players[0];
    for(let count=providers.length-1;count>=0;count--){
      const index=player.bench.findIndex(supplies),[card]=player.bench.splice(index,1);
      assert(!card.evolutionCards?.length&&!card.energyCards.length&&!card.tools?.length);
      for(const key of ['cardId','damage','energies','energyCards','tools','enteredTurn','entryWindow'])delete card[key];
      player.deck.push(card);
      const trial=port(state);
      assert.equal(trial.dispatch(own.id,move).ok,false);
      assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(state));
    }
  }
  if(e.plan.mechanic==='PASSIVE_BENCH_ATTACKS'){
    const action=t.option.action,own=before.players[0];
    const donor=own.bench.find(c=>action.evolutionAttackId.startsWith('bench:'+c.id+':'));
    assert(donor&&E.getReferenceEffectRecord(donor).attacks.some(a=>a.effectId===t.trigger.effectId));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage));
    assert.equal(after.players[0].active.id,own.active.id);
    assert(after.players[0].bench.some(c=>c.id===donor.id));
    for(const mode of ['forged','unpaid']){
      const start=structuredClone(before),p=start.players[0];
      if(mode==='unpaid'){p.deck.push(...p.active.energyCards.splice(0));p.active.energies=[];}
      const trial=port(start),move=mode==='forged'?{...action,evolutionAttackId:'forged'}:action;
      assert.equal(trial.dispatch(own.id,move).ok,false);
      assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(start));
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='ATTACK_DEFERRED_COPY'&&e.plan.scope!=='opponentTop10'){
    const pending=after.pendingReferenceChoice;
    assert.equal(pending?.kind,'ATTACK_DEFERRED_COPY_CHOICE');
    assert.equal(pending.stage,'pick');
    const [own,other]=before.players;
    const cards=[own.active,...own.bench,other.active,...other.bench,...own.deck,...other.hand];
    const copy=pending.entries.map(entry=>{
      const [id,effectId]=JSON.parse(entry.key);
      const holder=cards.find(c=>c?.id===id);
      const record=holder&&E.getReferenceEffectRecord(holder);
      const trainer=effectId.startsWith('supporter:');
      return {entry,trainer,move:trainer?{effectId,plan:record?.mainPlan}:record?.attacks.find(a=>a.effectId===effectId)};
    }).find(({move,trainer})=>trainer?move?.plan?.mechanic==='DRAW_CARDS':move?.plan?.mechanic==='VANILLA_DAMAGE'&&Number(move.damage)>0);
    if(!copy)return {status:'BLOCKED',reason:'NO_EXECUTABLE_PUBLIC_COPY_MOVE'};
    const trial=port(after),actor=own.id;
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    assert(!trial.dispatch(actor,{type:'resolve_reference_choice',copyChoice:'invalid'}).ok);
    assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(after));
    assert(trial.dispatch(actor,{type:'resolve_reference_choice',copyChoice:copy.entry.key}).ok);
    const resolve=trial.getSnapshot();
    assert.equal(resolve.pendingReferenceChoice?.stage,'resolve');
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    const apply=E.getLegalActions(resolve,actor).actions.find(a=>a.type==='resolve_reference_choice'&&a.copyChoice==='apply');
    assert(apply&&trial.dispatch(actor,apply).ok);
    const end=trial.getSnapshot(),events=end.history.slice(before.history.length);
    if(copy.trainer){
      const top=e.plan.scope==='ownTopSupporter'?before.players[0].deck.slice(1):before.players[0].deck;
      assert(top.slice(0,copy.move.plan.amount).every(c=>end.players[0].hand.some(h=>h.id===c.id)));
      assert(!events.some(h=>h.type==='supporter_used'));
    }else verifyPrintedAttack(before,end,{...copy.move,effectId:e.effectId},Number(copy.move.damage));
    assert(events.some(h=>h.details?.mechanic==='ATTACK_DEFERRED_COPY'&&h.details.sourceEffectId===copy.move.effectId));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='ADRENA_BRAIN'&&e.plan.sharedWording){
    const action=t.action||o.action,own=before.players[0],op=before.players[1],plan=e.plan,sourceId=action.selections.source[0],targetId=action.selections.target[0],count=action.selections.count;
    const locate=(state,id)=>state.players.flatMap(s=>[s.active,...s.bench]).find(c=>c?.id===id);
    const source=locate(before,sourceId),target=locate(before,targetId);
    assert(source&&target&&source!==target);
    assert.equal(locate(after,sourceId)?.damage,source.damage-count*10);
    assert(effectEvents.some(ev=>ev?.command==='MOVE_DAMAGE_COUNTERS'&&ev.sourceInstanceId===sourceId&&ev.targetInstanceId===targetId&&ev.counterCount===count));
    if(plan.ownRocket){
      assert.equal(count,1);assert(E.getReferenceEffectRecord(source).name.startsWith('ロケット団の'));
      assert([own.active,...own.bench].some(c=>c.id===targetId));
      assert.equal(locate(after,targetId)?.damage,target.damage+10);
      const denied=port(before);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,target:[sourceId]}}).ok,false);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,target:[op.active.id]}}).ok,false);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,count:2}}).ok,false);
      const invalid=structuredClone(before),side=invalid.players[0],other=[side.active,...side.bench].find(c=>!E.getReferenceEffectRecord(c).name.startsWith('ロケット団の')&&c.id!==targetId);
      if(other){other.damage=10;const neg=port(invalid);assert.equal(neg.dispatch('you',{...action,selections:{...action.selections,source:[other.id]}}).ok,false);}
      assert.deepEqual(denied.getSnapshot(),before);
      if(locate(after,sourceId)?.damage>=10&&locate(after,targetId)?.hp-locate(after,targetId)?.damage>10){const replay=port(after);assert(replay.dispatch('you',action).ok);}
    }else{
      const invalid=structuredClone(before),side=invalid.players[0],holder=locate(invalid,t.sourceId);
      side.deck.push(...holder.energyCards.splice(0));holder.energies=[];
      const denied=port(invalid);assert.equal(denied.dispatch('you',action).ok,false);
      assert.equal(p.dispatch('you',action).ok,false);
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
  }
  if(e.plan.requiresPlayedSupporter){
    const action=t.action||o.action,own=before.players[0],plan=e.plan;
    const receipt=before.history.findLast(h=>h.type==='supporter_used'&&h.player===own.id&&h.turnNumber===before.turnNumber&&h.details?.cardName===plan.requiresPlayedSupporter);
    assert(receipt&&receipt.details.referenceOfficialCardId&&receipt.details.cardId);
    assert.equal(records.get(String(receipt.details.referenceOfficialCardId))?.name,plan.requiresPlayedSupporter);
    for(const mode of ['absent','stale','otherPlayer','wrongPrint']){
      const invalid=structuredClone(before),index=invalid.history.findLastIndex(h=>h.type==='supporter_used'&&h.player===own.id&&h.turnNumber===before.turnNumber&&h.details?.cardId===receipt.details.cardId);
      assert(index>=0);
      if(mode==='absent')invalid.history.splice(index,1);
      if(mode==='stale')invalid.history[index].turnNumber--;
      if(mode==='otherPlayer')invalid.history[index].player=invalid.players[1].id;
      if(mode==='wrongPrint')invalid.history[index].details.referenceOfficialCardId='0';
      const denied=port(invalid),start=denied.getSnapshot();
      assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
    }
    if(plan.mechanic==='HAND_LIMIT_DRAW_ABILITY')assert.equal(after.players[0].hand.length,own.hand.length+Math.min(plan.limit-own.hand.length,own.deck.length));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='TRAINER_ATTACK_PRIZE_BONUS'){
    const action=t.action||o.action,plan=e.plan,other=before.players[1],next=after.players[0];
    assert(next.referenceAttackPrizeBonus?.turn===before.turnNumber&&next.referenceAttackPrizeBonus.amount===plan.amount);
    assert(next.turnLimits.supporterUsed&&next.discard.some(c=>c.id===t.sourceId));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const invalid=structuredClone(before);
    if(plan.opponentPrizes!==undefined){
      const side=invalid.players[1];side.prizeCards.push(side.hand.pop());side.prizes=side.prizeCards.length;side.prizeSlots=side.prizeCards.map(c=>c.id);
    }else{
      const side=invalid.players[0],i=side.bench.findIndex(c=>plan.requiredNames.includes(E.getReferenceEffectRecord(c).name));assert(i>=0);
      const mon=side.bench.splice(i,1)[0];side.discard.push(...(mon.energyCards||[]),...(mon.tools||[]),...(mon.evolutionCards||[]));
      if(mon.validationBase)Object.assign(mon,mon.validationBase);
      for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','evolutionCards','validationBase','statusCondition','statusConditionInfo','referenceEvolutionWindow','entryWindow'])delete mon[key];
      side.discard.push(mon);
    }
    const denied=port(invalid);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(invalid));
    const saved=port(after);assert(saved.restoreSession(saved.getResumeSnapshot()).ok);assert.equal(JSON.stringify(saved.getSnapshot()),JSON.stringify(after));
    const r=E.getReferenceEffectRecord(next.active),idx=r.attacks.findIndex(a=>['VANILLA_DAMAGE','ATTACK_DRAW','RECOIL_DAMAGE','NO_NEXT_ATTACK','ATTACK_APPLY_STATUS'].includes(a.plan?.mechanic)&&Number(a.damage)>0);
    const attack=E.getLegalActions(after,'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===idx);assert(attack,'NO_REAL_PRIZE_BONUS_ATTACK');
    for(const manual of [true,false]){
      const start=structuredClone(after);start.manualPrizeSelection=manual;const initial=start.players[0].prizeCards.length,base=start.players[1].active.prizeCount??1;
      const replay=port(start);assert(replay.dispatch('you',attack).ok);
      const result=replay.getSnapshot(),extra=Math.min(plan.amount,Math.max(0,initial-base)),expected=Math.min(initial,base+plan.amount),events=result.history.slice(start.history.length);
      assert(events.some(ev=>ev.type==='knockout'&&ev.details?.targetPlayerId==='ai'&&ev.details?.cardId===other.active.id));
      if(extra)assert(events.some(ev=>ev.details?.mechanic===plan.mechanic&&ev.details?.extraPrizes===extra&&!ev.details.reference));
      if(manual){assert.equal(result.pendingPrizeSelection?.count,expected);assert.equal(result.players[0].prizeCards.length,initial);}
      else assert.equal(result.players[0].prizeCards.length,initial-expected);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
      const restored=port(result);assert(restored.restoreSession(restored.getResumeSnapshot()).ok);assert.equal(JSON.stringify(restored.getSnapshot()),JSON.stringify(result));
    }
    const noBoost=structuredClone(after);delete noBoost.players[0].referenceAttackPrizeBonus;noBoost.manualPrizeSelection=true;
    const replay=port(noBoost);assert(replay.dispatch('you',attack).ok);assert.equal(replay.getSnapshot().pendingPrizeSelection?.count,Math.min(noBoost.players[0].prizeCards.length,noBoost.players[1].active.prizeCount??1));
  }
  if(e.plan.mechanic==='TRAINER_STAGE_CHANGE'&&e.plan.mode==='attackSearch'){
    const action=t.action||o.action,own=before.players[0],next=after.players[0],source=own.active,changed=next.active;
    const chosen=action.selections?.stageCard0||[],child=own.deck.find(c=>c.id===chosen[0]);
    if(!child||chosen.length!==1)return {status:'BLOCKED',reason:'NO_PHYSICAL_ATTACK_EVOLUTION_PROOF'};
    assert.equal(changed.id,source.id);assert.equal(changed.evolvedTurn,before.turnNumber);
    assert.equal(E.getReferenceEffectRecord(changed).officialCardId,E.getReferenceEffectRecord(child).officialCardId);
    assert(changed.evolutionCards.some(c=>c.id===child.id));assert(!next.deck.some(c=>c.id===child.id));
    assert.equal(changed.damage,source.damage);
    const events=after.history.slice(before.history.length);
    const evolutionEvent=events.findIndex(ev=>ev.details?.command==='EVOLVE'&&ev.details.cardId===child.id&&ev.details.targetInstanceId===source.id);
    assert(evolutionEvent>=0);
    assert(events.some(ev=>ev.type==='attack'&&ev.details?.effectId===e.effectId&&ev.details.referenceOfficialCardId===E.getReferenceEffectRecord(source).officialCardId),'ATTACK_HISTORY_MUST_KEEP_DECLARED_PRINT');
    // A completed attack turn expires Ignition Energy independently of evolution.
    const expired=Array.from(source.energyCards||[]).filter(c=>after.turnNumber>before.turnNumber&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='IGNITION');
    for(const energy of expired){
      assert(next.discard.some(c=>c.id===energy.id),'MISSING_EXPIRED_IGNITION_CARD');
      assert(events.slice(evolutionEvent+1).some(ev=>ev.player===own.id&&ev.details?.command==='DISCARD'&&!ev.details.reference&&ev.details.cardIds?.includes(energy.id)),'MISSING_POST_EVOLUTION_IGNITION_DISCARD');
    }
    const expiredIds=new Set(expired.map(c=>c.id));
    assert.deepEqual(Array.from(changed.energyCards||[],c=>c.id),Array.from(source.energyCards||[]).filter(c=>!expiredIds.has(c.id)).map(c=>c.id));
    assert.deepEqual(Array.from(changed.tools||[],c=>c.id),Array.from(source.tools||[],c=>c.id));
    assert(events.some(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference));
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,stageCard0:[before.players[1].active.id]}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
    const none=port(before);assert(none.dispatch('you',{...action,selections:{...action.selections,stageCard0:[]}}).ok);
    const noChild=none.getSnapshot();assert.equal(E.getReferenceEffectRecord(noChild.players[0].active).officialCardId,E.getReferenceEffectRecord(source).officialCardId);
    assert(noChild.history.slice(before.history.length).some(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
  }else if(e.plan.mechanic==='TRAINER_STAGE_CHANGE'){
    const action=t.action||o.action,mode=e.plan.mode,own=before.players[0],next=after.players[0],ident=action.selections.stageTarget[0];
    const mon=[own.active,...own.bench].find(c=>c.id===ident),changed=[next.active,...next.bench].find(c=>c.id===ident);
    const entries=Object.entries(action.selections).filter(([k,v])=>k.startsWith('stageCard')&&v.length),chosen=entries.flatMap(([,v])=>v);
    assert(mon&&changed&&chosen.length===1,'NO_PHYSICAL_STAGE_CHANGE_PROOF');
    assert.equal(changed.evolvedTurn,before.turnNumber);
    assert.equal(changed.damage,mon.damage);assert.deepEqual(Array.from(changed.energyCards||[],c=>c.id),Array.from(mon.energyCards||[],c=>c.id));assert.deepEqual(Array.from(changed.tools||[],c=>c.id),Array.from(mon.tools||[],c=>c.id));
    assert(!changed.referenceExAttackProtection&&!changed.statusCondition&&!changed.referenceProtection);
    assert(next.discard.some(c=>c.id===t.sourceId));
    const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,stageTarget:[before.players[1].active.id]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    if(mode==='devolve'){
      const index=mon.evolutionCards.findIndex(c=>c.id===chosen[0]);assert(index>=0);
      assert.deepEqual(Array.from(changed.evolutionCards||[],c=>c.id),Array.from(mon.evolutionCards.slice(0,index),c=>c.id));
      assert(mon.evolutionCards.slice(index).every(c=>next.hand.some(x=>x.id===c.id)));
      for(const candidate of mon.evolutionCards){
        const replay=port(before),key=entries[0][0],i=mon.evolutionCards.findIndex(c=>c.id===candidate.id);
        assert(replay.dispatch('you',{...action,selections:{...action.selections,[key]:[candidate.id]}}).ok);
        const state=replay.getSnapshot(),target=[state.players[0].active,...state.players[0].bench].find(c=>c.id===ident);assert(target&&!target.referenceExAttackProtection);
        assert.deepEqual(Array.from(target.evolutionCards||[],c=>c.id),Array.from(mon.evolutionCards.slice(0,i),c=>c.id));
        assert(mon.evolutionCards.slice(i).every(c=>state.players[0].hand.some(x=>x.id===c.id)));
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(state)));
      }
      const child=mon.evolutionCards[index];const noRepeat=port(after);
      assert.equal(noRepeat.dispatch('you',{type:'evolve',cardId:child.id,targetInstanceId:ident}).ok,false);assert.equal(JSON.stringify(noRepeat.getSnapshot()),JSON.stringify(after));
    }else{
      const source=mode==='skip'?own.hand:own.deck,child=source.find(c=>c.id===chosen[0]);assert(child);
      assert.equal(E.getReferenceEffectRecord(changed).officialCardId,E.getReferenceEffectRecord(child).officialCardId);
      assert(changed.evolutionCards.some(c=>c.id===child.id));
      assert(!next[mode==='skip'?'hand':'deck'].some(c=>c.id===child.id));
      if(mode==='skip'){
        const early=structuredClone(before),target=[early.players[0].active,...early.players[0].bench].find(c=>c.id===ident);target.enteredTurn=early.turnNumber;
        const replay=port(early);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(early));
      }else{
        assert(next.turnLimits.supporterUsed);
        assert(after.history.slice(before.history.length).some(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference));
      }
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const save=p.getResumeSnapshot();assert(p.restoreSession(save).ok);assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='DRAW_CARDS'&&e.plan.socialIntroduction){
    const own=before.players[0],next=after.players[0],count=Math.min(3,own.deck.length),drawn=Array.from(own.deck.slice(0,count),c=>c.id);
    assert(count===3,'NO_SOCIAL_DRAW_THREE_FIXTURE');
    assert.deepEqual(Array.from(next.hand,c=>c.id).sort(),[...Array.from(own.hand.filter(c=>c.id!==t.sourceId),c=>c.id),...drawn].sort());
    assert.deepEqual(Array.from(next.deck,c=>c.id),Array.from(own.deck.slice(count),c=>c.id));
    assert(next.discard.some(c=>c.id===t.sourceId)&&next.turnLimits.supporterUsed);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const save=p.getResumeSnapshot();assert(p.restoreSession(save).ok);assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='TRAINER_COIN_ENERGY'){
    const action=t.action||o.action,own=before.players[0],energies=own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial),targets=[own.active,...own.bench],seen=new Set();
    for(const seed of [3,0,682,686]){
      const initial={...before,referenceRngState:seed},replay=port(initial);assert(replay.dispatch('you',action).ok);
      const state=replay.getSnapshot(),flips=state.history.slice(before.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean'&&!ev.details.reference);
      assert.equal(flips.length,2);seen.add(flips.map(ev=>Number(ev.details.heads)).join(''));
      if(!flips.every(ev=>ev.details.heads)){
        assert(!state.pendingReferenceChoice);assert.deepEqual(Array.from(state.players[0].deck,c=>c.id),Array.from(own.deck,c=>c.id));
        assert(!state.history.slice(before.history.length).some(ev=>['ATTACH_ENERGY','SHUFFLE_DECK'].includes(ev.details?.command)&&!ev.details.reference));continue;
      }
      assert.equal(state.pendingReferenceChoice?.kind,'TRAINER_COIN_ENERGY');
      assert.deepEqual(Array.from(state.pendingReferenceChoice.options),[...Array.from(energies,c=>c.id),null]);assert.equal(replay.getView('ai').pendingReferenceChoice.options,undefined);
      const invalid=own.deck.find(c=>c.kind!=='energy');assert(invalid);assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:invalid.id}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      const skip=port(state);assert(skip.dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok);assert(!skip.getSnapshot().pendingReferenceChoice);assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(skip.getSnapshot())));
      for(const target of targets){
        const next=port(state),chosen=energies[0].id;assert(next.dispatch('you',{type:'resolve_reference_choice',deckCardId:chosen}).ok);
        const pending=next.getSnapshot();assert.deepEqual(Array.from(pending.pendingReferenceChoice.options),Array.from(targets,c=>c.id));
        const save=next.getResumeSnapshot();assert(next.restoreSession(save).ok);assert.equal(JSON.stringify(next.getSnapshot()),JSON.stringify(pending));
        assert.equal(next.dispatch('you',{type:'resolve_reference_choice',targetInstanceId:before.players[1].active.id}).ok,false);
        assert(next.dispatch('you',{type:'resolve_reference_choice',targetInstanceId:target.id}).ok);const end=next.getSnapshot(),side=end.players[0];assert(!end.pendingReferenceChoice);
        assert([side.active,...side.bench].find(c=>c.id===target.id).energyCards.some(c=>c.id===chosen));assert(!side.deck.some(c=>c.id===chosen));assert.equal(side.normalEnergyAttached,own.normalEnergyAttached);
        assert.equal(end.history.slice(state.history.length).filter(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference).length,1);assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(end)));
      }
    }
    assert.equal(seen.size,4);
  }
  if(e.plan.previousKnockoutType){
    const action=t.action||o.action,[own,other]=before.players,receipt=before.history.find(e=>e.type==='knockout'&&e.details?.referenceKnockoutPrintId);
    assert(receipt,'NO_TYPED_KO_RECEIPT');
    for(const variant of ['missing','generic','old','opponent','wrongType']){
      const start=structuredClone(before),e=start.history.find(e=>e.type==='knockout'&&e.details?.referenceKnockoutPrintId);
      if(variant==='missing')start.history.splice(start.history.indexOf(e),1);
      if(variant==='generic'){delete e.details.referenceKnockoutPrintId;delete e.details.referenceKnockoutInstanceId;}
      if(variant==='old')e.turnNumber-=2;
      if(variant==='opponent')e.details.targetPlayerId=other.id;
      if(variant==='wrongType'){const wrong=[own.active,...own.bench,...own.deck].find(c=>{const r=E.getReferenceEffectRecord(c);return r.category==='pokemon'&&(!r.name.startsWith('ロケット団の')&&!verifiedMegaRecord(r));});if(!wrong)return {status:'BLOCKED',reason:'NO_TYPED_KO_NEGATIVE_PRINT'};e.details.referenceKnockoutPrintId=E.getReferenceEffectRecord(wrong).officialCardId;}
      const replay=port(start),saved=replay.getSnapshot();assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(saved));
    }
    if(e.plan.mechanic==='TRAINER_TYPED_KO_RESET'){
      assert.equal(after.players[0].hand.length,5);assert.equal(after.players[1].hand.length,3);
      for(const [i,side] of [own,other].entries()){
        const expected=[...side.deck,...side.hand.filter(c=>c.id!==t.sourceId)].map(c=>c.id).sort(),next=after.players[i];
        assert.deepEqual([...Array.from(next.deck,c=>c.id),...Array.from(next.hand,c=>c.id)].sort(),expected);
      }
      assert.equal(after.history.slice(before.history.length).filter(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference).length,2);
    }else{
      const energy=own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial).slice(0,2).map(c=>c.id),replay=port(before);
      assert(replay.dispatch('you',{...action,selections:{energy,attachTo0:[own.active.id]}}).ok);
      const end=replay.getSnapshot();assert(energy.every(id=>end.players[0].active.energyCards.some(c=>c.id===id)));assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const replay=port(after);assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='TRAINER_EX_ATTACK_PROTECTION'){
    const action=t.action||o.action,other=before.players[1],chosen=action.selections.cards[0],target=[after.players[0].active,...after.players[0].bench].find(c=>c.id===chosen);
    assert(target&&target.referenceExAttackProtection?.opponentTurn===before.turnNumber+1);
    assert.equal([after.players[0].active,...after.players[0].bench].filter(c=>c.referenceExAttackProtection).length,1);
    assert(after.players[0].turnLimits.supporterUsed&&after.players[0].discard.some(c=>c.id===t.sourceId));
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{cards:[other.active.id]}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    const start=structuredClone(before),side=start.players[1];side.prizeCards.push(side.hand.pop());side.prizes=3;
    const denied=port(start);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(start));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const saved=port(after);assert(saved.restoreSession(saved.getResumeSnapshot()).ok);assert.equal(JSON.stringify(saved.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.discardRecoveryForbidden||e.plan.oneStatus){
    const action=t.action||o.action,own=before.players[0],next=after.players[0],target=action.selections.cards[0],prior=[own.active,...own.bench].find(c=>c.id===target),now=[next.active,...next.bench].find(c=>c.id===target);
    assert(prior&&now&&next.discard.some(c=>c.id===t.sourceId));
    assert.equal(now.damage,Math.max(0,prior.damage-e.plan.amount));
    if(e.plan.oneStatus){assert.equal(target,own.active.id);assert(!now.statusCondition);if(own.bench.length){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,cards:[own.bench[0].id]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));}}
    if(e.plan.oneStatus){
      const setup=structuredClone(before),mon=setup.players[0].active;
      mon.statusCondition='CONFUSED';mon.referenceExtraStatuses=['POISONED'];
      for(const status of ['POISONED','CONFUSED']){
        const remaining=status==='POISONED'?'CONFUSED':'POISONED',replay=port(setup),start=replay.getSnapshot();
        for(const invalid of [[],['ASLEEP'],[status,remaining]]){
          assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,status:invalid}}).ok,false);
          assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(start));
        }
        assert(replay.dispatch('you',{...action,selections:{...action.selections,status:[status]}}).ok);
        const end=replay.getSnapshot(),after=end.players[0].active;
        assert.equal(after.statusCondition,remaining);
        assert.equal(after.referenceExtraStatuses,undefined);
        assert.equal(after.damage,Math.max(0,mon.damage-e.plan.amount));
        assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
      }
    }
    if(e.plan.discardRecoveryForbidden){
      const physical=next.discard.find(c=>c.id===t.sourceId),r=E.getReferenceEffectRecord(physical);
      for(const destination of ['deck','hand']){const plan={category:'any',zone:'discard',destination};assert(!massTransferCandidate(physical,plan));assert(!recoveryRecordAllowed(r,plan));}
      assert(massTransferCandidate(physical,{category:'any',zone:'deck',destination:'hand'}));
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const replay=port(after);assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='TRAINER_OGERPON_SWAP'){
    const action=t.action||o.action,own=before.players[0],old=own.active,oldRecord=E.getReferenceEffectRecord(old);
    const incoming=own.discard.find(c=>{const r=c.kind==='pokemon'&&E.getReferenceEffectRecord(c);return r?.facts.basic&&r.facts.hp>old.damage&&(e.plan.pairRequired?r.name!==oldRecord.name:r.name===oldRecord.name);});
    assert(incoming,e.plan.pairRequired?'NO_BASIC_DIFFERENT_NAME_FIXTURE':'NO_OGERPON_SAME_NAME_FIXTURE');
    const pair=e.plan.pairRequired?own.hand.find(c=>c.id!==t.sourceId&&E.getReferenceEffectRecord(c)?.mainPlan?.pairRequired):null;
    if(e.plan.pairRequired)assert(pair,'NO_PHYSICAL_PAIR_PROOF');
    const act={...action,selections:{...(pair?{swapPair:[pair.id]}:{}),swapTarget:[old.id],swapDiscard:[incoming.id]}},replay=port(before);
    if(pair){for(const bad of [[],[t.sourceId],[pair.id,pair.id]]){assert.equal(replay.dispatch('you',{...act,selections:{...act.selections,swapPair:bad}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}}
    for(const bad of [{swapTarget:[before.players[1].active.id],swapDiscard:[incoming.id]},{swapTarget:[old.id],swapDiscard:[old.id]}]){
      assert.equal(replay.dispatch('you',{...act,selections:{...act.selections,...bad}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    assert(replay.dispatch('you',act).ok);const end=replay.getSnapshot(),p=end.players[0],swapped=p.active;
    if(pair){assert(p.discard.some(c=>c.id===pair.id)&&p.discard.some(c=>c.id===t.sourceId));assert(!p.hand.some(c=>c.id===pair.id));}
    assert.equal(swapped.id,incoming.id);assert.equal(swapped.cardId,incoming.id);assert.equal(swapped.damage,old.damage);assert.equal(swapped.enteredTurn,old.enteredTurn);assert.equal(swapped.statusCondition,old.statusCondition);
    assert.deepEqual(JSON.parse(JSON.stringify(swapped.referenceProtection)),JSON.parse(JSON.stringify(old.referenceProtection)));
    assert.deepEqual(Array.from(swapped.energyCards,c=>c.id),Array.from(old.energyCards,c=>c.id));assert.deepEqual(Array.from(swapped.tools||[],c=>c.id),Array.from(old.tools||[],c=>c.id));
    const out=p.discard.find(c=>c.id===old.id);assert(out&&!out.energyCards?.length&&!out.tools?.length&&!out.statusCondition&&!out.referenceProtection);
    const newRecord=E.getReferenceEffectRecord(swapped),oldUses=own.turnLimits.abilityUses||{},newUses=p.turnLimits.abilityUses||{};
    const usedNames=new Set([...(own.turnLimits.referenceSwapAbilityNames?.[old.id]||[]),...oldRecord.abilities.filter(a=>oldUses[old.id+':'+a.effectId]).map(a=>a.name)]);
    for(const ability of newRecord.abilities)assert.equal(!!newUses[swapped.id+':'+ability.effectId],usedNames.has(ability.name),'SWAP_ABILITY_NAME_INHERITANCE');
    assert(!Object.keys(newUses).some(k=>k.startsWith(old.id+':')),'SWAP_OLD_ABILITY_ID_RETAINED');
    if(e.plan.pairRequired)assert.notEqual(newRecord.name,oldRecord.name,'SWAP_DIFFERENT_NAME_NOT_TESTED');
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));assert.equal(p.bench.length,own.bench.length);
    const save=replay.getResumeSnapshot();assert(replay.restoreSession(save).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
  }
  if(e.plan.mechanic==='TRAINER_OPPONENT_TOP_BENCH'){
    const action=t.action||o.action,[own,other]=before.players,top=other.deck.slice(0,5),eligible=top.filter(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.basic),outside=other.deck.slice(5).find(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.basic);
    assert(eligible.length>=2&&outside,'NO_OPPONENT_TOP_BENCH_BOUNDARY');
    for(const count of [0,1,2]){
      const replay=port(before);assert(replay.dispatch('you',action).ok);let state=replay.getSnapshot(),choice=state.pendingReferenceChoice;
      assert(choice?.kind==='TRAINER_OPPONENT_TOP_BENCH');assert.deepEqual(Array.from(choice.revealed,c=>c.id),Array.from(top,c=>c.id));
      const invalid={type:'resolve_reference_choice',deckCardId:outside.id};assert.equal(replay.dispatch('you',invalid).ok,false);assert.equal(replay.dispatch('ai',{...invalid,deckCardId:eligible[0].id}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      const picked=[];
      for(const c of eligible.slice(0,count)){
        const resolve={type:'resolve_reference_choice',deckCardId:c.id};
        assert(E.getLegalActions(state,'you').actions.some(a=>a.type===resolve.type&&a.deckCardId===c.id));
        assert(replay.dispatch('you',resolve).ok);picked.push(c.id);state=replay.getSnapshot();
        if(state.pendingReferenceChoice){assert.deepEqual(Array.from(state.players[1].deck,c=>c.id),Array.from(other.deck,c=>c.id));const save=replay.getResumeSnapshot();assert(replay.restoreSession(save).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));}
      }
      if(state.pendingReferenceChoice)assert(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok);
      const end=replay.getSnapshot();assert(!end.pendingReferenceChoice);assert.equal(end.turnPlayer,before.turnPlayer);
      assert(picked.every(id=>end.players[1].bench.some(c=>c.id===id&&c.enteredTurn===before.turnNumber)));
      assert.deepEqual(Array.from(end.players[1].deck,c=>c.id).sort(),Array.from(other.deck.filter(c=>!picked.includes(c.id)),c=>c.id).sort());
      assert.equal(end.history.slice(before.history.length).filter(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference).length,1);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    }
  }
  if(e.plan.mechanic==='TRAINER_TOP_TYPED_BENCH'){
    const action=t.action||o.action,own=before.players[0],limit=e.plan.limit,typed=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.types.includes(e.plan.type);
    const evolved=own.deck.slice(0,limit).find(c=>typed(c)&&E.getReferenceEffectRecord(c).facts.stage>0),outside=own.deck.slice(limit).find(typed);
    assert(evolved&&outside,'NO_TOP_TYPED_BENCH_FIXTURE');
    const replay=port(before),start=replay.getSnapshot(),act={...action,selections:{cards:[evolved.id]}};
    for(const bad of [[],[outside.id],[evolved.id,evolved.id],[own.active.id]]){
      assert.equal(replay.dispatch('you',{...action,selections:{cards:bad}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(start));
    }
    assert(replay.dispatch('you',act).ok);const end=replay.getSnapshot(),next=end.players[0],placed=next.bench.find(c=>c.id===evolved.id);
    assert(placed&&placed.stage===E.getReferenceEffectRecord(evolved).facts.stage&&placed.enteredTurn===before.turnNumber);
    assert(!placed.evolutionCards?.length&&placed.entryWindow===-1);
    assert.deepEqual(Array.from(next.deck.slice(0,own.deck.length-limit),c=>c.id),Array.from(own.deck.slice(limit),c=>c.id));
    assert.deepEqual(Array.from(next.deck.slice(own.deck.length-limit),c=>c.id).sort(),Array.from(own.deck.slice(0,limit).filter(c=>c.id!==evolved.id),c=>c.id).sort());
    assert(next.discard.some(c=>c.id===t.sourceId)&&next.turnLimits.supporterUsed);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    const save=replay.getResumeSnapshot();assert(replay.restoreSession(save).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    for(const turn of [1,2]){const first=structuredClone(before);first.turnNumber=turn;const denied=port(first),state=denied.getSnapshot();assert.equal(denied.dispatch('you',act).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(state));}
    const negative=structuredClone(before),side=negative.players[0],non=side.deck.filter(c=>!typed(c));
    assert(non.length>=limit,'NO_TOP_TYPED_BENCH_EMPTY_WINDOW_FIXTURE');side.deck=[...non,...side.deck.filter(typed)];
    const empty=port(negative);assert(empty.dispatch('you',{...action,selections:{cards:[]}}).ok);const result=empty.getSnapshot();assert.equal(result.players[0].bench.length,side.bench.length);
    assert.deepEqual(Array.from(result.players[0].deck.slice(0,side.deck.length-limit),c=>c.id),Array.from(side.deck.slice(limit),c=>c.id));assert.deepEqual(Array.from(S.identities(negative)),Array.from(S.identities(result)));
  }
  if(e.plan.mechanic==='TRAINER_PRIZE_HAND_SWAP'){
    const action=t.action||o.action,[own,other]=before.players;
    assert(other.hand.length&&other.prizeCards.length,'NO_PRIZE_HAND_SWAP_FIXTURE');
    for(const value of ['keep','swap']){
      const replay=port(before);assert(replay.dispatch(own.id,action).ok);
      const state=replay.getSnapshot(),choice=state.pendingReferenceChoice;assert.equal(choice.kind,'TRAINER_PRIZE_HAND_SWAP');
      const p=state.players[1],slot=choice.prizeSlot,prizeId=p.prizeSlots[slot],handId=choice.handId;
      assert(p.referenceFaceUpPrizes[prizeId]);assert.equal(replay.getView(other.id).pendingReferenceChoice.hand,undefined);
      assert(replay.getView(own.id).players[1].faceUpPrizes[slot]);
      for(const viewer of [own.id,other.id])assert(!replay.getView(viewer).history.some(ev=>ev.details?.prizeInstanceId||ev.details?.previousPrizeInstanceId),'FACEUP_RECEIPT_PHYSICAL_ID_LEAK');
      const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      assert.equal(replay.dispatch(other.id,{type:'resolve_reference_choice',prizeSwap:value}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      assert(replay.dispatch(own.id,{type:'resolve_reference_choice',prizeSwap:value}).ok);
      const end=replay.getSnapshot(),next=end.players[1];assert(!end.pendingReferenceChoice);assert.equal(next.prizes,other.prizes);
      assert.equal(next.prizeSlots[slot],value==='swap'?handId:prizeId);
      assert(next.referenceFaceUpPrizes[next.prizeSlots[slot]]);
      assert(next.hand.some(c=>c.id===(value==='swap'?prizeId:handId)));assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      const again=port(end);assert(again.restoreSession(again.getResumeSnapshot()).ok);assert.equal(JSON.stringify(again.getSnapshot()),JSON.stringify(end));
      const mutations=[
       g=>delete g.players[1].referenceFaceUpPrizes,
       g=>{g.players[1].referenceFaceUpPrizes[g.players[1].prizeSlots[slot]].name='不正';},
       g=>{g.players[1].referenceFaceUpPrizes['unknown']={name:'unknown',officialCardId:'unknown'};},
       g=>{const receipt=g.history.find(ev=>ev.details?.mechanic==='TRAINER_PRIZE_HAND_SWAP'&&ev.details?.prizeInstanceId);delete receipt.details.prizeInstanceId;}
      ];
      for(const mutate of mutations){const bad=structuredClone(end);mutate(bad);assert.throws(()=>port(bad),/FACEUP|INVALID|PRIZE/);}
    }
  }
  if(e.plan.mechanic==='TRAINER_PRIZE_AGREEMENT'){
    const act=t.action||o.action,[own,other]=before.players,resolve=value=>({type:'resolve_reference_choice',agreementChoice:value});
    for(const accepted of [false,true]){
      const replay=port(before);assert(replay.dispatch(own.id,act).ok);
      let state=replay.getSnapshot();assert.equal(state.pendingReferenceChoice.stage,'ask');assert.equal(state.pendingReferenceChoice.playerId,other.id);
      assert.equal(replay.getView(own.id).pendingReferenceChoice.options,undefined);
      assert.equal(replay.dispatch(own.id,resolve('accept')).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      assert(replay.dispatch(other.id,resolve(accepted?'accept':'decline')).ok);
      const chosen=[];
      if(accepted)for(const side of [own,other]){
        state=replay.getSnapshot();const choice=state.pendingReferenceChoice;assert.equal(choice.playerId,side.id);
        const slot=choice.options.at(-1);chosen.push(slot);
        const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
        assert.equal(replay.dispatch(side.id,resolve('prize-slot-99')).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
        assert(replay.dispatch(side.id,resolve(slot)).ok);
      }
      const end=replay.getSnapshot();assert(!end.pendingReferenceChoice);
      for(const [i,side] of [own,other].entries()){
        const next=end.players[i];assert.equal(next.prizes,side.prizes-(accepted?1:0));
        if(accepted){const slot=Number(chosen[i].slice('prize-slot-'.length)),ident=(side.prizeSlots||side.prizeCards.map(c=>c.id))[slot];assert(next.hand.some(c=>c.id===ident));assert(!next.prizeCards.some(c=>c.id===ident));assert.equal(next.prizeSlots[slot],null);}
        else{assert.equal(next.deck.length,side.deck.length-(i===0?Math.min(4,side.deck.length):0));}
      }
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
  }
  if(e.plan.mechanic==='TRAINER_PRIZE_AGREEMENT'){
    const act=t.action||o.action,resolve=value=>({type:'resolve_reference_choice',agreementChoice:value});
    // Official FAQ: simultaneous last prizes draw; refusal with an empty deck is legal.
    for(const [a,b,accept] of [[1,1,true],[1,2,true],[2,1,true],[1,1,false],[2,2,false]]){
      const start=structuredClone(before),[own,other]=start.players;
      for(const [side,count] of [[own,a],[other,b]]){
        assert(side.prizeCards.length>=count,'AGREEMENT_TERMINAL_FIXTURE');
        const slots=side.prizeSlots||side.prizeCards.map(c=>c.id);
        side.hand.push(...side.prizeCards.splice(0,side.prizeCards.length-count));
        const remain=new Set(side.prizeCards.map(c=>c.id));
        side.prizeSlots=Array.from({length:6},(_,i)=>remain.has(slots[i])?slots[i]:null);
        side.prizes=count;
      }
      if(!accept)own.hand.push(...own.deck.splice(0));
      const replay=port(start);assert(replay.dispatch(own.id,act).ok,'AGREEMENT_TERMINAL_PLAY');
      let state=replay.getSnapshot();assert.equal(state.status,'active');
      assert(replay.dispatch(other.id,resolve(accept?'accept':'decline')).ok);
      if(accept){
        for(const side of [own,other]){
          state=replay.getSnapshot();
          assert.equal(state.status,'active','AGREEMENT_PREMATURE_FINISH');
          assert.deepEqual(Array.from(state.players,p=>p.prizes),[a,b],'AGREEMENT_PREMATURE_PRIZE');
          const choice=state.pendingReferenceChoice;assert.equal(choice.playerId,side.id);
          const snapshot=replay.getResumeSnapshot();assert(replay.restoreSession(snapshot).ok);
          const slot=choice.options[0];assert(replay.dispatch(side.id,resolve(slot)).ok);
        }
      }
      const end=replay.getSnapshot();
      assert(!end.pendingReferenceChoice);
      assert.deepEqual(Array.from(end.players,p=>p.prizes),[a-(accept?1:0),b-(accept?1:0)]);
      if(accept){assert.equal(end.status,'finished');assert.equal(end.winner,a===1&&b===1?null:a===1?own.id:other.id);}
      else{assert.equal(end.status,'active');assert.equal(end.players[0].deck.length,0);assert.equal(end.players[0].hand.length,own.hand.length-1);}
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      const snapshot=replay.getResumeSnapshot();assert(replay.restoreSession(snapshot).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
  }
  if(e.plan.mechanic==='TRAINER_HP_QUIZ'){
    const action=t.action||o.action,[own,other]=before.players,target=own.hand.find(c=>c.kind==='pokemon'),r=E.getReferenceEffectRecord(target);
    const act={...action,selections:{quizCard:[target.id]}};
    for(const answerHp of [r.facts.hp,0]){
      const replay=port(before);assert(replay.dispatch(own.id,act).ok);const state=replay.getSnapshot(),choice=state.pendingReferenceChoice;
      assert.equal(choice.kind,'TRAINER_HP_QUIZ');assert.equal(choice.playerId,other.id);assert.equal(choice.name,r.name);
      const view=replay.getView(other.id);assert.equal(view.pendingReferenceChoice.quizCardId,undefined);assert.equal(view.pendingReferenceChoice.hp,undefined);assert.equal(view.pendingReferenceChoice.name,r.name);
      assert(!view.history.slice(before.history.length).some(ev=>ev.details?.quizCardId===target.id));
      const save=replay.getResumeSnapshot();assert(replay.restoreSession(save).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      const resolve={type:'resolve_reference_choice',answerHp};assert.equal(replay.dispatch(own.id,resolve).ok,false);assert.equal(replay.dispatch(other.id,{...resolve,answerHp:-1}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      assert(E.getLegalActions(state,other.id).actions.some(a=>a.type===resolve.type&&a.answerHp===answerHp));
      assert(replay.dispatch(other.id,resolve).ok);const end=replay.getSnapshot();assert(!end.pendingReferenceChoice);assert.equal(end.turnPlayer,own.id);
      for(const [index,side] of [own,other].entries()){const next=end.players[index],drawn=(answerHp===r.facts.hp?index===1:index===0)?4:0;
        assert.deepEqual(Array.from(next.hand,c=>c.id).sort(),[...Array.from(side.hand.filter(c=>c.id!==t.sourceId),c=>c.id),...Array.from(side.deck.slice(0,drawn),c=>c.id)].sort());assert.deepEqual(Array.from(next.deck,c=>c.id),Array.from(side.deck.slice(drawn),c=>c.id));}
      assert(end.players[0].hand.some(c=>c.id===target.id));assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(end.history.slice(state.history.length).some(ev=>ev.details?.command==='REVEAL'&&ev.details.officialCardId===r.officialCardId&&ev.details.correct===(answerHp===r.facts.hp)));
    }
    const denied=port(before);assert.equal(denied.dispatch(own.id,{...act,selections:{quizCard:[]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='TRAINER_POKEMON_EXCHANGE'){
    const action=t.action||o.action,own=before.players[0],pool=own.hand.filter(c=>c.kind==='pokemon');
    for(const n of [1,2]){
      const returned=Array.from(pool.slice(0,n),c=>c.id),act={...action,selections:{returnCards:returned}};
      for(const count of [0,n]){
        const replay=port(before);assert(replay.dispatch('you',act).ok);let state=replay.getSnapshot();
        assert(returned.every(id=>state.players[0].deck.some(c=>c.id===id)&&!state.players[0].hand.some(c=>c.id===id)));
        assert(!state.history.slice(before.history.length).some(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference));
        const picked=[];
        for(let i=0;i<count;i++){
          const choice=state.pendingReferenceChoice;assert(choice?.exchange&&choice.kind==='DECK_POKEMON_SEARCH');assert.equal(replay.getView('ai').pendingReferenceChoice.options,undefined);
          const options=state.players[0].deck.filter(c=>c.kind==='pokemon');assert.deepEqual(Array.from(choice.options),[...Array.from(options,c=>c.id),null]);
          const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
          const bad=state.players[0].deck.find(c=>c.kind!=='pokemon');if(bad){assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:bad.id}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));}
          const selected=returned[i];assert(choice.options.includes(selected));assert(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:selected}).ok);picked.push(selected);state=replay.getSnapshot();
        }
        if(state.pendingReferenceChoice){assert(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok);state=replay.getSnapshot();}
        assert(!state.pendingReferenceChoice);assert.equal(state.history.slice(before.history.length).filter(ev=>ev.details?.command==='SHUFFLE_DECK'&&!ev.details.reference).length,1);
        const expected=own.hand.filter(c=>c.id!==t.sourceId&&!returned.includes(c.id)).map(c=>c.id).concat(picked);
        assert.deepEqual(Array.from(state.players[0].hand,c=>c.id).sort(),Array.from(expected).sort());assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(state)));
      }
    }
    const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{returnCards:[]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='TRAINER_HAND_TRIM'){
    const q=e.plan,action=t.action||o.action,[own,other]=before.players,selected=[];
    const replay=port(after),expectedSides=[other.id,...(q.both?[own.id]:[])];
    for(const sideId of expectedSides){
      let state=replay.getSnapshot(),side=state.players.find(x=>x.id===sideId);
      while(side.hand.length>q.limit){
        const choice=state.pendingReferenceChoice;assert.equal(choice?.kind,'TRAINER_HAND_TRIM');assert.equal(choice.playerId,sideId);
        assert.deepEqual(Array.from(choice.options),Array.from(side.hand,c=>c.id));
        const nonOwner=state.players.find(x=>x.id!==sideId).id;
        assert.equal(replay.getView(nonOwner).pendingReferenceChoice.options,undefined);
        const save=replay.getResumeSnapshot();assert(replay.restoreSession(save).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
        const selectedId=side.hand.at(-1).id,resolve={type:'resolve_reference_choice',handCardId:selectedId};
        assert.equal(replay.dispatch(nonOwner,resolve).ok,false);assert.equal(replay.dispatch(sideId,{...resolve,handCardId:'invalid'}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
        assert(E.getLegalActions(state,sideId).actions.some(a=>a.type===resolve.type&&a.handCardId===selectedId));
        assert(replay.dispatch(sideId,resolve).ok);selected.push({sideId,selectedId});
        const next=replay.getSnapshot();assert.equal(next.players.find(x=>x.id===sideId).hand.length,side.hand.length-1);
        assert(next.players.find(x=>x.id===sideId).discard.some(c=>c.id===selectedId));state=next;side=state.players.find(x=>x.id===sideId);
      }
    }
    const end=replay.getSnapshot();assert(!end.pendingReferenceChoice);assert.equal(end.turnPlayer,before.turnPlayer);
    for(const side of [own,other]){
      const next=end.players.find(x=>x.id===side.id),removed=new Set(selected.filter(x=>x.sideId===side.id).map(x=>x.selectedId));if(side.id===own.id)removed.add(t.sourceId);
      assert.deepEqual(Array.from(next.hand,c=>c.id),Array.from(side.hand.filter(c=>!removed.has(c.id)),c=>c.id));
      assert.deepEqual(Array.from(next.deck,c=>c.id),Array.from(side.deck,c=>c.id));
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    const negative=structuredClone(before);for(const side of negative.players){const keep=side.id===own.id?q.limit+1:q.limit;while(side.hand.length>keep){const i=side.hand.findIndex(c=>c.id!==t.sourceId);side.deck.push(side.hand.splice(i,1)[0]);}}
    const denied=port(negative);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(negative));
  }
  if(e.plan.mechanic==='TRAINER_COIN_COUNTER'){
    const action=t.action||o.action,amount=e.plan.amount,[own,other]=before.players;
    const targets=[other.active,...other.bench].filter(Boolean);
    if(targets.length<2||[own.active,...targets].some(c=>c.hp-c.damage<=amount*10))return {status:'BLOCKED',reason:'NO_SAFE_COIN_COUNTER_FIXTURE'};
    const seen=new Set();
    for(const seed of [0,682]){
      const initial={...before,referenceRngState:seed},replay=port(initial);assert(replay.dispatch('you',action).ok);
      const state=replay.getSnapshot(),flips=state.history.slice(before.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean'&&!ev.details.reference);
      assert.equal(flips.length,1);const heads=flips[0].details.heads;seen.add(heads);
      assert(state.players[0].discard.some(c=>c.id===t.sourceId));
      const proof=(end,target)=>{for(const c of [own.active,...own.bench,...targets]){const n=end.players.flatMap(p=>[p.active,...p.bench]).find(x=>x?.id===c.id);assert(n);assert.equal(n.damage,c.damage+(c.id===target.id?amount*10:0));}assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(end)));};
      if(!heads){assert(!state.pendingReferenceChoice);proof(state,own.active);continue;}
      const choice=state.pendingReferenceChoice;assert.equal(choice?.kind,'TRAINER_COIN_COUNTER');assert.deepEqual(Array.from(choice.options),Array.from(targets,c=>c.id));
      const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',targetInstanceId:own.active.id}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      for(const target of targets){const next=port(state);assert(next.dispatch('you',{type:'resolve_reference_choice',targetInstanceId:target.id}).ok);const end=next.getSnapshot();assert(!end.pendingReferenceChoice);proof(end,target);assert(end.history.slice(state.history.length).some(ev=>ev.details?.command==='PLACE_DAMAGE_COUNTERS'&&ev.details.targetInstanceId===target.id&&ev.details.counterCount===amount));}
    }
    assert.equal(seen.size,2);
  }
  if(e.plan.mechanic==='TRAINER_FOSSIL_BASIC'){
    const [own,other]=before.players,side=after.players[0],mon=side.bench.find(c=>c.id===t.sourceId);
    assert(mon&&mon.kind==='pokemon'&&mon.basic&&mon.stage===0&&mon.hp===60&&mon.prizeCount===1&&mon.enteredTurn===before.turnNumber);
    assert.equal(mon.referenceFossilBase.kind,'trainer');assert.equal(mon.referenceFossilBase.cardType,'ITEM');
    assert(!side.discard.some(c=>c.id===mon.id));assert.deepEqual(S.identities(before),S.identities(after));
    const discard={type:'discard_fossil',sourceInstanceId:mon.id},replay=port(after);
    assert(replay.dispatch('you',discard).ok);const end=replay.getSnapshot();
    const restored=end.players[0].discard.find(c=>c.id===mon.id);assert(restored?.kind==='trainer'&&restored.cardType==='ITEM'&&!restored.referenceFossilBase);
    assert.equal(end.players[1].prizes,other.prizes);assert.deepEqual(S.identities(before),S.identities(end));
    assert(!replay.dispatch('you',discard).ok);
    const promoted=structuredClone(after),p=promoted.players[0],index=p.bench.findIndex(c=>c.id===mon.id);[p.active,p.bench[index]]=[p.bench[index],p.active];
    const active=port(promoted);assert(!E.getLegalActions(active.getSnapshot(),'you').actions.some(a=>a.type==='retreat'));
    assert(!active.dispatch('you',{type:'retreat',benchInstanceId:p.bench[index].id,energyIds:[]}).ok);
    assert(active.dispatch('you',discard).ok);assert.equal(active.getSnapshot().players[1].prizes,other.prizes);
  }
  if(e.plan.mechanic==='TRAINER_OPPONENT_NAME_SEARCH'){
    const [own,other]=before.players,action=t.action||o.action,names=new Set([other.active,...other.bench].map(c=>E.getReferenceEffectRecord(c).name));
    const pool=own.deck.filter(c=>c.kind==='pokemon'&&names.has(E.getReferenceEffectRecord(c).name));
    const chosen=action.selections.cards;
    assert(chosen.length===1&&pool.some(c=>c.id===chosen[0]));
    assert(after.players[0].hand.some(c=>c.id===chosen[0]));
    const wrong=own.deck.find(c=>c.kind==='pokemon'&&!names.has(E.getReferenceEffectRecord(c).name));
    assert(wrong,'NO_WRONG_NAME_FIXTURE');
    const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{cards:[wrong.id]}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);
    const skip=port(before);assert(skip.dispatch('you',{...action,selections:{cards:[]}}).ok);assert.deepEqual(S.identities(before),S.identities(skip.getSnapshot()));
  }
  if(e.plan.mechanic==='TRAINER_TYPED_SPLIT_RECOVER'){
    const own=before.players[0],action=t.action||o.action,plan=e.plan;
    const pokemon=own.discard.filter(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
    const energy=own.discard.filter(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type);
    assert(pokemon.length>=plan.limit&&energy.length>=plan.limit);
    for(const keys of [['pokemon'],['energy'],['pokemon','energy']]){
      const selections={pokemon:keys.includes('pokemon')?pokemon.slice(0,plan.limit).map(c=>c.id):[],energy:keys.includes('energy')?energy.slice(0,plan.limit).map(c=>c.id):[]};
      const replay=port(before);assert(replay.dispatch('you',{...action,selections}).ok);
      const end=replay.getSnapshot(),p=end.players[0],chosen=[...selections.pokemon,...selections.energy];
      assert(chosen.every(id=>p.deck.some(c=>c.id===id)&&!p.discard.some(c=>c.id===id)));
      assert.deepEqual(S.identities(before),S.identities(end));
      assert(end.history.slice(before.history.length).some(ev=>ev.details?.command==='REVEAL'&&chosen.every(id=>ev.details.cardIds.includes(id))));
    }
    const wrong=own.discard.find(c=>c.kind==='energy'&&c.energyType!==plan.type);assert(wrong);
    for(const selections of [{pokemon:[],energy:[]},{pokemon:[],energy:[wrong.id]},{pokemon:[energy[0].id],energy:[]},{pokemon:[pokemon[0].id,pokemon[0].id],energy:[]}]){
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections}).ok,false);assert.deepEqual(denied.getSnapshot(),before);
    }
  }
  if(e.plan.mechanic==='TRAINER_POISON_RETREAT_LOCK'){
    const plan=e.plan,other=after.players[1];
    assert.equal(other.referencePoisonRetreatLock?.turn,before.turnNumber+1);
    assert.equal(after.players[0].referencePoisonRetreatLock,undefined);
    const next=port(after),end=E.getLegalActions(after,'you').actions.find(a=>a.type==='end_turn');
    assert(end&&next.dispatch('you',end).ok);
    const base=next.getSnapshot(),op=base.players[1];
    assert.equal(base.turnPlayer,op.id);
    assert(op.bench.length>0&&op.active.retreatCost===0,'NO_FREE_RETREAT_FIXTURE');
    const action={type:'retreat',benchInstanceId:op.bench[0].id,energyIds:[]};
    for(const status of [null,'POISONED','CONFUSED','BURNED']){
      const start=structuredClone(base);start.players[1].active.statusCondition=status;
      const replay=port(start),snapshot=replay.getSnapshot(),blocked=status==='POISONED';
      assert.equal(E.getLegalActions(snapshot,op.id).actions.some(a=>a.type==='retreat'),!blocked);
      assert.equal(replay.dispatch(op.id,action).ok,!blocked);
      if(blocked)assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(snapshot));
      else assert.equal(replay.getSnapshot().players[1].active.id,action.benchInstanceId);
    }
    const clean=structuredClone(base);delete clean.players[1].referencePoisonRetreatLock;clean.players[1].active.statusCondition='POISONED';
    const replay=port(clean);assert(replay.dispatch(op.id,action).ok);
    const swapped=structuredClone(base),p=swapped.players[1];[p.active,p.bench[0]]=[p.bench[0],p.active];p.active.statusCondition='POISONED';
    const newTarget=port(swapped);assert.equal(newTarget.dispatch(op.id,{...action,benchInstanceId:p.bench[0].id}).ok,false);
    const expired=port(base),endOther=E.getLegalActions(base,op.id).actions.find(a=>a.type==='end_turn');assert(endOther&&expired.dispatch(op.id,endOther).ok);
    assert.equal(expired.getSnapshot().players[1].referencePoisonRetreatLock,undefined);
  }
  if(e.plan.mechanic==='TRAINER_DRAW_END_DISCARD'){
    const [own,other]=before.players,side=after.players[0],plan=e.plan;
    const drawn=own.deck.slice(0,plan.amount);
    assert.equal(drawn.length,plan.amount);
    assert.deepEqual(Array.from(side.hand,c=>c.id),[...own.hand.filter(c=>c.id!==t.sourceId),...drawn].map(c=>c.id));
    assert.equal(after.turnNumber,before.turnNumber);
    assert.equal(side.referenceEndHandDiscard?.turn,before.turnNumber);
    assert.equal(side.referenceEndHandDiscard?.threshold,plan.threshold);
    for(const count of [0,4,5,6]){
      const start=structuredClone(after),p=start.players[0];
      while(p.hand.length>count)p.deck.push(p.hand.pop());
      while(p.hand.length<count){assert(p.deck.length);p.hand.push(p.deck.shift());}
      const prior=p.hand.map(c=>c.id),replay=port(start),endAction=E.getLegalActions(start,'you').actions.find(a=>a.type==='end_turn');
      assert(endAction&&replay.dispatch('you',endAction).ok,'NO_TRAINER_END_DISCARD_END_TURN');
      const end=replay.getSnapshot(),resolved=end.players[0];
      assert.equal(end.turnNumber,start.turnNumber+1);
      assert.equal(resolved.referenceEndHandDiscard,undefined);
      assert.deepEqual(Array.from(resolved.hand,c=>c.id),count>=plan.threshold?[]:prior);
      assert(prior.every(id=>count>=plan.threshold?resolved.discard.some(c=>c.id===id):!resolved.discard.some(c=>c.id===id)));
      const events=end.history.slice(start.history.length).filter(ev=>ev.details?.mechanic==='TRAINER_DRAW_END_DISCARD'&&ev.details.command==='DISCARD');
      assert.equal(events.length,count>=plan.threshold?1:0);
      assert.deepEqual(S.identities(start),S.identities(end));
    }
  }
  if(e.plan.endTrainerTurn){
    const plan=e.plan,action=t.action||o.action,[own,other]=before.players;
    const route=plan.mechanic==='MASS_ENERGY_ROUTE',key=route?'energy':'cards';
    const eligible=own.deck.filter(c=>route?c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type:E.getReferenceEffectRecord(c).category==='item');
    assert(eligible.length>=plan.limit,'NO_FULL_END_TURN_FIXTURE');
    const verifyEnd=(start,end)=>{
      assert.equal(end.turnNumber,start.turnNumber+1);
      assert.equal(end.turnPlayer,other.id);
      assert(!end.history.slice(start.history.length).some(ev=>ev.type==='attack'));
      assert(end.players[0].discard.some(c=>c.id===t.sourceId));
      assert.deepEqual(S.identities(start),S.identities(end));
    };
    verifyEnd(before,after);
    const selections={[key]:eligible.slice(0,plan.limit).map(c=>c.id)};
    if(route)selections.attachTo0=[own.active.id];
    const maximum=port(before);assert(maximum.dispatch('you',{...action,selections}).ok);
    const end=maximum.getSnapshot();verifyEnd(before,end);
    const destination=route?end.players[0].active.energyCards:end.players[0].hand;
    assert(selections[key].every(id=>destination.some(c=>c.id===id)));
    const skip=port(before);assert(skip.dispatch('you',{...action,selections:{[key]:[]}}).ok);verifyEnd(before,skip.getSnapshot());
    const invalid=port(before),wrong=own.deck.find(c=>!eligible.some(e=>e.id===c.id));
    assert(wrong,'NO_INELIGIBLE_END_TURN_RESOURCE');
    assert.equal(invalid.dispatch('you',{...action,selections:{...selections,[key]:[wrong.id]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    const stopped=port(end);assert.equal(stopped.dispatch('you',{...action,selections}).ok,false);
    assert.equal(JSON.stringify(stopped.getSnapshot()),JSON.stringify(end));
  }
  if(e.plan.mechanic==='SWITCH_SELF_ATTACK'&&e.plan.type){
    const action=t.action||o.action,own=before.players[0],eligible=own.bench.filter(c=>E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type));
    if(!eligible.length)return {status:'BLOCKED',reason:'NO_TYPED_SWITCH_FIXTURE'};
    assert(eligible.some(c=>c.id===action.targetIds?.[0]));
    assert.equal(after.players[0].active.id,action.targetIds[0]);
    assert(after.players[0].bench.some(c=>c.id===own.active.id));
    verifyPrintedAttack(before,after,e,Number(e.damage));
    const wrong=own.bench.find(c=>!eligible.some(x=>x.id===c.id));
    if(!wrong)return {status:'BLOCKED',reason:'NO_WRONG_TYPE_SWITCH_FIXTURE'};
    const bad=port(before);assert.equal(bad.dispatch('you',{...action,targetIds:[wrong.id]}).ok,false);assert.deepEqual(bad.getSnapshot(),before);
    const missing=port(before);assert.equal(missing.dispatch('you',{...action,targetIds:[]}).ok,false);assert.deepEqual(missing.getSnapshot(),before);
    assert.deepEqual(S.identities(before),S.identities(after));
  }
  if(e.plan.mechanic==='ATTACK_SELF_STATUS_CLEAR'){
    const action=t.action||o.action,source=before.players[0].active;
    assert.equal(source.statusCondition,'POISONED');
    const resolved=[after.players[0].active,...after.players[0].bench].find(c=>c?.id===source.id);
    assert(resolved&&!resolved.statusCondition&&!resolved.statusConditionInfo);
    assert(effectEvents.some(ev=>ev?.command==='STATUS_CONDITION'&&ev.targetInstanceId===source.id&&ev.status===null));
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    else assert(!effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defendingSide.active.id&&ev.amount>0));
    for(const status of [null,'BURNED']){
      const start=JSON.parse(JSON.stringify(before));start.players[0].active.statusCondition=status;delete start.players[0].active.statusConditionInfo;
      const replay=port(start);assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),mon=[end.players[0].active,...end.players[0].bench].find(c=>c?.id===source.id);
      assert(mon&&!mon.statusCondition&&!mon.statusConditionInfo);
      if(Number(e.damage)>0)verifyPrintedAttack(start,end,e,Number(e.damage));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
  }
  if(e.plan.mechanic==='ATTACK_SELF_STACK_DISCARD'){
    const source=attackingSide.active,side=after.players[0];
    if(!attackingSide.bench.length||!source.energyCards.length)return {status:'BLOCKED',reason:'NO_SELF_STACK_DISCARD_FIXTURE'};
    const stack=[source,...(source.evolutionCards||[]),...(source.energyCards||[]),...(source.tools||[])].map(c=>c.id);
    assert(stack.every(id=>side.discard.some(c=>c.id===id)));
    assert(![side.active,...side.bench].some(c=>c?.id===source.id));
    assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&ev.fromZone==='field'&&ev.sourceInstanceId===source.id&&stack.every(id=>ev.cardIds.includes(id))));
    assert(!after.history.slice(before.history.length).some(ev=>ev.type==='knockout'&&ev.details?.targetPlayerId===attackingSide.id));
    assert.equal(after.players[1].prizes,defendingSide.prizes);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
  }
  if(e.plan.mechanic==='ATTACK_BENCH_STACK_RETURN'&&e.plan.previousNamedAttack){
    const action=t.action||o.action,[own,other]=before.players,targets=other.bench.slice(0,2);
    if(targets.length!==2||targets.some(c=>!c.energyCards.length))return {status:'BLOCKED',reason:'NO_TWO_ATTACHED_BENCH_RETURN_TARGETS'};
    const chosen={...action,selections:{...action.selections,returnBench:targets.map(c=>c.id)}};
    const exact=(start,end,picked)=>{
      const side=end.players[1],events=end.history.slice(start.history.length).map(h=>h.details);
      for(const target of picked){
        const stack=[target,...(target.evolutionCards||[]),...target.energyCards,...(target.tools||[])].map(c=>c.id);
        assert(!side.bench.some(c=>c.id===target.id));
        assert(stack.every(id=>side.deck.some(c=>c.id===id)));
        assert(events.some(ev=>ev?.command==='RETURN_TO_DECK'&&!ev.reference&&stack.every(id=>ev.cardIds?.includes(id))));
      }
      assert.deepEqual(Array.from(side.bench,c=>c.id),Array.from(start.players[1].bench.filter(c=>!picked.some(p=>p.id===c.id)),c=>c.id));
      assert.equal(side.active.id,start.players[1].active.id);
      assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,picked.length?1:0);
      assert.deepEqual(Array.from(end.players,p=>p.prizes),Array.from(start.players,p=>p.prizes));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    };
    const replay=port(before);assert(replay.dispatch('you',chosen).ok);exact(before,replay.getSnapshot(),targets);
    const final=replay.getSnapshot();assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(final));
    for(const returnBench of [[],[targets[0].id],[targets[0].id,targets[0].id],[targets[0].id,other.active.id],[targets[0].id,own.active.id]]){
      const bad=port(before);assert.equal(bad.dispatch('you',{...chosen,selections:{...chosen.selections,returnBench}}).ok,false);assert.equal(JSON.stringify(bad.getSnapshot()),JSON.stringify(before));
    }
    const shield=structuredClone(before);shield.players[1].bench[0].referenceProtection={opponentTurn:shield.turnNumber};
    const guarded=port(shield);assert(guarded.dispatch('you',chosen).ok);exact(shield,guarded.getSnapshot(),targets.slice(1));
    for(const n of [0,1]){
      const start=structuredClone(before),side=start.players[1];
      // Remove spare physical stacks into their owner's deck to construct the small-bench fixture.
      for(const target of side.bench.splice(n)){
        const plain={...target};for(const key of ['damage','energies','energyCards','tools','evolutionCards','statusCondition','statusConditionInfo','enteredTurn','evolvedTurn','entryWindow','referenceEvolutionWindow','referenceActiveEntryWindow','referenceActiveEntryTurn','validationBase','cardId'])delete plain[key];
        if(target.evolutionCards?.length||target.validationBase)return {status:'BLOCKED',reason:'NO_BASIC_SMALL_BENCH_FIXTURE'};
        side.deck.push(plain,...target.energyCards,...(target.tools||[]));
      }
      const trial=port(start),picks=side.bench.slice(0,n);
      assert(trial.dispatch('you',{...chosen,selections:{...chosen.selections,returnBench:picks.map(c=>c.id)}}).ok);exact(start,trial.getSnapshot(),picks);
    }
    const print=E.getReferenceEffectRecord(own.active);
    const event={turnNumber:before.turnNumber-2,player:own.id,type:'attack',details:{effectId:e.effectId,referenceOfficialCardId:print.officialCardId}};
    for(const [delta,actor,locked] of [[0,own.id,true],[-2,own.id,false],[0,other.id,false]]){
      const state=structuredClone(before);state.history.unshift({...event,turnNumber:event.turnNumber+delta,player:actor});
      const trial=port(state);assert.equal(trial.dispatch('you',chosen).ok,!locked);
      if(locked)assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(state));else exact(state,trial.getSnapshot(),targets);
    }
  }
  if(e.plan.mechanic==='ATTACK_BENCH_STACK_RETURN'&&!e.plan.previousNamedAttack){
    if(e.plan.secondFirstTurn){
      assert.equal(before.turnNumber,2);
      const late=structuredClone(before);late.turnNumber=4;
      const trial=port(late),snapshot=trial.getSnapshot();
      assert.equal(trial.dispatch('you',t.action||o.action).ok,false);
      assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(snapshot));
    }
    const plan=e.plan,action=t.action||o.action,sideIndex=plan.side==='opponent'?1:0,owner=before.players[sideIndex],target=owner.bench[0];
    if(!target||!target.energyCards.length)return {status:'BLOCKED',reason:'NO_BENCH_RETURN_ATTACHMENT_PROOF'};
    const stack=[target,...(target.evolutionCards||[]),...target.energyCards,...(target.tools||[])].map(c=>c.id);
    for(const [seed,heads] of plan.coin?[[0,true],[682,false]]:[[0,true]]){
      const start=structuredClone(before);start.referenceRngState=seed;
      const replay=port(start),chosen=plan.coin?action:{...action,selections:{...action.selections,returnBench:[target.id]}};
      assert(replay.dispatch('you',chosen).ok);
      if(plan.coin){
        const mid=replay.getSnapshot(),rolls=mid.history.slice(start.history.length).filter(h=>h.details?.command==='COIN_FLIP'&&typeof h.details.heads==='boolean');
        assert.equal(rolls.length,1);assert.equal(rolls[0].details.heads,heads);
        if(heads){
          assert.equal(mid.pendingReferenceChoice?.kind,'ATTACK_COIN_BENCH_RETURN');
          const eligible=plan.allTargets?[owner.active,...owner.bench]:owner.bench;
          assert.deepEqual(Array.from(mid.pendingReferenceChoice.options),Array.from(eligible,c=>c.id));
          assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(mid));
          const ownTarget=before.players[1-sideIndex].active.id;
          for(const [actor,ident] of [['ai',target.id],['you',plan.allTargets?ownTarget:owner.active.id]]){const invalid=port(mid);assert.equal(invalid.dispatch(actor,{type:'resolve_reference_choice',benchInstanceId:ident}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(mid));}
          assert(replay.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:target.id}).ok);
        }else assert(!mid.pendingReferenceChoice);
      }
      const end=replay.getSnapshot(),side=end.players[sideIndex],events=end.history.slice(start.history.length).map(x=>x.details);
      if(heads){
        assert(stack.every(id=>side[plan.zone].some(c=>c.id===id)));
        assert(!side.bench.some(c=>c.id===target.id));
        assert(events.some(ev=>ev?.command===(plan.zone==='deck'?'RETURN_TO_DECK':'RETURN_TO_HAND')&&!ev.reference&&stack.every(id=>ev.cardIds?.includes(id))));
      }else assert(side.bench.some(c=>c.id===target.id));
      assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,heads&&plan.zone==='deck'?1:0);
      assert.equal(side.prizes,owner.prizes);assert.equal(end.players[1-sideIndex].prizes,before.players[1-sideIndex].prizes);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    if(!plan.coin){
      for(const returnBench of [[],[owner.active.id],[target.id,target.id]]){
        const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,returnBench}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
      }
    }
  }
  if(e.plan.mechanic==='ATTACK_RETURN_SELF_DECK'){
    const action=t.action||o.action,source=before.players[0].active;
    if(!before.players[0].bench.length)return {status:'BLOCKED',reason:'NO_RETURN_PROMOTION_FIXTURE'};
    const stack=[source,...(source.evolutionCards||[]),...(source.energyCards||[]),...(source.tools||[])].map(c=>c.id);
    if(!source.energyCards.length)return {status:'BLOCKED',reason:'NO_RETURN_ATTACHMENT_FIXTURE'};
    for(const mode of e.plan.optional?['stay','return']:['return']){
      const replay=port(before),chosen=e.plan.optional?{...action,selections:{...action.selections,mode:[mode]}}:action;
      assert(replay.dispatch('you',chosen).ok);
      const end=replay.getSnapshot(),side=end.players[0],events=end.history.slice(before.history.length).map(x=>x.details);
      verifyPrintedAttack(before,end,e,Number(e.damage));
      if(mode==='return'){
        assert(stack.every(id=>side.deck.some(c=>c.id===id)));
        assert(![side.active,...side.bench].some(c=>c?.id===source.id));
        assert(events.some(ev=>ev?.command==='RETURN_TO_DECK'&&!ev.reference&&stack.every(id=>ev.cardIds?.includes(id))));
        assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,1);
      }else{
        assert.equal(side.active?.id,source.id);
        assert.deepEqual(Array.from(side.deck,c=>c.id),Array.from(before.players[0].deck,c=>c.id));
        assert(!events.some(ev=>!ev?.reference&&(ev?.command==='RETURN_TO_DECK'||ev?.command==='SHUFFLE_DECK')));
      }
      assert.deepEqual(S.identities(end),S.identities(before));
    }
  }
  if(e.plan.mechanic==='RUN_AWAY_DRAW'&&e.plan.noDraw){
    const action=t.action||o.action,own=before.players[0],resolved=after.players[0],holder=own.active;
    assert.equal(holder.id,t.sourceId);assert(holder.energyCards.length&&holder.tools.length);
    const returned=[holder.id,...holder.energyCards.map(c=>c.id),...holder.tools.map(c=>c.id),...(holder.evolutionCards||[]).map(c=>c.id)];
    assert.deepEqual(Array.from(resolved.hand,c=>c.id),Array.from(own.hand,c=>c.id));
    assert.deepEqual(Array.from(resolved.deck,c=>c.id).sort(),[...Array.from(own.deck,c=>c.id),...returned].sort());
    assert.equal(resolved.prizes,own.prizes);assert.equal(after.players[1].prizes,before.players[1].prizes);
    assert(effectEvents.some(ev=>ev?.command==='RETURN_TO_DECK'&&returned.every(id=>ev.cardIds?.includes(id))));
    assert(effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'));
    if(own.bench.length===1)assert.equal(resolved.active.id,own.bench[0].id);else assert.equal(after.pendingReferenceChoice?.kind,'PROMOTE');
    const benchOnly=structuredClone(before),side=benchOnly.players[0];[side.active,side.bench[0]]=[side.bench[0],side.active];
    const denied=port(benchOnly),deniedStart=denied.getSnapshot();assert(!denied.dispatch('you',action).ok);assert.deepEqual(denied.getSnapshot(),deniedStart);
    const alone=structuredClone(before),a=alone.players[0];
    for(const mon of a.bench){if(mon.evolutionCards?.length||mon.energyCards?.length||mon.tools?.length)return {status:'BLOCKED',reason:'NO_RETURN_STACK_EMPTY_BENCH_FIXTURE'};const bare={...mon};for(const key of ['cardId','damage','energyCards','energies','tools','evolutionCards','enteredTurn','evolvedTurn','statusCondition','statusConditionInfo','entryWindow'])delete bare[key];a.hand.push(bare);}a.bench=[];
    const last=port(alone);assert(last.dispatch('you',action).ok);const end=last.getSnapshot();assert.equal(end.status,'finished');assert.equal(end.winner,'ai');assert.deepEqual(Array.from(S.identities(alone)),Array.from(S.identities(end)));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));assert(p.restoreSession(p.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='REPELLENT'&&e.plan.attackOptional){
    const action=t.action||o.action,op=before.players[1];
    if(!op.bench.length)return {status:'BLOCKED',reason:'NO_OPTIONAL_SWITCH_BENCH'};
    const choose=mode=>({...action,selections:{...action.selections,opponentSwitch:[mode]}});
    const skip=port(before);assert(skip.dispatch('you',choose('skip')).ok);
    const declined=skip.getSnapshot();assert.equal(declined.players[1].active.id,op.active.id);assert(!declined.pendingReferenceChoice);
    verifyPrintedAttack(before,declined,e,Number(e.damage));
    const trial=port(before);assert(trial.dispatch('you',choose('do')).ok);
    const pending=trial.getSnapshot(),choice=pending.pendingReferenceChoice;
    if(!choice)return {status:'BLOCKED',reason:'NO_SURVIVING_OPTIONAL_SWITCH_DEFENDER'};
    assert.equal(choice.kind,'SWITCH');assert.equal(choice.playerId,'ai');
    assert.equal(pending.players[1].active.id,op.active.id);
    assert.deepEqual(Array.from(choice.options),Array.from(op.bench,c=>c.id));
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),pending);
    for(const forge of [
      game=>{game.pendingReferenceChoice.attackEffectId='forged';},
      game=>{delete game.pendingReferenceChoice.attackEffectId;},
      game=>{game.pendingReferenceChoice.playerId='you';}
    ]){
      const edited=structuredClone(pending);forge(edited);
      assert.throws(()=>port(edited),/INVALID_ATTACK_SWITCH_STATE/);
    }
    for(const target of op.bench){
      const replay=port(pending),selection={type:'resolve_reference_choice',benchInstanceId:target.id};
      assert.equal(replay.dispatch('you',selection).ok,false);assert.equal(replay.dispatch('ai',{...selection,benchInstanceId:op.active.id}).ok,false);
      assert(replay.dispatch('ai',selection).ok);const end=replay.getSnapshot();
      assert.equal(end.players[1].active.id,target.id);assert(end.players[1].bench.some(c=>c.id===op.active.id));assert(!end.pendingReferenceChoice);
      assert.deepEqual(S.identities(before),S.identities(end));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    if(Number(e.damage)>0){
      const lethal=structuredClone(before),target=lethal.players[1].active;
      target.damage=target.hp-10;
      const test=port(lethal);
      assert(test.dispatch('you',choose('do')).ok);
      const pending=test.getSnapshot();
      assert.equal(pending.pendingReferenceChoice?.kind,'SWITCH','SWITCH_MUST_PRECEDE_KNOCKOUT');
      assert(!pending.pendingPrizeSelection);
      assert(pending.players[1].active.damage>=target.hp);
      const replacement=pending.pendingReferenceChoice.options[0];
      assert(test.restoreSession(test.getResumeSnapshot()).ok);
      assert(test.dispatch('ai',{type:'resolve_reference_choice',benchInstanceId:replacement}).ok);
      const resolved=test.getSnapshot();
      assert.equal(resolved.players[1].active.id,replacement);
      assert(resolved.players[1].discard.some(c=>c.id===target.id));
      const events=resolved.history.slice(pending.history.length);
      const switched=events.findIndex(ev=>ev.details?.command==='SWITCH'&&ev.details.activeInstanceId===replacement);
      const knockout=events.findIndex(ev=>ev.type==='knockout'&&ev.details?.cardId===target.id);
      assert(switched>=0&&knockout>switched);
      assert.deepEqual(S.identities(before),S.identities(resolved));
    }
  }
  if(e.plan.mechanic==='REPELLENT'&&t.kind==='ability'){
    const action=t.action||o.action,op=before.players[1],choice=after.pendingReferenceChoice;
    assert.equal(choice?.kind,'SWITCH');assert.equal(choice.playerId,'ai');
    assert.equal(after.players[1].active.id,op.active.id);assert.deepEqual(Array.from(choice.options),Array.from(op.bench,c=>c.id));
    assert(!port(after).dispatch('you',action).ok);
    for(const target of op.bench){
      const retry=port(after),selection={type:'resolve_reference_choice',benchInstanceId:target.id};
      assert(E.getLegalActions(after,'ai').actions.some(a=>a.type===selection.type&&a.benchInstanceId===target.id));
      assert.equal(retry.dispatch('you',selection).ok,false);assert.equal(retry.dispatch('ai',{...selection,benchInstanceId:op.active.id}).ok,false);
      assert.deepEqual(retry.getSnapshot(),after);assert(retry.dispatch('ai',selection).ok);
      const end=retry.getSnapshot();assert.equal(end.players[1].active.id,target.id);assert(end.players[1].bench.some(c=>c.id===op.active.id));assert(!end.pendingReferenceChoice);
      assert.equal(retry.dispatch('you',action).ok,false);assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(retry.restoreSession(retry.getResumeSnapshot()).ok);assert.deepEqual(retry.getSnapshot(),end);
    }
    const noBench=structuredClone(before),side=noBench.players[1];
    for(const mon of side.bench){if(mon.evolutionCards?.length||mon.energyCards?.length||mon.tools?.length)return {status:'BLOCKED',reason:'NO_EMPTY_BENCH_NEGATIVE_FIXTURE'};const bare={...mon};for(const key of ['cardId','damage','energies','energyCards','tools','enteredTurn','statusCondition','statusConditionInfo','entryWindow','referenceActiveEntryWindow','referenceActiveEntryTurn'])delete bare[key];side.hand.push(bare);}
    side.bench=[];const denied=port(noBench),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
  }
  if(e.plan.mechanic==='ABILITY_COIN_FORCE_SWITCH'&&e.plan.attackCoin){
    const action=t.action||o.action,op=before.players[1];
    if(!op.bench.length)return {status:'BLOCKED',reason:'NO_ATTACK_COIN_SWITCH_BENCH'};
    assert(!action.targetIds?.length&&!action.selections?.bench?.length);
    for(const [seed,heads] of [[0,true],[682,false]]){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);const mid=replay.getSnapshot(),events=mid.history.slice(start.history.length).map(h=>h.details);
      assert.equal(events.filter(x=>x?.command==='COIN_FLIP'&&!x.reference).length,1);
      assert(events.some(x=>x?.command==='COIN_FLIP'&&x.heads===heads));
      assert.equal(mid.players[1].active.id,op.active.id);
      if(heads){
        const choice=mid.pendingReferenceChoice;assert.equal(choice?.kind,'ABILITY_COIN_FORCE_SWITCH');assert.equal(choice.attackCoin,true);
        assert.deepEqual(choice.options,op.bench.map(c=>c.id));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        for(const target of op.bench){
          const trial=port(mid),pick={type:'resolve_reference_choice',benchInstanceId:target.id};
          assert.equal(trial.dispatch('ai',pick).ok,false);
          assert.equal(trial.dispatch('you',{...pick,benchInstanceId:op.active.id}).ok,false);assert.deepEqual(trial.getSnapshot(),mid);
          assert(trial.dispatch('you',pick).ok);const end=trial.getSnapshot();assert.equal(end.players[1].active.id,target.id);assert(!end.pendingReferenceChoice);assert.equal(end.turnPlayer,'ai');
          assert.deepEqual(S.identities(start),S.identities(end));assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
        }
      }else{assert(!mid.pendingReferenceChoice);assert.equal(mid.turnPlayer,'ai');}
    }
  }
  if(e.plan.mechanic==='ABILITY_COIN_FORCE_SWITCH'&&!e.plan.attackCoin){
    const action=t.action||o.action,op=before.players[1];
    if(!op.bench.length)return {status:'BLOCKED',reason:'NO_COIN_SWITCH_BENCH'};
    for(const [seed,heads] of [[0,true],[682,false]]){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const flipped=replay.getSnapshot(),steps=flipped.history.slice(start.history.length).map(ev=>ev.details);
      assert.equal(steps.filter(x=>x?.command==='COIN_FLIP'&&!x.reference).length,1);
      assert(steps.some(x=>x?.command==='COIN_FLIP'&&x.heads===heads));
      assert.equal(flipped.players[1].active.id,op.active.id);
      assert(!steps.some(x=>x?.command==='SELECT_BENCH_SWITCH'));
      if(heads){
        const choice=flipped.pendingReferenceChoice;
        assert.equal(choice?.kind,'ABILITY_COIN_FORCE_SWITCH');assert.equal(choice.playerId,'you');
        assert.deepEqual(choice.options,op.bench.map(c=>c.id));
        const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.deepEqual(replay.getSnapshot(),flipped);
        const legal=E.getLegalActions(flipped,'you').actions;
        assert(legal.every(a=>a.type==='resolve_reference_choice'));
        for(const candidate of op.bench){
          const branch=port(flipped),selection={type:'resolve_reference_choice',benchInstanceId:candidate.id};
          assert(legal.some(a=>a.type===selection.type&&a.benchInstanceId===candidate.id));
          assert.equal(branch.dispatch('ai',selection).ok,false);
          assert.equal(branch.dispatch('you',{...selection,benchInstanceId:op.active.id}).ok,false);
          assert.equal(branch.dispatch('you',{...selection,benchInstanceId:before.players[0].active.id}).ok,false);
          assert.equal(branch.dispatch('you',{type:'end_turn'}).ok,false);
          assert.deepEqual(branch.getSnapshot(),flipped);
          assert(branch.dispatch('you',selection).ok);
          const result=branch.getSnapshot(),target=result.players[1].active;
          assert.equal(target.id,candidate.id);assert(result.players[1].bench.some(c=>c.id===op.active.id));assert(!result.pendingReferenceChoice);
          const print=E.getReferenceEffectRecord(candidate);
          if(e.plan.confuse&&!print.abilities.some(a=>a.plan?.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'))assert.equal(target.statusCondition,'CONFUSED');
          if(!e.plan.confuse)assert.equal(target.statusCondition,candidate.statusCondition);
          assert.equal(branch.dispatch('you',action).ok,false);
          assert.deepEqual(S.identities(start),S.identities(result));
          assert(branch.restoreSession(branch.getResumeSnapshot()).ok);assert.deepEqual(branch.getSnapshot(),result);
        }
      }else{
        assert(!flipped.pendingReferenceChoice);assert.deepEqual(flipped.players[1],op);
        assert.equal(replay.dispatch('you',action).ok,false);
      }
      assert.deepEqual(S.identities(start),S.identities(flipped));
    }
  }
  if(e.plan.mechanic==='SWITCH_SELF_ATTACK'&&e.plan.opponentChoosesAfter){
    const action=t.action||o.action,[own,other]=before.players;
    const replay=port(before);assert(replay.dispatch(own.id,action).ok);
    const mid=replay.getSnapshot(),choice=mid.pendingReferenceChoice;
    assert.equal(mid.players[0].active.id,action.targetIds[0]);
    assert.equal(mid.players[1].active.id,other.active.id);
    assert.equal(choice?.kind,'SWITCH');assert.equal(choice.playerId,other.id);assert.equal(choice.attackSwitchAfter,true);
    assert.deepEqual(Array.from(choice.options),Array.from(other.bench,c=>c.id));
    verifyPrintedAttack(before,mid,e,Number(e.damage));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    const select={type:'resolve_reference_choice',benchInstanceId:choice.options[0]};
    assert.equal(replay.dispatch(own.id,select).ok,false);assert.deepEqual(replay.getSnapshot(),mid);
    for(const target of choice.options){
      const trial=port(mid);assert(trial.dispatch(other.id,{...select,benchInstanceId:target}).ok);
      const end=trial.getSnapshot();assert.equal(end.players[1].active.id,target);
      assert.equal(end.players[0].active.id,action.targetIds[0]);assert(!end.pendingReferenceChoice);
      assert.equal(end.turnPlayer,other.id);assert.deepEqual(S.identities(before),S.identities(end));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
    }
  }
  if (e.plan.mechanic === "SWITCH_SELF_ATTACK" && e.plan.optional) {
    const action = t.action || o.action;
    const target = before.players[0].bench[0];
    if (!target) return {status:"BLOCKED", reason:"NO_OPTIONAL_SWITCH_FIXTURE"};
    assert.equal(after.players[0].active.id,target.id);
    if (Number(e.damage)>0) verifyPrintedAttack(before, after, e, Number(e.damage));
    const choice = port(before);
    assert(choice.dispatch("you", {...action, targetIds:[]}).ok);
    assert.equal(choice.getSnapshot().players[0].active.id,before.players[0].active.id);
    const invalid = port(before);
    assert.equal(invalid.dispatch("you", {...action, targetIds:[defendingSide.active.id]}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if (e.plan.mechanic === "ATTACK_SWITCH_THEN_DAMAGE") {
    const action = t.action || o.action;
    const target = defendingSide.bench.find(card=>card.id===action.targetIds?.[0]);
    if (!target) return {status:"BLOCKED",reason:"NO_FORCED_SWITCH_DAMAGE_FIXTURE"};
    const switched = JSON.parse(JSON.stringify(before));
    switched.players[1].active=target;
    verifyPrintedAttack(switched,after,e,e.plan.amount);
    assert(effectEvents.some(event=>event?.command==="SELECT_BENCH_SWITCH"&&event.benchInstanceId===target.id));
    const invalid=port(before);
    assert.equal(invalid.dispatch("you",{...action,targetIds:[defendingSide.active.id]}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if (e.plan.mechanic === "ATTACK_RETURN_SELF_ENERGY") {
    const action=t.action||o.action,returned=action.selections.energy;
    if (!returned.length) return {status:"BLOCKED",reason:"NO_ATTACHED_RETURN_FIXTURE"};
    assert(returned.every(id=>after.players[0].hand.some(c=>c.id===id)));
    assert(returned.every(id=>!after.players[0].active.energyCards.some(c=>c.id===id)));
    if (Number(e.damage)>0) verifyPrintedAttack(before,after,e,Number(e.damage));
    const invalid=port(before);
    assert.equal(invalid.dispatch("you",{...action,selections:{energy:["unknown-attached-energy"]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='TRAINER_OPPONENT_ACTIVE_STATUSES'){
    const action=t.action||o.action;
    const cases=[
      {primary:null,extra:[],ok:true},
      {primary:'BURNED',extra:[],ok:true},
      {primary:'CONFUSED',extra:[],ok:true},
      {primary:'ASLEEP',extra:[],ok:true},
      {primary:'PARALYZED',extra:[],ok:true},
      {primary:'POISONED',extra:[],ok:true},
      {primary:'CONFUSED',extra:['BURNED'],ok:false},
      {primary:'ASLEEP',extra:['POISONED','BURNED'],ok:true}
    ];
    for(const test of cases){
      const start=structuredClone(before),target=start.players[1].active;
      target.statusCondition=test.primary;delete target.statusConditionInfo;delete target.referenceExtraStatuses;
      if(test.extra.length)target.referenceExtraStatuses=test.extra.slice();
      const replay=port(start),snapshot=replay.getSnapshot();
      assert.equal(replay.canDispatch('you',action),test.ok);
      const result=replay.dispatch('you',action);assert.equal(result.ok,test.ok);
      const end=replay.getSnapshot();
      if(!test.ok){assert.deepEqual(end,snapshot);continue;}
      const next=end.players[1].active;
      assert.equal(next.id,target.id);assert.equal(next.damage,target.damage);
      assert.equal(next.statusCondition,'CONFUSED');
      assert.deepEqual(Array.from(next.referenceExtraStatuses||[]),test.primary==='POISONED'||test.extra.includes('POISONED')?['POISONED','BURNED']:['BURNED']);
      assert.equal(next.statusConditionInfo,undefined);
      assert(end.players[0].discard.some(c=>c.id===t.sourceId),'TRAINER_STATUS_CARD_NOT_CONSUMED');
      assert.deepEqual(S.identities(snapshot),S.identities(end));
      assert.deepEqual(port(structuredClone(end)).getSnapshot(),end);
    }
  }
  if(e.plan.mechanic==='TRAINER_BOTH_ACTIVE_CONFUSE'){
    const action=t.action||o.action,q=e.plan;
    for(const mask of [0,1,2,3]){
      const start=structuredClone(before);
      for(const [index,side] of start.players.entries()){
        const types=c=>E.getReferenceEffectRecord(c).facts.types;
        assert(!types(side.active).includes(q.exceptType));
        const dark=side.bench.findIndex(c=>types(c).includes(q.exceptType));
        assert(dark>=0,'NO_EXACT_DARK_CONFUSION_FIXTURE');
        if(mask&(1<<index))[side.active,side.bench[dark]]=[side.bench[dark],side.active];
      }
      const replay=port(start),snapshot=replay.getSnapshot(),result=replay.dispatch('you',action);
      assert.equal(result.ok,mask!==3);
      const end=replay.getSnapshot();
      if(mask===3){assert.equal(JSON.stringify(end),JSON.stringify(snapshot));continue;}
      for(const [index,side] of end.players.entries()){
        const prev=snapshot.players[index];
        assert.equal(side.active.id,prev.active.id);
        assert.equal(side.active.damage,prev.active.damage);
        assert.equal(side.active.statusCondition,mask&(1<<index)?prev.active.statusCondition:'CONFUSED');
        assert.deepEqual(Array.from(side.bench,c=>[c.id,c.statusCondition]),Array.from(prev.bench,c=>[c.id,c.statusCondition]));
      }
      assert.equal(end.history.slice(snapshot.history.length).filter(ev=>ev.details?.command==='STATUS_CONDITION'&&!ev.details.reference).length,mask===0?2:1);
      assert.deepEqual(S.identities(snapshot),S.identities(end));
    }
  }
  if(e.plan.mechanic==='MASS_EFFECT_SEQUENCE'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],other=before.players[1],resolved=after.players[0];
    const source=[own.active,...own.bench].find(c=>c.id===t.sourceId),next=[resolved.active,...resolved.bench].find(c=>c?.id===t.sourceId);
    if(action.type==='attack_turn'&&Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    let ownCursor=0,otherCursor=0,handCount=own.hand.length-(plan.steps.some(s=>s.op==='drawIfHand')?1:0);
    for(const step of plan.steps){
      const target=step.side==='opponent'?after.players[1].active:next;
      if(step.op==='discardOwnHand'){
        const chosen=action.selections.sequenceDiscard||[];
        assert.equal(chosen.length,Math.min(step.amount,own.hand.length));
        assert(chosen.every(id=>own.hand.some(c=>c.id===id)&&resolved.discard.some(c=>c.id===id)&&!resolved.hand.some(c=>c.id===id)));
        handCount-=chosen.length;
      }
      if(step.op==='blindDiscardOpponent'){
        const req=o.requests.find(r=>r.key==='sequenceBlind');
        assert(req&&req.candidates.every(c=>/^hand-slot-\d+$/.test(c.id)&&!c.validationReference));
        const moved=other.hand.filter(c=>!after.players[1].hand.some(x=>x.id===c.id));
        assert.equal(moved.length,Math.min(step.amount,other.hand.length));assert(moved.every(c=>after.players[1].discard.some(x=>x.id===c.id)));
      }
      if(step.op==='draw'||step.op==='drawIfHand'&&handCount>=step.threshold){
        const drawn=own.deck.slice(ownCursor,ownCursor+step.amount);
        assert(drawn.every(c=>resolved.hand.some(x=>x.id===c.id)));
        ownCursor+=drawn.length;handCount+=drawn.length;
      }
      if(step.op==='drawToLimit'){
        const count=Math.min(own.deck.length-ownCursor,Math.max(0,step.limit-handCount));
        const drawn=own.deck.slice(ownCursor,ownCursor+count);
        assert(drawn.every(c=>resolved.hand.some(x=>x.id===c.id)));
        assert.equal(resolved.hand.length,handCount+count);
        ownCursor+=count;handCount+=count;
        for(const size of [0,step.limit-1,step.limit,step.limit+1]){
          const start=structuredClone(before),side=start.players[0];
          while(side.hand.length>size)side.deck.unshift(side.hand.pop());
          while(side.hand.length<size&&side.deck.length)side.hand.push(side.deck.shift());
          assert.equal(side.hand.length,size);
          const expected=side.deck.slice(0,Math.min(side.deck.length,Math.max(0,step.limit-size))).map(c=>c.id);
          const trial=port(start);assert(trial.dispatch('you',action).ok);
          const end=trial.getSnapshot();assert.equal(end.players[0].hand.length,size+expected.length);
          assert(expected.every(id=>end.players[0].hand.some(c=>c.id===id)));
          const events=end.history.slice(start.history.length).map(h=>h.details);
          const asleep=events.findIndex(x=>x?.command==='STATUS_CONDITION'&&x.status==='ASLEEP'&&x.targetInstanceId===side.active.id);
          assert(asleep>=0);
          if(expected.length)assert(events.findIndex(x=>x?.command==='DRAW'&&x.cardIds?.some(id=>expected.includes(id)))>asleep);
          assert.deepEqual(S.identities(start),S.identities(end));
          assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
        }
      }
      if(step.op==='revealHand')assert(effectEvents.some(x=>x?.command==='REVEAL'&&x.fromZone==='hand'&&x.privateTo==='you'&&JSON.stringify(x.cardIds)===JSON.stringify(other.hand.map(c=>c.id))));
      if(step.op==='peekTop')assert(effectEvents.some(x=>x?.command==='REVEAL'&&x.fromZone==='deck'&&x.privateTo==='you'&&JSON.stringify(x.cardIds)===JSON.stringify(other.deck.slice(otherCursor,otherCursor+step.amount).map(c=>c.id))));
      if(step.op==='mill'){
        const side=step.side==='opponent'?other:own,result=after.players[step.side==='opponent'?1:0];
        const cursor=step.side==='opponent'?otherCursor:ownCursor,picked=side.deck.slice(cursor,cursor+step.amount);
        assert(picked.every(c=>result.discard.some(x=>x.id===c.id)));
        if(step.side==='opponent')otherCursor+=picked.length;else ownCursor+=picked.length;
      }
      if(step.op==='healSelf'||step.op==='drain'){
        const amount=step.op==='healSelf'?step.amount:effectEvents.find(x=>x?.command==='DAMAGE'&&x.targetInstanceId===other.active.id)?.amount;
        assert(next&&source.damage>0&&amount>0);assert.equal(next.damage,Math.max(0,source.damage-amount));
      }
      if(step.op==='status'){
        assert(effectEvents.some(x=>x?.command==='STATUS_CONDITION'&&x.status===step.status&&x.targetInstanceId===(step.side==='opponent'?other.active.id:source.id)));
      }
      if(step.op==='retreatLock')assert.equal(target.referenceCannotRetreatTurn,before.turnNumber+step.offset);
      if(step.op==='attackLock')assert.equal(next.referenceCannotAttackTurn,before.turnNumber+step.offset);
      if(step.op==='reduce')assert.deepEqual(next.referenceDamageReduction,{turn:before.turnNumber+1,amount:step.amount});
      if(step.op==='discardAttached')assert(source.energyCards.every(c=>resolved.discard.some(x=>x.id===c.id)));
      if(step.op==='itemLock')assert(after.referenceItemLock.some(x=>x.playerId==='ai'&&x.turnNumber===before.turnNumber+1));
      if(step.op==='selfCounterBoost'){
        assert(next&&source&&next.damage===source.damage+step.count*10);
        assert.deepEqual({...next.referenceNamedNextDamageBoost},{turn:before.turnNumber,attackName:null,amount:step.amount});
        assert(effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===source.id));
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
        const once=port(after);assert.equal(once.dispatch('you',action).ok,false);assert.deepEqual(once.getSnapshot(),after);
        assert(once.restoreSession(once.getResumeSnapshot()).ok);
        if(!t.boostAttack||resolved.active.id!==source.id)return {status:'BLOCKED',reason:'NO_COUNTER_BOOST_ATTACK_PROOF'};
        const base=structuredClone(after);delete base.players[0].active.referenceNamedNextDamageBoost;
        const normal=port(base),boosted=port(after);
        for(const [pp,amount] of [[normal,Number(t.boostAttack.damage)],[boosted,Number(t.boostAttack.damage)+step.amount]]){
          const start=pp.getSnapshot(),opt=pp.getPokemonActions('you',source.id).find(x=>x.kind==='attack'&&x.action.attackIndex===t.boostAttack.effectIndex&&(x.ok??x.enabled));
          if(!opt)return {status:'BLOCKED',reason:'NO_LEGAL_COUNTER_BOOST_ATTACK'};
          assert(pp.dispatch('you',opt.action).ok);verifyPrintedAttack(start,pp.getSnapshot(),t.boostAttack,amount);assert(pp.restoreSession(pp.getResumeSnapshot()).ok);
        }
      }
      if(step.op==='noWeakness')assert.equal(next.referenceNoWeaknessTurn,before.turnNumber+1);
    }
    if(plan.steps.some(s=>s.op==='drawIfHand')){
      const bonus=plan.steps.find(s=>s.op==='drawIfHand'),first=plan.steps[0].amount;
      // Prove both sides of the threshold using real physical cards.
      for(const meets of [false,true]){
        const start=JSON.parse(JSON.stringify(before)),side=start.players[0];
        const desired=bonus.threshold-first+1-(meets?0:1);
        assert(desired>=1,'INVALID_THRESHOLD_FIXTURE');
        const sourceId=t.sourceId;
        while(side.hand.length>desired){
          const i=side.hand.findIndex(c=>c.id!==sourceId);assert(i>=0);side.deck.push(side.hand.splice(i,1)[0]);
        }
        while(side.hand.length<desired){assert(side.deck.length);side.hand.push(side.deck.shift());}
        assert(side.deck.length>=first+bonus.amount);
        assert.deepEqual(S.identities(before),S.identities(start));
        const replay=port(start);assert(replay.dispatch('you',action).ok);
        const end=replay.getSnapshot().players[0],drawn=first+(meets?bonus.amount:0);
        assert.deepEqual(Array.from(end.deck,c=>c.id),Array.from(side.deck.slice(drawn),c=>c.id));
        assert.equal(end.hand.length,desired-1+drawn);
      }
    }
    if(plan.steps.some(s=>['revealHand','peekTop'].includes(s.op))&&!plan.steps.some(s=>s.op==='mill'&&s.side==='opponent')){
      assert.deepEqual(after.players[1].deck.map(c=>c.id),other.deck.map(c=>c.id));
      assert.deepEqual(after.players[1].hand.map(c=>c.id),other.hand.map(c=>c.id));
    }
    if(plan.origin==='active'&&plan.steps.length===1&&plan.steps[0].op==='status'){
      assert.equal(after.players[1].active.statusCondition,plan.steps[0].status);
      const activeOnly=JSON.parse(JSON.stringify(before)),side=activeOnly.players[0];
      assert(side.bench.length>0,'NO_ACTIVE_ONLY_NEGATIVE_FIXTURE');
      const source=side.active;side.active=side.bench.shift();side.bench.push(source);
      const denied=port(activeOnly);
      assert.equal(denied.dispatch('you',action).ok,false,'BENCH_STATUS_ABILITY_MUST_BE_REJECTED');
      assert.deepEqual(S.identities(before),S.identities(activeOnly));
      const used=port(after);
      assert.equal(used.dispatch('you',action).ok,false,'ACTIVE_STATUS_ABILITY_ONCE_PER_TURN');
    }
    if(plan.origin==='evolve'&&plan.steps.length===1&&plan.steps[0].op==='status'){
      assert.equal(after.players[1].active.statusCondition,plan.steps[0].status);
      assert(!port(after).dispatch('you',action).ok);
      assert.equal(source.referenceEvolutionWindow,before.referenceActionSequence);
    }
    if(['bench','evolve'].includes(plan.origin)){
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const replay=port(closed);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(closed));
    }
  }
  if(e.plan.mechanic==='MASS_ATTACHED_ENERGY_MOVE'){
    const plan=e.plan,action=t.action||o.action,side=plan.source.startsWith('opponent')?1:0;
    const prior=before.players[side],resolved=after.players[side],chosen=action.selections.energy;
    assert(chosen.length>0);
    const all=[prior.active,...prior.bench],next=[resolved.active,...resolved.bench];
    for(const [i,id] of chosen.entries()){
      const source=all.find(c=>c.energyCards.some(e=>e.id===id));
      assert(source);
      const energy=source.energyCards.find(e=>e.id===id);
      assert(!plan.basic||!energy.isSpecial);
      if(plan.type&&!energy.isSpecial)assert.equal(energy.energyType,plan.type);
      const target=plan.target==='self'?t.sourceId:plan.target==='ownActive'?prior.active.id:action.selections['moveTo'+(plan.multi?i:0)][0];
      assert.notEqual(target,source.id);
      const attached=next.find(c=>c?.id===target)?.energyCards.some(e=>e.id===id);
      const expired=E.getReferenceEffectRecord(energy)?.mainPlan?.mechanic==='IGNITION'&&after.turnNumber>before.turnNumber&&resolved.discard.some(c=>c.id===id);
      assert(attached||expired,'ATTACHED_ENERGY_DESTINATION_MISSING:'+id+':'+target);
      assert(!next.find(c=>c?.id===source.id)?.energyCards.some(e=>e.id===id));
      assert(effectEvents.some(x=>x?.command==='MOVE_ENERGY'&&x.energyId===id&&x.sourceInstanceId===source.id&&x.targetInstanceId===target));
    }
    assert.equal(prior.normalEnergyAttached,resolved.normalEnergyAttached);
    assert.deepEqual(S.identities(before),S.identities(after));
    if(plan.perEnergyDestination){
      const invalid=port(before),first=chosen[0],source=all.find(c=>c.energyCards.some(e=>e.id===first));
      assert(source);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,moveTo0:[source.id]}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
      const skip=port(before);assert(skip.dispatch('you',{...action,selections:{energy:[]}}).ok);assert(!skip.getSnapshot().history.slice(before.history.length).some(x=>x.details?.command==='MOVE_ENERGY'&&!x.details.reference));
      assert(skip.restoreSession(skip.getResumeSnapshot()).ok);
      const otherTarget=all.find(c=>c.id!==source.id);assert(otherTarget);
      const subset=port(before);assert(subset.dispatch('you',{...action,selections:{energy:[first],moveTo0:[otherTarget.id]}}).ok);
      const result=subset.getSnapshot(),resolved=[result.players[side].active,...result.players[side].bench];
      assert(resolved.find(c=>c.id===otherTarget.id).energyCards.some(c=>c.id===first));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(result)));assert(subset.restoreSession(subset.getResumeSnapshot()).ok);
    }else if(plan.anyCount){
      const source=all.find(c=>c.id===t.sourceId);assert(source);
      if(plan.switchBeforeMove){assert(prior.bench.some(c=>c.id===source.id));assert.equal(source.entryWindow,before.referenceActionSequence);assert.equal(resolved.active.id,source.id);assert(resolved.bench.some(c=>c.id===prior.active.id));}
      else{assert.equal(prior.active.id,source.id);assert.equal(source.referenceActiveEntryWindow,before.referenceActionSequence);}
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const denied=port(closed),closedSnapshot=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),closedSnapshot);
      const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{energy:[chosen[0],chosen[0]]}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
      const foreign=before.players[1].active.energyCards[0]?.id||before.players[1].active.id;
      assert.equal(invalid.dispatch('you',{...action,selections:{energy:[foreign]}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
      const skip=port(before);assert(skip.dispatch('you',{...action,selections:{energy:[]}}).ok);
      const skipped=skip.getSnapshot();assert.equal(skipped.players[0].active.id,source.id);
      assert(!skipped.history.slice(before.history.length).some(x=>x.details?.command==='MOVE_ENERGY'&&!x.details.reference));
      for(const mon of all){const dest=[skipped.players[0].active,...skipped.players[0].bench].find(c=>c.id===mon.id);assert.deepEqual(dest.energyCards,mon.energyCards);}
      const subset=port(before);assert(subset.dispatch('you',{...action,selections:{energy:[chosen[0]]}}).ok);
      const moved=subset.getSnapshot();assert.equal(moved.players[0].active.id,source.id);
      for(const mon of all)for(const en of mon.energyCards){const dest=[moved.players[0].active,...moved.players[0].bench].find(c=>c.id===(en.id===chosen[0]?source.id:mon.id));assert(dest.energyCards.some(c=>c.id===en.id));}
      assert.equal(p.dispatch('you',action).ok,false);assert.deepEqual(p.getSnapshot(),after);
      assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
    }else if(plan.optional){const skip=port(before);assert(skip.dispatch('you',{...action,selections:{energy:[],moveTo0:[]}}).ok);assert(!skip.getSnapshot().history.slice(before.history.length).some(x=>x.details?.command==='MOVE_ENERGY'&&!x.details.reference));}
    if(action.type==='attack_turn'&&Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
  }
  if(e.plan.mechanic==='ABILITY_TOP_CARD_OPERATION'){
    const own=before.players[0],next=after.players[0],action=t.action||o.action,chosen=action.selections.cards,top=own.deck[0];
    if(e.plan.mode==='swap'){
      const selected=own.hand.find(c=>c.id===chosen[0]);assert(selected);
      assert.equal(next.deck[0].id,selected.id);assert(next.hand.some(c=>c.id===top.id));
      assert.deepEqual(next.deck.slice(1).map(c=>c.id),own.deck.slice(1).map(c=>c.id));
    }else{
      assert(chosen.length<=1);assert.equal(next.deck.length,own.deck.length-chosen.length);
      if(chosen.length){assert.equal(chosen[0],top.id);assert(next.discard.some(c=>c.id===top.id));}
      else assert.deepEqual(next.deck.map(c=>c.id),own.deck.map(c=>c.id));
      const kept=port(before);assert(kept.dispatch('you',{...action,selections:{cards:[]}}).ok);assert.deepEqual(kept.getSnapshot().players[0].deck.map(c=>c.id),own.deck.map(c=>c.id));
    }
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{cards:[own.deck[1]?.id||'invalid']}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
  }
  if(e.plan.mechanic==='ATTACK_LIMITED_TYPE_ENERGY_ROUTE'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],targets=[own.active,...own.bench].filter(c=>!plan.teraTarget||E.getReferenceEffectRecord(c).facts.teraBenchProtection===true);
    const picks={},empty={},bad=[];
    for(const [i,group] of plan.groups.entries()){
     const key='routeEnergy'+i,pool=own.deck.filter(c=>c.kind==='energy'&&!c.isSpecial&&(!group.type||c.energyType===group.type));
     const chosen=pool.filter((c,j)=>!group.distinct||pool.findIndex(x=>x.energyType===c.energyType)===j).slice(0,group.limit);
     assert.equal(chosen.length,group.limit);picks[key]=chosen.map(c=>c.id);empty[key]=[];
     for(let j=0;j<group.limit;j++){picks['routeTarget'+i+'_'+j]=[targets[j%targets.length].id];empty['routeTarget'+i+'_'+j]=[];}
     bad.push({key,value:[chosen[0].id,chosen[0].id]});
     const wrong=own.deck.find(c=>c.kind!=='energy'||c.isSpecial||group.type&&c.energyType!==group.type);
     if(wrong)bad.push({key,value:[wrong.id,...chosen.slice(1).map(c=>c.id)]});
     if(group.distinct){
      const duplicate=pool.find((c,j)=>pool.slice(0,j).some(x=>x.energyType===c.energyType));
      assert(duplicate);const first=pool.find(c=>c.energyType===duplicate.energyType);
      bad.push({key,value:[first.id,duplicate.id,...chosen.filter(c=>c.energyType!==first.energyType).slice(0,group.limit-2).map(c=>c.id)]});
     }
     if(plan.teraTarget){
      const wrongTarget=[own.active,...own.bench].find(c=>!targets.some(target=>target.id===c.id));
      if(!wrongTarget)return {status:'BLOCKED',reason:'NO_NON_TERA_ROUTE_TARGET_PROOF'};
      bad.push({key:'routeTarget'+i+'_0',value:[wrongTarget.id]});
     }
    }
    for(const selections of [picks,empty]){
     const replay=port(before);assert(replay.dispatch('you',{...action,selections}).ok);
     const end=replay.getSnapshot(),side=end.players[0],events=end.history.slice(before.history.length).map(h=>h.details);
     const chosen=plan.groups.flatMap((g,i)=>selections['routeEnergy'+i]);
     for(const [i,g] of plan.groups.entries())for(const [j,id] of selections['routeEnergy'+i].entries()){
      const target=selections['routeTarget'+i+'_'+j][0];assert([side.active,...side.bench].find(c=>c?.id===target)?.energyCards.some(c=>c.id===id));
      assert(events.some(ev=>ev?.command==='ATTACH_ENERGY'&&ev.energyId===id&&ev.targetInstanceId===target));
     }
     assert.deepEqual(side.deck.map(c=>c.id).sort(),own.deck.filter(c=>!chosen.includes(c.id)).map(c=>c.id).sort());
     assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,1);
     assert.equal(side.normalEnergyAttached,own.normalEnergyAttached);
     assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
     assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    for(const {key,value} of bad){
     const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...picks,[key]:value}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='MASS_ENERGY_ROUTE'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],resolved=after.players[0],energy=action.selections.energy;
    if(plan.opponentEnergyLimit){
      const side=before.players[1],hand=own.discard.filter(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type);
      assert(side.active.energyCards.length===1&&side.bench[0].energyCards.length===1&&hand.length>=3);
      for(const count of [0,1,2,3]){
        const replay=port(before),ids=hand.slice(0,count).map(c=>c.id);
        const selections={energy:ids,...Object.fromEntries(ids.map((_,i)=>['attachTo'+i,[own.active.id]]))};
        const snapshot=replay.getSnapshot(),result=replay.dispatch('you',{...action,selections});
        assert.equal(result.ok,count<=2);
        const end=replay.getSnapshot();
        if(result.ok){
          assert(ids.every(id=>end.players[0].active.energyCards.some(c=>c.id===id)));
          assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
          assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        }else assert.equal(JSON.stringify(end),JSON.stringify(snapshot));
      }
    }
    assert(energy.length>0&&energy.length<=plan.limit);
    if(plan.selfKnockout){
      const holder=[own.active,...own.bench].find(c=>c.id===t.sourceId);
      assert(holder);
      const markIndex=effectEvents.findIndex(ev=>ev?.directKnockout&&ev.targetInstanceId===holder.id);
      const attachIndex=effectEvents.findIndex(ev=>ev?.command==='ATTACH_ENERGY'&&energy.includes(ev.energyId));
      assert(markIndex>=0&&attachIndex>markIndex);
      assert(after.history.slice(before.history.length).some(ev=>ev.type==='knockout'&&ev.details?.targetPlayerId===own.id&&ev.details.cardId===holder.id));
      const self=port(before),selections={energy:[energy[0]],attachTo0:[holder.id]};
      assert(self.dispatch('you',{...action,selections}).ok);
      const selfEnd=self.getSnapshot();
      assert(selfEnd.history.slice(before.history.length).some(ev=>ev.details?.command==='ATTACH_ENERGY'&&ev.details.targetInstanceId===holder.id&&ev.details.energyId===energy[0]));
      assert(selfEnd.players[0].discard.some(c=>c.id===energy[0]));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(selfEnd)));
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
    }
    if(plan.topWindow){
     const window=own.deck.slice(0,plan.topWindow),rest=own.deck.slice(plan.topWindow),left=window.filter(c=>!energy.includes(c.id));
     assert(energy.every(id=>window.some(c=>c.id===id)));
     if(plan.remainder==='shuffleBottom'){assert.deepEqual(resolved.deck.slice(0,rest.length).map(c=>c.id),rest.map(c=>c.id));assert.deepEqual(resolved.deck.slice(rest.length).map(c=>c.id).sort(),left.map(c=>c.id).sort());}
     const outside=rest.find(c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type));assert(outside);
     const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{energy:[outside.id],...(plan.target==='self'?{}:{attachTo0:action.selections.attachTo0})}}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
     const none=port(before);assert(none.dispatch('you',{...action,selections:{energy:[]}}).ok);assert.deepEqual(Array.from(S.identities(none.getSnapshot())),Array.from(S.identities(before)));
    }
    if(plan.windowCount){
      assert(energy.every(id=>own.deck.slice(0,plan.windowCount).some(c=>c.id===id)));
      const outside=own.deck.slice(plan.windowCount).find(c=>c.kind==='energy'&&!c.isSpecial);
      if(outside){const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,energy:[outside.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
     if(plan.target==='self'&&plan.origin==='bench'&&plan.limit===1){
      const holder=own.bench.find(c=>c.id===t.sourceId);assert(holder);
      const afterHolder=resolved.bench.find(c=>c.id===t.sourceId);assert(afterHolder);
      assert.equal(afterHolder.energyCards.length,holder.energyCards.length+energy.length);
      for(const mon of [own.active,...own.bench].filter(c=>c.id!==t.sourceId)){const next=[resolved.active,...resolved.bench].find(c=>c.id===mon.id);assert.deepEqual(next.energyCards,mon.energyCards);}
      const pool=window.filter(c=>c.kind==='energy'&&!c.isSpecial);
      if(pool.length>=2){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{energy:pool.slice(0,2).map(c=>c.id)}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
      const nonEnergy=window.find(c=>c.kind!=='energy'||c.isSpecial);
      if(nonEnergy){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{energy:[nonEnergy.id]}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
     }
     if(plan.holderType==='竜'&&plan.topWindow===6){
      const wrong=[own.active,...own.bench].find(c=>!E.getReferenceEffectRecord(c).facts.types.includes('竜'));
      if(wrong){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{energy:[energy[0]],attachTo0:[wrong.id]}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
     }
    }
    for(const [i,id] of energy.entries()){
      const source=own[plan.zone].find(c=>c.id===id);
      assert(source?.kind==='energy'&&(plan.anyEnergy||!source.isSpecial)&&(!plan.energyName||E.getReferenceEffectRecord(source)?.name===plan.energyName)&&(!plan.type||source.energyType===plan.type));
      const targetId=plan.target==='self'?t.sourceId:action.selections['attachTo'+(plan.multi?i:0)][0];
      const previous=[own.active,...own.bench].find(c=>c.id===targetId);
      assert(previous);
      const facts=E.getReferenceEffectRecord(previous).facts;
      assert(!plan.holderType||facts.types.includes(plan.holderType));
      assert(!plan.holderPrism||hasPrism(E.getReferenceEffectRecord(previous),plan.holderPrism));
      assert(!plan.team||E.getReferenceEffectRecord(previous).name.startsWith(plan.team+'の'));
      assert(!plan.holderTypes||plan.holderTypes.some(t=>facts.types.includes(t)));assert(!plan.holderNames||plan.holderNames.includes(E.getReferenceEffectRecord(previous).name));
      assert(!plan.holderNameContains||E.getReferenceEffectRecord(previous).name.includes(plan.holderNameContains));
      assert(!plan.energyTypes||plan.energyTypes.includes(source.energyType));
      if(plan.target==='bench')assert(own.bench.some(c=>c.id===targetId));
      const next=[resolved.active,...resolved.bench].find(c=>c?.id===targetId);
      if(plan.selfKnockout&&targetId===t.sourceId)assert(resolved.discard.some(c=>c.id===id));
      else{
        assert(next?.energyCards.some(c=>c.id===id));
        assert(!resolved[plan.zone].some(c=>c.id===id));
      }
      if(plan.heal)assert.equal(next.damage,plan.heal==='all'?0:Math.max(0,previous.damage-plan.heal));
      if(plan.afterAttachCounters){assert.equal(next.damage,previous.damage+plan.afterAttachCounters*10);assert(effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===targetId));}
      assert(effectEvents.some(ev=>ev?.command==='ATTACH_ENERGY'&&ev.energyId===id&&ev.targetInstanceId===targetId));
    }
    if(plan.healWithoutAttachment){
      const empty=structuredClone(before),side=empty.players[0];
      const candidate=side.hand.filter(c=>c.kind==='energy');
      side.hand=side.hand.filter(c=>c.kind!=='energy');side.deck.push(...candidate);
      const replay=port(empty);
      assert(replay.dispatch('you',{...action,selections:{energy:[]}}).ok);
      assert.equal(replay.getSnapshot().players[0].active.damage,Math.max(0,side.active.damage-plan.heal));
      assert.deepEqual(Array.from(S.identities(empty)),Array.from(S.identities(replay.getSnapshot())));
    }
    if(plan.holderPrism){
      const wrong=own.bench.find(c=>!hasPrism(E.getReferenceEffectRecord(c),plan.holderPrism));
      if(!wrong)return {status:'BLOCKED',reason:'NO_NON_PRISM_ENERGY_TARGET'};
      const denied=port(before);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,attachTo0:[wrong.id]}}).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
      if(action.type==='attack_turn')verifyPrintedAttack(before,after,e,Number(e.damage));
      if(action.type==='play_item'&&plan.allHolders){
        assert(own.hand.some(c=>c.id===t.sourceId));
        assert(!resolved.hand.some(c=>c.id===t.sourceId));
        assert(resolved.discard.some(c=>c.id===t.sourceId));
      }
    }
    assert.equal(resolved.normalEnergyAttached,own.normalEnergyAttached);
    if(plan.energyName){
      const pool=own[plan.zone].filter(c=>c.kind==='energy'&&E.getReferenceEffectRecord(c)?.name===plan.energyName);
      if(pool.length<2)return {status:'BLOCKED',reason:'NO_TWO_NAMED_ENERGY_PROOF'};
      const baseline=port(before),chosen=pool.slice(0,2).map(c=>c.id);
      assert(baseline.dispatch('you',{...action,selections:{energy:chosen}}).ok);
      const end=baseline.getSnapshot(),holder=[end.players[0].active,...end.players[0].bench].find(c=>c.id===t.sourceId);
      assert(chosen.every(i=>holder.energyCards.some(c=>c.id===i)&&!end.players[0][plan.zone].some(c=>c.id===i)));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(baseline.restoreSession(baseline.getResumeSnapshot()).ok);
      const bad=structuredClone(before),side=bad.players[0],idx=side.deck.findIndex(c=>c.kind==='energy'&&E.getReferenceEffectRecord(c)?.name!==plan.energyName);
      if(idx<0)return {status:'BLOCKED',reason:'NO_WRONG_ENERGY_PROOF'};
      const wrong=side.deck.splice(idx,1)[0];side.discard.push(wrong);
      const denied=port(bad),initial=denied.getSnapshot();assert.equal(denied.dispatch('you',{...action,selections:{energy:[wrong.id]}}).ok,false);assert.deepEqual(denied.getSnapshot(),initial);
    }
    if(plan.target==='ownActive'){
      assert(own.bench.some(c=>c.id===t.sourceId));
      assert(E.getReferenceEffectRecord(own.active).name.startsWith(plan.team+'の'));
      assert.equal(action.selections.attachTo0[0],own.active.id);
      const denied=port(before);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,attachTo0:[t.sourceId]}}).ok,false);
      assert.deepEqual(denied.getSnapshot(),before);
      const swap=structuredClone(before),side=swap.players[0],idx=side.bench.findIndex(c=>!E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の'));
      if(idx<0)return {status:'BLOCKED',reason:'NO_ACTIVE_TEAM_NEGATIVE'};
      [side.active,side.bench[idx]]=[side.bench[idx],side.active];
      const invalid=port(swap);assert.equal(invalid.dispatch('you',action).ok,false);
    }
    if(plan.requiresMegaType){
      const absent=structuredClone(before),side=absent.players[0],matches=c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(plan.requiresMegaType);
      if(matches(side.active))return {status:'BLOCKED',reason:'NO_ISOLATED_ROUTE_MEGA_BENCH_FIXTURE'};
      const holders=side.bench.filter(matches);assert(holders.length);for(const c of holders)moveMegaFixtureToHand(side,c);
      assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(before)));
      const denied=port(absent),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
      const nextEnergy=resolved.hand.find(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type),target=resolved.bench.find(c=>c.id===action.selections.attachTo0[0]);
      if(!nextEnergy||!target)return {status:'BLOCKED',reason:'NO_SECOND_ROUTE_USE_PROOF'};
      const twice=port(after);assert(twice.dispatch('you',{...action,selections:{energy:[nextEnergy.id],attachTo0:[target.id]}}).ok);
      const end=twice.getSnapshot();assert(end.players[0].bench.find(c=>c.id===target.id).energyCards.some(c=>c.id===nextEnergy.id));assert.equal(end.players[0].normalEnergyAttached,own.normalEnergyAttached);assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(end)));assert(twice.restoreSession(twice.getResumeSnapshot()).ok);
    }
    if(plan.afterAttachCounters){
      const targetId=action.selections.attachTo0[0];
      for(const mon of [own.active,...own.bench].filter(c=>c.id!==targetId)){const next=[resolved.active,...resolved.bench].find(c=>c.id===mon.id);assert.equal(next.damage,mon.damage);}
      const none=port(before);assert(none.dispatch('you',{...action,selections:{energy:[]}}).ok);
      const end=none.getSnapshot();for(const mon of [own.active,...own.bench]){const next=[end.players[0].active,...end.players[0].bench].find(c=>c.id===mon.id);assert.equal(next.damage,mon.damage);assert.deepEqual(next.energyCards,mon.energyCards);}
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    }
    if(plan.distinctEnergyTypes){
      const pool=own[plan.zone].filter(c=>c.kind==='energy'&&!c.isSpecial&&plan.energyTypes.includes(c.energyType));
      const groups=plan.energyTypes.map(type=>pool.filter(c=>c.energyType===type));assert(groups.every(a=>a.length>=2));
      const target=action.selections.attachTo0[0];
      for(const selected of [[groups[0][0]],[groups[1][0]],[groups[0][0],groups[1][0]]]){
        const selections={energy:selected.map(c=>c.id),attachTo0:[target],...(selected.length===2?{attachTo1:[target]}:{})};const replay=port(before);assert(replay.dispatch('you',{...action,selections}).ok);const end=replay.getSnapshot(),side=end.players[0],holder=[side.active,...side.bench].find(c=>c.id===target);assert(selected.every(c=>holder.energyCards.some(x=>x.id===c.id)&&!side[plan.zone].some(x=>x.id===c.id)));assert.equal(side.normalEnergyAttached,own.normalEnergyAttached);assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      }
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{energy:groups[0].slice(0,2).map(c=>c.id),attachTo0:[target],attachTo1:[target]}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);
      const wrong=[own.active,...own.bench].find(c=>{const r=E.getReferenceEffectRecord(c);return plan.holderNames&&!plan.holderNames.includes(r.name)||plan.holderTypes&&!plan.holderTypes.some(t=>r.facts.types.includes(t));});
      if(wrong){assert.equal(denied.dispatch('you',{...action,selections:{energy:[groups[0][0].id],attachTo0:[wrong.id]}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
      if(plan.zone==='deck'){const none=port(before);assert(none.dispatch('you',{...action,selections:{energy:[]}}).ok);assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(none.getSnapshot())));}
    }
    if(plan.requiresFieldNames){
      for(const name of plan.requiresFieldNames){
       const holder=own.bench.find(c=>E.getReferenceEffectRecord(c)?.name===name);
       if(!holder||holder.energyCards?.length||holder.tools?.length||holder.evolutionCards?.length)return {status:'BLOCKED',reason:'NO_ISOLATED_NAMED_ROUTE_FIELD_PROOF'};
       const absent=structuredClone(before),side=absent.players[0],index=side.bench.findIndex(c=>c.id===holder.id),raw=side.bench.splice(index,1)[0];
       for(const key of ['cardId','damage','energyCards','energies','tools','evolutionCards','enteredTurn','evolvedTurn','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'])delete raw[key];
       side.hand.push(raw);
       assert.deepEqual(S.identities(before),S.identities(absent));
       const denied=port(absent),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
      }
    }
    if(plan.selfBenchOnly&&plan.target==='self'){
      const holder=own.bench.find(c=>c.id===t.sourceId);assert(holder);
      const swapped=structuredClone(before),side=swapped.players[0],index=side.bench.findIndex(c=>c.id===holder.id);
      [side.active,side.bench[index]]=[side.bench[index],side.active];
      const denied=port(swapped),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
    }
    if(plan.origin==='bench'){
      const source=own.bench.find(c=>c.id===t.sourceId);assert(source&&source.entryWindow===before.referenceActionSequence);
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const denied=port(closed);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(closed));
    }
    if(plan.origin==='evolve'){
      const source=[own.active,...own.bench].find(c=>c.id===t.sourceId);
      assert(source?.evolutionCards?.length&&source.referenceEvolutionWindow===before.referenceActionSequence);
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const replay=port(closed);assert.equal(replay.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(closed));
    }
    if(plan.origin==='activeEntry'){
      assert.equal(own.active.id,t.sourceId);
      assert.equal(own.active.referenceActiveEntryWindow,before.referenceActionSequence);
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const denied=port(closed);assert.equal(denied.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(closed));
      const noEntry=JSON.parse(JSON.stringify(before));delete noEntry.players[0].active.referenceActiveEntryWindow;
      const initial=port(noEntry);assert.equal(initial.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(initial.getSnapshot()),JSON.stringify(noEntry));
      const twice=port(after);assert.equal(twice.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(twice.getSnapshot()),JSON.stringify(after));
    }
    if(plan.oneEach){
      const selectedTargets=energy.map((_,i)=>action.selections['attachTo'+i][0]);
      assert.equal(new Set(selectedTargets).size,energy.length);
      const candidates=(plan.target==='bench'?own.bench:[own.active,...own.bench]).filter(c=>!plan.holderType||E.getReferenceEffectRecord(c).facts.types.includes(plan.holderType)).filter(c=>!plan.holderPrism||hasPrism(E.getReferenceEffectRecord(c),plan.holderPrism)).filter(c=>!plan.holderNameContains||E.getReferenceEffectRecord(c).name.includes(plan.holderNameContains));
      const cards=own[plan.zone].filter(c=>c.kind==='energy'&&!c.isSpecial&&(!plan.type||c.energyType===plan.type));
      const n=Math.min(plan.limit,candidates.length,cards.length);
      assert(n>=2);
      if(plan.allHolders&&plan.zone==='discard')assert.equal(energy.length,n);
      const selections={energy:cards.slice(0,n).map(c=>c.id)};
      for(let i=0;i<n;i++)selections['attachTo'+i]=[candidates[i].id];
      const good=port(before);assert(good.dispatch('you',{...action,selections}).ok);
      const goodAfter=good.getSnapshot();
      assert(candidates.slice(0,n).every((c,i)=>[goodAfter.players[0].active,...goodAfter.players[0].bench].find(h=>h?.id===c.id)?.energyCards.some(en=>en.id===selections.energy[i])));
      const bad=port(before),duplicates={...selections,attachTo1:selections.attachTo0};
      assert.equal(bad.dispatch('you',{...action,selections:duplicates}).ok,false);assert.equal(JSON.stringify(bad.getSnapshot()),JSON.stringify(before));
      if(plan.holderNameContains){
        assert.equal(own.active.id,t.sourceId);
        const wrong=own.bench.find(c=>!E.getReferenceEffectRecord(c).name.includes(plan.holderNameContains));
        const wrongEnergy=own.deck.find(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType!==plan.type);
        if(!wrong||!wrongEnergy)return {status:'BLOCKED',reason:'NO_NAMED_ROUTE_BOUNDARY'};
        for(const badSelections of [{energy:[cards[0].id],attachTo0:[wrong.id]},{energy:[cards[0].id],attachTo0:[own.active.id]},{energy:[wrongEnergy.id],attachTo0:[candidates[0].id]},{...selections,energy:[cards[0].id,cards[0].id]}]){
          const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:badSelections}).ok,false);assert.deepEqual(denied.getSnapshot(),before);
        }
        const swapped=structuredClone(before),side=swapped.players[0],index=side.bench.findIndex(c=>c.id===wrong.id);
        [side.active,side.bench[index]]=[side.bench[index],side.active];
        const benchDenied=port(swapped);assert.equal(benchDenied.dispatch('you',{...action,selections}).ok,false);
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(goodAfter)));
        assert(good.restoreSession(good.getResumeSnapshot()).ok);assert.deepEqual(good.getSnapshot(),goodAfter);
        const used=good.getSnapshot();assert.equal(good.dispatch('you',{...action,selections}).ok,false);assert.deepEqual(good.getSnapshot(),used);
      }
      if(plan.allHolders&&plan.holderPrism&&plan.zone==='discard'){
        const short={energy:selections.energy.slice(0,-1)};
        for(let i=0;i<short.energy.length;i++)short['attachTo'+i]=selections['attachTo'+i];
        const partial=port(before);assert.equal(partial.dispatch('you',{...action,selections:short}).ok,false);assert.deepEqual(partial.getSnapshot(),before);
        const repeated={...selections,energy:[selections.energy[0],selections.energy[0],...selections.energy.slice(2)]};
        const repeatedEnergy=port(before);assert.equal(repeatedEnergy.dispatch('you',{...action,selections:repeated}).ok,false);assert.deepEqual(repeatedEnergy.getSnapshot(),before);
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(goodAfter)));
        assert(good.restoreSession(good.getResumeSnapshot()).ok);assert.deepEqual(good.getSnapshot(),goodAfter);
      }
    }
    if(plan.poisonActive){
      const assigned=plan.target==='self'?energy.length>0:energy.some((_,i)=>action.selections['attachTo'+i][0]===own.active.id);
      assert.equal(effectEvents.some(ev=>ev?.command==='STATUS_CONDITION'&&ev.status==='POISONED'&&ev.targetInstanceId===own.active.id),assigned);
      if(plan.target==='own'){
        assert(E.getReferenceEffectRecord(own.active).facts.types.includes('悪'));
        const candidate=own.bench.find(c=>E.getReferenceEffectRecord(c).facts.types.includes('悪'));
        assert(candidate);
        for(const holder of [own.active,candidate]){
          const replay=port(before);assert(replay.dispatch('you',{...action,selections:{energy:[energy[0]],attachTo0:[holder.id]}}).ok);
          const ev=replay.getSnapshot().history.slice(before.history.length).map(x=>x.details);
          assert.equal(ev.some(e=>e?.command==='STATUS_CONDITION'&&e.status==='POISONED'&&e.targetInstanceId===own.active.id),holder===own.active);
        }
      }
    }
    if(plan.requiresTera){
      const absent=JSON.parse(JSON.stringify(before)),side=absent.players[0],isTera=c=>E.getReferenceEffectRecord(c).facts.teraBenchProtection===true;
      const raw=mon=>{const result=JSON.parse(JSON.stringify(mon));if(result.evolutionCards?.length){assert(result.validationBase);Object.assign(result,result.validationBase);}for(const key of ['cardId','damage','energies','energyCards','tools','evolutionCards','statusCondition','statusConditionInfo','enteredTurn','evolvedTurn','entryWindow','referenceEvolutionWindow','validationBase'])delete result[key];return result;};
      const returnStack=c=>side.deck.push(raw(c),...(c.evolutionCards||[]).map(raw),...(c.energyCards||[]),...(c.tools||[]));
      if(isTera(side.active)){
        const i=side.bench.findIndex(c=>!isTera(c));
        if(i>=0){const old=side.active;side.active=side.bench.splice(i,1)[0];returnStack(old);}
      }
      for(const c of side.bench.filter(isTera)){side.bench.splice(side.bench.indexOf(c),1);returnStack(c);}
      assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(before)));
      if(![side.active,...side.bench].some(isTera)){
        const replay=port(absent);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(absent));
      }else return {status:'BLOCKED',reason:'NO_TERA_ABSENCE_NEGATIVE_FIXTURE'};
    }
    const invalid=port(before);
    assert.equal(invalid.dispatch("you",{...action,selections:{...action.selections,energy:[energy[0],energy[0]]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    if(plan.target!=='self'){
     assert.equal(invalid.dispatch("you",{...action,selections:{...action.selections,attachTo0:[before.players[1].active.id]}}).ok,false);
     assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }
    if(plan.multi&&energy.length>=2){
     const requests=o?.selectionRequests||o?.requests||[];
     const pool=requests.find(request=>request.key==='attachTo0')?.candidates||[];
     const eligible=pool.map(c=>[own.active,...own.bench].find(mon=>mon.id===c.id));
     assert(eligible.every(Boolean),'MASS_ROUTE_REQUEST_TARGET_MISSING');
     if(eligible.length>=2){
      const replay=port(before),selections={...action.selections,attachTo0:[eligible[0].id],attachTo1:[eligible[1].id]};
      assert(replay.dispatch("you",{...action,selections}).ok);
      const side=replay.getSnapshot().players[0];
      for(let i=0;i<2;i++){
        const cards=plan.selfKnockout&&eligible[i].id===t.sourceId?side.discard:[side.active,...side.bench].find(c=>c?.id===eligible[i].id)?.energyCards;
        assert(cards?.some(c=>c.id===energy[i]));
      }
     }
    }
    if(t.kind==='ability'&&!plan.repeated){assert.equal(p.dispatch("you",action).ok,false);assert.deepEqual(p.getSnapshot(),after);}
  }
  if(e.plan.mechanic==='SUPPORTER_MEGA_HEAL_RETURN_ENERGY'){
    const action=t.action||o.action,target=[...([before.players[0].active]),...before.players[0].bench].find(c=>c.id===action.selections.cards[0]);
    assert(target?.damage>0&&verifiedMegaRecord(E.getReferenceEffectRecord(target)));
    const next=[after.players[0].active,...after.players[0].bench].find(c=>c.id===target.id);
    assert.equal(next.damage,0);assert.equal(next.energyCards.length,0);
    assert(target.energyCards.length>0&&target.energyCards.every(c=>after.players[0].hand.some(h=>h.id===c.id)));
    assert(effectEvents.some(ev=>ev?.command==='RETURN_TO_HAND'&&ev.targetInstanceId===target.id&&target.energyCards.every(c=>ev.cardIds.includes(c.id))));
    const other=before.players[0].bench.find(c=>!verifiedMegaRecord(E.getReferenceEffectRecord(c)));
    if(other){const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{cards:[other.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==='ABILITY_ENTRY_DISCARD_STADIUM'){
    const action=t.action||o.action,owner=before.players.find(p=>p.id===before.stadiumOwner),afterOwner=after.players.find(p=>p.id===owner.id);
    assert(before.stadium&&after.stadium===null&&after.stadiumOwner===null);
    assert(afterOwner.discard.some(c=>c.id===before.stadium.id));
    assert.deepEqual(S.identities(before),S.identities(after));
    assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&ev.fromZone==='stadium'&&ev.cardIds.includes(before.stadium.id)));
    const source=before.players[0].bench.find(c=>c.id===t.sourceId);assert(source&&source.entryWindow===before.referenceActionSequence);
    for(const mode of ['closed','absent']){
      const state=structuredClone(before);
      if(mode==='closed')state.referenceActionSequence++;
      else{state.players.find(p=>p.id===state.stadiumOwner).discard.push(state.stadium);state.stadium=null;state.stadiumOwner=null;}
      const replay=port(state),start=replay.getSnapshot();
      assert.equal(replay.dispatch('you',action).ok,false);assert.deepEqual(replay.getSnapshot(),start);
    }
  }
  if(e.plan.mechanic==='MASS_ZONE_TRANSFER'){
    const plan=e.plan,action=t.action||o.action,ids=action.selections.cards,own=before.players[0],resolved=after.players[0];
    assert(ids.length>0&&ids.length<=plan.limit);
    const scope=plan.windowCount?(plan.windowBottom?own.deck.slice(-plan.windowCount):own.deck.slice(0,plan.windowCount)):own[plan.zone];
    assert(ids.every(id=>scope.some(c=>c.id===id&&massTransferCandidate(c,plan))));
    if(plan.windowCount){
      const outside=own.deck.find(c=>!scope.includes(c));
      if(outside){const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,cards:[outside.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
    }
    if(plan.discardCost){
      const paid=action.selections.discardCost;assert.equal(paid.length,plan.discardCost);assert(paid.every(id=>own.hand.some(c=>c.id===id&&id!==t.sourceId)&&resolved.discard.some(c=>c.id===id)));
      const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,discardCost:[]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    if(plan.previousKnockout){
      const start=structuredClone(before);start.history=start.history.filter(ev=>!(ev.type==='knockout'&&ev.turnNumber===start.turnNumber-1&&ev.details?.targetPlayerId===own.id));
      const replay=port(start);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(start));
    }
    if(plan.category==='pokemonOrBasicEnergy'){
      const pool=own[plan.zone].filter(c=>massTransferCandidate(c,plan));
      for(const kind of ['pokemon','energy']){
        const target=pool.find(c=>c.kind===kind);
        if(!target)return {status:'BLOCKED',reason:'NO_MIXED_SEARCH_BOTH_CATEGORY_FIXTURE'};
        const replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:[target.id]}}).ok);
        const end=replay.getSnapshot();assert(end.players[0][plan.destination].some(c=>c.id===target.id));
        assert(!end.players[0][plan.zone].some(c=>c.id===target.id));
        assert.deepEqual(S.identities(before),S.identities(end));
      }
    }
    if(plan.category==='categorySet'||plan.distinctBy){
      const pool=own[plan.zone].filter(c=>massTransferCandidate(c,plan));
      const group=c=>plan.distinctBy==='energyType'?c.energyType:E.getReferenceEffectRecord(c).category;
      const groups=new Map();
      for(const c of pool){const key=group(c);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c);}
      const required=plan.categories||plan.energyTypes;
      if(required&&!required.every(key=>groups.has(key))||!required&&groups.size<2)
        return {status:'BLOCKED',reason:'NO_MULTI_GROUP_SEARCH_PROOF'};
      const selected=[...groups.values()].slice(0,plan.limit).map(a=>a[0].id);
      const replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:selected}}).ok);
      const end=replay.getSnapshot();assert(selected.every(id=>end.players[0].hand.some(c=>c.id===id)));
      assert.deepEqual(S.identities(before),S.identities(end));
      if(plan.distinctBy){
        assert.equal(new Set(ids.map(id=>group(pool.find(c=>c.id===id)))).size,ids.length);
        const duplicates=[...groups.values()].find(a=>a.length>=2);
        if(duplicates&&plan.limit>=2){
          const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{cards:duplicates.slice(0,2).map(c=>c.id)}}).ok,false);
          assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
        }
      }
    }
    assert(ids.every(id=>resolved[plan.destination].some(c=>c.id===id)&&!resolved[plan.zone].some(c=>c.id===id)));
    if(plan.attackSearchBatch){
      const pool=scope.filter(c=>massTransferCandidate(c,plan));
      const cap=Math.min(plan.limit,pool.length,plan.destination==='bench'?Math.max(0,5-own.bench.length):plan.limit);
      assert(cap>0,'ATTACK_SEARCH_BATCH_FIXTURE_MISSING');
      for(let count=0;count<=cap;count++){
        const selected=pool.slice(0,count).map(c=>c.id),replay=port(before);
        assert(replay.dispatch('you',{...action,selections:{...action.selections,cards:selected}}).ok);
        const end=replay.getSnapshot(),player=end.players[0];
        assert(selected.every(id=>player[plan.destination].some(c=>c.id===id)&&!player.deck.some(c=>c.id===id)));
        assert.equal(player[plan.destination].length,own[plan.destination].length+count);
        assert.deepEqual(S.identities(before),S.identities(end));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
      }
      const invalid=scope.find(c=>!massTransferCandidate(c,plan));
      for(const selected of [[pool[0].id,pool[0].id],...(invalid?[[invalid.id]]:[]),...(pool.length>cap?[pool.slice(0,cap+1).map(c=>c.id)]:[])]){
        const denied=port(before);
        assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,cards:selected}}).ok,false);
        assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
      }
    }
    if(plan.destination==='bench'){
      assert.equal(resolved.bench.length,own.bench.length+ids.length);
      assert(effectEvents.some(ev=>ev?.command==='SEARCH_DECK'&&ev.destination==='bench'&&ev.selectedCount===ids.length));
      assert.equal(effectEvents.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,1);
      for(const name of plan.names||[]){
        const target=own.deck.find(c=>E.getReferenceEffectRecord(c)?.name===name);
        if(!target&&plan.names?.includes('イッカネズミex')&&name==='イッカネズミex'&&plan.attackSearchBatch&&E.getReferenceEffectRecord(own.active)?.officialCardId==='46432'&&![...records.values()].some(r=>r.name===name)){
          assert(own.deck.filter(c=>massTransferCandidate(c,plan)).length>=2&&own.bench.length<=3,'FAMILY_MAX_SELECTION_REQUIRED');continue;
        }
        assert(target,'NAMED_BENCH_SEARCH_FIXTURE_MISSING:'+name);
        const replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:[target.id]}}).ok);
        const end=replay.getSnapshot();assert(end.players[0].bench.some(c=>c.id===target.id&&c.enteredTurn===before.turnNumber));
        assert.deepEqual(S.identities(before),S.identities(end));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
      }
      if(plan.namedSelfBench){
        const pool=own.deck.filter(c=>massTransferCandidate(c,plan));
        assert(pool.length>=plan.limit&&own.bench.length+plan.limit<=5,'NO_NAMED_SELF_BENCH_MAX_FIXTURE');
        for(let count=0;count<=plan.limit;count++){
          const cards=pool.slice(0,count).map(c=>c.id),replay=port(before);
          assert(replay.dispatch('you',{...action,selections:{cards}}).ok);
          const end=replay.getSnapshot(),side=end.players[0];
          assert.equal(side.bench.length,own.bench.length+count);
          assert(cards.every(id=>side.bench.some(c=>c.id===id&&c.enteredTurn===before.turnNumber)&&!side.deck.some(c=>c.id===id)));
          assert.deepEqual(S.identities(before),S.identities(end));
          assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
          assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
        }
        const duplicate=port(before);
        assert.equal(duplicate.dispatch('you',{...action,selections:{cards:[pool[0].id,pool[0].id]}}).ok,false);
        assert.equal(JSON.stringify(duplicate.getSnapshot()),JSON.stringify(before));
      }
      const invalid=own.deck.find(c=>!massTransferCandidate(c,plan));assert(invalid);
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{cards:[invalid.id]}}).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    }
    if(plan.destination==='discard'&&plan.zone==='deck'){
      assert.deepEqual(Array.from(resolved.hand,c=>c.id),Array.from(own.hand,c=>c.id));
      assert.deepEqual(Array.from(resolved.discard,c=>c.id).sort(),[...Array.from(own.discard,c=>c.id),...ids].sort());
      assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&ids.every(id=>ev.cardIds?.includes(id))));
      assert(effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'));
      const pool=own.deck.filter(c=>massTransferCandidate(c,plan));
      for(let count=0;count<=Math.min(plan.limit,pool.length);count++){
        const chosen=pool.slice(0,count).map(c=>c.id),replay=port(before);
        assert(replay.dispatch('you',{...action,selections:{cards:chosen}}).ok);
        const end=replay.getSnapshot(),side=end.players[0];
        assert.deepEqual(Array.from(side.discard,c=>c.id).sort(),[...Array.from(own.discard,c=>c.id),...chosen].sort());
        assert.deepEqual(Array.from(side.hand,c=>c.id),Array.from(own.hand,c=>c.id));
        assert.deepEqual(S.identities(before),S.identities(end));
      }
      if(pool.length>plan.limit){
        const denied=port(before);
        assert.equal(denied.dispatch('you',{...action,selections:{cards:pool.slice(0,plan.limit+1).map(c=>c.id)}}).ok,false);
        assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
      }
    }
    if(plan.requiresActiveAbility){
      assert(E.getReferenceEffectRecord(own.active)?.abilities.some(a=>a.name===plan.requiresActiveAbility));
      const inactive=structuredClone(before),side=inactive.players[0],i=side.bench.findIndex(c=>c.id===t.sourceId);
      assert(i>=0&&!E.getReferenceEffectRecord(side.bench[i])?.abilities.some(a=>a.name===plan.requiresActiveAbility));
      [side.active,side.bench[i]]=[side.bench[i],side.active];
      const denied=port(inactive),initial=denied.getSnapshot();
      assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),initial);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
    }
    if(plan.privateSearch)assert(!effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.cardIds?.some(id=>ids.includes(id))));
    else assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ids.every(id=>ev.cardIds?.includes(id))));
    if(plan.requiresAttachedEnergy){
      const absent=structuredClone(before),side=absent.players[0],holder=[side.active,...side.bench].find(c=>c.id===t.sourceId);assert(holder?.energyCards.length);side.deck.push(...holder.energyCards.splice(0));holder.energies=[];
      const denied=port(absent),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(absent)));
    }
    if(plan.onlyHandCard||plan.emptyHand){
      assert.equal(own.hand.length,plan.onlyHandCard?1:0);
      const denied=structuredClone(before),side=denied.players[0],extra=side.deck.findIndex(c=>!ids.includes(c.id));
      assert(extra>=0);side.hand.push(side.deck.splice(extra,1)[0]);
      const retry=port(denied),beforeRejected=retry.getSnapshot();assert.equal(retry.dispatch('you',action).ok,false);assert.equal(JSON.stringify(B.canonical(retry.getSnapshot())),JSON.stringify(B.canonical(beforeRejected)));
    }
    if(plan.firstOwnTurn){
      assert(before.turnNumber<=2&&ids.every(id=>own.deck.some(c=>c.id===id&&E.getReferenceEffectRecord(c).facts.hp<=plan.maxHp)));
      for(const mode of ['late','shared']){const denied=structuredClone(before);if(mode==='late')denied.turnNumber=3;else{denied.players[0].turnLimits.abilityNames||={};denied.players[0].turnLimits.abilityNames[plan.sharedSearchName]=true;}const retry=port(denied);assert.equal(retry.dispatch('you',action).ok,false);}
      assert(resolved.turnLimits.abilityNames[plan.sharedSearchName]);
    }
    if(plan.firstTurnAllowed){
      assert(ids.every(id=>own.deck.some(c=>c.id===id&&E.getReferenceEffectRecord(c).facts.basic&&E.getReferenceEffectRecord(c).name.startsWith('ロケット団の'))));
      const first=structuredClone(before);first.turnNumber=1;first.players[0].turnLimits={};
      const pp=port(first);assert(pp.dispatch('you',action).ok);
      const used=structuredClone(first);used.players[0].turnLimits={supporterUsed:true};
      assert.equal(port(used).dispatch('you',action).ok,false);
    }
    if(plan.origin==='evolve'||plan.origin==='bench'){
      if(plan.origin==='bench'){const source=own.bench.find(c=>c.id===t.sourceId);assert(source&&source.entryWindow===before.referenceActionSequence);}
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const late=port(closed);assert.equal(late.dispatch('you',action).ok,false);assert.equal(JSON.stringify(late.getSnapshot()),JSON.stringify(closed));
    }
    if(plan.requiresTera){
      const tera=c=>E.getReferenceEffectRecord(c).facts.teraBenchProtection===true;
      assert([own.active,...own.bench].some(tera));
      if(!tera(own.active)){
        const absent=JSON.parse(JSON.stringify(before)),side=absent.players[0];
        for(const c of side.bench.filter(tera)){
          side.bench.splice(side.bench.indexOf(c),1);
          const raw=mon=>{const result=JSON.parse(JSON.stringify(mon));if(result.evolutionCards?.length){assert(result.validationBase);Object.assign(result,result.validationBase);}for(const key of ['cardId','damage','energies','energyCards','tools','evolutionCards','statusCondition','statusConditionInfo','enteredTurn','evolvedTurn','entryWindow','referenceEvolutionWindow','validationBase'])delete result[key];return result;};
          side.deck.push(raw(c),...(c.evolutionCards||[]).map(raw),...(c.energyCards||[]),...(c.tools||[]));
        }
        assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(before)));
        const replay=port(absent);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(absent));
      }
    }
    const invalid=own[plan.zone].find(c=>!massTransferCandidate(c,plan));
    if(invalid){const replay=port(before);assert.equal(replay.dispatch("you",{...action,selections:{cards:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==='MASS_ENERGY_COUNT_DISCARD'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0];
    const holders=plan.zone==='self'?[own.active]:plan.zone==='bench'?own.bench:[own.active,...own.bench];
    const physical=plan.zone==='hand'?own.hand.map(c=>({c,holder:null})):holders.flatMap(holder=>holder.energyCards.map(c=>({c,holder})));
    const knownSpecial=new Set(['ROCKET_ENERGY','IGNITION','COLORLESS_MULTI_ENERGY']);
    if(plan.type&&!plan.basic&&physical.some(({c})=>c.isSpecial&&!knownSpecial.has(E.getReferenceEffectRecord(c)?.mainPlan?.mechanic)))
      return {status:'BLOCKED',reason:'SPECIAL_ENERGY_TYPE_UNPROVEN'};
    const pool=physical.filter(({c,holder})=>{
      if(c.kind!=='energy'||plan.basic&&c.isSpecial)return false;
      if(!plan.type)return true;
      if(!c.isSpecial)return c.energyType===plan.type;
      // Rocket energy supplies Psychic/Dark only on an eligible Rocket holder.
      // Ignition and colorless multi-energy cannot meet these typed discards.
      return holder&&E.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='ROCKET_ENERGY'&&E.getReferenceEffectRecord(holder)?.name.startsWith('ロケット団の')&&['超','悪'].includes(plan.type);
    }).map(({c})=>c);
    const chosen=plan.all?pool.map(c=>c.id):action.selections.energy;
    assert(chosen.length>0&&chosen.length<=plan.limit);
    assert(chosen.every(id=>pool.some(c=>c.id===id)));
    const check=(start,end,ids)=>{
      assert(ids.every(id=>end.players[0].discard.some(c=>c.id===id)));
      const events=end.history.slice(start.history.length).map(x=>x.details);
      assert(ids.every(id=>events.some(ev=>ev?.command==='DISCARD'&&ev.cardIds?.includes(id))));
      const penalty=start.players[0].active.energyCards.filter(c=>!ids.includes(c.id)).reduce((sum,c)=>{
        const p=E.getReferenceEffectRecord(c)?.mainPlan;
        return sum+(p?.mechanic==='COLORLESS_MULTI_ENERGY'?p.damagePenalty:0);
      },0);
      const amount=Math.max(0,plan.base+ids.length*plan.unit-penalty);
      if(amount===0)assert(events.some(ev=>ev?.command==='DAMAGE'&&ev.amount===0&&ev.targetInstanceId===start.players[1].active.id));
      else verifyPrintedAttack(start,end,e,amount);
      assert.deepEqual(S.identities(start),S.identities(end));
    };
    check(before,after,chosen);
    // Count physical energy cards, not supplied energy units.
    const special=pool.find(c=>c.isSpecial);
    if(special&&!chosen.includes(special.id)){
      assert(!plan.all);
      const replay=port(before);
      assert(replay.dispatch('you',{...action,selections:{...action.selections,energy:[special.id]}}).ok);
      check(before,replay.getSnapshot(),[special.id]);
    }
    if(plan.basic||plan.type){
      const excluded=physical.map(({c})=>c).find(c=>c.isSpecial&&!pool.some(allowed=>allowed.id===c.id));
      if(excluded){
        assert(!chosen.includes(excluded.id));
        const excludedPlan=E.getReferenceEffectRecord(excluded)?.mainPlan;
        if(excludedPlan?.mechanic==='IGNITION'&&after.turnNumber>before.turnNumber){
          // Ignition is discarded at the end of the turn, independently of the attack selection.
          assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&ev.cardIds?.includes(excluded.id)&&!ev.sourceInstanceId&&!ev.fromZone));
        }else assert(!after.players[0].discard.some(c=>c.id===excluded.id));
        if(!plan.all){
          const invalid=port(before);
          assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,energy:[excluded.id]}}).ok,false);
          assert.deepEqual(B.canonical(JSON.parse(JSON.stringify(invalid.getSnapshot()))),B.canonical(JSON.parse(JSON.stringify(before))));
        }
      }
    }
    if(!plan.all)for(let n=0;n<chosen.length;n++){
      const replay=port(before),ids=chosen.slice(0,n);
      assert(replay.dispatch('you',{...action,selections:{...action.selections,energy:ids}}).ok);
      check(before,replay.getSnapshot(),ids);
    }
  }
  if(e.plan.mechanic==='MASS_HEAL_SCOPE'){
    const plan=e.plan,action=t.action||o.action,[own,other]=before.players;
    const targets=plan.scope==='both'?[own.active,...own.bench,other.active,...other.bench]:plan.scope==='active'?[own.active]:plan.scope==='bench'?own.bench:[own.active,...own.bench].filter(c=>E.getReferenceEffectRecord(c).facts.basic);
    const eligible=targets.filter(c=>c.damage>0&&(!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type))&&(!plan.choice||action.selections.cards.includes(c.id)));
    assert(eligible.length>0);
    for(const mon of eligible){
      const next=after.players.flatMap(p=>[p.active,...p.bench]).find(c=>c?.id===mon.id);
      assert(next);assert.equal(next.damage,plan.amount==='all'?0:Math.max(0,mon.damage-plan.amount));
    }
    if(plan.discardSourceEnergy){
      const source=own.active,remaining=after.players[0].active;
      assert(source.energyCards.length>0);
      assert.equal(remaining.energyCards.length,0);
      assert(source.energyCards.every(c=>after.players[0].discard.some(x=>x.id===c.id)));
      const events=after.history.slice(before.history.length).map(h=>h.details);
      const healIndex=events.findIndex(x=>x?.command==='HEAL'&&!x.reference&&eligible.some(c=>c.id===x.targetInstanceId));
      assert(healIndex>=0);
      for(const c of source.energyCards)assert(events.findIndex(x=>x?.command==='DISCARD'&&!x.reference&&x.cardIds?.includes(c.id))>=0&&events.findIndex(x=>x?.command==='DISCARD'&&!x.reference&&x.cardIds?.includes(c.id))<healIndex);
      const empty=structuredClone(before),side=empty.players[0];
      for(const mon of side.bench)mon.damage=0;
      const trial=port(empty);assert(trial.dispatch('you',{...action,selections:{...action.selections,cards:[]}}).ok);
      const end=trial.getSnapshot();assert.equal(end.players[0].active.energyCards.length,0);
      assert.deepEqual(S.identities(empty),S.identities(end));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
    }
  }
  if(e.plan.mechanic==='MASS_HAND_FLOW'){
    const q=e.plan,[own,other]=before.players;
    const checkDraw=(side,n)=>{const count=Math.min(n,side.deck.length);assert(side.deck.slice(0,count).every(c=>after.players.find(p=>p.id===side.id).hand.some(x=>x.id===c.id)));};
    const checkReset=(side,n)=>{
      const result=after.players.find(p=>p.id===side.id),pool=[...side.hand,...side.deck],history=after.history.slice(before.history.length);
      const returned=history.filter(ev=>ev.player===side.id&&ev.details?.command==='RETURN_TO_DECK'&&!ev.details.reference);
      assert.equal(returned.length,1);
      assert.deepEqual(Array.from(returned[0].details.cardIds).sort(),Array.from(side.hand,c=>c.id).sort());
      const effectDraws=history.filter(ev=>ev.details?.command==='DRAW'&&ev.details.privateTo===side.id&&!ev.details.reference);
      assert.equal(effectDraws.length,1);
      const ids=Array.from(effectDraws[0].details.cardIds),count=Math.min(n,pool.length);
      assert.equal(ids.length,count);assert.equal(new Set(ids).size,count);
      const turnDraws=history.filter(ev=>ev.type==='draw'&&ev.details?.playerId===side.id);
      const startsNextTurn=before.mode==='match'&&after.turnNumber===before.turnNumber+1&&after.turnPlayer===side.id;
      const extra=startsNextTurn&&pool.length>count?1:0;
      assert.equal(turnDraws.length,extra);
      if(extra){assert.equal(turnDraws[0].turnNumber,after.turnNumber);assert.equal(turnDraws[0].details.count,1);assert.equal(turnDraws[0].details.cardIds.length,1);ids.push(turnDraws[0].details.cardIds[0]);}
      assert.equal(new Set(ids).size,ids.length);
      assert.deepEqual(Array.from(result.hand,c=>c.id).sort(),ids.sort());
      assert.equal(result.deck.length,pool.length-count-extra);
      assert.deepEqual(Array.from([...result.hand,...result.deck],c=>c.id).sort(),Array.from(pool,c=>c.id).sort());
    };
    if(q.mode==='resetOpponent')checkReset(other,q.amount);
    if(q.mode==='resetOpponentCount'){
      checkReset(other,other.hand.length);
      const remaining=after.players[1].deck;
      const count=Math.min(other.hand.length,other.deck.length+other.hand.length);
      const expected=other.deck.slice(count);
      assert.deepEqual(Array.from(remaining.slice(0,expected.length),c=>c.id),Array.from(expected,c=>c.id));
    }
    if(q.mode==='resetBothSingleCoin'){
      const history=after.history.slice(before.history.length);
      const flips=history.filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
      assert.equal(flips.length,1);assert.equal(flips[0].player,own.id);
      checkReset({...own,hand:own.hand.filter(c=>c.id!==t.sourceId)},flips[0].details.heads?q.amount:q.tails);
      checkReset(other,flips[0].details.heads?q.opponentHeads:q.opponentTails);
    }
    if(q.mode==='ownPrismCount'){
      const matches=c=>hasPrism(E.getReferenceEffectRecord(c),q.prism),mons=[own.active,...own.bench],count=mons.filter(matches).length,action=t.action||o.action;
      assert(count>=2&&mons.some(c=>!matches(c))&&matches(other.active));
      checkDraw(own,count);assert.equal(after.players[0].hand.length,own.hand.length-1+Math.min(count,own.deck.length));
      assert(after.players[0].discard.some(c=>c.id===t.sourceId));
      const absent=structuredClone(before),side=absent.players[0],keep=[side.active,...side.bench].filter(c=>!matches(c)),removed=[side.active,...side.bench].filter(matches);
      for(const c of removed){
        if(c.evolutionCards?.length)return {status:'BLOCKED',reason:'PRISM_DRAW_NEGATIVE_FIXTURE_EVOLVED'};
        const raw=structuredClone(c);side.deck.push(...(raw.energyCards||[]),...(raw.tools||[]));
        for(const k of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'])delete raw[k];side.deck.push(raw);
      }
      side.active=keep[0];side.bench=keep.slice(1);
      assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(before)));
      const denied=port(absent),start=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),start);
      const short=structuredClone(before),shortSide=short.players[0];shortSide.hand.push(...shortSide.deck.splice(1));
      const replay=port(short),shortStart=replay.getSnapshot();assert(replay.dispatch('you',action).ok);const end=replay.getSnapshot();assert(end.players[0].hand.some(c=>c.id===shortStart.players[0].deck[0].id));assert.equal(end.players[0].deck.length,0);assert.deepEqual(Array.from(S.identities(shortStart)),Array.from(S.identities(end)));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    if(q.mode==='opponentMegaCount'){
      const mega=c=>verifiedMegaRecord(E.getReferenceEffectRecord(c)),mons=[other.active,...other.bench],n=mons.filter(mega).length;
      assert(n>=2&&mons.some(c=>!mega(c)&&E.getReferenceEffectRecord(c).name.endsWith('ex')));
      checkDraw(own,n);assert.equal(after.players[0].hand.length,own.hand.length-1+Math.min(n,own.deck.length));
      const absent=structuredClone(before),side=absent.players[1],keep=[side.active,...side.bench].filter(c=>!mega(c)),removed=[side.active,...side.bench].filter(mega);
      for(const c of removed){
        if(c.evolutionCards?.length)return {status:'BLOCKED',reason:'MEGA_COUNT_NEGATIVE_FIXTURE_EVOLVED'};
        const raw=structuredClone(c);
        side.deck.push(...(raw.energyCards||[]),...(raw.tools||[]));
        for(const k of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'])delete raw[k];side.deck.push(raw);
      }
      side.active=keep[0];side.bench=keep.slice(1);
      assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(before)));
      const replay=port(absent);assert.equal(replay.dispatch('you',t.action||o.action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(absent));
    }
    if(q.mode==='optionalDiscardLimit'){
      const action=t.action||o.action,hand=own.hand.filter(c=>c.id!==t.sourceId);
      for(const discard of [[],hand.slice(0,1).map(c=>c.id),hand.map(c=>c.id)]){
        const replay=port(before);assert(replay.dispatch('you',{...action,selections:{discard}}).ok);const end=replay.getSnapshot(),next=end.players[0];
        const count=Math.min(own.deck.length,Math.max(0,q.amount-(hand.length-discard.length)));
        assert.equal(next.hand.length,hand.length-discard.length+count);assert(discard.every(id=>next.discard.some(c=>c.id===id)));assert(own.deck.slice(0,count).every(c=>next.hand.some(x=>x.id===c.id)));
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      }
    }
    if(q.mode==='bothDraw'){checkDraw(own,q.amount);checkDraw(other,q.amount);}
    if(q.mode==='resetOwnMatch')checkReset(own,other.hand.length);
    if(q.mode==='revealCount'){assert(other.hand.some(c=>c.kind==='pokemon'));checkDraw(own,other.hand.filter(c=>c.kind==='pokemon').length);assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.privateTo===own.id));}
    if(q.mode==='rocketLimit'){
      const limit=[own.active,...own.bench].every(c=>E.getReferenceEffectRecord(c).name.startsWith('ロケット団の'))?q.bonus:q.amount;
      const hand=own.hand.filter(c=>c.id!==t.sourceId);checkDraw(own,Math.max(0,limit-hand.length));
      const rocket=c=>E.getReferenceEffectRecord(c).name.startsWith('ロケット団の');
      assert([own.active,...own.bench].every(rocket));assert.equal(limit,q.bonus);
      assert.equal(after.players[0].hand.length,hand.length+Math.min(own.deck.length,Math.max(0,q.bonus-hand.length)));
      const mixed=JSON.parse(JSON.stringify(before)),side=mixed.players[0];
      if(side.bench.length>=5)return {status:'BLOCKED',reason:'NO_ROCKET_DRAW_BENCH_SPACE'};
      const i=side.deck.findIndex(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.basic&&!rocket(c));
      if(i<0)return {status:'BLOCKED',reason:'NO_ROCKET_DRAW_MIXED_TEAM_FIXTURE'};
      const c=side.deck.splice(i,1)[0];side.bench.push({...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[],tools:[]});
      const p=port(mixed),action=t.action||o.action;
      assert(p.dispatch('you',action).ok);
      const next=p.getSnapshot(),count=Math.min(side.deck.length,Math.max(0,q.amount-(side.hand.length-1)));
      assert(side.deck.slice(0,count).every(c=>next.players[0].hand.some(x=>x.id===c.id)));
      assert.equal(next.players[0].hand.length,side.hand.length-1+count);
      assert.deepEqual(Array.from(S.identities(mixed)),Array.from(S.identities(next)));
    }
    if(q.mode==='resetBothCoin'){
      const flips=after.history.slice(before.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
      assert.equal(flips.length,2);assert.deepEqual(Array.from(flips,ev=>ev.player),[own.id,other.id]);
      checkReset({...own,hand:own.hand.filter(c=>c.id!==t.sourceId)},flips[0].details.heads?q.amount:q.tails);
      checkReset(other,flips[1].details.heads?q.amount:q.tails);
    }
  }
  if(e.plan.mechanic==='HEAL_ACTIVE_DAMAGE'&&e.plan.discardName){
    const q=e.plan,own=before.players[0],n=own.discard.filter(c=>E.getReferenceEffectRecord(c)?.name===q.discardName).length;
    assert(n>=2);assert.equal(after.players[0].active.damage,Math.max(0,own.active.damage-q.amount-n*q.discardUnit));
    const clean=structuredClone(before),side=clean.players[0],moved=side.discard.filter(c=>E.getReferenceEffectRecord(c)?.name===q.discardName);side.discard=side.discard.filter(c=>!moved.includes(c));side.deck.push(...moved);
    const replay=port(clean);assert(replay.dispatch('you',t.action||o.action).ok);assert.equal(replay.getSnapshot().players[0].active.damage,Math.max(0,side.active.damage-q.amount));
  }
  if(e.plan.mechanic==='HEAL_ACTIVE_DAMAGE'&&(e.plan.team||e.plan.minimumEnergy||e.plan.tailsAmount!==undefined)){
    const q=e.plan,action=t.action||o.action,own=before.players[0],resolved=after.players[0];
    const check=(start,next)=>{
      const active=start.players[0].active;
      const flips=next.history.slice(start.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
      const amount=q.tailsAmount!==undefined?(flips[0]?.details.heads?q.amount:q.tailsAmount):q.team&&E.getReferenceEffectRecord(active).name.startsWith(q.team+'の')?q.teamAmount:q.amount;
      assert.equal(flips.length,q.tailsAmount!==undefined?1:0);
      assert.equal(next.players[0].active.damage,Math.max(0,active.damage-amount));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(next)));
    };
    check(before,after);
    if(q.tailsAmount!==undefined){
      const faces=new Set();
      for(const seed of [0,682]){
        const start={...before,referenceRngState:seed},replay=port(start);assert(replay.dispatch('you',action).ok);
        const next=replay.getSnapshot();check(start,next);
        faces.add(next.history.slice(start.history.length).find(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean').details.heads);
      }
      assert.equal(faces.size,2);
    }
    if(q.minimumEnergy){
      const start=JSON.parse(JSON.stringify(before)),side=start.players[0];
      side.deck.push(...side.active.energyCards.splice(0));
      side.active.energies=[];
      const replay=port(start);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(start));
    }
  }
  if(e.plan.mechanic==='MASS_HEAL_OWN'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],resolved=after.players[0];
    if(plan.requiresMegaType){
      const without=structuredClone(before),side=without.players[0];
      const holders=side.bench.filter(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(plan.requiresMegaType));
      assert(holders.length);
      for(const c of holders)moveMegaFixtureToHand(side,c);
      assert.deepEqual(Array.from(S.identities(without)),Array.from(S.identities(before)));
      const denied=port(without),rejected=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);
      assert.deepEqual(denied.getSnapshot(),rejected);
    }
    if(plan.requiresAttachedType){
      const noEnergy=structuredClone(before),side=noEnergy.players[0],source=[side.active,...side.bench].find(c=>c.id===t.sourceId);
      side.deck.push(...source.energyCards.splice(0));source.energies=[];
      const denied=port(noEnergy);assert.equal(denied.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(B.canonical(denied.getSnapshot())),JSON.stringify(B.canonical(noEnergy)));
    }
    if(plan.origin==='evolve'){
      const source=[own.active,...own.bench].find(c=>c.id===t.sourceId);assert(source?.evolutionCards?.length&&source.referenceEvolutionWindow===before.referenceActionSequence);
      const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
      const denied=port(closed);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(closed));
    }
    const targets=(plan.target==='active'?[own.active]:[own.active,...own.bench]).filter(c=>(!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type))&&(!plan.evolvedOnly||E.getReferenceEffectRecord(c).facts.stage>0)&&(plan.target!=='choice'||action.selections.cards.includes(c.id))&&c.damage>0);
    assert(targets.length>0);
    for(const mon of targets){const next=[resolved.active,...resolved.bench].find(c=>c.id===mon.id);assert(next);assert.equal(next.damage,plan.amount==='all'?0:Math.max(0,mon.damage-plan.amount));}
    if(plan.discardHealedEnergy){
      const targetsIds=new Set(targets.map(c=>c.id)),expected=targets.flatMap(c=>c.energyCards.map(x=>x.id));
      assert(expected.length>0);
      const eligible=c=>(!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type))&&(!plan.evolvedOnly||E.getReferenceEffectRecord(c).facts.stage>0)&&(plan.target!=='active'||c.id===own.active.id);
      for(const mon of [own.active,...own.bench]){
        const next=[resolved.active,...resolved.bench].find(c=>c.id===mon.id);
        if(targetsIds.has(mon.id)){assert.equal(next.energyCards.length,0);assert(mon.energyCards.every(c=>resolved.discard.some(x=>x.id===c.id)));}
        else{assert.equal(next.damage,mon.damage);assert.deepEqual(next.energyCards,mon.energyCards);}
        assert.deepEqual(next.tools,mon.tools);
      }
      assert.deepEqual(Array.from(resolved.discard,c=>c.id).sort(),[...Array.from(own.discard,c=>c.id),...expected].sort());
      const events=effectEvents.filter(ev=>ev?.command==='HEAL'||ev?.command==='DISCARD');
      assert(events.findIndex(ev=>ev.command==='DISCARD')>=targets.length);
      assert.deepEqual(S.identities(before),S.identities(after));
      const clean=JSON.parse(JSON.stringify(before)),side=clean.players[0];for(const mon of [side.active,...side.bench])if(eligible(mon))mon.damage=0;
      const denied=port(clean),snapshot=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);assert.deepEqual(denied.getSnapshot(),snapshot);
      assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
    }
  }
  if(e.plan.mechanic==='MASS_PRIZE_DRAW'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],resolved=after.players[0];
    const n=Math.min(own.deck.length,plan.amount+(before.players[1].prizes<=plan.threshold?plan.extra:0));
    assert(own.deck.slice(0,n).every(c=>resolved.hand.some(x=>x.id===c.id)));
    assert.equal(resolved.hand.length,own.hand.length+n-(action.type==='play_item'||action.type==='play_supporter'?1:0));
  }
  if(e.plan.mechanic==='ABILITY_EVOLVE_OR_KO_MILL'){
    const action=t.action||o.action,other=before.players[1],source=before.players[0].active;
    assert(source.referenceEvolutionWindow===before.referenceActionSequence&&source.evolutionCards?.length);
    assert.deepEqual(after.players[1].deck.map(c=>c.id),other.deck.slice(e.plan.amount).map(c=>c.id));
    assert(other.deck.slice(0,e.plan.amount).every(c=>after.players[1].discard.some(d=>d.id===c.id)));
    const closed=structuredClone(before);closed.referenceActionSequence++;
    assert.equal(port(closed).dispatch('you',action).ok,false);
    const r=records.get(String(E.getReferenceEffectRecord(source).officialCardId));
    const ko=prepare(r,{...e,plan:{mechanic:'PASSIVE_ACTIVE_HIT_RETALIATION',mode:'knockout',counterCount:1}},'ability');
    if(ko.blocked)return {status:'BLOCKED',reason:'KO_MILL_'+ko.blocked};
    const initial=ko.port.getSnapshot();
    const hit=ko.port.getPokemonActions('you',initial.players[0].active.id).find(x=>x.kind==='attack'&&(x.ok??x.enabled)&&x.action?.attackIndex===ko.trigger.effectIndex);
    if(!hit)return {status:'BLOCKED',reason:'NO_KO_MILL_ATTACK_ACTION'};
    for(const decision of ['use','skip']){
      const q=port(initial);assert(q.dispatch('you',hit.action).ok);
      const pending=q.getSnapshot(),choice=pending.pendingReferenceChoice;
      assert(choice?.kind==='ABILITY_KO_MILL'&&choice.effectId===e.effectId);
      assert(q.restoreSession(q.getResumeSnapshot()).ok);
      assert(q.dispatch('ai',{type:'resolve_reference_choice',millDecision:decision}).ok);
      const resolved=q.getSnapshot(),expected=initial.players[0].deck.slice(0,e.plan.amount).map(c=>c.id);
      assert(expected.every(id=>resolved.players[0].discard.some(c=>c.id===id))===(decision==='use'));
      assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(resolved)));
    }
  }
  if(e.plan.mechanic==='ABILITY_EVOLVE_MULTI_COUNTERS'){
    const plan=e.plan,action=t.action||o.action,source=before.players[0].active,targets=[before.players[1].active,...before.players[1].bench];
    assert(source.evolutionCards?.length&&source.referenceEvolutionWindow===before.referenceActionSequence);
    const selected=action.selections.target;
    assert.equal(selected.length,Math.min(plan.count,targets.length));assert.equal(new Set(selected).size,selected.length);
    assert(selected.every(id=>effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===id&&ev.counterCount===plan.amount)));
    const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
    const denied=port(closed);assert.equal(denied.dispatch('you',action).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(closed));
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{target:[selected[0],selected[0]]}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='ATTACK_OPTIONAL_RETURN_POKEMON'){
    const action=t.action||o.action,source=before.players[0].active;
    for(const mode of ['stay','return']){
      const replay=port(before);assert(replay.dispatch('you',{...action,selections:{mode:[mode]}}).ok);
      const end=replay.getSnapshot(),side=end.players[0],events=end.history.slice(before.history.length).map(x=>x.details);
      verifyPrintedAttack(before,end,e,Number(e.damage));
      if(mode==='return'){
        const stack=[source,...(source.evolutionCards||[])].map(c=>c.id);
        const attached=[...(source.energyCards||[]),...(source.tools||[])].map(c=>c.id);
        assert(stack.every(id=>side.hand.some(c=>c.id===id)));assert(attached.length>0&&attached.every(id=>side.discard.some(c=>c.id===id)&&!side.hand.some(c=>c.id===id)));
        assert(events.some(ev=>ev?.command==='RETURN_TO_HAND'&&stack.every(id=>ev.cardIds.includes(id))));
        assert(events.some(ev=>ev?.command==='DISCARD'&&attached.every(id=>ev.cardIds.includes(id))));
      }else assert(side.active?.id===source.id&&source.energyCards.every(c=>side.active.energyCards.some(x=>x.id===c.id)));
      assert.deepEqual(Array.from(S.identities(end)),Array.from(S.identities(before)));
    }
  }
  if(e.plan.mechanic==='MASS_HAND_ACQUISITION'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],resolved=after.players[0],selection=action.selections||{};
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    const count=Math.min(plan.benchLimitSearch?own.bench.length:plan.amount,own.deck.length),expected=plan.mode==='bottom'?own.deck.slice(-count).reverse().map(c=>c.id):plan.mode==='draw'?own.deck.slice(0,count).map(c=>c.id):selection.cards;
    assert(expected.length>0);
    assert(expected.every(id=>resolved.hand.some(c=>c.id===id)));
    assert.equal(resolved.hand.length,own.hand.length+expected.length);
    if(plan.mode==='bottom')assert.deepEqual(resolved.deck.map(c=>c.id),own.deck.slice(0,-count).map(c=>c.id));
    if(plan.mode==='search'){
      assert(effectEvents.some(x=>x?.command==='SHUFFLE_DECK'&&!x.reference));
      assert(!effectEvents.some(x=>x?.command==='REVEAL'&&!x.reference));
    }
    if(plan.benchLimitSearch){
      assert(expected.length<=count);
      for(const n of [0, count]){
        const picked=own.deck.slice(0,n).map(c=>c.id),trial=port(before);
        assert(trial.dispatch('you',{...action,selections:{cards:picked}}).ok);
        const end=trial.getSnapshot();assert.equal(end.players[0].hand.length,own.hand.length+n);
        assert(picked.every(id=>end.players[0].hand.some(c=>c.id===id)));
        assert(end.history.slice(before.history.length).some(h=>h.details?.command==='SHUFFLE_DECK'&&!h.details.reference));
        assert.deepEqual(S.identities(before),S.identities(end));assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
      }
      if(own.deck.length>count){const bad=port(before);assert.equal(bad.dispatch('you',{...action,selections:{cards:own.deck.slice(0,count+1).map(c=>c.id)}}).ok,false);assert.deepEqual(bad.getSnapshot(),before);}
    }else if(plan.mode!=='bottom'){
      assert.deepEqual(Array.from(selection.acquire),['do']);
      const skip=port(before);assert(skip.dispatch('you',{...action,selections:{acquire:['skip'],cards:[]}}).ok);
      assert.deepEqual(skip.getSnapshot().players[0].hand,own.hand);
      assert.deepEqual(skip.getSnapshot().players[0].deck,own.deck);
      if(plan.mode==='search'){
        const bad=port(before);assert.equal(bad.dispatch('you',{...action,selections:{acquire:['skip'],cards:[own.deck[0].id]}}).ok,false);
        assert.deepEqual(bad.getSnapshot(),before);
      }
    }
  }
  if(e.plan.mechanic==='MASS_COUNTER_GRAMMAR'){
    const plan=e.plan,action=t.action||o.action,other=before.players[1],own=before.players[0];
    const targets=plan.scope==='active'?[other.active]:plan.scope==='bench'?other.bench:plan.scope==='choice'?[other.active,...other.bench].filter(c=>action.selections.target.includes(c.id)):[other.active,...other.bench];
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    let positive=0;
    for(const c of targets){
      const hit=effectEvents.find(x=>x?.command==='DAMAGE'&&x.targetInstanceId===c.id&&!x.reference)?.amount||0;
      const expected=plan.mode==='remaining'?Math.max(0,(c.hp-c.damage-hit-plan.remaining)/10):plan.mode==='allocation'?(action.selections.allocation[c.id]||0):plan.mode==='hand'?own.hand.length*plan.unit:plan.mode==='multiply'?(c.damage+hit)/10*plan.unit:plan.amount;
      const moves=effectEvents.filter(x=>x?.command==='PLACE_DAMAGE_COUNTERS'&&x.targetInstanceId===c.id&&!x.reference);
      assert.equal(moves.reduce((n,x)=>n+x.counterCount,0),expected);positive+=expected;
    }
    if(!positive)return {status:'BLOCKED',reason:'NO_POSITIVE_COUNTER_GRAMMAR_PROOF'};
    if(plan.mode==='allocation'){
      assert.equal(Object.values(action.selections.allocation).reduce((a,b)=>a+b,0),plan.amount);
      const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{allocation:{[other.active.id]:plan.amount+1}}}).ok,false);
      assert.deepEqual(invalid.getSnapshot(),before);
    }
    if(plan.mode==='remaining'&&plan.scope==='active'&&other.active.hp>plan.remaining&&Number(e.damage||0)===0){
      const lower=JSON.parse(JSON.stringify(before));lower.players[1].active.damage=other.active.hp-plan.remaining+10;
      if(lower.players[1].active.damage<other.active.hp){
        const replay=port(lower);assert(replay.dispatch('you',action).ok);
        assert(!replay.getSnapshot().history.slice(lower.history.length).some(x=>x.details?.command==='PLACE_DAMAGE_COUNTERS'&&!x.details.reference));
      }
    }
  }
  if(e.plan.mechanic==='MASS_PLACE_COUNTERS'){
    const plan=e.plan,action=t.action||o.action,other=before.players[1];
    const own=before.players[0],all=[own.active,...own.bench,other.active,...other.bench];
    const ids=plan.target==='all'?[other.active,...other.bench].map(c=>c.id):plan.target==='active'?[other.active.id]:plan.target==='damagedOpponent'?[other.active,...other.bench].filter(c=>c.damage>0).map(c=>c.id):plan.target==='bothAbility'?all.filter(c=>E.getReferenceEffectRecord(c).abilities.length>0).map(c=>c.id):action.selections.target;
    if(!ids.length)return {status:'BLOCKED',reason:'NO_SCOPED_COUNTER_POSITIVE_FIXTURE'};
    if(plan.discardSourceEnergy){
      const paid=Array.from(own.active.energyCards,c=>c.id);
      assert(paid.length>0);
      assert.equal(after.players[0].active.energyCards.length,0);
      assert(paid.every(id=>after.players[0].discard.some(c=>c.id===id)));
      const placed=effectEvents.findIndex(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===ids[0]&&ev.counterCount===plan.amount);
      assert(placed>=0);
      const discarded=effectEvents.slice(0,placed).filter(ev=>ev?.command==='DISCARD'&&ev.sourceInstanceId===own.active.id).flatMap(ev=>ev.cardIds);
      assert.deepEqual(Array.from(discarded),paid);
    }
    if(plan.selfKnockout){
      const holder=[own.active,...own.bench].find(c=>c.id===t.sourceId);
      assert(holder&&holder.damage<holder.hp);
      const markIndex=effectEvents.findIndex(ev=>ev?.command==='ADD_STATE'&&ev.targetInstanceId===holder.id&&ev.directKnockout);
      const counterIndex=effectEvents.findIndex(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===ids[0]&&ev.counterCount===plan.amount&&!ev.prevented);
      assert(markIndex>=0&&counterIndex>markIndex);
      const changes=after.history.slice(before.history.length);
      assert(changes.some(ev=>ev.type==='knockout'&&ev.details?.targetPlayerId===own.id&&ev.details.cardId===holder.id));
      assert(!effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===holder.id));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      const invalid=port(before);
      assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,target:[holder.id]}}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
      for(const last of [false,true]){
        const state=structuredClone(before),[us,them]=state.players;
        if(us.active.id!==holder.id){
          const pos=us.bench.findIndex(c=>c.id===holder.id);
          [us.active,us.bench[pos]]=[us.bench[pos],us.active];
        }
        if(!us.bench.length||!them.bench.length)return {status:'BLOCKED',reason:'NO_SIMULTANEOUS_KNOCKOUT_BENCHES'};
        them.active.damage=Math.max(0,them.active.hp-plan.amount*10);
        if(last)for(const side of state.players){
          side.hand.push(...side.prizeCards.splice(1));side.prizes=1;
          if(side.prizeSlots)side.prizeSlots=side.prizeCards.map(c=>c.id);
        }
        const duel=port(state),targetId=them.active.id;
        assert(duel.dispatch('you',{...action,selections:{...action.selections,target:[targetId]}}).ok);
        let end=duel.getSnapshot();
        assert(end.players.every(side=>!side.active));
        assert(end.pendingPrizeSelection?.playerId==='you');
        assert(duel.restoreSession(duel.getResumeSnapshot()).ok);
        const slots=end.players[0].prizeSlots.flatMap((id,i)=>id?[i]:[]).slice(0,end.pendingPrizeSelection.count);
        const prizes=duel.dispatch('you',{type:'take_prizes',slots});assert(prizes.ok,JSON.stringify(prizes));
        end=duel.getSnapshot();
        if(last){assert.equal(end.status,'finished');assert.equal(end.winner,null);}
        else{
          for(const actor of ['ai','you']){
            const side=end.players.find(x=>x.id===actor);
            if(side.active)continue;
            assert.equal(end.pendingReferenceChoice?.playerId,actor);
            assert(duel.restoreSession(duel.getResumeSnapshot()).ok);
            assert(duel.dispatch(actor,{type:'resolve_reference_choice',benchInstanceId:side.bench[0].id}).ok);
            end=duel.getSnapshot();
          }
          assert(end.players.every(side=>side.active));assert.equal(end.status,'active');
        }
        assert.deepEqual(Array.from(S.identities(state)),Array.from(S.identities(end)));
      }
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
    }
    if(plan.predicate==='discardAbilityThreshold'){
      const eligible=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.abilities.some(a=>a.name===plan.name);
      if(own.discard.filter(eligible).length<plan.threshold)return {status:'BLOCKED',reason:'NO_DISCARD_ABILITY_THRESHOLD_RESOURCE'};
      if(!other.bench.length)return {status:'BLOCKED',reason:'NO_COUNTER_BENCH_FIXTURE'};
      const start=JSON.parse(JSON.stringify(before)),side=start.players[0];
      while(side.discard.filter(eligible).length>=plan.threshold)side.deck.push(side.discard.splice(side.discard.findIndex(eligible),1)[0]);
      assert.equal(side.discard.filter(eligible).length,plan.threshold-1);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(start)));
      const replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot();
      assert(!end.history.slice(start.history.length).some(ev=>ev.details?.command==='PLACE_DAMAGE_COUNTERS'&&!ev.details.reference));
      for(const mon of [other.active,...other.bench]){
        const result=[end.players[1].active,...end.players[1].bench].find(c=>c?.id===mon.id);
        assert(result&&result.damage===mon.damage);
      }
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    }
    if(plan.predicate==='opponentActiveStatus'){
      assert.equal(other.active.statusCondition,'CONFUSED');
      assert.equal(ids.length,1);
      if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
      const clean=structuredClone(before),defender=clean.players[1].active;
      defender.statusCondition=null;delete defender.statusConditionInfo;delete defender.referenceExtraStatuses;delete defender.referencePoisonCounters;
      const noStatus=port(clean),empty={...action,selections:{...action.selections,target:[]}};
      assert(noStatus.dispatch('you',empty).ok);
      const end=noStatus.getSnapshot();
      if(Number(e.damage)>0)verifyPrintedAttack(clean,end,e,Number(e.damage));
      assert(!end.history.slice(clean.history.length).some(ev=>ev.details?.command==='PLACE_DAMAGE_COUNTERS'&&!ev.details.reference));
      for(const mon of clean.players[1].bench){
        const result=end.players[1].bench.find(c=>c.id===mon.id);assert(result&&result.damage===mon.damage);
      }
      assert.deepEqual(Array.from(S.identities(clean)),Array.from(S.identities(end)));
      for(const [state,selection] of [[clean,ids],[before,[]],[before,[other.active.id]],[before,[own.active.id]],[before,[ids[0],ids[0]]]]){
        const invalid=port(state);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,target:selection}}).ok,false);
        assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(state));
      }
      const saved=port(before);assert(saved.dispatch('you',action).ok);
      const result=saved.getSnapshot();assert(saved.restoreSession(saved.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(saved.getSnapshot()),JSON.stringify(result));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    }
    if(plan.target==='benchChoice')assert(ids.every(id=>other.bench.some(c=>c.id===id)));
    assert.deepEqual(Array.from(effectEvents.filter(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.counterCount===plan.amount&&!ev.reference),ev=>ev.targetInstanceId).sort(),Array.from(ids).sort());
    if(plan.target==='damagedOpponent'||plan.target==='bothAbility'){
      const universe=plan.target==='damagedOpponent'?[other.active,...other.bench]:all;
      if(!universe.some(c=>!ids.includes(c.id)))return {status:'BLOCKED',reason:'NO_SCOPED_COUNTER_NEGATIVE_FIXTURE'};
    }
  }
  if(e.plan.mechanic==='ABILITY_HAND_COST_EFFECT'){
    const plan=e.plan,action=t.action||o.action,paid=action.selections.discard[0];
    assert(before.players[0].hand.some(c=>c.id===paid));assert(after.players[0].discard.some(c=>c.id===paid));
    if(plan.mode==='switch')assert.equal(after.players[1].active.id,action.selections.target[0]);else assert.equal(after.players[1].active.statusCondition,'BURNED');
    const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,discard:[]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
  }
  if(e.plan.mechanic==='ABILITY_TYPED_COST_COUNTER'){
    const own=before.players[0],other=before.players[1],action=t.action||o.action,energy=action.selections.discard[0],target=action.selections.target[0];
    assert.equal(own.active.id,t.sourceId);
    assert(own.hand.some(c=>c.id===energy&&c.kind==='energy'&&!c.isSpecial&&c.energyType===e.plan.type));
    assert(after.players[0].discard.some(c=>c.id===energy));
    assert([other.active,...other.bench].some(c=>c.id===target));
    assert(effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===target&&ev.counterCount===e.plan.amount));
    const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,discard:[]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    const invalid=own.hand.find(c=>c.kind!=='energy'||c.isSpecial||c.energyType!==e.plan.type);
    if(invalid){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,discard:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==='ATTACK_OPTIONAL_RECOIL_BONUS'){
    const plan=e.plan,action=t.action||o.action;
    assert.deepEqual(Array.from(action.selections.recoilBonus),['accept-recoil']);
    verifyPrintedAttack(before,after,e,plan.base+plan.bonus);
    const holder=before.players[0].active;
    const stack=[holder,...holder.energyCards,...(holder.tools||[]),...(holder.evolutionCards||[])].map(c=>c.id);
    if(plan.consequence==='lock'){
      assert.equal(after.players[0].active.referenceCannotAttackTurn,before.turnNumber+2);
    }else if(plan.consequence==='return'){
      assert(stack.every(id=>after.players[0].deck.some(c=>c.id===id)));
      assert(effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference));
      assert(!after.players[0].active||after.players[0].active.id!==holder.id);
    }else assert(effectEvents.some(event=>event?.command==='DAMAGE'&&event.targetInstanceId===holder.id&&event.amount===plan.recoil));
    const replay=port(before);
    assert(replay.dispatch('you',{...action,selections:{recoilBonus:[]}}).ok);
    verifyPrintedAttack(before,replay.getSnapshot(),e,plan.base);
    assert(!replay.getSnapshot().history.slice(before.history.length).some(event=>event.details?.command==='DAMAGE'&&event.details.targetInstanceId===before.players[0].active.id));
    if(plan.consequence){
      assert.equal(replay.getSnapshot().players[0].active.id,holder.id);
      assert.equal(replay.getSnapshot().players[0].active.referenceCannotAttackTurn,holder.referenceCannotAttackTurn);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
    }
    const invalid=port(before);
    assert.equal(invalid.dispatch('you',{...action,selections:{recoilBonus:['other']}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }

  if(e.plan.mechanic==='ATTACK_ZONE_DISCARD_DAMAGE'){
    const q=e.plan,action=t.action||o.action,own=before.players[0],eligible=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===q.type;
    const prove=(start,selection,expectedIds,amount,failed=false)=>{
      const replay=port(start);assert(replay.dispatch('you',{...action,selections:selection}).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length),actual=events.filter(h=>h.details?.command==='DISCARD'&&!h.details.reference&&h.details.fromZone===(q.mode==='optionalDeckTop'?'deck':'hand')).flatMap(h=>Array.from(h.details.cardIds||[]));
      assert.deepEqual(Array.from(actual),Array.from(expectedIds),'ZONE_DISCARD_PHYSICAL_IDS');
      assert(expectedIds.every(ident=>end.players[0].discard.some(c=>c.id===ident)));
      if(q.knockout)assert.equal(end.players[1].discard.some(c=>c.id===start.players[1].active.id),!failed);
      assert.equal(events.some(h=>h.details?.command==='ATTACK_FAILED'&&h.details.effectId===e.effectId),failed);
      if(amount>0)verifyPrintedAttack(start,end,e,amount);
      else assert(!events.some(h=>h.details?.command==='DAMAGE'&&h.details.amount>0));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    };
    if(q.mode==='optionalEnergyTarget'){
      const hand=own.hand.filter(c=>c.kind==='energy'),bench=before.players[1].bench[0];
      assert(hand.length>=q.limit&&bench);
      for(const n of [0,1,q.limit]){
        const picks=hand.slice(0,n).map(c=>c.id),replay=port(before);
        assert(replay.dispatch('you',{...action,selections:{discardHand:picks,damageTarget:[bench.id]}}).ok);
        const result=replay.getSnapshot(),events=result.history.slice(before.history.length);
        assert(picks.every(id=>result.players[0].discard.some(c=>c.id===id)));
        assert.equal(events.some(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===bench.id&&h.details.amount===n*q.unit),n>0);
        assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(result)));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      }
      const illegal=port(before);
      assert.equal(illegal.dispatch('you',{...action,selections:{discardHand:[own.active.id],damageTarget:[bench.id]}}).ok,false);
      assert.deepEqual(illegal.getSnapshot(),before);
    }else if(q.mode==='requiredBasicHand'){
      const chosen=Array.from(own.hand.filter(eligible).slice(0,q.count),c=>c.id);
      assert.equal(chosen.length,q.count);prove(before,{discardHand:chosen},chosen,q.base);
      const short=JSON.parse(JSON.stringify(before)),side=short.players[0];
      const excess=side.hand.filter(eligible).slice(q.count-1);
      for(const c of excess)side.deck.push(side.hand.splice(side.hand.indexOf(c),1)[0]);
      prove(short,{discardHand:[]},[],0,true);
      const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{discardHand:[...chosen.slice(1),before.players[1].active.id]}}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }else if(q.mode==='optionalEnergyBonus'){
      const pool=own.hand.filter(c=>c.kind==='energy');
      assert(pool.length>=q.limit,'NO_OPTIONAL_ENERGY_BONUS_BOUNDARY');
      for(let n=0;n<=q.limit;n++){
        const chosen=pool.slice(0,n).map(c=>c.id);
        prove(before,{discardHand:chosen},chosen,q.base+n*q.unit);
      }
      const empty=structuredClone(before),side=empty.players[0];
      for(const c of [...side.hand])if(c.kind==='energy'){side.hand.splice(side.hand.indexOf(c),1);side.deck.push(c);}
      prove(empty,{discardHand:[]},[],q.base);
      const nonEnergy=own.hand.find(c=>c.kind!=='energy')||own.active;
      for(const chosen of [[nonEnergy.id],[pool[0].id,pool[0].id],pool.slice(0,q.limit).map(c=>c.id).concat(pool[0].id)]){
        const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{discardHand:chosen}}).ok,false);
        assert.deepEqual(denied.getSnapshot(),before);
      }
      const special=pool.find(c=>c.isSpecial);
      if(special)prove(before,{discardHand:[special.id]},[special.id],q.base+q.unit);
    }else if(q.mode==='optionalNamedSupporterDamage'){
      const pool=own.hand.filter(c=>{const r=E.getReferenceEffectRecord(c);return r?.category==='supporter'&&r.name.includes(q.nameContains);});
      assert(pool.length>=2);for(const n of new Set([0,1,pool.length])){const chosen=pool.slice(0,n).map(c=>c.id);prove(before,{discardHand:chosen},chosen,n*q.unit);}
      const excluded=own.hand.find(c=>!pool.includes(c))||own.active;
      for(const chosen of [[excluded.id],[pool[0].id,pool[0].id]]){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{discardHand:chosen}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
    }else if(q.mode==='optionalAllHand'){
      prove(before,{discardAll:['discard-all']},Array.from(own.hand,c=>c.id),q.base+q.bonus);
      prove(before,{discardAll:[]},[],q.base);
      const empty=JSON.parse(JSON.stringify(before));empty.players[0].deck.push(...empty.players[0].hand.splice(0));prove(empty,{discardAll:[]},[],q.base);
    }else if(q.mode==='anyHand'){
      for(const n of new Set([0,1,own.hand.length])){const chosen=Array.from(own.hand.slice(0,n),c=>c.id);prove(before,{discardHand:chosen},chosen,0);}
    }else if(q.mode==='optionalDeckTop'){
      for(const n of new Set([0,1,q.limit]))prove(before,{discardCount:n?['mill-'+n]:[]},Array.from(own.deck.slice(0,n),c=>c.id),q.base+n*q.unit);
      const short=JSON.parse(JSON.stringify(before)),side=short.players[0];side.hand.push(...side.deck.splice(1));prove(short,{discardCount:['mill-1']},[side.deck[0].id],q.base+q.unit);
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{discardCount:['mill-'+(q.limit+1)]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='ATTACK_GUARDED_DAMAGE'){
    const plan=e.plan,action=t.action||o.action,missing=JSON.parse(JSON.stringify(before)),[own,other]=missing.players;
    const removeFromHand=side=>{if(side.hand.length)side.deck.unshift(side.hand.pop());else side.hand.push(side.deck.shift());};
    switch(plan.predicate){
      case 'opponentEx':{
        if(!E.getReferenceEffectRecord(other.active).name.endsWith('ex'))return {status:'BLOCKED',reason:'NO_OPPONENT_EX_GUARD_FIXTURE'};
        const i=other.bench.findIndex(c=>!E.getReferenceEffectRecord(c).name.endsWith('ex'));
        if(i<0)return {status:'BLOCKED',reason:'NO_OPPONENT_NON_EX_GUARD_FIXTURE'};
        [other.active,other.bench[i]]=[other.bench[i],other.active];break;
      }
      case 'ownBenchedNames':{
        const i=own.bench.findIndex(c=>E.getReferenceEffectRecord(c).name===plan.names[0]);
        if(i<0||!plan.names.every(name=>own.bench.some(c=>E.getReferenceEffectRecord(c).name===name)))return {status:'BLOCKED',reason:'NO_NAMED_GUARD_BENCH_FIXTURE'};
        own.deck.push(own.bench.splice(i,1)[0]);break;
      }
      case 'opponentDamaged':other.active.damage=0;break;
      case 'opponentStatus':other.active.statusCondition=null;break;
      case 'opponentPrizeCounts':
        if(!plan.prizes.includes(other.prizes))return {status:'BLOCKED',reason:'NO_GUARD_PRIZE_COUNT_FIXTURE'};
        while(plan.prizes.includes(other.prizes)&&other.prizes<6){other.prizeCards.push(other.hand.pop());other.prizes++;}
        if(plan.prizes.includes(other.prizes))return {status:'BLOCKED',reason:'NO_NEGATIVE_PRIZE_COUNT_FIXTURE'};
        break;
      case 'ownHandCount':case 'handCountsEqual':removeFromHand(own);break;
      case 'stadium':own.deck.push(missing.stadium);missing.stadium=null;missing.stadiumOwner=null;break;
      case 'ownAttachedNamedEnergy':{
        const index=own.active.energyCards.findIndex(c=>E.getReferenceEffectRecord(c)?.name===plan.energyName);
        if(index<0)return {status:'BLOCKED',reason:'NO_ATTACHED_NAMED_GUARD_ENERGY'};
        own.deck.push(...own.active.energyCards.splice(index,1));
        own.active.energies=own.active.energyCards.filter(c=>!c.isSpecial).map(c=>c.energyType);
        break;
      }
    }
    const namedBoost=plan.predicate==='ownAttachedNamedEnergy'?attackingSide.active.energyCards
      .map(c=>E.getReferenceEffectRecord(c)?.mainPlan).filter(p=>p?.mechanic==='ENERGY_TYPED_PASSIVE'&&p.mode==='boost')
      .reduce((n,p)=>n+p.amount,0):0;
    verifyPrintedAttack(before,after,e,Number(e.damage)+namedBoost);
    assert(!effectEvents.some(step=>step?.command==='ATTACK_FAILED'));
    if(plan.discardStadium){
      assert.equal(after.stadium,null);
      assert(after.players[0].discard.some(c=>c.id===before.stadium.id));
      const discard=effectEvents.findIndex(step=>step?.command==='DISCARD'&&step.fromZone==='stadium');
      assert(discard>=0&&effectEvents.slice(discard+1).some(step=>step?.command==='DAMAGE'&&step.amount>0));
    }
    const replay=port(missing);
    assert(replay.dispatch('you',action).ok);
    const failed=replay.getSnapshot().history.slice(missing.history.length);
    assert(failed.some(step=>step.details?.command==='ATTACK_FAILED'&&step.details.effectId===e.effectId));
    assert(!failed.some(step=>step.details?.command==='DAMAGE'&&Number(step.details.amount)>0));
    assert.deepEqual(Array.from(S.identities(replay.getSnapshot())),Array.from(S.identities(missing)));
  }
  if(e.plan.mechanic==='MASS_BOARD_BONUS'){
    const plan=e.plan,action=t.action||o.action;
    const rec=c=>E.getReferenceEffectRecord(c);
    const matches=c=>plan.predicate==='opponentType'?rec(c).facts.types.includes(plan.type):plan.predicate==='opponentResistance'?!!rec(c).facts.resistance?.types.includes(plan.type):rec(c).facts.teraBenchProtection===true;
    const nameMatches=c=>plan.predicate==='ownBenchNamed'?rec(c).name===(plan.names?.[0]||plan.name):rec(c).name.includes(plan.name);
    const positive=g=>{
      const [own,other]=g.players;
      switch(plan.predicate){
        case 'previousOwnNamedAttack':return g.history.some(h=>h.type==='attack'&&h.player===own.id&&h.turnNumber===g.turnNumber-2&&h.details?.attackerInstanceId===own.active.id&&h.details.attackName===plan.name);
        case 'playedSupporter':return g.history.some(h=>h.type==='supporter_used'&&h.player===own.id&&h.turnNumber===g.turnNumber&&boardSupporterMatches(records.get(String(h.details?.referenceOfficialCardId)),plan));
      case 'ownCounterThreshold':return own.active.damage>=plan.threshold*10;
        case 'healedThisTurn':return g.history.some(h=>h.turnNumber===g.turnNumber&&h.details?.command==='HEAL'&&h.details.amount>0&&h.details.targetInstanceId===own.active.id);
        case 'evolvedFromThisTurn':return own.active.evolvedTurn===g.turnNumber&&(own.active.evolutionCards?.at(-2)?.validationReference?.officialName||own.active.validationBase?.validationReference?.officialName)===plan.name;
        case 'becameActive':return g.history.some(h=>h.turnNumber===g.turnNumber&&h.player===own.id&&h.details?.command==='SWITCH'&&h.details.activeInstanceId===own.active.id);
        case 'sharedFieldType':return [own.active,...own.bench].some(a=>[other.active,...other.bench].some(b=>rec(a).facts.types.some(type=>rec(b).facts.types.includes(type))));
        case 'ownNamedEnergy':return own.active.energyCards.some(c=>rec(c)?.category==='energy'&&rec(c).name===plan.name);
        case 'ownBenchNamedEnergy':return own.bench.some(mon=>mon.energyCards.some(c=>rec(c)?.category==='energy'&&rec(c).name===plan.name));
        case 'opponentRetreatZero':return other.active.retreatCost===0;
        case 'opponentRetreatAtLeast':return other.active.retreatCost>=plan.threshold;
        case 'opponentFieldPrism':return [other.active,...other.bench].some(c=>hasPrism(rec(c),plan.prism==='古代'?'ancient':'future'));
        case 'ownBenchTera':return own.bench.some(c=>rec(c).facts.teraBenchProtection===true);
        case 'stadiumPresent':return Boolean(g.stadium);
        case 'ownHandEmpty':return own.hand.length===0;
        case 'ownDeckAtMost':return own.deck.length<=plan.threshold;
        case 'ownPrizesExact':return own.prizes===plan.threshold;
        case 'opponentPrizesExact':return other.prizes===plan.threshold;
        case 'previousAttackDamageKnockout':return g.history.some((h,i)=>h.type==='knockout'&&h.turnNumber===g.turnNumber-1&&h.details?.targetPlayerId===own.id&&g.history.slice(0,i).some(k=>k.turnNumber===h.turnNumber&&k.player===other.id&&k.details?.mechanic==='ATTACK_DAMAGE_KO_CAUSE'&&k.details.targetInstanceId===h.details.referenceKnockoutInstanceId&&k.details.officialCardId===h.details.referenceKnockoutPrintId&&(!plan.team||records.get(String(k.details.officialCardId))?.name.startsWith(plan.team+'の'))));
        case 'ownFieldEnergyThreshold':return [own.active,...own.bench].reduce((n,c)=>n+c.energyCards.filter(e=>!e.isSpecial).length,0)>=plan.threshold;
        case 'ownFieldTypedThreshold':return [own.active,...own.bench].reduce((n,c)=>n+c.energyCards.filter(e=>!e.isSpecial&&e.energyType===plan.type).length,0)>=plan.threshold;
        case 'ownActiveTypedThreshold':return own.active.energyCards.filter(e=>!e.isSpecial&&e.energyType===plan.type).length>=plan.threshold;
        case 'discardBasicThreshold':return own.discard.filter(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type).length>=plan.threshold;
        case 'discardAbilityThreshold':return own.discard.filter(c=>c.kind==='pokemon'&&rec(c)?.abilities.some(a=>a.name===plan.name)).length>=plan.threshold;
        case 'discardNamed':return own.discard.some(c=>rec(c)?.name===plan.name);
        case 'ownBenchNamedDamaged':return own.bench.some(c=>rec(c).name===plan.name&&c.damage>0);
        case 'opponentFieldType':return [other.active,...other.bench].some(c=>rec(c).facts.types.includes(plan.type));
        case 'ownRemainingHp':return own.active.hp-own.active.damage<=plan.threshold;
        case 'equalActiveEnergy':return own.active.energyCards.length===other.active.energyCards.length;
        case 'moreActiveEnergy':return own.active.energyCards.length>other.active.energyCards.length;
        case 'allDamagedBench':return own.bench.length>0&&own.bench.every(c=>c.damage>0);
        case 'ownBenchNamed':return (plan.names||[plan.name]).every(name=>own.bench.some(c=>rec(c).name===name));
        case 'ownBenchContains':return own.bench.some(nameMatches);
        case 'ownStadium':return !!g.stadium&&g.stadiumOwner===own.id;
        case 'stadiumContains':return !!g.stadium&&rec(g.stadium).name.includes(plan.name);
        case 'opponentType':case 'opponentResistance':case 'opponentTera':return matches(other.active);
        case 'ownSpecialEnergy':return own.active.energyCards.some(c=>c.isSpecial);
        default:throw Error('MISSING_BOARD_PREDICATE_PROOF');
      }
    };
    if(!positive(before))return {status:'BLOCKED',reason:'NO_POSITIVE_BOARD_PREDICATE_FIXTURE'};
    if(plan.predicate==='discardAbilityThreshold'){
      const discard=before.players[0].discard,matching=discard.filter(c=>c.kind==='pokemon'&&registeredDiscardAbility(rec(c),plan.name));
      assert.equal(matching.length,plan.threshold);
      assert.equal(new Set(matching.map(c=>c.id)).size,plan.threshold);
      assert(discard.some(c=>c.kind==='pokemon'&&!registeredDiscardAbility(rec(c),plan.name)));
    }
    if(plan.predicate==='equalActiveEnergy'){
      const [a,b]=before.players;
      if([...a.active.energyCards,...b.active.energyCards].some(c=>c.isSpecial))return {status:'BLOCKED',reason:'NO_BASIC_EQUAL_ENERGY_PROOF'};
      assert.equal(a.active.energyCards.length,(e.cost||[]).length);
      assert.equal(b.active.energyCards.length,a.active.energyCards.length);
      // Test the opposite unequal boundary too (opponent +1) using a
      // reserved physical card and the same printed attack.
      const upper=JSON.parse(JSON.stringify(before)),opp=upper.players[1];
      const zone=[opp.deck,opp.hand].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial));
      if(!zone)return {status:'BLOCKED',reason:'NO_UPPER_EQUAL_ENERGY_BOUNDARY'};
      opp.active.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);
      opp.active.energies=opp.active.energyCards.map(c=>c.energyType);
      assert(!positive(upper));
      assert.deepEqual(S.identities(before),S.identities(upper));
      const replayUpper=port(upper);
      assert(replayUpper.dispatch('you',action).ok);
      const upperResult=replayUpper.getSnapshot();
      verifyPrintedAttack(upper,upperResult,e,plan.base);
      assert(replayUpper.restoreSession(replayUpper.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replayUpper.getSnapshot()),JSON.stringify(upperResult));
    }
    const start=JSON.parse(JSON.stringify(before)),[own,other]=start.players;
    switch(plan.predicate){
      case 'healedThisTurn':start.history.find(h=>h.details?.command==='HEAL'&&h.details.targetInstanceId===own.active.id).turnNumber--;break;
      case 'evolvedFromThisTurn':own.active.evolvedTurn--;break;
      case 'becameActive':start.history.find(h=>h.details?.command==='SWITCH'&&h.details.activeInstanceId===own.active.id).turnNumber--;break;
      case 'stadiumPresent':own.deck.push(start.stadium);start.stadium=null;start.stadiumOwner=null;break;
      case 'ownNamedEnergy':
        for(const c of [...own.active.energyCards])if(rec(c)?.category==='energy'&&rec(c).name===plan.name)own.deck.push(own.active.energyCards.splice(own.active.energyCards.indexOf(c),1)[0]);
        own.active.energies=own.active.energyCards.map(c=>c.energyType);break;
      case 'sharedFieldType':{
        const i=other.bench.findIndex(c=>rec(c).facts.types.every(type=>!rec(own.active).facts.types.includes(type)));
        if(i<0)return {status:'BLOCKED',reason:'NO_NEGATIVE_SHARED_TYPE_FIXTURE'};
        [other.active,other.bench[i]]=[other.bench[i],other.active];
        for(const side of [own,other])for(const card of side.bench.splice(0)){
          assert(!card.evolutionCards?.length&&!card.tools?.length&&!card.energyCards?.length);
          side.deck.push(card);
        }
        break;
      }
      case 'ownHandEmpty':own.hand.push(own.deck.shift());break;
      case 'ownDeckAtMost':while(own.deck.length<=plan.threshold&&own.discard.length)own.deck.push(own.discard.pop());break;
      case 'ownPrizesExact':case 'opponentPrizesExact':{
        const side=plan.predicate==='ownPrizesExact'?own:other;
        if(side.prizes>1){side.prizes--;side.hand.push(side.prizeCards.pop());}
        else if(side.hand.length){side.prizes++;side.prizeCards.push(side.hand.pop());}
        break;
      }
      case 'previousAttackDamageKnockout':{
        const marker=start.history.findLast(h=>h.turnNumber===start.turnNumber-1&&h.player===other.id&&h.details?.mechanic==='ATTACK_DAMAGE_KO_CAUSE');
        assert(marker,'NO_REVENGE_CAUSE_RECEIPT');
        // Keep the actual prior KO in history. Removing its damage cause
        // must not qualify a knockout caused by an effect or Checkup.
        start.history=start.history.filter(h=>h!==marker);
        for(const mode of ['stale','wrongOwner','wrongTarget','wrongPrint']){
          const test=structuredClone(before),h=test.history.findLast(h=>h.turnNumber===test.turnNumber-1&&h.details?.mechanic==='ATTACK_DAMAGE_KO_CAUSE');
          if(mode==='stale')h.turnNumber--;
          if(mode==='wrongOwner')h.player=test.players[0].id;
          if(mode==='wrongTarget')h.details.targetInstanceId=test.players[0].active.id;
          if(mode==='wrongPrint')h.details.officialCardId=E.getReferenceEffectRecord(test.players[0].active).officialCardId;
          const trial=port(test);assert(trial.dispatch('you',action).ok);
          const end=trial.getSnapshot();verifyPrintedAttack(test,end,e,plan.base);
          assert.deepEqual(Array.from(S.identities(test)),Array.from(S.identities(end)));
          assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(end));
        }
        break;
      }
      case 'ownFieldEnergyThreshold':{
        const holders=[own.active,...own.bench];
        if(holders.some(c=>c.energyCards.some(e=>e.isSpecial)))return {status:'BLOCKED',reason:'NO_BASIC_UNTYPED_THRESHOLD_PROOF'};
        assert.equal(holders.reduce((n,c)=>n+c.energyCards.length,0),plan.threshold);
        assert(rec(other.active).facts.weakness?.types.some(t=>rec(own.active).facts.types.includes(t)));
        const holder=own.bench.find(c=>c.energyCards.length);
        if(!holder)return {status:'BLOCKED',reason:'NO_BENCH_THRESHOLD_ENERGY'};
        own.deck.push(holder.energyCards.pop());holder.energies=holder.energyCards.map(c=>c.energyType);
        assert.equal(holders.reduce((n,c)=>n+c.energyCards.length,0),plan.threshold-1);
        const upper=structuredClone(before),upperOwn=upper.players[0],upperHolder=upperOwn.bench.find(c=>c.id===holder.id);
        const zone=[upperOwn.deck,upperOwn.hand,upperOwn.discard].find(z=>z.some(c=>c.kind==='energy'&&!c.isSpecial));
        if(!zone)return {status:'BLOCKED',reason:'NO_UPPER_UNTYPED_THRESHOLD_ENERGY'};
        upperHolder.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial),1)[0]);upperHolder.energies=upperHolder.energyCards.map(c=>c.energyType);
        const trial=port(upper);assert(trial.dispatch('you',action).ok);
        const end=trial.getSnapshot();verifyPrintedAttack(upper,end,e,plan.base+plan.bonus);
        assert.deepEqual(Array.from(S.identities(upper)),Array.from(S.identities(end)));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(end));
        break;
      }
      case 'ownFieldTypedThreshold':case 'ownActiveTypedThreshold':{
        const holders=plan.predicate==='ownFieldTypedThreshold'?[...own.bench,own.active]:[own.active];
        if(holders.some(c=>c.energyCards.some(e=>e.isSpecial)))return {status:'BLOCKED',reason:'SPECIAL_ENERGY_THRESHOLD_FIXTURE_REQUIRED'};
        for(const c of holders)while(positive(start)){
          const i=c.energyCards.findIndex(e=>e.energyType===plan.type);
          if(i<0)break;
          own.deck.push(c.energyCards.splice(i,1)[0]);
        }break;
      }
      case 'discardBasicThreshold':case 'discardAbilityThreshold':case 'discardNamed':{
        const eligible=c=>plan.predicate==='discardBasicThreshold'?c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type:plan.predicate==='discardAbilityThreshold'?c.kind==='pokemon'&&rec(c)?.abilities.some(a=>a.name===plan.name):rec(c)?.name===plan.name;
        while(positive(start)){
          const i=own.discard.findIndex(eligible);
          if(i<0)break;
          own.deck.push(own.discard.splice(i,1)[0]);
        }break;
      }
      case 'previousOwnNamedAttack':{
        const event=start.history.findLast(h=>h.type==='attack'&&h.details?.attackerInstanceId===own.active.id);
        event.details.attackerInstanceId=own.bench[0]?.id??'other-physical-instance';
        break;
      }
      case 'playedSupporter':start.history.findLast(h=>h.type==='supporter_used'&&h.player===own.id&&h.turnNumber===start.turnNumber).turnNumber--;break;
      case 'ownCounterThreshold':own.active.damage=(plan.threshold-1)*10;break;
      case 'ownBenchNamedDamaged':for(const c of own.bench)if(rec(c).name===plan.name)c.damage=0;break;
      case 'opponentFieldType':{
        if(rec(other.active).facts.types.includes(plan.type))return {status:'BLOCKED',reason:'NO_NONMATCHING_ACTIVE_FIXTURE'};
        for(let i=other.bench.length-1;i>=0;i--)if(rec(other.bench[i]).facts.types.includes(plan.type)){
          const c=other.bench[i];
          if(c.evolutionCards?.length||c.energyCards?.length||c.tools?.length)return {status:'BLOCKED',reason:'NO_UNATTACHED_TYPE_BENCH_FIXTURE'};
          other.bench.splice(i,1);
          const raw=JSON.parse(JSON.stringify(c));for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','evolutionCards','validationBase','entryWindow','referenceEvolutionWindow'])delete raw[key];
          other.deck.push(raw);
        }break;
      }
      case 'ownRemainingHp':own.active.damage=Math.max(0,own.active.hp-plan.threshold-10);break;
      case 'equalActiveEnergy':case 'moreActiveEnergy':{
        if(plan.predicate==='equalActiveEnergy'&&other.active.energyCards.length)other.deck.push(other.active.energyCards.pop());
        else{
          const eligible=c=>c.kind==='energy'&&!c.isSpecial;
          const zone=[other.deck,other.hand].find(z=>z.some(eligible));
          if(zone)other.active.energyCards.push(zone.splice(zone.findIndex(eligible),1)[0]);
          else{
            const i=other.prizeCards.findIndex(eligible);
            if(i<0||!other.deck.length)return {status:'BLOCKED',reason:'NO_NEGATIVE_ENERGY_FIXTURE'};
            other.active.energyCards.push(other.prizeCards[i]);other.prizeCards[i]=other.deck.shift();
          }
        }
        other.active.energies=other.active.energyCards.map(c=>c.energyType);break;
      }
      case 'allDamagedBench':own.bench[0].damage=0;break;
      case 'ownBenchNamedEnergy':
        for(const holder of own.bench)for(const c of [...holder.energyCards])if(rec(c)?.name===plan.name){
          own.deck.push(holder.energyCards.splice(holder.energyCards.indexOf(c),1)[0]);
          holder.energies=holder.energyCards.map(c=>c.energyType);
        }break;
      case 'opponentRetreatZero':case 'opponentRetreatAtLeast':{
        const i=other.bench.findIndex(c=>plan.predicate==='opponentRetreatZero'?c.retreatCost>0:c.retreatCost<plan.threshold);
        if(i<0)return {status:'BLOCKED',reason:'NO_NEGATIVE_RETREAT_FIXTURE'};
        [other.active,other.bench[i]]=[other.bench[i],other.active];break;
      }
      case 'opponentFieldPrism':{
        const matches=c=>hasPrism(rec(c),plan.prism==='古代'?'ancient':'future');
        if(matches(other.active))return {status:'BLOCKED',reason:'NO_ISOLATED_OPPONENT_PRISM_BENCH'};
        for(const c of other.bench.filter(matches)){
          if(c.evolutionCards?.length)return {status:'BLOCKED',reason:'NO_BASIC_PRISM_BENCH'};
          other.bench.splice(other.bench.indexOf(c),1);
          const {energyCards,tools,...raw}=c;
          for(const k of ['cardId','damage','enteredTurn','statusCondition','energies'])delete raw[k];
          other.deck.push(raw,...energyCards,...tools);
        }
        break;
      }
      case 'ownBenchTera':case 'ownBenchNamed':case 'ownBenchContains':{
        for(let i=own.bench.length-1;i>=0;i--)if(plan.predicate==='ownBenchTera'?rec(own.bench[i]).facts.teraBenchProtection===true:nameMatches(own.bench[i])){
          const c=own.bench.splice(i,1)[0];
          const raw=card=>{
            const out=JSON.parse(JSON.stringify(card));
            if(out.evolutionCards?.length){assert(out.validationBase,'EVOLUTION_BASE_METADATA_MISSING');Object.assign(out,out.validationBase);}
            for(const key of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','evolutionCards','validationBase','entryWindow','referenceEvolutionWindow'])delete out[key];
            return out;
          };
          own.deck.push(...(c.energyCards||[]),...(c.tools||[]),...(c.evolutionCards||[]).map(raw),raw(c));
        }break;
      }
      case 'ownStadium':case 'stadiumContains':removeStadiumFixture(start);break;
      case 'opponentType':case 'opponentResistance':case 'opponentTera':{
        const i=other.bench.findIndex(c=>!matches(c));if(i<0)return {status:'BLOCKED',reason:'NO_NEGATIVE_DEFENDER_FIXTURE'};
        [other.active,other.bench[i]]=[other.bench[i],other.active];break;
      }
      case 'ownSpecialEnergy':for(const c of [...own.active.energyCards])if(c.isSpecial){own.active.energyCards.splice(own.active.energyCards.indexOf(c),1);own.deck.push(c);}break;
    }
    if(positive(start))return {status:'BLOCKED',reason:'NO_NEGATIVE_BOARD_PREDICATE_FIXTURE'};
    if(plan.predicate==='discardAbilityThreshold'){
      assert.equal(own.discard.filter(c=>c.kind==='pokemon'&&registeredDiscardAbility(rec(c),plan.name)).length,plan.threshold-1);
      assert(own.discard.some(c=>c.kind==='pokemon'&&!registeredDiscardAbility(rec(c),plan.name)));
    }
    assert.deepEqual(S.identities(before),S.identities(start));
    const replay=port(start);
    if(plan.requiresPreviousOwnNamedAttack){
      const reject=trial=>{
        const snapshot=JSON.stringify(trial.getSnapshot());
        assert(!E.getLegalActions(trial.getSnapshot(),'you').actions.some(a=>a.type==='attack_turn'&&a.attackIndex===action.attackIndex));
        assert.equal(trial.dispatch('you',action).ok,false);
        assert.equal(JSON.stringify(trial.getSnapshot()),snapshot);
      };
      reject(replay);
      const noHistory=structuredClone(before);noHistory.history=noHistory.history.filter(h=>!(h.type==='attack'&&h.turnNumber===before.turnNumber-2&&h.player===own.id));
      reject(port(noHistory));
      const failed=structuredClone(before);
      failed.history.push({turnNumber:failed.turnNumber-2,player:'you',type:'effect_command',details:{command:'CONFUSION_ATTACK_FAILED',targetInstanceId:failed.players[0].active.id}});
      reject(port(failed));
      verifyPrintedAttack(before,after,e,plan.base);
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
      return {status:'SUCCEEDED'};
    }
    if(!replay.dispatch('you',plan.optional?{...action,selections:{...action.selections,stadiumBonus:[]}}:action).ok)return {status:'BLOCKED',reason:'NEGATIVE_PREDICATE_ATTACK_UNPAYABLE'};
    // Special energy with damage penalty or a stadium modifier must not be
    // declared qualified by a simplified damage formula.
    if(plan.predicate==='ownSpecialEnergy'&&before.players[0].active.energyCards.some(c=>c.isSpecial&&rec(c)?.mainPlan?.damagePenalty))return {status:'BLOCKED',reason:'SPECIAL_ENERGY_PENALTY_PROOF_REQUIRED'};
    if(plan.discardStadium){
      assert.equal(after.stadium,null);
      if(plan.optional){
        const optional=port(before);
        const decline={...action,selections:{...action.selections,stadiumBonus:[]}};
        assert(optional.dispatch('you',decline).ok);
        verifyPrintedAttack(before,optional.getSnapshot(),e,plan.base);
        assert.equal(optional.getSnapshot().stadium.id,before.stadium.id);
        const discardIndex=effectEvents.findIndex(step=>step?.command==='DISCARD'&&step.fromZone==='stadium');
        const damageIndex=effectEvents.findIndex(step=>step?.command==='DAMAGE'&&step.targetInstanceId===before.players[1].active.id);
        assert(discardIndex>=0&&damageIndex>discardIndex);
      }
      assert(after.players.find(p=>p.id===before.stadiumOwner).discard.some(c=>c.id===before.stadium.id));
    }
    verifyPrintedAttack(before,after,e,plan.base+plan.bonus);
    verifyPrintedAttack(start,replay.getSnapshot(),e,plan.base);
  }
  if(e.plan.mechanic==='MASS_CONTEXT_BONUS'){
    const plan=e.plan,own=before.players[0],other=before.players[1];
    const trueCondition=plan.predicate==='equalHand'?own.hand.length===other.hand.length:plan.predicate==='opponentBench'?other.bench.length>=plan.threshold:plan.predicate==='ownTypedBench'?own.bench.some(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.type)&&(plan.stage===null||E.getReferenceEffectRecord(c).facts.stage===plan.stage)):plan.statuses.includes((plan.predicate==='ownStatus'?own.active:other.active).statusCondition);
    assert(trueCondition);
    verifyPrintedAttack(before,after,e,plan.base+plan.bonus);
    const start=JSON.parse(JSON.stringify(before));
    if(plan.predicate==='equalHand'){start.players[0].hand.push(start.players[0].deck.shift());}
    else if(plan.predicate==='opponentBench'||plan.predicate==='ownTypedBench'){const side=start.players[plan.predicate==='opponentBench'?1:0];side.deck.push(...side.bench.splice(0));}
    else start.players[plan.predicate==='ownStatus'?0:1].active.statusCondition=null;
    const replay=port(start),action=t.action||o.action;
    assert(replay.dispatch("you",action).ok);
    verifyPrintedAttack(start,replay.getSnapshot(),e,plan.base);
  }
  if(e.plan.mechanic==='ABILITY_EVOLVE_FORCE_SWITCH'){
    const action=t.action||o.action,own=before.players[0],other=before.players[1],resolved=after.players[1];
    const source=[own.active,...own.bench].find(c=>c.id===t.sourceId);
    assert(source?.evolutionCards?.length&&source.referenceEvolutionWindow===before.referenceActionSequence);
    assert.equal(resolved.active.id,action.selections.bench[0]);
    assert(resolved.bench.some(c=>c.id===other.active.id));
    assert.deepEqual(S.identities(before),S.identities(after));
    if(e.plan.maxRemainingHp){
      const threshold=e.plan.maxRemainingHp;
      const selected=other.bench.find(c=>c.id===action.selections.bench[0]);
      const excluded=other.bench.find(c=>c.hp-(c.damage||0)>threshold&&c.hp>threshold);
      assert(selected&&selected.hp-(selected.damage||0)>0&&selected.hp-(selected.damage||0)<=threshold,'LOW_HP_SWITCH_POSITIVE_FIXTURE');
      assert(excluded,'LOW_HP_SWITCH_NEGATIVE_FIXTURE');
      const invalid={...action,selections:{...action.selections,bench:[excluded.id]}};
      const denied=port(before);assert.equal(denied.dispatch('you',invalid).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
      const boundary=JSON.parse(JSON.stringify(before)),card=boundary.players[1].bench.find(c=>c.id===excluded.id);
      card.damage=card.hp-threshold;
      const replay=port(boundary);assert(replay.dispatch('you',invalid).ok);
      const result=replay.getSnapshot();assert.equal(result.players[1].active.id,excluded.id);
      assert.equal(result.players[1].active.hp-result.players[1].active.damage,threshold);
      assert.deepEqual(Array.from(S.identities(boundary)),Array.from(S.identities(result)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(result));
    }
    const closed=JSON.parse(JSON.stringify(before));closed.referenceActionSequence++;
    const late=port(closed);assert.equal(late.dispatch('you',action).ok,false);assert.equal(JSON.stringify(late.getSnapshot()),JSON.stringify(closed));
    assert.equal(p.dispatch('you',action).ok,false);assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='ABILITY_DARK_CHAIN_SWITCH'){
    const action=t.action||o.action,own=before.players[0],resolved=after.players[0];
    const eligible=c=>{const print=E.getReferenceEffectRecord(c);return print.facts.types.includes('悪')&&print.name!=='モモワロウex';};
    const target=own.bench.find(c=>c.id===action.selections.ownBench[0]);
    assert(target&&eligible(target));assert.equal(resolved.active.id,target.id);assert.equal(resolved.active.statusCondition,'POISONED');
    assert(resolved.bench.some(c=>c.id===own.active.id));
    assert.equal(resolved.turnLimits.abilityNames[e.plan.sharedUseName],true);
    const excluded=own.bench.filter(c=>!eligible(c));
    const second=[resolved.active,...resolved.bench].find(c=>c.id!==t.sourceId&&E.getReferenceEffectRecord(c).name==='モモワロウex');
    const next=resolved.bench.find(eligible);
    if(!excluded.some(c=>!E.getReferenceEffectRecord(c).facts.types.includes('悪'))||!second||!next)return {status:'BLOCKED',reason:'NO_DARK_CHAIN_SHARED_LIMIT_PROOF'};
    for(const c of [...excluded,before.players[1].active]){
      const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{ownBench:[c.id]}}).ok,false);assert.deepEqual(replay.getSnapshot(),before);
    }
    const secondEffect=E.getReferenceEffectRecord(second).abilities.find(a=>a.plan?.mechanic==='ABILITY_DARK_CHAIN_SWITCH');
    assert(secondEffect);
    const again={type:'use_ability',sourceInstanceId:second.id,abilityId:secondEffect.effectId,selections:{ownBench:[next.id]}};
    const replay=port(after);assert.equal(replay.dispatch('you',again).ok,false);assert.deepEqual(replay.getSnapshot(),after);
    const independent=structuredClone(after);delete independent.players[0].turnLimits.abilityNames[e.plan.sharedUseName];
    const control=port(independent);assert(control.dispatch('you',again).ok);
    assert.equal(control.getSnapshot().players[0].active.id,next.id);
    assert.deepEqual(S.identities(before),S.identities(after));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),after);
  }
  if(e.plan.mechanic==="ABILITY_SWITCH_OWN"){
    const action=t.action||o.action,own=before.players[0],resolved=after.players[0];
    assert.equal(resolved.active.id,action.selections.ownBench[0]);
    if(e.plan.requiresOwnMega){
      const without=structuredClone(before),side=without.players[0];
      assert(!verifiedMegaRecord(E.getReferenceEffectRecord(side.active)));
      const holders=side.bench.filter(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c)));assert(holders.length);
      for(const c of holders)moveMegaFixtureToHand(side,c);
      assert.deepEqual(Array.from(S.identities(without)),Array.from(S.identities(before)));
      const denied=port(without),initial=denied.getSnapshot();assert.equal(denied.dispatch('you',action).ok,false);
      assert.deepEqual(denied.getSnapshot(),initial);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
    }
    if(e.plan.selfBenchOnly){
      assert.equal(resolved.active.id,t.sourceId);
      assert(own.bench.some(c=>c.id===t.sourceId));
      const active=JSON.parse(JSON.stringify(before)),side=active.players[0],i=side.bench.findIndex(c=>c.id===t.sourceId);
      [side.active,side.bench[i]]=[side.bench[i],side.active];
      const denied=port(active);assert.equal(denied.dispatch('you',action).ok,false,'SELF_SWITCH_ACTIVE_DENIED');
      assert.deepEqual(B.canonical(JSON.parse(JSON.stringify(denied.getSnapshot()))),B.canonical(active),'SELF_SWITCH_REJECTION_MUST_NOT_MUTATE_STATE');
    }
    assert(resolved.bench.some(c=>c.id===own.active.id));
    if(e.plan.opponentChoosesAfter){
      const op=before.players[1],choice=after.pendingReferenceChoice;
      assert(op.bench.length>0,'NO_OPPONENT_SWITCH_PROOF_FIXTURE');
      assert.equal(choice?.kind,'SWITCH');assert.equal(choice.playerId,'ai');
      assert.equal(after.players[1].active.id,op.active.id);
      assert.deepEqual(Array.from(choice.options),Array.from(op.bench,c=>c.id));
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
      const replay=port(after);assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      const empty=structuredClone(before),side=empty.players[1];
      for(const c of [...side.bench])moveMegaFixtureToHand(side,c);
      assert.deepEqual(Array.from(S.identities(empty)),Array.from(S.identities(before)));
      const solo=port(empty);assert(solo.dispatch('you',action).ok);
      assert.equal(solo.getSnapshot().players[0].active.id,action.selections.ownBench[0]);
      assert.equal(solo.getSnapshot().players[1].active.id,op.active.id);
      assert(!solo.getSnapshot().pendingReferenceChoice);
    }
    assert.equal(p.dispatch("you",action).ok,false);
    assert.deepEqual(p.getSnapshot(),after);
    const none=JSON.parse(JSON.stringify(before));none.players[0].deck.push(...none.players[0].bench.splice(0));
    const replay=port(none);assert.equal(replay.dispatch("you",action).ok,false);
  }
  if(["ABILITY_SEARCH_TYPED_EVOLUTION","TRAINER_SEARCH_TERA"].includes(e.plan.mechanic)){
    const plan=e.plan,action=t.action||o.action,chosen=action.selections.cards,own=before.players[0],resolved=after.players[0];
    assert(chosen.length>0&&chosen.length<=plan.limit);
    for(const id of chosen){
      const c=own.deck.find(c=>c.id===id);assert(c?.kind==="pokemon");
      const facts=E.getReferenceEffectRecord(c).facts;
      assert(plan.mechanic==="TRAINER_SEARCH_TERA"?facts.teraBenchProtection:facts.stage>0&&facts.types.includes(plan.type));
      assert(resolved.hand.some(c=>c.id===id)&&!resolved.deck.some(c=>c.id===id));
    }
    assert.deepEqual(resolved.deck.map(c=>c.id).sort(),own.deck.filter(c=>!chosen.includes(c.id)).map(c=>c.id).sort());
    assert(effectEvents.some(ev=>ev?.command==="REVEAL"&&chosen.every(id=>ev.cardIds?.includes(id))));
    assert(effectEvents.some(ev=>ev?.command==="SHUFFLE_DECK"&&!ev.reference));
    const invalid=own.deck.find(c=>c.kind!=="pokemon");
    if(invalid){const replay=port(before);assert.equal(replay.dispatch("you",{...action,selections:{cards:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==='TRAINER_TEAM_DAMAGE_REDUCTION'){
    const plan=e.plan,own=after.players[0];
    assert(own.referenceTeamDamageReductions.some(x=>x.turn===after.turnNumber+1&&x.type===plan.type&&x.amount===plan.amount));
    const ended=port(after),end=E.getLegalActions(after,'you').actions.find(a=>a.type==='end_turn');
    if(!end||!ended.dispatch('you',end).ok)return {status:'BLOCKED',reason:'NO_TEAM_REDUCTION_END_TURN'};
    const protectedState=ended.getSnapshot(),baseline=JSON.parse(JSON.stringify(protectedState));
    delete baseline.players[0].referenceTeamDamageReductions;
    const attacks=E.getReferenceEffectRecord(baseline.players[1].active).attacks;
    const incoming=E.getLegalActions(baseline,'ai').actions.filter(a=>a.type==='attack_turn'&&attacks[a.attackIndex].plan.mechanic==='VANILLA_DAMAGE');
    const damage=(state,action)=>{const replay=port(state);if(!replay.dispatch('ai',action).ok)return undefined;return replay.getSnapshot().history.slice(state.history.length).find(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===state.players[0].active.id)?.details.amount;};
    let tested=0;
    for(const action of incoming){
      const normal=damage(baseline,action);if(!(normal>0))continue;
      assert.equal(damage(protectedState,action),Math.max(0,normal-plan.amount));
      assert.equal(damage({...protectedState,turnNumber:protectedState.turnNumber+2},action),normal);
      const newlyActive=JSON.parse(JSON.stringify(protectedState)),side=newlyActive.players[0];
      const eligible=side.bench.findIndex(c=>!plan.type||E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
      if(eligible<0)return {status:'BLOCKED',reason:'NO_TEAM_REDUCTION_OTHER_TARGET'};
      [side.active,side.bench[eligible]]=[side.bench[eligible],side.active];
      const newlyBase=JSON.parse(JSON.stringify(newlyActive));delete newlyBase.players[0].referenceTeamDamageReductions;
      const normalOther=damage(newlyBase,action);if(!(normalOther>0))continue;
      assert.equal(damage(newlyActive,action),Math.max(0,normalOther-plan.amount));
      if(plan.type){
        const wrong=JSON.parse(JSON.stringify(protectedState)),s=wrong.players[0],i=s.bench.findIndex(c=>!E.getReferenceEffectRecord(c).facts.types.includes(plan.type));
        if(i<0)return {status:'BLOCKED',reason:'NO_TEAM_REDUCTION_WRONG_TYPE'};
        [s.active,s.bench[i]]=[s.bench[i],s.active];const wrongBase=JSON.parse(JSON.stringify(wrong));delete wrongBase.players[0].referenceTeamDamageReductions;
        assert.equal(damage(wrong,action),damage(wrongBase,action));
      }
      tested++;break;
    }
    if(!tested)return {status:'BLOCKED',reason:'NO_TEAM_REDUCTION_POSITIVE_DAMAGE'};
  }
  if(e.plan.mechanic==="TRAINER_TYPED_DAMAGE_BOOST"){
    const plan=e.plan,own=after.players[0];
    assert(own.referenceTypedDamageBoosts.some(boost=>boost.turn===after.turnNumber&&boost.type===plan.type&&boost.amount===plan.amount));
    const base=JSON.parse(JSON.stringify(after));delete base.players[0].referenceTypedDamageBoosts;
    const active=own.active,attacks=E.getReferenceEffectRecord(active).attacks;
    const action=E.getLegalActions(base,"you").actions.find(a=>a.type==="attack_turn"&&attacks[a.attackIndex].plan.mechanic==="VANILLA_DAMAGE");
    if(!action)return {status:"BLOCKED",reason:"NO_LEGAL_DAMAGE_BOOST_ATTACK"};
    const damage=state=>{const replay=port(state);assert(replay.dispatch("you",action).ok);return replay.getSnapshot().history.slice(state.history.length).find(ev=>ev.details?.command==="DAMAGE"&&ev.details.targetInstanceId===state.players[1].active.id)?.details.amount;};
    const normal=damage(base),boosted=damage(after);
    const def=E.getReferenceEffectRecord(after.players[1].active).facts,attacker=E.getReferenceEffectRecord(active).facts;
    const weak=def.weakness?.types.some(t=>attacker.types.includes(t))?2:1;
    if(!(normal>0))return {status:"BLOCKED",reason:"NO_POSITIVE_DAMAGE_BOOST_FIXTURE"};
    assert.equal(boosted,normal+plan.amount*weak);
    const expired={...after,turnNumber:after.turnNumber+2};assert.equal(damage(expired),normal);
  }
  if(['ABILITY_TYPED_COST_DRAW_LIMIT','SUPPORTER_NON_RULE_DISCARD_DRAW'].includes(e.plan.mechanic)){
    const own=before.players[0],resolved=after.players[0],plan=e.plan,action=t.action||o.action,chosen=action.selections.discard;
    const source=[own.active,...own.bench].find(c=>c?.id===t.sourceId);
    const ability=plan.mechanic==='ABILITY_TYPED_COST_DRAW_LIMIT';
    const pool=ability&&plan.zone==='attached'?source.energyCards:own.hand;
    const valid=c=>ability?c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type:c.kind==='pokemon'&&!E.getReferenceEffectRecord(c).facts.rulePokemon;
    assert(chosen.length>0&&chosen.every(id=>pool.some(c=>c.id===id&&valid(c))));
    assert(chosen.every(id=>resolved.discard.some(c=>c.id===id)));
    const remaining=own.hand.length-(ability?(plan.zone==='hand'?1:0):chosen.length+1);
    const amount=ability?(plan.amount??Math.max(0,plan.limit-remaining)):chosen.length*plan.unit;
    const drawn=own.deck.slice(0,amount);
    assert.equal(resolved.hand.length,remaining+drawn.length);
    assert(drawn.every(c=>resolved.hand.some(x=>x.id===c.id)));
    assert.deepEqual(resolved.deck.map(c=>c.id),own.deck.slice(drawn.length).map(c=>c.id));
    const invalid=pool.find(c=>!valid(c));
    if(invalid){const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,discard:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
    const replay=port(before);
    assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,discard:[]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    if(plan.partnerName){
      const absent=JSON.parse(JSON.stringify(before)),side=absent.players[0];
      const i=side.bench.findIndex(c=>E.getReferenceEffectRecord(c).name===plan.partnerName);
      if(i<0)return {status:'BLOCKED',reason:'NO_TYPED_DRAW_PARTNER_FIXTURE'};
      side.deck.push(side.bench.splice(i,1)[0]);
      const missing=port(absent);
      assert.equal(missing.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(missing.getSnapshot()),JSON.stringify(absent));
      const other=resolved.bench.find(c=>c.id!==source.id&&E.getReferenceEffectRecord(c).officialCardId===E.getReferenceEffectRecord(source).officialCardId);
      const payment=resolved.hand.find(valid);
      if(!other||!payment)return {status:'BLOCKED',reason:'NO_SHARED_TYPED_DRAW_SECOND_COPY'};
      const second={...action,sourceInstanceId:other.id,selections:{...action.selections,discard:[payment.id]}};
      const repeated=port(after);
      assert.equal(repeated.dispatch('you',second).ok,false);
      assert.equal(JSON.stringify(repeated.getSnapshot()),JSON.stringify(after));
      const cleared=JSON.parse(JSON.stringify(after));
      delete cleared.players[0].turnLimits.abilityNames[plan.sharedUseName];
      assert(port(cleared).dispatch('you',second).ok);
    }
  }
  if(["ABILITY_DISCARD_DRAW","ABILITY_ATTACH_SELF_DRAW"].includes(e.plan.mechanic)){
    const action=t.action||o.action,own=before.players[0],resolved=after.players[0],plan=e.plan;
    const costKey=plan.mechanic==="ABILITY_DISCARD_DRAW"?"discard":"energy",chosen=action.selections[costKey];
    const count=plan.mechanic==="ABILITY_DISCARD_DRAW"?plan.cost:1;
    assert.equal(chosen.length,count);
    assert(chosen.every(id=>own.hand.some(c=>c.id===id)));
    if(!plan.bottom)assert(chosen.every(id=>!resolved.hand.some(c=>c.id===id)));
    const sourceDeck=[...own.deck,...(plan.bottom?chosen.map(id=>own.hand.find(c=>c.id===id)):[])];
    const drawn=sourceDeck.slice(0,plan.bottom?Math.max(0,plan.limit-own.hand.length+count):plan.amount).map(c=>c.id);
    assert.deepEqual(Array.from(resolved.deck,c=>c.id),Array.from(sourceDeck.slice(drawn.length),c=>c.id));
    assert(drawn.every(id=>resolved.hand.some(c=>c.id===id)));
    assert.equal(resolved.hand.length,own.hand.length-count+drawn.length);
    if(costKey==="discard"&&!plan.bottom)assert(chosen.every(id=>resolved.discard.some(c=>c.id===id)));
    else if(plan.bottom){assert(chosen.every(id=>resolved.deck.some(c=>c.id===id)||drawn.includes(id)));assert(effectEvents.some(ev=>ev?.command==='RETURN_TO_DECK'&&ev.position==='bottom'&&ev.cardIds.includes(chosen[0])));assert(!effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'));}
    else {
      const source=[resolved.active,...resolved.bench].find(c=>c?.id===t.sourceId);
      assert(own.hand.some(c=>c.id===chosen[0]&&c.kind==="energy"&&!c.isSpecial&&c.energyType===plan.type));
      assert(source.energyCards.some(c=>c.id===chosen[0]));
      assert.equal(resolved.normalEnergyAttached,own.normalEnergyAttached);
    }
    const replay=port(before);
    assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,[costKey]:[]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    const invalid=port(before);
    assert.equal(invalid.dispatch("you",{...action,selections:{...action.selections,[costKey]:["not-a-physical-card"]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    const repeated=port(after);
    assert.equal(repeated.dispatch("you",action).ok,false);
    assert.deepEqual(repeated.getSnapshot(),after);
  }
  if (e.plan.mechanic === "TRAINER_SWITCH_BOTH") {
    const selections=o.action.selections;
    assert.equal(after.players[1].active.id,selections.opponentBench[0]);
    assert.equal(after.players[0].active.id,selections.ownBench[0]);
    const switched=effectEvents.filter(step=>step?.command==="SELECT_BENCH_SWITCH");
    assert.deepEqual(Array.from(switched,step=>step.playerId),["ai","you"]);
    const start=JSON.parse(JSON.stringify(before));
    start.players[0].deck.push(...start.players[0].bench.splice(0));
    const replay=port(start);
    assert(replay.dispatch("you",{...o.action,selections:{opponentBench:selections.opponentBench}}).ok);
    assert.equal(replay.getSnapshot().players[1].active.id,selections.opponentBench[0]);
    const noOpponent=JSON.parse(JSON.stringify(before));
    noOpponent.players[1].deck.push(...noOpponent.players[1].bench.splice(0));
    assert.equal(port(noOpponent).dispatch("you",o.action).ok,false);
  }
  if(e.plan.mechanic==='SUPPORTER_ROCKET_SWITCH_BOTH'){
    const a=t.action||o.action,q=a.selections;
    assert(E.getReferenceEffectRecord(before.players[0].active).name.startsWith('ロケット団の'));
    assert.equal(after.players[0].active.id,q.ownBench[0]);
    assert(E.getReferenceEffectRecord(after.players[0].active).name.startsWith('ロケット団の'));
    if(before.players[1].bench.length)assert.equal(after.players[1].active.id,q.opponentBench[0]);
    const switched=effectEvents.filter(ev=>ev?.command==='SELECT_BENCH_SWITCH');
    assert.deepEqual(Array.from(switched,ev=>ev.playerId),before.players[1].bench.length?['you','ai']:['you']);
    const invalid=before.players[0].bench.find(c=>!E.getReferenceEffectRecord(c).name.startsWith('ロケット団の'));
    if(invalid){const replay=port(before);assert.equal(replay.dispatch('you',{...a,selections:{...q,ownBench:[invalid.id]}}).ok,false);assert.deepEqual(replay.getSnapshot(),before);}
  }
  if(e.plan.mechanic==='SUPPORTER_BASIC_SWITCH_CONFUSE'){
    const a=t.action||o.action,q=a.selections;
    assert.equal(after.players[1].active.id,q.opponentBench[0]);
    assert(E.getReferenceEffectRecord(after.players[1].active).facts.basic);
    assert.equal(after.players[1].active.statusCondition,'CONFUSED');
    const invalid=before.players[1].bench.find(c=>!E.getReferenceEffectRecord(c).facts.basic);
    if(invalid){const replay=port(before);assert.equal(replay.dispatch('you',{...a,selections:{...q,opponentBench:[invalid.id]}}).ok,false);assert.deepEqual(replay.getSnapshot(),before);}
  }
  if(e.plan.mechanic==='SUPPORTER_SWITCH_EX_HEAL'){
    const a=t.action||o.action,q=a.selections,old=before.players[0].active;
    assert(E.getReferenceEffectRecord(old).name.endsWith('ex'));
    assert.equal(after.players[0].active.id,q.ownBench[0]);
    assert.equal(after.players[0].bench.find(c=>c.id===old.id).damage,Math.max(0,old.damage-e.plan.amount));
    const nonEx=before.players[0].bench.find(c=>E.getReferenceEffectRecord(c).facts.basic&&!E.getReferenceEffectRecord(c).name.endsWith('ex'));
    if(nonEx){
      const control=JSON.parse(JSON.stringify(before)),side=control.players[0],i=side.bench.findIndex(c=>c.id===nonEx.id);
      const oldActive=side.active;side.active=side.bench[i];side.bench[i]=oldActive;side.active.damage=Math.min(30,side.active.hp-10);
      const negative=port(control);assert(negative.dispatch('you',{...a,selections:{...q,ownBench:[oldActive.id]}}).ok);
      assert.equal(negative.getSnapshot().players[0].bench.find(c=>c.id===nonEx.id).damage,side.active.damage);
    }
  }
  if (e.plan.mechanic === "SUPPORTER_SWITCH_THEN_DRAW_TO_LIMIT") {
    assert.equal(after.players[0].active.id,o.action.selections.ownBench[0]);
    const startingHand=attackingSide.hand.length-1;
    const drawCount=Math.min(attackingSide.deck.length,Math.max(0,e.plan.limit-startingHand));
    assert.equal(after.players[0].hand.length,startingHand+drawCount);
    const noBench=JSON.parse(JSON.stringify(before));
    noBench.players[0].deck.push(...noBench.players[0].bench.splice(0));
    assert.equal(port(noBench).dispatch("you",o.action).ok,false);
  }
  if (e.plan.mechanic === "SUPPORTER_SEARCH_BY_STAGE") {
    const selection=o.action.selections.cards;
    assert(selection.length>0);
    const stages=selection.map(id=>E.getReferenceEffectRecord(attackingSide.deck.find(c=>c.id===id)).facts.stage);
    assert.equal(stages.length,new Set(stages).size);
    assert(selection.every(id=>after.players[0].hand.some(c=>c.id===id)));
    assert(effectEvents.some(step=>step?.command==="SHUFFLE_DECK"));
    const known=attackingSide.deck.filter(card=>card.kind==="pokemon");
    const sameStage=known.find(card=>known.some(second=>second.id!==card.id&&
      E.getReferenceEffectRecord(second).facts.stage===E.getReferenceEffectRecord(card).facts.stage));
    assert(sameStage);
    const other=known.find(card=>card.id!==sameStage.id&&
      E.getReferenceEffectRecord(card).facts.stage===E.getReferenceEffectRecord(sameStage).facts.stage);
    assert.equal(port(before).dispatch("you",{...o.action,selections:{cards:[sameStage.id,other.id]}}).ok,false);
  }
  if (e.plan.mechanic === "ATTACK_OPTIONAL_DRAW_TO_LIMIT") {
    const chosen=o.action.selections.drawChoice;
    assert.deepEqual(Array.from(chosen),["draw"]);
    const amount=Math.min(attackingSide.deck.length,e.plan.limit-attackingSide.hand.length);
    assert.equal(after.players[0].hand.length,attackingSide.hand.length+amount);
    const replay=port(before);
    assert(replay.dispatch("you",{...o.action,selections:{drawChoice:["skip"]}}).ok);
    assert.equal(replay.getSnapshot().players[0].hand.length,attackingSide.hand.length);
  }
  if (e.plan.mechanic === "ATTACK_HEAL_OWN_TARGET") {
    const target=o.action.selections.healTarget[0];
    const original=[attackingSide.active,...attackingSide.bench].find(card=>card.id===target);
    if(e.plan.prism){
      assert(attackingSide.bench.some(c=>c.id===target)&&hasPrism(E.getReferenceEffectRecord(original),e.plan.prism));
      const denied=port(before);
      assert.equal(denied.dispatch('you',{...o.action,selections:{...o.action.selections,healTarget:[attackingSide.active.id]}}).ok,false);
      assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    }
    assert(effectEvents.some(step=>step?.command==="HEAL"&&step.targetInstanceId===target&&step.amount===Math.min(original.damage,e.plan.amount)));
  }
  if (["ATTACK_DISCARD_FIELD_BASIC","ATTACK_DISCARD_DEFENDER_ENERGY"].includes(e.plan.mechanic)) {
    const own=e.plan.mechanic==="ATTACK_DISCARD_FIELD_BASIC",side=own?0:1,energy=o.action.selections.energy;
    assert(energy.length>0);
    for(const id of energy) {
      assert(after.players[side].discard.some(card=>card.id===id));
      assert(effectEvents.some(step=>step?.command==="DISCARD"&&step.fromZone==="attached"&&step.cardIds?.includes(id)));
    }
    if(!own&&e.plan.type){
      const action=t.action||o.action,wrong=defendingSide.active.energyCards.find(c=>!c.isSpecial&&c.energyType!==e.plan.type);
      assert(wrong&&energy.every(id=>defendingSide.active.energyCards.some(c=>c.id===id&&!c.isSpecial&&c.energyType===e.plan.type)));
      assert(after.players[1].active.energyCards.some(c=>c.id===wrong.id));
      const denied=port(before);
      assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,energy:[wrong.id]}}).ok,false);
      assert.deepEqual(denied.getSnapshot(),before);
      const noMatch=JSON.parse(JSON.stringify(before)),other=noMatch.players[1];
      const removed=other.active.energyCards.filter(c=>c.energyType===e.plan.type);
      other.active.energyCards=other.active.energyCards.filter(c=>!removed.includes(c));other.deck.push(...removed);
      const replay=port(noMatch);assert(replay.dispatch('you',{...action,selections:{...action.selections,energy:[]}}).ok);
      assert(replay.getSnapshot().players[1].active.energyCards.some(c=>c.id===wrong.id));
      assert.deepEqual(S.identities(before),S.identities(replay.getSnapshot()));
    }
    if(!own&&e.plan.defenderEx)assert(E.getReferenceEffectRecord(defendingSide.active).name.endsWith('ex'));
    if(own)assert(effectEvents.some(step=>step?.command==="DAMAGE"&&step.targetInstanceId===defendingSide.active.id));
  }
  if (e.plan.mechanic === "ATTACK_DISABLE_SELECTED_MOVE") {
    const move=E.getReferenceEffectRecord(defendingSide.active).attacks.find(attack=>attack.effectId===o.action.selections.attackChoice[0]);
    const target=[after.players[1].active,...after.players[1].bench].find(card=>card?.id===defendingSide.active.id);
    if(target) {
      assert.equal(target.referenceNamedAttackLock?.turn,before.turnNumber+1);
      assert.equal(target.referenceNamedAttackLock?.attackName,move.name);
    } else assert(after.players[1].discard.some(card=>card.id===defendingSide.active.id));
  }
  if(e.plan.mechanic==='INSPECTED_OPPONENT_HAND_TRANSFER'){
    const plan=e.plan,action=t.action||o.action,other=before.players[1],resolved=after.players[1],chosen=action.selections.opponentCards;
    const valid=c=>inspectedRecordMatches(E.getReferenceEffectRecord(c),plan);
    if(!chosen.length)return {status:'BLOCKED',reason:'NO_INSPECTED_HAND_SELECTION_PROOF'};
    assert(chosen.every(id=>other.hand.some(c=>c.id===id&&valid(c))));
    const drawCount=after.turnNumber>before.turnNumber&&after.turnPlayer==='ai'&&other.deck.length?1:0;
    const expectedHand=[...Array.from(other.hand.filter(c=>!chosen.includes(c.id)),c=>c.id),...Array.from(other.deck.slice(0,drawCount),c=>c.id)];
    assert.deepEqual(Array.from(resolved.hand,c=>c.id),expectedHand);
    assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.privateTo==='you'&&ev.fromZone==='hand'&&JSON.stringify(ev.cardIds)===JSON.stringify(other.hand.map(c=>c.id))));
    if(plan.destination==='discard')assert(chosen.every(id=>resolved.discard.some(c=>c.id===id)));
    else if(plan.destination==='bench'){
      assert.deepEqual(Array.from(resolved.bench,c=>c.id),[...Array.from(other.bench,c=>c.id),...Array.from(chosen)]);
      assert(chosen.every(id=>resolved.bench.find(c=>c.id===id).entryWindow===-1));
    }else {assert.deepEqual(Array.from(resolved.deck,c=>c.id),[...Array.from(other.deck.slice(drawCount),c=>c.id),...Array.from(chosen)]);assert(!effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'));}
    if(plan.all)assert.equal(chosen.length,other.hand.filter(valid).length);
    if(plan.filter!=='any'){
      const invalid=other.hand.find(c=>!valid(c));
      if(!invalid)return {status:'BLOCKED',reason:'NO_INSPECTED_HAND_NEGATIVE_FIXTURE'};
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,opponentCards:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    }
    if(action.type==='attack_turn'&&Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
  }
  if (e.plan.mechanic === "ATTACK_BLIND_HAND_CHOICE") {
    assert(o.requests[0].candidates.every(c=>/^hand-slot-\d+$/.test(c.id)&&!c.validationReference));
    const prior=defendingSide.hand;
    const moved=prior.filter(card=>!after.players[1].hand.some(now=>now.id===card.id));
    assert.equal(moved.length,e.plan.keep!==undefined?Math.max(0,prior.length-e.plan.keep):Math.min(e.plan.amount,prior.length));
    if(e.plan.keep!==undefined){
      const action=t.action||o.action,short=structuredClone(before),other=short.players[1];other.deck.push(...other.hand.splice(e.plan.keep));
      const replay=port(short);assert(replay.dispatch('you',{...action,selections:{...action.selections,blindHand:[]}}).ok);
      const end=replay.getSnapshot();
      assert.equal(end.turnPlayer,other.id);
      assert.equal(end.turnNumber,short.turnNumber+1);
      assert.deepEqual(Array.from(end.players[1].hand,c=>c.id),[...other.hand,...other.deck.slice(0,1)].map(c=>c.id));
      assert.deepEqual(S.identities(short),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
    assert(moved.every(card=>after.players[1][e.plan.destination].some(now=>now.id===card.id)));
    if(e.plan.destination==="deck") assert(effectEvents.some(step=>step?.command==="REVEAL"&&
      step.privateTo==="you"&&moved.every(card=>step.cardIds.includes(card.id))));
  }
  if(e.plan.mechanic==='ATTACK_REPEAT_TARGET_DAMAGE'){
    const plan=e.plan,action=t.action||o.action,active=defendingSide.active,bench=defendingSide.bench[0];
    if(!bench||plan.count<2)return {status:'BLOCKED',reason:'NO_REPEAT_TARGET_DAMAGE_SPLIT'};
    const withAllocation=allocation=>({...action,selections:{...action.selections,allocation}});
    const prove=(start,allocation)=>{
      const replay=port(start),chosen=withAllocation(allocation);
      assert(replay.dispatch('you',chosen).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length);
      assert(events.some(x=>x.type==='attack'&&x.details?.effectId===e.effectId&&x.details?.referenceOfficialCardId===E.getReferenceEffectRecord(attackingSide.active).officialCardId));
      for(const mon of [active,...defendingSide.bench]){
        const hits=events.filter(x=>x.details?.command==='DAMAGE'&&!x.details.reference&&x.details.targetInstanceId===mon.id);
        const count=allocation[mon.id]||0;
        if(count){assert.equal(hits.length,1);assert.equal(hits[0].details.amount,mon.id===active.id&&start.players[1].active.referenceProtection?0:count*plan.unit);}
        else assert.equal(hits.length,0);
      }
      assert(!events.some(x=>x.details?.command==='PLACE_DAMAGE_COUNTERS'&&!x.details.reference));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    };
    prove(before,{[active.id]:plan.count});
    const split={[active.id]:plan.count-1,[bench.id]:1};
    prove(before,split);
    const protectedState=JSON.parse(JSON.stringify(before));
    protectedState.players[1].active.referenceProtection={opponentTurn:protectedState.turnNumber};
    prove(protectedState,split);
    for(const invalid of [{[active.id]:plan.count-1},{[active.id]:plan.count+1},{[attackingSide.active.id]:plan.count},{[active.id]:plan.count+1,[bench.id]:-1},{[active.id]:plan.count-.5,[bench.id]:.5}]){
      const replay=port(before);assert.equal(replay.dispatch('you',withAllocation(invalid)).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
  }
  if (["ATTACK_SPLASH_OWN_BENCH","ATTACK_SPREAD_DAMAGE"].includes(e.plan.mechanic)) {
    const plan=e.plan,action=t.action||o.action;
    const pool=plan.mechanic==="ATTACK_SPLASH_OWN_BENCH"||plan.scope==="ownBench" ? attackingSide.bench :
      plan.scope==="bothExceptAttacker"?[...attackingSide.bench,defendingSide.active,...defendingSide.bench]:plan.scope==="bothBench"?[...attackingSide.bench,...defendingSide.bench]:plan.scope==="opponentBench"?defendingSide.bench:[defendingSide.active,...defendingSide.bench];
    const targets=pool.filter(card=>{
      if(plan.requiresDamage||plan.filter==='damaged')return card.damage>0;
      if(plan.filter==='specialEnergy')return card.energyCards.some(c=>c.isSpecial);
      if(plan.filter==='ex'||plan.filter==='exV'){const name=E.getReferenceEffectRecord(card)?.name||'';return name.endsWith('ex')||plan.filter==='exV'&&/V(?:MAX|STAR|-UNION)?$/.test(name);}
      return true;
    });
    const chosen=plan.count==null?targets.map(card=>card.id):o.action.targetIds;
    if(plan.discardBasicThreshold){
      const start=structuredClone(before),own=start.players[0];
      const index=own.discard.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.discardBasicType);
      assert(index>=0&&own.discard.filter(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.discardBasicType).length===plan.discardBasicThreshold);
      own.deck.push(...own.discard.splice(index,1));
      const trial=port(start);
      assert.equal(trial.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(start));
      const {targetIds,...withoutTargets}=action;
      assert(trial.dispatch('you',withoutTargets).ok);
      const end=trial.getSnapshot();
      assert(!end.history.slice(start.history.length).some(h=>h.details?.command==='DAMAGE'&&!h.details.reference));
    }
    if(plan.filter||plan.metric||plan.scope==='bothBench'||plan.ownDeckLimit!==undefined||plan.activeStatus||plan.extraEnergy||plan.discardStadiumAfterSpread){
      const expected=plan.metric==='opponentPrizesTaken'?plan.amount*(6-defendingSide.prizes):plan.amount;
      assert(chosen.every(id=>targets.some(c=>c.id===id)));
      if(plan.scope==='bothExceptAttacker'||plan.activeStatus)verifyPrintedAttack(before,after,e,expected);
      if(plan.activeNormalDamage){
        if(!chosen.includes(defendingSide.active.id))return {status:'BLOCKED',reason:'NO_ACTIVE_EX_SPREAD_FIXTURE'};
        verifyPrintedAttack(before,after,e,expected);
      }
      assert(chosen.filter(id=>!(plan.activeNormalDamage||plan.scope==='bothExceptAttacker'||plan.activeStatus)||id!==defendingSide.active.id).every(id=>effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===id&&ev.amount===expected)));
      const notChosen=pool.filter(c=>!chosen.includes(c.id)&&!(Number(e.damage)>0&&c.id===defendingSide.active.id));
      assert(notChosen.every(c=>!effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===c.id&&ev.amount>0)));
      if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
      if(plan.filter&&plan.count!==null){
        const wrong=pool.find(c=>!targets.includes(c));
        assert(wrong,'NO_FILTER_NEGATIVE_TARGET');
        const invalid=port(before),action=t.action||o.action;
        assert.equal(invalid.dispatch('you',{...action,targetIds:[wrong.id]}).ok,false);
        assert.deepEqual(B.canonical(invalid.getSnapshot()),B.canonical(before));
      }
    }
    if(plan.activeStatus){
      const statusIndex=effectEvents.findIndex(ev=>ev.command==='STATUS_CONDITION'&&ev.targetInstanceId===defendingSide.active.id&&ev.status===plan.activeStatus&&!ev.prevented);
      assert(statusIndex>=0);
      for(const targetId of chosen)assert(effectEvents.slice(0,statusIndex).some(ev=>ev.command==='DAMAGE'&&ev.targetInstanceId===targetId));
      const protectedState=structuredClone(before),protectedActive=protectedState.players[1].active;
      protectedActive.referenceProtection={opponentTurn:protectedState.turnNumber};
      const replay=port(protectedState);
      assert(replay.dispatch('you',action).ok);
      const changes=replay.getSnapshot().history.slice(protectedState.history.length);
      assert(!changes.some(ev=>ev.details?.command==='STATUS_CONDITION'&&ev.details.targetInstanceId===protectedActive.id&&!ev.details.prevented));
      assert(changes.some(ev=>ev.details?.command==='DAMAGE'&&defendingSide.bench.some(mon=>mon.id===ev.details.targetInstanceId)&&ev.details.amount===plan.amount));

    }
    if(plan.scope==='bothExceptAttacker'){
      assert(!effectEvents.some(ev=>ev.command==='DAMAGE'&&ev.targetInstanceId===attackingSide.active.id));
    }
    if(plan.ownDeckLimit!==undefined){
      const high=structuredClone(before),own=high.players[0];
      own.deck.push(own.discard.pop());
      const replay=port(high),{targetIds,...withoutTargets}=action;
      assert.equal(replay.dispatch('you',action).ok,false);
      assert.equal(JSON.stringify(B.canonical(replay.getSnapshot())),JSON.stringify(B.canonical(high)));
      assert.equal(replay.dispatch('you',withoutTargets).ok,true);
      const outcome=replay.getSnapshot();
      verifyPrintedAttack(high,outcome,e,Number(e.damage));
      assert.equal(JSON.stringify(outcome.players[1].bench),JSON.stringify(high.players[1].bench));
    }
    if(plan.extraEnergy||plan.discardStadiumAfterSpread){
      const baseline=structuredClone(before),own=baseline.players[0];
      if(plan.extraEnergy){
        const attached=own.active.energyCards,paid=new Set(exactBasicAttackPayment(attached,e.cost).map(c=>c.id));
        const extras=attached.filter(c=>!paid.has(c.id));
        assert(extras.length>=plan.extraEnergy);
        for(const card of extras.slice(plan.extraEnergy-1))own.deck.push(attached.splice(attached.indexOf(card),1)[0]);
        own.active.energies=attached.map(c=>c.energyType);
      }else{
        const discardIndex=effectEvents.findIndex(ev=>ev.command==='DISCARD'&&ev.cardIds?.includes(before.stadium.id));
        assert(discardIndex>=0&&chosen.every(id=>effectEvents.slice(0,discardIndex).some(ev=>ev.command==='DAMAGE'&&ev.targetInstanceId===id)));
        assert.equal(after.stadium,null);
        assert(after.players.find(side=>side.id===before.stadiumOwner).discard.some(c=>c.id===before.stadium.id));
        baseline.players.find(side=>side.id===baseline.stadiumOwner).discard.push(baseline.stadium);
        baseline.stadium=null;
        baseline.stadiumOwner=null;
      }
      const replay=port(baseline),{targetIds,...withoutTargets}=action;
      if(plan.extraEnergy)assert.equal(replay.dispatch('you',action).ok,false);
      assert(replay.dispatch('you',withoutTargets).ok);
      const outcome=replay.getSnapshot();
      verifyPrintedAttack(baseline,outcome,e,Number(e.damage));
      assert.equal(JSON.stringify(outcome.players[1].bench),JSON.stringify(baseline.players[1].bench));
    }
    assert(chosen.length>0);
    assert(chosen.every(id=>effectEvents.some(step=>step?.command==="DAMAGE"&&step.targetInstanceId===id
      &&(!plan.ignoreDefense||step.amount===plan.amount))));
    if(plan.recoil){
      if(!defendingSide.bench.length)return {status:'BLOCKED',reason:'NO_SPREAD_RECOIL_BENCH_FIXTURE'};
      assert.deepEqual(Array.from(chosen),[defendingSide.active,...defendingSide.bench].map(c=>c.id));
      verifyPrintedAttack(before,after,e,plan.amount);
      for(const mon of defendingSide.bench)assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===mon.id&&ev.amount===plan.amount));
      const hits=effectEvents.filter(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===attackingSide.active.id&&!ev.reference);
      assert.equal(hits.length,1);assert.equal(hits[0].amount,plan.recoil);
      assert(chosen.every(id=>effectEvents.some((ev,i)=>ev?.command==='DAMAGE'&&ev.targetInstanceId===id&&i<effectEvents.indexOf(hits[0]))));
      assert.deepEqual(S.identities(before),S.identities(after));
      assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
    }
    if(plan.counterUnit){
      assert.deepEqual(Array.from(chosen),[defendingSide.active.id]);
      assert(defendingSide.active.damage>0);
      verifyPrintedAttack(before,after,e,defendingSide.active.damage/10*plan.counterUnit);
      const replay=port(before),bench=defendingSide.bench[0];
      assert(bench);
      assert(replay.dispatch('you',{...action,targetIds:[bench.id]}).ok);
      assert(replay.getSnapshot().history.slice(before.history.length).some(step=>step.details?.command==='DAMAGE'&&step.details.targetInstanceId===bench.id&&step.details.amount===0));
    }
    if(plan.prizeUnit||plan.requiresDamage){
      const expected=plan.prizeUnit?(6-defendingSide.prizes)*plan.prizeUnit:plan.amount;
      const benchEvents=effectEvents.filter(step=>step?.command==='DAMAGE'&&targets.some(c=>c.id===step.targetInstanceId));
      assert.equal(benchEvents.length,chosen.length);
      assert(benchEvents.every(step=>chosen.includes(step.targetInstanceId)&&step.amount===expected));
      verifyPrintedAttack(before,after,e,Number(e.damage));
      const noBonus=JSON.parse(JSON.stringify(before)),other=noBonus.players[1];
      if(plan.requiresDamage){
        for(const mon of other.bench)mon.damage=0;
        const invalid=port(noBonus);assert.equal(invalid.dispatch('you',action).ok,false);
        assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(noBonus));
      }else{
        other.prizes++;other.prizeCards.push(other.hand.pop());
      }
      const replay=port(noBonus);
      const next=plan.requiresDamage?{...action,targetIds:[]}:action;
      assert(replay.dispatch('you',next).ok);
      assert(!replay.getSnapshot().history.slice(before.history.length).some(step=>step.details?.command==='DAMAGE'&&step.details.amount>0&&other.bench.some(mon=>mon.id===step.details.targetInstanceId)));
    }

    if(e.plan.discardAttached!==undefined){
      const plan=e.plan,action=t.action||o.action,attached=attackingSide.active.energyCards;
      const picked=plan.discardAttached==='all'?attached.filter(c=>!plan.type||c.energyType===plan.type).map(c=>c.id):action.selections.energy;
      if(plan.type&&plan.discardAttached==='all'){
        const retained=attached.filter(c=>c.energyType!==plan.type);assert(retained.length>0&&retained.every(c=>after.players[0].active.energyCards.some(x=>x.id===c.id)));
      }
      assert(picked.length>0&&new Set(picked).size===picked.length);
      assert(picked.every(id=>attached.some(c=>c.id===id)));
      assert(picked.every(id=>after.players[0].discard.some(c=>c.id===id)));
      const discardEvents=effectEvents.filter(ev=>ev?.command==='DISCARD'&&ev.sourceInstanceId===attackingSide.active.id);
      assert.deepEqual(Array.from(discardEvents).flatMap(ev=>Array.from(ev.cardIds)).sort(),Array.from(picked).sort());
      // Discard must precede the selected-target damage; printed Active
      // damage (the primary attack) is applied first when present.
      const lastDiscard=effectEvents.lastIndexOf(discardEvents.at(-1));
      assert(chosen.every(id=>effectEvents.some((ev,i)=>i>lastDiscard&&ev?.command==='DAMAGE'&&ev.targetInstanceId===id)));
      if(Number.isInteger(plan.discardAttached)){
        const invalid=port(before);
        assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,energy:[]}}).ok,false);
        assert.deepEqual(B.canonical(invalid.getSnapshot()),B.canonical(before));
      }
      const selectedActive=chosen.includes(defendingSide.active.id);
      if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
      else if(selectedActive)verifyPrintedAttack(before,after,e,plan.amount);
    }
  }
  if(e.plan.mechanic==='ATTACK_MOVE_BENCH_COUNTERS'){
    const plan=e.plan,action=t.action||o.action;
    const source=attackingSide.bench.find(c=>c.id===action.selections.counterSource[0]);
    const target=plan.targetActive?defendingSide.active:[defendingSide.active,...defendingSide.bench].find(c=>c.id===action.targetIds[0]);
    assert(source.damage>=40&&target);
    if(plan.team)assert(E.getReferenceEffectRecord(source).name.startsWith(plan.team+'の'));
    if(plan.prism)assert(hasPrism(E.getReferenceEffectRecord(source),plan.prism));
    assert.equal(after.players[0].bench.find(c=>c.id===source.id).damage,0);
    assert(effectEvents.some(step=>step?.command==='MOVE_DAMAGE_COUNTERS'&&step.sourceInstanceId===source.id&&step.targetInstanceId===target.id&&step.counterCount===source.damage/10));
    const invalid=port(before);
    assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,counterSource:[attackingSide.active.id]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    const blocked=JSON.parse(JSON.stringify(before)),side=blocked.players[1];
    [side.active,...side.bench].find(c=>c.id===target.id).referenceProtection={opponentTurn:blocked.turnNumber};
    const replay=port(blocked);
    assert(replay.dispatch('you',action).ok);
    assert.equal(replay.getSnapshot().players[0].bench.find(c=>c.id===source.id).damage,source.damage);
    assert(!replay.getSnapshot().history.slice(before.history.length).some(step=>step.details?.command==='MOVE_DAMAGE_COUNTERS'&&!step.details.reference));
  }
  if(e.plan.mechanic==='ATTACK_RETURN_ENERGY_SPREAD'){
    const plan=e.plan,action=t.action||o.action;
    const chosen=plan.optional?action.selections.energy:attackingSide.active.energyCards.map(c=>c.id);
    const selectedId=action.selections.returnTarget[0];
    assert(chosen.length>0&&selectedId);
    const returned=effectEvents.find(ev=>ev?.command==='RETURN_TO_DECK'&&ev.fromZone==='attached');
    assert(returned);assert.deepEqual(Array.from(returned.cardIds).sort(),Array.from(chosen).sort());
    assert(chosen.every(id=>after.players[0].deck.some(c=>c.id===id)));
    assert(effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference));
    if(plan.optional){
      verifyPrintedAttack(before,after,e,Number(e.damage));
      assert(defendingSide.bench.some(c=>c.id===selectedId));
      assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===selectedId&&ev.amount===plan.amount));
      const decline=port(before),bad={...action,selections:{...action.selections,energy:[],returnTarget:[],...(action.selections.returnMode?{returnMode:['skip']}:{})}};
      assert(decline.dispatch('you',bad).ok);
      assert(!decline.getSnapshot().history.slice(before.history.length).some(ev=>ev.details?.command==='RETURN_TO_DECK'&&ev.details.fromZone==='attached'));
    }else{
      assert.equal(chosen.length,attackingSide.active.energyCards.length);
      if(selectedId===defendingSide.active.id)verifyPrintedAttack(before,after,e,plan.amount);
      else assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===selectedId&&ev.amount===plan.amount));
    }
    const invalid=port(before);
    assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,returnTarget:[attackingSide.active.id]}}).ok,false);
    assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='ATTACK_RECYCLE_BASIC_ENERGY'){
    const plan=e.plan,action=t.action||o.action;
    const matches=c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type;
    const chosen=Array.from(attackingSide.discard.filter(matches),c=>c.id);
    assert(chosen.length>0);
    const reveal=effectEvents.findIndex(step=>step?.command==='REVEAL'&&step.fromZone==='discard');
    const move=effectEvents.findIndex(step=>step?.command==='RETURN_TO_DECK'&&step.fromZone==='discard');
    assert(reveal>=0&&move>reveal);
    assert.deepEqual(Array.from(effectEvents[reveal].cardIds),chosen);
    assert.deepEqual(Array.from(effectEvents[move].cardIds),chosen);
    assert(effectEvents.slice(move+1).some(step=>step?.command==='SHUFFLE_DECK'&&!step.reference));
    assert(chosen.every(id=>after.players[0].deck.some(c=>c.id===id)&&!after.players[0].discard.some(c=>c.id===id)));
    if(plan.counters){
      assert(effectEvents.slice(reveal+1,move).some(step=>step?.command==='PLACE_DAMAGE_COUNTERS'&&step.targetInstanceId===action.targetIds[0]&&step.counterCount===chosen.length*plan.unit));
      const invalid=port(before),bad={...action,targetIds:[attackingSide.active.id]};
      assert.equal(invalid.dispatch('you',bad).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }else verifyPrintedAttack(before,after,e,chosen.length*plan.unit);
  }
  if(e.plan.mechanic==='ATTACK_CONDITIONAL_DAMAGE_PROTECTION'){
    const plan=e.plan,source=after.players[0].active,baseline=structuredClone(after);
    assert.equal(source.referenceBasicDamageProtection.turn,before.turnNumber+1);
    delete baseline.players[0].active.referenceBasicDamageProtection;
    if(plan.allAttackers)assert.equal(source.referenceBasicDamageProtection.allAttackers,true);
    else if(plan.prism)assert.equal(source.referenceBasicDamageProtection.prism,plan.prism);
    else if(plan.attackerCondition)assert.equal(source.referenceBasicDamageProtection.attackerCondition,plan.attackerCondition);
    else if(plan.evolvedOnly){assert.equal(source.referenceBasicDamageProtection.evolvedOnly,true);if(plan.reduction)assert.equal(source.referenceBasicDamageProtection.reduction,plan.reduction);}
    else assert.equal(source.referenceBasicDamageProtection.threshold,plan.threshold);
    const attacker=E.getReferenceEffectRecord(baseline.players[1].active);
    if(plan.evolvedOnly&&attacker.facts.stage<1)return {status:'BLOCKED',reason:'NO_EVOLVED_ATTACKER_PROOF'};
    const guarded=structuredClone(after);
    if(plan.attackerCondition==='burned'){
      for(const state of [baseline,guarded]){
        const target=state.players[1].active;target.statusCondition='BURNED';delete target.statusConditionInfo;delete target.referenceExtraStatuses;
      }
    }
    const actions=E.getLegalActions(baseline,'ai').actions.filter(a=>a.type==='attack_turn'&&attacker.attacks[a.attackIndex].plan.mechanic==='VANILLA_DAMAGE');
    const hit=(state,action)=>{const replay=port(state);if(!replay.dispatch('ai',action).ok)return undefined;return replay.getSnapshot().history.slice(state.history.length).find(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===source.id)?.details.amount;};
    let tested=false;
    for(const action of actions){
      const normal=hit(baseline,action);if(!(normal>0))continue;
      const expected=plan.reduction?Math.max(0,normal-plan.reduction):(plan.allAttackers||plan.attackerCondition|| (plan.prism?hasPrism(attacker,plan.prism):plan.evolvedOnly||normal<=plan.threshold))?0:normal;
      assert.equal(hit(guarded,action),expected);assert.equal(hit({...guarded,turnNumber:guarded.turnNumber+2},action),normal);
      if(expected<normal)tested=true;
      if(plan.attackerCondition==='burned'){
        const clear=structuredClone(guarded),target=clear.players[1].active;
        target.statusCondition=null;delete target.statusConditionInfo;delete target.referenceExtraStatuses;
        const clearBaseline=structuredClone(clear);delete clearBaseline.players[0].active.referenceBasicDamageProtection;
        const unprotected=hit(clearBaseline,action);assert(unprotected>0);assert.equal(hit(clear,action),unprotected);
      }
    }
    if(!tested)return {status:'BLOCKED',reason:'NO_CONDITIONAL_PROTECTION_POSITIVE_PROOF'};
    if(plan.previousNamedAttack){
      const state=structuredClone(before),own=state.players[0],printed=E.getReferenceEffectRecord(own.active);
      const previous=printed.attacks.find(a=>a.name===plan.previousNamedAttack);
      if(!previous)return {status:'BLOCKED',reason:'NO_PREVIOUS_PROTECTION_ATTACK_PRINT'};
      state.history.unshift({turnNumber:state.turnNumber-2,player:own.id,type:'attack',
        details:{effectId:previous.effectId,referenceOfficialCardId:printed.officialCardId}});
      const locked=port(state);
      assert.equal(locked.dispatch('you',t.action||o.action).ok,false);
      assert.equal(JSON.stringify(locked.getSnapshot()),JSON.stringify(state));
    }
    if(plan.attackerCondition==='ability'){
      const negative=structuredClone(after),side=negative.players[1];
      const i=side.bench.findIndex(c=>{const printed=E.getReferenceEffectRecord(c);return !printed.abilities.length&&printed.attacks.some(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);});
      if(i<0)return {status:'BLOCKED',reason:'NO_NON_ABILITY_NEGATIVE_PROOF'};
      [side.active,side.bench[i]]=[side.bench[i],side.active];
      const rec=E.getReferenceEffectRecord(side.active);
      const reply=rec.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0);
      if(!reply||rec.abilities.length)return {status:'BLOCKED',reason:'NO_NON_ABILITY_NEGATIVE_ATTACK'};
      side.deck.push(...side.bench[i].energyCards.splice(0));
      side.bench[i].energies=[];
      if(!payExactFixtureAttack(side,side.active,reply))return {status:'BLOCKED',reason:'NO_GUARD_NEGATIVE_PAYMENT'};
      const control=structuredClone(negative);
      delete control.players[0].active.referenceBasicDamageProtection;
      const move=E.getLegalActions(control,'ai').actions.find(a=>a.type==='attack_turn'&&rec.attacks[a.attackIndex].plan?.mechanic==='VANILLA_DAMAGE');
      if(!move)return {status:'BLOCKED',reason:'NO_NON_ABILITY_NEGATIVE_ATTACK'};
      const normal=hit(control,move);assert(normal>0);assert.equal(hit(negative,move),normal);
    }
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
  }
  if(e.plan.mechanic==='ATTACK_PEEK_OPTIONAL_DISCARD'){
    const own=before.players[0],action=t.action||o.action,top=own.deck[0];
    if(!top)return {status:'BLOCKED',reason:'NO_PEEK_CARD_FIXTURE'};
    const make=peekDiscard=>({...action,selections:{...action.selections,peekDiscard}});
    for(const selected of [[],[top.id]]){
     const replay=port(before);assert(replay.dispatch('you',make(selected)).ok);
     const end=replay.getSnapshot(),side=end.players[0],events=end.history.slice(before.history.length).map(h=>h.details);
     assert.deepEqual(side.deck.map(c=>c.id),own.deck.slice(selected.length).map(c=>c.id));
     if(selected.length)assert(side.discard.some(c=>c.id===top.id));
     else assert(!side.discard.some(c=>c.id===top.id));
     assert(!events.some(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference));
     assert.deepEqual(S.identities(before),S.identities(end));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
    }
    for(const selected of [[top.id,top.id],[own.active.id],...(own.deck.length>1?[[own.deck[1].id]]:[])]){
      const replay=port(before);assert.equal(replay.dispatch('you',make(selected)).ok,false);assert.deepEqual(replay.getSnapshot(),before);
    }
  }
  if(e.plan.mechanic==='ATTACK_RETURN_DEFENDER_ENERGY'){
    const plan=e.plan,action=t.action||o.action,target=before.players[1].active,pool=target.energyCards.filter(c=>!c.isSpecial),picked=pool.slice(0,plan.count).map(c=>c.id);
    assert.equal(picked.length,plan.count);assert(pool.length>plan.count);
    const make=energy=>({...action,selections:{...action.selections,energy}});
    if(plan.stage!==undefined){
      assert.equal(E.getReferenceEffectRecord(target).facts.stage,plan.stage);
      const negative=structuredClone(before),side=negative.players[1],index=side.bench.findIndex(c=>E.getReferenceEffectRecord(c).facts.stage!==plan.stage);
      if(index<0)return {status:'BLOCKED',reason:'NO_STAGE_RETURN_NEGATIVE_DEFENDER'};
      [side.active,side.bench[index]]=[side.bench[index],side.active];
      const wrong=port(negative);assert.equal(wrong.dispatch('you',make(picked)).ok,false);assert.equal(JSON.stringify(wrong.getSnapshot()),JSON.stringify(negative));
      assert(wrong.dispatch('you',make([])).ok);assert(!wrong.getSnapshot().history.slice(negative.history.length).some(h=>h.details?.command==='RETURN_TO_HAND'&&h.details.fromZone==='attached'));
    }
    for(const chosen of [[],picked]){
      const replay=port(before);assert(replay.dispatch('you',make(chosen)).ok);
      const end=replay.getSnapshot(),side=end.players[1];
      verifyPrintedAttack(before,end,e,Number(e.damage));
      assert(chosen.every(id=>side[plan.zone].some(c=>c.id===id)));
      assert.deepEqual(Array.from(side.active.energyCards,c=>c.id),Array.from(target.energyCards.filter(c=>!chosen.includes(c.id)),c=>c.id));
      const events=end.history.slice(before.history.length).map(h=>h.details);
      assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,chosen.length&&plan.zone==='deck'?1:0);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    for(const energy of [[picked[0],picked[0]],[target.id],pool.map(c=>c.id),...(plan.count>1?[[picked[0]]]:[])]){
      const replay=port(before);assert.equal(replay.dispatch('you',make(energy)).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='ATTACK_DISCARD_SELECTED_OPPONENT_TOOLS'){
    const action=t.action||o.action,owner=before.players[1],pool=[owner.active,...owner.bench].flatMap(c=>c.tools);
    assert(pool.length>=2);
    const make=tools=>({...action,selections:{...action.selections,tools}});
    for(const chosen of [[],[pool[0].id],pool.slice(0,2).map(c=>c.id)]){
      const replay=port(before);assert(replay.dispatch('you',make(chosen)).ok);
      const end=replay.getSnapshot(),side=end.players[1];
      assert(chosen.every(id=>side.discard.some(c=>c.id===id)));
      assert.deepEqual([side.active,...side.bench].flatMap(c=>c.tools.map(x=>x.id)).sort(),pool.filter(c=>!chosen.includes(c.id)).map(c=>c.id).sort());
      assert.deepEqual(S.identities(before),S.identities(end));assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
    }
    for(const tools of [[pool[0].id,pool[0].id],[owner.active.id]]){
      const replay=port(before);assert.equal(replay.dispatch('you',make(tools)).ok,false);assert.deepEqual(replay.getSnapshot(),before);
    }
  }
  if(e.plan.mechanic==='ATTACK_DISCARD_OPPONENT_ATTACHMENTS'){
    const targets=[defendingSide.active,...defendingSide.bench];
    const removed=targets.flatMap(c=>[...c.energyCards.filter(a=>a.isSpecial),...(e.plan.tools?c.tools:[])]).map(c=>c.id);
    const returned=effectEvents.filter(ev=>ev?.command==='DISCARD'&&ev.fromZone==='attached').flatMap(ev=>ev.cardIds);
    assert(removed.length>0);
    assert.deepEqual(Array.from(returned).sort(),removed.sort());
    assert(removed.every(id=>after.players[1].discard.some(c=>c.id===id)));
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    const protectedGame=JSON.parse(JSON.stringify(before)),other=protectedGame.players[1],protectedId=other.active.id;
    other.active.referenceProtection={opponentTurn:protectedGame.turnNumber};
    const replay=port(protectedGame);
    assert(replay.dispatch('you',t.action||o.action).ok);
    const target=replay.getSnapshot().players[1].active;
    assert.equal(target.id,protectedId);
    assert.deepEqual(Array.from(target.energyCards,c=>c.id),Array.from(other.active.energyCards,c=>c.id));
  }
  if(e.plan.mechanic==="PHANTOM"&&e.plan.counterCount) {
    const allocation=o.action.selections.allocation;
    assert.equal(Object.values(allocation).reduce((sum,count)=>sum+count,0),e.plan.counterCount);
    for(const [id,count] of Object.entries(allocation))
      if(count) assert(effectEvents.some(step=>step?.command==="PLACE_DAMAGE_COUNTERS"&&step.targetInstanceId===id&&step.counterCount===count));
  }
  if (e.plan.mechanic === "ATTACK_PRIZE_BONUS_RECOIL") {
    verifyPrintedAttack(before,after,e,e.plan.base+(6-defendingSide.prizes)*e.plan.unit);
    assert(effectEvents.some(step=>step?.command==="DAMAGE"&&step.targetInstanceId===attackingSide.active.id&&step.amount===e.plan.recoil));
  }
  if (e.plan.mechanic === "CONTEXT_ATTACK_BONUS") {
    const print=E.getReferenceEffectRecord(defendingSide.active);
    const conditions={
      opponentPoisoned:defendingSide.active.statusCondition==="POISONED",ownPoisoned:attackingSide.active.statusCondition==="POISONED",
      ownDamaged:attackingSide.active.damage>0,ownTool:!!attackingSide.active.tools.length,opponentTool:!!defendingSide.active.tools.length,
      ownMorePrizes:attackingSide.prizes>defendingSide.prizes,opponentPrizes:defendingSide.prizes<=e.plan.threshold,
      opponentHand:defendingSide.hand.length<=e.plan.threshold,opponentStage:print.facts.stage===e.plan.threshold,
      extraEnergy:attackingSide.active.energyCards.length>=e.cost.length+e.plan.threshold,
      ownEnergyType:attackingSide.active.energyCards.some(card=>card.energyType===e.plan.type),
    };
    verifyPrintedAttack(before,after,e,e.plan.base+(conditions[e.plan.predicate]?e.plan.bonus:0));
  }
  if(e.plan.mechanic==='TRAINER_TOP_SELECT_DISCARD'){
    const action=t.action||o.action,plan=e.plan,own=before.players[0],resolved=after.players[0],selected=action.selections.cards;
    const top=own.deck.slice(0,plan.limit),count=Math.min(plan.amount,top.length),rest=top.filter(c=>!selected.includes(c.id));
    assert.equal(selected.length,count);assert.equal(new Set(selected).size,count);
    assert(selected.every(id=>top.some(c=>c.id===id)&&resolved.hand.some(c=>c.id===id)));
    assert(rest.every(c=>resolved.discard.some(x=>x.id===c.id)));
    assert.deepEqual(resolved.deck.map(c=>c.id),own.deck.slice(top.length).map(c=>c.id));
    assert(effectEvents.some(ev=>ev?.command==='ADD_TO_HAND'&&ev.privateTo==='you'&&selected.every(id=>ev.cardIds?.includes(id))));
    assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&rest.every(c=>ev.cardIds?.includes(c.id))));
    assert(!effectEvents.some(ev=>ev?.command==='REVEAL'&&!ev.reference));
    assert(!effectEvents.some(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference));
    const invalid=own.deck[plan.limit];
    if(invalid&&count){
      const replay=port(before),bad=[invalid.id,...selected.slice(1)];
      assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,cards:bad}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    if(count){
      const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,cards:[]}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    const short=JSON.parse(JSON.stringify(before)),side=short.players[0];
    side.discard.push(...side.deck.splice(1));
    const replay=port(short),one=side.deck.map(c=>c.id);
    assert(replay.dispatch('you',{...action,selections:{...action.selections,cards:one}}).ok);
    const end=replay.getSnapshot();assert(one.every(id=>end.players[0].hand.some(c=>c.id===id)));assert.equal(end.players[0].deck.length,0);
    assert.deepEqual(S.identities(short),S.identities(end));
  }
  if(["TRAINER_TOP_TYPED_SEARCH","TRAINER_TOP_POKEMON_TRAINER"].includes(e.plan.mechanic)){
    const action=t.action||o.action,plan=e.plan,own=before.players[0],resolved=after.players[0],chosen=action.selections.cards;
    const window=own.deck.slice(0,plan.limit),category=c=>plan.mechanic==="TRAINER_TOP_TYPED_SEARCH"?(c.kind==="pokemon"&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type)?"pokemon":c.kind==="energy"&&!c.isSpecial&&c.energyType===plan.type?"energy":null):c.kind==="pokemon"?"pokemon":["item","supporter","tool","stadium"].includes(E.getReferenceEffectRecord(c)?.category)?"trainer":null;
    assert(chosen.length>0&&chosen.length<=plan.amount);
    assert(chosen.every(id=>window.some(c=>c.id===id&&category(c))));
    if(plan.mechanic==="TRAINER_TOP_POKEMON_TRAINER")assert.equal(new Set(chosen.map(id=>category(window.find(c=>c.id===id)))).size,chosen.length);
    assert(chosen.every(id=>resolved.hand.some(c=>c.id===id)));
    assert.deepEqual(resolved.deck.map(c=>c.id).sort(),own.deck.filter(c=>!chosen.includes(c.id)).map(c=>c.id).sort());
    assert(effectEvents.some(ev=>ev?.command==="SHUFFLE_DECK"&&!ev.reference));
    assert(effectEvents.some(ev=>ev?.command==="REVEAL"&&chosen.every(id=>ev.cardIds?.includes(id))));
    const outside=own.deck.slice(plan.limit).find(category)||own.deck[plan.limit];
    if(outside){const replay=port(before);assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,cards:[outside.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
    const skipped=port(before);
    assert(skipped.dispatch("you",{...action,selections:{...action.selections,cards:[]}}).ok);
    assert.deepEqual(skipped.getSnapshot().players[0].deck.map(c=>c.id).sort(),own.deck.map(c=>c.id).sort());
  }
  if(e.plan.mechanic==="ATTACK_DISCARD_TOOL_BEFORE_DAMAGE"){
    const tools=before.players[1].active.tools.map(c=>c.id);
    assert(tools.length>0);
    assert(tools.every(id=>after.players[1].discard.some(c=>c.id===id)));
    const discardIndex=effectEvents.findIndex(ev=>ev?.command==="DISCARD"&&tools.every(id=>ev.cardIds?.includes(id)));
    const damageIndex=effectEvents.findIndex(ev=>ev?.command==="DAMAGE"&&ev.targetInstanceId===before.players[1].active.id);
    assert(discardIndex>=0&&damageIndex>discardIndex);
    verifyPrintedAttack(before,after,e,Number(e.damage));
    if(e.plan.specialEnergy){
      const special=before.players[1].active.energyCards.filter(c=>c.isSpecial).map(c=>c.id);
      const basic=before.players[1].active.energyCards.filter(c=>!c.isSpecial).map(c=>c.id);
      assert(special.length&&basic.length);
      assert(special.every(id=>after.players[1].discard.some(c=>c.id===id)));
      assert(basic.every(id=>after.players[1].active.energyCards.some(c=>c.id===id)));
      assert(effectEvents[discardIndex].cardIds.every(id=>tools.includes(id)||special.includes(id)));
      assert(special.every(id=>effectEvents[discardIndex].cardIds.includes(id)));
    }
    if(e.plan.paralyzeOnDiscard){
      assert(after.history.slice(before.history.length).some(h=>h.details?.command==='STATUS_CONDITION'&&h.details.targetInstanceId===before.players[1].active.id&&h.details.status==='PARALYZED'&&!h.details.prevented));
      const none=structuredClone(before),side=none.players[1];
      side.hand.push(...side.active.tools.splice(0));
      const trial=port(none);assert(trial.dispatch('you',t.action||o.action).ok);
      const end=trial.getSnapshot();verifyPrintedAttack(none,end,e,Number(e.damage));
      assert(!end.history.slice(none.history.length).some(h=>h.details?.command==='STATUS_CONDITION'&&h.details.targetInstanceId===side.active.id&&h.details.status==='PARALYZED'&&!h.details.prevented));
      assert.deepEqual(S.identities(none),S.identities(end));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
    }
  }
  if(e.plan.mechanic==="RECOVER_NON_RULE_AND_ENERGY"){
    const action=t.action||o.action,chosen=action.selections.cards,own=before.players[0],resolved=after.players[0];
    assert(chosen.length>0&&chosen.length<=e.plan.amount);
    assert(chosen.every(id=>own.discard.some(c=>c.id===id&&(c.kind==="pokemon"?!E.getReferenceEffectRecord(c).facts.rulePokemon:c.kind==="energy"&&!c.isSpecial))));
    assert(chosen.every(id=>resolved.hand.some(c=>c.id===id)&&!resolved.discard.some(c=>c.id===id)));
    const replay=port(before),invalid=own.discard.find(c=>!chosen.includes(c.id)&&(c.kind==="pokemon"?E.getReferenceEffectRecord(c).facts.rulePokemon:c.kind!=="energy"||c.isSpecial));
    if(invalid){assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,cards:[invalid.id]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==="HEAL_LOW_HP_FULL"){
    const action=t.action||o.action,ident=action.selections.cards[0];
    const mon=[before.players[0].active,...before.players[0].bench].find(c=>c.id===ident);
    const healed=[after.players[0].active,...after.players[0].bench].find(c=>c.id===ident);
    assert(mon.damage>0&&mon.hp-mon.damage<=e.plan.threshold);
    assert.equal(healed.damage,0);
    const replayState=structuredClone(before);
    const target=[replayState.players[0].active,...replayState.players[0].bench].find(c=>c.id===ident);
    target.damage=0;
    const replay=port(replayState),snapshot=replay.getSnapshot();
    assert.equal(replay.dispatch("you",action).ok,false);assert.deepEqual(replay.getSnapshot(),snapshot);
  }
  if(["ATTACK_EVOLUTION_BONUS_DISCARD","ATTACK_PRIZE_BONUS_DISCARD"].includes(e.plan.mechanic)){
    const own=before.players[0],resolved=after.players[0],plan=e.plan;
    const evolved=E.getReferenceEffectRecord(before.players[1].active).facts.stage>0;
    const action=t.action||o.action;
    const chosen=plan.mechanic==="ATTACK_EVOLUTION_BONUS_DISCARD"?(evolved?own.active.energyCards.map(c=>c.id):[]):action.selections.energy;
    assert(chosen.every(id=>resolved.discard.some(c=>c.id===id)&&!resolved.active.energyCards.some(c=>c.id===id)));
    const bonus=plan.mechanic==="ATTACK_EVOLUTION_BONUS_DISCARD"?(evolved?plan.bonus:0):(6-before.players[1].prizes)*plan.unit;
    verifyPrintedAttack(before,after,e,plan.base+bonus);
    if(plan.mechanic==="ATTACK_PRIZE_BONUS_DISCARD")assert.equal(chosen.length,Math.min(1,own.active.energyCards.length));
  }
  if (e.plan.mechanic === "CONDITIONAL_ATTACK_BONUS") {
    const print = E.getReferenceEffectRecord(defendingSide.active);
    const conditions = {
      opponentEx: print.name.endsWith("ex"),
      opponentExOrV: print.name.endsWith("ex") || /V(?:MAX|STAR|-UNION)?$/.test(print.name),
      opponentEvolved: print.facts.stage > 0,
      opponentDamaged: defendingSide.active.damage > 0,
      ownBenchDamaged: attackingSide.bench.some(card => card.damage > 0),
    };
    verifyPrintedAttack(before, after, e, e.plan.base + (conditions[e.plan.predicate] ? e.plan.bonus : 0));
  }
  if (e.plan.mechanic === "FIXED_COIN_HITS" && Object.hasOwn(e.plan, "base")) {
    const tosses = effectEvents.filter(event => event?.command === "COIN_FLIP" && typeof event.heads === "boolean");
    assert.equal(tosses.length, e.plan.flips);
    verifyPrintedAttack(before, after, e, e.plan.base + tosses.filter(toss => toss.heads).length * e.plan.unit);
  }
  if(e.plan.mechanic==='MASS_COUNT_COIN_DAMAGE'){
    const plan=e.plan,action=t.action||o.action,[own,other]=before.players;
    assert([own.active,other.active].every(c=>c.energyCards.every(a=>!a.isSpecial)));
    const count=plan.metric==='fixed'?3:plan.metric==='ownNamedBoard'?
      [own.active,...own.bench].filter(c=>E.getReferenceEffectRecord(c).name.includes(plan.name)).length:
      plan.metric==='ownTypedBoard'?[own.active,...own.bench].filter(c=>E.getReferenceEffectRecord(c).facts.types.includes(plan.type)).length:
      plan.metric==='ownTypedEnergy'?own.active.energyCards.filter(c=>c.energyType===plan.type).length:
      plan.metric==='bothActiveEnergy'?own.active.energyCards.length+other.active.energyCards.length:other.bench.length;
    assert(count>0);
    const seeds=new Map();
    for(let seed=0;seed<20000&&seeds.size<Math.min(count+1,4);seed++){
      let state=seed,hits=0;
      for(let i=0;i<count;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;if(plan.tails?state>=0x80000000:state<0x80000000)hits++;}
      if(!seeds.has(hits))seeds.set(hits,seed);
    }
    assert(seeds.size>=2);
    if(plan.metric==='fixed')assert.equal(seeds.size,4);
    for(const [hits,seed] of seeds){
      const start={...before,referenceRngState:seed},replay=port(start);
      const selected=plan.selectedTarget?{...action,targetIds:[other.active.id]}:action;
      assert(replay.dispatch('you',selected).ok);
      const end=replay.getSnapshot(),flips=end.history.slice(start.history.length).map(x=>x.details).filter(x=>x?.command==='COIN_FLIP'&&typeof x.heads==='boolean');
      assert.equal(flips.length,count);
      let state=seed;
      for(const toss of flips){state=(Math.imul(state,1664525)+1013904223)>>>0;assert.equal(toss.heads,state<0x80000000);}
      const amount=plan.base+(plan.bonuses?plan.bonuses[hits]:hits*plan.unit);
      verifyPrintedAttack(start,end,e,amount);
      if(plan.selectedTarget){
        const bench=other.bench.find(c=>{const r=E.getReferenceEffectRecord(c);return !r.facts.teraBenchProtection&&!r.abilities.length;});
        assert(bench);
        const targetTrial=port(start),targetAction={...action,targetIds:[bench.id]};
        assert(targetTrial.dispatch('you',targetAction).ok);
        const outcome=targetTrial.getSnapshot(),events=outcome.history.slice(start.history.length).map(ev=>ev.details);
        assert(events.some(d=>d?.command==='DAMAGE'&&d.targetInstanceId===bench.id&&d.amount===amount));
        assert(!events.some(d=>d?.command==='DAMAGE'&&d.targetInstanceId===other.active.id));
        assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(outcome)));
        assert(targetTrial.restoreSession(targetTrial.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(targetTrial.getSnapshot()),JSON.stringify(outcome));
      }
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(),end);
    }
  }
  if(e.plan.mechanic==='ATTACK_ATTACHED_ENERGY_COINS'){
    const action=t.action||o.action;
    const energies=before.players[0].active.energyCards;
    assert(energies.length>=2&&energies.every(c=>!c.isSpecial));
    for(const seed of [0,682]){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(event=>event.details);
      const actual=events.filter(event=>event?.command==='COIN_FLIP'&&typeof event.heads==='boolean');
      let state=seed,heads=0;
      assert.equal(actual.length,energies.length);
      for(const toss of actual){
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        const expected=state<0x80000000;
        assert.equal(toss.heads,expected);
        if(expected)heads++;
      }
      verifyPrintedAttack(start,end,e,heads*e.plan.unit);
    }
  }
  if(e.plan.mechanic==='ATTACK_NEXT_INCOMING_BOOST'){
    const q=e.plan,action=t.action||o.action,side=q.side==='own'?0:1,holder=after.players[side].active;
    if(holder?.id!==before.players[side].active.id)return {status:'BLOCKED',reason:'NO_SURVIVING_INCOMING_BOOST_TARGET'};
    const turn=before.turnNumber+(q.side==='own'?1:2);
    assert.deepEqual(JSON.parse(JSON.stringify(holder.referenceIncomingDamageBoost)),{turn,amount:q.amount});
    assert(effectEvents.some(ev=>ev?.command==='ADD_STATE'&&ev.mechanic===q.mechanic&&ev.targetInstanceId===holder.id&&ev.turn===turn&&ev.amount===q.amount));
    if(q.retreatLock)assert.equal(holder.referenceCannotRetreatTurn,before.turnNumber+1);
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    let start=structuredClone(after);
    if(q.side==='opponent'){
      const next=port(start);assert(next.dispatch('ai',{type:'end_turn'}).ok);start=next.getSnapshot();
    }
    assert.equal(start.turnNumber,turn);
    const actor=q.side==='own'?'ai':'you',attackerSide=1-side,attacker=start.players[attackerSide],target=start.players[side].active;
    if(target?.id!==holder.id)return {status:'BLOCKED',reason:'INCOMING_BOOST_TARGET_CHANGED'};
    const printed=E.getReferenceEffectRecord(attacker.active),attack=q.side==='own'?positiveRetaliationReply(printed,E.getReferenceEffectRecord(target)):printed.attacks.find(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0)||printed.attacks.find(a=>a.effectId===e.effectId&&Number(a.damage)>0);
    if(!attack||!payExactFixtureAttack(attacker,attacker.active,attack))return {status:'BLOCKED',reason:'NO_INCOMING_BOOST_FOLLOW_PAYMENT'};
    const idx=printed.attacks.indexOf(attack),normal=fixtureTypeDamage(attack,printed,E.getReferenceEffectRecord(target));
    if(normal<=0)return {status:'BLOCKED',reason:'NO_POSITIVE_INCOMING_BOOST_HIT'};
    const plain=structuredClone(start);delete plain.players[side].active.referenceIncomingDamageBoost;
    for(const mode of ['active','absent','expired']){
      const state=structuredClone(mode==='absent'?plain:start);
      if(mode==='expired')state.players[side].active.referenceIncomingDamageBoost.turn--;
      const replay=port(state),follow=E.getLegalActions(state,actor).actions.find(a=>a.type==='attack_turn'&&a.attackIndex===idx);
      if(!follow)return {status:'BLOCKED',reason:'NO_LEGAL_INCOMING_BOOST_FOLLOW_ATTACK'};
      assert(replay.dispatch(actor,follow).ok);
      const end=replay.getSnapshot(),events=end.history.slice(state.history.length);
      assert(events.some(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===holder.id&&h.details.amount===normal+(mode==='active'?q.amount:0)));
      assert.deepEqual(Array.from(S.identities(state)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    if(q.side==='opponent'){
      const shield=structuredClone(before);shield.players[1].active.referenceProtection={opponentTurn:shield.turnNumber};
      const denied=port(shield);assert(denied.dispatch('you',action).ok);
      assert(!denied.getSnapshot().players[1].active.referenceIncomingDamageBoost);
    }
  }
  if(e.plan.mechanic==='ATTACK_NEXT_HIT_RETALIATION'){
    verifyPrintedAttack(before,after,e,Number(e.damage));
    const holder=after.players[0].active,attacker=after.players[1].active;
    if(holder?.id!==before.players[0].active.id||attacker?.id!==before.players[1].active.id)return {status:'BLOCKED',reason:'NO_SURVIVING_RETALIATION_FIXTURE'};
    assert.equal(holder.referenceNextHitRetaliation.turn,after.turnNumber);
    const print=E.getReferenceEffectRecord(attacker);
    const actions=E.getLegalActions(after,'ai').actions.filter(a=>a.type==='attack_turn'&&print.attacks[a.attackIndex].plan.mechanic==='VANILLA_DAMAGE'&&Number(print.attacks[a.attackIndex].damage)>0);
    const action=actions.find(a=>{
      const trial=port(after);if(!trial.dispatch('ai',a).ok)return false;
      return trial.getSnapshot().history.slice(after.history.length).some(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===holder.id&&h.details.amount>0);
    });
    if(!action)return {status:'BLOCKED',reason:'NO_POSITIVE_RETALIATION_REPLY_FIXTURE'};
    for(const active of [true,false]){
      const start=JSON.parse(JSON.stringify(after));
      if(!active)start.players[0].active.referenceNextHitRetaliation.turn--;
      const replay=port(start);assert(replay.dispatch('ai',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(h=>h.details);
      const hit=events.find(h=>h?.command==='DAMAGE'&&h.targetInstanceId===holder.id&&h.amount>0);
      if(!hit)return {status:'BLOCKED',reason:'NO_POSITIVE_RETALIATION_DAMAGE'};
      const reaction=events.find(h=>h?.mechanic==='ATTACK_NEXT_HIT_RETALIATION'&&h.targetInstanceId===attacker.id&&h.counterCount>0);
      assert.equal(Boolean(reaction),active);
      if(active)assert.equal(reaction.counterCount,e.plan.reflect?hit.amount/10:e.plan.counterCount);
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='ATTACK_COIN_DECK_SELECT'){
    const action=t.action||o.action,q=e.plan,eligible=c=>q.mode==='hand'||(q.mode==='bench'?c.kind==='pokemon':c.kind==='energy'&&!c.isSpecial&&(!q.type||c.energyType===q.type));
    const expectedSeeds=q.single||q.allFlips?2:3;
    const seeds=new Map();for(let seed=0;seed<100000&&seeds.size<expectedSeeds;seed++){
      let state=seed,n=0;
      if(q.allFlips){let all=true;for(let i=0;i<q.allFlips;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;all=all&&state<0x80000000;}n=Number(all);}
      else if(q.single)n=Number(((Math.imul(state,1664525)+1013904223)>>>0)<0x80000000);
      else while((state=(Math.imul(state,1664525)+1013904223)>>>0)<0x80000000&&n<3)n++;
      if(n<=2&&!seeds.has(n))seeds.set(n,seed);
    }
    assert.equal(seeds.size,expectedSeeds);
    for(const [heads,seed] of seeds){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      let end=replay.getSnapshot(),choice=end.pendingReferenceChoice;
      const steps=end.history.slice(start.history.length).map(h=>h.details);
      const rolls=steps.filter(h=>h?.command==='COIN_FLIP'&&typeof h.heads==='boolean');
      assert.equal(rolls.length,q.allFlips|| (q.single?1:heads+1));
      if(q.allFlips)assert.equal(Number(rolls.every(h=>h.heads)),heads);
      if(heads===0){assert(!choice);assert(!steps.some(h=>h?.command==='SHUFFLE_DECK'));continue;}
      assert.equal(choice?.remaining,heads);
      assert.deepEqual(Array.from(choice.options),[...end.players[0].deck.filter(eligible).map(c=>c.id),null]);
      assert.equal(replay.getView('ai').pendingReferenceChoice.options,undefined);
      const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.deepEqual(replay.getSnapshot(),end);
      assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:'forged'}).ok,false);
      assert.deepEqual(replay.getSnapshot(),end);
      const chosen=[];
      while(choice){
        const selected=q.mode==='bench'?choice.options.find(ident=>end.players[0].deck.some(c=>c.id===ident&&E.getReferenceEffectRecord(c)?.facts.stage>0)):choice.options[0];
        assert(selected!=null);chosen.push(selected);
        assert(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:selected}).ok);
        end=replay.getSnapshot();choice=end.pendingReferenceChoice;
      }
      assert.equal(chosen.length,Math.min(heads,start.players[0].deck.filter(eligible).length));
      const destination=q.mode==='hand'?end.players[0].hand:q.mode==='bench'?end.players[0].bench:end.players[0].active.energyCards;
      assert(chosen.every(id=>destination.some(c=>c.id===id)));
      assert.equal(end.history.slice(start.history.length).filter(h=>h.details?.command==='SHUFFLE_DECK').length,1);
      assert.deepEqual(S.identities(start),S.identities(end));
      const skip=port(start);assert(skip.dispatch('you',action).ok);assert(skip.dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok);
      assert(!skip.getSnapshot().pendingReferenceChoice);
    }
  }
  if(e.plan.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&['chosenCounters','remainingHpAll'].includes(e.plan.mode)){
    const q=e.plan,action=t.action||o.action,side=before.players[1],pool=[side.active,...side.bench];
    const eligible=mon=>q.mode==='chosenCounters'?mon.damage===q.count*10:mon.hp-mon.damage<=q.threshold;
    const chosen=q.mode==='chosenCounters'?pool.filter(c=>action.targetIds?.includes(c.id)):pool.filter(eligible);
    if(!chosen.length||chosen.some(c=>!eligible(c)))return {status:'BLOCKED',reason:'NO_POSITIVE_KO_TARGET'};
    const exact=(start,end,targets)=>{
      const events=end.history.slice(start.history.length).map(h=>h.details);
      assert.deepEqual(Array.from(events.filter(h=>h?.directKnockout),h=>h.targetInstanceId).sort(),Array.from(targets,c=>c.id).sort());
      assert(!events.some(h=>h?.command==='DAMAGE'&&targets.some(c=>c.id===h.targetInstanceId)));
      assert(targets.every(c=>!end.players.some(p=>[p.active,...p.bench].some(x=>x?.id===c.id))));
      assert.deepEqual(S.identities(start),S.identities(end));
    };
    exact(before,after,chosen);
    const protectedState=JSON.parse(JSON.stringify(before)),protectedMon=[protectedState.players[1].active,...protectedState.players[1].bench].find(c=>c.id===chosen[0].id);
    protectedMon.referenceProtection={opponentTurn:protectedState.turnNumber};
    const protectedReplay=port(protectedState);assert(protectedReplay.dispatch('you',action).ok);
    exact(protectedState,protectedReplay.getSnapshot(),chosen.slice(1));
    const empty=JSON.parse(JSON.stringify(before)),op=empty.players[1];
    for(const mon of [op.active,...op.bench])mon.damage=0;
    if([op.active,...op.bench].some(eligible))return {status:'BLOCKED',reason:'NO_NEGATIVE_KO_HP_FIXTURE'};
    const no=port(empty),none=q.mode==='chosenCounters'?{...action,targetIds:[]}:action;
    assert(no.dispatch('you',none).ok);exact(empty,no.getSnapshot(),[]);
    if(q.mode==='chosenCounters'){
      const wrong=pool.find(c=>!eligible(c));if(!wrong)return {status:'BLOCKED',reason:'NO_WRONG_COUNTER_TARGET'};
      const bad=port(before);assert.equal(bad.dispatch('you',{...action,targetIds:[wrong.id]}).ok,false);assert.deepEqual(bad.getSnapshot(),before);
      const alternate=JSON.parse(JSON.stringify(before));alternate.players[1].active.damage=q.count*10;
      const trial=port(alternate);assert(trial.dispatch('you',{...action,targetIds:[alternate.players[1].active.id]}).ok);
      exact(alternate,trial.getSnapshot(),[alternate.players[1].active]);
    }
  }
  if(e.plan.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&e.plan.mode==='coinBasic'){
    const action=t.action||o.action,active=defendingSide.active;
    const eligible=defendingSide.bench.filter(c=>E.getReferenceEffectRecord(c).facts.basic);
    if(!eligible.length)return {status:'BLOCKED',reason:'NO_COIN_KO_BASIC_BENCH'};
    const target=eligible[0];
    assert(E.getReferenceEffectRecord(active).facts.basic);
    for(const [seed,heads] of [[0,true],[682,false]]){
      const start=structuredClone(before);start.referenceRngState=seed;
      const trial=port(start);assert(trial.dispatch('you',action).ok);
      const mid=trial.getSnapshot(),rolls=mid.history.slice(start.history.length).filter(h=>h.details?.command==='COIN_FLIP'&&!h.details.reference&&typeof h.details.heads==='boolean');
      assert.equal(rolls.length,1);assert.equal(rolls[0].details.heads,heads);
      if(!heads){
        assert.equal(mid.pendingReferenceChoice?.kind,'ATTACK_COIN_BENCH_KNOCKOUT');
        assert.deepEqual(Array.from(mid.pendingReferenceChoice.options),Array.from(eligible,c=>c.id));
        const wrong=port(mid);assert.equal(wrong.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:active.id}).ok,false);
        assert.equal(JSON.stringify(wrong.getSnapshot()),JSON.stringify(mid));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
        assert(trial.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:target.id}).ok);
      }
      const end=trial.getSnapshot(),changes=end.history.slice(start.history.length),expected=(heads?active:target).id;
      assert.deepEqual(Array.from(changes.filter(h=>h.details?.directKnockout),h=>h.details.targetInstanceId),[expected]);
      assert(!changes.some(h=>h.details?.command==='DAMAGE'));
      assert(![end.players[1].active,...end.players[1].bench].some(c=>c?.id===expected));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&e.plan.mode==='coinAllChoice'){
    const action=t.action||o.action,flips=e.plan.flips,target=defendingSide.bench[0];
    if(!target)return {status:'BLOCKED',reason:'NO_COIN_SELECTION_KNOCKOUT_BENCH'};
    const seeds=new Map();
    for(let seed=0;seed<100000&&seeds.size<2;seed++){
      let state=seed,all=true;
      for(let i=0;i<flips;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;all=all&&state<0x80000000;}
      if(!seeds.has(all))seeds.set(all,seed);
    }
    assert.equal(seeds.size,2);
    for(const [allHeads,seed] of seeds){
      const start={...structuredClone(before),referenceRngState:seed},trial=port(start);
      assert(trial.dispatch('you',action).ok);
      const mid=trial.getSnapshot(),choice=mid.pendingReferenceChoice;
      const rolls=mid.history.slice(start.history.length).filter(h=>h.details?.command==='COIN_FLIP'&&!h.details.reference&&typeof h.details.heads==='boolean');
      assert.equal(rolls.length,flips);
      assert.equal(rolls.every(h=>h.details.heads),allHeads);
      if(!allHeads){assert(!choice);assert(!mid.history.slice(start.history.length).some(h=>h.details?.directKnockout));continue;}
      assert.equal(choice?.kind,'ATTACK_COIN_BENCH_KNOCKOUT');
      assert.deepEqual(Array.from(choice.options),[defendingSide.active,...defendingSide.bench].map(c=>c.id));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
      assert.equal(trial.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:attackingSide.active.id}).ok,false);
      assert.deepEqual(trial.getSnapshot(),mid);
      assert(trial.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:target.id}).ok);
      const end=trial.getSnapshot(),changes=end.history.slice(start.history.length);
      assert.deepEqual(Array.from(changes.filter(h=>h.details?.directKnockout),h=>h.details.targetInstanceId),[target.id]);
      assert(!changes.some(h=>h.details?.command==='DAMAGE'&&!h.details.reference));
      assert(!end.players[1].bench.some(c=>c.id===target.id));
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='ATTACK_DIRECT_KNOCKOUT'&&!['chosenCounters','remainingHpAll','coinBasic','coinAllChoice'].includes(e.plan.mode)){
    const q=e.plan,action=t.action||o.action,targets=q.mode==='both'?[attackingSide.active,defendingSide.active]:[defendingSide.active];
    for(const mon of targets){
      assert(effectEvents.some(h=>h?.command==='ADD_STATE'&&h.directKnockout===true&&h.targetInstanceId===mon.id));
      assert(!after.players.some(side=>[side.active,...side.bench].some(c=>c?.id===mon.id)),'DIRECT_KO_NOT_RESOLVED');
      assert(!effectEvents.some(h=>h?.command==='DAMAGE'&&h.targetInstanceId===mon.id&&typeof h.amount==='number'));
    }
    const protect=JSON.parse(JSON.stringify(before));protect.players[1].active.referenceProtection={opponentTurn:protect.turnNumber};
    const replay=port(protect);assert(replay.dispatch('you',action).ok);
    assert(!replay.getSnapshot().history.slice(protect.history.length).some(h=>h.details?.directKnockout&&h.details.targetInstanceId===defendingSide.active.id));
    if(['status','counters','specialEnergy'].includes(q.mode)){
      const negative=JSON.parse(JSON.stringify(before)),side=negative.players[1];
      if(q.mode==='status')side.active.statusCondition=null;
      if(q.mode==='counters')side.active.damage=Math.max(0,(q.count-1)*10);
      if(q.mode==='specialEnergy')for(const c of [...side.active.energyCards])if(c.isSpecial)side.deck.push(side.active.energyCards.splice(side.active.energyCards.indexOf(c),1)[0]);
      const trial=port(negative);assert(trial.dispatch('you',action).ok);
      assert(!trial.getSnapshot().history.slice(negative.history.length).some(h=>h.details?.directKnockout));
      assert.deepEqual(S.identities(negative),S.identities(trial.getSnapshot()));
    }
  }
  if(e.plan.mechanic==='ATTACK_NEXT_COIN_GATE'){
    verifyPrintedAttack(before,after,e,Number(e.damage));
    const holder=after.players[1].active,source=after.players[0].active;
    if(holder?.id!==before.players[1].active.id||!source)return {status:'BLOCKED',reason:'NO_SURVIVING_NEXT_COIN_FIXTURE'};
    assert.equal(holder.referenceNextCoinGate.turn,after.turnNumber);
    assert.equal(holder.referenceNextCoinGate.flips,e.plan.flips);
    const print=E.getReferenceEffectRecord(holder);
    const a=E.getLegalActions(after,'ai').actions.find(a=>a.type==='attack_turn'&&print.attacks[a.attackIndex].plan.mechanic==='VANILLA_DAMAGE');
    if(!a)return {status:'BLOCKED',reason:'NO_NEXT_COIN_REPLY_FIXTURE'};
    const seeds=new Map();
    for(let seed=0;seed<100000&&seeds.size<2;seed++){
      let state=seed,all=true;for(let i=0;i<e.plan.flips;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;if(state>=0x80000000)all=false;}
      if(!seeds.has(all))seeds.set(all,seed);
    }
    assert.equal(seeds.size,2);
    for(const [all,seed] of seeds){
      const start={...after,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('ai',a).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(h=>h.details);
      assert.equal(events.filter(h=>h?.command==='COIN_FLIP').length,e.plan.flips);
      assert.equal(events.some(h=>h?.command==='ATTACK_FAILED'&&h.predicate==='nextCoinGate'),!all);
      assert.equal(events.some(h=>h?.command==='DAMAGE'&&h.targetInstanceId===source.id),all);
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='ATTACK_SELECTED_ENERGY_DAMAGE'){
    const q=e.plan,action=t.action||o.action,own=before.players[0],other=before.players[1],pool=[other.active,...other.bench];
    if(!other.bench.length)return {status:'BLOCKED',reason:'NO_SELECTED_DAMAGE_BENCH'};
    if(q.unit&&own.active.energyCards.some(c=>c.isSpecial))return {status:'BLOCKED',reason:'NO_PLAIN_ENERGY_COUNT_FIXTURE'};
    const amount=q.unit?own.active.energyCards.filter(c=>!q.type||c.energyType===q.type).length*q.unit:q.amount;
    if(!(amount>0))return {status:'BLOCKED',reason:'NO_POSITIVE_SELECTED_DAMAGE'};
    for(const target of [other.active,other.bench[0]]){
      const replay=port(before);assert(replay.dispatch('you',{...action,targetIds:[target.id]}).ok);
      const end=replay.getSnapshot(),events=end.history.slice(before.history.length).map(x=>x.details);
      const hits=events.filter(ev=>ev?.command==='DAMAGE'&&pool.some(c=>c.id===ev.targetInstanceId));
      assert.deepEqual(Array.from(hits,ev=>ev.targetInstanceId),[target.id]);
      if(target===other.active)verifyPrintedAttack(before,end,e,amount);
      else assert.equal(hits[0].amount,amount);
      assert.deepEqual(S.identities(before),S.identities(end));
    }
    if(q.unit){
      const variant=structuredClone(before),side=variant.players[0];
      const index=side.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&(!q.type||c.energyType===q.type));
      if(index<0)return {status:'BLOCKED',reason:'NO_SECOND_SELECTED_DAMAGE_ENERGY'};
      side.active.energyCards.push(side.deck.splice(index,1)[0]);
      const replay=port(variant),start=replay.getSnapshot();
      assert(replay.dispatch('you',{...action,targetIds:[other.active.id]}).ok);
      const end=replay.getSnapshot();
      verifyPrintedAttack(start,end,e,amount+q.unit);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,targetIds:[own.active.id]}).ok,false);assert.deepEqual(invalid.getSnapshot(),before);
  }
  if(e.plan.mechanic==='ATTACK_COIN_PER_TARGET'){
    const q=e.plan,action=t.action||o.action,side=before.players[1],pool=[side.active,...side.bench],seeds=new Map();
    if(pool.length<3)return {status:'BLOCKED',reason:'NO_MULTI_TARGET_COIN_FIXTURE'};
    for(let seed=0;seed<100000&&seeds.size<2**pool.length;seed++){
      let state=seed,bits='';for(let i=0;i<pool.length;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;bits+=state<0x80000000?'1':'0';}
      if(!seeds.has(bits))seeds.set(bits,seed);
    }
    assert.equal(seeds.size,2**pool.length);
    for(const [bits,seed] of seeds){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(x=>x.details);
      const flips=events.filter(x=>x?.command==='COIN_FLIP'&&typeof x.heads==='boolean');
      assert.equal(flips.map(x=>x.heads?'1':'0').join(''),bits);
      const hits=events.filter(x=>x?.command==='DAMAGE'&&pool.some(c=>c.id===x.targetInstanceId));
      assert.deepEqual(Array.from(hits,x=>x.targetInstanceId),Array.from(pool.filter((c,i)=>bits[i]==='1'),c=>c.id));
      if(bits[0]==='1')verifyPrintedAttack(start,end,e,q.amount);
      assert(hits.filter(x=>x.targetInstanceId!==side.active.id).every(x=>x.amount===q.amount));
      assert.deepEqual(S.identities(start),S.identities(end));
    }
  }
  if(e.plan.mechanic==='ATTACK_NAMED_STADIUM_SPREAD'){
    const q=e.plan,action=t.action||o.action,bench=before.players[1].bench;
    if(!bench.length||!before.stadium)return {status:'BLOCKED',reason:'NO_NAMED_SPREAD_FIXTURE'};
    assert(E.getReferenceEffectRecord(before.stadium).name.includes(q.name));
    verifyPrintedAttack(before,after,e,Number(e.damage));
    assert(bench.every(c=>effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===c.id&&ev.amount===q.amount)));
    const absent=JSON.parse(JSON.stringify(before));
    removeStadiumFixture(absent);
    const trial=port(absent);assert(trial.dispatch('you',action).ok);
    const end=trial.getSnapshot();verifyPrintedAttack(absent,end,e,Number(e.damage));
    assert(!end.history.slice(absent.history.length).some(ev=>ev.details?.command==='DAMAGE'&&bench.some(c=>c.id===ev.details.targetInstanceId)));
    assert.deepEqual(S.identities(absent),S.identities(end));
  }
  if(e.plan.mechanic==='MASS_COIN_OUTCOME'){
    const q=e.plan,action=t.action||o.action,seeds=new Map();
    for(let seed=0;seed<100000&&seeds.size<q.flips+1;seed++){
      let state=seed,n=0;for(let i=0;i<q.flips;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;if(state<0x80000000)n++;}
      if(!seeds.has(n))seeds.set(n,seed);
    }
    assert.equal(seeds.size,q.flips+1,'MISSING_COIN_OUTCOME_SEED');
    for(const [heads,seed] of seeds){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(x=>x.details);
      const tosses=events.filter(x=>x?.command==='COIN_FLIP'&&typeof x.heads==='boolean');
      assert.equal(tosses.length,q.flips);assert.equal(tosses.filter(x=>x.heads).length,heads);
      const met=q.when==='all'?heads===q.flips:q.when==='none'?heads===0:heads>=q.threshold;
      const amount=q.failOnTails&&!met?0:q.base+(q.unit||0)*heads+(met?(q.bonus||0):0);
      if(amount===0)assert(events.some(x=>x?.command==='DAMAGE'&&x.targetInstanceId===start.players[1].active.id&&x.amount===0));
      else verifyPrintedAttack(start,end,e,amount);
      const src=start.players[0].active.id,dst=start.players[1].active.id;
      if(q.status)assert.equal(events.some(x=>x?.command==='STATUS_CONDITION'&&x.targetInstanceId===dst&&x.status===q.status),met);
      if(q.recoil)assert.equal(events.some(x=>x?.command==='DAMAGE'&&x.targetInstanceId===src&&x.amount===q.recoil),met);
      if(q.healTarget){
        const recipient=action.selections.healTarget[0],holder=start.players[0].bench.find(c=>c.id===recipient);
        assert(holder&&holder.damage>0);
        assert.equal(end.players[0].bench.find(c=>c.id===recipient).damage,met?0:holder.damage);
        assert.equal(events.some(x=>x?.command==='HEAL'&&x.targetInstanceId===recipient&&x.amount===holder.damage),met);
      }else if(q.heal)assert.equal(events.some(x=>x?.command==='HEAL'&&x.targetInstanceId===src&&x.amount>0),met);
      if(q.initialRecoil)assert(events.some(x=>x?.command==='DAMAGE'&&x.targetInstanceId===src&&x.amount===q.initialRecoil));
      if(q.knockout)assert.equal(end.players[1].discard.some(c=>c.id===dst),met);
      if(q.mill){const ids=start.players[1].deck.slice(0,heads).map(c=>c.id);assert(ids.every(id=>end.players[1].discard.some(c=>c.id===id)));}
      if(q.lock||q.protect){
        const target=q.lock?.startsWith('opponent')?end.players[1].active:end.players[0].active;
        if(met&&target?.id===(q.lock?.startsWith('opponent')?dst:src)){
          if(q.lock==='selfAttack')assert.equal(target.referenceCannotAttackTurn,start.turnNumber+2);
          if(q.lock==='opponentAttack')assert.equal(target.referenceCannotAttackTurn,start.turnNumber+1);
          if(q.lock==='opponentRetreat')assert.equal(target.referenceCannotRetreatTurn,start.turnNumber+1);
          if(q.protect==='damageOnly'){
            assert.equal(target.referenceBasicDamageProtection.turn,start.turnNumber+1);
            assert.equal(target.referenceBasicDamageProtection.allAttackers,true);
            assert(!target.referenceProtection,'damage-only must not grant effect immunity');
          }else if(q.protect)assert.equal(target.referenceProtection.opponentTurn,start.turnNumber+1);
        }
      }
      if(q.protect==='damageOnly'){
        const holder=end.players[0].active;
        if(holder?.id!==src||end.players[1].active?.id!==dst)return {status:'BLOCKED',reason:'NO_SURVIVING_COIN_PROTECTION_FIXTURE'};
        assert.equal(Boolean(holder.referenceBasicDamageProtection?.turn===end.turnNumber),met);
        assert(!holder.referenceProtection,'damage-only must not prevent effects');
        if(met){
          const baseline=JSON.parse(JSON.stringify(end));delete baseline.players[0].active.referenceBasicDamageProtection;
          const print=E.getReferenceEffectRecord(baseline.players[1].active);
          const actions=E.getLegalActions(baseline,'ai').actions.filter(a=>a.type==='attack_turn'&&print.attacks[a.attackIndex].plan.mechanic==='VANILLA_DAMAGE');
          const applied=(state,a)=>{const ported=port(state);if(!ported.dispatch('ai',a).ok)return undefined;return ported.getSnapshot().history.slice(state.history.length).find(h=>h.details?.command==='DAMAGE'&&h.details.targetInstanceId===src)?.details.amount;};
          let tested=false;
          for(const a of actions){const normal=applied(baseline,a);if(!(normal>0))continue;assert.equal(applied(end,a),0);assert.equal(applied({...end,turnNumber:end.turnNumber+2},a),normal);tested=true;break;}
          if(!tested)return {status:'BLOCKED',reason:'NO_COIN_PROTECTION_DAMAGE_FIXTURE'};
        }
      }
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
  }
  if(e.plan.mechanic==='ATTACK_KO_PROTECT'){
    const action=t.action||o.action,sourceId=attackingSide.active.id,targetId=defendingSide.active.id;
    const eventFor=state=>state.history.slice(before.history.length).filter(h=>h.details?.command==='ADD_STATE'&&!h.details.reference&&h.details.mechanic==='ATTACK_KO_PROTECT');
    const proof=eventFor(after);
    assert.equal(proof.length,1);
    assert.equal(proof[0].details.targetInstanceId,sourceId);
    assert.equal(proof[0].details.knockoutTargetInstanceId,targetId);
    assert.equal(proof[0].details.opponentTurn,before.turnNumber+1);
    assert(after.history.slice(before.history.length).some(h=>h.type==='knockout'&&h.details?.targetPlayerId===defendingSide.id));
    assert(after.players[0].active?.id===sourceId&&after.players[0].active.referenceProtection?.opponentTurn===before.turnNumber+1);
    const negative=structuredClone(before),other=negative.players[1].active;
    other.damage=0;other.referenceProtection={opponentTurn:negative.turnNumber};
    const denied=port(negative);assert(denied.dispatch('you',action).ok);
    const end=denied.getSnapshot();assert.equal(eventFor(end).length,0);
    assert(!end.players[0].active?.referenceProtection);
    assert(!end.history.slice(negative.history.length).some(h=>h.type==='knockout'&&h.details?.targetPlayerId===defendingSide.id));
    assert.deepEqual(S.identities(before),S.identities(after));
    assert(denied.restoreSession(denied.getResumeSnapshot()).ok);assert.deepEqual(denied.getSnapshot(),end);
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
  }
  if (e.plan.mechanic === "SCALED_ATTACK_DAMAGE") {
    const count = cards => cards.flatMap(card => card.energyCards).filter(energy =>
      !e.plan.type || [e.plan.type,e.plan.secondType].includes(energy.energyType)).length;
    const metrics = {
      opponentCounters: defendingSide.active.damage / 10,
      ownCounters: attackingSide.active.damage / 10,
      ownHand: attackingSide.hand.length,
      opponentHand: defendingSide.hand.length,
      opponentHandEnergyCount:defendingSide.hand.filter(opponentHandCountFilter('opponentHandEnergyCount')).length,
      opponentHandTrainerCount:defendingSide.hand.filter(opponentHandCountFilter('opponentHandTrainerCount')).length,
      ownPrizesTaken: 6-attackingSide.prizes,
      ownPrismCount:[attackingSide.active,...attackingSide.bench].filter(c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism)).length,
      ownBasicCount: [attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.basic).length,
      opponentBasicCount: [defendingSide.active,...defendingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.basic).length,
      ownStageOneCount: [attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.stage===1).length,
      ownEvolvedCount: [attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.stage>0).length,
      opponentEvolvedCount: [defendingSide.active,...defendingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.stage>0).length,
      ownBenchStageTwoCount: attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c).facts.stage===2).length,
      ownDamagedBenchCount: attackingSide.bench.filter(c=>c.damage>0).length,
      opponentTeamCounters: [defendingSide.active,...defendingSide.bench].reduce((n,c)=>n+c.damage/10,0),
      ownDiscardPrismCount:attackingSide.discard.filter(c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism)).length,
      ownDiscardNamedCard:attackingSide.discard.filter(c=>E.getReferenceEffectRecord(c)?.name===e.plan.name).length,
      ownDiscardSupporterContains:attackingSide.discard.filter(c=>E.getReferenceEffectRecord(c)?.category==='supporter'&&E.getReferenceEffectRecord(c).name.includes(e.plan.name)).length,
      ownNamedOrExCount:[attackingSide.active,...attackingSide.bench].filter(c=>[e.plan.name,e.plan.name+'ex'].includes(E.getReferenceEffectRecord(c).name)).length,
      bothNameContainsCount:[attackingSide.active,...attackingSide.bench,defendingSide.active,...defendingSide.bench].filter(c=>[e.plan.name,e.plan.secondName].some(n=>E.getReferenceEffectRecord(c).name.includes(n))).length,
      ownBenchNameContainsCount:attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c)?.name.includes(e.plan.name)).length,
      ownBenchMegaCount:attackingSide.bench.filter(c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))).length,
      ownBenchNamedCount:attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c).name===e.plan.name).length,
      ownBenchTeamCounters:attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c).name.startsWith(e.plan.team+'の')).reduce((n,c)=>n+c.damage/10,0),
      ownNamedTeamEnergy:[attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).name.startsWith(e.plan.team+'の')).flatMap(c=>c.energyCards).filter(c=>!c.isSpecial&&c.energyType===e.plan.type).length,
      ownBenchWithTypedEnergy:attackingSide.bench.filter(c=>c.energyCards.some(a=>!a.isSpecial&&a.energyType===e.plan.type)).length,
      ownBenchNamedCounters:attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c).name===e.plan.name).reduce((n,c)=>n+c.damage/10,0),
      ownAttachedBasicCards:attackingSide.active.energyCards.filter(c=>!c.isSpecial).length,
      ownAttachedSpecialCards:attackingSide.active.energyCards.filter(c=>c.isSpecial).length,
      opponentAttachedSpecialCards:[defendingSide.active,...defendingSide.bench].flatMap(c=>c.energyCards).filter(c=>c.isSpecial).length,
      ownDistinctBasicTypes:new Set([attackingSide.active,...attackingSide.bench].flatMap(c=>c.energyCards).filter(c=>!c.isSpecial).map(c=>c.energyType)).size,
      ownBenchTypedCounters:attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type)).reduce((n,c)=>n+c.damage/10,0),
      ownTypedPokemonCount: [attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type)).length,
      bothActiveEnergy: count([attackingSide.active,defendingSide.active]),
      bothTeamEnergy: count([attackingSide.active,...attackingSide.bench,defendingSide.active,...defendingSide.bench]),
      ownPokemon: 1 + attackingSide.bench.length,
      opponentRetreat: defendingSide.active.retreatCost,
      opponentDiscardBasic:defendingSide.discard.filter(c=>c.kind==='energy'&&!c.isSpecial).length,
      opponentDiscardItem:defendingSide.discard.filter(c=>E.getReferenceEffectRecord(c)?.category==='item').length,
      opponentExVCount:[defendingSide.active,...defendingSide.bench].filter(c=>/ex$|V(?:MAX|STAR|-UNION)?$/.test(E.getReferenceEffectRecord(c).name)).length,
      ownDamagedCount:[attackingSide.active,...attackingSide.bench].filter(c=>c.damage>0).length,
      ownDamagedNameContains:[attackingSide.active,...attackingSide.bench].filter(c=>c.damage>0&&E.getReferenceEffectRecord(c).name.includes(e.plan.name)).length,
      ownBenchMaxHpCount:attackingSide.bench.filter(c=>c.hp===e.plan.hp).length,
      opponentAbilityCount:[defendingSide.active,...defendingSide.bench].filter(c=>E.getReferenceEffectRecord(c).abilities.length>0).length,
      ownNamedAttackCount:[attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).attacks.some(a=>a.name===e.plan.name)).length,
      ownTeamNameCount:[attackingSide.active,...attackingSide.bench].filter(c=>E.getReferenceEffectRecord(c).name.startsWith(e.plan.name+'の')).length,
      ownDiscardTypedPokemon:attackingSide.discard.filter(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).facts.types.includes(e.plan.type)).length,
      ownDiscardNamedAttack:attackingSide.discard.filter(c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c).attacks.some(a=>a.name===e.plan.name)).length,
      ownDiscardEnergy: attackingSide.discard.filter(card=>card.kind==="energy").length,
      ownEnergy: count([attackingSide.active]),
      ownTeamEnergy: count([attackingSide.active,...attackingSide.bench]),
      opponentPrizesTaken: 6-defendingSide.prizes,
      opponentEnergy: count([defendingSide.active]),
      opponentTeamEnergy: count([defendingSide.active, ...defendingSide.bench]),
    };
    if(['ownBenchTeamCounters','ownNamedTeamEnergy','ownBenchWithTypedEnergy'].includes(e.plan.metric)){
      if(!metrics[e.plan.metric])return {status:'BLOCKED',reason:'NO_POSITIVE_TEAM_BOARD_COUNT_FIXTURE'};
      const start=JSON.parse(JSON.stringify(before)),own=start.players[0],plan=e.plan;
      let remaining=0;
      if(plan.metric==='ownBenchTeamCounters'){
        for(const c of own.bench)if(E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の'))c.damage=0;
      }else{
        for(const c of own.bench){
          if(plan.metric==='ownNamedTeamEnergy'&&!E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の'))continue;
          const removed=c.energyCards.filter(a=>!a.isSpecial&&a.energyType===plan.type);
          c.energyCards=c.energyCards.filter(a=>!removed.includes(a));own.deck.push(...removed);
        }
        if(plan.metric==='ownNamedTeamEnergy'&&E.getReferenceEffectRecord(own.active).name.startsWith(plan.team+'の'))remaining=own.active.energyCards.filter(a=>!a.isSpecial&&a.energyType===plan.type).length;
      }
      assert(remaining<metrics[plan.metric],'TEAM_COUNT_NEGATIVE_FIXTURE_MUST_CHANGE_COUNT');
      assert.deepEqual(S.identities(before),S.identities(start));
      const replay=port(start);assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(start,replay.getSnapshot(),e,plan.base+plan.unit*remaining);
    }
    if(['ownDamagedNameContains','ownBenchMaxHpCount'].includes(e.plan.metric)){
      if(!metrics[e.plan.metric])return {status:'BLOCKED',reason:'NO_POSITIVE_FILTERED_COUNT_FIXTURE'};
      const zero=JSON.parse(JSON.stringify(before)),own=zero.players[0];
      if(e.plan.metric==='ownDamagedNameContains'){
        for(const c of [own.active,...own.bench])if(E.getReferenceEffectRecord(c).name.includes(e.plan.name))c.damage=0;
      }else{
        for(let i=own.bench.length-1;i>=0;i--)if(own.bench[i].hp===e.plan.hp){
          const mon=own.bench[i];
          if(mon.energyCards.length||mon.tools.length||mon.evolutionCards?.length)return {status:'BLOCKED',reason:'NO_UNATTACHED_MAX_HP_NEGATIVE_FIXTURE'};
          own.deck.push(own.bench.splice(i,1)[0]);
        }
      }
      assert.deepEqual(S.identities(before),S.identities(zero));
      const replay=port(zero);assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(zero,replay.getSnapshot(),e,e.plan.base);
    }
    if(e.plan.metric==='ownBenchNameContainsCount'){
      const matches=attackingSide.bench.filter(c=>E.getReferenceEffectRecord(c)?.name.includes(e.plan.name));
      assert(matches.length>0&&matches.every(c=>c.referenceFossilBase&&!c.evolutionCards?.length),'NO_LEGAL_FOSSIL_COUNT_POSITIVE_FIXTURE');
      assert(attackingSide.bench.some(c=>!E.getReferenceEffectRecord(c)?.name.includes(e.plan.name)),'NO_ORDINARY_BENCH_NEGATIVE_FIXTURE');
      const replay=port(before);
      for(const c of matches)assert(replay.dispatch('you',{type:'discard_fossil',sourceInstanceId:c.id}).ok);
      const zero=replay.getSnapshot();
      assert.deepEqual(S.identities(before),S.identities(zero));
      assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(zero,replay.getSnapshot(),e,e.plan.base);
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.deepEqual(p.getSnapshot(),after);
    }
    if(e.plan.metric==='ownBenchMegaCount'){
      assert(metrics.ownBenchMegaCount>0,'NO_POSITIVE_MEGA_COUNT_FIXTURE');
      assert(attackingSide.bench.some(c=>{const r=E.getReferenceEffectRecord(c);return r?.facts.rulePokemon&&r.facts.prizeCount===2&&r.name.endsWith('ex');}),'NO_ORDINARY_EX_NEGATIVE_FIXTURE');
      const zero=JSON.parse(JSON.stringify(before)),own=zero.players[0];
      for(let i=own.bench.length-1;i>=0;i--)if(verifiedMegaRecord(E.getReferenceEffectRecord(own.bench[i]))){
        const mon=own.bench[i];
        if(mon.energyCards.length||mon.tools.length||mon.evolutionCards?.length)return {status:'BLOCKED',reason:'NO_UNATTACHED_MEGA_NEGATIVE_FIXTURE'};
        own.deck.push(own.bench.splice(i,1)[0]);
      }
      assert.deepEqual(S.identities(before),S.identities(zero));
      const replay=port(zero);assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(zero,replay.getSnapshot(),e,0);
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.deepEqual(p.getSnapshot(),after);
    }
    if (e.plan.metric === "ownTeamEnergy") assert(metrics.ownTeamEnergy>0);
    if(['ownBenchNamedCounters','ownAttachedBasicCards','ownAttachedSpecialCards','opponentAttachedSpecialCards','ownDistinctBasicTypes'].includes(e.plan.metric)){
      if(metrics[e.plan.metric]===0)return {status:'BLOCKED',reason:'NO_POSITIVE_PHYSICAL_COUNT_FIXTURE'};
      if(e.plan.metric==='ownDistinctBasicTypes'&&metrics.ownDistinctBasicTypes<2)return {status:'BLOCKED',reason:'NO_MULTIPLE_BASIC_TYPES_FIXTURE'};
      const start=JSON.parse(JSON.stringify(before)),[own,other]=start.players;
      if(e.plan.metric==='ownBenchNamedCounters')for(const c of own.bench)c.damage=0;
      if(e.plan.metric==='ownAttachedSpecialCards'||e.plan.metric==='opponentAttachedSpecialCards'){
        const side=e.plan.metric.startsWith('opponent')?other:own;
        for(const c of [side.active,...side.bench])for(const energy of c.energyCards.filter(a=>a.isSpecial))
          side.deck.push(c.energyCards.splice(c.energyCards.indexOf(energy),1)[0]);
      }
      if(e.plan.metric==='ownDistinctBasicTypes')for(const c of own.bench)for(const energy of c.energyCards.filter(a=>!a.isSpecial))
        own.deck.push(c.energyCards.splice(c.energyCards.indexOf(energy),1)[0]);
      if(e.plan.metric!=='ownAttachedBasicCards'){
        const expected=e.plan.metric==='ownDistinctBasicTypes'?new Set(own.active.energyCards.filter(c=>!c.isSpecial).map(c=>c.energyType)).size:0;
        assert(expected<metrics[e.plan.metric]);
        const replay=port(start);
        assert(replay.dispatch('you',t.action||o.action).ok);
        verifyPrintedAttack(start,replay.getSnapshot(),e,expected*e.plan.unit);
      }
    }
    if(['ownDiscardNamedCard','ownDiscardSupporterContains','ownNamedOrExCount','bothNameContainsCount','ownBenchNamedCount','ownBenchTypedCounters','opponentDiscardBasic','opponentDiscardItem','opponentExVCount','ownDamagedCount','opponentAbilityCount','ownNamedAttackCount','ownTeamNameCount','ownDiscardTypedPokemon','ownDiscardNamedAttack'].includes(e.plan.metric)&&metrics[e.plan.metric]===0)
      return {status:'BLOCKED',reason:'NO_POSITIVE_PUBLIC_COUNT_FIXTURE'};
    assert(Number.isFinite(metrics[e.plan.metric]),"MISSING_BOARD_COUNT_METRIC");
    const handFilter=opponentHandCountFilter(e.plan.metric);
    if(handFilter){
      assert(metrics[e.plan.metric]>0);
      assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.privateTo==='you'&&ev.fromZone==='hand'&&JSON.stringify(ev.cardIds)===JSON.stringify(defendingSide.hand.map(c=>c.id))));
      const zero=JSON.parse(JSON.stringify(before)),other=zero.players[1];
      other.deck.push(...other.hand.filter(handFilter));other.hand=other.hand.filter(c=>!handFilter(c));
      assert.deepEqual(S.identities(before),S.identities(zero));
      const replay=port(zero);assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(zero,replay.getSnapshot(),e,0);
    }
    verifyPrintedAttack(before, after, e, Math.max(0,e.plan.base+(e.plan.subtract?-1:1)*e.plan.unit*metrics[e.plan.metric]));
    const discardMetricFilters={
      opponentDiscardBasic:c=>c.kind==='energy'&&!c.isSpecial,
      opponentDiscardItem:c=>E.getReferenceEffectRecord(c)?.category==='item',
      ownDiscardPrismCount:c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.prism),
      ownDiscardNamedCard:c=>E.getReferenceEffectRecord(c)?.name===e.plan.name,
      ownDiscardSupporterContains:c=>E.getReferenceEffectRecord(c)?.category==='supporter'&&E.getReferenceEffectRecord(c).name.includes(e.plan.name),
      ownDiscardTypedPokemon:c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.types.includes(e.plan.type),
      ownDiscardNamedAttack:c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.attacks.some(a=>a.name===e.plan.name)
    };
    const discardFilter=discardMetricFilters[e.plan.metric];
    if(discardFilter){
      const start=JSON.parse(JSON.stringify(before)),side=start.players[e.plan.metric.startsWith('opponent')?1:0];
      const removed=side.discard.filter(discardFilter);
      assert(removed.length>0,'MISSING_POSITIVE_DISCARD_PROOF');
      side.discard=side.discard.filter(c=>!discardFilter(c));
      side.deck.push(...removed);
      assert.deepEqual(S.identities(before),S.identities(start));
      const replay=port(start);
      assert(replay.dispatch('you',t.action||o.action).ok);
      verifyPrintedAttack(start,replay.getSnapshot(),e,e.plan.base);
    }
    if (e.plan.subtract) {
      assert(p.restoreSession(p.getResumeSnapshot()).ok);
      assert.deepEqual(p.getSnapshot(),after);
    }
  }
  if(e.plan.mechanic==='ATTACK_BASIC_ENERGY_MOVE'){
    const own=before.players[0],resolved=after.players[0],action=t.action||o.action,energy=action.selections.energy?.[0],to=action.selections.attachTo?.[0];
    if(!energy||!to)return {status:'BLOCKED',reason:'NO_BASIC_ENERGY_MOVE_FIXTURE'};
    assert(own.active.energyCards.some(c=>c.id===energy&&!c.isSpecial));
    assert(!resolved.active.energyCards.some(c=>c.id===energy)&&resolved.bench.find(c=>c.id===to)?.energyCards.some(c=>c.id===energy));
    assert(effectEvents.some(ev=>ev?.command==='MOVE_ENERGY'&&ev.energyId===energy&&ev.sourceInstanceId===own.active.id&&ev.targetInstanceId===to));
    verifyPrintedAttack(before,after,e,Number(e.damage));
    const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{...action.selections,attachTo:[own.active.id]}}).ok,false);
    assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
  }
  if (e.plan.mechanic === "ATTACK_RESET_HAND") {
    assert.equal(after.players[0].hand.length, Math.min(e.plan.amount, attackingSide.hand.length + attackingSide.deck.length));
    assert(effectEvents.some(event => event?.command === "SHUFFLE_DECK"));
    assert(effectEvents.some(event => event?.command === "RETURN_TO_DECK" &&
      JSON.stringify(event.cardIds) === JSON.stringify(attackingSide.hand.map(card => card.id))));
  }
  if(e.plan.mechanic==='ATTACK_PRISM_REVEAL_COUNT'){
    const plan=e.plan,own=before.players[0],result=after.players[0],window=own.deck.slice(0,plan.limit);
    const matching=window.filter(c=>hasPrism(E.getReferenceEffectRecord(c),plan.prism));
    assert(matching.length>0&&matching.length<window.length);
    verifyPrintedAttack(before,after,e,matching.length*plan.unit);
    assert.deepEqual(Array.from(result.discard.filter(c=>window.some(x=>x.id===c.id)),c=>c.id),Array.from(matching,c=>c.id));
    assert.deepEqual(Array.from(result.deck,c=>c.id).sort(),Array.from(own.deck.filter(c=>!matching.includes(c)),c=>c.id).sort());
    assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.position==='top'&&JSON.stringify(ev.cardIds)===JSON.stringify(window.map(c=>c.id))));
    assert.equal(effectEvents.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,1);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='ATTACK_BOTTOM_REVEAL_COUNT'){
    const plan=e.plan,own=before.players[0],side=after.players[0],window=own.deck.slice(-plan.limit),pokemon=window.filter(c=>c.kind==='pokemon'),rest=window.filter(c=>c.kind!=='pokemon');
    const matches=pokemon.filter(c=>E.getReferenceEffectRecord(c).attacks.some(a=>a.name===plan.name));
    assert(matches.length>0&&pokemon.length>matches.length&&rest.length>0);
    verifyPrintedAttack(before,after,e,matches.length*plan.unit);
    assert.deepEqual(side.deck.map(c=>c.id).sort(),own.deck.filter(c=>!rest.includes(c)).map(c=>c.id).sort());
    assert(rest.every(c=>side.discard.some(x=>x.id===c.id)));
    assert(effectEvents.some(ev=>ev?.command==='REVEAL'&&ev.position==='bottom'&&JSON.stringify(ev.cardIds)===JSON.stringify(window.map(c=>c.id))));
    assert.equal(effectEvents.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,1);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
  }
  if(e.plan.mechanic==='ATTACK_HAND_REVEAL_COUNT'){
    const plan=e.plan,action=t.action||o.action,own=before.players[0],eligible=c=>c.kind==='pokemon'&&(plan.mode==='types'||plan.names.includes(E.getReferenceEffectRecord(c).name));
    const pool=own.hand.filter(eligible),make=cards=>({...action,selections:{...action.selections,revealCards:cards.map(c=>c.id)}});
    const cases=[[],pool.slice(0,1),pool];
    if(plan.mode==='types'){
     const pair=pool.find(c=>pool.some(x=>x!==c&&JSON.stringify(E.getReferenceEffectRecord(x).facts.types)===JSON.stringify(E.getReferenceEffectRecord(c).facts.types)));
     assert(pair);cases.push([pair,pool.find(x=>x!==pair&&JSON.stringify(E.getReferenceEffectRecord(x).facts.types)===JSON.stringify(E.getReferenceEffectRecord(pair).facts.types))]);
    }
    for(const chosen of cases){
     const replay=port(before);assert(replay.dispatch('you',make(chosen)).ok);
     const end=replay.getSnapshot(),events=end.history.slice(before.history.length).map(h=>h.details),count=plan.mode==='types'?new Set(chosen.flatMap(c=>E.getReferenceEffectRecord(c).facts.types)).size:chosen.length;
     if(count)verifyPrintedAttack(before,end,e,count*plan.unit);
     else assert(!events.some(ev=>ev?.command==='DAMAGE'&&!ev.reference&&ev.targetInstanceId===before.players[1].active.id&&ev.amount>0));
     if(chosen.length)assert(events.some(ev=>ev?.command==='REVEAL'&&ev.fromZone==='hand'&&JSON.stringify(ev.cardIds)===JSON.stringify(chosen.map(c=>c.id))));
     assert.deepEqual(end.players[0].hand.map(c=>c.id),own.hand.map(c=>c.id));
     assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
     assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
    }
    for(const cards of [[pool[0],pool[0]],[own.active],...own.hand.filter(c=>!eligible(c)).slice(0,1).map(c=>[c])]){
     const replay=port(before);assert.equal(replay.dispatch('you',make(cards)).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='MASS_MILL_COUNT_DAMAGE'){
    const plan=e.plan,filter=c=>plan.filter==='typedBasic'?c.kind==='energy'&&!c.isSpecial&&c.energyType===plan.type:plan.filter==='energy'?c.kind==='energy':plan.filter==='trainer'?['item','supporter','tool','stadium'].includes(E.getReferenceEffectRecord(c)?.category):c.kind==='pokemon'&&E.getReferenceEffectRecord(c).name.startsWith(plan.team+'の');
    let count=0;
    for(const i of plan.scope==='both'?[0,1]:[0]){
      const side=before.players[i],picked=side.deck.slice(0,plan.limit);
      count+=picked.filter(filter).length;
      assert(picked.every(c=>after.players[i].discard.some(x=>x.id===c.id)));
      assert(effectEvents.some(ev=>ev?.command==='DISCARD'&&ev.fromZone==='deck'&&ev.playerId===side.id&&JSON.stringify(ev.cardIds)===JSON.stringify(picked.map(c=>c.id))));
    }
    assert(count>0,'NO_POSITIVE_MILL_COUNT_PROOF');
    verifyPrintedAttack(before,after,e,plan.base+count*plan.unit);
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.deepEqual(p.getSnapshot(),after);
  }
  if (e.plan.mechanic === "ATTACK_DISCARD_OWN_DECK_TOP") {
    const discarded = attackingSide.deck.slice(0, e.plan.amount).map(card => card.id);
    assert(discarded.length > 0);
    assert(effectEvents.some(event => event?.command === "DISCARD" && event.fromZone === "deck" &&
      JSON.stringify(event.cardIds) === JSON.stringify(discarded)));
    assert(discarded.every(id => after.players[0].discard.some(card => card.id === id)));
  }
  if (e.plan.mechanic === "ATTACK_DISABLE_DEFENDER") {
    const target = [after.players[1].active, ...after.players[1].bench].find(card => card?.id === defendingSide.active.id);
    if (target) {
      if(!e.plan.basicOnly||E.getReferenceEffectRecord(defendingSide.active).facts.basic)assert.equal(target.referenceCannotAttackTurn, before.turnNumber + 1);
      else assert.notEqual(target.referenceCannotAttackTurn,before.turnNumber+1);
    } else assert(after.players[1].discard.some(card => card.id === defendingSide.active.id));
  }
  if (e.plan.mechanic === "ATTACK_WEAKEN_DEFENDER") {
    const target = [after.players[1].active, ...after.players[1].bench].find(card => card?.id === defendingSide.active.id);
    if (target) {
      assert.equal(target.referenceOutgoingDamagePenalty?.turn, before.turnNumber + 1);
      assert.equal(target.referenceOutgoingDamagePenalty?.amount, e.plan.amount);
    } else assert(after.players[1].discard.some(card => card.id === defendingSide.active.id));
  }
  if (e.plan.mechanic === "ANY_DAMAGE" && e.plan.amount) {
    const chosen = o.action.targetIds[0];
    assert(effectEvents.some(event => event?.command === "DAMAGE" && event.targetInstanceId === chosen));
    const bench = defendingSide.bench.find(card => !E.getReferenceEffectRecord(card).facts.teraBenchProtection);
    if (bench) {
      const replay = port(before);
      assert(replay.dispatch("you", { ...o.action, targetIds: [bench.id] }).ok);
      const result = replay.getSnapshot();
      assert(result.history.slice(before.history.length).some(event => event.details?.command === "DAMAGE" &&
        event.details.targetInstanceId === bench.id && event.details.amount === e.plan.amount));
    }
  }
  if(e.plan.mechanic==='COIN_SEARCH_POKEMON'&&e.plan.rocketCoin){
    const action=t.action||o.action,own=before.players[0];
    const eligible=(c,heads)=>{const r=E.getReferenceEffectRecord(c);return c.kind==='pokemon'&&r?.name.startsWith('ロケット団の')&&(heads?r.facts.stage>0:r.facts.basic===true);};
    const observed=new Set();
    for(const seed of [0,682]){
      const initial={...before,referenceRngState:seed},replay=port(initial);assert(replay.dispatch('you',action).ok);
      const state=replay.getSnapshot(),flips=state.history.slice(before.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean'&&!ev.details.reference);
      assert.equal(flips.length,1);const heads=flips[0].details.heads;observed.add(heads);
      const pool=own.deck.filter(c=>eligible(c,heads)),choice=state.pendingReferenceChoice;assert(pool.length>0&&choice?.rocketCoin===true&&choice.heads===heads);
      assert.deepEqual(Array.from(choice.options),[...Array.from(pool,c=>c.id),null]);assert.equal(replay.getView('ai').pendingReferenceChoice.options,undefined);
      const saved=replay.getResumeSnapshot();assert(replay.restoreSession(saved).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      const invalid=own.deck.find(c=>c.kind==='pokemon'&&!eligible(c,heads));assert(invalid);
      assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:invalid.id}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));
      const selected=pool[0].id;assert(replay.dispatch('you',{type:'resolve_reference_choice',deckCardId:selected}).ok);const resolved=replay.getSnapshot();
      assert(resolved.players[0].hand.some(c=>c.id===selected));assert(!resolved.players[0].deck.some(c=>c.id===selected));assert(!resolved.pendingReferenceChoice);
      const events=resolved.history.slice(state.history.length).map(ev=>ev.details);assert(events.some(ev=>ev?.command==='REVEAL'&&ev.cardIds?.includes(selected)));assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK').length,1);
      assert.deepEqual(Array.from(S.identities(initial)),Array.from(S.identities(resolved)));
      const skip=port(state);assert(skip.dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok);const skipped=skip.getSnapshot();assert.deepEqual(Array.from(skipped.players[0].hand,c=>c.id),Array.from(state.players[0].hand,c=>c.id));assert.equal(skipped.history.slice(state.history.length).filter(ev=>ev.details?.command==='SHUFFLE_DECK').length,1);
    }
    assert.equal(observed.size,2);
  }
  if (e.plan.mechanic === "COIN_SEARCH_POKEMON"&&!e.plan.rocketCoin) {
    const action = o.action;
    const choice = after.pendingReferenceChoice;
    assert.equal(choice?.kind, "DECK_POKEMON_SEARCH");
    assert.equal(choice.playerId, "you");
    if(t.kind==='ability')assert([after.players[0].active,...after.players[0].bench].some(c=>c.id===t.sourceId));
    else assert(after.players[0].discard.some(card => card.id === t.sourceId));
    assert.equal(p.getView("ai").pendingReferenceChoice.options, undefined);
    const saved = p.getResumeSnapshot();
    assert(p.restoreSession(saved).ok);
    assert.deepEqual(p.getSnapshot(), after);
    const deckCardId = choice.options[0];
    const selection = { type: "resolve_reference_choice", deckCardId };
    const actions = E.getLegalActions(after, "you").actions;
    assert(actions.some(candidate => JSON.stringify(candidate) === JSON.stringify(selection)));
    assert(actions.every(candidate => candidate.type === selection.type));
    const invalid = after.players[0].deck.find(card => card.kind !== "pokemon");
    assert.equal(p.dispatch("you", { ...selection, deckCardId: invalid.id }).ok, false);
    assert.equal(p.dispatch("you", { type: "end_turn" }).ok, false);
    assert.deepEqual(p.getSnapshot(), after);
    assert(p.dispatch("you", selection).ok);
    const resolved = p.getSnapshot();
    assert(!resolved.pendingReferenceChoice);
    assert(resolved.players[0].hand.some(card => card.id === deckCardId));
    assert(!resolved.players[0].deck.some(card => card.id === deckCardId));
    assert(resolved.history.some(event => event.details?.command === "REVEAL" &&
      event.details.cardIds?.includes(deckCardId)));
    assert(resolved.history.some(event => event.details?.command === "SHUFFLE_DECK"));
    assert.deepEqual(S.identities(before), S.identities(resolved));
    assert(p.restoreSession(saved).ok);

    const skipped = port(after);
    assert(skipped.dispatch("you", { ...selection, deckCardId: null }).ok);
    assert.deepEqual(skipped.getSnapshot().players[0].hand, after.players[0].hand);
    assert(skipped.getSnapshot().history.some(event => event.details?.command === "SHUFFLE_DECK"));

    const tails = port({ ...before, referenceRngState: 682 });
    assert(tails.dispatch("you", action).ok);
    const tailResult = tails.getSnapshot();
    assert(!tailResult.pendingReferenceChoice);
    assert.deepEqual(tailResult.players[0].deck, before.players[0].deck);
    const steps = tailResult.history.slice(before.history.length).map(event => event.details);
    assert(steps.some(step => step?.command === "COIN_FLIP" && step.heads === false));
    assert(steps.every(step => !["REVEAL", "SEARCH_DECK", "SHUFFLE_DECK"].includes(step?.command)));

    const noPokemon = structuredClone(before);
    const own = noPokemon.players[0];
    own.hand.push(...own.deck.filter(card => card.kind === "pokemon"));
    own.deck = own.deck.filter(card => card.kind !== "pokemon");
    const emptyOfPokemon = port(noPokemon);
    assert(emptyOfPokemon.dispatch("you", action).ok);
    const noChoice = emptyOfPokemon.getSnapshot();
    assert(!noChoice.pendingReferenceChoice);
    assert(noChoice.history.some(event => event.details?.command === "SHUFFLE_DECK"));
    own.hand.push(...own.deck.splice(0));
    const emptyDeck = port(noPokemon);
    assert.equal(emptyDeck.dispatch("you", action).ok, false);
  }
  if(e.plan.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'){
    const g=JSON.parse(JSON.stringify(before)),own=g.players[0],other=g.players[1];
    const ability=E.getReferenceEffectRecord(other.active).abilities.find(a=>a.plan?.mechanic==='DASH'&&a.name!==e.plan.exceptAbilityName);
    assert(ability&&own.bench.length);g.turnPlayer='ai';
    const action={type:'use_ability',sourceInstanceId:other.active.id,abilityId:ability.effectId};
    const blocked=port(g),saved=JSON.stringify(blocked.getSnapshot());
    assert(!E.getLegalActions(blocked.getSnapshot(),'ai').actions.some(a=>a.type===action.type&&a.abilityId===action.abilityId&&a.sourceInstanceId===action.sourceInstanceId));
    assert.equal(blocked.dispatch('ai',action).ok,false);
    assert.equal(JSON.stringify(blocked.getSnapshot()),saved);
    [own.active,own.bench[0]]=[own.bench[0],own.active];
    const allowed=port(g),legal=E.getLegalActions(allowed.getSnapshot(),'ai').actions.find(a=>a.type===action.type&&a.abilityId===action.abilityId&&a.sourceInstanceId===action.sourceInstanceId);
    assert(legal,'SUPPRESSION_MUST_END_ON_BENCH');assert(allowed.dispatch('ai',legal).ok);
    assert.deepEqual(S.identities(g),S.identities(allowed.getSnapshot()));
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'&&e.plan.attackerTera){
    const target=before.players[1].active,defender=E.getReferenceEffectRecord(target);
    assert(defender.abilities.some(a=>a.effectId===e.effectId));
    assert(E.getReferenceEffectRecord(before.players[0].active).facts.teraBenchProtection);
    assert.equal(t.trigger.plan.mechanic,'RETREAT_LOCK_ATTACK');
    assert.equal(after.players[1].active.damage,target.damage);
    assert.equal(after.players[1].active.referenceCannotRetreatTurn,undefined);
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===target.id&&ev.amount===0));
    const negative=prepare(defender,{...e,proofNonTera:true},'ability');
    if(negative.blocked)return {status:'BLOCKED',reason:negative.blocked};
    const start=negative.port.getSnapshot(),option=effectOption(negative,e);
    assert.equal(E.getReferenceEffectRecord(start.players[0].active).facts.teraBenchProtection,false);
    assert(option&&negative.port.dispatch('you',option.action).ok);
    const end=negative.port.getSnapshot();
    verifyPrintedAttack(start,end,negative.trigger,Number(negative.trigger.damage));
    assert.equal(end.players[1].active.referenceCannotRetreatTurn,start.turnNumber+1);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    assert(negative.port.restoreSession(negative.port.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'&&e.plan.attackerSpecialEnergy){
    const trigger=t.trigger,action=t.action||o.action,defender=before.players[1].active;
    assert(E.getReferenceEffectRecord(defender).abilities.some(a=>a.effectId===e.effectId));
    assert(before.players[0].active.energyCards.some(c=>c.isSpecial));
    assert.equal(after.players[1].active.damage,defender.damage);
    assert.equal(after.players[1].active.statusCondition,defender.statusCondition);
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id&&ev.amount===0));
    const baseline=structuredClone(before),side=baseline.players[0];
    side.hand.push(...side.active.energyCards.filter(c=>c.isSpecial));
    side.active.energyCards=side.active.energyCards.filter(c=>!c.isSpecial);
    const trial=port(baseline);assert(trial.dispatch('you',action).ok);
    const end=trial.getSnapshot();
    verifyPrintedAttack(baseline,end,trigger,Number(trigger.damage));
    assert(end.history.slice(baseline.history.length).some(h=>h.details?.command==='STATUS_CONDITION'&&h.details.targetInstanceId===defender.id&&h.details.status===trigger.plan.status&&!h.details.prevented));
    assert.deepEqual(Array.from(S.identities(baseline)),Array.from(S.identities(end)));
    assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    return {status:'SUCCEEDED'};
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_EFFECT_IMMUNITY'){
    const mon=before.players[1].active,defender=E.getReferenceEffectRecord(mon);
    assert(defender.abilities.some(a=>a.effectId===e.effectId));
    assert(t.trigger.plan.mechanic==='MASS_PLACE_COUNTERS'&&t.trigger.plan.target==='active');
    assert.equal(after.players[1].active.id,mon.id);
    assert.equal(after.players[1].active.damage,mon.damage);
    assert(effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===mon.id&&ev.prevented===true));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const baseline=structuredClone(before),side=baseline.players[1],index=side.bench.findIndex(c=>!E.getReferenceEffectRecord(c)?.abilities?.length&&c.hp-c.damage>10);
    if(index<0)return {status:'BLOCKED',reason:'NO_NONIMMUNE_COUNTER_TARGET'};
    [side.active,side.bench[index]]=[side.bench[index],side.active];
    const negative=port(baseline),action=t.action||o.action;
    assert(negative.dispatch('you',action).ok);
    assert.equal(negative.getSnapshot().players[1].active.damage,side.active.damage+10);
    assert.deepEqual(Array.from(S.identities(baseline)),Array.from(S.identities(negative.getSnapshot())));
    const damageProof=prepare(defender,{...e,proofDamageOnly:true},'ability');
    if(damageProof.blocked)return {status:'BLOCKED',reason:damageProof.blocked};
    const damageStart=damageProof.port.getSnapshot(),damageOption=effectOption(damageProof,e);
    if(!damageOption||!(damageOption.ok??damageOption.enabled))return {status:'BLOCKED',reason:'NO_LEGAL_ORDINARY_DAMAGE_ATTACK'};
    assert(damageProof.port.dispatch('you',damageOption.action).ok);
    const damageEnd=damageProof.port.getSnapshot();
    verifyPrintedAttack(damageStart,damageEnd,damageProof.trigger,Number(damageProof.trigger.damage));
    assert.equal(damageEnd.players[1].active.damage,damageStart.players[1].active.damage+Number(damageProof.trigger.damage));
    assert.deepEqual(Array.from(S.identities(damageStart)),Array.from(S.identities(damageEnd)));
    assert(damageProof.port.restoreSession(damageProof.port.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='PASSIVE_STATUS_IMMUNITY'){
    const defender=before.players[1].active,action=t.action||o.action;
    assert(E.getReferenceEffectRecord(defender).abilities.some(a=>a.effectId===e.effectId));
    assert(effectEvents.some(ev=>ev?.command==='STATUS_CONDITION'&&ev.targetInstanceId===defender.id&&ev.status===e.plan.status&&ev.prevented===true));
    assert(!effectEvents.some(ev=>ev?.command==='STATUS_CONDITION'&&ev.targetInstanceId===defender.id&&ev.status===e.plan.status&&!ev.prevented));
    assert(after.players[1].active.statusCondition!==e.plan.status);
    if(Number(t.trigger.damage)>0)verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage));
    const baseline=structuredClone(before),side=baseline.players[1],index=side.bench.findIndex(c=>!E.getReferenceEffectRecord(c).abilities.length&&c.hp-c.damage>Number(t.trigger.damage)*2);
    if(index<0)return {status:'BLOCKED',reason:'NO_STATUS_IMMUNITY_NEGATIVE_TARGET'};
    [side.active,side.bench[index]]=[side.bench[index],side.active];
    const replay=port(baseline);assert(replay.dispatch('you',action).ok);
    const result=replay.getSnapshot();
    assert(result.history.slice(baseline.history.length).some(h=>h.details?.command==='STATUS_CONDITION'&&h.details.targetInstanceId===side.active.id&&h.details.status===e.plan.status&&!h.details.prevented));
    assert.deepEqual(Array.from(S.identities(baseline)),Array.from(S.identities(result)));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='PASSIVE_TYPED_ATTACK_IMMUNITY'){
    const defender=E.getReferenceEffectRecord(before.players[1].active);
    assert(defender.abilities.some(a=>a.effectId===e.effectId));
    const source=E.getReferenceEffectRecord(before.players[0].active);
    assert(e.plan.attacker==='basicEx'?source.facts.basic&&source.name.endsWith('ex'):e.plan.attacker==='ex'?source.name.endsWith('ex'):e.plan.attacker==='mega'?verifiedMegaRecord(source):source.abilities.length>0);
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===before.players[1].active.id&&ev.amount===0));
    assert.equal(after.players[1].active.damage,before.players[1].active.damage);
    if(e.plan.attacker==='mega'){
      const negative=prepare(defender,{...e,proofNonMega:true},'ability');
      assert(!negative.blocked,negative.blocked);
      const start=negative.port.getSnapshot(),option=effectOption(negative,e),attacker=E.getReferenceEffectRecord(start.players[0].active);
      assert(attacker.name.endsWith('ex')&&!verifiedMegaRecord(attacker));
      assert(negative.port.dispatch('you',option.action).ok);
      const result=negative.port.getSnapshot();
      verifyPrintedAttack(start,result,negative.trigger,Number(negative.trigger.damage));
      assert(result.history.slice(start.history.length).some(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===start.players[1].active.id&&ev.details.amount>0));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
      assert(negative.port.restoreSession(negative.port.getResumeSnapshot()).ok);
    }
    if(e.plan.attacker==='basicEx'){
      assert(before.players[1].active.evolutionCards?.length>0);
      const negative=prepare(defender,{...e,proofNonEx:true},'ability');
      assert(!negative.blocked,negative.blocked);
      const start=negative.port.getSnapshot(),option=effectOption(negative,e);
      assert(!E.getReferenceEffectRecord(start.players[0].active).name.endsWith('ex'));
      assert(negative.port.dispatch('you',option.action).ok);
      const result=negative.port.getSnapshot();
      verifyPrintedAttack(start,result,negative.trigger,Number(negative.trigger.damage));
      assert(result.history.slice(start.history.length).some(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===start.players[1].active.id&&ev.details.amount>0));
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
    }
  }
  if(e.plan.mechanic==='PASSIVE_TEAM_ATTACK_BOOST'){
    const plan=e.plan,action=t.action||o.action,baseline=JSON.parse(JSON.stringify(before)),own=baseline.players[0];
    const holders=own.bench.filter(c=>t.boostHolderIds.includes(c.id));
    assert.equal(holders.length,plan.nonStack?2:1);
    if(plan.evolvedSource)assert(E.getReferenceEffectRecord(before.players[0].active).facts.stage>0);
    if(plan.evolvedTarget)assert(E.getReferenceEffectRecord(before.players[1].active).facts.stage>0);
    for(const mon of holders){
      assert(!mon.energyCards?.length&&!mon.tools?.length);
      const stack=mon.evolutionCards||[];
      if(stack.length){
        assert.equal(t.boostBasePhysical?.[mon.id]?.id,mon.id,'MISSING_ORIGINAL_TEAM_BOOST_BASIC');
        own.hand.push(...stack);
      }
      const card={...(stack.length?t.boostBasePhysical[mon.id]:mon)};
      for(const key of ['energyCards','tools','evolutionCards','energies','damage','cardId','enteredTurn','statusCondition'])delete card[key];
      own.hand.push(card);
    }
    own.bench=own.bench.filter(c=>!t.boostHolderIds.includes(c.id));
    assert.deepEqual(S.identities(before),S.identities(baseline));
    const replay=port(baseline);assert(replay.dispatch('you',action).ok);
    verifyPrintedAttack(baseline,replay.getSnapshot(),t.trigger,Number(t.trigger.damage));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage)+plan.amount);
    assert.deepEqual(S.identities(before),S.identities(after));
  }
  if(e.plan.mechanic==='PASSIVE_CONDITIONAL_DAMAGE'&&e.plan.mode==='attachedEnergy'){
    const plan=e.plan,mon=before.players[0].active,print=E.getReferenceEffectRecord(mon),action=t.action||o.action;
    assert.equal(mon.hp,print.facts.hp+plan.hpBonus);
    const baseline=structuredClone(before),side=baseline.players[0],holder=side.active;
    for(const c of holder.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type))side.deck.push(holder.energyCards.splice(holder.energyCards.indexOf(c),1)[0]);
    holder.hp=print.facts.hp;holder.energies=holder.energyCards.map(c=>c.energyType);
    const replay=port(baseline),start=replay.getSnapshot();assert.equal(start.players[0].active.hp,print.facts.hp);
    assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(before)));
    assert(replay.dispatch('you',action).ok);
    verifyPrintedAttack(start,replay.getSnapshot(),t.trigger,Number(t.trigger.damage));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage)+plan.amount);
  }
  if(e.plan.mechanic==='PASSIVE_CONDITIONAL_DAMAGE'&&e.plan.mode!=='attachedEnergy'){
    const plan=e.plan,trigger=t.trigger,action=t.action||o.action,baseline=structuredClone(before),[own,other]=baseline.players;
    const amount=trigger.plan.mechanic==='CONTEXT_ATTACK_BONUS'?trigger.plan.base+(own.active.energyCards.some(c=>!c.isSpecial&&c.energyType===trigger.plan.type)?trigger.plan.bonus:0):Number(trigger.damage);
    if(plan.mode==='megaType'){
      const matches=c=>verifiedMegaRecord(E.getReferenceEffectRecord(c))&&E.getReferenceEffectRecord(c).facts.types.includes(plan.type);
      assert(!matches(own.active));const holders=own.bench.filter(matches);assert(holders.length);
      for(const c of holders)moveMegaFixtureToHand(own,c);
    }else if(plan.mode==='handCountsEqual'){
      assert.equal(own.hand.length,other.hand.length);
      if(!other.deck.length)return {status:'BLOCKED',reason:'NO_HAND_COUNT_NEGATIVE_RESOURCE'};
      other.hand.push(other.deck.pop());
    }else if(plan.mode==='selfCounters'){
      assert.equal(own.active.damage,plan.threshold*10);own.active.damage=(plan.threshold-1)*10;
    }else if(plan.mode==='opponentPrizesTaken'){
      assert.equal(other.prizes,4);assert.equal(other.prizeCards.length,4);
      for(let n=0;n<2;n++){other.prizeCards.push(other.hand.pop());other.prizes++;}
    }else{
      const idx=other.bench.findIndex(c=>!E.getReferenceEffectRecord(c).abilities.length);assert(idx>=0);
      assert(E.getReferenceEffectRecord(other.active).abilities.length);
      [other.active,other.bench[idx]]=[other.bench[idx],other.active];
    }
    const replay=port(baseline),start=replay.getSnapshot();assert(replay.dispatch('you',action).ok);
    verifyPrintedAttack(start,replay.getSnapshot(),trigger,amount);
    verifyPrintedAttack(before,after,trigger,amount+plan.amount*(plan.mode==='opponentPrizesTaken'?6-before.players[1].prizes:1));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(start)));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
  }
  if(['PASSIVE_TEAM_MAX_HP','PASSIVE_ACTIVE_TRAINER_LOCK'].includes(e.plan.mechanic)){
    const mon=before.players[0].active;assert(E.getReferenceEffectRecord(mon).abilities.some(a=>a.effectId===e.effectId));
    const denied=port(before);assert.equal(denied.dispatch('you',{type:'use_ability',sourceInstanceId:mon.id,abilityId:e.effectId}).ok,false);
  }
  if(e.plan.mechanic==='PASSIVE_CONDITIONAL_RETREAT'){
    const mon=before.players[0].active,print=E.getReferenceEffectRecord(mon);
    assert(print.abilities.some(a=>a.effectId===e.effectId));
    assert.equal(mon.retreatCost,e.plan.mode==='opponentEx'?0:print.facts.retreatCost);
    const bad=port(before);assert.equal(bad.dispatch('you',{type:'use_ability',sourceInstanceId:mon.id,abilityId:e.effectId}).ok,false);
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_RETREAT_INCREASE'){
    const [own,other]=before.players;
    assert(E.getReferenceEffectRecord(own.active).abilities.some(a=>a.effectId===e.effectId));
    assert.equal(other.active.retreatCost,E.getReferenceEffectRecord(other.active).facts.retreatCost+e.plan.amount);
    verifyPrintedAttack(before,after,t.trigger,t.trigger.plan.base+t.trigger.plan.unit*other.active.retreatCost);
    const bad=port(before);assert.equal(bad.dispatch('you',{type:'use_ability',sourceInstanceId:own.active.id,abilityId:e.effectId}).ok,false);
    assert.equal(JSON.stringify(B.canonical(bad.getSnapshot())),JSON.stringify(B.canonical(before)));
  }
  if(e.plan.mechanic==='PASSIVE_DYNAMIC_MAX_HP'){
    const mon=before.players[0].active,print=E.getReferenceEffectRecord(mon),plan=e.plan;
    assert(print.abilities.some(a=>a.effectId===e.effectId));
    const n=plan.mode==='opponentPrizes'?6-before.players[1].prizeCards.length:plan.mode==='specialAttached'?Number(mon.energyCards.some(c=>c.kind==='energy'&&c.isSpecial)):mon.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type).length;
    assert(n>0);assert.equal(mon.hp,print.facts.hp+plan.amount*(plan.mode==='energyThreshold'?Number(n>=plan.threshold):n));
    const bad=port(before);assert.equal(bad.dispatch('you',{type:'use_ability',sourceInstanceId:mon.id,abilityId:e.effectId}).ok,false);
    assert.deepEqual(bad.getSnapshot(),before);
  }
  if(e.plan.mechanic==='SKYLINE'&&t.skylineHolderId){
    const own=before.players[0],other=before.players[1],holder=own.bench.find(c=>c.id===t.skylineHolderId);
    assert(E.getReferenceEffectRecord(holder).abilities.some(a=>a.effectId===e.effectId));
    assert(holder.evolutionCards?.length>0);
    assert.equal(own.active.retreatCost,0);
    assert.equal(holder.retreatCost,E.getReferenceEffectRecord(holder).facts.retreatCost);
    assert.equal(other.active.retreatCost,E.getReferenceEffectRecord(other.active).facts.retreatCost);
    assert(p.getCardInfo('you',holder.id).entries.some(a=>a.id===e.effectId&&a.active===true));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
  }
  if(['PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT'].includes(e.plan.mechanic)){
    const mon=before.players[0].active,print=E.getReferenceEffectRecord(mon);
    assert(print.abilities.some(a=>a.effectId===e.effectId));
    assert.equal(mon.retreatCost,e.plan.mechanic==='PASSIVE_EMPTY_ENERGY_RETREAT'?print.facts.retreatCost:0);
    const bad=port(before);assert.equal(bad.dispatch('you',{type:'use_ability',sourceInstanceId:mon.id,abilityId:e.effectId}).ok,false);
    assert.deepEqual(bad.getSnapshot(),before);
  }
  if(e.plan.mechanic==='PASSIVE_CONTEXT_COST_DISCOUNT'){
    const plan=e.plan,baseline=JSON.parse(JSON.stringify(before)),[own,other]=baseline.players;
    const action=t.action||o.action;
    if(plan.mode==='opponentDiscardNameContains'){
      const eligible=c=>E.getReferenceEffectRecord(c)?.name.includes(plan.name);
      assert(other.discard.some(eligible));other.deck.push(...other.discard.filter(eligible));other.discard=other.discard.filter(c=>!eligible(c));
      assert.equal(own.active.energyCards.length,1);
    }else if(plan.mode==='discardName'){
      const eligible=c=>E.getReferenceEffectRecord(c)?.name===plan.name;
      own.deck.push(...own.discard.filter(eligible));own.discard=own.discard.filter(c=>!eligible(c));
    }else if(plan.mode==='handCountsEqual'){
      assert.equal(own.hand.length,other.hand.length);
      if(!other.deck.length)return {status:'BLOCKED',reason:'NO_HAND_COUNT_COST_NEGATIVE_RESOURCE'};
      other.hand.push(other.deck.pop());
    }else if(plan.mode==='opponentHandExact'){
      other.deck.push(other.hand.pop());
    }else if(plan.mode==='opponentBench'){
      // Preserve physical cards and attachments while removing the opponent Bench condition.
      for(const mon of other.bench){other.hand.push(...(mon.energyCards||[]),...(mon.tools||[]),...(mon.evolutionCards||[]));const card={...mon};for(const key of ['energyCards','tools','evolutionCards','energies','damage','cardId','enteredTurn','statusCondition'])delete card[key];other.hand.push(card);}
      other.bench=[];
    }else if(plan.mode==='ownAllNames'){
      const i=own.bench.findIndex(c=>plan.names.includes(E.getReferenceEffectRecord(c)?.name)&&!c.energyCards?.length&&!c.tools?.length&&!c.evolutionCards?.length);
      if(i<0)return {status:'BLOCKED',reason:'NAMED_FIELD_NEGATIVE_FIXTURE_REQUIRED'};
      const mon=own.bench.splice(i,1)[0],card={...mon};
      for(const key of ['energyCards','tools','evolutionCards','energies','damage','cardId','enteredTurn','statusCondition'])delete card[key];
      own.hand.push(card);
    }
    assert.deepEqual(S.identities(before),S.identities(baseline));
    const replay=port(baseline);
    const denied=replay.dispatch('you',action);
    assert.equal(denied.ok,false,'CONTEXT_DISCOUNT_MUST_REQUIRE_CONDITION');
    assert(JSON.stringify(denied).includes('INSUFFICIENT_VERIFIED_ENERGY'),'CONTEXT_DISCOUNT_NEGATIVE_MUST_FAIL_PAYMENT:'+JSON.stringify(denied));
    assert.deepEqual(B.canonical(JSON.parse(JSON.stringify(replay.getSnapshot()))),B.canonical(baseline));
    // The attack's complete independent effect slot still has to pass its own verifier.
    // Here verify the exact printed action was executed at the discounted payment.
    assert(after.history.slice(before.history.length).some(ev=>ev.type==='attack'&&ev.details?.effectId===t.trigger.effectId&&ev.details.referenceOfficialCardId===E.getReferenceEffectRecord(before.players[0].active).officialCardId),'DISCOUNTED_PRINTED_ATTACK_MISSING');
    if(['VANILLA_DAMAGE','ATTACK_NAMED_NEXT_TURN_LOCK','NO_NEXT_ATTACK'].includes(t.trigger.plan.mechanic)&&Number(t.trigger.damage)>0)
      verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage));
  }
  if(e.plan.mechanic==='PASSIVE_NAMED_PRIZE_DISCOUNT'){
    const baseline=JSON.parse(JSON.stringify(before)),other=baseline.players[1];
    while(other.prizes<6){other.prizeCards.push(other.hand.pop());other.prizes++;}
    const replay=port(baseline),action=t.action||o.action;
    assert.equal(replay.dispatch('you',action).ok,false);
    assert.deepEqual(B.canonical(JSON.parse(JSON.stringify(replay.getSnapshot()))),B.canonical(baseline));
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.amount>0));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage));
    if(t.trigger.plan.mechanic==='ATTACK_NAMED_NEXT_TURN_LOCK'){
      const lock=after.players[0].active?.referenceNamedAttackLock;
      assert.equal(lock?.turn,before.turnNumber+2);
      assert.equal(lock?.attackName,t.trigger.name);
    }
    if(t.trigger.plan.mechanic==='NO_NEXT_ATTACK'){
      assert.equal(after.players[0].active?.referenceCannotAttackTurn,before.turnNumber+2);
    }
  }
  if(e.plan.mechanic==='TRAINER_SWITCH_OR_EX_V_BOOST'){
    const action=t.action||o.action;
    assert.equal(action.selections.mode[0],'boost');
    assert.equal(after.players[0].referenceExVDamageBoost?.turn,before.turnNumber);
    assert.equal(after.players[0].referenceExVDamageBoost?.amount,e.plan.amount);
    if(before.players[0].bench.length){
      const replay=port(before),target=before.players[0].bench[0].id;
      // The selected option changes the required target, not just the label.
      const requests=o.requests||[];
      const benchRequest=requests.find(r=>r.key==='ownBench');
      assert(benchRequest?.dependencies?.some(r=>r.kind==='countWhenSelected'&&r.value==='switch'));
      assert.equal(replay.dispatch('you',{...action,selections:{mode:['switch'],ownBench:[]}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
      assert(replay.dispatch('you',{...action,selections:{mode:['switch'],ownBench:[target]}}).ok);
      assert.equal(replay.getSnapshot().players[0].active.id,target);
      assert(!replay.getSnapshot().players[0].referenceExVDamageBoost);
      const invalid=port(before);
      assert.equal(invalid.dispatch('you',{...action,selections:{mode:['boost'],ownBench:[target]}}).ok,false);
      assert.deepEqual(invalid.getSnapshot(),before);
    }
  }
  if(e.plan.mechanic==='TOOL_RETRY_BADGE'){
    const action=t.action||o.action,holder=after.players[0].active,print=E.getReferenceEffectRecord(holder);
    if(holder.id!==action.targetInstanceId||!holder.tools.some(c=>c.id===t.sourceId)||!print.facts.types.includes('無色'))return {status:'BLOCKED',reason:'NO_RETRY_BADGE_ACTIVE_HOLDER'};
    const eligible=a=>a.plan?.mechanic==='FIXED_COIN_HITS'&&a.plan.flips>=2&&a.plan.flips<=4&&a.plan.unit>0&&(a.plan.base||0)+a.plan.flips*a.plan.unit<=120&&a.cost.length<=3&&a.cost.every(t=>t==='無色');
    const idx=print.attacks.findIndex(eligible);
    if(idx<0)return {status:'BLOCKED',reason:'NO_RETRY_BADGE_COIN_ATTACK'};
    const attack={...print.attacks[idx],effectIndex:idx},plan=attack.plan,attackAction={type:'attack_turn',attackIndex:idx};
    const start=JSON.parse(JSON.stringify(after)),own=start.players[0],defender=start.players[1].active;
    if(holder.statusCondition||defender.statusCondition||defender.tools?.length||E.getReferenceEffectRecord(defender).abilities.length||defender.hp-defender.damage<=(plan.base||0)+plan.flips*plan.unit)return {status:'BLOCKED',reason:'RETRY_BADGE_CONFOUNDED_FIXTURE'};
    own.deck.push(...own.active.energyCards.splice(0));own.active.energies=[];
    for(const type of attack.cost){
      const zone=[own.deck,own.hand].find(cards=>cards.some(c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type)));
      if(!zone)return {status:'BLOCKED',reason:'NO_RETRY_BADGE_PAYMENT'};
      own.active.energyCards.push(zone.splice(zone.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type)),1)[0]);
    }
    // Choose a deterministic seed whose two entire groups yield distinct nonzero damage.
    const count=xs=>xs.filter(Boolean).length;
    const groups=seed=>{
      let state=seed;const rolls=[];
      for(let i=0;i<2*plan.flips;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;rolls.push(state<2147483648);}
      return [rolls.slice(0,plan.flips),rolls.slice(plan.flips)];
    };
    let seed=0;while(seed<10000){const [first,second]=groups(seed);if(count(first)>0&&count(second)>0&&count(first)!==count(second))break;seed++;}
    assert(seed<10000,'NO_DISTINCT_RETRY_GROUP_SEED');start.referenceRngState=seed;
    const [initial,replacement]=groups(seed);
    const without=JSON.parse(JSON.stringify(start));without.players[0].discard.push(...without.players[0].active.tools.splice(0));
    const control=port(without);
    if(!control.dispatch('you',attackAction).ok)return {status:'BLOCKED',reason:'NO_RETRY_BADGE_LEGAL_ATTACK'};
    assert(!control.getSnapshot().pendingReferenceChoice);
    verifyPrintedAttack(without,control.getSnapshot(),attack,(plan.base||0)+count(initial)*plan.unit);
    for(const decision of ['keep','retry']){
      const replay=port(start);assert(replay.dispatch('you',attackAction).ok);
      const pending=replay.getSnapshot(),choice=pending.pendingReferenceChoice;
      assert.equal(choice?.kind,'TOOL_RETRY_BADGE');
      assert.equal(choice.attachmentId,t.sourceId);
      assert.deepEqual(Array.from(choice.results),initial);
      assert.deepEqual(Array.from(choice.options),['keep','retry']);
      assert.equal(pending.players[1].active.damage,defender.damage);
      assert.equal(pending.turnNumber,start.turnNumber);
      assert(!pending.history.slice(start.history.length).some(ev=>ev.type==='attack'));
      const saved=JSON.stringify(pending);
      assert.equal(replay.dispatch('ai',{type:'resolve_reference_choice',retryDecision:decision}).ok,false);
      assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',retryDecision:'invalid'}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),saved);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),saved);
      assert(replay.dispatch('you',{type:'resolve_reference_choice',retryDecision:decision}).ok);
      const resolved=replay.getSnapshot(),expected=decision==='retry'?replacement:initial;
      assert(!resolved.pendingReferenceChoice);
      const events=resolved.history.slice(pending.history.length);
      assert.deepEqual(Array.from(events.filter(ev=>ev.player==='you'&&ev.details?.command==='COIN_FLIP'&&ev.details?.reference!==true),ev=>ev.details.heads),expected);
      verifyPrintedAttack(start,resolved,attack,(plan.base||0)+count(expected)*plan.unit);
      assert.equal(resolved.players[0].referenceRetryTurn===start.turnNumber,decision==='retry');
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(resolved)));
      const final=JSON.stringify(resolved);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),final);
    }
  }
  if(['TOOL_EX_ATTACK_BOOST','TOOL_PRIZE_COST_DISCOUNT','TOOL_STATUS_ATTACK_BOOST'].includes(e.plan.mechanic)){
    const action=t.action||o.action,own=after.players[0],other=after.players[1];
    const holder=[own.active,...own.bench].find(c=>c.id===action.targetInstanceId);
    assert(holder?.tools.some(c=>c.id===t.sourceId));
    // Tool execution must be proved using a subsequent real attack, not merely attachment.
    if(holder!==own.active)return {status:'BLOCKED',reason:'TOOL_FIXTURE_NOT_ACTIVE'};
    const print=E.getReferenceEffectRecord(holder),idx=print.attacks.findIndex(a=>a.plan?.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&(e.plan.mechanic!=='TOOL_PRIZE_COST_DISCOUNT'||a.cost.includes('無色')));
    if(idx<0)return {status:'BLOCKED',reason:'NO_TOOL_ATTACK_FIXTURE'};
    const attack=print.attacks[idx],start=JSON.parse(JSON.stringify(after)),p0=start.players[0],p1=start.players[1];
    const testAction={type:'attack_turn',attackIndex:idx};
    if(e.plan.mechanic==='TOOL_EX_ATTACK_BOOST'){
      if(!E.getReferenceEffectRecord(other.active).name.endsWith('ex')||e.plan.nonRuleOnly&&print.facts.rulePokemon)return {status:'BLOCKED',reason:'NO_TOOL_EX_MATCHUP'};
    }else if(e.plan.mechanic==='TOOL_STATUS_ATTACK_BOOST'){
      assert.equal(p0.active.statusCondition,e.plan.holderStatus);
    }else{
      while(p1.prizes>1){p1.hand.push(p1.prizeCards.pop());p1.prizes--;}
      if(p0.prizes<=p1.prizes)return {status:'BLOCKED',reason:'NO_PRIZE_ADVANTAGE_FIXTURE'};
    }
    const required=attack.cost.slice();
    if(e.plan.mechanic==='TOOL_PRIZE_COST_DISCOUNT')for(let n=0;n<e.plan.amount;n++){const i=required.indexOf('無色');if(i>=0)required.splice(i,1);}
    for(const type of (e.plan.mechanic==='TOOL_STATUS_ATTACK_BOOST'?[]:required)){
      const i=p0.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&(type==='無色'||c.energyType===type));
      if(i<0)return {status:'BLOCKED',reason:'NO_TOOL_PAYMENT_FIXTURE'};
      p0.active.energyCards.push(p0.deck.splice(i,1)[0]);
    }
    const base=JSON.parse(JSON.stringify(start));base.players[0].discard.push(...base.players[0].active.tools.splice(0));
    const withTool=port(start),withoutTool=port(base);
    if(!withTool.dispatch('you',testAction).ok)return {status:'BLOCKED',reason:'TOOL_ATTACK_UNAVAILABLE'};
    if(e.plan.mechanic==='TOOL_PRIZE_COST_DISCOUNT'){
      assert.equal(withoutTool.dispatch('you',testAction).ok,false);
    }else{
      assert(withoutTool.dispatch('you',testAction).ok);
      const trigger={...attack,effectIndex:idx};
      verifyPrintedAttack(start,withTool.getSnapshot(),trigger,Number(attack.damage)+e.plan.amount);
      verifyPrintedAttack(base,withoutTool.getSnapshot(),trigger,Number(attack.damage));
      if(e.plan.mechanic==='TOOL_STATUS_ATTACK_BOOST'){
        const healthy=JSON.parse(JSON.stringify(start));
        healthy.players[0].active.statusCondition=null;delete healthy.players[0].active.statusConditionInfo;
        const negative=port(healthy);assert(negative.dispatch('you',testAction).ok);
        verifyPrintedAttack(healthy,negative.getSnapshot(),trigger,Number(attack.damage));
        assert.deepEqual(S.identities(start),S.identities(withTool.getSnapshot()));
        const saved=withTool.getSnapshot();assert(withTool.restoreSession(withTool.getResumeSnapshot()).ok);assert.deepEqual(withTool.getSnapshot(),saved);
      }
    }
  }
  if(e.plan.mechanic==='PASSIVE_IGNORE_ACTIVE_DEFENSE'){
    const attacker=before.players[0].active,defender=before.players[1].active,action=t.action||o.action;
    assert(E.getReferenceEffectRecord(attacker).abilities.some(a=>a.effectId===e.effectId));
    assert.equal(defender.referenceProtection.opponentTurn,before.turnNumber);
    const plan=t.trigger.plan,amount=plan.mechanic==='ATTACK_STATUS_BONUS_DAMAGE'?plan.base+(defender.statusCondition?plan.bonus:0):Number(t.trigger.damage);
    const damageProof={...t.trigger,plan:{...plan,skipResistance:plan.skipResistance||e.plan.ignoreResistance}};
    verifyPrintedAttack(before,after,damageProof,amount);
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id&&ev.amount>0));
    const suppressed=JSON.parse(JSON.stringify(before)),own=suppressed.players[0];
    const index=own.deck.findIndex(c=>E.getReferenceEffectRecord(c)?.mainPlan?.mechanic===t.trigger.proofDefenseBypass);
    assert(index>=0);suppressed.stadium=own.deck.splice(index,1)[0];suppressed.stadiumOwner=own.id;
    if(E.getReferenceEffectRecord(suppressed.stadium)?.mainPlan?.paired){
      const source=suppressed.stadium.validationReference;
      const mate=own.deck.findIndex(c=>c.validationReference?.officialCardId===source.officialCardId&&c.validationReference.combinedHalf!==source.combinedHalf);
      assert(mate>=0,'DEFENSE_BYPASS_SUPPRESSION_PAIR_MISSING');
      suppressed.referenceStadiumPair=own.deck.splice(mate,1)[0];
    }
    const replay=port(suppressed);assert(replay.dispatch('you',action).ok);
    const result=replay.getSnapshot();
    assert(result.history.slice(suppressed.history.length).some(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===defender.id&&ev.details.amount===0));
    assert.equal(result.players[1].active.damage,defender.damage);
    assert.deepEqual(S.identities(suppressed),S.identities(result));
  }
  if(e.plan.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&e.plan.mode==='coinKnockout'){
     const defender=before.players[1].active,attacker=before.players[0].active,action=t.action||o.action;
     const inField=(state,side,ident)=>[state.players[side].active,...state.players[side].bench].some(c=>c?.id===ident);
     const flips=(state,start)=>state.history.slice(start.history.length).filter(ev=>ev.details?.command==='COIN_FLIP'&&ev.details?.effectId===e.effectId);
     for(const [seed,heads] of [[0,true],[682,false]]){
       const start=structuredClone(before);start.referenceRngState=seed;
       const replay=port(start);assert(replay.canDispatch('you',action));assert(replay.dispatch('you',action).ok);
       let end=replay.getSnapshot();
       const coins=flips(end,start);
       assert.equal(coins.length,1);assert.equal(coins[0].details.heads,heads);
       assert.equal(coins[0].details.targetInstanceId,attacker.id);
       assert.equal(coins[0].details.sourceInstanceId,defender.id);
       assert(end.history.slice(start.history.length).some(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===defender.id&&ev.details.amount>=defender.hp-defender.damage));
       assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
       for(let i=0;i<12&&(end.pendingPrizeSelection||end.pendingReferenceChoice?.kind==='PROMOTE');i++){
         if(end.pendingPrizeSelection){
           const {playerId,count}=end.pendingPrizeSelection,owner=end.players.find(p=>p.id===playerId);
           const slots=owner.prizeSlots.flatMap((card,i)=>card?[i]:[]).slice(0,count);
           assert(replay.dispatch(playerId,{type:'take_prizes',slots}).ok);
         }else{
           const {playerId,options}=end.pendingReferenceChoice;
           assert(replay.dispatch(playerId,{type:'resolve_reference_choice',benchInstanceId:options[0]}).ok);
         }
         end=replay.getSnapshot();
       }
       assert(!end.pendingPrizeSelection);assert.notEqual(end.pendingReferenceChoice?.kind,'PROMOTE');
       assert(!inField(end,1,defender.id));assert.equal(inField(end,0,attacker.id),!heads);
       assert.equal(start.players[0].prizes-end.players[0].prizes,Math.min(start.players[0].prizes,defender.prizeCount??1));
       assert.equal(start.players[1].prizes-end.players[1].prizes,heads?Math.min(start.players[1].prizes,attacker.prizeCount??1):0);
       assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
       assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
     }
     // Last-prize outcome must be evaluated only after both knockout awards.
     if(before.players.some(side=>!side.bench.length))return {status:'BLOCKED',reason:'NO_COIN_KO_LAST_PRIZE_BENCH_FIXTURE'};
     for(const [seed,heads] of [[0,true],[682,false]]){
       const start=structuredClone(before);start.referenceRngState=seed;
       for(const side of start.players){
         side.hand.push(...side.prizeCards.splice(1));side.prizes=1;
         side.prizeSlots=side.prizeCards.map(c=>c.id);
       }
       const replay=port(start);assert(replay.dispatch('you',action).ok);
       let end=replay.getSnapshot();
       assert.equal(flips(end,start).length,1);
       assert.equal(flips(end,start)[0].details.heads,heads);
       for(let i=0;i<12&&end.pendingPrizeSelection;i++){
         assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
         const {playerId,count}=end.pendingPrizeSelection,owner=end.players.find(p=>p.id===playerId);
         const slots=owner.prizeSlots.flatMap((card,index)=>card?[index]:[]).slice(0,count);
         assert(replay.dispatch(playerId,{type:'take_prizes',slots}).ok);
         end=replay.getSnapshot();
       }
       assert(!end.pendingPrizeSelection);
       assert.equal(end.status,'finished');
       assert.equal(end.winner,heads?null:start.players[0].id);
       assert.equal(end.players[0].prizes,0);
       assert.equal(end.players[1].prizes,heads?0:1);
       assert(!inField(end,1,defender.id));
       assert.equal(inField(end,0,attacker.id),!heads);
       assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
       assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
       assert.deepEqual(replay.getSnapshot(),end);
     }
     for(const protect of [false,true]){
       const start=structuredClone(before);start.referenceRngState=0;
       if(protect)start.players[1].active.referenceProtection={opponentTurn:before.turnNumber};
       else start.players[1].active.damage=0;
       const replay=port(start);assert(replay.dispatch('you',action).ok);
       const end=replay.getSnapshot();assert.equal(flips(end,start).length,0);
       assert(inField(end,1,defender.id));assert(inField(end,0,attacker.id));
       assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
     }
   }
   if(e.plan.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&e.plan.mode!=='coinKnockout'){
    const defender=before.players[1].active,attacker=before.players[0].active,action=t.action||o.action;
    assert(effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id&&ev.amount>0));
    const reactions=effectEvents.filter(ev=>ev?.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&ev.effectId===e.effectId);
    assert.equal(reactions.length,1);assert.equal(reactions[0].targetInstanceId,attacker.id);
    if(e.plan.status){assert.equal(reactions[0].command,'STATUS_CONDITION');assert.equal(reactions[0].status,e.plan.status);}
    else{const expected=e.plan.mode==='energy'?defender.energyCards.filter(c=>!c.isSpecial&&c.energyType===e.plan.type).length*e.plan.counterCount:e.plan.counterCount;assert.equal(reactions[0].counterCount,expected);
      assert(effectEvents.some(ev=>ev?.command==='PLACE_DAMAGE_COUNTERS'&&ev.targetInstanceId===attacker.id&&ev.counterCount===expected));
    }
    if(e.plan.mode==='energy'||e.plan.mode==='knockout'){
      const negative=structuredClone(before),side=negative.players[1];
      if(e.plan.mode==='energy'){for(const c of side.active.energyCards.filter(c=>!c.isSpecial&&c.energyType===e.plan.type))side.deck.push(side.active.energyCards.splice(side.active.energyCards.indexOf(c),1)[0]);side.active.energies=[];}
      else side.active.damage=0;
      const retry=port(negative);assert(retry.dispatch('you',action).ok);assert(!retry.getSnapshot().history.slice(before.history.length).some(ev=>ev.details?.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&ev.details?.effectId===e.effectId));
    }
    // Zero attack damage must not trigger the reaction.
    const protectedGame=JSON.parse(JSON.stringify(before));protectedGame.players[1].active.referenceProtection={opponentTurn:before.turnNumber};
    const replay=port(protectedGame);assert(replay.dispatch('you',action).ok);
    const result=replay.getSnapshot(),events=result.history.slice(protectedGame.history.length).map(ev=>ev.details);
    assert(events.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id&&ev.amount===0));
    assert(!events.some(ev=>ev?.mechanic==='PASSIVE_ACTIVE_HIT_RETALIATION'&&ev.effectId===e.effectId));
    assert.deepEqual(S.identities(protectedGame),S.identities(result));
  }
  if(['PASSIVE_COIN_DAMAGE_GUARD','PASSIVE_COIN_KO_SURVIVAL'].includes(e.plan.mechanic)){
    const defender=before.players[1].active,action=t.action||o.action,guard=e.plan.mechanic==='PASSIVE_COIN_DAMAGE_GUARD';
    assert(E.getReferenceEffectRecord(defender).abilities.some(a=>a.effectId===e.effectId));
    for(const [seed,heads] of [[0,true],[682,false]]){
      const start=structuredClone(before);start.referenceRngState=seed;
      const replay=port(start);assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(ev=>ev.details);
      const trigger=events.find(ev=>ev?.mechanic===e.plan.mechanic&&ev.effectId===e.effectId&&typeof ev.heads==='boolean');
      assert(trigger&&trigger.heads===heads);
      const hit=events.find(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id);
      assert(hit);
      const survivor=[end.players[1].active,...end.players[1].bench].find(c=>c?.id===defender.id);
      if(heads){assert(survivor);if(guard){assert.equal(hit.amount,0);assert.equal(survivor.damage,defender.damage);}else{assert(hit.amount>=defender.hp-defender.damage);assert.equal(survivor.hp-survivor.damage,10);}}
      else{assert(hit.amount>0);if(!guard)assert(!survivor);}
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
    }
    if(e.plan.energyType){
      const noEnergy=structuredClone(before),side=noEnergy.players[1];side.deck.push(...side.active.energyCards.splice(0));
      noEnergy.referenceRngState=0;const replay=port(noEnergy);assert(replay.dispatch('you',action).ok);
      assert(!replay.getSnapshot().history.slice(noEnergy.history.length).some(ev=>ev.details?.mechanic===e.plan.mechanic&&ev.details?.effectId===e.effectId));
    }
  }
  if(e.plan.mechanic==='PASSIVE_FULL_HP_SURVIVAL'){
    const defender=before.players[1].active,action=t.action||o.action;
    assert.equal(defender.damage,0);assert(after.players[1].active?.id===defender.id);
    assert.equal(after.players[1].active.hp-after.players[1].active.damage,e.plan.remainingHp);
    const incoming=effectEvents.find(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===defender.id);
    assert(incoming&&incoming.amount>=defender.hp);
    assert(effectEvents.some(ev=>ev?.mechanic==='PASSIVE_FULL_HP_SURVIVAL'&&ev.effectId===e.effectId&&ev.remainingHp===10));
    assert.equal(after.players[0].prizes,before.players[0].prizes);
    const injured=JSON.parse(JSON.stringify(before));injured.players[1].active.damage=10;
    const retry=port(injured);assert(retry.dispatch('you',action).ok);
    const next=retry.getSnapshot();assert(![next.players[1].active,...next.players[1].bench].some(c=>c?.id===defender.id));
    assert(next.history.slice(injured.history.length).some(ev=>ev.type==='knockout'&&ev.details?.targetPlayerId==='ai'));
    assert(!next.history.slice(injured.history.length).some(ev=>ev.details?.mechanic==='PASSIVE_FULL_HP_SURVIVAL'));
    assert.deepEqual(S.identities(injured),S.identities(next));
  }
  if(e.plan.mechanic==='PASSIVE_OPPONENT_ATTACK_REDUCTION'||e.plan.mechanic==='PASSIVE_ENERGY_TEAM_REDUCTION'&&!e.plan.type){
    const plan=e.plan,action=t.action||o.action,baseline=structuredClone(before),[attacking,defending]=baseline.players,printed=Number(t.trigger.damage),outgoing=plan.mechanic==='PASSIVE_OPPONENT_ATTACK_REDUCTION';
    const holder=[before.players[1].active,...before.players[1].bench].find(c=>c.id===t.auraHolderId);
    assert(holder&&E.getReferenceEffectRecord(holder).abilities.some(a=>a.effectId===e.effectId));
    if(outgoing){
      verifyPrintedAttack(before,after,t.trigger,Math.max(0,printed-plan.amount));
      if(plan.requiresAttackerTool){
        assert(attacking.active.tools.length>0);attacking.hand.push(...attacking.active.tools.splice(0));
        const bench=structuredClone(before),side=bench.players[1],i=side.bench.findIndex(c=>!E.getReferenceEffectRecord(c).abilities.length);
        if(i<0)return {status:'BLOCKED',reason:'NO_OUTGOING_REDUCTION_BENCH_PROOF'};
        [side.active,side.bench[i]]=[side.bench[i],side.active];
        const replay=port(bench),start=replay.getSnapshot();assert(replay.dispatch('you',action).ok);verifyPrintedAttack(start,replay.getSnapshot(),t.trigger,Math.max(0,printed-plan.amount));
      }else{
        assert(defending.active.id===holder.id);const i=defending.bench.findIndex(c=>!E.getReferenceEffectRecord(c).abilities.length);
        if(i<0)return {status:'BLOCKED',reason:'NO_OUTGOING_REDUCTION_INACTIVE_PROOF'};
        [defending.active,defending.bench[i]]=[defending.bench[i],defending.active];
      }
    }else{
      assert(before.players[1].bench.some(c=>c.id===holder.id));
      verifyPrintedAttack(before,after,t.trigger,printed,plan.amount);
      const moved=defending.bench.find(c=>c.id===holder.id);assert(moved);moveMegaFixtureToHand(defending,moved);
    }
    const retry=port(baseline),start=retry.getSnapshot();assert(retry.dispatch('you',action).ok);verifyPrintedAttack(start,retry.getSnapshot(),t.trigger,printed);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(start)));assert(retry.restoreSession(retry.getResumeSnapshot()).ok);
  }
  if(e.plan.mechanic==='PASSIVE_ENERGY_TEAM_REDUCTION'&&e.plan.type){
    const plan=e.plan,action=t.action||o.action,baseline=structuredClone(before),side=baseline.players[1],mon=side.active;
    assert(E.getReferenceEffectRecord(mon).abilities.some(a=>a.effectId===e.effectId));
    const typed=mon.energyCards.filter(c=>!c.isSpecial&&c.energyType===plan.type);assert(typed.length);
    for(const c of typed)side.deck.push(mon.energyCards.splice(mon.energyCards.indexOf(c),1)[0]);
    mon.energies=[];
    const retry=port(baseline),start=retry.getSnapshot();assert(retry.dispatch('you',action).ok);
    verifyPrintedAttack(start,retry.getSnapshot(),t.trigger,Number(t.trigger.damage));
    verifyPrintedAttack(before,after,t.trigger,Number(t.trigger.damage),plan.amount);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(start)));
    assert(retry.restoreSession(retry.getResumeSnapshot()).ok);
  }
  if (e.plan.mechanic === "PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION") {
    const defender = E.getReferenceEffectRecord(before.players[1].active);
    assert(defender.abilities.some(ability => ability.effectId === e.effectId));
    verifyPrintedAttack(before, after, t.trigger, Number(t.trigger.damage), e.plan.amount);
    if(e.plan.condition==='attackerTypes'){
      const types=e.plan.attackerTypes,source=E.getReferenceEffectRecord(before.players[0].active);
      assert(types.some(t=>source.facts.types.includes(t)));
      assert(before.players[1].active.evolutionCards?.length===defender.facts.stage);
      for(const proof of [...types.slice(1).map(proofAttackType=>({proofAttackType})),{proofWrongType:true}]){
        const replay=prepare(defender,{...e,...proof},'ability');
        if(replay.blocked)return {status:'BLOCKED',reason:replay.blocked};
        const start=replay.port.getSnapshot(),record=E.getReferenceEffectRecord(start.players[0].active);
        assert(proof.proofWrongType?!types.some(t=>record.facts.types.includes(t)):record.facts.types.includes(proof.proofAttackType));
        const option=effectOption(replay,e);
        assert(option&&(option.ok??option.enabled));assert(replay.port.dispatch('you',option.action).ok);
        const result=replay.port.getSnapshot();
        verifyPrintedAttack(start,result,replay.trigger,Number(replay.trigger.damage),proof.proofWrongType?0:e.plan.amount);
        assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
        assert(replay.port.restoreSession(replay.port.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(replay.port.getSnapshot()),JSON.stringify(result));
      }
    }else if(e.plan.condition){
      const start=JSON.parse(JSON.stringify(before)),side=start.players[1],mon=side.active;
      if(e.plan.condition==='hasEnergy'){
        assert(mon.energyCards.length>0);side.deck.push(...mon.energyCards.splice(0));mon.energies=[];
      }else{assert.equal(mon.damage,0);mon.damage=10;}
      const retry=port(start),action=t.action||o.action;
      assert(retry.dispatch('you',action).ok);
      const result=retry.getSnapshot();
      verifyPrintedAttack(start,result,t.trigger,Number(t.trigger.damage),0);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
      assert(retry.restoreSession(retry.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(retry.getSnapshot()),JSON.stringify(result));
    }
  }
  if(e.plan.mechanic==='ATTACK_OPTIONAL_ENERGY_BONUS'){
    const own=before.players[0],plan=e.plan,action=t.action||o.action;
    const eligible=own.active.energyCards.filter(c=>!c.isSpecial&&(!plan.type||c.energyType===plan.type));
    if(!eligible.length)return {status:'BLOCKED',reason:'NO_OPTIONAL_ENERGY_BONUS_PROOF'};
    for(const bonus of [false,true]){
      const chosen=bonus?(plan.all?own.active.energyCards:eligible.slice(0,1)).map(c=>c.id):[];
      const selections=plan.all?{mode:[bonus?'bonus':'base']}:{energy:chosen};
      const replay=port(before);assert(replay.dispatch('you',{...action,selections}).ok);
      const result=replay.getSnapshot(),side=result.players[0];
      verifyPrintedAttack(before,result,e,plan.base+(bonus?plan.bonus:0));
      assert(chosen.every(id=>side[plan.destination].some(c=>c.id===id)));
      assert.deepEqual(Array.from(side.active.energyCards,c=>c.id),Array.from(own.active.energyCards.filter(c=>!chosen.includes(c.id)),c=>c.id));
      const events=result.history.slice(before.history.length).map(ev=>ev.details);
      assert.equal(events.filter(ev=>ev?.command==='SHUFFLE_DECK'&&!ev.reference).length,bonus&&plan.destination==='deck'?1:0);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(result)));
    }
    if(!plan.all){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{energy:[eligible[0].id,eligible[0].id]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));}
  }
  if ((t.trigger || e).plan.mechanic === "ATTACK_DISCARD_BENCH_ENERGY_BONUS") {
    const effect = t.trigger || e;
    const action = o.action;
    const chosen = action.selections.energy;
    assert.equal(chosen.length, effect.plan.maxDiscard);
    for (let count = 0; count <= chosen.length; count++) {
      const replay = port(before);
      const energy = chosen.slice(0, count);
      assert(replay.dispatch("you", { ...action, selections: { energy } }).ok);
      const resolved = replay.getSnapshot();
      verifyPrintedAttack(before, resolved, effect, effect.plan.base + count * effect.plan.unit);
      const [own] = resolved.players;
      assert.deepEqual(Array.from(own.discard.slice(before.players[0].discard.length), card => card.id), Array.from(energy));
      assert(own.bench.every(card => card.energyCards.every(attached => !energy.includes(attached.id))));
      assert.deepEqual(S.identities(before), S.identities(resolved));
    }
    const invalid = port(before);
    for (const energy of [[chosen[0], chosen[0]], [before.players[0].active.energyCards[0].id]]) {
      assert.equal(invalid.dispatch("you", { ...action, selections: { energy } }).ok, false);
      assert.deepEqual(invalid.getSnapshot(), before);
    }
  }
  if(e.plan.mechanic==='PASSIVE_CONTEXT_ATTACK_GATE'){
    const short=JSON.parse(JSON.stringify(before)),[own,other]=short.players,plan=e.plan;
    if(plan.mode==='ownHand'){
      assert.equal(own.hand.length,plan.required);own.deck.unshift(own.hand.pop());
    }else{
      const qualifies=c=>{const name=E.getReferenceEffectRecord(c).name;return name.endsWith('ex')||/V(?:MAX|STAR)?$/.test(name);};
      assert(!qualifies(other.active)&&other.bench.some(qualifies));
      for(const c of other.bench.filter(qualifies)){
        assert(!c.evolutionCards?.length&&!c.tools?.length&&!c.energyCards?.length);
        other.bench.splice(other.bench.indexOf(c),1);
        for(const k of ['cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'])delete c[k];
        other.deck.push(c);
      }
    }
    const replay=port(short),saved=replay.getSnapshot(),option=effectOption({...t,port:replay},e);
    assert((option.errors||option.disabledReasons).includes('CONTEXT_ATTACK_REQUIREMENT'));
    assert.equal(replay.dispatch('you',o.action).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(saved));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(saved));
  }
  if (e.plan.mechanic === "PASSIVE_ROCKET_TEAM_ATTACK_GATE") {
    const short = structuredClone(before);
    const [own] = short.players;
    const teammate = own.bench.pop();
    own.deck.push(...teammate.energyCards, { ...teammate, energyCards: [], energies: [] });
    const replay = port(short);
    const saved = replay.getSnapshot();
    const option = effectOption({ ...t, port: replay }, e);
    assert((option.errors || option.disabledReasons).includes("ROCKET_TEAM_ATTACK_REQUIREMENT"));
    assert.equal(replay.dispatch("you", o.action).ok, false);
    assert.deepEqual(replay.getSnapshot(), saved);
  }
  if(e.plan.mechanic==='EXCITE_DIVE'){
    const source=before.players[0].hand.find(card=>card.id===t.sourceId);
    const entered=after.players[0].bench.find(card=>card.id===t.sourceId);
    assert(source&&entered&&entered.stage===source.stage);
    assert.equal(entered.validationReference.officialCardId,source.validationReference.officialCardId);
    assert(!after.players[0].hand.some(card=>card.id===t.sourceId));
  }
  if(e.plan.mechanic==='TRAINER_RETURN_OWN_STACK'){
    const q=e.plan,action=t.action||o.action,own=before.players[0],target=own.bench.find(c=>c.tools.length&&c.energyCards.length&&(!q.type||E.getReferenceEffectRecord(c).facts.types.includes(q.type)));
    assert(target&&target.energyCards.length&&target.tools.length);
    const replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:[target.id]}}).ok);const end=replay.getSnapshot(),next=end.players[0],stack=[target,...(target.evolutionCards||[]),...target.tools,...target.energyCards];
    assert(stack.every(c=>next[q.destination].some(x=>x.id===c.id)));assert(!next.bench.some(c=>c.id===target.id));assert.equal(next.active.id,own.active.id);
    const checkBare=(side,ident)=>{
      const card=side[q.destination].find(c=>c.id===ident);assert(card,'RETURN_STACK_BARE_MISSING');
      for(const key of ['damage','energies','energyCards','tools','evolutionCards','statusCondition','statusConditionInfo','enteredTurn','evolvedTurn','entryWindow','referenceActiveEntryWindow','referenceEvolutionWindow','referenceExAttackProtection','validationBase'])
        assert.equal(Object.prototype.hasOwnProperty.call(card,key),false,'RETURN_STACK_STALE_'+key);
    };
    checkBare(next,target.id);
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
    // Reuse the existing legal typed target as Active, retaining all physical cards.
    const activeStart=structuredClone(before),side=activeStart.players[0],index=side.bench.findIndex(c=>c.id===target.id);
    [side.active,side.bench[index]]=[side.bench[index],side.active];
    side.active.statusCondition='CONFUSED';
    const replacement=side.bench[index].id,activeReplay=port(activeStart);
    assert(activeReplay.dispatch('you',{...action,selections:{cards:[target.id]}}).ok,'RETURN_ACTIVE_STACK');
    let activeEnd=activeReplay.getSnapshot();
    if(activeEnd.pendingReferenceChoice?.kind==='PROMOTE'){
      assert(activeEnd.pendingReferenceChoice.options.includes(replacement));
      assert(activeReplay.dispatch('you',{type:'resolve_reference_choice',benchInstanceId:replacement}).ok,'RETURN_STACK_PROMOTE');
      activeEnd=activeReplay.getSnapshot();
    }
    assert.equal(activeEnd.players[0].active.id,replacement);
    assert.equal(activeEnd.status,'active');assert(!activeEnd.pendingReferenceChoice);
    checkBare(activeEnd.players[0],target.id);
    assert(stack.every(c=>activeEnd.players[0][q.destination].some(x=>x.id===c.id)));
    assert.deepEqual(Array.from(S.identities(activeStart)),Array.from(S.identities(activeEnd)));
    const activeSave=activeReplay.getResumeSnapshot();assert(activeReplay.restoreSession(activeSave).ok);assert.equal(JSON.stringify(activeReplay.getSnapshot()),JSON.stringify(activeEnd));
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{cards:[before.players[1].active.id]}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='TRAINER_SCOPED_ATTACK_BOOST'){
    const q=e.plan,action=t.action||o.action,own=after.players[0],base=structuredClone(after);delete base.players[0].referenceScopedAttackBoosts;
    assert(own.referenceScopedAttackBoosts.some(x=>x.turn===after.turnNumber&&x.scope===q.scope));
    const record=E.getReferenceEffectRecord(own.active),attack=scopedBoostAttack(record,q.scope),index=record.attacks.indexOf(attack),a=E.getLegalActions(base,'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===index);
    if(!a)return {status:'BLOCKED',reason:'NO_SCOPED_BOOST_LEGAL_ATTACK'};
    const damage=state=>{const replay=port(state);assert(replay.dispatch('you',a).ok);return replay.getSnapshot().history.slice(state.history.length).find(ev=>ev.details?.command==='DAMAGE'&&ev.details.targetInstanceId===state.players[1].active.id)?.details.amount;};
    const normal=damage(base),bonus=q.unit?q.unit*(6-base.players[1].prizes):q.amount,def=E.getReferenceEffectRecord(base.players[1].active).facts,att=E.getReferenceEffectRecord(own.active).facts,weak=def.weakness?.types.some(t=>att.types.includes(t))?2:1;
    if(!(normal>0))return {status:'BLOCKED',reason:'NO_POSITIVE_SCOPED_BOOST_ATTACK'};
    assert.equal(damage(after),normal+bonus*weak);assert.equal(damage({...after,turnNumber:after.turnNumber+2}),normal);
    if(q.onlyHandCard){const extra=structuredClone(before),side=extra.players[0];side.hand.push(side.deck.shift());const replay=port(extra);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(extra));}
  }
  if(e.plan.mechanic==='TRAINER_HEAL_DISCARD_ENERGY'){
    const action=t.action||o.action,own=before.players[0],next=after.players[0],holders=[own.active,...own.bench].filter(c=>c.damage>0),target=holders.find(c=>c.id===action.selections.holder[0]),chosen=action.selections['energy'+holders.indexOf(target)]||[],resolved=[next.active,...next.bench].find(c=>c.id===target.id);
    assert.equal(resolved.damage,Math.max(0,target.damage-e.plan.amount));assert.equal(chosen.length,Math.min(1,target.energyCards.length));assert(chosen.every(id=>next.discard.some(c=>c.id===id)));assert.deepEqual(resolved.energyCards.map(c=>c.id),target.energyCards.filter(c=>!chosen.includes(c.id)).map(c=>c.id));
    for(const c of holders.filter(c=>c!==target)){const n=[next.active,...next.bench].find(x=>x.id===c.id);assert.equal(n.damage,c.damage);assert.deepEqual(n.energyCards,c.energyCards);}
  }
  if(e.plan.mechanic==='TRAINER_SWITCH_MOVE_ENERGY'){
    const q=e.plan,action=t.action||o.action,own=before.players[0],next=after.players[0],chosen=action.selections.energy,bench=action.selections.bench[0],previous=own.bench.find(c=>c.id===bench);
    assert.equal(next.active.id,bench);const source=next.bench.find(c=>c.id===own.active.id);assert(source);
    assert.deepEqual(Array.from(source.energyCards,c=>c.id),Array.from(own.active.energyCards.filter(c=>!chosen.includes(c.id)),c=>c.id));
    assert.deepEqual(Array.from(next.active.energyCards,c=>c.id),[...previous.energyCards.map(c=>c.id),...chosen]);
    assert.equal(source.statusCondition,null);
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,energy:['invalid']}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    if(q.optional){const replay=port(before);assert(replay.dispatch('you',{...action,selections:{bench:[bench],energy:[]}}).ok);assert.equal(replay.getSnapshot().players[0].active.id,bench);}
  }
  if(e.plan.mechanic==='TRAINER_DRAW_RETURN_SELF'){
    const q=e.plan,action=t.action||o.action,own=before.players[0],next=after.players[0];
    assert(own.deck.slice(0,2).every(c=>next.hand.some(x=>x.id===c.id)));
    assert(next[q.destination].some(c=>c.id===t.sourceId));assert(!next.discard.some(c=>c.id===t.sourceId));assert(next.turnLimits.supporterUsed);
    const absent=structuredClone(before);removeStadiumFixture(absent,'discard');
    const replay=port(absent);assert(replay.dispatch('you',action).ok);const end=replay.getSnapshot();assert(end.players[0].discard.some(c=>c.id===t.sourceId));assert(absent.players[0].deck.slice(0,2).every(c=>end.players[0].hand.some(x=>x.id===c.id)));assert.deepEqual(Array.from(S.identities(absent)),Array.from(S.identities(end)));
  }
  if(e.plan.mechanic==='TRAINER_DECK_DISCARD'){
    const action=t.action||o.action,own=before.players[0],next=after.players[0],chosen=action.selections.cards;
    assert(chosen.length<=e.plan.limit&&chosen.every(id=>own.deck.some(c=>c.id===id)&&next.discard.some(c=>c.id===id)));
    assert.deepEqual(next.deck.map(c=>c.id).sort(),own.deck.filter(c=>!chosen.includes(c.id)).map(c=>c.id).sort());
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{cards:['invalid']}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
  }
  if(e.plan.mechanic==='TRAINER_DISCARD_FIELD_CARDS'){
    const q=e.plan,action=t.action||o.action,[own,other]=before.players;
    const candidates=[];
    for(const side of q.mode==='bothTools'?[own,other]:[other])for(const holder of [side.active,...side.bench]){
      for(const c of holder.tools)candidates.push({c,side,holder});
      if(q.mode!=='bothTools')for(const c of holder.energyCards.filter(c=>c.isSpecial))candidates.push({c,side,holder});
    }
    if(['opponentAll','opponentOne'].includes(q.mode)&&before.stadium)candidates.push({c:before.stadium,side:before.players.find(p=>p.id===before.stadiumOwner),holder:null});
    const check=(start,end,chosen)=>{
      for(const entry of candidates){const p=end.players.find(x=>x.id===entry.side.id);
        if(chosen.includes(entry.c.id))assert(p.discard.some(c=>c.id===entry.c.id));
        else if(entry.holder){const h=[p.active,...p.bench].find(c=>c.id===entry.holder.id);assert([...h.tools,...h.energyCards].some(c=>c.id===entry.c.id));}
        else assert.equal(end.stadium?.id,entry.c.id);
      }
      for(const side of start.players)for(const h of [side.active,...side.bench]){
        const next=end.players.find(p=>p.id===side.id),mon=[next.active,...next.bench].find(c=>c.id===h.id);
        assert(h.energyCards.filter(c=>!c.isSpecial).every(c=>mon.energyCards.some(x=>x.id===c.id)));
      }
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
    };
    const selections=action.selections||{};
    const selected=q.mode==='opponentAll'?candidates.map(x=>x.c.id):q.mode==='opponentHolder'?Object.entries(selections).filter(([k])=>/^(tools|energyCards)\d+$/.test(k)).flatMap(([,v])=>v):(selections.cards||[]);
    assert(selected.length>0);check(before,after,selected);
    if(q.mode==='opponentOne'){
      for(const entry of candidates){const replay=port(before),nextAction={...action,selections:{...action.selections,cards:[entry.c.id]}};assert(replay.dispatch('you',nextAction).ok);const end=replay.getSnapshot();check(before,end,[entry.c.id]);assert(end.players[0].discard.some(c=>c.id===action.selections.discardCost[0]));}
      const replay=port(before);assert.equal(replay.dispatch('you',{...action,selections:{...action.selections,discardCost:[]}}).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    if(q.mode==='bothTools'&&candidates.length>=2){
      const ids=candidates.slice(0,2).map(x=>x.c.id),replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:ids}}).ok);check(before,replay.getSnapshot(),ids);
    }
    if(q.mode==='opponentHolder'){
      const holder=other.active,chosen=candidates.filter(x=>x.holder===holder);
      const tool=chosen.find(x=>x.c.kind==='tool'),energy=chosen.find(x=>x.c.kind==='energy');
      assert(tool&&energy);
      const holders=[...new Set(candidates.map(x=>x.holder).filter(Boolean))],index=holders.indexOf(holder);
      const both={holder:[holder.id],['tools'+index]:[tool.c.id],['energyCards'+index]:[energy.c.id]};
      const replay=port(before);assert(replay.dispatch('you',{...action,selections:both}).ok);check(before,replay.getSnapshot(),[tool.c.id,energy.c.id]);
      const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...both,['energyCards'+index]:[]}}).ok,false);assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==="TRAINER_DISCARD_SPECIAL_ENERGY"){
    const action=t.action||o.action,chosen=action.selections.energy,planAnyEnergy=e.plan.anyEnergy;
    assert.equal(chosen.length,1);
    const target=[before.players[1].active,...before.players[1].bench].find(c=>c.energyCards.some(e=>e.id===chosen[0]&&(action && (e.isSpecial||planAnyEnergy))));
    assert(target);assert(after.players[1].discard.some(c=>c.id===chosen[0]));
    const resolved=[after.players[1].active,...after.players[1].bench].find(c=>c.id===target.id);
    assert.deepEqual(resolved.energyCards.map(c=>c.id),target.energyCards.filter(c=>c.id!==chosen[0]).map(c=>c.id));
    const basic=target.energyCards.find(c=>!c.isSpecial);
    if(basic){const replay=port(before);assert.equal(replay.dispatch("you",{...action,selections:{energy:[basic.id]}}).ok,!!planAnyEnergy);if(planAnyEnergy)assert(replay.getSnapshot().players[1].discard.some(c=>c.id===basic.id));else assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
    if(e.plan.previousKnockout){
      const start=structuredClone(before);start.history=start.history.filter(ev=>!(ev.type==='knockout'&&ev.turnNumber===start.turnNumber-1&&ev.details?.targetPlayerId===start.players[0].id));
      const replay=port(start);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(start));
    }
  }
  if(e.plan.mechanic==='STADIUM_NAMED_UPGRADE_HP'){
    const plan=e.plan,action=t.action||o.action,prior=before.stadium;
    assert.equal(action.type,'play_stadium');
    assert(prior&&E.getReferenceEffectRecord(prior).name===plan.replaces);
    assert.equal(before.stadiumPlayedTurn,before.turnNumber);
    assert.equal(after.stadium?.id,action.cardId);
    assert.equal(after.turnNumber,before.turnNumber);
    const owner=after.players.find(side=>side.id===before.stadiumOwner);
    assert(owner.discard.some(c=>c.id===prior.id));
    assert(!after.players[0].hand.some(c=>c.id===action.cardId));
    for(let side=0;side<2;side++){
      const old=[before.players[side].active,...before.players[side].bench].filter(Boolean);
      const current=[after.players[side].active,...after.players[side].bench].filter(Boolean);
      const eligible=c=>E.getReferenceEffectRecord(c).name===plan.name;
      assert(old.some(eligible)&&old.some(c=>!eligible(c)));
      for(const c of old){
        const n=current.find(x=>x.id===c.id);
        assert(n);assert.equal(n.hp,c.hp+(eligible(c)?plan.amount:0));assert.equal(n.damage,c.damage);
      }
    }
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    const replay=port(after);
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='STADIUM_STAGE_HP'){
    const plan=e.plan,action=t.action||o.action;
    assert.equal(action.type,'play_stadium');
    assert.equal(after.stadium?.id,action.cardId);
    for(let side=0;side<2;side++){
      const old=[before.players[side].active,...before.players[side].bench].filter(Boolean);
      const current=[after.players[side].active,...after.players[side].bench].filter(Boolean);
      assert(old.some(c=>E.getReferenceEffectRecord(c).facts.stage===plan.stage));
      assert(old.some(c=>E.getReferenceEffectRecord(c).facts.stage!==plan.stage));
      for(const c of old){
        const n=current.find(x=>x.id===c.id),printed=E.getReferenceEffectRecord(c);
        assert(n);assert.equal(n.hp,c.hp+(printed.facts.stage===plan.stage?plan.amount:0));
        assert.equal(n.damage,c.damage);
      }
    }
    assert.deepEqual(S.identities(before),S.identities(after));
    const replay=port(after);assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==="TOOL_LOW_HP_RETREAT_DISCOUNT"){
    const action=t.action||o.action,findMon=state=>[state.players[0].active,...state.players[0].bench].find(c=>c.id===action.targetInstanceId);
    for(const remaining of [e.plan.threshold,e.plan.threshold+10]){
      const start=JSON.parse(JSON.stringify(before)),mon=findMon(start);
      assert(mon.hp>=remaining);
      mon.damage=mon.hp-remaining;
      const replay=port(start),prior=findMon(replay.getSnapshot()).retreatCost;
      assert(replay.dispatch("you",action).ok);
      assert.equal(findMon(replay.getSnapshot()).retreatCost,remaining<=e.plan.threshold?0:Math.max(0,prior-e.plan.amount));
    }
  }
  if(e.plan.mechanic==='TOOL_NAMED_TEAM_MAX_HP'){
    const action=t.action||o.action,findMon=(state,id)=>[state.players[0].active,...state.players[0].bench].find(c=>c?.id===id);
    const eligible=c=>E.getReferenceEffectRecord(c).name.startsWith(e.plan.team+'の');
    const previous=findMon(before,action.targetInstanceId),current=findMon(after,action.targetInstanceId);
    if(!previous||!eligible(previous))return {status:'BLOCKED',reason:'NO_NAMED_TEAM_TOOL_POSITIVE_FIXTURE'};
    assert.equal(current.hp,previous.hp+e.plan.amount);
    assert.equal(current.damage,previous.damage);
    assert(current.tools.some(c=>c.id===t.sourceId));
    const other=[before.players[0].active,...before.players[0].bench].find(c=>!eligible(c)&&!c.tools?.length);
    if(!other)return {status:'BLOCKED',reason:'NO_NAMED_TEAM_TOOL_NEGATIVE_FIXTURE'};
    const negative=port(before);assert(negative.dispatch('you',{...action,targetInstanceId:other.id}).ok);
    assert.equal(findMon(negative.getSnapshot(),other.id).hp,other.hp);
    const detached=JSON.parse(JSON.stringify(after)),holder=findMon(detached,current.id);
    detached.players[0].discard.push(...holder.tools.splice(holder.tools.findIndex(c=>c.id===t.sourceId),1));
    // Loading requires derived HP to agree with the physical attachments.
    holder.hp=previous.hp;
    const removed=port(detached).getSnapshot();
    assert.equal(findMon(removed,current.id).hp,previous.hp);
    assert.deepEqual(Array.from(S.identities(after)),Array.from(S.identities(removed)));
  }
  if(e.plan.mechanic==='TOOL_RETREAT_DISCOUNT_TWO'){
    const action=t.action||o.action;
    const findMon=state=>[state.players[0].active,...state.players[0].bench]
      .filter(Boolean).find(mon=>mon.id===action.targetInstanceId);
    const previous=findMon(before),current=findMon(after);
    assert(previous&&current,'TOOL_RETREAT_TARGET_MISSING');
    assert.equal(current.retreatCost,Math.max(0,previous.retreatCost-e.plan.amount),
      'TOOL_RETREAT_DISCOUNT_INCORRECT');
  }
  if(e.plan.mechanic==='TRAINER_RESET_PRIZES'){
    const action=t.action||o.action,own=before.players[0],count=own.prizes,slots=own.prizeSlots||own.prizeCards.map(c=>c.id);
    const order=Array.from(action.selections.prizeOrder),check=(state,placement)=>{
      const p=state.players[0],nextIds=Array.from(p.prizeCards,c=>c.id),deckIds=Array.from(p.deck,c=>c.id),oldDeck=Array.from(own.deck,c=>c.id);
      assert.equal(p.prizes,count);assert.equal(nextIds.length,count);assert.equal(deckIds.length,oldDeck.length);
      assert.deepEqual(nextIds.slice(0,Math.min(count,oldDeck.length)),oldDeck.slice(0,count));
      assert.deepEqual(deckIds.slice(0,Math.max(0,oldDeck.length-count)),oldDeck.slice(count));
      assert.deepEqual([...nextIds,...deckIds].sort(),[...oldDeck,...Array.from(own.prizeCards,c=>c.id)].sort());
      placement.forEach((key,i)=>assert.equal(p.prizeSlots[Number(key.slice('prize-slot-'.length))],nextIds[i]));
      assert.deepEqual(Array.from(p.prizeSlots,x=>x===null),Array.from(slots,x=>x===null));
      assert(p.discard.some(c=>c.id===t.sourceId));assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(state)));
      const restored=port(state);assert(restored.restoreSession(restored.getResumeSnapshot()).ok);assert.equal(JSON.stringify(restored.getSnapshot()),JSON.stringify(state));
    };
    check(after,order);
    const reverse=port(before),reversed=[...order].reverse();assert(reverse.dispatch('you',{...action,selections:{prizeOrder:reversed}}).ok);check(reverse.getSnapshot(),reversed);
    for(const invalid of [[],[...order.slice(0,-1),'prize-slot-99'],[...order,'prize-slot-0']]){
      const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{prizeOrder:invalid}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));
    }
  }
  if(e.plan.mechanic==='TRAINER_TOP_ORDER_OR_BOTTOM'){
    const action=t.action||o.action,own=before.players[0],count=Math.min(own.deck.length,e.plan.count),top=Array.from(own.deck.slice(0,count),c=>c.id),rest=Array.from(own.deck.slice(count),c=>c.id);
    const ordered=[...top].reverse(),a=port(before);assert(a.dispatch('you',{...action,selections:{mode:['top'],cards:ordered}}).ok);assert.deepEqual(Array.from(a.getSnapshot().players[0].deck,c=>c.id),[...ordered,...rest]);
    const b=port(before);assert(b.dispatch('you',{...action,selections:{mode:['bottom'],cards:[]}}).ok);const bottom=Array.from(b.getSnapshot().players[0].deck,c=>c.id);assert.deepEqual(bottom.slice(0,rest.length),rest);assert.deepEqual(bottom.slice(rest.length).sort(),top.sort());
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(b.getSnapshot())));
    if(rest.length){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{mode:['top'],cards:[rest[0],...ordered.slice(1)]}}).ok,false);assert.equal(JSON.stringify(denied.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==='TRAINER_RETURN_OPPONENT_ENERGY'){
    const action=t.action||o.action,chosen=action.selections.energy[0],other=before.players[1],next=after.players[1];
    const holder=[other.active,...other.bench].find(c=>c.energyCards.some(e=>e.id===chosen));assert(holder&&next.hand.some(c=>c.id===chosen));
    assert(![next.active,...next.bench].some(c=>c.energyCards.some(e=>e.id===chosen)));
  }
  if(e.plan.secondFirstTurn){
    const action=t.action||o.action;assert.equal(before.turnNumber,2);
    for(const turnNumber of [1,3,4,8]){const state=structuredClone(before);state.turnNumber=turnNumber;const replay=port(state);assert.equal(replay.dispatch('you',action).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(state));}
  }
  if(e.plan.mechanic==='DECK_ORDER_SELECT'&&e.plan.peekShuffle){
    const action=t.action||o.action,owner=before.players[1],top=owner.deck[0];
    if(!top)return {status:'BLOCKED',reason:'NO_PEEK_SHUFFLE_FIXTURE'};
    for(const mode of ['keep','shuffle']){
      const trial=port(before),selected={...action,selections:{...action.selections,cards:[top.id],peekShuffle:[mode]}};
      assert(trial.dispatch('you',selected).ok);
      const end=trial.getSnapshot(),events=end.history.slice(before.history.length).map(h=>h.details),side=end.players[1];
      assert(events.some(x=>x?.command==='REVEAL'&&x.privateTo==='you'&&x.cardIds?.length===1&&x.cardIds[0]===top.id));
      assert.equal(events.some(x=>x?.command==='SHUFFLE_DECK'&&!x.reference),mode==='shuffle');
      if(mode==='keep'){assert(side.hand.some(c=>c.id===top.id));assert.deepEqual(Array.from(side.deck,c=>c.id),Array.from(owner.deck.slice(1),c=>c.id));}
      assert.deepEqual(S.identities(before),S.identities(end));assert(trial.restoreSession(trial.getResumeSnapshot()).ok);
    }
  }
  if(e.plan.mechanic==='DECK_ORDER_SELECT'&&!e.plan.peekShuffle){
    const action=t.action||o.action,chosen=action.selections.cards,plan=e.plan,i=plan.side==='own'?0:1;
    const owner=before.players[i],original=Array.from(owner.deck,c=>c.id),count=Math.min(plan.count,original.length);
    assert(count>0);assert.equal(chosen.length,count);
    const assertOrder=(state,picks)=>{
      const resolved=state.players[i],result=Array.from(resolved.deck,c=>c.id),expected=[...picks,...original.slice(count)];
      let drawn=[];
      if(!plan.search&&i===1&&action.type==='attack_turn'&&state.turnPlayer===owner.id&&result.length===original.length-1){
        drawn=[picks[0]];
        assert(!owner.hand.some(c=>c.id===drawn[0])&&resolved.hand.some(c=>c.id===drawn[0]),'DECK_ORDER_NEXT_TURN_DRAW_EXACT_ID');
      }
      assert.deepEqual([...result,...drawn].sort(),[...original].sort());
      if(plan.search)assert.deepEqual(result.slice(0,count),Array.from(picks));
      else assert.deepEqual(result,expected.slice(drawn.length),'DECK_ORDER_REMAINING_EXACT_IDS');
      const events=state.history.slice(before.history.length);
      assert.equal(events.some(ev=>ev.details?.command==='SHUFFLE_DECK'),plan.search);
      const receipt=events.find(ev=>ev.details?.command==='RETURN_TO_DECK'&&ev.details.position==='top'&&ev.details.privateTo==='you'&&ev.details.playerId===owner.id);
      assert(receipt);assert.deepEqual(Array.from(receipt.details.cardIds),Array.from(picks));
    };
    assertOrder(after,chosen);
    if(count>1){
     const reverse=port(before),picks=[...chosen].reverse();assert(reverse.dispatch('you',{...action,selections:{...action.selections,cards:picks}}).ok);
     assertOrder(reverse.getSnapshot(),picks);
    }
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,cards:chosen.slice(1)}}).ok,false);
    assert.equal(JSON.stringify(B.canonical(invalid.getSnapshot())),JSON.stringify(B.canonical(before)));
    if(!plan.search&&original.length>count){
      const outside=port(before),picks=[...chosen.slice(0,-1),original[count]];
      assert.equal(outside.dispatch('you',{...action,selections:{...action.selections,cards:picks}}).ok,false);
      assert.deepEqual(B.canonical(outside.getSnapshot()),B.canonical(before));
    }
    assert.deepEqual(S.identities(before),S.identities(after));
  }
  if(e.plan.mechanic==='SUPPORTER_ORDERED_BOTTOM_DRAW'){
    const action=t.action||o.action,chosen=action.selections.cards,own=before.players[0],resolved=after.players[0],plan=e.plan;
    assert.equal(chosen.length,plan.count);
    assert.deepEqual(Array.from(resolved.deck,c=>c.id),[...Array.from(own.deck.slice(plan.draw),c=>c.id),...chosen]);
    assert.deepEqual(Array.from(resolved.hand,c=>c.id),[...Array.from(own.hand.filter(c=>c.id!==action.cardId&&!chosen.includes(c.id)),c=>c.id),...Array.from(own.deck.slice(0,plan.draw),c=>c.id)]);
    const reverse=port(before);assert(reverse.dispatch('you',{...action,selections:{...action.selections,cards:[...chosen].reverse()}}).ok);
    assert.deepEqual(Array.from(reverse.getSnapshot().players[0].deck.slice(-plan.count),c=>c.id),[...chosen].reverse());
    const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,selections:{...action.selections,cards:chosen.slice(1)}}).ok,false);
    assert.equal(JSON.stringify(B.canonical(invalid.getSnapshot())),JSON.stringify(B.canonical(before)));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
  }
  if(e.plan.mechanic==='SUPPORTER_DISCARD_ONE_DRAW_TO_SIX'){
    const action=t.action||o.action,chosen=action.selections?.discard;
    assert(chosen?.length===1,'SUPPORTER_DISCARD_SELECTION_MISSING');
    assert(before.players[0].hand.some(card=>card.id===chosen[0]));
    assert(after.players[0].discard.some(card=>card.id===chosen[0]));
    assert(after.players[0].discard.some(card=>card.id===action.cardId));
    const initial=before.players[0].hand.length-2;
    const expected=initial+Math.min(before.players[0].deck.length,Math.max(0,e.plan.limit-initial));
    assert.equal(after.players[0].hand.length,expected,'SUPPORTER_DRAW_TO_SIX_INCORRECT');
  }
  if(e.plan.mechanic==='ATTACK_REVEAL_OPPONENT_HAND'){
    const reveal=after.history.slice(before.history.length).find(event=>
      event.details?.command==='REVEAL'&&event.details.privateTo==='you'&&
      event.details.fromZone==='hand');
    assert(reveal,'OPPONENT_HAND_PRIVATE_REVEAL_MISSING');
    assert.deepEqual(Array.from(reveal.details.cardIds),Array.from(before.players.find(player=>player.id!=='you').hand,card=>card.id),
      'OPPONENT_HAND_REVEAL_NOT_EXACT');
    verifyPrintedAttack(before,after,e,Number(e.damage)||0);
  }
  if (e.plan.mechanic === "VANILLA_DAMAGE"){
    // Include the attacker's own continuous damage ability, and any other
    // exact printed team bonuses present in this fixture. Do not infer a
    // bonus from the observed DAMAGE event. Verify the amount independently.
    const attacker=E.getReferenceEffectRecord(before.players[0].active),defender=E.getReferenceEffectRecord(before.players[1].active);
    const stadium=before.stadium&&E.getReferenceEffectRecord(before.stadium)?.mainPlan?.mechanic;
    const suppressed=record=>stadium==='WATCHTOWER'&&record.facts.types.includes('無色')||stadium==='SUPPRESS_RULE_ABILITIES'&&record.facts.rulePokemon;
    const bonuses=[],unique=new Set();
    for(const holder of [before.players[0].active,...before.players[0].bench]){
      const printed=E.getReferenceEffectRecord(holder);
      if(suppressed(printed))continue;
      for(const ability of printed.abilities){
        const plan=ability.plan;
        if(plan?.mechanic!=='PASSIVE_TEAM_ATTACK_BOOST')continue;
        if(holder===before.players[0].active&&!suppressed(defender)&&defender.abilities.some(a=>a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION'&&a.plan.exceptAbilityName!==ability.name))continue;
        if(plan.team&&!attacker.name.startsWith(plan.team+'の'))continue;
        if(plan.types.length&&!plan.types.some(type=>attacker.facts.types.includes(type)))continue;
        if(plan.evolvedSource&&attacker.facts.stage===0||plan.evolvedTarget&&defender.facts.stage===0)continue;
        if(plan.nonStack&&unique.has(ability.name))continue;
        if(plan.nonStack)unique.add(ability.name);
        bonuses.push(plan.amount);
      }
    }
    verifyPrintedAttack(before, after, e, Number(e.damage)+bonuses.reduce((sum,n)=>sum+n,0)+printedAttackConditionalBonus(before));
  }
  if(e.plan.mechanic==='DISCARD_TO_SEARCH_DISTINCT_CATEGORIES'&&e.plan.discardAll){
    const action=t.action||o.action,own=before.players[0],next=after.players[0],cards=action.selections.cards,category=c=>c.kind==='energy'&&!c.isSpecial?'basicEnergy':E.getReferenceEffectRecord(c)?.category;
    const handIds=Array.from(own.hand,c=>c.id),remainingHand=handIds.filter(id=>id!==action.cardId);
    assert(handIds.includes(action.cardId)&&!Object.hasOwn(action.selections,'discard'));
    assert.deepEqual(Array.from(next.discard,c=>c.id).sort(),[...Array.from(own.discard,c=>c.id),...handIds].sort());
    assert.deepEqual(Array.from(next.hand,c=>c.id).sort(),Array.from(cards).sort());
    assert.deepEqual(Array.from(next.deck,c=>c.id).sort(),Array.from(own.deck).filter(c=>!cards.includes(c.id)).map(c=>c.id).sort());
    const categories=Array.from(cards,id=>category(own.deck.find(c=>c.id===id)));
    assert(categories.every(c=>e.plan.categories.includes(c)));assert.equal(new Set(categories).size,cards.length);
    assert.deepEqual([...categories].sort(),[...e.plan.categories].sort());
    const realEvents=after.history.slice(before.history.length).map(ev=>ev.details).filter(ev=>ev&&!ev.reference);
    const discardIndex=realEvents.findIndex(ev=>ev.command==='DISCARD'&&ev.fromZone==='hand'&&JSON.stringify(ev.cardIds)===JSON.stringify(remainingHand));
    const revealIndex=realEvents.findIndex(ev=>ev.command==='REVEAL'&&JSON.stringify(ev.cardIds)===JSON.stringify(cards));
    const addIndex=realEvents.findIndex(ev=>ev.command==='ADD_TO_HAND'&&JSON.stringify(ev.cardIds)===JSON.stringify(cards));
    const shuffleIndex=realEvents.findIndex(ev=>ev.command==='SHUFFLE_DECK');
    assert(discardIndex>=0&&revealIndex>discardIndex&&addIndex>revealIndex&&shuffleIndex>addIndex);
    assert.equal(realEvents.filter(ev=>ev.command==='SHUFFLE_DECK').length,1);
    const replay=port(before);assert(replay.dispatch('you',{...action,selections:{cards:[]}}).ok);
    const skipped=replay.getSnapshot();assert.equal(skipped.players[0].hand.length,0);
    assert.deepEqual(Array.from(skipped.players[0].discard,c=>c.id).sort(),[...Array.from(own.discard,c=>c.id),...handIds].sort());
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(skipped)));
    const invalid=[...own.deck.filter(c=>!e.plan.categories.includes(category(c))).slice(0,1).map(c=>[c.id]),[cards[0],cards[0]]];
    const duplicate=own.deck.find(c=>c.id!==cards[0]&&category(c)===categories[0]);
    if(duplicate)invalid.push([cards[0],duplicate.id]);
    for(const ids of invalid){const denied=port(before);assert.equal(denied.dispatch('you',{...action,selections:{cards:ids}}).ok,false);assert.deepEqual(denied.getSnapshot(),before);}
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
  }
  if (e.plan.mechanic === "DISCARD_TO_SEARCH_DISTINCT_CATEGORIES"&&!e.plan.discardAll) {
    const action = t.action || o.action;
    const { discard, cards } = action.selections;
    const [own] = before.players;
    const [resolved] = after.players;
    assert.equal(discard.length, e.plan.cost);
    assert(discard.every(id => own.hand.some(card => card.id === id && id !== action.cardId)));
    assert([action.cardId, ...discard].every(id => resolved.discard.some(card => card.id === id)));
    const selected = cards.map(id => own.deck.find(card => card.id === id));
    const categories = selected.map(card => E.getReferenceEffectRecord(card).category);
    assert(categories.length > 0 && categories.every(category => e.plan.categories.includes(category)));
    assert.equal(new Set(categories).size, categories.length);
    assert(cards.every(id => resolved.hand.some(card => card.id === id)));
    const events = after.history.slice(before.history.length).map(event => event.details);
    assert(events.some(step => step?.command === "REVEAL" && JSON.stringify(step.cardIds) === JSON.stringify(cards)));
    assert(events.some(step => step?.command === "SHUFFLE_DECK"));
    const replay = port(before);
    const byCategory = own.deck.filter(card => E.getReferenceEffectRecord(card).category === categories[0]);
    assert(byCategory.length >= 2, "DISTINCT_CATEGORY_FIXTURE_NEEDS_DUPLICATES");
    for (const selections of [
      {cards, discard: discard.slice(1)},
      {cards, discard: [action.cardId, ...discard.slice(1)]},
      {cards: byCategory.slice(0, 2).map(card => card.id), discard},
      {cards: [own.active.id], discard},
    ]) {
      assert.equal(replay.dispatch("you", {...action, selections}).ok, false);
      assert.deepEqual(replay.getSnapshot(), before);
    }
    assert(replay.dispatch("you", {...action, selections: {cards: [], discard}}).ok);
    const skipped = replay.getSnapshot();
    assert.equal(skipped.players[0].hand.length, own.hand.length - 1 - e.plan.cost);
    assert(skipped.history.slice(before.history.length).some(event => event.details?.command === "SHUFFLE_DECK"));
  }
  if (e.plan.mechanic === "ATTACK_SPLASH_DAMAGE") {
    verifyPrintedAttack(before, after, e, Number(e.damage) || 0);
    const target = before.players[1].bench.find(card => card.id === (t.action || o.action).targetIds?.[0]);
    assert(target, "SPLASH_DAMAGE_NEEDS_BENCH_FIXTURE");
    const events = after.history.slice(before.history.length);
    assert(events.some(event => event.details?.command === "DAMAGE" &&
      event.details.targetInstanceId === target.id && event.details.amount === e.plan.benchDamage));
  }
  if (e.plan.mechanic === "ATTACK_DISCARD_OPPONENT_DECK_TOP") {
    verifyPrintedAttack(before, after, e, Number(e.damage) || 0);
    if(e.plan.supporterName){
      const card=before.players[0].hand.find(c=>{const r=E.getReferenceEffectRecord(c);return r?.category==='supporter'&&r.name===e.plan.supporterName;});
      if(!card)return {status:'BLOCKED',reason:'NO_NAMED_SUPPORTER_MILL_PROOF'};
      const activated=port(before),option=E.getLegalActions(activated.getSnapshot(),'you').actions.find(a=>a.type==='play_supporter'&&a.cardId===card.id);
      if(!option||!activated.dispatch('you',option).ok)return {status:'BLOCKED',reason:'NAMED_SUPPORTER_MILL_ACTION_REJECTED'};
      for(const current of [true,false]){const setup=activated.getSnapshot(),action=t.action||o.action;
        if(!current)setup.history.findLast(h=>h.type==='supporter_used'&&h.player==='you').turnNumber-=2;
        const replay=port(setup);assert(replay.dispatch('you',action).ok);
        const end=replay.getSnapshot(),expected=Array.from(setup.players[1].deck.slice(0,current?e.plan.bonus:0),c=>c.id);
        assert.deepEqual(Array.from(end.players[1].discard.slice(setup.players[1].discard.length),c=>c.id),expected);assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      }
    }
    if(e.plan.supporterPrism){
      const card=before.players[0].hand.find(c=>hasPrism(E.getReferenceEffectRecord(c),e.plan.supporterPrism)&&E.getReferenceEffectRecord(c).category==='supporter');
      if(!card)return {status:'BLOCKED',reason:'NO_PRISM_SUPPORTER_PROOF'};
      const activated=port(before),supporter=activated.getHandOptions('you',card.id).find(o=>o.action?.type==='play_supporter'&&o.ok);
      if(!supporter||!activated.dispatch('you',supporter.action).ok)return {status:'BLOCKED',reason:'PRISM_SUPPORTER_ACTION_REJECTED'};
      for(const currentTurn of [true,false]){
        const setup=activated.getSnapshot(),action=t.action||o.action;
        if(!currentTurn)setup.history.findLast(h=>h.type==='supporter_used'&&h.player==='you').turnNumber-=2;
        const replay=port(setup);assert(replay.dispatch('you',action).ok);
        const end=replay.getSnapshot(),expected=setup.players[1].deck.slice(0,e.plan.amount+(currentTurn?e.plan.bonus:0)).map(c=>c.id);
        assert.deepEqual(Array.from(end.players[1].discard.slice(setup.players[1].discard.length),c=>c.id),Array.from(expected));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      }
    }
    const expected = before.players[1].deck.slice(0, e.plan.amount).map(card => card.id);
    assert(e.plan.supporterName||expected.length > 0, "DISCARD_ATTACK_NEEDS_OPPONENT_DECK_FIXTURE");
    if(e.plan.supporterName)assert.equal(after.players[1].discard.length,before.players[1].discard.length);
    assert.deepEqual(Array.from(after.players[1].discard
      .slice(before.players[1].discard.length, before.players[1].discard.length + expected.length),
      card => card.id), Array.from(expected));
  }
  if (e.plan.mechanic === "ATTACK_DISCARD_HAND_DRAW") {
    verifyPrintedAttack(before, after, e, Number(e.damage) || 0);
    const own = before.players[0], resolved = after.players[0];
    assert(own.hand.length > 0 && own.deck.length > 0);
    assert(own.hand.every(card => resolved.discard.some(discarded => discarded.id === card.id)));
    assert.deepEqual(Array.from(resolved.hand, card => card.id),
      Array.from(own.deck.slice(0, e.plan.amount), card => card.id));
  }
  if (e.plan.mechanic === "ATTACK_IGNORE_DAMAGE_RULES") {
    const protectedStart = JSON.parse(JSON.stringify(before));
    protectedStart.players[1].active.referenceProtection = {opponentTurn:before.turnNumber};
    const replay = port(protectedStart);
    assert(replay.dispatch("you", t.action || o.action).ok);
    verifyPrintedAttack(protectedStart, replay.getSnapshot(), e, e.plan.ignore ? Number(e.damage) || 0 : 0);
  }
  if(e.plan.mechanic==="ACTIVE_TOP_ENERGY_SEARCH"){
    const action=t.action||o.action,[chosen]=action.selections.cards;
    const own=before.players[0],end=after.players[0],window=own.deck.slice(0,6);
    assert(window.some(c=>c.id===chosen&&c.kind==="energy"));
    assert.equal(o.requests[0].inspection.cards.length,6);
    assert(end.hand.some(c=>c.id===chosen));
    const untouched=own.deck.slice(6).map(c=>c.id);
    assert.deepEqual(end.deck.slice(0,untouched.length).map(c=>c.id),untouched);
    assert.deepEqual(end.deck.slice(untouched.length).map(c=>c.id).sort(),window.filter(c=>c.id!==chosen).map(c=>c.id).sort());
    const events=after.history.slice(before.history.length).map(x=>x.details);
    assert(events.some(x=>x?.command==="REVEAL"&&x.cardIds?.includes(chosen)));
    assert(events.some(x=>x?.command==="SHUFFLE_DECK"&&x.scope==="inspectedRemainder"));
    const replay=port(before);
    assert.equal(replay.dispatch("you",{...action,selections:{cards:[own.deck[6].id]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    const swapped=JSON.parse(JSON.stringify(before)),player=swapped.players[0];
    [player.active,player.bench[0]]=[player.bench[0],player.active];
    assert.equal(port(swapped).dispatch("you",action).ok,false);
    assert.equal(p.dispatch("you",action).ok,false);
  }
  if (e.plan.mechanic === "ACTIVE_TOP_SUPPORTER_SEARCH") {
    const action=t.action||o.action;
    const [chosen]=action.selections.cards;
    const own=before.players[0];
    assert(own.deck.slice(0,6).some(card=>card.id===chosen&&card.cardType==="SUPPORTER"));
    assert(o.requests[0].inspection.cards.length===6);
    assert(after.players[0].hand.some(card=>card.id===chosen));
    const events=after.history.slice(before.history.length).map(event=>event.details);
    assert(events.some(step=>step?.command==="REVEAL"&&step.cardIds?.includes(chosen)));
    assert(events.some(step=>step?.command==="SHUFFLE_DECK"));
    const replay=port(before);
    assert.equal(replay.dispatch("you",{...action,selections:{cards:[own.deck[6].id]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    const swapped=JSON.parse(JSON.stringify(before));
    const player=swapped.players[0];
    [player.active,player.bench[0]]=[player.bench[0],player.active];
    assert.equal(port(swapped).dispatch("you",action).ok,false);
    assert.equal(p.dispatch("you",action).ok,false);
  }
  if (e.plan.mechanic === "FULL_BENCH_REQUIRED_DAMAGE") {
    verifyPrintedAttack(before, after, e, Number(e.damage));
    const start = JSON.parse(JSON.stringify(before));
    if(e.plan.requiresStadium) {
      start.players.find(player=>player.id===start.stadiumOwner).discard.push(start.stadium);
      start.stadium=null;
      start.stadiumOwner=null;
    } else {
      const player = start.players[0];
      player.deck.push(player.bench.pop());
    }
    const replay = port(start);
    assert(replay.dispatch("you", (t.action || o.action)).ok);
    const end = replay.getSnapshot();
    assert.equal(end.players[1].active.damage, start.players[1].active.damage);
    assert.notEqual(end.turnPlayer, start.turnPlayer);
    assert.deepEqual(S.identities(start), S.identities(end));
  }
  if(e.plan.noSecondPlayerFirstTurn){
    const initial=JSON.parse(JSON.stringify(before));initial.turnNumber=2;
    const replay=port(initial),snapshot=replay.getSnapshot(),action=t.action||o.action;
    assert(!E.getLegalActions(snapshot,"you").actions.some(a=>a.type==="attack_turn"&&a.attackIndex===action.attackIndex));
    assert.equal(replay.dispatch("you",action).ok,false);assert.deepEqual(replay.getSnapshot(),snapshot);
  }
  if (e.plan.mechanic === "BENCH_COUNT_DAMAGE") {
    const action = t.action || o.action;
    const side = e.plan.side === "own" ? 0 : 1;
    for (const count of [0, 1, 2]) {
      const start = JSON.parse(JSON.stringify(before));
      const player = start.players[side];
      assert(player.bench.length >= count);
      player.deck.push(...player.bench.splice(count));
      const replay = port(start);
      assert(replay.dispatch("you", action).ok);
      const end = replay.getSnapshot();
      verifyPrintedAttack(start, end, e, e.plan.base + count * e.plan.unit);
      assert.deepEqual(S.identities(start), S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(), end);
    }
  }
  if(e.plan.mechanic==='RECOIL_DAMAGE'&&e.plan.perCounter!==undefined){
    for(const initial of [0,20,40]){
      const start=structuredClone(before),source=start.players[0].active;
      if(initial>=source.hp)return {status:'BLOCKED',reason:'NO_COUNTER_RECOIL_HP_FIXTURE'};
      source.damage=initial;
      const replay=port(start);assert(replay.dispatch('you',t.action||o.action).ok);
      const end=replay.getSnapshot(),hits=end.history.slice(start.history.length).filter(ev=>ev.details?.command==='DAMAGE'&&!ev.details.reference&&ev.details.targetInstanceId===source.id);
      assert.equal(hits.length,initial?1:0);
      if(initial)assert.equal(hits[0].details.amount,initial/10*e.plan.perCounter);
      verifyPrintedAttack(start,end,e,Number(e.damage));
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
    }
  }
  if (e.plan.mechanic === "SELF_COUNTER_DAMAGE") {
    const base = e.damage.endsWith("+") ? Number.parseInt(e.damage, 10) : 0;
    const perCounter = Number(e.text.normalize("NFKC").match(/×(\d+)ダメージ/)[1]);
    for (const damage of [0, 20]) {
      const start = structuredClone(before);
      start.players[0].active.damage = damage;
      const replay = port(start);
      assert(replay.dispatch("you", o.action).ok);
      const end = replay.getSnapshot();
      verifyPrintedAttack(start, end, e, base + damage / 10 * perCounter);
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(), end);
    }
  }
  if(e.plan.mechanic==='COIN_UNTIL_TAILS_MILL'){
    const action=t.action||o.action;
    assert(before.players[1].deck.length>=2);
    for(const [seed,heads] of [[682,0],[3,1],[0,2]]){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot(),events=end.history.slice(start.history.length).map(x=>x.details);
      assert.deepEqual(Array.from(events.filter(x=>x?.command==='COIN_FLIP'&&typeof x.heads==='boolean'),x=>x.heads),[...Array(heads).fill(true),false]);
      const source=start.players[1], resolved=end.players[1];
      const expected=Array.from(source.deck.slice(0,heads),c=>c.id);
      const remaining=Array.from(source.deck.slice(heads),c=>c.id);
      const millEvents=events.filter(x=>x?.command==='DISCARD'&&x.fromZone==='deck'&&x.owner===source.id);
      assert.deepEqual(Array.from(millEvents.flatMap(x=>x.cardIds)),expected,'MILL_EVENT_EXACT_TOP_IDS');
      assert.equal(millEvents.length,expected.length?1:0);
      assert.deepEqual(Array.from(resolved.discard.slice(source.discard.length,source.discard.length+expected.length),c=>c.id),expected,'MILL_DISCARD_EXACT_TOP_IDS');
      const deck=Array.from(resolved.deck,c=>c.id);
      if(deck.length===remaining.length-1&&end.turnPlayer===source.id){
        // Attack completion can draw the opponent's next-turn card. Prove that
        // it is exactly the next un-milled physical card, not an extra discard.
        assert(!source.hand.some(c=>c.id===remaining[0]));
        assert(resolved.hand.some(c=>c.id===remaining[0]),'NEXT_TURN_DRAW_EXACT_ID');
        assert.deepEqual(deck,remaining.slice(1),'MILL_THEN_TURN_DRAW_ORDER');
      }else assert.deepEqual(deck,remaining,'MILL_REMAINING_DECK_ORDER');
      verifyPrintedAttack(start,end,e,e.plan.base);
      assert.deepEqual(S.identities(start),S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(),end);
    }
  }
  if (e.plan.mechanic === "COIN_UNTIL_TAILS_DAMAGE") {
    for (const [seed, heads] of [[682, 0], [3, 1], [0, 2]]) {
      const start = {...before, referenceRngState:seed};
      const replay = port(start);
      assert(replay.dispatch("you", o.action).ok);
      const end = replay.getSnapshot();
      const flips = end.history.slice(start.history.length).map(event => event.details)
        .filter(step => step?.command === "COIN_FLIP" && typeof step.heads === "boolean");
      assert.deepEqual(Array.from(flips, step => step.heads), [...Array(heads).fill(true), false]);
      verifyPrintedAttack(start, end, e, e.plan.base + heads * e.plan.unit);
      assert.deepEqual(S.identities(start), S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(), end);
    }
  }
  if (e.plan.mechanic === "COIN_BONUS_DAMAGE") {
    for (const [seed, heads] of [[0, true], [682, false]]) {
      const start = { ...before, referenceRngState: seed };
      const replay = port(start);
      assert(replay.dispatch("you", o.action).ok);
      const end = replay.getSnapshot();
      const flips = end.history.slice(start.history.length).filter(event =>
        event.details?.command === "COIN_FLIP" && typeof event.details.heads === "boolean");
      assert.equal(flips.length, 1);
      assert.equal(flips[0].details.heads, heads);
      verifyPrintedAttack(start, end, e, Number.parseInt(e.damage.normalize("NFKC"), 10) + (heads ? e.plan.bonus : 0));
      assert.deepEqual(S.identities(start), S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(), end);
    }
  }

  if(e.plan.mechanic==='ATTACK_APPLY_STATUS'&&e.plan.statuses){
    const events=after.history.slice(before.history.length).map(ev=>ev.details),attacker=before.players[0].active,target=before.players[1].active;
    const recoil=events.find(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===attacker.id&&ev.amount===e.plan.selfDamage);
    const statuses=e.plan.statuses.map(status=>events.find(ev=>ev?.command==='STATUS_CONDITION'&&ev.targetInstanceId===target.id&&ev.status===status&&!ev.reference&&!ev.prevented));
    assert(recoil&&statuses.every(Boolean));
    assert(statuses.every(ev=>events.indexOf(recoil)<events.indexOf(ev)));
    const poison=events.find(ev=>ev?.mechanic==='POKEMON_CHECKUP_POISON'&&ev.targetInstanceId===target.id);
    assert(poison&&poison.counterCount===1&&events.indexOf(poison)>events.indexOf(statuses.at(-1)));
    assert.deepEqual([after.players[1].active.statusCondition,...(after.players[1].active.referenceExtraStatuses||[])],['PARALYZED','POISONED']);
    verifyPrintedAttack(before,after,e,Number(e.damage));
    assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
  }
  if(e.plan.mechanic==='ATTACK_MULTI_STATUS'){
    const targetId=before.players[1].active.id,target=after.players[1].active;
    if(target?.id!==targetId)return {status:'BLOCKED',reason:'NO_MULTI_STATUS_SURVIVING_TARGET'};
    const events=after.history.slice(before.history.length),forTarget=(ev,cmd)=>ev.details?.targetInstanceId===targetId&&ev.details.command===cmd;
    const active=[target.statusCondition,...(target.referenceExtraStatuses||[])];
    const attackFlips=events.filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
    if(e.plan.coin)assert.equal(attackFlips.length,1,'MULTI_STATUS_ATTACK_COIN_REQUIRED');
    const expected=e.plan.coin&&!attackFlips[0].details.heads?e.plan.tailsStatuses:e.plan.statuses;
    for(const status of expected){
      const applied=events.findIndex(ev=>forTarget(ev,'STATUS_CONDITION')&&ev.details.status===status&&!ev.details.prevented&&!ev.details.cleared&&!ev.details.reference);
      assert(applied>=0,'MULTI_STATUS_APPLIED');
      const flip=events.findIndex(ev=>forTarget(ev,'CHECKUP_COIN_FLIP')&&ev.details.status===status&&ev.details.sourceType==='RULE');
      if(['BURNED','ASLEEP'].includes(status)){
        assert(flip>applied);assert.equal(active.includes(status),!events[flip].details.heads);
        const cleared=events.findIndex(ev=>forTarget(ev,'STATUS_CONDITION')&&ev.details.status===status&&ev.details.cleared===true&&ev.details.sourceType==='RULE');
        assert.equal(cleared>flip,events[flip].details.heads);
      }else assert(active.includes(status));
      if(['POISONED','BURNED'].includes(status)){
        const mechanic=status==='POISONED'?'POKEMON_CHECKUP_POISON':'POKEMON_CHECKUP_BURN';
        const idx=events.findIndex(ev=>forTarget(ev,'PLACE_DAMAGE_COUNTERS')&&ev.details.mechanic===mechanic&&ev.details.sourceType==='RULE');
        assert(idx>applied);
        const stadium=E.getReferenceEffectRecord(before.stadium)?.mainPlan,defender=E.getReferenceEffectRecord(before.players[1].active);
        const bonus=status==='POISONED'&&stadium?.mechanic==='STADIUM_POISON_BOOST'&&!defender.facts.types.includes(stadium.exceptType)?stadium.amount:0;
        assert.equal(events[idx].details.counterCount,(status==='POISONED'?1:2)+bonus);
      }
    }
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    assert.deepEqual(S.identities(before),S.identities(after));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.deepEqual(p.getSnapshot(),after);
    const action=t.action||o.action,allStatuses=[...new Set([...e.plan.statuses,...(e.plan.tailsStatuses||[])])];
    const appliedStatuses=evs=>evs.filter(ev=>forTarget(ev,'STATUS_CONDITION')&&allStatuses.includes(ev.details.status)&&!ev.details.prevented&&!ev.details.cleared&&!ev.details.reference).map(ev=>ev.details.status);
    assert.deepEqual(Array.from(appliedStatuses(events)),Array.from(expected));
    if(e.plan.coin){
      for(const [seed,heads] of [[0,true],[682,false]]){
        const start={...structuredClone(before),referenceRngState:seed},replay=port(start);
        assert(replay.dispatch('you',action).ok);
        const end=replay.getSnapshot(),evs=end.history.slice(start.history.length),flips=evs.filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
        assert.equal(flips.length,1);assert.equal(flips[0].details.heads,heads);
        const expectedStatuses=heads?e.plan.statuses:e.plan.tailsStatuses;
        assert.deepEqual(Array.from(appliedStatuses(evs)),Array.from(expectedStatuses));
        if(Number(e.damage)>0)verifyPrintedAttack(start,end,e,Number(e.damage));
        assert.deepEqual(S.identities(start),S.identities(end));
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),end);
      }
    }
    if(e.plan.switchSelf){
      const bench=before.players[0].bench,selected=action.targetIds?.[0];
      assert(bench.some(c=>c.id===selected),'MULTI_STATUS_OWN_BENCH_SELECTION_REQUIRED');
      assert.equal(after.players[0].active.id,selected);
      assert(after.players[0].bench.some(c=>c.id===before.players[0].active.id));
      const invalid=port(before);assert.equal(invalid.dispatch('you',{...action,targetIds:[targetId]}).ok,false);
      assert.deepEqual(invalid.getSnapshot(),before);
    }
    const denied=structuredClone(before);denied.players[1].active.referenceProtection={opponentTurn:denied.turnNumber};
    const replay=port(denied);assert(replay.dispatch('you',action).ok);
    const end=replay.getSnapshot(),newEvents=end.history.slice(denied.history.length);
    assert.equal(appliedStatuses(newEvents).length,0);
    const deniedFlips=newEvents.filter(ev=>ev.details?.command==='COIN_FLIP'&&typeof ev.details.heads==='boolean');
    if(e.plan.coin)assert.equal(deniedFlips.length,1);
    const deniedExpected=e.plan.coin&&!deniedFlips[0].details.heads?e.plan.tailsStatuses:e.plan.statuses;
    const prevented=newEvents.filter(ev=>forTarget(ev,'STATUS_CONDITION')&&ev.details.prevented===true&&!ev.details.reference).map(ev=>ev.details.status);
    assert.deepEqual(Array.from(prevented),Array.from(deniedExpected),'PROTECTED_STATUS_EFFECTS_MUST_BE_REJECTED');
    if(e.plan.switchSelf)assert.equal(end.players[0].active.id,action.targetIds[0]);
    assert.deepEqual(Array.from(S.identities(denied)),Array.from(S.identities(end)));
    assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
  }
  if (e.plan.mechanic === "ATTACK_APPLY_STATUS"&&!e.plan.statuses) {
    const events=after.history.slice(before.history.length);
    const status=e.plan.status, targetId=before.players[1].active.id;
    const isTarget=(ev,command)=>ev.details?.command===command&&ev.details.targetInstanceId===targetId;
    const applied=events.findIndex(ev=>isTarget(ev,'STATUS_CONDITION')
      &&ev.details.status===status&&!ev.details.prevented&&!ev.details.cleared);
    assert(applied>=0,'ATTACK_STATUS_MUST_BE_APPLIED');
    const flips=events.filter(ev=>isTarget(ev,'CHECKUP_COIN_FLIP')&&ev.details.status===status);
    const cleared=events.filter(ev=>isTarget(ev,'STATUS_CONDITION')&&ev.details.status===status&&ev.details.cleared===true);
    const target=after.players[1].active;
    assert.equal(target.id,targetId,'STATUS_TARGET_MUST_SURVIVE_FIXTURE');
    if(status==='BURNED'||status==='ASLEEP'){
      // A turn-ending attack may immediately be followed by Pokémon Checkup.
      // Recovery is legal only with a real, subsequent rule coin showing heads.
      assert.equal(flips.length,1,'CHECKUP_STATUS_COIN_REQUIRED');
      const flip=flips[0];
      assert(events.indexOf(flip)>applied&&flip.details.sourceType==='RULE');
      assert.equal(typeof flip.details.heads,'boolean');
      assert.equal(cleared.length,flip.details.heads?1:0,'CHECKUP_RECOVERY_MUST_MATCH_COIN');
      if(flip.details.heads)assert(events.indexOf(cleared[0])>events.indexOf(flip)&&cleared[0].details.sourceType==='RULE');
      const activeStatuses=[target.statusCondition,...(target.referenceExtraStatuses||[])];
      assert.equal(activeStatuses.includes(status),!flip.details.heads,'CHECKUP_FINAL_STATUS');
      if(status==='BURNED'){
        const burn=events.filter(ev=>isTarget(ev,'PLACE_DAMAGE_COUNTERS')&&ev.details.mechanic==='POKEMON_CHECKUP_BURN');
        assert.equal(burn.length,1,'BURN_CHECKUP_COUNTERS_REQUIRED');
        assert.equal(burn[0].details.counterCount,2);
        assert.equal(burn[0].details.sourceType,'RULE');
        assert(events.indexOf(burn[0])>applied&&events.indexOf(burn[0])<events.indexOf(flip));
      }
    }else{
      assert.equal(cleared.length,0);
      assert([target.statusCondition,...(target.referenceExtraStatuses||[])].includes(status),'ATTACK_STATUS_MUST_PERSIST');
    }
    if(status==='POISONED'){
      const poison=events.filter(ev=>isTarget(ev,'PLACE_DAMAGE_COUNTERS')&&ev.details.mechanic==='POKEMON_CHECKUP_POISON');
      const amount=e.plan.poisonCounters||1, stadium=E.getReferenceEffectRecord(before.stadium)?.mainPlan, defender=E.getReferenceEffectRecord(before.players[1].active);
      const bonus=stadium?.mechanic==='STADIUM_POISON_BOOST'&&!defender.facts.types.includes(stadium.exceptType)?stadium.amount:0;
      assert.equal(poison.length,1);
      assert(events.indexOf(poison[0])>applied&&poison[0].details.sourceType==='RULE');
      assert.equal(poison[0].details.counterCount,amount+bonus);
      assert.equal(target.referencePoisonCounters,e.plan.poisonCounters);
      if(e.plan.poisonCounters){
        const start=structuredClone(before),defender=start.players[1].active;
        defender.statusCondition='POISONED';
        defender.referencePoisonCounters=amount===2?3:2;
        const replay=port(start);assert(replay.dispatch('you',t.action||o.action).ok);
        const end=replay.getSnapshot();
        assert.equal(end.players[1].active.referencePoisonCounters,amount);
        assert.equal(end.history.slice(start.history.length).find(ev=>isTarget(ev,'PLACE_DAMAGE_COUNTERS')&&ev.details.mechanic==='POKEMON_CHECKUP_POISON').details.counterCount,amount+bonus);
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
        assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
      }
    }
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    if(e.plan.ownPrizesExact!==undefined){
      assert.equal(before.players[0].prizes,e.plan.ownPrizesExact);
      const action=t.action||o.action;
      for(const n of [2,3,4,5,6]){
        const start=structuredClone(before),own=start.players[0],other=start.players[1];
        const count=n-own.prizeCards.length;
        assert(own.hand.length>=count,'NO_PRIZE_STATUS_NEGATIVE_RESOURCE');
        own.prizeCards.push(...own.hand.splice(0,count));own.prizes=own.prizeCards.length;own.prizeSlots=own.prizeCards.map(c=>c.id);
        other.hand.push(...other.prizeCards.splice(1));other.prizes=other.prizeCards.length;other.prizeSlots=other.prizeCards.map(c=>c.id);
        const trial=port(start);assert(trial.dispatch('you',action).ok);
        const end=trial.getSnapshot();assert(!end.history.slice(start.history.length).some(ev=>ev.details?.command==='STATUS_CONDITION'&&ev.details.targetInstanceId===targetId&&ev.details.status===status&&!ev.details.prevented));
        verifyPrintedAttack(start,end,e,Number(e.damage));
        assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.deepEqual(trial.getSnapshot(),end);
      }
    }
    if(e.plan.defenderType){
      const type=e.plan.defenderType, action=t.action||o.action;
      assert(E.getReferenceEffectRecord(before.players[1].active).facts.types.includes(type),'TYPED_STATUS_POSITIVE_FIXTURE');
      const negative=JSON.parse(JSON.stringify(before)),side=negative.players[1];
      const i=side.bench.findIndex(c=>!E.getReferenceEffectRecord(c).facts.types.includes(type)&&!c.statusCondition);
      assert(i>=0,'TYPED_STATUS_NEGATIVE_FIXTURE');
      [side.active,side.bench[i]]=[side.bench[i],side.active];
      const replay=port(negative);assert(replay.dispatch('you',action).ok);
      const result=replay.getSnapshot();
      assert(!result.history.slice(negative.history.length).some(ev=>ev.details?.command==='STATUS_CONDITION'&&ev.details.targetInstanceId===side.active.id));
      if(Number(e.damage)>0)verifyPrintedAttack(negative,result,e,Number(e.damage));
      assert.deepEqual(Array.from(S.identities(negative)),Array.from(S.identities(result)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(result));
    }
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.deepEqual(p.getSnapshot(),after);
  }
  if (e.plan.mechanic === "ATTACK_HEAL_TEAM") {
    const events=after.history.slice(before.history.length);
    for(const card of [before.players[0].active,...before.players[0].bench].filter(Boolean)){
      const expected=Math.min(card.damage||0,e.plan.amount);
      assert(events.some(ev=>ev.details?.command==='HEAL'
        &&ev.details.targetInstanceId===card.id&&ev.details.amount===expected));
    }
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.deepEqual(p.getSnapshot(),after);
  }
  if (e.plan.mechanic === "ATTACK_TAKEN_PRIZES_DAMAGE") {
    const count=6-before.players[1].prizes;
    assert(Number.isInteger(count)&&count>=0&&count<=6);
    if(count>0)verifyPrintedAttack(before,after,e,count*e.plan.unit);
    else assert(after.history.slice(before.history.length).some(ev=>ev.type==='attack'
      &&ev.details.effectId===e.effectId));
  }
  if (e.plan.mechanic === "ATTACK_DISCARD_STADIUM") {
    assert(before.stadium && before.stadiumOwner);
    if(e.plan.optional){
      const action=t.action||o.action;
      const skip=port(before);assert(skip.dispatch('you',{...action,selections:{...action.selections,stadiumDiscard:[]}}).ok);
      assert.equal(skip.getSnapshot().stadium?.id,before.stadium.id);
      if(Number(e.damage)>0)verifyPrintedAttack(before,skip.getSnapshot(),e,Number(e.damage));
      assert.deepEqual(S.identities(before),S.identities(skip.getSnapshot()));
      if(!action.selections?.stadiumDiscard?.length)return {status:'BLOCKED',reason:'NO_POSITIVE_OPTIONAL_STADIUM_FIXTURE'};
    }
    assert.equal(after.stadium, null);
    assert.equal(after.stadiumOwner, null);
    const discard = after.players.find(side => side.id === before.stadiumOwner).discard;
    assert(discard.some(card => card.id === before.stadium.id));
    if (Number(e.damage) > 0) verifyPrintedAttack(before, after, e, Number(e.damage));
  }
  if (e.plan.mechanic === "ATTACK_UNDAMAGED_BONUS") {
    for (const damage of [0, 10]) {
      const start = structuredClone(before);
      start.players[0].active.damage = damage;
      const replay = port(start);
      assert(replay.dispatch("you", t.action || o.action).ok);
      verifyPrintedAttack(start, replay.getSnapshot(), e,
        e.plan.base + (damage === 0 ? e.plan.bonus : 0));
    }
  }
  if (e.plan.mechanic === "ATTACK_ATTACHED_TOOL_COUNT") {
    const eligible = e.plan.bothSides ? before.players : before.players.slice(0, 1);
    const count = eligible.flatMap(side => [side.active, ...side.bench])
      .filter(Boolean).reduce((total, card) => total + (card.tools || []).length, 0);
    assert(count > 0, "ATTACHED_TOOL_COUNT_FIXTURE_NEEDS_TOOL");
    verifyPrintedAttack(before, after, e, count * e.plan.unit);
  }
  if(e.plan.mechanic==='ATTACK_STATUS_BONUS_DAMAGE'&&e.plan.statusUnit){
    const action=t.action||o.action;
    for(const [primary,extra] of [[null,[]],['POISONED',[]],['CONFUSED',['POISONED']],['CONFUSED',['POISONED','BURNED']]]){
      const start=structuredClone(before),target=start.players[1].active;
      target.statusCondition=primary;
      if(extra.length)target.referenceExtraStatuses=extra;else delete target.referenceExtraStatuses;
      const replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const end=replay.getSnapshot();
      verifyPrintedAttack(start,end,e,e.plan.base+((primary?1:0)+extra.length)*e.plan.statusUnit);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
  }
  if (e.plan.mechanic === "ATTACK_STATUS_BONUS_DAMAGE"&&!e.plan.statusUnit) {
    verifyPrintedAttack(before,after,e,e.plan.base+
      (before.players[1].active.statusCondition?e.plan.bonus:0));
  }

  if(e.plan.mechanic==='ATTACK_NAMED_NEXT_DAMAGE_BOOST'){
    verifyPrintedAttack(before,after,e,Number(e.damage));
    const state=after.players[0].active.referenceNamedNextDamageBoost;
    assert.equal(state?.turn,before.turnNumber+2);assert.equal(state?.attackName,e.plan.attackName);assert.equal(state?.amount,e.plan.amount);
    for(const [offset,bonus] of [[2,e.plan.amount],[4,0]]){
      const start=JSON.parse(JSON.stringify(before));
      start.turnNumber=before.turnNumber+offset;
      start.players[0].active.referenceNamedNextDamageBoost=JSON.parse(JSON.stringify(state));
      const replay=port(start);
      assert(replay.dispatch('you',t.action||o.action).ok);
      const result=replay.getSnapshot();
      verifyPrintedAttack(start,result,e,Number(e.damage)+bonus);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(result)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.equal(JSON.stringify(B.canonical(replay.getSnapshot())),JSON.stringify(B.canonical(result)));
    }
  }
  if (e.plan.mechanic === "ATTACK_NAMED_NEXT_TURN_LOCK") {
    verifyPrintedAttack(before, after, e, (Number(e.damage) || 0)+printedAttackConditionalBonus(before));
    const lock=after.players[0].active.referenceNamedAttackLock;
    assert.equal(lock?.turn,before.turnNumber+2,'NAMED_ATTACK_LOCK_WRONG_TURN');
    assert.equal(lock?.attackName,e.plan.attackName,'NAMED_ATTACK_LOCK_WRONG_ATTACK');
    const future=structuredClone(after);
    future.turnNumber=before.turnNumber+2;
    future.turnPlayer='you';
    future.status=before.status;
    delete future.pendingPrizeSelection;
    delete future.pendingReferenceChoice;
    delete future.referenceAttackTurnPending;
    const replay=port(future);
    const sameAttack=t.action||o.action;
    assert.equal(replay.dispatch('you',sameAttack).ok,false);
    assert.equal(JSON.stringify(B.canonical(replay.getSnapshot())),JSON.stringify(B.canonical(future)));
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.equal(JSON.stringify(B.canonical(p.getSnapshot())),JSON.stringify(B.canonical(after)));
  }
  if (e.plan.mechanic === "COIN_PARALYZE_ATTACK") {
    for (const [seed, heads] of [[0, true], [682, false]]) {
      const start = { ...before, referenceRngState: seed };
      const replay = port(start);
      assert(replay.dispatch("you", t.action || o.action).ok);
      const end = replay.getSnapshot();
      const flips = end.history.slice(start.history.length).filter(event =>
        event.details?.command === "COIN_FLIP" && typeof event.details.heads === "boolean");
      assert.equal(flips.length, 1);
      assert.equal(flips[0].details.heads, heads);
      assert.equal(end.players[1].active.statusCondition || null,
        heads ? "PARALYZED" : (start.players[1].active.statusCondition || null));
      verifyPrintedAttack(start, end, e, Number.parseInt(e.damage.normalize("NFKC"), 10) || 0);
      assert.deepEqual(S.identities(start), S.identities(end));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);
      assert.deepEqual(replay.getSnapshot(), end);
    }
  }
  if(e.plan.mechanic==="ATTACK_ACCELERATE_BASIC_ENERGY"){
    const action=t.action||o.action,chosen=action.selections.energy;
    const own=before.players[0],targetId=e.plan.target==="self"?own.active.id:action.selections.attachTo[0];
    const oldTarget=[own.active,...own.bench].find(c=>c.id===targetId);
    const newTarget=[after.players[0].active,...after.players[0].bench].find(c=>c?.id===targetId);
    assert(oldTarget&&newTarget&&chosen.length>0&&chosen.length<=e.plan.limit);
    if(e.plan.target==="bench")assert(own.bench.some(c=>c.id===targetId));
    if(e.plan.holderType)assert(E.getReferenceEffectRecord(oldTarget).facts.types.includes(e.plan.holderType));
    for(const id of chosen){
      const source=own[e.plan.zone].find(c=>c.id===id);
      assert(source?.kind==="energy"&&!source.isSpecial&&(!e.plan.type||source.energyType===e.plan.type));
      assert(newTarget.energyCards.some(c=>c.id===id));
      assert(!after.players[0][e.plan.zone].some(c=>c.id===id));
      assert(effectEvents.some(s=>s?.command==="ATTACH_ENERGY"&&s.energyId===id&&s.targetInstanceId===targetId&&s.fromZone===e.plan.zone));
    }
    assert.equal(effectEvents.some(s=>s?.command==="SHUFFLE_DECK"),e.plan.zone==="deck");
    assert.equal(after.players[0].normalEnergyAttached,own.normalEnergyAttached);
    const replay=port(before);
    assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,energy:[chosen[0],chosen[0]]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    if(e.plan.target!=="self"){
      assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,attachTo:[before.players[1].active.id]}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert.deepEqual(p.getSnapshot(),after);
  }
  if(e.plan.mechanic==='ATTACK_NAMED_DISCARD_BENCH'){
    const action=t.action||o.action,own=before.players[0],chosen=action.selections.cards,plan=e.plan;
    const eligible=c=>c.kind==='pokemon'&&E.getReferenceEffectRecord(c)?.facts.basic&&(plan.basicAny===true||E.getReferenceEffectRecord(c).name===plan.name||(!plan.name&&plan.maxHp!==undefined))&&(plan.maxHp===undefined||E.getReferenceEffectRecord(c).facts.hp<=plan.maxHp);
    assert(chosen.length>0&&chosen.length<=Math.min(plan.limit,5-own.bench.length));
    assert(chosen.every(id=>own.discard.some(c=>c.id===id&&eligible(c))));
    assert(chosen.every(id=>after.players[0].bench.some(c=>c.id===id&&c.enteredTurn===before.turnNumber)&&!after.players[0].discard.some(c=>c.id===id)));
    assert(chosen.every(id=>effectEvents.some(ev=>ev?.command==='BENCH_FROM_ZONE'&&ev.fromZone==='discard'&&ev.cardIds.includes(id))));
    const replay=port(before);
    const wrong=own.discard.find(c=>!eligible(c));
    for(const cards of [[chosen[0],chosen[0]],[own.active.id],...(wrong?[[wrong.id]]:[])]){
      assert.equal(replay.dispatch('you',{...action,selections:{cards}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    assert.equal(replay.dispatch('you',{...action,selections:{cards:[]}}).ok,!plan.required);
    assert.deepEqual(Array.from(S.identities(replay.getSnapshot())),Array.from(S.identities(before)));
    if(plan.required){assert.equal(after.turnPlayer,before.turnPlayer);assert.equal(after.players[1].active.damage,before.players[1].active.damage);assert(!port(after).dispatch('you',action).ok);const noTarget=structuredClone(before),side=noTarget.players[0];side.deck.push(...side.discard.filter(eligible));side.discard=side.discard.filter(c=>!eligible(c));const denied=port(noTarget),start=denied.getSnapshot();assert(!denied.dispatch('you',action).ok);assert.deepEqual(denied.getSnapshot(),start);assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));assert(p.restoreSession(p.getResumeSnapshot()).ok);}
  }
  if (e.plan.mechanic === "SEARCH_BASIC_TO_BENCH_ATTACK") {
    const action = t.action || o.action;
    const chosen = action.selections.cards;
    const own = before.players[0];
    assert(chosen.length > 0 && chosen.length <= Math.min(e.plan.limit, 5 - own.bench.length));
    for (const id of chosen) {
      const card = own.deck.find(card => card.id === id);
      assert(card && batchSearchCandidate(card,e.plan));
      assert(after.players[0].bench.some(card => card.id === id && card.enteredTurn === before.turnNumber));
      assert(!after.players[0].deck.some(card => card.id === id));
    }
    assert(after.history.slice(before.history.length).some(event => event.details?.command === "SHUFFLE_DECK"));
    if(e.plan.trainer){
      assert.equal(action.type,'play_item');
      assert(after.players[0].discard.some(c=>c.id===action.cardId));
      assert.equal(after.players[1].active.damage,before.players[1].active.damage);
      assert.equal(after.turnPlayer,before.turnPlayer);
      assert(!after.history.slice(before.history.length).some(ev=>ev.type==='attack'));
      assert.deepEqual(S.identities(before),S.identities(after));
      const saved=port(after);assert(saved.restoreSession(saved.getResumeSnapshot()).ok);assert.deepEqual(saved.getSnapshot(),after);
    }
    const replay = port(before);
    for (const ids of [[chosen[0], chosen[0]], [own.active.id]]) {
      assert.equal(replay.dispatch("you", {...action, selections:{cards:ids}}).ok, false);
      assert.deepEqual(replay.getSnapshot(), before);
    }
    assert(replay.dispatch("you", {...action, selections:{cards:[]}}).ok);
  }
  if (e.plan.mechanic === "SEARCH_REVEAL_TO_HAND_ATTACK") {
    const action = t.action || o.action;
    const selected = action.selections.cards;
    assert(selected.length > 0 && selected.length <= e.plan.limit);
    for (const id of selected) {
      const card = before.players[0].deck.find(card => card.id === id);
      assert(card);
      assert(batchSearchCandidate(card,e.plan), 'SELECTED_CARD_MUST_MATCH_PRINTED_SEARCH_FILTER');
      assert(after.players[0].hand.some(card => card.id === id));
      assert(!after.players[0].deck.some(card => card.id === id));
    }
    const steps = after.history.slice(before.history.length).map(event => event.details);
    if(e.plan.reveal===false)assert(!steps.some(step=>step?.command==='REVEAL'&&step.cardIds?.some(id=>selected.includes(id))));
    else assert(steps.some(step => step?.command === "REVEAL" && JSON.stringify(step.cardIds) === JSON.stringify(selected)));
    assert(steps.some(step => step?.command === "SHUFFLE_DECK"));
    const replay = port(before);
    assert.equal(replay.dispatch("you", {...action, selections:{...action.selections,cards:[selected[0], selected[0]]}}).ok, false);
    assert.deepEqual(replay.getSnapshot(), before);
    const wrong=before.players[0].deck.find(c=>!batchSearchCandidate(c,e.plan));
    if(wrong){
      assert.equal(replay.dispatch("you",{...action,selections:{...action.selections,cards:[wrong.id]}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    }
    const skipSelections=e.plan.optional?{searchMode:['skip'],cards:[]}:{cards:[]};
    assert(replay.dispatch("you", {...action, selections:skipSelections}).ok);
    if(e.plan.optional){
      const declined=port(before);
      assert.equal(declined.dispatch('you',{...action,selections:{...skipSelections,cards:[selected[0]]}}).ok,false);
      assert.deepEqual(declined.getSnapshot(),before);
      const inspect=port(before);
      assert(inspect.dispatch('you',{...action,selections:{...action.selections,cards:[]}}).ok);
      assert(inspect.getSnapshot().history.slice(before.history.length).some(entry=>entry.details?.command==='SHUFFLE_DECK'&&!entry.details.reference));
      const skipped=replay.getSnapshot();
      assert.deepEqual(skipped.players[0].deck,before.players[0].deck);
      assert(!skipped.history.slice(before.history.length).some(entry=>entry.details?.command==='SEARCH_DECK'&&!entry.details.reference));
    }
  }
  if(e.plan.mechanic==='ATTACK_DISCARD_ENERGY_EFFECT'){
    const plan=e.plan,action=t.action||o.action,source=attackingSide.active,defender=defendingSide.active;
    const eligible=source.energyCards.filter(c=>!c.isSpecial&&(!plan.type||c.energyType===plan.type));
    if(eligible.length<plan.count)return {status:'BLOCKED',reason:'NO_ENERGY_EFFECT_PROOF'};
    const chosen=eligible.slice(0,plan.count).map(c=>c.id),make=energy=>({...action,selections:{...action.selections,energy}});
    for(const take of plan.optional?[false,true]:[true]){
      const replay=port(before),picked=take?chosen:[];
      assert(replay.dispatch('you',make(picked)).ok);
      const end=replay.getSnapshot(),side=end.players[0],events=end.history.slice(before.history.length).map(x=>x.details);
      verifyPrintedAttack(before,end,e,plan.base+(take?(plan.bonus||0):0));
      assert(picked.every(id=>side.discard.some(c=>c.id===id)));
      assert.deepEqual(Array.from(side.active.energyCards,c=>c.id),Array.from(source.energyCards.filter(c=>!picked.includes(c.id)),c=>c.id));
      if(plan.status)assert.equal(events.some(ev=>ev?.command==='STATUS_CONDITION'&&ev.status===plan.status&&ev.targetInstanceId===defender.id),take);
      if(plan.reduction)assert.equal(side.active.referenceDamageReduction?.turn,before.turnNumber+1),assert.equal(side.active.referenceDamageReduction?.amount,plan.reduction);
      assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(end)));
      assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(end));
    }
    const invalid=[chosen.slice(0,-1),[chosen[0],chosen[0]],[defender.id,...chosen.slice(1)]];
    if(eligible.length>plan.count)invalid.push([...chosen,eligible[plan.count].id]);
    for(const energy of invalid){if(plan.optional&&!energy.length)continue;const replay=port(before);assert.equal(replay.dispatch('you',make(energy)).ok,false);assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));}
  }
  if(e.plan.mechanic==="ATTACK_DISCARD_MULTIPLE_SELF_ENERGY"){
    const source=before.players[0].active,chosen=(t.action||o.action).selections.energy||[];
    const attached=source.energyCards||[];
    assert(chosen.length>0&&chosen.every(id=>attached.some(c=>c.id===id)),"MISSING_SELF_ENERGY_DISCARD_FIXTURE");
    assert(chosen.every(id=>after.players[0].discard.some(c=>c.id===id)),"SELF_ENERGY_NOT_DISCARDED");
    const replay=port(before);
    if(e.plan.type){
      assert.equal(chosen.length,e.plan.count);
      assert(chosen.every(id=>attached.find(c=>c.id===id)?.energyType===e.plan.type));
      const wrong=attached.find(c=>c.energyType!==e.plan.type);
      assert(wrong,'NO_TYPED_DISCARD_NEGATIVE_RESOURCE');
      const wrongSelection=[wrong.id,...chosen.slice(1)];
      assert.equal(replay.dispatch('you',{...(t.action||o.action),selections:{...(t.action||o.action).selections,energy:wrongSelection}}).ok,false);
      assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
      assert(after.players[0].active.energyCards.some(c=>c.id===wrong.id),'WRONG_TYPE_ENERGY_MUST_REMAIN');
    }
    assert.equal(replay.dispatch("you",{...(t.action||o.action),selections:{...(t.action||o.action).selections,energy:[chosen[0],chosen[0]]}}).ok,false);
    assert.equal(JSON.stringify(replay.getSnapshot()),JSON.stringify(before));
    verifyPrintedAttack(before,after,e,Number(e.damage)||0);
  }
  if(e.plan.mechanic==="ABILITY_COIN_ROUTE_ENERGY"){
    const action=t.action||o.action,opponent=before.players[1],pool=opponent.active.energyCards.map(c=>c.id);
    assert(pool.length>=2);assert(!action.selections?.energy?.length);
    const premature=port(before);
    assert(!premature.dispatch('you',{...action,selections:{energy:[pool[0]]}}).ok);
    assert.deepEqual(premature.getSnapshot(),before);
    for(const [seed,heads] of [[0,true],[682,false]]){
      const start={...before,referenceRngState:seed},replay=port(start);
      assert(replay.dispatch('you',action).ok);
      const flipped=replay.getSnapshot(),events=flipped.history.slice(start.history.length).map(h=>h.details);
      assert.equal(events.filter(x=>x?.command==='COIN_FLIP'&&!x.reference).length,1);
      assert(events.some(x=>x?.command==='COIN_FLIP'&&x.heads===heads));
      assert.deepEqual(flipped.players[1].active.energyCards,opponent.active.energyCards);
      assert.equal(flipped.turnPlayer,start.turnPlayer);
      assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(flipped)));
      if(heads){
        const choice=flipped.pendingReferenceChoice;
        assert.equal(choice?.kind,'ABILITY_COIN_ROUTE_ENERGY');assert.equal(choice.playerId,'you');assert.deepEqual(choice.options,pool);
        assert(replay.restoreSession(replay.getResumeSnapshot()).ok);assert.deepEqual(replay.getSnapshot(),flipped);
        const legal=E.getLegalActions(flipped,'you').actions;
        assert(legal.length===pool.length&&legal.every(a=>a.type==='resolve_reference_choice'&&pool.includes(a.energyId)));
        const invalid=port(flipped);assert.equal(invalid.dispatch('you',{type:'resolve_reference_choice',energyId:'forged-energy'}).ok,false);assert.deepEqual(invalid.getSnapshot(),flipped);
        assert.equal(invalid.dispatch('you',action).ok,false);
        for(const id of pool){
          const branch=port(flipped),selection={type:'resolve_reference_choice',energyId:id};
          assert(legal.some(a=>a.energyId===id));assert.equal(branch.dispatch('ai',selection).ok,false);
          assert(branch.dispatch('you',selection).ok);
          const end=branch.getSnapshot(),zone=e.plan.destination==='hand'?'hand':'discard';
          assert(!end.pendingReferenceChoice);assert(!end.players[1].active.energyCards.some(c=>c.id===id));assert(end.players[1][zone].some(c=>c.id===id));
          assert.equal(end.players[1].active.damage,start.players[1].active.damage);assert.equal(end.turnPlayer,start.turnPlayer);
          assert.equal(end.history.slice(start.history.length).filter(h=>h.details?.command==='COIN_FLIP'&&!h.details.reference).length,1);
          assert.deepEqual(Array.from(S.identities(start)),Array.from(S.identities(end)));
          assert(branch.restoreSession(branch.getResumeSnapshot()).ok);assert.deepEqual(branch.getSnapshot(),end);
          assert.equal(branch.dispatch('you',selection).ok,false);assert.equal(branch.dispatch('you',action).ok,false);
        }
      }else{
        assert(!flipped.pendingReferenceChoice);assert.equal(replay.dispatch('you',{type:'resolve_reference_choice',energyId:pool[0]}).ok,false);
        assert.equal(replay.dispatch('you',action).ok,false);assert.deepEqual(replay.getSnapshot(),flipped);
      }
    }
    const boundary=structuredClone(before),side=boundary.players[0];
    if(e.plan.activeOnly){
      const index=side.bench.findIndex(c=>c.id!==t.sourceId);
      if(index<0)return {status:'BLOCKED',reason:'NO_COIN_ABILITY_BENCH_BOUNDARY'};
      [side.active,side.bench[index]]=[side.bench[index],side.active];
    }else if(e.plan.origin==='evolve'){
      const holder=[side.active,...side.bench].find(c=>c.id===t.sourceId);
      assert(holder);delete holder.referenceEvolutionWindow;
    }
    if(e.plan.activeOnly||e.plan.origin==='evolve'){const illegal=port(boundary);assert.equal(illegal.dispatch('you',action).ok,false);}
    const empty=structuredClone(before),op=empty.players[1];op.deck.push(...op.active.energyCards.splice(0));op.active.energies=[];
    const noEnergy=port(empty);assert.equal(noEnergy.dispatch('you',action).ok,false);
  }
  if(e.plan.mechanic==="ATTACK_COIN_DISCARD_DEFENDER_ENERGY"){
    const chosen=(t.action||o.action).selections.energy||[];
    assert(chosen.length===1,"MISSING_DEFENDER_ENERGY_DISCARD_FIXTURE");
    const flips=effectEvents.filter(ev=>ev?.command==="COIN_FLIP"&&typeof ev.heads==="boolean");
    assert.equal(flips.length,1);
    const discarded=effectEvents.some(ev=>ev?.command==="DISCARD"&&ev.fromZone==="attached"&&ev.cardIds?.includes(chosen[0]));
    assert.equal(discarded,flips[0].heads&&before.players[1].active.referenceProtection?.opponentTurn!==before.turnNumber);
    if(discarded)assert(after.players[1].discard.some(c=>c.id===chosen[0]));
    if(e.plan.status){
      const action=t.action||o.action,holder=before.players[1].active;
      for(const mode of ['heads','tails','shield','noEnergy']){
        const state=structuredClone(before),other=state.players[1],target=other.active;
        state.referenceRngState=mode==='tails'?0x80000000:0;
        if(mode==='shield')target.referenceProtection={opponentTurn:state.turnNumber};
        if(mode==='noEnergy'){other.deck.push(...target.energyCards.splice(0));target.energies=[];}
        const trial=port(state),move=mode==='noEnergy'?{...action,selections:{...action.selections,energy:[]}}:action;
        assert(trial.dispatch('you',move).ok);
        const end=trial.getSnapshot(),events=end.history.slice(state.history.length).map(h=>h.details);
        const coin=events.findIndex(ev=>ev?.command==='COIN_FLIP'&&typeof ev.heads==='boolean');
        const status=events.findIndex(ev=>ev?.command==='STATUS_CONDITION'&&ev.targetInstanceId===holder.id&&ev.status===e.plan.status&&!ev.prevented);
        const discard=events.findIndex(ev=>ev?.command==='DISCARD'&&ev.fromZone==='attached'&&ev.cardIds?.includes(chosen[0]));
        assert(coin>=0);assert.equal(events[coin].heads,mode!=='tails');
        assert.equal(status>coin,mode==='heads'||mode==='noEnergy');
        assert.equal(discard>=0,mode==='heads');
        if(mode==='heads'){assert(discard>status);assert(end.players[1].discard.some(c=>c.id===chosen[0]));}
        if(mode==='tails'||mode==='shield')assert(end.players[1].active.energyCards.some(c=>c.id===chosen[0]));
        if(mode!=='shield')verifyPrintedAttack(state,end,e,Number(e.damage));
        assert.deepEqual(Array.from(S.identities(state)),Array.from(S.identities(end)));
        assert(trial.restoreSession(trial.getResumeSnapshot()).ok);assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(end));
      }
    }
    // A printed no-damage attack performs its effect without a DAMAGE event.
    // Require the actual attack event and no positive damage to the defender.
    if(Number(e.damage)>0)verifyPrintedAttack(before,after,e,Number(e.damage));
    else {
      assert(after.history.slice(before.history.length).some(ev=>ev.type==='attack'&&
        ev.details?.effectId===e.effectId&&ev.details.referenceOfficialCardId===E.getReferenceEffectRecord(before.players[0].active).officialCardId));
      assert(!effectEvents.some(ev=>ev?.command==='DAMAGE'&&ev.targetInstanceId===before.players[1].active.id&&ev.amount>0));
      assert.equal(after.players[1].active.damage,before.players[1].active.damage);
    }
  }
  if(e.plan.mechanic==="ATTACK_ATTACH_BASIC_FROM_HAND"){
    const action=t.action||o.action,chosen=action.selections.energy||[];
    assert.equal(chosen.length,1,"MISSING_HAND_ATTACHMENT_FIXTURE");
    const targetId=e.plan.target==="self"?before.players[0].active.id:action.selections.attachTo[0];
    const target=[after.players[0].active,...after.players[0].bench].find(c=>c?.id===targetId);
    assert(before.players[0].hand.some(c=>c.id===chosen[0]&&c.kind==="energy"&&!c.isSpecial));
    assert(target?.energyCards.some(c=>c.id===chosen[0]));
    assert(!after.players[0].hand.some(c=>c.id===chosen[0]));
  }
  if (e.plan.mechanic === "DISCARD_ALL_SELF_ENERGY_ATTACK") {
    const source = before.players[0].active;
    const ids = (source.energyCards || []).map(card => card.id);
    assert(ids.length > 0, "SELF_ENERGY_DISCARD_NEEDS_ATTACHED_ENERGY_FIXTURE");
    assert.equal(after.players[0].active.energyCards.length, 0);
    assert(ids.every(id => after.players[0].discard.some(card => card.id === id)));
    verifyPrintedAttack(before, after, e, Number.parseInt(e.damage.normalize("NFKC"), 10) || 0);
  }
  if (e.plan.mechanic === "DISCARD_ONE_SELF_ENERGY_ATTACK") {
    const energy = (t.action || o.action).selections.energy[0];
    const attached = before.players[0].active.energyCards.map(card => card.id);
    assert(attached.includes(energy));
    assert.deepEqual(after.players[0].active.energyCards.map(card => card.id),
      attached.filter(id => id !== energy));
    assert(after.players[0].discard.some(card => card.id === energy));
    const invalid = port(before);
    const legal = t.action || o.action;
    for (const ids of [[], ["unattached-energy"], [energy, energy]]) {
      assert.equal(invalid.dispatch("you", {...legal,selections:{...legal.selections,energy:ids}}).ok,false);
      assert.equal(JSON.stringify(invalid.getSnapshot()),JSON.stringify(before));
    }
    verifyPrintedAttack(before, after, e, Number.parseInt(e.damage.normalize("NFKC"), 10) || 0);
  }
  if (e.plan.mechanic === "RETREAT_LOCK_ATTACK") {
    const opponent = after.players[1];
    assert.equal(opponent.active.id, before.players[1].active.id);
    assert.equal(opponent.active.referenceCannotRetreatTurn, before.turnNumber + 1);
    // Compare the legal actions for the same state with and without the lock.
    const unlocked = JSON.parse(JSON.stringify(after));
    delete unlocked.players[1].active.referenceCannotRetreatTurn;
    const candidates = E.getLegalActions(unlocked, "ai").actions.filter(a => a.type === "retreat");
    assert(candidates.length > 0, "OPPONENT_MUST_BE_ABLE_TO_RETREAT_WITHOUT_EFFECT");
    assert(E.getLegalActions(after, "ai").actions.every(a => a.type !== "retreat"));
    const expired = { ...after, turnNumber: after.turnNumber + 2 };
    assert(E.getLegalActions(expired, "ai").actions.some(a => a.type === "retreat"));
    for (const action of candidates) {
      assert.equal(p.dispatch("ai", action).ok, false);
      assert.equal(JSON.stringify(p.getSnapshot()), JSON.stringify(after));
    }
  }
  if(e.plan.mechanic==="ATTACK_BASIC_DAMAGE_PROTECTION"){
    const source=after.players[0].active,baseline=JSON.parse(JSON.stringify(after));
    assert.equal(source.referenceBasicDamageProtection.turn,before.turnNumber+1);
    delete baseline.players[0].active.referenceBasicDamageProtection;
    const print=E.getReferenceEffectRecord(baseline.players[1].active);
    if(!print.facts.basic||print.facts.types.includes(e.plan.exceptType))return {status:"BLOCKED",reason:"NO_QUALIFYING_BASIC_ATTACKER_FIXTURE"};
    const actions=E.getLegalActions(baseline,"ai").actions.filter(a=>a.type==="attack_turn"&&!["IGNORE_DEFENDER_EFFECTS","ATTACK_IGNORE_DAMAGE_RULES"].includes(print.attacks[a.attackIndex].plan.mechanic));
    const damage=(state,action)=>{const replay=port(state);if(!replay.dispatch("ai",action).ok)return undefined;return replay.getSnapshot().history.slice(state.history.length).find(ev=>ev.details?.command==="DAMAGE"&&ev.details.targetInstanceId===source.id)?.details.amount;};
    let tested=false;
    for(const action of actions){const normal=damage(baseline,action);if(!(normal>0))continue;assert.equal(damage(after,action),0);assert.equal(damage({...after,turnNumber:after.turnNumber+2},action),normal);tested=true;break;}
    if(!tested)return {status:"BLOCKED",reason:"NO_QUALIFYING_BASIC_DAMAGE_FIXTURE"};
  }
  if (e.plan.mechanic === "ATTACK_DAMAGE_REDUCTION") {
    const active = after.players[0].active;
    assert.equal(active.referenceDamageReduction.turn, after.turnNumber);
    assert.equal(active.referenceDamageReduction.amount, e.plan.amount);
    const baseline = JSON.parse(JSON.stringify(after));
    delete baseline.players[0].active.referenceDamageReduction;
    const incoming = E.getLegalActions(baseline, "ai").actions.filter(action =>
      action.type === "attack_turn" &&
      E.getReferenceEffectRecord(baseline.players[1].active).attacks[action.attackIndex].plan.mechanic !== "IGNORE_DEFENDER_EFFECTS");
    const damage = (state, action) => {
      const replay = port(state);
      if (!replay.dispatch("ai", action).ok) return undefined;
      return replay.getSnapshot().history.slice(state.history.length).find(event =>
        event.details?.command === "DAMAGE" && event.details.targetInstanceId === active.id)?.details.amount;
    };
    let tested = false;
    for (const action of incoming) {
      const normal = damage(baseline, action);
      if (!(normal > 0)) continue;
      assert.equal(damage(after, action), Math.max(0, normal - e.plan.amount));
      const expired = { ...after, turnNumber: after.turnNumber + 2 };
      assert.equal(damage(expired, action), normal);
      tested = true;
      break;
    }
    assert(tested, "NO_INCOMING_ATTACK_DAMAGE_FIXTURE");
  }
  assert.deepEqual(S.identities(before), S.identities(after));
  const saved = p.getResumeSnapshot(),
    expected = JSON.stringify(after);
  assert(p.restoreSession(saved).ok);
  assert.equal(JSON.stringify(p.getSnapshot()), expected);
  return {
    status: "SUCCEEDED",
    checks: [
      "LEGAL_ACTION_OR_PASSIVE_GUARD",
      "INVALID_ACTION_ROLLBACK",
      "AI_UI_LEGAL_PARITY",
      "PHYSICAL_CARD_CONSERVATION",
      "EXACT_SAVE_RESTORE",
    ],
  };
}
function verifyPrintedDamage(evidence) {
  const slot = B.slot(evidence);
  const r = records.get(evidence.officialCardId);
  const original = r?.attacks[evidence.effectIndex];
  if (evidence.effectKind !== "attack" || r?.category !== "pokemon" ||
      r.officialPageUrl !== evidence.officialPageUrl || !original ||
      original.name !== evidence.effectName || original.text.trim() ||
      original.plan?.mechanic !== "VANILLA_DAMAGE" ||
      !/^\d+$/.test(original.damage) || original.damage !== evidence.printedDamage)
    return { slot, status: "BLOCKED", reason: "OFFICIAL_PRINTED_DAMAGE_MISMATCH" };
  const effect = { ...original, effectIndex: evidence.effectIndex };
  try {
    return { slot, ...verifyCase(prepare(r, effect, "attack"), effect) };
  } catch (error) {
    return { slot, status: "FAILED", reason: error.message };
  }
}
module.exports = {
  firstReservable,
  evolutionLines,
  requiredCopies,
  tryReserveChain,
  prepare,
  effectOption,
  getReferenceEffectRecord: E.getReferenceEffectRecord,
  getLegalActions: E.getLegalActions,
  chooseBaseline: E.chooseBaseline,
  verifyCase,
  verifyPrintedDamage,
  version: "1",
  idempotent: true,
  contextFingerprint: B.hash(JSON.stringify(fileDigests)),
  async run(task, context) {
    B.validateTask(task);
    const cases = [];
    for (const evidence of task.evidence) {
      const r = records.get(evidence.officialCardId);
      if (!r) {
        cases.push({
          slot: B.slot(evidence),
          status: "BLOCKED",
          reason: "OFFICIAL_REFERENCE_NOT_REGISTERED",
        });
        continue;
      }
      const kind = evidence.effectKind,
        index = evidence.effectIndex ?? 0,
        original =
          kind === "attack"
            ? r.attacks[index]
            : kind === "ability"
              ? r.abilities[index]
              : { name: r.name, text: r.text, plan: r.mainPlan };
      if (
        r.category !== evidence.category ||
        !original?.plan ||
        original.name !== evidence.effectName ||
        B.hash(original.text.trim()) !== evidence.officialTextSha256
      ) {
        cases.push({
          slot: B.slot(evidence),
          status: "BLOCKED",
          reason: "OFFICIAL_REFERENCE_SLOT_MISMATCH",
        });
        continue;
      }
      const effect = { ...original, effectIndex: index };
      try {
        const identity = {
            slot: B.slot(evidence),
            textHash: evidence.officialTextSha256,
            sourceHash: r.source.sha256,
            executionFingerprint: context.executionFingerprint,
          },
          file = require("node:path").join(
            context.queueDirectory,
            "row-receipts",
            B.hash(JSON.stringify(identity)) + ".json",
          );
        let cached;
        if (fs.existsSync(file)) {
          const envelope = JSON.parse(fs.readFileSync(file)),
            { checksum, ...body } = envelope;
          if (
            checksum !== B.hash(JSON.stringify(body)) ||
            JSON.stringify(body.identity) !== JSON.stringify(identity) ||
            body.result.status !== "SUCCEEDED"
          )
            throw Error("INVALID_ROW_RECEIPT");
          cached = body.result;
        }
        if (cached) {
          cases.push({ ...cached, reused: true });
          continue;
        }
        const result = {
          slot: B.slot(evidence),
          mechanic: effect.plan.mechanic,
          commands: effect.plan.commands,
          ...(require("../../tests/fixtures/attack-final-worker-integration-20261202.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/ability-final-worker-integration-20261203.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/ability-ace-lock-legal-20261203.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/ability-life-bind-legal-20261203.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/ability-light-wings-legal-20261203.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/final-six-engine-legal-20261205.cjs").verifyRecord(E,r,kind,effect) ?? require("../../tests/fixtures/final-two-energy-release-adapter-20261205.cjs").verifyRecord(E,r,kind,effect) ?? verifyCase(prepare(r, effect, kind), effect)),
        };
        if (result.status === "SUCCEEDED") {
          const body = { identity, result }; // This is a disposable cache; the parent fsyncs the authoritative task receipt.
          const dest = require("node:path");
          fs.mkdirSync(dest.dirname(file), { recursive: true });
          const temporary = file + ".tmp-" + process.pid;
          fs.writeFileSync(
            temporary,
            JSON.stringify({ ...body, checksum: B.hash(JSON.stringify(body)) }),
          );
          fs.renameSync(temporary, file);
        }
        cases.push(result);
      } catch (e) {
        cases.push({
          slot: B.slot(evidence),
          status: "FAILED",
          reason: e.message,
          details: {mechanic:effect.plan.mechanic,stack:String(e.stack||'').slice(0,1800)},
        });
      }
    }
    return {
      status: cases.some((c) => c.status === "FAILED")
        ? "FAILED"
        : cases.some((c) => c.status === "BLOCKED")
          ? "BLOCKED"
          : "SUCCEEDED",
      stage: "REGISTERED_ENGINE_INTEGRATION_CHECK_NOT_NEW_SEMANTIC_APPROVAL",
      reason: cases.some((c) => c.status !== "SUCCEEDED")
        ? "REVIEW_CASE_RESULTS"
        : undefined,
      cases,
    };
  },
};
