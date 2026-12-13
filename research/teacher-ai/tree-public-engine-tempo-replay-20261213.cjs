'use strict';
// In-process comparison; load(get, publishedRef, fixtureRef). get(path, ref) resolves source.
async function load(get,base,fixtureRef,replay,mods2){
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

return (async function audit(replay,mods2){
 const {race,reloc,draw,optional,tempo}=mods2;
 const st=reloc.removeRelocatedActiveBonus(merged),old=makeEngine(st,1234),candidate=makeEngine(st,1234),decks=dataset.decks.slice(0,2);
 const {seed,firstPlayer}=replay.fresh;
 const made=old.build({decks},{rng:seedRng(seed),firstPlayer,firstDeck:0});
 if(!made.ok)throw Error(JSON.stringify(made.errors||made.stage));
 let game=made.game;const init=old.createUIPort({getGame:()=>game,setGame:g=>game=g});if(!init.loadGame(game).ok)throw Error("load");
 const portUI={getSnapshot:()=>JSON.parse(key(game)),getView:who=>old.Adapter.view(game,who),dispatch:(who,a)=>old.C.executeCanonicalAction(game,who,a)};
 const rows=[];let replayed=0;
 for(const row of replay.rows){
  if(actor(game)!==row.who||game.turnNumber!==row.turn)throw Error("replay actor mismatch "+row.step);
  const d=await old.AI.chooseAndDispatch(portUI,row.who,raw=>{
   if(!raw.legalActions.some(a=>key(a)===key(row.action)))throw Error("replay legal mismatch "+row.step);
   if([0,10,12,14,19,21,28,30,35,36,41].includes(row.step)){
    const filtered=raw.legalActions.filter(a=>a.type!=="draw");
    const input={observation:raw.observation,legalActions:filtered.length?filtered:raw.legalActions};
    const before=key(input),priv=!Object.hasOwn(input.observation,"referenceRngState")&&input.observation.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===row.who||!p.hand?.length&&!p.strategyDeckProfile));
    if(!priv)throw Error("private leak");
    const run=(E,enable)=>{
     const start=Date.now(),expired=()=>Date.now()-start>=950,diagnostics=[],cache=new WeakMap();
     let calls=0,available=0,nonzero=0,evalMs=0,progress=null;
     const baseEval=race.wrapRaceEvaluator((s,a)=>{try{return evaluate(s,a).value}catch{return 0}},E.X,expired);
     const evalFn=enable?(s,a)=>{const v=baseEval(s,a);if(expired())return v;const t=Date.now();calls++;let r=cache.get(s);if(!r){r=tempo.publicEngineTempo(s,a,E.X,expired);cache.set(s,r);}if(r.available)available++;if(r.score!==0)nonzero++;evalMs+=Date.now()-t;return expired()?v:Math.max(-.95,Math.min(.95,v+r.score));}:baseEval;
     let choice=input.legalActions.find(a=>a.type==="attack_turn")||input.legalActions.find(a=>a.type==="end_turn")||input.legalActions[0];
     const policy=optional.wrapOptionalDrawPolicy(draw.wrapTeacherPolicy(E.S.chooseTeacherProCandidate,E.X),E.X);
     const ret=policy(input,{expired,evaluate:evalFn,onProgress:(a,d)=>{if(!expired()){choice=a;progress=d}},onDiagnostic:d=>diagnostics.push(d)});
     if(!expired())choice=ret;
     return {choice,legal:input.legalActions.some(a=>key(a)===key(choice)),ms:Date.now()-start,expired:expired(),calls,available,nonzero,evalMs,reason:progress?.reason??"fallback",tree:diagnostics.find(d=>d.phase==="tree")??null};
    };
    const a=run(old,false),b=run(candidate,true);
    const rootTempo=tempo.publicEngineTempo(input.observation,row.who,candidate.X);
    rows.push({step:row.step,turn:row.turn,who:row.who,active:input.observation.players.find(p=>p.id===row.who).active?.name,privateClear:priv,unchanged:before===key(input),rootTempo,control:a,candidate:b,changed:key(a.choice)!==key(b.choice)});
   }
   return row.action;
  });
  if(!d.ok||d.aiDiagnostic?.truncated)throw Error("dispatch "+row.step);
  replayed++;
 }
 const sum=k=>rows.reduce((n,x)=>n+x.candidate[k],0);
 return {scope:"Canonical replay of recorded tournament match; both policies same corrected six-tree, draw guards and original race evaluator; candidate adds engine tempo. Eleven sampled decisions, alternatives not dispatched. 950ms policy deadline; no Android/Worker. Not a full win prediction or win-rate test.",replayed,terminal:{status:game.status,winner:game.winner,turn:game.turnNumber},summary:{decisions:rows.length,legal:rows.filter(r=>r.control.legal&&r.candidate.legal).length*2,privateClear:rows.filter(r=>r.privateClear).length,unchanged:rows.filter(r=>r.unchanged).length,changed:rows.filter(r=>r.changed).length,calls:sum("calls"),available:sum("available"),nonzero:sum("nonzero"),expired:rows.filter(r=>r.candidate.expired).length,maxMs:Math.max(...rows.map(r=>r.candidate.ms)),rootAvailable:rows.filter(r=>r.rootTempo.available).length},rows};
})(replay,mods2);
}
module.exports={load};
