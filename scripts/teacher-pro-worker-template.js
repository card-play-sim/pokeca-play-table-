let loadedBuild;
self.onmessage=({data:{requestId,observation,legalActions,build,budgetMs}})=>{
 try{
  const actor=observation.pendingPrizeSelection?.playerId||observation.pendingReferenceChoice?.playerId||observation.turnPlayer;
  if(!/^\d+$/.test(build)||observation.status!=='active'||actor!=='ai'||
     Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>
      p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))){
   throw Error('Invalid AI Pro observation');
  }
  if(!Number.isSafeInteger(requestId)||requestId<1||!Number.isFinite(budgetMs)||budgetMs<=0||budgetMs>950)throw Error('Invalid AI Pro request');
  const started=performance.now(),deadline=started+budgetMs;
  if(!loadedBuild){
   importScripts('./engine.bundle.js?build='+build);
   loadedBuild=build;
  }
  if(build!==loadedBuild)throw Error('AI Pro build changed');
  let best=null;
  const emitDiagnostic=(diagnostic)=>{if(performance.now()<deadline)self.postMessage({requestId,diagnostic});};
  emitDiagnostic({phase:'worker',reason:'ready',elapsedMs:Math.max(0,performance.now()-started),budgetMs});
  const onProgress=(action,receipt)=>{
   if(performance.now()>=deadline||!legalActions.includes(action))return;
   best={action,receipt};
   self.postMessage({requestId,...best});
  };
  const action=Pokeca.chooseTeacherProCandidate({observation,legalActions},{
   expired:()=>performance.now()>=deadline,
   evaluate:(state,id)=>{
    try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}
   },
   onProgress,onDiagnostic:emitDiagnostic
  });
  self.postMessage({requestId,done:true,...(best?.action===action?best:{action,receipt:{reason:'public_tree_choice'}})});
 }catch(error){self.postMessage({requestId,done:true,error:String(error?.message||error)});}
};
