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
// Use opponent's actual hand, draws and face-down prizes through canonical
// simulated transitions. Random effects are sampled on an isolated copy.
async function proPrivateChoice(root,menu,incumbent,deadline,seed,E=Pokeca){
 const expired=()=>performance.now()>=deadline;
 const key=JSON.stringify,actor=proActor;
 const actions=[incumbent,...menu.filter(a=>a!==incumbent)].filter(Boolean);
 const relevant=actions.filter(a=>['attack_turn','end_turn','retreat','attach_energy','play_item','play_supporter','evolve','use_ability','bench_basic','take_prizes','resolve_reference_choice'].includes(a.type));
 // Keep the public incumbent first. Compare a bounded diverse subset.
 const shortlist=[incumbent],types=new Set([incumbent.type]);
 for(const a of relevant)if(!types.has(a.type)&&shortlist.length<5){shortlist.push(a);types.add(a.type);}
 for(const a of relevant)if(!shortlist.includes(a)&&shortlist.length<5)shortlist.push(a);
 const estimate=g=>{
  if(g.status==='finished')return g.winner==='ai'?100:g.winner==='you'?-100:0;
  const me=g.players.find(p=>p.id==='ai'),opp=g.players.find(p=>p.id==='you');
  let value=(opp.prizes-me.prizes)*3;
  // A known hand evolution and Energy can increase opponent readiness.
  try{value+=evaluateTeacherBoard(g,'ai').value*4;}catch{}
  const countReady=p=>{
   const energy=p.hand.filter(c=>c.kind==='energy');
   return [p.active,...p.bench].filter(Boolean).reduce((total,c)=>{
    const costs=(mon)=>Math.max(0,...(mon?.attacks||[]).map(a=>{
     if(!Array.isArray(a.cost))return 0;
     const pool=(c.energyCards||[]).map(e=>e.energyType),remaining=[];
     for(const t of a.cost.filter(x=>x!=='無色'&&x!=='C')){const i=pool.indexOf(t);if(i<0)remaining.push(t);else pool.splice(i,1);}
     const missing=remaining.length+Math.max(0,a.cost.filter(t=>t==='無色'||t==='C').length-pool.length);
     const funded=missing===0||missing===1&&energy.some(e=>!remaining.length||remaining.includes(e.energyType));
     const damage=Number(String(a.damage||'').match(/^\d+/)?.[0]||0);
     return funded?Math.min(2,damage/150)/(1+missing):0;
    }));
    const evolutions=p.hand.filter(h=>h.evolvesFrom===(c.species||c.name));
    return total+Math.max(costs(c),...evolutions.map(h=>costs(h)*.7));
   },0);
  };
  value+=.4*(countReady(me)-countReady(opp));
  return value;
 };
 async function simulate(a,sampleSeed=seed){
  if(expired())return null;
  let game=proCopy(root),n=sampleSeed>>>0;
  const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
  game.referenceRngState=sampleSeed>>>0;
  const original=Math.random;
  Math.random=rng;
  try{
   const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
   if(!port.loadGame(game).ok)return null;
   const r=await E.chooseAndDispatch(port,'ai',q=>q.legalActions.find(x=>key(x)===key(a)));
   if(!r.ok||r.aiDiagnostic?.truncated||expired())return null;
   let depth=1;
   // The opponent policy sees their actual own hand in the simulation.
   // Execute one real reply when the root ends the turn, time permitting.
   if(game.status==='active'&&actor(game)==='you'){
    if(expired())return null;
    const reply=await E.chooseAndDispatch(port,'you',q=>E.chooseTacticalCandidate(q));
    if(!reply.ok||reply.aiDiagnostic?.truncated||expired())return null;
    depth++;
   }
   return {value:estimate(game),depth,terminal:game.status==='finished',winner:game.winner??null};
  }finally{Math.random=original;}
 }
 // The actual prize slots are known to this opt-in mode. Choose useful Energy
 // and development cards from that known pool, without exposing them in receipts.
 if(root.pendingPrizeSelection?.playerId==='ai'){
  const p=root.players.find(p=>p.id==='ai');
  const score=a=>(a.slots||[]).reduce((n,i)=>{
   const id=p.prizeSlots?.[i],c=p.prizeCards.find(c=>c.id===id);
   if(!c)return n;
   const duplicates=p.hand.filter(h=>h.name===c.name).length;
   return n+(c.kind==='energy'?2:c.kind==='pokemon'?1.5:1)-duplicates*.4;
  },0);
  const best=menu.reduce((b,a)=>score(a)>score(b)?a:b,incumbent);
  return {action:best,reason:'private_prize_choice',depth:1,transitions:0,privateEvaluated:true};
 }
 const base=await simulate(incumbent);
 if(!base)return null;
 let best=base,action=incumbent,count=1;
 for(const a of shortlist.slice(1)){
  if(expired())break;
  const result=await simulate(a);if(!result)continue;count++;
  // A sampled result is not a guaranteed win. Only compare like horizons.
  if(result.depth===base.depth&&result.value>best.value+.6){
   best=result;action=a;
  }
 }
 if(action!==incumbent){
  // A paired second sample is mandatory before changing the live decision.
  // If the budget is exhausted, keep the public incumbent.
  const otherSeed=(seed^0x9e3779b9)>>>0;
  const a=await simulate(incumbent,otherSeed),b=await simulate(action,otherSeed);
  if(!a||!b||a.depth!==b.depth||b.value<=a.value+.6){action=incumbent;best=base;}
  else count+=2;
 }
 return {action,reason:action===incumbent?'private_tree_confirmed':'private_tree',depth:best.depth,transitions:count,privateEvaluated:true};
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
   evaluate:(state,id)=>{
    try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}
   },
   onProgress
  });
  const incumbent=legalActions.includes(action)?action:best?.action||legalActions[0];
  const safetyReason=best?.receipt?.reason;
  const privateDecision=['public_terminal_win','public_next_turn_loss_avoidance'].includes(safetyReason)?null:await proPrivateChoice(privateRoot,legalActions,incumbent,deadline,requestId);
  if(privateDecision&&legalActions.includes(privateDecision.action)&&performance.now()<deadline){
   const {action,...receipt}=privateDecision;
   self.postMessage({requestId,done:true,action,receipt:{...receipt,publicReason:best?.receipt?.reason||'public_tree_choice',...(action===incumbent&&best?.receipt?.strategy?{strategy:best.receipt.strategy}:{})}});
  }else self.postMessage({requestId,done:true,...(best?.action===incumbent?best:{action:incumbent,receipt:{reason:'public_tree_choice',privateEvaluated:false}})});

 }catch(error){self.postMessage({requestId,done:true,errorKind:error?.name,error:'AI Pro worker failed'});}
};
