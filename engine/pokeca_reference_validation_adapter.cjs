'use strict';
const R=require('./pokeca_reference_effect_runtime');
const {deckProfile,chooseOpeningPlacement}=require('./pokeca_ai_strategy');
const copy=x=>JSON.parse(JSON.stringify(x));
function create(manifest,{rng=Math.random,firstDeck=0,referenceIds={},firstPlayer='you',startingActive={},startingBench={},mulligans={},bonusDraws=undefined}={}){
 if(manifest?.decks?.length!==2||![0,1].includes(firstDeck))throw Error('REFERENCE_DECK_SCHEMA');
 for(const deck of manifest.decks){if(!Array.isArray(deck.cards)||deck.cards.some(c=>!Number.isInteger(c.count)||c.count<1||c.count>60)||deck.cards.reduce((n,c)=>n+c.count,0)!==60)throw Error('REFERENCE_DECK_COUNT');}
 const order=firstDeck?[1,0]:[0,1],used=new Set();
 const decks=order.map((index,i)=>manifest.decks[index].cards.flatMap(entry=>{
  const ident=String(entry.referenceOfficialCardId||referenceIds[entry.name]||R.catalog.defaultValidationReferences[entry.name]||''),record=R.referenceRecord(ident);
  if(!record||record.deckName!==entry.name||record.category!==entry.category||!Number.isInteger(entry.count)||entry.count<1)throw Error('REFERENCE_PRINT_BINDING:'+entry.name);
  const halves=record.facts?.combinedStadium;
  const half=entry.referenceCombinedHalf;
  if(halves&&(!['left','right'].includes(half)||!halves[half])||!halves&&half!==undefined)
   throw Error('REFERENCE_COMBINED_HALF_REQUIRED:'+entry.name);
  return Array.from({length:entry.count},(_,n)=>{
   const physical=`reference-${i}-${used.size}`;if(used.has(physical))throw Error('DUPLICATE_REFERENCE_PHYSICAL_ID');used.add(physical);
   const kind={pokemon:'pokemon',energy:'energy',goods:'trainer',item:'trainer',support:'trainer',supporter:'trainer',tool:'tool',stadium:'stadium'}[entry.category];
   const card={id:physical,name:entry.name,kind,verified:true,verificationScope:'EXACT_REFERENCE_FACTS_NOT_DECK_ADOPTION',identityStatus:'UNCONFIRMED',
    validationReference:{officialCardId:ident,officialName:record.name,set:record.set,cardNumber:record.cardNumber,imageSourceUrl:record.imageSourceUrl,sourceSha256:record.source.sha256,adopted:false,...(halves?{combinedHalf:half,collectorNumber:halves[half].collectorNumber}:{})},
    fixtureNote:'公式参照版の効果検証。正式採用版未確定。未接続効果は停止。'};
   if(kind==='pokemon')Object.assign(card,copy(record.facts),{species:entry.name,attacks:copy(record.attacks),abilities:copy(record.abilities),prizeCount:record.facts.prizeCount});
   else if(kind==='energy'){
    if(record.mainPlan?.mechanic==='BASIC_ENERGY')card.energyType=record.facts.basicEnergyType||record.name.match(/^基本([炎超悪])エネルギー$/)[1];
    else {card.isSpecial=true;card.cardType='SPECIAL_ENERGY';}
   }else if(kind==='trainer')card.cardType=['support','supporter'].includes(entry.category)?'SUPPORTER':'ITEM';
   return card;
  });
 }));
 if(decks.some(d=>d.length!==60))throw Error('REFERENCE_DECK_COUNT');
 // The AI uses only its own seven opening cards and registered deck composition.
 // Manual/test choices override the policy. Neither mulligans nor prize/RNG order changes.
 const strategicAI=startingActive?.ai===undefined&&startingBench?.ai===undefined;
 const result=require('./pokeca_match_setup').createMatchFromVerifiedDecks({you:decks[0],ai:decks[1],rng,firstPlayer,maxOpeningAttempts:100,autoBenchBasics:true,startingActive,startingBench:strategicAI?{...startingBench,ai:[]}:startingBench,mulligans,bonusDraws});
 if(!result.ok)return result;
 const g=result.game;
 if(strategicAI){
  const side=g.players.find(p=>p.id==='ai');
  const openingActive=decks[1].find(c=>c.id===side.active.id);
  // When the AI goes first, its hand already includes the first turn-start
  // draw; placement is decided from the original seven opening cards only.
  const drawnIds=new Set(g.history.filter(h=>h.type==='draw'&&h.details?.playerId==='ai').flatMap(h=>h.details.cardIds||[]));
  const drawnCards=side.hand.filter(c=>drawnIds.has(c.id));
  const openingHand=side.hand.filter(c=>!drawnIds.has(c.id));
  // The placement pool is the opening seven plus any bonus-draw cards.
  const poolSize=7+(result.bonus?.draws?.ai||0);
  if(!openingActive||side.bench.length||openingHand.length!==poolSize-1||drawnCards.length!==drawnIds.size)throw Error('AI_OPENING_STATE');
  const seven=[copy(openingActive),...openingHand];
  const activeAllowed=c=>c.kind==='pokemon'&&(c.basic===true||R.record(c)?.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_OPENING_ACTIVE_EXCEPTION'));
  const choice=chooseOpeningPlacement(seven,deckProfile(decks[1]),firstPlayer==='ai',activeAllowed);
  const active=seven.find(c=>c.id===choice?.activeId&&activeAllowed(c));
  const bench=(choice?.benchIds||[]).map(id=>seven.find(c=>c.id===id&&c.kind==='pokemon'&&c.basic===true));
  const ids=new Set([active?.id,...bench.map(c=>c?.id)]);
  if(!active||bench.some(c=>!c)||bench.length>5||ids.size!==bench.length+1)throw Error('AI_OPENING_SELECTION');
  const asPokemon=c=>({...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});
  side.active=asPokemon(active);side.bench=bench.map(asPokemon);
  side.hand=[...seven.filter(c=>!ids.has(c.id)),...drawnCards];
 }

 for(const [i,side] of g.players.entries())side.strategyDeckProfile=deckProfile(decks[i]);
 g.referenceEffectValidation={schemaVersion:1,sourceDeckIds:order.map(i=>manifest.decks[i].id),adoptedPrints:0,referenceIds:copy({...R.catalog.defaultValidationReferences,...referenceIds}),coverageComplete:false};
 // Seed the persisted effect RNG once after opening setup, independently of AI decisions.
 const effectSeedSample=rng();
 if(!Number.isFinite(effectSeedSample)||effectSeedSample<0||effectSeedSample>=1)throw Error('INVALID_REFERENCE_EFFECT_SEED');
 g.referenceRngState=Math.floor(effectSeedSample*4294967296)>>>0;
 g.manualPrizeSelection=true;g.referenceActionSequence=0;
 // Legacy path only: when the caller did not resolve the bonus draw during
 // setup, keep the post-setup pending choice. New flows pass bonusDraws and
 // the compensation is applied before placement instead.
 if(bonusDraws===undefined){const difference=result.mulligans.you-result.mulligans.ai;if(difference){const actor=difference>0?'ai':'you';g.pendingReferenceChoice={kind:'MULLIGAN',playerId:actor,options:Array.from({length:Math.min(Math.abs(difference),g.players.find(p=>p.id===actor).deck.length)+1},(_,i)=>i)};}}
 R.refresh(g);
 return {...result,officialDeckAdoptionPass:false};
}
module.exports={create};
