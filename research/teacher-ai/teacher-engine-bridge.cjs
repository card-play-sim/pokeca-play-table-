'use strict';
// Separate offline teacher experiment. Never imports or edits a live policy.
// Canonical engine operations follow the existing collect-standard-learning.cjs
// and verify-standard-counterfactual.cjs contracts. Chance is sampled, NOT solved.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {createTeacherResearch}=require('./teacher-integrated.cjs');
const copy=x=>JSON.parse(JSON.stringify(x));
const key=x=>JSON.stringify(x);
const actor=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function rngOf(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function checkPublic(q,who){
 assert(q?.observation&&Array.isArray(q.legalActions)&&q.legalActions.length&&!q.truncated,'incomplete legal menu');
 const g=q.observation;
 assert(!Object.hasOwn(g,'referenceRngState')&&g.players?.length===2&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==who&&p.hand?.length),'private policy observation');
 assert(new Set(q.legalActions.map(key)).size===q.legalActions.length,'duplicate legal actions');
}
function createEngineBridge(bundle,{expectedSha256,teacherId='ai'}={}){
 assert(typeof bundle==='string'&&/^[a-f0-9]{64}$/.test(expectedSha256||'')&&hash(bundle)===expectedSha256,'bundle SHA mismatch');
 assert(['ai','you'].includes(teacherId),'invalid teacher ID');
 let random=()=>{throw Error('randomness outside transition');};
 const math=Object.create(Math);math.random=()=>random();
 const ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(bundle,ctx,{timeout:15000});
 const e=ctx.window.Pokeca;
 for(const k of ['createUIPort','getAIPolicyOptions','chooseAndDispatch'])assert(typeof e?.[k]==='function','missing engine method '+k);
 let busy=false;
 function terminal(s){
  assert(['active','finished'].includes(s.status),'unsupported game status');
  if(s.status==='active')return null;
  assert(['ai','you',null].includes(s.winner??null),'unknown winner');
  return s.winner===teacherId?1:s.winner==null?0:-1;
 }
 function actions(s){assert(terminal(s)===null,'terminal menu');const who=actor(s);assert(['ai','you'].includes(who),'unknown actor');const q=e.getAIPolicyOptions(copy(s),who);checkPublic(q,who);return copy(q.legalActions);}
 async function transition(s,a,seed){
  assert(!busy,'concurrent transition forbidden');assert(Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff,'invalid seed');
  assert(actions(s).some(x=>key(x)===key(a)),'illegal requested action');
  busy=true;
  try{
   let game=copy(s);if(game.referenceEffectValidation)game.referenceRngState=seed>>>0;
   random=rngOf(seed);
   const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
   assert(port.loadGame(game).ok,'checkpoint rejected');random=rngOf(seed);
   const who=actor(game);assert(who===actor(s),'load changed actor');
   let called=0;
   const result=await e.chooseAndDispatch(port,who,q=>{
    called++;assert.equal(called,1,'unexpected repeated policy request');checkPublic(q,who);
    const legal=q.legalActions.find(x=>key(x)===key(a));assert(legal,'action no longer legal');return legal;
   });
   assert(called===1&&result.ok&&!result.aiDiagnostic?.truncated,'canonical dispatch rejected or truncated');
   const next=copy(port.getSnapshot());terminal(next);return next;
  }finally{random=()=>{throw Error('randomness outside transition');};busy=false;}
 }
 return {teacherId,bundleSha256:expectedSha256,terminal,actor,actions,transition};
}
// Sampled minimax: use identical seed schedule for every branch at a given ply.
// Not exact expectiminimax, not MCTS, not a verified preference label.
async function analyzeEngineTeacher({bridge,root,decks,resolveRecord,depth=2,maxNodes=128,seeds=[17,29,43,71],prune=true,memoize=true,reuseTransitions=false,avoidSampledForcedLoss=false,maxSafetyTradeoff=2,horizonMode='actions',maxActionsPerPath=16}){
 assert(['actions','turns'].includes(horizonMode),'invalid horizon mode');
 assert(Number.isInteger(maxActionsPerPath)&&maxActionsPerPath>=1&&maxActionsPerPath<=64,'invalid path action limit');
 const turnMode=horizonMode==='turns';
 const turnOf=s=>{assert(Number.isSafeInteger(s.turnNumber)&&s.turnNumber>=1,'missing or invalid turn number');return s.turnNumber;};
 if(turnMode)turnOf(root);
 assert(typeof prune==='boolean'&&typeof memoize==='boolean'&&typeof reuseTransitions==='boolean'&&typeof avoidSampledForcedLoss==='boolean','invalid search option');
 assert(Number.isFinite(maxSafetyTradeoff)&&maxSafetyTradeoff>=0&&maxSafetyTradeoff<=2,'invalid safety tradeoff');
 assert(Number.isInteger(depth)&&depth>=1&&depth<=8,'invalid depth');
 assert(Number.isInteger(maxNodes)&&maxNodes>=1&&maxNodes<=10000,'invalid budget');
 assert(Array.isArray(seeds)&&seeds.length>=2&&seeds.length<=16&&new Set(seeds).size===seeds.length&&seeds.every(s=>Number.isInteger(s)&&s>=0&&s<=0xffffffff),'invalid sample seeds');
 assert(bridge.terminal(root)===null&&bridge.actor(root)===bridge.teacherId,'teacher decision required');
 const evalr=createTeacherResearch({teacherId:bridge.teacherId,decks,resolveRecord,adapter:{terminal:bridge.terminal,actor:bridge.actor,actions:bridge.actions,outcomes:()=>{throw Error('async bridge only');}}});
 let nodes=0,cutoffs=0,pathLimitedLeaves=0,transitions=0,prunedSamples=0,prunedBranches=0,cacheHits=0,transitionCacheHits=0;const cache=new Map(),transitionCache=new Map();const exhausted=Symbol('budget');
 // Iterative deepening: only publish a complete, equal-depth root comparison.
 // A partial deeper layer must never change the selected action.
 let results=[],terminalEvidence=[],riskEvidence=[],depthReached=0,layerDepth=1,budgetLimited=false;
 const legal=bridge.actions(root),rootCount=legal.length;
 const seedAt=(seed,ply)=> (seed+Math.imul(ply,2654435761))>>>0;
 // Every terminal or heuristic value is bounded by [-1,1]. At a decision
 // node, a partially sampled action can be discarded only when even its
 // optimistic bound cannot beat a fully evaluated incumbent. Root scores
 // are always complete, and chance samples retain equal weight.
 async function branch(s,a,d,incumbent=null,maximizing=true,ply=0){
  let sum=0,lower=0,upper=0,riskLower=1,riskUpper=1,safeSum=0,safeComplete=true;
  for(let i=0;i<seeds.length;i++){
   const seed=seedAt(seeds[i],ply);
   // Experimental deterministic-transition reuse across depth layers. The
   // full private snapshot, exact action and actual seed form the key. No
   // cached evaluation is reused at a different depth. Opt-in only until
   // deterministic execution has been verified on the actual engine.
   const transitionKey=reuseTransitions?key([s,a,seed]):null;
   let next;
   if(reuseTransitions&&transitionCache.has(transitionKey)){
    transitionCacheHits++;next=copy(transitionCache.get(transitionKey));
   }else{
    if(transitions>=maxNodes)throw exhausted;
    next=await bridge.transition(s,a,seed);transitions++;
    if(reuseTransitions)transitionCache.set(transitionKey,copy(next));
   }
   // Turn horizons count canonical turn-number changes, not individual
   // preparations or pending effect choices. Never infer a turn from actor
   // changes alone. The per-path action cap prevents unbounded same-turn loops.
   let nextDepth=d-1;
   if(turnMode){
    const elapsed=turnOf(next)-turnOf(s);
    assert(elapsed===0||elapsed===1,'unexpected turn transition');
    nextDepth=d-elapsed;
   }
   const evidence=await visit(next,nextDepth,ply+1),value=evidence.value;
   lower+=evidence.lower;upper+=evidence.upper;
   riskLower=Math.min(riskLower,evidence.riskLower);riskUpper=Math.min(riskUpper,evidence.riskUpper);
   if(evidence.safeValue===null)safeComplete=false;else safeSum+=evidence.safeValue;
   assert(Number.isFinite(value)&&value>=-1&&value<=1,'unbounded search value');
   sum+=value;
   const remaining=seeds.length-i-1;
   if(prune&&!avoidSampledForcedLoss&&remaining&&incumbent!==null){
    const bound=(sum+(maximizing?remaining:-remaining))/seeds.length;
    // Conservative floating point margin; exact ties are safe when both
    // bounds are at a terminal extreme. No approximation at the root.
    const cannotBeat=maximizing?bound<incumbent-1e-12||incumbent===1&&bound<=1:
      bound>incumbent+1e-12||incumbent===-1&&bound>=-1;
    if(cannotBeat){prunedSamples+=remaining;prunedBranches++;return {dominated:true,lower:(lower-remaining)/seeds.length,upper:(upper+remaining)/seeds.length,riskLower:-1,riskUpper:1,safeValue:null};}
   }
  }
  return {dominated:false,value:sum/seeds.length,lower:lower/seeds.length,upper:upper/seeds.length,riskLower,riskUpper,safeValue:safeComplete?safeSum/seeds.length:null};
 }
 async function visit(s,d,ply){
  // Only reuse identical complete research snapshots at the same depth and
  // sample schedule. Never merge merely public-identical hidden worlds.
  // Cache is local to a single depth layer and is not exported.
  const identity=memoize?key([d,ply,s]):null;
  if(memoize&&cache.has(identity)){cacheHits++;return cache.get(identity);}
  nodes++;
  const remember=value=>{if(memoize)cache.set(identity,value);return value;};
  // Terminal intervals describe the sampled tree only. A heuristic leaf has
  // unknown eventual result, irrespective of its heuristic score.
  const t=bridge.terminal(s);if(t!==null)return remember({value:t,lower:t,upper:t,riskLower:t,riskUpper:t,safeValue:t>=0?t:null});
  if(d===0||turnMode&&ply>=maxActionsPerPath){cutoffs++;if(d>0)pathLimitedLeaves++;return remember({value:s.pendingPrizeSelection||s.pendingReferenceChoice?0:evalr.diagnostics(s).value,lower:-1,upper:1,riskLower:-1,riskUpper:1,safeValue:null});}
  const legal=bridge.actions(s),maximizing=bridge.actor(s)===bridge.teacherId;
  let best=null,lower=maximizing?-1:1,upper=lower,riskLower=lower,riskUpper=lower,safeBest=null,safeAll=true;
  const include=r=>{lower=maximizing?Math.max(lower,r.lower):Math.min(lower,r.lower);upper=maximizing?Math.max(upper,r.upper):Math.min(upper,r.upper);riskLower=maximizing?Math.max(riskLower,r.riskLower):Math.min(riskLower,r.riskLower);riskUpper=maximizing?Math.max(riskUpper,r.riskUpper):Math.min(riskUpper,r.riskUpper);if(r.safeValue===null)safeAll=false;else safeBest=safeBest===null?r.safeValue:maximizing?Math.max(safeBest,r.safeValue):Math.min(safeBest,r.safeValue);};
  for(const a of legal){
   // Once a decision reaches the theoretical best, remaining actions cannot
   // change its value. Root actions are deliberately not skipped this way.
   if(prune&&!avoidSampledForcedLoss&&best===(maximizing?1:-1)){prunedBranches++;include({lower:-1,upper:1,riskLower:-1,riskUpper:1,safeValue:null});continue;}
   const result=await branch(s,a,d,best,maximizing,ply);
   include(result);
   if(!result.dominated)best=best===null?result.value:maximizing?Math.max(best,result.value):Math.min(best,result.value);
  }
  assert(best!==null,'no evaluated legal action');return remember({value:best,lower,upper,riskLower,riskUpper,safeValue:maximizing||safeAll?safeBest:null});
 }
 for(layerDepth=1;layerDepth<=depth;layerDepth++){
  // Each root needs at least one visited node per seed.
  if(!reuseTransitions&&maxNodes-transitions<rootCount*seeds.length){budgetLimited=true;break;}
  cache.clear();
  const layer=[],evidenceLayer=[],riskLayer=[];
  try{for(let i=0;i<legal.length;i++){
   const r=await branch(root,legal[i],layerDepth);
   layer.push({index:i,value:r.value});
   evidenceLayer.push({index:i,lower:r.lower,upper:r.upper,status:r.lower===1?'all_sampled_win':r.upper===-1?'all_sampled_loss':r.lower===r.upper?'resolved_sampled_value':'unresolved_horizon'});
   riskLayer.push({index:i,lower:r.riskLower,upper:r.riskUpper,safeValue:r.safeValue,status:r.riskUpper===-1?'sampled_forced_loss_risk':r.riskLower>=0?'sampled_nonloss_route':'unresolved'});
  }}catch(e){if(e!==exhausted)throw e;budgetLimited=true;break;}
  results=layer;terminalEvidence=evidenceLayer;riskEvidence=riskLayer;depthReached=layerDepth;
 }
 const status=depthReached>0?'sampled_complete':'budget_exhausted';
 const rank=results.slice().sort((a,b)=>b.value-a.value||a.index-b.index);
 const unique=rank.length>0&&(rank.length===1||rank[0].value-rank[1].value>1e-9);
 // Optional research policy: if the mean-best route has a sampled forced
 // loss, compare only fully supported nonloss alternatives, keeping their
 // mean-based winning potential. A tie remains unselected. These bounds
 // are over sampled paths, not guarantees over all real coin/draw outcomes.
 let exploratoryIndex=status==='sampled_complete'&&unique?rank[0].index:null;
 let threatOverride=false,safetyDecision=null;
 if(avoidSampledForcedLoss&&exploratoryIndex!==null&&(riskEvidence[exploratoryIndex].status==='sampled_forced_loss_risk'||(Number.isFinite(riskEvidence[exploratoryIndex].safeValue)&&rank[0].value-riskEvidence[exploratoryIndex].safeValue>1e-9))){
  const safe=rank.filter(x=>riskEvidence[x.index].status==='sampled_nonloss_route'&&Number.isFinite(riskEvidence[x.index].safeValue)).map(x=>({index:x.index,value:riskEvidence[x.index].safeValue})).sort((a,b)=>b.value-a.value||a.index-b.index);
  if(safe.length){
   // A strict nonloss preference can sacrifice large winning potential.
   // Permit a caller-selected bound in sampled utility units, not win-rate
   // percentage points. The default preserves the previous risk mode.
   const gap=Math.max(0,rank[0].value-safe[0].value);
   const tied=safe.length>1&&safe[0].value-safe[1].value<=1e-9;
   const within=gap<=maxSafetyTradeoff+1e-9;
   safetyDecision={meanIndex:rank[0].index,safeIndex:tied?null:safe[0].index,meanValue:rank[0].value,safeValue:safe[0].value,utilityTradeoff:gap,maxSafetyTradeoff,reason:!within?'retain_mean_due_to_tradeoff':tied?'nonloss_tie':'prefer_sampled_nonloss'};
   if(within){exploratoryIndex=tied?null:safe[0].index;threatOverride=exploratoryIndex!==null&&exploratoryIndex!==rank[0].index;}
  }else safetyDecision={meanIndex:rank[0].index,safeIndex:null,reason:'no_supported_nonloss_route'};
 }
 return {scope:'offline_teacher_sampled_experiment',status,rootCount,nodes,transitions,cacheHits,transitionCacheHits,cutoffs,pathLimitedLeaves,horizonMode,maxActionsPerPath:turnMode?maxActionsPerPath:null,prunedSamples,prunedBranches,results,terminalEvidence,terminalEvidenceScope:'sampled_tree_only_not_probability_or_verified_label',requestedDepth:depth,depthReached,budgetLimited,exploratoryIndex,threatOverride,safetyDecision,riskEvidence,riskEvidenceScope:'sampled_worst_case_only_not_real_game_guarantee',preferredIndex:null,exact:false,annotationApproved:false,adoptionApproved:false,bundleSha256:bridge.bundleSha256};
}
module.exports={createEngineBridge,analyzeEngineTeacher};
