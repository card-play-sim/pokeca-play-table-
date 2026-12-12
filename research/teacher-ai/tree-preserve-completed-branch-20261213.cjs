'use strict';
// Research-only candidate including previous exhausted-branch fix. Run from root.
const fs=require('node:fs');
function makeCandidate(source){
 const edits=[
 ["while(!node.untried.length&&node.children.length){\n      node=node.children.reduce((best,child)=>{","while(!node.untried.length&&node.children.length){\n      const expandable=pro?node.children.filter(child=>!exhaustedTree(child)):node.children;\n      if(!expandable.length)break;\n      node=expandable.reduce((best,child)=>{"],
 ["  metrics.threshold=bestScore;\n  for(let iteration=","  metrics.threshold=bestScore;\n  function preserve(leaf){\n    if(!pro||!leaf.first||expired())return;\n    recordBest(root,leaf);\n    if(root.best&&root.best.score>bestScore){\n      bestScore=root.best.score;metrics.improvements++;\n      choice=root.best.first;\n      onProgress(choice,{reason:'teacher_tree',score:bestScore,transitions:used,depth:leaf.depth});\n    }\n  }\n  for(let iteration="],
 ["    let leaf=node,bestLeaf=node;\n","    let leaf=node,bestLeaf=node;\n    preserve(node);\n    if(pro&&root.best?.win){metrics.bestScore=root.best.score;return finish(root.best.first,'tree_win');}\n"],
 ["      leaf=child;if(leaf.score>bestLeaf.score)bestLeaf=leaf;\n","      leaf=child;if(leaf.score>bestLeaf.score)bestLeaf=leaf;\n      preserve(leaf);\n      if(pro&&root.best?.win){metrics.bestScore=root.best.score;return finish(root.best.first,'tree_win');}\n"]
 ];
 for(const [old,next] of edits){if(source.split(old).length!==2)throw Error("source mismatch: "+old);source=source.replace(old,next);}
 return source;
}
function verify(source,makeCandidate){
 const p=source.indexOf("function diverseTreeBranches("),q=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 const code=source.slice(p,q);
 const build=x=>new Function("hp","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",x+"\nreturn chooseTreeCandidate;")(x=>x.hp,()=>({}),()=>0,()=>null,()=>100);
 const old=build(code),candidate=build(makeCandidate(code));
 const A={type:"use_ability",tag:"A"}, B={type:"use_ability",tag:"B"}, C={type:"play_supporter",tag:"C"}, pass={type:"end_turn"}, attack={type:"attack_turn",tag:"attack"}, win={type:"attack_turn",tag:"win"};
 const base={turnPlayer:"you",referenceEffectValidation:{},turnNumber:3,players:[{id:"you",active:{hp:100},hand:[]},{id:"ai",active:{hp:100},hand:[]}]};
 function run(fn,opts={}){
  let timeout=false;const seen=[],progress=[];let diag;
  const g={...base,tag:"root",value:0};if(opts.hidden)g.referenceRngState=123;
  const first=opts.committed?C:A,normal=opts.attack?attack:pass,legalActions=[first,normal];
  const input={observation:g,legalActions};const before=JSON.stringify(input);
  const rt={
   previewAIOptions:state=>({moves:opts.win&&state.tag==="A"?[win]:[],next:state.tag===first.tag?[B]:[]}),
   previewAITransition:(state,actor,action)=>{seen.push(state.tag+"->"+action.tag);
    if(state.tag==="root"){if(opts.expireFirst)timeout=true;return {...base,tag:first.tag,value:opts.weak?0.01:0.9};}
    if(state.tag===first.tag&&action===B){if(opts.expireSecond)timeout=true;return {...base,tag:"B",value:2};}return null;},
   previewAIAttack:(state,actor,action)=>({exact:true,win:action===win,damage:action===win?100:20,prizes:action===win?1:0})
  };
  const result=fn(input,normal,rt,{evaluate:opts.standard?null:x=>x.value,maxDepth:2,expired:()=>timeout,onProgress:(a,d)=>progress.push({tag:a.tag,score:d.score,depth:d.depth}),onDiagnostic:x=>diag=x});
  return {choice:result.tag??result.type,seen,progress,diag,unchanged:before===JSON.stringify(input)};
 }
 const before=run(old,{expireSecond:true}),after=run(candidate,{expireSecond:true});
 const cases=[];const check=(name,ok,details)=>{if(!ok)throw Error(name+" "+JSON.stringify(details));cases.push({name,ok});};
 check("old loses completed first candidate",before.choice==="end_turn"&&before.progress.length===0,before);
 check("candidate preserves completed first node",after.choice==="A"&&after.progress.length===1&&after.progress[0].depth===1,after);
 check("unfinished later node not promoted",after.progress.every(x=>x.score<300),after);
 const tests=[
 ["first node itself expires",{expireFirst:true},"end_turn"],
 ["weak completed node below threshold",{expireSecond:true,weak:true},"end_turn"],
 ["committed non-winning preparation guarded",{expireSecond:true,committed:true,attack:true},"attack"],
 ["winning continuation selected before further work",{win:true},"A"],
 ["non-expired stronger second node",{ },"A"],
 ["unredacted input rejected",{hidden:true},"end_turn"]
 ];
 for(const [name,opts,expect] of tests){const t=run(candidate,opts);check(name,t.choice===expect&&t.unchanged,t);if(opts.win)check("winning branch avoids extra rollout",t.seen.length===1,t);}
 const std1=run(old,{standard:true,expireSecond:true}),std2=run(candidate,{standard:true,expireSecond:true});check("standard path unchanged",JSON.stringify(std1.seen)===JSON.stringify(std2.seen)&&std1.choice===std2.choice);
 check("observations unchanged",before.unchanged&&after.unchanged);
 return {scope:"Actual strategy function, deterministic mock transitions and artificial deadline; not canonical engine or speed test",before,after,cases};
}
if(require.main===module)console.log(JSON.stringify(verify(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),makeCandidate),null,2));
module.exports={makeCandidate,verify};
