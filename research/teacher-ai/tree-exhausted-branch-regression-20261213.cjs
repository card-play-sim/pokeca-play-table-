'use strict';
// In-memory candidate only; no engine or release modifications.
// Run from repo root: node research/teacher-ai/tree-exhausted-branch-regression-20261213.cjs
const fs=require('node:fs');
function verify(source){
 const p=source.indexOf("function diverseTreeBranches("),q=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 if(p<0||q<0)throw Error("tree source missing");
 const code=source.slice(p,q);
 const old="while(!node.untried.length&&node.children.length){\n      node=node.children.reduce((best,child)=>{";
 const revised="while(!node.untried.length&&node.children.length){\n      const expandable=pro?node.children.filter(child=>!exhaustedTree(child)):node.children;\n      if(!expandable.length)break;\n      node=expandable.reduce((best,child)=>{";
 if(code.split(old).length!==2)throw Error("source mismatch");
 const build=x=>new Function("hp","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",x+"\nreturn chooseTreeCandidate;")(x=>x.hp,()=>({}),()=>0,()=>null,()=>0);
 const A={type:"use_ability",tag:"A"},B={type:"use_ability",tag:"B"},pass={type:"end_turn"},attack={type:"attack_turn",tag:"win"};
 const choices=Array.from({length:5},(_,i)=>({type:"use_ability",tag:"B"+(i+1)}));
 const base={turnPlayer:"you",referenceEffectValidation:{},turnNumber:3,players:[{id:"you",active:{hp:100},hand:[]},{id:"ai",active:{hp:100},hand:[]}]};
 function run(fn,mode,opts={}){
  const seen=[];const st=(tag,value)=>({...base,tag,value});const g=st("root",0);
  if(opts.hidden)g.referenceRngState=123;
  const legalActions=opts.direct?[A,B,pass,attack]:opts.empty?[pass]:[A,B,pass];
  const input={observation:g,legalActions}; const before=JSON.stringify(input);
  const rt={previewAIOptions:state=>({moves:[],next:state.tag==="B"?choices:[]}),previewAITransition:(state,actor,action)=>{seen.push(state.tag+"->"+action.tag);if(state.tag==="root"&&action===A)return st("A",0.8);if(state.tag==="root"&&action===B)return st("B",-0.8);if(state.tag==="B")return st(action.tag,action.tag==="B5"?1.5:-0.8);return null;},previewAIAttack:()=>({exact:true,win:true,damage:100,prizes:1})};
  let diag;const result=fn(input,pass,rt,{evaluate:opts.standard?null:x=>x.value,maxDepth:2,expired:()=>!!opts.expired,onDiagnostic:x=>diag=x});
  return {mode,choice:result.tag??result.type,seen,diag,unchanged:before===JSON.stringify(input)};
 }
 const original=build(code),candidate=build(code.replace(old,revised));
 const baseline=run(original,"old"),fixed=run(candidate,"new");
 const cases=[];
 const check=(name,ok)=>{if(!ok)throw Error(name);cases.push({name,ok})};
 check("old missed B5",baseline.choice==="A"&&!baseline.seen.includes("B->B5"));
 check("new reaches B5",fixed.choice==="B"&&fixed.seen.includes("B->B5"));
 check("new uses fewer iterations",fixed.diag.completedIterations<baseline.diag.completedIterations);
 check("new obeys node budget",fixed.diag.attempted<=48);
 check("input unchanged",baseline.unchanged&&fixed.unchanged);
 for(const [name,opts,expected] of [["deadline",{expired:true},"end_turn"],["hidden input",{hidden:true},"end_turn"],["no preparation",{empty:true},"end_turn"],["direct terminal win",{direct:true},"win"]]){
  const test=run(candidate,name,opts);check(name,test.choice===expected&&test.seen.length===0&&test.unchanged);
 }
 const stdA=run(original,"old standard",{standard:true}),stdB=run(candidate,"new standard",{standard:true});
 check("standard unaffected",stdA.choice===stdB.choice&&JSON.stringify(stdA.seen)===JSON.stringify(stdB.seen));
 return {scope:"Actual tree function extracted from branch source; mocked transitions and evaluator, NOT canonical-engine or strength validation",baseline,fixed,cases};
}
console.log(JSON.stringify(verify(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8')),null,2));
