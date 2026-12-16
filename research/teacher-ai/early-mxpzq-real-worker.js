'use strict';
async function runEarlyWorkerRegression(){
 const P=window.Pokeca,copy=x=>JSON.parse(JSON.stringify(x)),assert=(x,m)=>{if(!x)throw Error(m)};
 const catalog=P.getReferenceEffectCatalog({includeExtensions:true}),bindings={};
 const specs=[["ドラメシヤ",4,"pokemon"],["ドロンチ",4,"pokemon"],["ドラパルトex",4,"pokemon"],["スボミー",2,"pokemon"],["ハイパーボール",4,"item"],["ヒカリ",4,"supporter"],["クラッシュハンマー",4,"item"],["ポケパッド",4,"item"],["基本炎エネルギー",15,"energy"],["基本超エネルギー",15,"energy"]];
 const cards=specs.map(([name,count,category])=>{
  const choices=catalog.records.filter(r=>r.deckName===name);
  const type=name==="基本炎エネルギー"?"炎":name==="基本超エネルギー"?"超":null;
  const allowed=r=>!type||r.mainPlan?.mechanic==="BASIC_ENERGY"&&(r.facts?.basicEnergyType||r.name.match(/^基本([炎超])エネルギー$/)?.[1])===type;
  const preferred=name==="ヒカリ"?"50178":String(catalog.defaultValidationReferences[name]||"");
  const rec=choices.find(r=>String(r.officialCardId)===preferred&&allowed(r))||choices.find(allowed);
  assert(rec,"missing print "+name);bindings[name]=rec.officialCardId;
  return {name,count,category:rec.category,referenceOfficialCardId:String(rec.officialCardId)};
 });
 const manifest={decks:[{id:"fixture-a",name:"constructed-a",cards},{id:"fixture-b",name:"constructed-b",cards}]};
 let seed=987;
 function setup(kind){
  const g=P.createReferenceValidationMatch(manifest,{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstDeck:0,firstPlayer:"you"}).game;
  const p=g.players.find(x=>x.id==="ai");
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const x={...c};for(const key of ["cardId","damage","enteredTurn","energyCards","energies","evolvedTurn"])delete x[key];return x});
  const take=name=>{const i=pool.findIndex(c=>c.name===name);assert(i>=0,"missing "+name);return pool.splice(i,1)[0]};
  const mon=name=>{const c=take(name);return {...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]}};
  p.active=mon(kind==="reserve"?"ドラパルトex":kind==="chain"?"ドロンチ":kind==="development"?"スボミー":"ドラメシヤ");
  p.bench=kind==="development"?[mon("ドロンチ"),mon("ドロンチ")]:kind==="reserve"?[mon("ドロンチ"),mon("ドラメシヤ")]:[mon("ドラメシヤ")];
  p.hand=(kind==="costly"?["ハイパーボール","ヒカリ","ドラパルトex"]:["基本超エネルギー","ドラパルトex"]).map(take);
  const turn=kind==="costly"?2:6;
  if(kind!=="costly"){
   const target=kind==="chain"?p.active:p.bench[0];
   target.energyCards=[take("基本炎エネルギー")];target.energies=["炎"];
   if(kind==="development")p.bench.forEach(c=>c.evolvedTurn=turn);
   if(kind==="reserve"){p.active.energyCards=[take("基本炎エネルギー"),take("基本超エネルギー")];p.active.energies=["炎","超"]; }
  }
  p.prizeCards=pool.splice(-6);p.deck=pool;p.discard=[];g.turnPlayer="ai";g.turnNumber=turn;delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.attackUsed=false;g.retreatUsed=false;p.normalEnergyAttached=false;p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(kind==="chain"||kind==="reserve"){
   // Exclude an immediate single-basic board-out win: the purpose of this
   // scenario is completing the stronger attack against a surviving rival.
   const q=g.players.find(x=>x.id==="you");
   const pool=[q.active,...q.bench,...q.hand,...q.deck,...q.prizeCards].map(c=>{const x={...c};for(const k of ["cardId","damage","enteredTurn","energyCards","energies","evolvedTurn"])delete x[k];return x});
   const take=name=>{const i=pool.findIndex(c=>c.name===name);assert(i>=0,"opponent missing "+name);return pool.splice(i,1)[0]};
   const field=name=>{const c=take(name);return {...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]}};
   q.active=field("ドラパルトex");q.bench=kind==="reserve"?[field("ドロンチ"),field("ドロンチ")]:[field("ドラメシヤ")];q.prizeCards=pool.splice(-6);q.hand=pool.splice(0,5);q.deck=pool;q.discard=[];
  }
  let live=g;const port=P.createUIPort({getGame:()=>live,setGame:x=>live=x});assert(port.loadGame(g).ok,"load "+kind);
  return port;
 }
 const worker=new Worker("/ui/teacher-pro-worker.js?build=262");let seq=0;
 const ask=input=>new Promise((resolve,reject)=>{const requestId=++seq,t=performance.now(),timer=setTimeout(()=>reject(Error("worker timeout")),5000);worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};worker.onmessage=({data})=>{if(data.requestId!==requestId||!data.done)return;clearTimeout(timer);resolve({...data,ms:performance.now()-t})};worker.postMessage({requestId,observation:input.observation,legalActions:input.legalActions,build:"262",budgetMs:950})});
 const menu=port=>P.getAIPolicyOptions(port.getSnapshot(),"ai");
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const rows=[];
 async function choose(input,mode,label){
  const before=JSON.stringify(input),t=performance.now();
  const r=mode==="pro"?await ask(input):{action:P.chooseTacticalCandidate(input)};
  const ms=r.ms??performance.now()-t;
  assert(!r.error&&input.legalActions.some(a=>equal(a,r.action)),label+" invalid selection "+JSON.stringify(r));
  assert(before===JSON.stringify(input),label+" input mutation");
  assert(ms<=5000,label+" time "+ms);
  rows.push({mode,label,type:r.action.type,ms});return r.action;
 }
 async function apply(port,a,label){
  const r=await P.chooseAndDispatch(port,"ai",()=>a);
  assert(r.ok&&r.transitionAudit?.ok===true,label+" dispatch "+JSON.stringify(r.errors));return r;
 }
 try{
  for(const mode of ["standard","pro"]){
   const costly=setup("costly"),ci=menu(costly),a=await choose(ci,mode,"protect search resources");
   const p=costly.getSnapshot().players.find(p=>p.id==="ai");
   assert(p.hand.find(c=>c.id===a.cardId)?.name==="ヒカリ",mode+" search priority");
   await apply(costly,a,"Hikari search");
   const dev=setup("development"),di=menu(dev),am={...di,legalActions:di.legalActions.filter(a=>["attach_energy","end_turn","attack_turn"].includes(a.type))};
   const energy=await choose(am,mode,"typed main energy");
   assert(energy.type==="attach_energy"&&energy.target===0,mode+" energy concentration");
   const recon=await choose(di,mode,"recon before attachment");
   assert(recon.type==="use_ability",mode+" missed recon");await apply(dev,recon,"recon");
   // Full legal menus from a prepared early board through the first mid-game attack.
   const chain=setup("chain"),start=performance.now();let attack=false;
   const actions=[];
   for(let i=0;i<12;i++){
    const input=menu(chain),a=await choose(input,mode,"chain "+i);
    await apply(chain,a,"chain "+i);actions.push(a.type);
    if(a.type==="attack_turn"){attack=true;const own=input.observation.players.find(p=>p.id==="ai");assert(own.active.name==="ドラパルトex"&&own.active.attacks[a.attackIndex]?.name==="ファントムダイブ",mode+" wrong attack "+JSON.stringify({actions,active:own.active.name,attack:own.active.attacks[a.attackIndex]?.name,energy:own.active.energies}));break;}
    if(a.type==="end_turn")break;
   }
   const elapsed=performance.now()-start;
   assert(attack&&actions.includes("attach_energy")&&actions.includes("evolve"),mode+" chain incomplete "+JSON.stringify(actions));
   assert(actions.includes("use_ability")&&actions.indexOf("use_ability")<actions.indexOf("evolve"),mode+" lost pre-evolution ability "+JSON.stringify(actions));
   assert(elapsed<=10000,mode+" turn budget "+elapsed);
   rows.push({mode,label:"chain summary",actions,elapsed});
   const reserve=setup("reserve"),reserveStart=performance.now();
   let firstAttack=false,secondAttack=false;const reserveActions=[];
   const own=()=>reserve.getSnapshot().players.find(p=>p.id==="ai");
   const reserveId=own().bench[0].id;
   for(let turn=0;turn<2;turn++){
    const turnStart=performance.now();
    for(let i=0;i<16;i++){
     const snap=reserve.getSnapshot();
     if(snap.status!=="active")break;
     if(snap.pendingPrizeSelection){
      const actor=snap.pendingPrizeSelection.playerId;
      const prize=await P.chooseAndDispatch(reserve,actor,input=>input.legalActions[0]);
      assert(prize.ok,"reserve prize selection");continue;
     }
     if(snap.turnPlayer!=="ai")break;
     const input=menu(reserve),a=await choose(input,mode,"reserve "+turn+"."+i);
     if(a.type==="attack_turn"){
      assert(input.observation.players.find(p=>p.id==="ai").active.attacks[a.attackIndex]?.name==="ファントムダイブ",mode+" reserve attack quality");
      if(turn===0)firstAttack=true;else secondAttack=true;
     }
     await apply(reserve,a,"reserve "+turn+"."+i);reserveActions.push({turn,type:a.type,target:a.target??null});
     if(a.type==="end_turn"||a.type==="attack_turn")break;
    }
    assert(performance.now()-turnStart<=10000,mode+" reserve turn budget");
    if(turn===0){
     const b=own().bench.find(c=>c.id===reserveId);
     assert(firstAttack&&b&&b.energyCards.some(e=>e.energyType==="炎")&&b.energyCards.some(e=>e.energyType==="超"),mode+" reserve not prepared "+JSON.stringify(reserveActions));
     for(let i=0;i<6;i++){
      const snap=reserve.getSnapshot();if(snap.turnPlayer==="ai"&&!snap.pendingPrizeSelection)break;
      const actor=snap.pendingPrizeSelection?.playerId||snap.turnPlayer;
      const r=await P.chooseAndDispatch(reserve,actor,input=>input.legalActions.find(a=>a.type==="end_turn")||input.legalActions[0]);
      assert(r.ok,mode+" opponent legal reply "+JSON.stringify(r.errors));
     }
     assert(reserve.getSnapshot().turnPlayer==="ai",mode+" second turn unavailable");
    }
   }
   assert(firstAttack&&secondAttack,mode+" reserve attacks did not continue "+JSON.stringify(reserveActions));
   rows.push({mode,label:"two-turn reserve summary",actions:reserveActions,elapsed:performance.now()-reserveStart});
  }
  const port=setup("development"),input=menu(port),fairness=[];
  for(const key of ["opponentHand","opponentDeck","prizeCards","referenceRngState","opponentProfile"]){
   const v=copy(input),opp=v.observation.players.find(p=>p.id!=="ai");
   if(key==="opponentHand")opp.hand=[{id:"hidden"}];if(key==="opponentDeck")opp.deck=[{id:"hidden"}];if(key==="prizeCards")opp.prizeCards=[{id:"hidden"}];if(key==="referenceRngState")v.observation.referenceRngState=123;if(key==="opponentProfile")opp.strategyDeckProfile={size:60};
   const r=await ask(v);assert(r.error==="Invalid AI Pro observation",key+" privacy");fairness.push(key);
  }
  return {pass:true,rows,fairness,bindings};
 }finally{worker.terminate()}
}
