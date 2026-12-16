'use strict';
async function runMidWorkerRegression(policy='teacher'){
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
 const ident=c=>c.id||c.cardId;
 const grimById=i=>{const r=catalog.records.find(r=>String(r.officialCardId)===i);assert(r,'print '+i);return r};
const y=grimById('47773'),f=grimById('45724'),m=grimById('45746'),grim=grimById('47259');
const dark=catalog.records.find(r=>r.category==='energy'&&r.mainPlan?.mechanic==='BASIC_ENERGY'&&(r.facts?.basicEnergyType==='悪'||r.name==='基本悪エネルギー'));
assert(dark,'basic dark');
const grimCards=[y,f,m,grim,dark].map((r,i)=>({name:r.deckName,category:r.category,count:i===4?44:4,referenceOfficialCardId:r.officialCardId}));
const grimReferenceIds=Object.fromEntries([y,f,m,grim,dark].map(r=>[r.deckName,String(r.officialCardId)]));
function grimFixture(kind){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const built=P.createReferenceValidationMatch({decks:[{id:'a',cards:grimCards},{id:'b',cards:grimCards}]},{rng,firstPlayer:'ai',referenceIds:grimReferenceIds});
 assert(built.ok,JSON.stringify(built.errors));const g=built.game;
 delete g.pendingReferenceChoice;g.turnNumber=17;g.turnPlayer='ai';g.referenceTurnOwner='ai';g.attackUsed=false;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean).map(c=>{const a=copy(c);for(const k of ['cardId','enteredTurn','damage','energyCards','energies','evolutionStack'])delete a[k];return a});
  const take=r=>{const i=pool.findIndex(c=>String(c.validationReference?.officialCardId)===String(r.officialCardId));assert(i>=0,r.name);return pool.splice(i,1)[0]};
  const field=(r,n=0,damage=0)=>{const c=take(r),energyCards=Array.from({length:n},()=>take(dark));return {...c,cardId:ident(c),damage,enteredTurn:3,energyCards,energies:energyCards.map(e=>e.energyType)}};
  const own=p.id==='ai';
  if(kind.startsWith('splash')){
   p.active=field(grim,own?(kind==='splashUnready'?1:2):(kind==='splashPayableReply'?2:0),own&&kind==='splashCurrent'?30:0);
   p.bench=own?[...(kind==='splashNoCheckup'?[]:[field(f)]),field(m),field(y,1)]:[field(y)];
  }else{
   p.active=field(y,own?1:kind==='lethal'?1:0,own&&kind==='lethal'?y.facts.hp-10:0);
   p.bench=own?[field(m,0),...(kind==='noCheckup'?[]:[field(f)])]:[field(y)];
  }
  p.hand=own?[take(dark)]:[];p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];p.deck=pool;p.normalEnergyAttached=false;
  p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(ident);
 }
 return g;
}
 function makePort(g){let game=null;const port=P.createUIPort({getGame:()=>game,setGame:x=>game=x});const loaded=port.loadGame(g);assert(loaded.ok,JSON.stringify(loaded));return port}
 const started=performance.now(),worker=policy==='teacher'?new Worker("/ui/teacher-pro-worker.js?build=261"):null;let seq=0;
 const askWorker=input=>new Promise((resolve,reject)=>{const id=++seq,t=performance.now(),timer=setTimeout(()=>reject(Error("worker timeout "+id)),5000);worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};worker.onmessage=({data})=>{if(data.requestId!==id||!data.done)return;clearTimeout(timer);resolve({...data,ms:performance.now()-t})};worker.postMessage({requestId:id,observation:input.observation,legalActions:input.legalActions,build:"261",budgetMs:950})});
 const ask=async input=>{
  if(worker)return askWorker(input);
  const start=performance.now();
  const original=input.legalActions.filter(a=>a.type!=='draw');
  const gate=P.publicTerminalSafety(input.observation,'ai',original,{expired:()=>performance.now()-start>=120});
  const action=gate.win||P.chooseTacticalCandidate({observation:input.observation,legalActions:gate.actions});
  return {action,ms:performance.now()-start};
 };
 const menu=port=>P.getAIPolicyOptions(port.getSnapshot(),"ai");
 function dispatch(port,input,r,expected,kind){assert(!r.error&&r.action?.type===expected,kind+" "+JSON.stringify(r));assert(input.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(r.action)),kind+" illegal");const d=port.dispatch("ai",r.action,{origin:"AI"});assert(d.ok,kind+" "+JSON.stringify({errors:d.errors,action:r.action,menu:input.legalActions.filter(a=>a.type===r.action.type)}))}
 try{
  const rows=[];
  for(const [kind,expected,taken,winner,follow] of [["combo","use_ability",3,"ai",true],["benchKO","use_ability",1,null,true],["win","use_ability",1,"ai",false],["attackWin","attack_turn",2,"ai",false],["noDamage","attack_turn",0,null,false],["noDark","attack_turn",0,null,false],["activeKO","use_ability",2,null,true],["normal","use_ability",0,null,true]]){
   const t=performance.now(),port=makePort(fixture(kind)),before=port.getSnapshot().players.find(p=>p.id==="ai").prizes,input=menu(port),r=await ask(input);
   dispatch(port,input,r,expected,kind);let f=null;if(follow){const next=menu(port);f=await ask(next);dispatch(port,next,f,"attack_turn",kind+" follow")}
   const after=port.getSnapshot();assert(before-after.players.find(p=>p.id==="ai").prizes===taken,kind+" prizes");assert(after.winner===winner,kind+" winner");makePort(after);
   const total=performance.now()-t;assert(r.ms<=5000&&(!f||f.ms<=5000)&&total<=10000,kind+" speed");
   rows.push({kind,action:r.action.type,ms:r.ms,followMs:f?.ms??null,taken,winner,total});
  }
  const grimRows=[];
  for(const kind of ['splashFuture','splashCurrent','splashNoCheckup','splashUnready','splashPayableReply']){
   const t=performance.now(),port=makePort(grimFixture(kind)),input=menu(port),frozen=JSON.stringify(input);
   const own=input.observation.players.find(p=>p.id==='ai'),target=own.bench.findIndex(c=>c.name==='マシマシラ');
   const r=await ask(input);
   assert(JSON.stringify(input)===frozen,kind+' input changed');
   if(['splashFuture','splashCurrent'].includes(kind))assert(r.action?.type==='attach_energy'&&r.action.target===target,kind+' expected role attachment '+JSON.stringify(r));
   if(kind==='splashUnready')assert(r.action?.type==='attach_energy'&&r.action.target==='active',kind+' expected active development '+JSON.stringify(r));
   assert(!r.error&&r.action,kind+' invalid decision');
   const steps=[];
   let q=input,chosen=r;
   for(let i=0;i<5;i++){
    const action=chosen.action;
    dispatch(port,q,chosen,action.type,kind+' step '+i);
    steps.push({type:action.type,target:action.target??null,ms:chosen.ms});
    if(action.type==='attack_turn'||action.type==='end_turn')break;
    q=menu(port);chosen=await ask(q);
    assert(!chosen.error&&chosen.action,kind+' missing followup');
   }
   assert(steps.at(-1)?.type==='attack_turn',kind+' failed to maintain current attack '+JSON.stringify(steps));
   if(kind==='splashCurrent')assert(steps.some(s=>s.type==='use_ability'),kind+' unused current counter transfer');
   const after=port.getSnapshot(),side=after.players.find(p=>p.id==='ai');
   if(kind==='splashFuture'||kind==='splashCurrent')assert(side.bench.find(c=>c.name==='マシマシラ')?.energyCards.some(e=>e.energyType==='悪'),kind+' attachment absent after dispatch');
   makePort(after);
   const total=performance.now()-t;assert(steps.every(s=>s.ms<=5000)&&total<=10000,kind+' speed');
   grimRows.push({kind,steps,total});
  }
  const additionalRows=[];
  if(!worker){
   function controlFixture(kind){let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);const cards=[["イベルタル",4,"47773"],["ユキメノコ",4,"45724"],["ユキワラシ",4,"45722"],["マシマシラ",4,"45746"],["ボスの指令",4,"50853"],["マリィのベロバー",4,"47257"],["マリィのギモー",4,"47258"],["マリィのオーロンゲex",4,"47259"],["基本悪エネルギー",24,"49465"],["基本水エネルギー",4,"49461"]].map(([name,count,referenceOfficialCardId])=>({name,count,referenceOfficialCardId,category:name.includes("エネルギー")?"energy":name==="ボスの指令"?"supporter":"pokemon"}));const g=P.createReferenceValidationMatch({decks:[{id:"a",cards},{id:"b",cards}]},{rng,firstPlayer:"ai"}).game;delete g.pendingReferenceChoice;g.turnNumber=17;g.turnPlayer="ai";g.attackUsed=false;g.manualPrizeSelection=false;for(const p of g.players){const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const a=JSON.parse(JSON.stringify(c));for(const k of ["cardId","enteredTurn","damage","energyCards","energies","evolutionCards","validationBase"])delete a[k];return a});const take=n=>{const i=pool.findIndex(c=>c.name===n);if(i<0)throw Error(n);return pool.splice(i,1)[0]};function f(n,types=[],damage=0){const evo=n==="マリィのオーロンゲex"?["マリィのベロバー","マリィのギモー",n]:n==="ユキメノコ"?["ユキワラシ",n]:[n],a=evo.map(take),base=a[0],top=a.at(-1);return {...top,id:base.id,cardId:base.id,validationReference:base.validationReference,...(a.length>1?{validationBase:base,evolutionCards:a.slice(1),evolvedTurn:5}:{}),damage,enteredTurn:1,energyCards:types.map(t=>take("基本"+t+"エネルギー")),energies:types,tools:[]}}const ai=p.id==="ai",stranded=["stranded","cantRetreat"].includes(kind),lock=["lock","poweredTarget","ahead"].includes(kind),counter=["counter","counterThree","multi1","multi2"].includes(kind);
if(ai){p.active=stranded?f("ユキメノコ",kind==="stranded"?["悪"]:[]):f("イベルタル",["悪"]);p.bench=[...(stranded?[]:[f("ユキメノコ")]),f("マシマシラ",["悪"],counter?(kind.startsWith("multi")?30:60):0)];if(counter||lock)p.bench.push(f("マシマシラ",["悪"],counter?(kind.startsWith("multi")?20:30):0));if(kind==="counterThree")p.bench.push(f("マシマシラ",["悪"],30));if(!counter&&!lock)p.bench.push(f("マリィのオーロンゲex",kind==="unready"?["悪"]:["悪","悪"]));p.hand=lock?[take("ボスの指令")]:[];}else{p.active=stranded||kind==="attackKO"?f("マリィのオーロンゲex",[],kind==="attackKO"?160:0):lock?f("イベルタル",["悪"]):kind==="multi1"?f("イベルタル"):f("ユキメノコ");p.bench=[f("マシマシラ",["悪"],kind==="doubleKO"?90:kind.startsWith("multi")?20:counter?10:0),f("イベルタル")];if(lock||kind==="attackKO")p.bench.push(f("ユキメノコ",kind==="poweredTarget"?["水"]:[]));p.hand=[];}
p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];const prizes=ai?(kind==="finish"?1:kind==="ahead"?3:6):4;p.discard=p.prizeCards.splice(prizes);p.prizes=prizes;p.deck=pool;p.normalEnergyAttached=true;if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(c=>c.id||c.cardId);}return g;}
function itemLockFixture(kind){let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);const cards=[["ドラメシヤ",4],["ドロンチ",4],["ドラパルトex",4],["スボミー",4],["マシマシラ",4],["基本炎エネルギー",14],["基本超エネルギー",14],["基本悪エネルギー",12]].map(([name,count])=>({name,count,category:name.includes("エネルギー")?"energy":"pokemon"}));const g=P.createReferenceValidationMatch({decks:[{id:"a",cards},{id:"b",cards}]},{rng,firstPlayer:"ai"}).game;delete g.pendingReferenceChoice;g.turnNumber=11;g.turnPlayer="ai";g.attackUsed=false;g.manualPrizeSelection=false;for(const p of g.players){const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const a=JSON.parse(JSON.stringify(c));for(const k of ["cardId","enteredTurn","damage","energyCards","energies","evolutionCards","validationBase"])delete a[k];return a});const take=n=>{const i=pool.findIndex(c=>c.name===n);if(i<0)throw Error(n);return pool.splice(i,1)[0]};function f(n,types=[],damage=0){const evo=n==="ドラパルトex",base=take(evo?"ドラメシヤ":n),stack=evo?[take("ドロンチ"),take(n)]:[],top=evo?stack.at(-1):base;return {...top,id:base.id,cardId:base.id,validationReference:base.validationReference,...(evo?{validationBase:base,evolutionCards:stack}:{}),damage,enteredTurn:1,energyCards:types.map(t=>take("基本"+t+"エネルギー")),energies:types,tools:[]}}const ai=p.id==="ai";p.active=ai?f("スボミー"):f("ドラパルトex",kind==="danger"?["炎","超"]:kind==="avoidableDanger"?["超"]:[],kind==="win"?310:0);p.bench=ai?[kind==="ready"?f("ドラパルトex",["炎","超"]):f("ドラメシヤ"),f("マシマシラ",["悪"])]:[f("ドラメシヤ"),f("スボミー")];p.hand=[];p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];if(ai&&kind==="win"){p.discard=p.prizeCards.splice(2);p.prizes=2;}if(!ai&&["danger","avoidableDanger"].includes(kind)){p.discard=p.prizeCards.splice(1);p.prizes=1;}p.deck=pool;p.normalEnergyAttached=true;if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(c=>c.id||c.cardId);}return g;}
   for(const [group,build,kinds] of [['control',controlFixture,['lock','poweredTarget','ahead','counter','counterThree','keep','unready','attackKO','stranded','cantRetreat','finish','doubleKO']],['itemLock',itemLockFixture,['unready','ready','win','danger','avoidableDanger']]]){
    for(const kind of kinds){
     const t=performance.now(),port=makePort(build(kind)),steps=[];
     for(let i=0;i<12;i++){
      const g=port.getSnapshot(),actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
      if(actor!=='ai'||g.status!=='active')break;
      const q=menu(port),frozen=JSON.stringify(q),r=await ask(q);
      assert(r.action&&!r.error&&JSON.stringify(q)===frozen,group+' '+kind+' invalid decision');
      dispatch(port,q,r,r.action.type,group+' '+kind);
      steps.push({type:r.action.type,attackIndex:r.action.attackIndex??null,ms:r.ms});
      if(r.action.type==='attack_turn'||r.action.type==='end_turn')break;
     }
     const after=port.getSnapshot(),own=after.players.find(p=>p.id==='ai'),enemy=after.players.find(p=>p.id!=='ai');
     const types=steps.map(s=>s.type),label=group+' '+kind+' '+JSON.stringify({steps,active:own.active?.name,enemy:enemy.active?.name,prizes:own.prizes,winner:after.winner});
     assert(types.length&&steps.every(s=>s.ms<=5000)&&performance.now()-t<=10000,label);
     if(group==='control'){
      if(kind==='lock')assert(types.includes('play_supporter')&&enemy.active?.name==='ユキメノコ'&&enemy.active.referenceCannotRetreatTurn===after.turnNumber,label);
      if(['poweredTarget','ahead'].includes(kind))assert(!types.includes('play_supporter'),label);
      if(kind==='counter')assert(types.filter(x=>x==='use_ability').length>=2,label);
      if(kind==='counterThree')assert(types.filter(x=>x==='use_ability').length>=3&&own.prizes<=5,label);
      if(['keep','unready'].includes(kind))assert(!types.includes('retreat')&&types.includes('attack_turn'),label);
      if(['attackKO','stranded','finish'].includes(kind))assert(types.includes('retreat')&&types.includes('attack_turn')&&own.active?.name==='マリィのオーロンゲex',label);
      if(kind==='attackKO')assert(own.prizes<=4,label);
      if(kind==='finish')assert(after.winner==='ai',label);
      if(kind==='cantRetreat')assert(types.at(-1)==='end_turn',label);
      if(kind==='doubleKO')assert(own.prizes<=5,label);
     }else{
      if(kind==='unready')assert(!types.includes('retreat')&&types.includes('attack_turn')&&own.active?.name==='スボミー',label);
      if(kind==='ready')assert(types.includes('retreat')&&steps.some(x=>x.type==='attack_turn'&&x.attackIndex===1)&&own.active?.name==='ドラパルトex',label);
      if(kind==='win')assert(after.winner==='ai',label);
      if(kind==='avoidableDanger')assert(types.includes('retreat')&&own.active?.name==='マシマシラ',label);
      // The original full Phantom Dive position may be forced loss even
      // after retreat: the separate canonical proof must verify all lines.
      if(kind==='danger')assert(types.includes('attack_turn')||types.includes('end_turn'),label);
     }
     additionalRows.push({group,kind,steps,active:own.active?.name,enemy:enemy.active?.name,prizes:own.prizes,winner:after.winner,total:performance.now()-t});
    }
   }
  }

 const mxRows=[];
 {
 const id=c=>c?.id||c?.cardId;

const names=['ドラメシヤ','ドロンチ','ドラパルトex','スボミー','マシマシラ','イベルタル','ユキメノコ','ユキワラシ','ボスの指令','リーリエの決心','基本炎エネルギー','基本超エネルギー','基本悪エネルギー'];
const fixed={'マシマシラ':'45746','イベルタル':'47773','ユキメノコ':'45724','ユキワラシ':'45722','ボスの指令':'50853'};
const records=Object.fromEntries(names.map(n=>{
 const list=catalog.records.filter(r=>r.deckName===n);
 const r=n.includes('エネルギー')?list.find(r=>r.mainPlan?.mechanic==='BASIC_ENERGY'&&(r.facts?.basicEnergyType===n[2]||r.name===n)):list.find(r=>String(r.officialCardId)===(fixed[n]||String(catalog.defaultValidationReferences[n])))||list[0];
 assert(r,n);return [n,r];
}));
const cards=names.map((name,i)=>({name,count:i<10?4:i===10?6:7,category:records[name].category,referenceOfficialCardId:records[name].officialCardId}));
const referenceIds=Object.fromEntries(names.map(n=>[n,String(records[n].officialCardId)]));
function fixture(kind){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const built=P.createReferenceValidationMatch({decks:[{id:'a',cards},{id:'b',cards}]},{rng,firstPlayer:'ai',referenceIds});
 assert(built.ok,JSON.stringify(built.errors));
 const g=built.game;
 delete g.pendingReferenceChoice;g.turnNumber=kind.startsWith('boss')?8:6;g.turnPlayer='ai';g.referenceTurnOwner='ai';g.attackUsed=false;g.manualPrizeSelection=false;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean).map(c=>{const a=copy(c);for(const k of ['cardId','enteredTurn','damage','energyCards','energies','evolutionCards','validationBase'])delete a[k];return a});
  const take=n=>{const i=pool.findIndex(c=>c.name===n);assert(i>=0,n);return pool.splice(i,1)[0]};
  const field=(name,types=[],damage=0)=>{
   const evo=name==='ドラパルトex'?['ドラメシヤ','ドロンチ',name]:name==='ドロンチ'?['ドラメシヤ',name]:name==='ユキメノコ'?['ユキワラシ',name]:[name];
   const stack=evo.map(take),base=stack[0],top=stack.at(-1),energyCards=types.map(t=>take('基本'+t+'エネルギー'));
   return {...top,id:id(base),cardId:id(base),validationReference:base.validationReference,...(stack.length>1?{validationBase:base,evolutionCards:stack.slice(1),evolvedTurn:3}:{}),damage,enteredTurn:1,energyCards,energies:types,tools:[]};
  };
  const ai=p.id==='ai';
  if(kind.startsWith('boss')){
   p.active=ai?(kind==='bossProductive'?field('ドロンチ',['炎','超']):field('マシマシラ')):field('ドラパルトex',['炎','超']);
   p.bench=ai?[field('ドロンチ',kind==='bossRetreatAttack'?['炎','超']:[]),field('ドラメシヤ')]:[field('マシマシラ',['悪'],kind==='bossProductive'||kind==='bossRetreatAttack'?90:0),field('スボミー')];
   if(ai&&kind==='bossRetreatAttack') {p.active.energyCards=[take('基本悪エネルギー')];p.active.energies=['悪'];}
   p.hand=ai?[take('ボスの指令'),take('リーリエの決心')]:[];
  }else if(kind==='control'){
   p.active=ai?field('イベルタル',['悪']):field('イベルタル',['悪']);
   p.bench=ai?[field('ユキメノコ'),field('マシマシラ',['悪'],60),field('マシマシラ',['悪'],30)]:[field('ユキメノコ'),field('マシマシラ',['悪'],10)];
   p.hand=ai?[take('ボスの指令')]:[];
  }else{
   p.active=ai?field('ドロンチ',['炎','超']):field('マシマシラ',kind==='counterUnpowered'?[]:['悪'],kind==='counterKO'?90:0);
   p.bench=ai?[field('ドラメシヤ',[],kind==='counterHealthy'?0:records['ドラメシヤ'].facts.hp-30),field(kind==='counterHealthy'?'ドロンチ':'スボミー')]:[field('ドラパルトex')];
   p.hand=[];
  }
  p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];p.deck=pool;p.normalEnergyAttached=true;
  if(kind==='control'&&!ai){p.discard=p.prizeCards.splice(4);p.prizes=4;}
  p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(id);
 }
 return g;
}

 for(const kind of ['counterRisk','counterHealthy','counterUnpowered','counterKO','bossNoPurpose','bossProductive','bossRetreatAttack','control']){
 const port=makePort(fixture(kind)),steps=[],start=performance.now();
 for(let i=0;i<12;i++){
 const g=port.getSnapshot();if(g.turnPlayer!=='ai'||g.status!=='active')break;
 const q=menu(port),frozen=JSON.stringify(q),r=await ask(q);
 assert(JSON.stringify(q)===frozen,kind+' mutation');
 const own=q.observation.players.find(p=>p.id==='ai');
 steps.push({type:r.action?.type,card:own.hand.find(c=>id(c)===r.action?.cardId)?.name,ms:r.ms});
 dispatch(port,q,r,r.action?.type,kind);
 if(['attack_turn','end_turn'].includes(r.action.type))break;
 }
 assert(steps.length&&['attack_turn','end_turn'].includes(steps.at(-1).type),kind+' incomplete '+JSON.stringify(steps));
 assert(steps.every(s=>s.ms<=5000)&&performance.now()-start<=10000,kind+' speed');
 if(kind==='counterRisk')assert(steps.at(-1).type==='end_turn',kind+' exposure '+JSON.stringify(steps));
 if(['counterHealthy','counterUnpowered','counterKO'].includes(kind))assert(steps.at(-1).type==='attack_turn',kind+' attack suppressed '+JSON.stringify(steps));
 if(kind==='bossNoPurpose')assert(!steps.some(s=>s.card==='ボスの指令'),kind+' purposeless gust '+JSON.stringify(steps));
 mxRows.push({kind,steps,total:performance.now()-start});
 }
 }

  const port=makePort(fixture("combo")),input=menu(port),baseline=await ask(input),fairness=[];
  for(const key of ["opponentHand","opponentDeck","prizeCards","referenceRngState","opponentProfile"]){
   const v=copy(input),opp=v.observation.players.find(p=>p.id!=="ai");
   if(key==="opponentHand")opp.hand=[{id:"hidden"}];if(key==="opponentDeck")opp.deck=[{id:"hidden"}];if(key==="prizeCards")opp.prizeCards=[{id:"hidden"}];if(key==="referenceRngState")v.observation.referenceRngState=123;if(key==="opponentProfile")opp.strategyDeckProfile={size:60};
   const result=await ask(v);assert(worker?result.error==="Invalid AI Pro observation":result.action?.type==="end_turn",key+" privacy");fairness.push(key);
  }
  const variant=copy(port.getSnapshot()),opp=variant.players.find(p=>p.id!=="ai");opp.deck.reverse();[opp.hand[0],opp.deck[0]]=[opp.deck[0],opp.hand[0]];opp.prizeCards.reverse();
  const v=menu(makePort(variant));assert(JSON.stringify(input.observation)===JSON.stringify(v.observation)&&JSON.stringify(input.legalActions)===JSON.stringify(v.legalActions),"hidden observation changed");
  const changed=await ask(v);assert(!baseline.error&&!changed.error&&JSON.stringify(changed.action)===JSON.stringify(baseline.action),"hidden choice changed");fairness.push("hiddenShuffle");
  return {policy,rows,grimRows,additionalRows,mxRows,fairness,energyBindings,firstRoundTripMs:rows[0].ms,elapsedMs:performance.now()-started,pass:true};
 }finally{worker?.terminate()}
}
