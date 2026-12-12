'use strict';
// Research-only source transformer; input source refs must match the report.
function buildCandidate({bundle,strategy,runtime,privacyRuntime,patch,mobile}){
 const one=(s,a,b)=>{if(s.split(a).length!==2)throw Error("not unique: "+a.slice(0,100));return s.replace(a,b);};
 const lines=patch.split("\n"),start=lines.findIndex(l=>l.startsWith("+// Resolve public terminal outcomes")),end=lines.findIndex((l,i)=>i>start&&l.startsWith(" function previewAITransition"));
 if(start<0||end<0)throw Error("missing existing preview");
 const preview=lines.slice(start,end).filter(l=>l.startsWith("+")).map(l=>l.slice(1)).join("\n");
 let rt=one(privacyRuntime,"function previewAITransition(",preview+"\nfunction previewAITransition(");
 rt=one(rt,"module.exports={previewAICounterTransferMoves","module.exports={previewAITerminal,previewAICounterTransferMoves");
 const guard=`const terminalCache=new WeakMap();
function terminalOutcome(state,actor,action,runtime){
 if(!state?.referenceEffectValidation||!actor)return 'unknown';
 let cached=terminalCache.get(state);if(!cached){cached=new Map();terminalCache.set(state,cached);}
 const key=actor+':'+JSON.stringify(action);
 if(!cached.has(key)){
  let result;try{result=runtime.previewAITerminal(state,actor,action);}catch(_){}
  cached.set(key,['win','loss','draw'].includes(result)?result:'unknown');
 }
 return cached.get(key);
}
function terminalGate(observation,legalActions,runtime=require('./pokeca_reference_effect_runtime')){
 const actor=observation?.pendingPrizeSelection?.playerId||observation?.pendingReferenceChoice?.playerId||observation?.turnPlayer;
 const rows=legalActions.map(action=>({action,outcome:terminalOutcome(observation,actor,action,runtime)}));
 const wins=rows.filter(r=>r.outcome==='win'),alternatives=rows.filter(r=>r.outcome!=='loss');
 return {rows,win:wins[0]?.action||null,actions:(wins.length?wins:alternatives.length?alternatives:rows).map(r=>r.action)};
}
function terminalFallback(gate){
 return gate.win||gate.actions.find(a=>a.type==='attack_turn')||gate.actions.find(a=>a.type==='end_turn')||gate.actions[0];
}
`;
 let st=one(strategy,"function chooseTacticalCandidate(input) {",guard+"\nfunction chooseTacticalCandidate(input) {\n  const gate=terminalGate(input.observation,input.legalActions);\n  if(gate.win)return gate.win;\n  if(gate.actions.length===1)return gate.actions[0];\n  input={...input,legalActions:gate.actions};");
 st=one(st,"  input=conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime);","  const gate=terminalGate(input.observation,input.legalActions,runtime);\n  if(gate.win){onProgress(gate.win,{reason:'canonical_terminal_win',transitions:0,depth:0});return gate.win;}\n  if(expired())return terminalFallback(gate);\n  input=conserveSearchBench(avoidLastPokemonSelfKO({...input,legalActions:gate.actions},runtime),runtime);");
 const i=st.indexOf("function chooseTreeCandidate("),j=st.indexOf("\nfunction ",i+10),original=st.slice(i,j);let tree=original;
 tree=one(tree,"    const hit=runtime.previewAIAttack(g,actor,action,opts);\n    if(hit.exact&&hit.win===true){","    const outcome=terminalOutcome(g,actor,action,runtime);\n    if(outcome==='loss')continue;\n    const hit=runtime.previewAIAttack(g,actor,action,opts);\n    if(outcome==='win'){");
 tree=one(tree,"    const ranked=option.next.filter(a=>{if(!allowed.has(a.type)||a.referenceTrainerCoinStart)return false;","    const ranked=option.next.filter(a=>{if(!allowed.has(a.type)||a.referenceTrainerCoinStart||terminalOutcome(state,actor,a,runtime)==='loss')return false;");
 tree=one(tree,"      const hit=runtime.previewAIAttack(state,actor,move,opts);\n      if(!hit.exact","      const outcome=terminalOutcome(state,actor,move,runtime);\n      if(outcome==='loss')continue;\n      if(outcome==='win'){score=10000-cost;proved=true;win=true;break;}\n      const hit=runtime.previewAIAttack(state,actor,move,opts);\n      if(!hit.exact");
 tree=one(tree,"      const value=(hit.win?10000:publicExchange(state,actor,hit,runtime,{probes:6,terminalThreats:true})+board)-cost;\n      if(value>score){\n        score=value;proved=Boolean(hit.win||hit.damage>=hp(rival.active)&&hit.prizes>0);win=Boolean(hit.win);\n      }","      const value=publicExchange(state,actor,hit,runtime,{probes:6,terminalThreats:true})+board-cost;\n      if(value>score){score=value;proved=Boolean(hit.damage>=hp(rival.active)&&hit.prizes>0);}");
 tree=one(tree,"    const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});","    const outcome=terminalOutcome(parent.state,actor,action,runtime);\n    if(outcome==='loss'){if(pro)cached.set(key,null);return null;}\n    if(outcome==='win'){\n      const child={state:parent.state,first:parent.first||action,depth:parent.depth+1,cost:parent.cost+8,score:10000-parent.cost-8,proved:true,win:true,committed:parent.committed,untried:[],children:[],visits:0,sum:0,best:null};\n      if(pro)cached.set(key,child);return child;\n    }\n    const state=runtime.previewAITransition(parent.state,actor,action,{tactical:true});");
 tree=one(tree,"if(leaf.first&&(!node.best||leaf.score>node.best.score))","if(leaf.first&&(!node.best||leaf.win&&!node.best.win||leaf.win===node.best.win&&leaf.score>node.best.score))");
 tree=one(tree,"leaf=child;if(leaf.score>bestLeaf.score)bestLeaf=leaf;","leaf=child;if(leaf.win&&!bestLeaf.win||leaf.win===bestLeaf.win&&leaf.score>bestLeaf.score)bestLeaf=leaf;");
 tree=one(tree,"    if(pro&&root.best&&root.best.score>bestScore){","    if(pro&&root.best&&(root.best.win||root.best.score>bestScore)){");
 st=one(st,original,tree);
 st=one(st,"module.exports = { chooseTeacherProCandidate,","module.exports = { terminalGate,terminalFallback,chooseTeacherProCandidate,");
 let candidate=one(bundle,runtime.trimEnd(),rt.trimEnd());
 candidate=one(candidate,strategy.trimEnd(),st.trimEnd());
 candidate=one(candidate,"window.Pokeca={","window.Pokeca={verificationRuntime:req('pokeca_reference_effect_runtime'),terminalGate:req('pokeca_ai_strategy').terminalGate,terminalFallback:req('pokeca_ai_strategy').terminalFallback,");
 let ui=one(mobile,"    let action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];","    const gate=Pokeca.terminalGate(observation,candidates);\n    candidates=gate.actions;\n    let action=Pokeca.terminalFallback(gate);");
 ui=one(ui,"    if(performance.now()<deadline&&candidates.length>1){","    if(!gate.win&&performance.now()<deadline&&candidates.length>1){");
 return {bundle:candidate,strategy:st,runtime:rt,mobile:ui};
}
module.exports={buildCandidate};
