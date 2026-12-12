'use strict';
// In-process comparison; load(get, publishedRef, fixtureRef). get(path, ref) resolves source.
async function load(get,base,fixtureRef){
const [bundle,strategy,runtime,port,worker,fixture]=await Promise.all([get("ui/engine.bundle.js",base),get("engine/pokeca_ai_strategy.cjs"),get("engine/pokeca_reference_effect_runtime.cjs"),get("engine/pokeca_ai_port.cjs"),get("ui/teacher-pro-worker.js",base),get("research/ai-verification/fixtures/v259-knockout-privacy.json",fixtureRef)]);
const mods={};for(const [name,filename] of [["preserve","tree-preserve-completed-branch"],["reuse","tree-reuse-public-prediction"],["combo","tree-retain-combinations"],["threat","tree-visible-pass-threat"],["reserve","tree-known-next-reserve"]]){const m={exports:{}};new Function("require","module","exports",await get("research/teacher-ai/"+filename+"-20261213.cjs"))(n=>n.includes("reuse")?mods.reuse:n.includes("combinations")?mods.combo:n.includes("threat")?mods.threat:n.includes("preserve")?mods.preserve:{},m,m.exports);mods[name]=m.exports;}
const i=strategy.indexOf("function diverseTreeBranches("),j=strategy.indexOf("\nfunction ",strategy.indexOf("function chooseTreeCandidate(")+1);if(i<0||j<i)throw Error("tree not found");
const merged=strategy.slice(0,i)+mods.reserve.makeReserveCandidate(mods.threat.makeThreatCandidate(mods.combo.makeCombinationCandidate(mods.reuse.makeReuseCandidate(mods.preserve.makeCandidate(strategy.slice(i,j))))))+strategy.slice(j);
const markers=[...bundle.matchAll(/"([^"]+)":function\(require,module,exports\)\{/g)],defs=new Map();
for(let k=0;k<markers.length;k++){const a=markers[k],start=a.index+a[0].length,end=k+1<markers.length?markers[k+1].index-2:bundle.indexOf("}},cache=",start);defs.set(a[1],bundle.slice(start,end));}
const seedRng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function makeEngine(st,seed){const cache=new Map(),localMath=Object.create(Math);localMath.random=seedRng(seed);function req(n){n=n.replace(/^\.\//,"").replace(/\.js$/,"");if(cache.has(n))return cache.get(n).exports;const src=n==="pokeca_ai_strategy"?st:n==="pokeca_reference_effect_runtime"?runtime:n==="pokeca_ai_port"?port:defs.get(n);if(!src)throw Error("module missing: "+n);const m={exports:{}};cache.set(n,m);new Function("require","module","exports","performance","Math",src)(req,m,m.exports,{now:()=>Date.now()},localMath);return m.exports;}
return {S:req("pokeca_ai_strategy"),AI:req("pokeca_ai_port"),X:req("pokeca_reference_effect_runtime"),C:req("pokeca_canonical_controller"),Adapter:req("pokeca_mobile_adapter"),build:req("pokeca_reference_validation_adapter").create,createUIPort:req("pokeca_ui_port").createUIPort};}
const evaluate=new Function(worker.slice(worker.indexOf("const evaluateTeacherBoard="),worker.indexOf("let loadedBuild;"))+"\nreturn evaluateTeacherBoard;")();
const dataset=JSON.parse(fixture),key=JSON.stringify;const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
async function play(spec,resume=null){
const {seed,firstPlayer,candidateSeat}=spec,old=makeEngine(strategy,seed^1234),candidate=makeEngine(merged,seed^1234),decks=dataset.decks.slice(0,2);
const made=old.build({decks},{rng:seedRng(seed),firstPlayer,firstDeck:0});if(!made.ok)throw Error(JSON.stringify(made.errors||made.stage));let game=made.game;const log=[],turns=new Map();let failure=null;
const init=old.createUIPort({getGame:()=>game,setGame:g=>game=g});const loaded=init.loadGame(game);if(!loaded.ok)throw Error(key(loaded));
// Same canonical gate and policy menu; omit UI research-log copies in benchmark.
const portUI={getSnapshot:()=>JSON.parse(key(game)),getView:who=>old.Adapter.view(game,who),dispatch:(who,a)=>old.C.executeCanonicalAction(game,who,a)};
if(resume){
 for(const row of resume.log){
  if(actor(game)!==row.who||game.turnNumber!==row.turn)throw Error("resume actor/turn mismatch at "+row.step);
  const d=await old.AI.chooseAndDispatch(portUI,row.who,raw=>{
   if(!raw.legalActions.some(a=>key(a)===key(row.action)))throw Error("resume menu mismatch at "+row.step);
   return row.action;
  });
  if(!d.ok||d.aiDiagnostic?.truncated)throw Error("resume dispatch failed "+row.step);
  const tk=row.who+":"+row.turn;turns.set(tk,(turns.get(tk)||0)+row.ms);log.push(row);
 }
 if(key(game.players.map(p=>({id:p.id,prizes:p.prizes})))!==key(resume.remainingPrizes))throw Error("resume prize counts mismatch");
}
const started=Date.now();
for(let step=log.length;game.status==="active"&&step<250;step++){
 if(Date.now()-started>18000){failure="local wall clock cap";break;}
 const who=actor(game),E=who===candidateSeat?candidate:old;let row;const turn=game.turnNumber,tk=who+":"+turn;
 try{const d=await old.AI.chooseAndDispatch(portUI,who,raw=>{
  const filtered=raw.legalActions.filter(a=>a.type!=="draw");const input={observation:raw.observation,legalActions:filtered.length?filtered:raw.legalActions};
  const priv=!Object.hasOwn(input.observation,"referenceRngState")&&input.observation.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===who||!p.hand?.length&&!p.strategyDeckProfile));
  if(!priv)throw Error("private zone not stripped");
  const before=key(input),now=Date.now(),deadline=now+Math.min(100,Math.max(0,10000-(turns.get(tk)||0)-raw.menuMs));const expired=()=>Date.now()>=deadline;
  let choice=input.legalActions.find(a=>a.type==="attack_turn")||input.legalActions.find(a=>a.type==="end_turn")||input.legalActions[0],progress=null;const diags=[];
  if(input.legalActions.length>1&&!expired()){const ret=E.S.chooseTeacherProCandidate(input,{expired,evaluate:(s,a)=>{try{return evaluate(s,a).value}catch{return 0}},onProgress:(a,d)=>{if(!expired()){choice=a;progress=d}},onDiagnostic:d=>diags.push(d)});if(!expired())choice=ret;}
  const ms=Date.now()-now+raw.menuMs;turns.set(tk,(turns.get(tk)||0)+ms);
  row={step,turn,who,action:choice,reason:progress?.reason??"fallback",ms,menuCount:input.legalActions.length,menuTypes:[...new Set(input.legalActions.map(a=>a.type))],publicCounts:input.observation.players.map(p=>({id:p.id,deckCount:p.deckCount,handCount:p.handCount,prizes:p.prizes})),privateZonesClear:priv,unchanged:before===key(input),legal:raw.legalActions.some(a=>key(a)===key(choice)),tree:diags.find(d=>d.phase==="tree")??null};
  return choice;
 });
 log.push({...row,dispatch:d.ok,truncated:!!d.aiDiagnostic?.truncated});if(!d.ok||d.aiDiagnostic?.truncated){failure=key(d.errors||d.stage);break;}}catch(e){failure=String(e);break;}
}
if(game.status==="active"&&!failure)failure="action cap";
const totals={actions:log.length,dispatchOK:log.filter(x=>x.dispatch).length,legal:log.filter(x=>x.legal).length,unchanged:log.filter(x=>x.unchanged).length,privateZonesClear:log.filter(x=>x.privateZonesClear).length,candidateActions:log.filter(x=>x.who===candidateSeat).length,controlActions:log.filter(x=>x.who!==candidateSeat).length,candidateTreeCalls:log.filter(x=>x.who===candidateSeat&&x.tree).length,controlTreeCalls:log.filter(x=>x.who!==candidateSeat&&x.tree).length,candidateTreeChoices:log.filter(x=>x.who===candidateSeat&&x.reason==="teacher_tree").length,controlTreeChoices:log.filter(x=>x.who!==candidateSeat&&x.reason==="teacher_tree").length,maxTurnMs:Math.max(0,...turns.values()),over10:[...turns.values()].filter(x=>x>10000).length};
return {spec,status:game.status,winner:game.winner??null,outcome:failure||game.status!=="finished"?"unfinished":game.winner===candidateSeat?"win":game.winner?"loss":"draw",failure,totals,remainingPrizes:game.players.map(p=>({id:p.id,prizes:p.prizes})),log};
}
return {play,decks:dataset.decks.map(d=>({id:d.id,name:d.name,count:d.cards.reduce((s,c)=>s+c.count,0)}))};
}
module.exports={load};
