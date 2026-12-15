'use strict';
async function runMidWorkerRegression(){
 const P=window.Pokeca,copy=x=>JSON.parse(JSON.stringify(x)),assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 function fixture(kind){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const cards=[["ドラメシヤ",4,"pokemon"],["ドロンチ",4,"pokemon"],["ドラパルトex",4,"pokemon"],["スボミー",4,"pokemon"],["基本炎エネルギー",16,"energy"],["基本超エネルギー",16,"energy"],["ふうせん",4,"tool","48485"],["ジジーロン",4,"pokemon","46570"],["コータス",4,"pokemon","46471"]].map(([name,count,category,referenceOfficialCardId])=>({name,count,category,...(referenceOfficialCardId?{referenceOfficialCardId}:{})}));
 const g=P.createReferenceValidationMatch({decks:[{id:"a",cards},{id:"b",cards}]},{rng,firstPlayer:"ai"}).game;
 delete g.pendingReferenceChoice;g.turnNumber=9;g.turnPlayer="ai";g.attackUsed=false;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const a=copy(c);for(const k of ["cardId","enteredTurn","damage","energyCards","energies","evolutionCards","validationBase"])delete a[k];return a});
  const take=name=>{const i=pool.findIndex(c=>c.name===name);if(i<0)throw Error(name);return pool.splice(i,1)[0]};
  function field(name,types=[],damage=0,balloon=false){
   const evo=name==="ドラパルトex",base=take(evo?"ドラメシヤ":name),stack=evo?[take("ドロンチ"),take(name)]:[],top=evo?stack.at(-1):base;
   const energyCards=types.map(type=>take("基本"+type+"エネルギー"));
   return {...top,id:base.id,cardId:base.id,validationReference:base.validationReference,...(evo?{validationBase:copy(base),evolutionCards:stack}:{}),damage,enteredTurn:1,energyCards,energies:types,tools:balloon?[take("ふうせん")]:[]};
  }
  const ai=p.id==="ai";
  p.active=ai&&["two","insufficient"].includes(kind)?field("ジジーロン",kind==="two"?["超","炎"]:["超"]):ai&&kind==="three"?field("コータス",["炎","超","超"]):field("ドラパルトex",["超"],!ai&&["sufficient","directwin"].includes(kind)?260:0,ai&&kind==="zero");
  p.bench=[ai?field("ドラパルトex",kind==="unready"?["超"]:["炎","超"]):field("ドラメシヤ")];
  p.hand=[];p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];
  if(ai&&kind==="directwin"){p.discard=p.prizeCards.splice(2);p.prizes=2;}
  p.deck=pool;p.normalEnergyAttached=true;
 }
 return g;
}
 function makePort(g){let game=null;const port=P.createUIPort({getGame:()=>game,setGame:x=>game=x});const loaded=port.loadGame(g);assert(loaded.ok,JSON.stringify(loaded));return port}
 const started=performance.now(),worker=new Worker("/ui/teacher-pro-worker.js?build=261");let seq=0;
 const ask=input=>new Promise((resolve,reject)=>{const id=++seq,t=performance.now(),timer=setTimeout(()=>reject(Error("worker timeout "+id)),5000);worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};worker.onmessage=({data})=>{if(data.requestId!==id||!data.done)return;clearTimeout(timer);resolve({...data,ms:performance.now()-t})};worker.postMessage({requestId:id,observation:input.observation,legalActions:input.legalActions,build:"261",budgetMs:950})});
 const menu=port=>P.getAIPolicyOptions(port.getSnapshot(),"ai");
 function dispatch(port,input,r,expected,kind){assert(!r.error&&r.action?.type===expected,kind+" "+JSON.stringify(r));assert(input.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(r.action)),kind+" illegal");const d=port.dispatch("ai",r.action,{origin:"AI"});assert(d.ok,kind+" "+JSON.stringify(d.errors))}
 try{
  const rows=[];
  for(const [kind,expected,cost,winner,follow] of [["zero","retreat",0,null,true],["one","retreat",1,null,true],["two","retreat",2,null,true],["three","attack_turn",null,null,false],["insufficient","attack_turn",null,null,false],["unready","attack_turn",null,null,false],["sufficient","attack_turn",null,null,false],["directwin","attack_turn",null,"ai",false]]){
   const t=performance.now(),port=makePort(fixture(kind)),before=port.getSnapshot().players.find(p=>p.id==="ai").prizes,input=menu(port),r=await ask(input);
   if(cost!==null)assert(r.action?.energyIds?.length===cost,kind+" payment");dispatch(port,input,r,expected,kind);let f=null;if(follow){const next=menu(port);f=await ask(next);assert(f.action?.attackIndex===1,kind+" must use Phantom Dive");dispatch(port,next,f,"attack_turn",kind+" follow")}
   const after=port.getSnapshot();const taken=before-after.players.find(p=>p.id==="ai").prizes;if(kind==="directwin")assert(taken===2,kind+" prizes");assert(after.winner===winner,kind+" winner");makePort(after);
   const total=performance.now()-t;assert(r.ms<=5000&&(!f||f.ms<=5000)&&total<=10000,kind+" speed");
   rows.push({kind,action:r.action.type,cost:r.action.energyIds?.length??null,attackIndex:f?.action?.attackIndex??r.action.attackIndex,ms:r.ms,followMs:f?.ms??null,taken,winner,total});
  }
  const port=makePort(fixture("one")),input=menu(port),baseline=await ask(input),fairness=[];
  for(const key of ["opponentHand","opponentDeck","prizeCards","referenceRngState","opponentProfile"]){
   const v=copy(input),opp=v.observation.players.find(p=>p.id!=="ai");
   if(key==="opponentHand")opp.hand=[{id:"hidden"}];if(key==="opponentDeck")opp.deck=[{id:"hidden"}];if(key==="prizeCards")opp.prizeCards=[{id:"hidden"}];if(key==="referenceRngState")v.observation.referenceRngState=123;if(key==="opponentProfile")opp.strategyDeckProfile={size:60};
   const result=await ask(v);assert(result.error==="Invalid AI Pro observation",key+" privacy");fairness.push(key);
  }
  const variant=copy(port.getSnapshot()),opp=variant.players.find(p=>p.id!=="ai");opp.deck.reverse();if(opp.hand.length)[opp.hand[0],opp.deck[0]]=[opp.deck[0],opp.hand[0]];opp.prizeCards.reverse();
  const v=menu(makePort(variant));assert(JSON.stringify(input.observation)===JSON.stringify(v.observation)&&JSON.stringify(input.legalActions)===JSON.stringify(v.legalActions),"hidden observation changed");
  const changed=await ask(v);assert(!baseline.error&&!changed.error&&JSON.stringify(changed.action)===JSON.stringify(baseline.action),"hidden choice changed");fairness.push("hiddenShuffle");
  return {rows,fairness,firstRoundTripMs:rows[0].ms,elapsedMs:performance.now()-started,pass:true};
 }finally{worker.terminate()}
}
