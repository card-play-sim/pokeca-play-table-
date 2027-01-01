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
// Printed damage through the shared estimate, so variable prints ("70x",
// "200+") count at their estimated value instead of the parseInt face
// value. Falls back to the face value when the estimate is unavailable.
// When the caller supplies the two live sides and the attacking
// Pokemon, count-scaled prints are priced with the board's actual
// counts (audit H6); the Pro root is full information, so the
// opponent's hand subsets are countable here too.
function proDamage(E,attack,own,opp,attacker){
 try{
  let opts;
  if(own&&typeof E.boardScaledCounts==='function'){
   const counts=E.boardScaledCounts(own,opp||null,attacker||null,attack,null,{fullInfo:true});
   if(counts)opts={counts,selfCounters:counts.selfCounters};
  }
  const d=E.printedDamageEstimate(attack,opts).damage;return Number.isFinite(d)?d:0;
 }
 catch{return parseInt(attack?.damage,10)||0;}
}
// A single normal attachment and at most one evolution per line.
// Bench damage is potential, not a prediction of a legal switch.
function proThreat(E,p,cards){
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
   damage=Math.max(damage,proDamage(E,attack));
  }
 }
 return {damage,evolution};
}
// Effect-plan classification shared by every private check below. Plans are
// shared effect classes from the reference catalog, never card names.
function proPlan(E,card){
 try{return E.getReferenceEffectRecord(card)?.mainPlan||null;}catch{return null;}
}
// Hand-reset disruption, described by who resets and how the new hand is
// formed. The shape is derived from the effect plan's commands and the
// printed text structure — never from card or mechanic names — so any
// print with the same wording shape is judged the same way (the public
// strategy derives the identical shape as handResetProfile). A bottom
// return keeps the current deck order, so the redraw is exactly the
// known top cards. A full shuffle redraws from the known pool. A reset
// of only my own hand is a rebuild tool, not disruption, and is null
// here.
function proDisruption(E,card){
 let rec=null;
 try{rec=E.getReferenceEffectRecord(card);}catch{return null;}
 const plan=rec?.mainPlan;
 if(!plan)return null;
 if(plan.handReset)return plan.handReset.scope==='own'?null:plan.handReset;
 const cmds=plan.commands||[];
 if(!cmds.includes('RETURN_TO_DECK')||!cmds.includes('DRAW'))return null;
 const t=String(rec.text||'').replace(/\s+/g,'');
 let scope=null;
 if(/おたがいのプレイヤーは、それぞれ手札をすべて/.test(t))scope='both';
 else if(/相手は[^。]*手札をすべて[^。]*もど/.test(t))scope='opponent';
 else if(/自分の手札をすべて[^。]*もど/.test(t))scope='own';
 if(!scope||scope==='own')return null;
 let drawMe=0,drawOpp=0;
 const pair=/自分は(\d+)枚、相手は(\d+)枚/.exec(t);
 const each=/それぞれ山札を(\d+)枚引く/.exec(t);
 const oppDraw=/相手は山札を(\d+)枚引く/.exec(t);
 if(pair){drawMe=+pair[1];drawOpp=+pair[2];}
 else if(each){drawMe=drawOpp=+each[1];}
 else if(oppDraw){drawOpp=+oppDraw[1];}
 if(!(drawOpp>0))return null;
 const model=/山札の下にもど/.test(t)?'bottom':cmds.includes('SHUFFLE_DECK')?'shuffle':'bottom';
 return {scope,model,drawOpp,drawMe};
}
// Damage reads in the private checks use the shared printed-damage
// estimate (proDamage above), so scaled and text-only damage ("50x",
// blank) is judged the same way the public strategy judges it, not by
// raw numeric parsing.
// What a known set of cards (a hand, or a hypothetical redraw) lets a player
// do next turn: attack damage and evolution reach from proThreat, plus the
// reply classes printed damage cannot see — rebuilding (draw/search),
// gust, switch, healing and a disruption of their own.
function proProfile(E,p,set){
 const t=proThreat(E,p,set);
 let rebuild=0,gust=false,switchOut=false,heal=0,disruption=false;
 for(const c of set){
  if(c?.kind!=='trainer')continue;
  const plan=proPlan(E,c);
  if(!plan)continue;
  const cmds=plan.commands||[];
  if(cmds.includes('DRAW')||cmds.includes('SEARCH_DECK'))rebuild++;
  if(plan.mechanic==='BOSS')gust=true;
  if(plan.mechanic==='SWITCH')switchOut=true;
  if(cmds.includes('HEAL_DAMAGE')&&Number.isFinite(plan.amount))heal=Math.max(heal,plan.amount);
  if(proDisruption(E,c))disruption=true;
 }
 return {damage:t.damage,evolution:t.evolution,rebuild,gust,switchOut,heal,disruption,
  score:t.damage+rebuild*20};
}
// The cards a player will hold after a hand reset of the given shape,
// as far as they are knowable before it resolves.
function proRedrawSet(player,draw,model){
 const top=player.deck.slice(0,draw+1);
 if(model==='shuffle'&&draw/Math.max(1,player.deck.length+player.hand.length)>=.5){
  // A large redraw from a small pool likely returns the key cards:
  // evolutions matching the field and loose Energy stay available.
  const species=new Set([player.active,...player.bench].filter(Boolean).map(m=>m.species||m.name));
  for(const c of player.hand)if(c.kind==='energy'||c.evolvesFrom&&species.has(c.evolvesFrom))top.push(c);
 }
 return top;
}
// Prize selection (2026-12-28 base audit H11). The private root knows the
// actual prize cards, but the old scoring priced them by kind alone
// (evolution +3 / Energy +2 / Pokemon +1.5 / other +1, -0.4 per copy in
// hand), never by what the position is missing: a surplus third copy of
// an evolution whose only target the hand could already supply outscored
// the Energy that completed the Active's attack, and an evolution with no
// target on the field beat a draw supporter the empty hand needed. Cards
// are now priced by need, in general form (shared effect classes and
// field state only, never card names): an evolution a field Pokemon is
// still waiting for that the hand cannot already supply, the Energy that
// pays an attack's last missing cost, a Basic that starts a line the rest
// of the deck can grow, or a draw/search trainer while the hand is thin —
// with a scarcity bonus when no other copy remains in the deck. Anything
// that fills no current need shares one floor value, so a position
// without needs keeps the previous ordering.
function proPrizeEnergyGain(E,p,energyType){
 let best=0;
 for(const mon of [p.active,...p.bench].filter(Boolean)){
  for(const attack of mon.attacks||[]){
   if(!Array.isArray(attack.cost))continue;
   const missing=extra=>{
    const pool=(mon.energyCards||[]).filter(c=>!c.isSpecial).map(c=>c.energyType);
    if(extra)pool.push(extra);
    let typed=0,neutral=0;
    for(const t of attack.cost){
     if(['無','無色','C'].includes(t)){neutral++;continue;}
     const i=pool.indexOf(t);
     if(i<0)typed++;else pool.splice(i,1);
    }
    return typed+Math.max(0,neutral-pool.length);
   };
   const before=missing(null),after=missing(energyType);
   if(!before||after>=before)continue;
   best=Math.max(best,after===0?3.5+Math.min(1.5,proDamage(E,attack)/100):1.5);
  }
 }
 return best;
}
function proPrizeCardValue(E,p,c){
 const field=[p.active,...p.bench].filter(Boolean);
 const handCopies=(p.hand||[]).filter(h=>h.name===c.name).length;
 const deckCopies=(p.deck||[]).filter(d=>d.name===c.name).length;
 if(c.kind==='pokemon'&&c.evolvesFrom){
  const targets=field.filter(m=>(m.species||m.name)===c.evolvesFrom);
  if(!targets.length||targets.length-handCopies<=0)return 0.5;
  const potential=Math.max(0,...(c.attacks||[]).map(a=>proDamage(E,a)));
  const developed=targets.some(m=>m===p.active||(m.energyCards||[]).length>0)?1:0;
  return 0.5+3.5+Math.min(2,potential/80)+developed+(deckCopies===0?1:0);
 }
 if(c.kind==='energy'&&!c.isSpecial&&c.energyType){
  const gain=proPrizeEnergyGain(E,p,c.energyType);
  if(!gain)return 0.5;
  const inDeck=(p.deck||[]).some(d=>d.kind==='energy'&&d.energyType===c.energyType);
  return 0.5+gain+(inDeck?0:0.5);
 }
 if(c.kind==='pokemon'){
  const species=c.species||c.name;
  if(field.some(m=>(m.species||m.name)===species))return 0.5;
  const grows=[...(p.deck||[]),...(p.hand||[]),...(p.prizeCards||[])].some(d=>d.evolvesFrom===species);
  return grows?0.5+1.7:0.5+0.7;
 }
 if(c.kind==='trainer'){
  const plan=proPlan(E,c);
  if((plan?.commands||[]).some(x=>x==='DRAW'||x==='SEARCH_DECK'))
   return 0.5+((p.hand||[]).length<=2?2.5:(p.hand||[]).length<=4?1.2:0.3);
 }
 return 0.5;
}
async function proPrivateChoice(root,menu,incumbent,deadline,seed,E=Pokeca,seat='ai'){
 const expired=()=>performance.now()>=deadline-8;
 if(expired())return null;
 const me=root.players.find(p=>p.id===seat),opp=root.players.find(p=>p.id!==seat);
 const decision=(action,reason,transitions=0)=>({action,reason,depth:1,transitions,privateEvaluated:true});
 // The actual prize slots are known to this opt-in mode. Price them by
 // what the position needs (proPrizeCardValue), without exposing the
 // prize contents in receipts.
 if(root.pendingPrizeSelection?.playerId===seat){
  const p=me;
  const score=a=>(a.slots||[]).reduce((n,i)=>{
   const id=p.prizeSlots?.[i],c=p.prizeCards.find(c=>c.id===id);
   return c?n+proPrizeCardValue(E,p,c):n;
  },0);
  const best=menu.reduce((b,a)=>score(a)>score(b)?a:b,incumbent);
  return {action:best,reason:'private_prize_choice',depth:1,transitions:0,privateEvaluated:true};
 }
 // A guaranteed next draw can finish a benched evolution. Only redirect
 // a bench attachment that currently unlocks no printed damage.
 if(incumbent.type==='attach_energy'&&incumbent.target!=='active'){
  const top=me.deck[0],energy=me.hand[incumbent.cardIndex];
  if(!top?.evolvesFrom||energy?.isSpecial||energy?.kind!=='energy')return null;
  const potential=(m,extra)=>proThreat(E,{active:m,bench:[]},extra).damage;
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
 const incumbentCard=me.hand.find(c=>c.id===incumbent.cardId);
 const incumbentReset=incumbentCard?proDisruption(E,incumbentCard):null;
 if(!ending&&kind!=='BOSS'&&!incumbentReset)return null;
 const next=opp.hand.concat(opp.deck.slice(0,1));
 if(kind==='BOSS'){
  // Break ties between equally valuable, equally damaged gust targets.
  const target=a=>opp.bench.find(m=>m.id===a.selections?.bench?.[0]);
  const base=target(incumbent);
  if(!base)return null;
  const ready=m=>proThreat(E,{active:m,bench:[]},next).damage;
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
 // The opponent's next turn is played from a known hand plus a known next
 // draw. The opponent may first take a prize and spend it, so count the
 // known top prize when it alone unlocks a materially stronger attack.
 const nowProfile=proProfile(E,opp,next);
 let threatDamage=nowProfile.damage;
 if(opp.prizeCards[0]){
  const withPrize=proProfile(E,opp,next.concat(opp.prizeCards[0]));
  if(withPrize.damage>=nowProfile.damage+60)threatDamage=withPrize.damage;
 }
 const nowScore=nowProfile.score-nowProfile.damage+threatDamage;
 // Every hand-reset disruption in the legal menu, with the redraw it deals.
 const disruptions=[];
 for(const a of menu){
  if(a.type!=='play_item'&&a.type!=='play_supporter')continue;
  const card=me.hand.find(c=>c.id===a.cardId),d=card&&proDisruption(E,card);
  if(d)disruptions.push({action:a,kind:d,after:null,netDamage:0,netScore:0,fire:false});
 }
 for(const e of disruptions){
  e.after=proProfile(E,opp,proRedrawSet(opp,e.kind.drawOpp,e.kind.model));
  e.netDamage=threatDamage-e.after.damage;
  e.netScore=nowScore-e.after.score;
  if(e.kind.scope==='both'){
   // The card being played leaves my hand: it is not a resource I lose.
   const spent=me.hand.find(c=>c.id===e.action.cardId);
   const myHand=spent?me.hand.filter(c=>c!==spent):me.hand;
   const mine=proProfile(E,me,myHand.concat(me.deck.slice(0,1)));
   const myAfter=proProfile(E,me,proRedrawSet(me,e.kind.drawMe,'shuffle'));
   const myLoss=Math.max(0,mine.score-myAfter.score);
   e.netDamage-=myLoss;e.netScore-=myLoss;
  }
  e.fire=opp.deck.length>=e.kind.drawOpp&&
   (e.netDamage>=60||e.netScore>=80||
    nowProfile.evolution&&!e.after.evolution&&opp.hand.length>=4&&e.netDamage>=0);
 }
 const bestDisruption=disruptions.filter(e=>e.fire)
  .sort((x,y)=>(y.netDamage+y.netScore)-(x.netDamage+x.netScore))[0];
 // The public choice is itself a disruption: confirm it from the known
 // contents, or keep the hand when the redraw would not weaken them.
 const ownDisruption=disruptions.find(e=>e.action===incumbent);
 if(ownDisruption){
  if(ownDisruption.fire&&!expired())return decision(incumbent,'private_disrupt');
  const keep=menu.find(a=>a.type==='attack_turn')||
   menu.find(a=>{if(a.type!=='play_item'&&a.type!=='play_supporter')return false;
    // A kept disruption is replaced by a non-disruption: never by the
    // disruption itself (its own plan carries DRAW) or another reset.
    if(disruptions.some(e=>e.action===a))return false;
    const plan=proPlan(E,me.hand.find(c=>c.id===a.cardId));
    return plan&&(plan.commands||[]).some(c=>c==='DRAW'||c==='SEARCH_DECK');});
  if(keep&&!expired())return decision(keep,'private_keep_hand');
  return null;
 }
 if(!ending||expired())return null;
 // Reply check: before an attack is committed, read the answers the known
 // hand actually holds. A counter that needs their hand can be stripped by
 // resetting it; a target they can save is not a finishing target.
 if(incumbent.type==='attack_turn'&&me.active&&opp.active){
  const myAttack=(me.active.attacks||[])[incumbent.attackIndex];
  const printed=myAttack?proDamage(E,myAttack,me,opp,me.active):0;
  const target=opp.active,remaining=target.hp-(target.damage||0);
  const myRemaining=me.active.hp-(me.active.damage||0);
  if(printed>0&&remaining>0&&myRemaining>0){
   const ko=printed>=remaining;
   const takesLast=ko&&me.prizes-(target.prizeCount||1)<=0;
   const counterKOsMe=nowProfile.damage>=myRemaining;
   if(ko&&!takesLast&&counterKOsMe&&proThreat(E,opp,[]).damage<myRemaining){
    const strip=disruptions.find(e=>e.after.damage<myRemaining);
    if(strip&&!expired())return decision(strip.action,'private_strip_reply');
   }
   if(!ko){
    const finisher=menu.find(a=>a.type==='attack_turn'&&a.attackIndex!==incumbent.attackIndex&&
     proDamage(E,(me.active.attacks||[])[a.attackIndex],me,opp,me.active)>=remaining);
    if(finisher&&(me.prizes-(target.prizeCount||1)<=0||!counterKOsMe)&&!expired())
     return decision(finisher,'private_finish');
    const evoSave=next.some(c=>c.evolvesFrom&&c.evolvesFrom===(target.species||target.name)&&
     (!Number.isFinite(c.hp)||c.hp-(target.damage||0)-printed>0));
    const healSave=nowProfile.heal>=printed;
    if(evoSave||healSave){
     const strip=disruptions.find(e=>{
      const afterSet=proRedrawSet(opp,e.kind.drawOpp,e.kind.model);
      return e.after.heal<printed&&
       !afterSet.some(c=>c.evolvesFrom&&c.evolvesFrom===(target.species||target.name));});
     if(strip&&!expired())return decision(strip.action,'private_strip_reply');
     if(evoSave&&!healSave){
      const gust=menu.find(a=>reset(a)==='BOSS'&&
       opp.bench.some(m=>m.id===a.selections?.bench?.[0]&&m.hp-(m.damage||0)<=printed));
      if(gust&&!expired())return decision(gust,'private_finish');
     }
    }
    // A finishing gust needs no save on the active: when the attack
    // cannot drop the active but drops a benched target, and the known
    // hand holds no counter that takes my attacker (or the prize ends
    // the game), converting the attack into that prize is the finish.
    const gustFinish=menu.filter(a=>reset(a)==='BOSS')
     .map(a=>({a,m:opp.bench.find(x=>x.id===a.selections?.bench?.[0])}))
     .filter(x=>x.m&&x.m.hp-(x.m.damage||0)<=printed&&
      (me.prizes-(x.m.prizeCount||1)<=0||!counterKOsMe))
     .sort((x,y)=>(y.m.prizeCount||1)-(x.m.prizeCount||1))[0];
    if(gustFinish&&!expired())return decision(gustFinish.a,'private_finish');
   }
  }
 }
 // Passing while a known-unanswerable knockout is available wastes the
 // prepared board: finish when their known hand cannot take my attacker.
 if(incumbent.type==='end_turn'&&me.active&&opp.active){
  const remaining=opp.active.hp-(opp.active.damage||0);
  const myRemaining=me.active.hp-(me.active.damage||0);
  const counterKOsMe=myRemaining>0&&nowProfile.damage>=myRemaining;
  const finisher=menu.find(a=>a.type==='attack_turn'&&
   proDamage(E,(me.active.attacks||[])[a.attackIndex],me,opp,me.active)>=remaining&&
   (me.prizes-(opp.active.prizeCount||1)<=0||!counterKOsMe));
  if(finisher&&!expired())return decision(finisher,'private_finish');
 }
 if(bestDisruption&&opp.hand.length>=2&&!expired())
  return decision(bestDisruption.action,'private_disrupt');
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
let loadedBuild;
self.onmessage=async ({data:{requestId,observation,privateRoot,legalActions,priorStrategy,compare,build,budgetMs}})=>{
 try{
  const actor=observation.pendingPrizeSelection?.playerId||observation.pendingReferenceChoice?.playerId||observation.turnPlayer;
  if(!/^\d+$/.test(build)||observation.status!=='active'||actor!=='ai'||
     Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>
      p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))){
   throw Error('Invalid AI Pro observation');
  }
  proValidateRoot(privateRoot,observation);
  if(!Number.isSafeInteger(requestId)||requestId<1||!Number.isFinite(budgetMs)||budgetMs<=0||budgetMs>15000)throw Error('Invalid AI Pro request');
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
  // When the comparison window will run, cap the public search at 40% of
  // the budget so the race is guaranteed the remaining share. Without a
  // window the public search keeps its previous, larger share.
  const raceReserved=compare&&privateRoot.referenceEffectValidation;
  const action=Pokeca.chooseTeacherProCandidate({observation,legalActions,priorStrategy},{
   expired:()=>performance.now()>=deadline-(raceReserved?budgetMs*.6:Math.min(500,budgetMs*.55)),
   evaluate:(state,id)=>{
    try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}
   },
   onProgress
  });
  const incumbent=legalActions.includes(action)?action:best?.action||legalActions[0];
  const safetyReason=best?.receipt?.reason;
  if(compare&&privateRoot.referenceEffectValidation&&!['public_terminal_win','public_next_turn_loss_avoidance','free_acceleration_before_closing'].includes(safetyReason)){
   const line=Pokeca.chooseTeacherProCandidate.compareLines(privateRoot,{observation,legalActions,priorStrategy},incumbent,()=>performance.now()>=deadline-100);
   if(line&&legalActions.includes(line.action)){
    const {action,...receipt}=line;
    self.postMessage({requestId,done:true,action,receipt});
    return;
   }
  }
  const privateDecision=['public_terminal_win','public_next_turn_loss_avoidance','free_acceleration_before_closing'].includes(safetyReason)?null:await proPrivateChoice(privateRoot,legalActions,incumbent,deadline,requestId);
  if(privateDecision&&legalActions.includes(privateDecision.action)&&performance.now()<deadline){
   const {action,...receipt}=privateDecision;
   self.postMessage({requestId,done:true,action,receipt:{...receipt,publicReason:best?.receipt?.reason||'public_tree_choice',...(action===incumbent&&best?.receipt?.strategy?{strategy:best.receipt.strategy}:{})}});
  }else self.postMessage({requestId,done:true,...(best?.action===incumbent?best:{action:incumbent,receipt:{reason:'public_tree_choice',privateEvaluated:false}})});

 }catch(error){self.postMessage({requestId,done:true,errorKind:error?.name,error:'AI Pro worker failed'});}
};
