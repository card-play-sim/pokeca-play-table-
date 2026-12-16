'use strict';
async function runMidWorkerRegression(){
 const P=window.Pokeca,copy=x=>JSON.parse(JSON.stringify(x)),assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const cards=[["ドラメシヤ",4,"pokemon"],["ドロンチ",4,"pokemon"],["ドラパルトex",4,"pokemon"],["マシマシラ",4,"pokemon"],["基本超エネルギー",20,"energy"],["基本悪エネルギー",24,"energy"]].map(([name,count,category])=>({name,count,category}));
 // Record the exact generated print binding. A valid alternate print may be
 // used for this constructed fixture only if the canonical energy adapter can
 // read its official type. Do not change catalog, adapter, or test expectations.
 const catalog=P.getReferenceEffectCatalog({includeExtensions:true}),referenceIds={},energyBindings=[];
 for(const [name,type] of [["基本超エネルギー","超"],["基本悪エネルギー","悪"]]){
  const key=String(catalog.defaultValidationReferences[name]||"");
  const candidates=catalog.records.filter(r=>r.deckName===name&&r.category==="energy");
  const inspect=r=>({id:r.officialCardId,name:r.name,codepoints:Array.from(r.name||"",c=>c.codePointAt(0)),basicEnergyType:r.facts?.basicEnergyType??null,mechanic:r.mainPlan?.mechanic??null});
  const valid=r=>r.mainPlan?.mechanic==="BASIC_ENERGY"&&(r.facts?.basicEnergyType||r.name.match(/^基本([炎超悪])エネルギー$/)?.[1])===type;
  const selected=candidates.find(r=>String(r.officialCardId)===key&&valid(r))||candidates.find(valid);
  const diagnostic={name,defaultId:key,candidates:candidates.map(inspect),selected:selected?.officialCardId??null};
  assert(selected,"GENERATED_ENERGY_BINDING_INVALID "+JSON.stringify(diagnostic));
  referenceIds[name]=String(selected.officialCardId);energyBindings.push(diagnostic);
 }
 function fixture(kind){
  let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const g=P.createReferenceValidationMatch({decks:[{id:"a",cards},{id:"b",cards}]},{rng,firstPlayer:"ai",referenceIds}).game;
  delete g.pendingReferenceChoice;g.turnNumber=17;g.turnPlayer="ai";g.attackUsed=false;
  for(const p of g.players){
   const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const a=copy(c);for(const k of ["cardId","enteredTurn","damage","energyCards","energies","evolutionStack"])delete a[k];return a});
   const take=name=>{const i=pool.findIndex(c=>c.name===name);assert(i>=0,name);return pool.splice(i,1)[0]};
   const field=(name,energy,damage)=>{const c=take(name),e=energy?[take(energy)]:[];return {...c,cardId:c.id,damage,enteredTurn:3,energyCards:e,energies:e.map(x=>x.energyType)}};
   p.active=field("ドラパルトex","基本超エネルギー",p.id==="ai"?(kind==="noDamage"?0:60):(["combo","attackWin"].includes(kind)?260:kind==="activeKO"?300:0));
   p.bench=[field("マシマシラ",p.id==="ai"&&kind==="noDark"?"基本超エネルギー":"基本悪エネルギー",p.id==="you"&&["combo","benchKO","win","attackWin"].includes(kind)?90:0)];
   p.hand=pool.splice(0,4);p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];
   if(p.id==="ai"&&["win","attackWin"].includes(kind)){const n=kind==="win"?1:2;p.discard=p.prizeCards.splice(n);p.prizes=n;}
   p.deck=pool;p.normalEnergyAttached=true;
  }return g;
 }
 function makePort(g){let game=null;const port=P.createUIPort({getGame:()=>game,setGame:x=>game=x});const loaded=port.loadGame(g);assert(loaded.ok,JSON.stringify(loaded));return port}
 const started=performance.now(),worker=new Worker("/ui/teacher-pro-worker.js?build=261");let seq=0;
 const ask=input=>new Promise((resolve,reject)=>{const id=++seq,t=performance.now(),timer=setTimeout(()=>reject(Error("worker timeout "+id)),5000);worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};worker.onmessage=({data})=>{if(data.requestId!==id||!data.done)return;clearTimeout(timer);resolve({...data,ms:performance.now()-t})};worker.postMessage({requestId:id,observation:input.observation,legalActions:input.legalActions,build:"261",budgetMs:950})});
 const menu=port=>P.getAIPolicyOptions(port.getSnapshot(),"ai");
 function dispatch(port,input,r,expected,kind){assert(!r.error&&r.action?.type===expected,kind+" "+JSON.stringify(r));assert(input.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(r.action)),kind+" illegal");const d=port.dispatch("ai",r.action,{origin:"AI"});assert(d.ok,kind+" "+JSON.stringify(d.errors))}
 try{
  const rows=[];
  for(const [kind,expected,taken,winner,follow] of [["combo","use_ability",3,"ai",true],["benchKO","use_ability",1,null,true],["win","use_ability",1,"ai",false],["attackWin","attack_turn",2,"ai",false],["noDamage","attack_turn",0,null,false],["noDark","attack_turn",0,null,false],["activeKO","use_ability",2,null,true],["normal","use_ability",0,null,true]]){
   const t=performance.now(),port=makePort(fixture(kind)),before=port.getSnapshot().players.find(p=>p.id==="ai").prizes,input=menu(port),r=await ask(input);
   dispatch(port,input,r,expected,kind);let f=null;if(follow){const next=menu(port);f=await ask(next);dispatch(port,next,f,"attack_turn",kind+" follow")}
   const after=port.getSnapshot();assert(before-after.players.find(p=>p.id==="ai").prizes===taken,kind+" prizes");assert(after.winner===winner,kind+" winner");makePort(after);
   const total=performance.now()-t;assert(r.ms<=5000&&(!f||f.ms<=5000)&&total<=10000,kind+" speed");
   rows.push({kind,action:r.action.type,ms:r.ms,followMs:f?.ms??null,taken,winner,total});
  }
  const port=makePort(fixture("combo")),input=menu(port),baseline=await ask(input),fairness=[];
  for(const key of ["opponentHand","opponentDeck","prizeCards","referenceRngState","opponentProfile"]){
   const v=copy(input),opp=v.observation.players.find(p=>p.id!=="ai");
   if(key==="opponentHand")opp.hand=[{id:"hidden"}];if(key==="opponentDeck")opp.deck=[{id:"hidden"}];if(key==="prizeCards")opp.prizeCards=[{id:"hidden"}];if(key==="referenceRngState")v.observation.referenceRngState=123;if(key==="opponentProfile")opp.strategyDeckProfile={size:60};
   const result=await ask(v);assert(result.error==="Invalid AI Pro observation",key+" privacy");fairness.push(key);
  }
  const variant=copy(port.getSnapshot()),opp=variant.players.find(p=>p.id!=="ai");opp.deck.reverse();[opp.hand[0],opp.deck[0]]=[opp.deck[0],opp.hand[0]];opp.prizeCards.reverse();
  const v=menu(makePort(variant));assert(JSON.stringify(input.observation)===JSON.stringify(v.observation)&&JSON.stringify(input.legalActions)===JSON.stringify(v.legalActions),"hidden observation changed");
  const changed=await ask(v);assert(!baseline.error&&!changed.error&&JSON.stringify(changed.action)===JSON.stringify(baseline.action),"hidden choice changed");fairness.push("hiddenShuffle");
  return {rows,fairness,energyBindings,firstRoundTripMs:rows[0].ms,elapsedMs:performance.now()-started,pass:true};
 }finally{worker.terminate()}
}
