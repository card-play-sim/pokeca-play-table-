// Controlled mid-game fixtures use unchanged fixed decks and verified reference effects.
// Only setup uses loadGame; every tested effect is subsequently selected through DOM taps.
async options => {
 const E=Pokeca, manifest=await (await fetch('data/fixed-test-decks.json')).json();
 if(options.topSupporterSearch){
  const row=manifest.decks[0].cards.find(card=>card.name==='ハイパーボール');
  Object.assign(row,{name:'ポケギア3.0',category:'item',referenceOfficialCardId:'46199'});
 }
 if(options.stadiumPrint){
  const row=manifest.decks[0].cards.find(c=>c.category==='stadium');
  Object.assign(row,{name:options.stadiumPrint.name,referenceOfficialCardId:options.stadiumPrint.id});
 }
 if(options.stadiumHalves){
  const rows=manifest.decks[0].cards,at=rows.findIndex(c=>c.name==='メガガルーラex');
  rows.splice(at,1,...['left','right'].map(referenceCombinedHalf=>({name:'伝説の溶岩洞',category:'stadium',count:2,referenceOfficialCardId:'50411',referenceCombinedHalf})));
 }
 let seed=2;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const g=E.createReferenceValidationMatch(manifest,{rng,firstDeck:options.firstDeck||0}).game;
 delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.turnNumber=3;g.turnPlayer='you';g.history=[];g.effectStates=[];
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 const take=(i,name)=>{const at=pools[i].findIndex(c=>c.name===name);if(at<0)throw Error('Missing fixture '+name);return pools[i].splice(at,1)[0];};
 const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[]});
 g.players.forEach((p,i)=>{
  p.active=mon(take(i,(options.active||['ロケット団のニューラ','ドラメシヤ'])[i]));
  p.bench=(options.bench?.[i]||[]).map(n=>mon(take(i,n)));
  p.hand=(options.hand?.[i]||[]).map(n=>take(i,n));p.discard=[];p.prizes=6;p.turnLimits={supporterUsed:false,abilityUses:{}};p.normalEnergyAttached=false;
  for(const [which,names] of Object.entries(options.energy?.[i]||{})){
   const target=which==='active'?p.active:p.bench[Number(which)];target.energyCards=names.map(n=>take(i,n));target.energies=target.energyCards.map(c=>c.energyType).filter(Boolean);
  }
  for(const [which,names] of Object.entries(options.tools?.[i]||{})){
   const target=which==='active'?p.active:p.bench[Number(which)];target.tools=names.map(n=>take(i,n));
   // Match the engine's HERO_CAPE maximum-HP invariant in this controlled fixture.
   target.hp+=target.tools.filter(c=>c.name==='ヒーローマント').length*100;
  }
  if(options.stadiumPrint&&i===0){g.stadium=take(i,options.stadiumPrint.name);g.stadiumOwner=p.id;}
  if(options.stadiumOnField&&i===0){
   const pull=half=>{const at=pools[i].findIndex(c=>c.validationReference?.combinedHalf===half);if(at<0)throw Error('STADIUM_HALF_MISSING');return pools[i].splice(at,1)[0];};
   g.stadium=pull('right');g.referenceStadiumPair=pull('left');g.stadiumOwner=p.id;
  }
  if(options.stadiumHalves&&i===0){
   for(let n=0;n<options.stadiumHalves;n++){const at=pools[i].findIndex(c=>c.validationReference?.combinedHalf==='right');if(at<0)throw Error('RIGHT_HALF_MISSING');p.hand.push(pools[i].splice(at,1)[0]);}
   if(options.stadiumHandBoth){const at=pools[i].findIndex(c=>c.validationReference?.combinedHalf==='left');if(at<0)throw Error('LEFT_HALF_MISSING');p.hand.push(pools[i].splice(at,1)[0]);}
   pools[i].sort((a,b)=>Number(!!a.validationReference?.combinedHalf)-Number(!!b.validationReference?.combinedHalf));
  }
  p.prizes=options.prizes?.[i]??6;p.prizeCards=pools[i].splice(0,p.prizes);p.deck=pools[i];
 });
 if(options.damage)for(const [i,n] of Object.entries(options.damage))g.players[Number(i)].active.damage=n;
 if(options.benchDamage)for(const [i,rows] of Object.entries(options.benchDamage))for(const [j,n] of Object.entries(rows))g.players[Number(i)].bench[Number(j)].damage=n;
 if(options.topSupporterSearch){
  const you=g.players[0],supporters=you.deck.filter(card=>card.cardType==='SUPPORTER');
  const others=you.deck.filter(card=>card.cardType!=='SUPPORTER');
  you.deck=[supporters[0],...others.slice(0,6),...supporters.slice(1),...others.slice(6)];
 }
 // End-only scenario: the opponent has already drawn, has no playable hand or energy.
 if(options.opponentEndOnly){if(g.players[1].hand.length||g.players[1].active.energyCards.length||g.players[1].bench.length)throw Error('End-only fixture requires empty hand and no bench or energy');g.turnPlayer='ai';g.turnNumber=4;}
 if(options.opponentTurn){g.turnPlayer='ai';g.turnNumber=4;}
 const loaded=PokecaMobile.port.loadGame(g);if(!loaded.ok||loaded.viewError)throw Error(JSON.stringify(loaded));
 return PokecaMobile.port.getSnapshot();
}
