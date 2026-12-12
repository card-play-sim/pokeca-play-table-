'use strict';
const fs=require('node:fs');
const {makeCandidate}=require('./tree-preserve-completed-branch-20261213.cjs');
const {makeReuseCandidate}=require('./tree-reuse-public-prediction-20261213.cjs');
function makeCombinationCandidate(source){
 const edits=[
 ["  const exhaustedTree=node=>",`  // Within the bounded menu, try a previously unseen action category before
  // another variant. Each node retains the exact action and legal preview.
  const triedTypes=new WeakMap();
  function takeIndex(node){
    if(!pro)return Math.floor(random()*Math.min(3,node.untried.length));
    let tried=triedTypes.get(node);
    if(!tried){tried=new Set();triedTypes.set(node,tried);}
    let index=node.untried.findIndex(a=>!tried.has(a.type));
    if(index<0)index=Math.floor(random()*Math.min(3,node.untried.length));
    tried.add(node.untried[index].type);
    return index;
  }
  const exhaustedTree=node=>`],
 ["const index=Math.floor(random()*Math.min(3,node.untried.length));","const index=takeIndex(node);"],
 ["      const choices=leaf.untried.slice(0,3);\n      const offset=Math.floor(random()*choices.length);\n      let child=null;\n      for(let i=0;i<choices.length&&!child&&used<nodeBudget;i++)child=advance(leaf,choices[(offset+i)%choices.length]);",`      let child=null;
      if(pro){
        // Retain sampled continuations, rather than repeatedly sampling them.
        for(let i=0;i<3&&!child&&leaf.untried.length&&used<nodeBudget&&!expired();i++){
          const action=leaf.untried.splice(takeIndex(leaf),1)[0];
          child=advance(leaf,action);
          if(child)leaf.children.push(child);
        }
      }else{
        const choices=leaf.untried.slice(0,3);
        const offset=Math.floor(random()*choices.length);
        for(let i=0;i<choices.length&&!child&&used<nodeBudget;i++)child=advance(leaf,choices[(offset+i)%choices.length]);
      }`]
 ];
 for(const [old,next] of edits){if(source.split(old).length!==2)throw Error("source mismatch "+old);source=source.replace(old,next);}return source;
}
function verifyCombinations(source,prev,reuse,patch){
 const start=source.indexOf("function diverseTreeBranches("),end=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 const src=reuse(prev(source.slice(start,end))),fixed=patch(src);
 function run(code,config={}){
  const sequence=config.sequence||["play_stadium","use_stadium","evolve"];
  const A={type:sequence[0],tag:"first"},B={type:sequence[1],tag:"second"},C={type:sequence[2],tag:"third"},pass={type:"end_turn",tag:"pass"},atk={type:"attack_turn",tag:"attack"};
  const more=Array.from({length:4},(_,i)=>({type:config.sameType?B.type:"use_ability",tag:"d"+i}));
  const b={referenceEffectValidation:{},turnPlayer:"you",turnNumber:config.turn||3,history:[],value:0,players:[{id:"you",active:{hp:100},hand:[{energyType:"悪"}]},{id:"ai",active:{hp:100},hand:[]}]};
  if(config.hidden)b.referenceRngState=123;
  const state=(tag,value)=>({...b,tag,value,history:[{tag}]});const g=state("root",0);
  const before=JSON.stringify(g),seen=[],progress=[];let diag,expired=false;
  const opts=st=>st.tag==="first"?[...more,B]:st.tag==="second"?[C]:[];
  const rt={previewAIOptions:st=>({moves:config.win&&st.tag==="third"?[atk]:[],next:opts(st)}),
    previewAITransition:(st,actor,a)=>{seen.push(st.tag+"->"+a.tag);if(config.expireAt===a.tag)expired=true;if(a===A)return state("first",-0.2);if(a===B)return config.blocked?null:state("second",-0.1);if(a===C)return state("third",config.weak?0:2);return config.reject?null:state(a.tag,0);},
    previewAIAttack:(st,actor,a)=>({exact:true,damage:st.tag==="third"?100:20,win:st.tag==="third",prizes:st.tag==="third"?1:0})};
  const fn=new Function("hp","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",code+"\nreturn chooseTreeCandidate;")(x=>x.hp,()=>({}),()=>0,()=>null,()=>100);
  const normal=config.attack?atk:pass;
  const input={observation:g,legalActions:[A,normal]};
  const res=fn(input,normal,rt,{evaluate:config.standard?null:x=>x.value,iterations:config.iterations||4,nodeBudget:config.budget||48,maxDepth:3,expired:()=>expired,onProgress:(a,d)=>progress.push(d),onDiagnostic:d=>diag=d});
  return {choice:res.tag,seen,progress,diag,unchanged:before===JSON.stringify(g)};
 }
 const cases=[];const check=(name,ok,details)=>{if(!ok)throw Error(name+" "+JSON.stringify(details));cases.push({name,ok:true});};
 const before=run(src),after=run(fixed);
 check("three-card route discovered",after.choice==="first"&&after.seen.includes("second->third"),after);
 const batch=[];
 for(const sequence of [["play_stadium","use_stadium","evolve"],["attach_energy","use_ability","retreat"],["bench_basic","evolve","attach_energy"]]){
   // For the second sequence, distractions use abilities too; report separately.
   let oldWins=0,newWins=0,regressions=0,improvements=0;
   for(let turn=3;turn<103;turn++){const a=run(src,{sequence,turn}),b=run(fixed,{sequence,turn});const x=a.choice==="first",y=b.choice==="first";oldWins+=+x;newWins+=+y;regressions+=+(x&&!y);improvements+=+(!x&&y);}
   batch.push({sequence,oldWins,newWins,regressions,improvements,count:100});
 }
 check("stadium route improved across turns",batch[0].newWins>batch[0].oldWins,batch);
 check("bench evolution route improved",batch[2].newWins>batch[2].oldWins,batch);
 const same=[];for(let turn=3;turn<103;turn++){const a=run(src,{turn,sameType:true,iterations:6}),b=run(fixed,{turn,sameType:true,iterations:6});same.push([a.choice,b.choice]);}
 check("same-type routes still reachable",same.every(x=>x[1]==="first"),same);
 const tests=[
 ["blocked action not assumed",{blocked:true},"pass"],
 ["weak combination rejected",{weak:true},"pass"],
 ["deadline during continuation",{expireAt:"third"},"pass"],
 ["budget cannot be exceeded",{budget:2},"pass"],
 ["hidden input rejected",{hidden:true},"pass"],
 ["terminal attack after combination",{win:true},"first"],
 ["committed route cannot displace attack without win",{sequence:["play_supporter","use_stadium","evolve"],attack:true},"attack"]
 ];
 for(const [name,opts,expected] of tests){const t=run(fixed,opts);check(name,t.choice===expected&&t.unchanged,t);if(opts.budget)check("transition budget bound",t.diag.attempted<=opts.budget,t);if(opts.win)check("win exits immediately",t.diag.reason==="tree_win",t);}
 const std1=run(src,{standard:true,sequence:["bench_basic","evolve","attach_energy"]}),std2=run(fixed,{standard:true,sequence:["bench_basic","evolve","attach_energy"]});check("standard path unchanged",std1.choice===std2.choice&&JSON.stringify(std1.seen)===JSON.stringify(std2.seen));
 check("observations unchanged",before.unchanged&&after.unchanged);
 return {scope:"Actual tree function with mocked legal transitions and scores; not actual card effects, win rates or timing. Turn variations are deterministic test inputs.",before,after,batch,sameType:{count:same.length,oldFound:same.filter(x=>x[0]==="first").length,newFound:same.filter(x=>x[1]==="first").length},cases};
}
if(require.main===module)console.log(JSON.stringify(verifyCombinations(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),makeCandidate,makeReuseCandidate,makeCombinationCandidate),null,2));
module.exports={makeCombinationCandidate,verifyCombinations};
