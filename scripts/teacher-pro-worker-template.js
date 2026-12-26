// Full information is opt-in and stays inside this local Worker. The live
// policy still supplies the legal public menu; simulations never use live RNG.
const proCopy=x=>JSON.parse(JSON.stringify(x));
const proActor=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
function proValidateRoot(root,obs){
 if(!root||root.status!=='active'||root.onlineSeatSymmetric||proActor(root)!=='ai'||
    root.turnNumber!==obs.turnNumber||Object.hasOwn(root,'referenceRngState')||
    !Array.isArray(root.players)||root.players.length!==2||
    !root.players.every(p=>['ai','you'].includes(p.id)&&Array.isArray(p.hand)&&Array.isArray(p.deck)&&Array.isArray(p.prizeCards)))throw Error('Invalid private Pro root');
 for(const p of root.players){
  const visible=obs.players.find(x=>x.id===p.id);
  if(!visible||visible.active?.id!==p.active?.id||JSON.stringify(visible.bench.map(c=>c.id))!==JSON.stringify(p.bench.map(c=>c.id)))throw Error('Private Pro root is stale');
 }
}
// A single normal attachment and at most one evolution per line.
// Bench damage is potential, not a prediction of a legal switch.
function proThreat(p,cards){
 let damage=0,evolution=false;
 const energy=cards.filter(c=>c.kind==='energy'&&!c.isSpecial);
 for(const mon of [p.active,...p.bench].filter(Boolean)){
  const upgrades=cards.filter(c=>c.evolvesFrom&&c.evolvesFrom===(mon.species||mon.name));
  if(upgrades.length)evolution=true;
  for(const form of [mon,...upgrades])for(const attack of form.attacks||[]){
   if(!Array.isArray(attack.cost))continue;
   const pool=(mon.energyCards||[]).filter(c=>!c.isSpecial).map(c=>c.energyType);
   const missing=[];
   let neutral=0;
   for(const type of attack.cost){
    if(['無','無色','C'].includes(type)){neutral++;continue;}
    const i=pool.indexOf(type);
    if(i<0)missing.push(type);else pool.splice(i,1);
   }
   const need=missing.length+Math.max(0,neutral-pool.length);
   if(need>1||need===1&&!energy.some(e=>!missing.length||missing[0]===e.energyType))continue;
   damage=Math.max(damage,parseInt(attack.damage,10)||0);
  }
 }
 return {damage,evolution};
}
async function proPrivateChoice(root,menu,incumbent,deadline,seed,E=Pokeca,seat='ai'){
 const expired=()=>performance.now()>=deadline-8;
 if(expired())return null;
 const me=root.players.find(p=>p.id===seat),opp=root.players.find(p=>p.id!==seat);
 const decision=(action,reason,transitions=0)=>({action,reason,depth:1,transitions,privateEvaluated:true});
 // The actual prize slots are known to this opt-in mode. Choose useful Energy
 // and development cards from that known pool, without exposing them in receipts.
 if(root.pendingPrizeSelection?.playerId===seat){
  const p=me;
  const score=a=>(a.slots||[]).reduce((n,i)=>{
   const id=p.prizeSlots?.[i],c=p.prizeCards.find(c=>c.id===id);
   if(!c)return n;
   const duplicates=p.hand.filter(h=>h.name===c.name).length;
   const upgrade=c.evolvesFrom&&[p.active,...p.bench].some(m=>m&&c.evolvesFrom===(m.species||m.name));
   return n+(upgrade?3:0)+(c.kind==='energy'?2:c.kind==='pokemon'?1.5:1)-duplicates*.4;
  },0);
  const best=menu.reduce((b,a)=>score(a)>score(b)?a:b,incumbent);
  return {action:best,reason:'private_prize_choice',depth:1,transitions:0,privateEvaluated:true};
 }
 // A guaranteed next draw can finish a benched evolution. Only redirect
 // a bench attachment that currently unlocks no printed damage.
 if(incumbent.type==='attach_energy'&&incumbent.target!=='active'){
  const top=me.deck[0],energy=me.hand[incumbent.cardIndex];
  if(!top?.evolvesFrom||energy?.isSpecial||energy?.kind!=='energy')return null;
  const potential=(m,extra)=>proThreat({active:m,bench:[]},extra).damage;
  const current=me.bench[incumbent.target];
  if(!current||potential(current,[...me.hand])>0||current.species===top.evolvesFrom)return null;
  for(const a of menu){
   if(expired())return null;
   if(a.type!=='attach_energy'||a.cardIndex!==incumbent.cardIndex||a.target==='active')continue;
   const m=me.bench[a.target];
   if(m&&top.evolvesFrom===m.species&&potential(m,[top,energy])>=potential(m,[top])+60)
    return decision(a,'private_draw_evolution');
  }
  return null;
 }
 const ending=['attack_turn','end_turn'].includes(incumbent.type);
 const reset=a=>{
  if(!['play_item','play_supporter'].includes(a.type))return;
  const card=me.hand.find(c=>c.id===a.cardId);
  if(card)return E.getReferenceEffectRecord(card)?.mainPlan?.mechanic;
 };
 const kind=reset(incumbent);
 if(!ending&&!['RED_CARD','JUDGE','BOSS'].includes(kind))return null;
 const next=opp.hand.concat(opp.deck.slice(0,1));
 if(kind==='BOSS'){
  // Break ties between equally valuable, equally damaged gust targets.
  const target=a=>opp.bench.find(m=>m.id===a.selections?.bench?.[0]);
  const base=target(incumbent);
  if(!base)return null;
  const ready=m=>proThreat({active:m,bench:[]},next).damage;
  const baseline=ready(base);
  for(const a of menu){
   if(expired())return null;
   if(a.cardId!==incumbent.cardId)continue;
   const m=target(a);
   if(m&&m.prizeCount===base.prizeCount&&m.hp-m.damage===base.hp-base.damage&&
      ready(m)>=baseline+60&&next.some(c=>c.evolvesFrom===(m.species||m.name)))
    return decision(a,'private_gust');
  }
  return null;
 }
 const threat=proThreat(opp,next);
 const gain=threat.damage-proThreat(opp,[]).damage;
 // A red card draws the actual top three, followed by the turn draw.
 const replacement=proThreat(opp,opp.deck.slice(0,4));
 const redHelps=replacement.damage>=threat.damage+60||replacement.evolution&&!threat.evolution;
 const prize=opp.prizeCards[0];
 const followUp=prize&&proThreat(opp,next.concat(prize)).damage>=threat.damage+60;
 const danger=gain>=60||threat.evolution&&(opp.hand.length>=4||followUp);
 // Avoid refilling a stalled opponent. Keep our own draw when short.
 if((kind==='RED_CARD'&&redHelps||['RED_CARD','JUDGE'].includes(kind)&&!threat.evolution&&!gain&&opp.hand.length<=2)&&
    (kind==='RED_CARD'||me.hand.length>=5)){
  const attack=menu.find(a=>a.type==='attack_turn');
  if(attack&&!expired())return decision(attack,'private_keep_hand');
 }
 if(!ending||expired())return null;
 if(danger&&opp.hand.length>=3){
  const red=menu.find(a=>reset(a)==='RED_CARD');
  const judge=menu.find(a=>reset(a)==='JUDGE');
  if(red&&!redHelps&&opp.deck.length>=4&&!expired())return decision(red,'private_disrupt');
  if(judge&&me.hand.length<=4&&opp.hand.length>=5&&!expired())return decision(judge,'private_disrupt');
 }
 // Only check a passed turn with a single canonical reply. No competing
 // random rollouts. A sampled result cannot by itself override the policy.
 if(incumbent.type==='end_turn'&&performance.now()+120<deadline&&menu.length===1){
  let game=proCopy(root);
  game.referenceRngState=seed>>>0;
  const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
  if(!port.loadGame(game).ok||expired())return null;
  const pass=await E.chooseAndDispatch(port,seat,q=>q.legalActions.find(a=>a.type==='end_turn'));
  if(!pass.ok||expired()||game.status!=='active'||proActor(game)!==opp.id)return null;
  const reply=await E.chooseAndDispatch(port,opp.id,q=>expired()?q.legalActions[0]:E.chooseTacticalCandidate(q));
  if(reply.ok&&!expired())return decision(incumbent,'private_tree_confirmed',2);
 }
 return null;
}
// Separate evaluation from replacement: a completed private comparison may
// legitimately confirm the public choice. Only local aggregate diagnostics
// reach the receipt. The live public tree never gets the concealed snapshot.
async function proPrivateReview(root,menu,incumbent,deadline,seed,E=Pokeca,seat='ai'){
 if(performance.now()>=deadline-8)return null;
 const me=root.players.find(p=>p.id===seat),opp=root.players.find(p=>p.id!==seat);
 const changed=await proPrivateChoice(root,menu,incumbent,deadline,seed,E,seat);
 if(changed)return {...changed,privateChanged:changed.action!==incumbent};
 if(performance.now()>=deadline-8||root.pendingPrizeSelection||root.pendingReferenceChoice||!me?.active||!opp?.active)return null;
 // Compare known next-draw development against the existing hand, then rank
 // actual legal attachments. A printed estimate alone cannot override a
 // ready attack, an active attachment, or a public terminal decision.
 const ownCards=me.hand.concat(me.deck.slice(0,1)),rivalCards=opp.hand.concat(opp.deck.slice(0,1));
 const ownThreat=proThreat(me,ownCards),rivalThreat=proThreat(opp,rivalCards);
 let board;try{board=evaluateTeacherBoard(root,seat);}catch{return null;}
 if(!Number.isFinite(board.value)||!Number.isFinite(ownThreat.damage)||!Number.isFinite(rivalThreat.damage))return null;
 let compared=0;
 if(incumbent.type==='attach_energy'&&incumbent.target!=='active'){
  const energy=me.hand[incumbent.cardIndex],top=me.deck[0],base=me.bench[incumbent.target];
  if(energy?.kind==='energy'&&!energy.isSpecial&&base&&top?.evolvesFrom){
   const gain=(mon,cards)=>{
    const p={active:mon,bench:[]};
    const attached={...mon,energyCards:[...(mon.energyCards||[]),energy]};
    return proThreat({active:attached,bench:[]},cards).damage-proThreat(p,cards).damage;
   };
   const publicCards=me.hand.filter(c=>c!==energy),privateCards=publicCards.concat(top);
   const baseGain=gain(base,privateCards),basePublic=gain(base,publicCards);
   let best=incumbent,bestGain=baseGain;
   for(const a of menu){
    if(performance.now()>=deadline-8)break;
    if(a.type!=='attach_energy'||a.target==='active'||a.cardIndex!==incumbent.cardIndex)continue;
    const mon=me.bench[a.target];if(!mon)continue;
    compared++;
    // Only a known evolution that yields a concrete improvement over
    // both the incumbent and public gain can justify redirecting energy.
    if(top.evolvesFrom===(mon.species||mon.name)&&basePublic===0&&gain(mon,publicCards)===0){
     const value=gain(mon,privateCards);
     if(value>=bestGain+60){best=a;bestGain=value;}
    }
   }
   if(best!==incumbent&&performance.now()<deadline-8)return {action:best,reason:'private_draw_evolution',depth:1,transitions:0,privateEvaluated:true,privateChanged:true,privateCompared:compared};
  }
 }
 // An evaluation is not a simulated transition. Preserve the public
 // recommendation and depth when the private assessment has no safe change.
 return {action:incumbent,privateEvaluated:true,privateChanged:false,privateCompared:compared};
}
let loadedBuild;
self.onmessage=async ({data:{requestId,observation,privateRoot,legalActions,priorStrategy,build,budgetMs}})=>{
 try{
  const actor=observation.pendingPrizeSelection?.playerId||observation.pendingReferenceChoice?.playerId||observation.turnPlayer;
  if(!/^\d+$/.test(build)||observation.status!=='active'||actor!=='ai'||
     Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>
      p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))){
   throw Error('Invalid AI Pro observation');
  }
  proValidateRoot(privateRoot,observation);
  if(!Number.isSafeInteger(requestId)||requestId<1||!Number.isFinite(budgetMs)||budgetMs<=0||budgetMs>950)throw Error('Invalid AI Pro request');
  const deadline=performance.now()+budgetMs;
  if(!loadedBuild){
   importScripts('./engine.bundle.js?build='+build);
   loadedBuild=build;
  }
  if(build!==loadedBuild)throw Error('AI Pro build changed');
  let best=null;
  const onProgress=(action,receipt)=>{
   if(performance.now()>=deadline||!legalActions.includes(action))return;
   best={action,receipt:{...receipt,privateEvaluated:false}};
   self.postMessage({requestId,...best});
  };
  const action=Pokeca.chooseTeacherProCandidate({observation,legalActions,priorStrategy},{
   expired:()=>performance.now()>=deadline-Math.min(500,budgetMs*.55),
   onProgress
  });
  const incumbent=legalActions.includes(action)?action:best?.action||legalActions[0];
  const safetyReason=best?.receipt?.reason;
  const privateDecision=['public_terminal_win','public_next_turn_loss_avoidance'].includes(safetyReason)?null:await proPrivateReview(privateRoot,legalActions,incumbent,deadline,requestId);
  if(privateDecision&&legalActions.includes(privateDecision.action)&&performance.now()<deadline){
   const {action,...receipt}=privateDecision;
   self.postMessage({requestId,done:true,action,receipt:{...(action===incumbent?best?.receipt:{search:best?.receipt?.search}),...receipt,reason:receipt.reason||best?.receipt?.reason||'public_tree_choice',publicReason:best?.receipt?.reason||'public_tree_choice'}});
  }else self.postMessage({requestId,done:true,...(best?.action===incumbent?best:{action:incumbent,receipt:{reason:'public_tree_choice',privateEvaluated:false}})});

 }catch(error){self.postMessage({requestId,done:true,errorKind:error?.name,error:'AI Pro worker failed'});}
};
