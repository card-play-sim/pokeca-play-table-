'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const trustedEngineSha='669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e';
const actor=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const key=JSON.stringify;
function loadPolicy(root,mode,benchmark=false){
 const source=fs.readFileSync(path.join(root,'ui/engine.bundle.js'),'utf8');
 const worker=mode==='pro'?fs.readFileSync(path.join(root,'ui/teacher-pro-worker.js'),'utf8'):null;
 const digest=require('./decks.cjs').sha;
 if(benchmark)assert.equal(digest(source),trustedEngineSha,'Comparison engine must be the published v259 bundle');
 const markers='window.Pokeca={';
 const exposed="window.Pokeca={verificationRuntime:req('pokeca_reference_effect_runtime'),";
 if(benchmark)assert.equal(source.split(markers).length,2,'Unknown engine export boundary');
 const context={window:{},performance,setTimeout};
 let seed=0;
 const localMath=Object.create(Math);
 localMath.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 if(!benchmark)context.Math=localMath;
 vm.runInNewContext(benchmark?source.replace(markers,exposed):source,context,{timeout:15000});
 const E=context.window.Pokeca;
 const standard=E.chooseTacticalCandidate,pro=E.chooseTeacherProCandidate;
 let evaluate;
 if(worker){
  // Extract the released Worker's evaluator without running its message loop.
  const start=worker.indexOf('const evaluateTeacherBoard=');
  const end=worker.indexOf('let loadedBuild;',start);
  assert(start>=0&&end>start,'Candidate needs the v259 Pro policy/evaluator interface');
  evaluate=vm.runInNewContext(worker.slice(start,end)+'\nevaluateTeacherBoard',{}, {timeout:5000});
  assert.equal(typeof pro,'function','Missing Pro policy entry point');
 }else assert.equal(typeof standard,'function','Missing standard policy entry point');
 if(benchmark)return {engine:E,runtime:E.verificationRuntime};
 function choose(input,{budgetMs=950,decisionSeed=0,trace=true,ignoreDeadline=false}={}){
  const currentActor=actor(input.observation);
  assert(!Object.hasOwn(input.observation,'referenceRngState')&&input.observation.players.every(p=>
   !p.deck?.length&&!p.prizeCards?.length&&(p.id===currentActor||!p.hand?.length&&!p.strategyDeckProfile)),
   'Private observation at policy boundary');
  seed=decisionSeed>>>0;
  const q=structuredClone({observation:input.observation,legalActions:input.legalActions});
  const choices=new Map(input.legalActions.map(a=>[key(a),a]));
  if(!worker){
   const action=choices.get(key(standard(q)));
   assert(action,'Standard proposed an action outside the legal menu');
   return {action,reason:'standard_tactical',alternatives:[]};
  }
  const deadline=performance.now()+budgetMs;
  const expired=()=>!ignoreDeadline&&performance.now()>=deadline;
  let action=q.legalActions.find(a=>a.type==='attack_turn')||q.legalActions.find(a=>a.type==='end_turn')||q.legalActions[0];
  let receipt={reason:'safe_legal_action'};
  const branches=new Map();
  if(q.legalActions.length>1&&!expired()){
   const chosen=pro(q,{expired,evaluate:(state,id)=>{try{return evaluate(state,id).value;}catch{return 0;}},
    onProgress(candidate,evidence){if(!expired()&&choices.has(key(candidate))){action=candidate;receipt=evidence;}},
    onEvaluate:trace?((candidate,score,state,depth)=>{
     const k=key(candidate),prior=branches.get(k);
     if(!prior||score>prior.score)branches.set(k,{candidate,score,depth,
      projectedField:state.players.map(p=>({id:p.id,active:p.active,bench:p.bench,prizes:p.prizes}))});
    }):null});
   if(!expired()){
    assert(choices.has(key(chosen)),'Pro proposed an action outside the legal menu');
    if(!Object.is(action,chosen))receipt={reason:'public_tree_choice'};
    action=chosen;
   }
  }
  const legal=choices.get(key(action));
  assert(legal,'Pro fallback left the legal menu');
  return {action:legal,...receipt,alternatives:[...branches.values()]};
 }
 return {choose,project:(game,who)=>E.getAIPolicyOptions(game,who),sha256:digest(source),workerSha256:worker?digest(worker):null,mode};
}
module.exports={loadPolicy,actor,trustedEngineSha};
