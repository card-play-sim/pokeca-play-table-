'use strict';
const fs=require('node:fs');
const {makeCandidate}=require('./tree-preserve-completed-branch-20261213.cjs');
function makeReuseCandidate(source){
 const edits=[
 ["  const opts={evaluateKnockout:true,publicEnergyMove:true};\n  const direct=",`  const opts={evaluateKnockout:true,publicEnergyMove:true};
  // Per decision, same immutable observation, same full action; no hidden data
  // and no reuse across turns. Complete history remains part of the state.
  const predictionCache=new WeakMap(),exchangeCache=new WeakMap();
  function memo(cache,state,action,compute){
    if(!pro||expired())return compute();
    let entries=cache.get(state);
    if(!entries){entries=new Map();cache.set(state,entries);}
    const key=JSON.stringify(action);
    if(entries.has(key)){metrics.reuseHits=(metrics.reuseHits||0)+1;return entries.get(key);}
    const result=compute();
    if(!expired())entries.set(key,result);
    return result;
  }
  const predict=(state,action)=>memo(predictionCache,state,action,()=>runtime.previewAIAttack(state,actor,action,opts));
  const exchange=(state,action,hit)=>memo(exchangeCache,state,action,()=>publicExchange(state,actor,hit,runtime,{probes:6,terminalThreats:true}));
  const direct=`],
 ["const hit=runtime.previewAIAttack(g,actor,action,opts);","const hit=predict(g,action);"],
 ["normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,opts):null","normal.type==='attack_turn'?predict(g,normal):null"],
 ["original?publicExchange(g,actor,original,runtime,{probes:6,terminalThreats:true}):0","original?exchange(g,normal,original):0"],
 ["const hit=runtime.previewAIAttack(state,actor,move,opts);","const hit=predict(state,move);"],
 ["publicExchange(state,actor,hit,runtime,{probes:6,terminalThreats:true})+board","exchange(state,move,hit)+board"]
 ];
 for(const [old,next] of edits){if(source.split(old).length!==2)throw Error("source mismatch "+old);source=source.replace(old,next);}
 return source;
}
function verifyReuse(source,prev,patch){
 const p=source.indexOf("function diverseTreeBranches("),q=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 const tree=prev(source.slice(p,q));
 function run(src,options={}){
  let predictions=0,exchanges=0,timeout=false,diag;
  const attacks=[{type:"attack_turn",attackIndex:0,selections:{target:["p1"]}},{type:"attack_turn",attackIndex:0,selections:{target:["p2"]}}];
  const prepare={type:"attach_energy",cardIndex:0,target:"active"},end={type:"end_turn"};
  const base={referenceEffectValidation:{},turnPlayer:"you",turnNumber:3,history:[],value:0,players:[{id:"you",active:{hp:100},hand:[{energyType:"超"}]},{id:"ai",active:{hp:100},hand:[]}]};
  if(options.hidden)base.referenceRngState=4;
  const before=JSON.stringify(base),details=[];
  const runtime={
   previewAIAttack:(state,actor,action)=>{predictions++;details.push({history:state.history.length,target:action.selections.target[0]});if(options.expire&&predictions===1)timeout=true;const damage=(action.selections.target[0]==="p1"?30:20)+state.history.length*10;return {exact:true,damage,prizes:0,win:!!options.win&&action===attacks[0]};},
   previewAIOptions:state=>({moves:attacks,next:[]}),
   previewAITransition:(state,actor,action)=>({...state,history:[{type:"attach_energy"}],value:0.7})
  };
  const fn=new Function("hp","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",src+"\nreturn chooseTreeCandidate;")(x=>x.hp,()=>({}),()=>0,()=>null,(s,a,hit)=>{exchanges++;return hit.damage;});
  const normal=options.normalCopy?JSON.parse(JSON.stringify(attacks[0])):attacks[0];
  const result=fn({observation:base,legalActions:[...attacks,...(options.prepare?[prepare]:[]),end]},normal,runtime,{evaluate:options.standard?null:s=>s.value,expired:()=>timeout,maxDepth:2,onDiagnostic:d=>diag=d});
  return {choice:JSON.stringify(result),predictions,exchanges,details,diag,unchanged:before===JSON.stringify(base)};
 }
 const next=patch(tree),before=run(tree,{prepare:true}),after=run(next,{prepare:true});
 const cases=[];function check(name,ok,details){if(!ok)throw Error(name+" "+JSON.stringify(details));cases.push({name,ok:true});}
 check("fewer attack previews",after.predictions<before.predictions,{before,after});
 check("fewer reply evaluations",after.exchanges<before.exchanges,{before,after});
 check("same selected action",before.choice===after.choice);
 check("same best score",before.diag.bestScore===after.diag.bestScore);
 check("target selections isolated",after.details.some(d=>d.target==="p1")&&after.details.some(d=>d.target==="p2"));
 check("changed history and attachment get fresh predictions",after.details.filter(d=>d.history===1).length===2,after);
 check("original observation unchanged",before.unchanged&&after.unchanged);
 const copy=run(next,{normalCopy:true});check("equivalent action object reused",copy.predictions===2,copy);
 const std0=run(tree,{standard:true}),std1=run(next,{standard:true});check("standard untouched",std0.choice===std1.choice&&std0.predictions===std1.predictions&&std0.exchanges===std1.exchanges);
 const time0=run(tree,{expire:true}),time1=run(next,{expire:true});check("deadline behavior unchanged",time0.choice===time1.choice&&time0.predictions===time1.predictions);
 const h=run(next,{hidden:true});check("rejects unredacted input",h.predictions===0);
 const w=run(next,{win:true});check("direct win still first",w.diag.reason==="direct_win"&&w.predictions===1);
 const fresh=run(next,{prepare:true});check("no cache across decisions",fresh.predictions===after.predictions&&fresh.exchanges===after.exchanges);
 return {scope:"Real tree source, deterministic mocks, identity-scoped cache. Does not merge distinct state objects or prove real speed.",before,after,cases};
}
if(require.main===module)console.log(JSON.stringify(verifyReuse(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),makeCandidate,makeReuseCandidate),null,2));
module.exports={makeReuseCandidate,verifyReuse};
