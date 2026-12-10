'use strict';
// Isolated experiment: only AI Pro sends a full snapshot to this local worker.
// The real game RNG is never supplied. No storage, network APIs beyond loading
// the same-origin engine asset, or live dispatch access is used by the search.
self.window=self;
const modules=Object.create(null);
const assert=(value,message)=>{if(!value)throw Error(message||'teacher assertion');};
assert.equal=(a,b,m)=>assert(a===b,m||'teacher equality assertion');
const requireModule=id=>{
 if(id==='node:assert/strict')return assert;
 const entry=modules[id];assert(entry,'missing teacher module '+id);
 if(!entry.loaded){entry.loaded=true;entry.factory(entry.module,requireModule);}
 return entry.module.exports;
};
const define=(name,factory)=>{modules[name]={factory,module:{exports:{}},loaded:false};};
define("./teacher-engine-bridge.cjs",(module,require)=>{
'use strict';
const assert=require('node:assert/strict');
const {createTeacherResearch}=require('./teacher-integrated.cjs');
const copy=x=>JSON.parse(JSON.stringify(x));
const key=x=>JSON.stringify(x);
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
module.exports={analyzeEngineTeacher};

});
define("./teacher-integrated.cjs",(module,require)=>{
'use strict';
// Offline research only. The adapter must implement canonical legal transitions
// and chance outcomes. No live policy, repository, workflow or deployment writes.
const assert=require('node:assert/strict');
const {searchTeacher}=require('./teacher-search.cjs');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {profileTeacherDeck,planDevelopment}=require('./teacher-deck-profile.cjs');
const {inspectTeacherSupport}=require('./teacher-support-roles.cjs');
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
function createTeacherResearch({teacherId,decks,adapter,resolveRecord}){
 assert(typeof teacherId==='string'&&teacherId,'teacher ID required');
 for(const k of ['terminal','actor','actions','outcomes'])assert(typeof adapter?.[k]==='function','adapter missing '+k);
 assert(typeof resolveRecord==='function','record resolver required');
 assert(Array.isArray(decks)&&decks.length===2&&new Set(decks.map(d=>d.id)).size===2&&decks.some(d=>d.id===teacherId),'two deck compositions required');
 const profiles=new Map(decks.map(d=>[d.id,profileTeacherDeck(d.entries)]));
 // The development term credits a structural route supported by the full
 // deck composition, remaining live field and hand. It is NOT a legality proof.
 function development(p){
  const rows=planDevelopment(p,profiles.get(p.id));
  const vals=rows.map((r,i)=>{
   const mon=[p.active,...p.bench].filter(Boolean)[i];
   if(!mon||mon.damage>=mon.hp||r.currentAttacks===null||r.unknownCurrentAttacks)return 0;
   return Math.max(0,...r.routes.filter(x=>x.remainingEvolutionStages>0&&x.visibleStages===x.remainingEvolutionStages).map(x=>Math.min(1,x.printedDamage/300)/(1+x.remainingEvolutionStages)));
  }).sort((a,b)=>b-a);
  return Math.min(1,(vals[0]||0)+.25*(vals[1]||0));
 }
 function diagnostics(s){
  assert(s?.players?.length===2&&s.players.every(p=>profiles.has(p.id))&&new Set(s.players.map(p=>p.id)).size===2,'snapshot deck identity mismatch');
  const board=evaluateTeacherBoard(s,teacherId);
  const own=s.players.find(p=>p.id===teacherId),opp=s.players.find(p=>p.id!==teacherId);
  // Unsupported attack readiness is omitted symmetrically. Support-role command
  // presence is diagnostic only: it does not prove the ability is usable.
  const routeTerm=board.readinessComplete?.06*(development(own)-development(opp)):0;
  return {value:clamp(board.value+routeTerm,-.95,.95),routeTerm,board,
   support:[own,opp].map(p=>inspectTeacherSupport(s,p.id,resolveRecord))};
 }
 function evaluate(s){
  // At pending decisions, avoid guessing value. This is a neutral heuristic,
  // never a terminal result or a verified training label.
  if(s.pendingPrizeSelection||s.pendingReferenceChoice)return 0;
  return diagnostics(s).value;
 }
 const wrapped={terminal:s=>adapter.terminal(s),actor:s=>{const a=adapter.actor(s);assert(profiles.has(a),'unknown actor');return a===teacherId?'teacher':'opponent';},actions:s=>adapter.actions(s),outcomes:(s,a)=>adapter.outcomes(s,a),evaluate};
 function analyze(root,options){
  const result=searchTeacher(wrapped,root,options);
  // Keep only action indexes and bounded scores. Full-information diagnostics
  // are research-only and must never be passed to the public player policy.
  return {...result,scope:'offline_teacher_experiment',engineVerified:false,annotationApproved:false,adoptionApproved:false};
 }
 return {analyze,diagnostics};
}
module.exports={createTeacherResearch};

});
define("./teacher-search.cjs",(module,require)=>{
'use strict';
// Offline research prototype. Not connected to the live policy or game engine.
// Adapter must return legal actions, immutable successors and correct chance
// probabilities; all terminal rewards are from the fixed teacher perspective.
const assert = require('node:assert/strict');
function searchTeacher(adapter, root, {depth=5, maxNodes=20000}={}) {
  assert(Number.isInteger(depth)&&depth>=1&&depth<=30,'invalid depth');
  assert(Number.isSafeInteger(maxNodes)&&maxNodes>=1&&maxNodes<=1000000,'invalid node budget');
  for(const k of ['terminal','actor','actions','outcomes']) assert(typeof adapter[k]==='function','missing adapter '+k);
  let nodes=0, cutoffs=0;
  const exhausted=Symbol('node budget');
  const reward=v=>{assert(typeof v==='number'&&Number.isFinite(v)&&v>=-1&&v<=1,'invalid reward');return v;};
  function actions(s) {
    const a=adapter.actions(s);
    assert(Array.isArray(a)&&a.length>0,'missing legal actions');
    assert(new Set(a.map(x=>JSON.stringify(x))).size===a.length,'duplicate legal actions');
    return a;
  }
  function visit(s,d) {
    if(nodes>=maxNodes) throw exhausted;
    nodes++;
    const t=adapter.terminal(s);
    if(t!==null) {assert([-1,0,1].includes(t),'invalid terminal reward');return {value:t,exact:true};}
    if(d===0) {cutoffs++;return {value:typeof adapter.evaluate==='function'?reward(adapter.evaluate(s)):0,exact:false};}
    const actor=adapter.actor(s);
    assert(actor==='teacher'||actor==='opponent','unknown actor');
    const values=actions(s).map(a=>branch(s,a,d));
    return {value:(actor==='teacher'?Math.max:Math.min)(...values.map(v=>v.value)),exact:values.every(v=>v.exact)};
  }
  function branch(s,a,d) {
    const outcomes=adapter.outcomes(s,a);
    assert(Array.isArray(outcomes)&&outcomes.length>0,'missing chance outcomes');
    let total=0,value=0,exact=true;
    for(const o of outcomes){assert(o&&Number.isFinite(o.p)&&o.p>0&&o.p<=1&&Object.hasOwn(o,'state'),'invalid chance outcome');total+=o.p;}
    assert(Math.abs(total-1)<1e-9,'chance probabilities must sum to one');
    for(const o of outcomes){const v=visit(o.state,d-1);value+=o.p*v.value;exact=exact&&v.exact;}
    return {value,exact};
  }
  assert(adapter.terminal(root)===null&&adapter.actor(root)==='teacher','teacher decision required');
  const legal=actions(root),results=[];
  try {for(let i=0;i<legal.length;i++)results.push({index:i,...branch(root,legal[i],depth)});}
  catch(e){if(e!==exhausted)throw e;return {status:'budget_exhausted',preferredIndex:null,nodes,cutoffs,results,annotationApproved:false,adoptionApproved:false};}
  const rank=results.slice().sort((a,b)=>b.value-a.value||a.index-b.index);
  const exact=results.every(r=>r.exact),unique=rank.length===1||rank[0].value-rank[1].value>1e-9;
  return {status:!exact?'depth_limited':!unique?'ambiguous':'solved_world',preferredIndex:exact&&unique?rank[0].index:null,
    exploratoryIndex:unique?rank[0].index:null,nodes,cutoffs,results,annotationApproved:false,adoptionApproved:false};
}
module.exports={searchTeacher};

});
define("./teacher-board-value.cjs",(module,require)=>{
'use strict';
// Offline teacher heuristic for engine snapshot-shaped data. Not an engine
// transition adapter. Printed readiness is not a legal attack or actual damage.
const assert=require('node:assert/strict');
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=new Set(['無色','C']);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const number=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
function readiness(c){
 if(!Array.isArray(c.attacks)||!c.attacks.length||!Array.isArray(c.energyCards))return null;
 if(c.energyCards.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!types.has(e.energyType)))return null;
 let best=0;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless.has(t))||!/^\d+$/.test(String(a.damage)))return null;
  const pool=c.energyCards.map(e=>e.energyType);let missing=0;
  for(const t of a.cost.filter(t=>!colorless.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(t=>colorless.has(t)).length-pool.length);
  best=Math.max(best,clamp(Number(a.damage)/300,0,1)/(1+missing)**2);
 }
 return best;
}
function side(p){
 assert(number(p.prizes,0,6)&&Array.isArray(p.bench)&&Array.isArray(p.hand),'invalid player snapshot');
 const roster=[p.active,...p.bench].filter(Boolean);
 assert(roster.length>0&&roster.every(c=>number(c.hp,1,1000)&&number(c.damage,0,10000)),'invalid field snapshot');
 const live=roster.filter(c=>c.damage<c.hp);
 const ready=live.map(c=>readiness(c));
 const evolved=live.map((c,i)=>{
  const routes=p.hand.filter(e=>e.kind==='pokemon'&&e.evolvesFrom&&e.evolvesFrom===(c.species||c.name));
  if(!routes.length)return 0;
  const values=routes.map(e=>readiness({...e,energyCards:c.energyCards}));
  if(values.some(v=>v===null)||ready[i]===null)return null;
  // Potential only; does not claim legal or immediate evolution.
  return Math.max(0,...values.map(v=>v-ready[i]))*.5;
 });
 const complete=ready.every(v=>v!==null)&&evolved.every(v=>v!==null);
 const reserves=live.filter(c=>c!==p.active).map(c=>ready[live.indexOf(c)]).sort((a,b)=>(b??0)-(a??0));
 return {prizes:p.prizes,survival:Math.min(1,live.length/3),hp:live.length?live.reduce((sum,c)=>sum+(c.hp-c.damage)/c.hp,0)/live.length:0,
  active:live.includes(p.active)?ready[live.indexOf(p.active)]:0,
  reserves:complete?Math.min(1,(reserves[0]||0)+.35*(reserves[1]||0)):null,
  evolution:complete?Math.max(0,...evolved):null,complete};
}
function evaluateTeacherBoard(state,teacherId){
 assert(state?.status==='active'&&!state.pendingPrizeSelection&&!state.pendingReferenceChoice,'unresolved or nonactive position');
 assert(Array.isArray(state.players)&&state.players.length===2,'two players required');
 const a=state.players.find(p=>p.id===teacherId),b=state.players.find(p=>p.id!==teacherId);assert(a&&b,'teacher perspective missing');
 const own=side(a),opp=side(b),complete=own.complete&&opp.complete;
 const terms={prize:.45*(opp.prizes-own.prizes)/6,survival:.15*(own.survival-opp.survival),hp:.08*(own.hp-opp.hp),active:0,reserves:0,evolution:0};
 // If either side has unmodeled attack costs, omit readiness for BOTH sides.
 if(complete){terms.active=.14*(own.active-opp.active);terms.reserves=.14*(own.reserves-opp.reserves);terms.evolution=.04*(own.evolution-opp.evolution);}
 return {value:clamp(Object.values(terms).reduce((a,b)=>a+b,0),-.95,.95),terms,readinessComplete:complete,annotationApproved:false,adoptionApproved:false};
}
module.exports={evaluateTeacherBoard};

});
define("./teacher-deck-profile.cjs",(module,require)=>{
'use strict';
// Offline research. Input is a resolved 60-card deck composition, not a shuffled
// deck or a live policy observation. Printed damage and energy fit are proxies,
// not legal attacks, deck strength, or a proven game plan.
const assert=require('node:assert/strict');
const TYPES=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const COLORLESS=new Set(['無色','C']);
const species=c=>c.species||c.name;
const parent=c=>c.evolvesFrom||null;
const basicEnergy=c=>c.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&TYPES.has(c.energyType);
function costGap(cost,supply){
 const pool={...supply};let missing=0;
 for(const t of cost.filter(t=>!COLORLESS.has(t))){if(pool[t]>0)pool[t]--;else missing++;}
 return missing+Math.max(0,cost.filter(t=>COLORLESS.has(t)).length-Object.values(pool).reduce((a,b)=>a+b,0));
}
function attackRows(c,supply){
 if(!Array.isArray(c.attacks))return {known:[],unknown:1};
 const known=[];let unknown=0;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>TYPES.has(t)||COLORLESS.has(t))||!/^\d+$/.test(String(a.damage))||!Number.isSafeInteger(Number(a.damage))){unknown++;continue;}
  known.push({printedDamage:Number(a.damage),energyCost:a.cost.length,missingBasicSupply:costGap(a.cost,supply)});
 }
 return {known,unknown};
}
function profileTeacherDeck(entries){
 assert(Array.isArray(entries)&&entries.length>0&&entries.every(e=>Number.isSafeInteger(e.count)&&e.count>0&&e.card&&typeof e.card.kind==='string'),'invalid resolved deck entries');
 assert.equal(entries.reduce((s,e)=>s+e.count,0),60,'60 cards required');
 const supply=Object.fromEntries([...TYPES].map(t=>[t,0]));let unknownEnergy=0;
 const pokemon=entries.filter(e=>e.card.kind==='pokemon');
 assert(pokemon.length&&pokemon.every(e=>typeof species(e.card)==='string'&&species(e.card).length&&(!parent(e.card)||typeof parent(e.card)==='string')),'invalid pokemon identity');
 for(const {card,count} of entries){if(basicEnergy(card))supply[card.energyType]+=count;else if(card.kind==='energy')unknownEnergy+=count;}
 const bySpecies=new Map();
 for(const e of pokemon){const key=species(e.card);if(!bySpecies.has(key))bySpecies.set(key,[]);bySpecies.get(key).push(e);}
 // Enumerate structural paths. Missing predecessors and cycles are not treated
 // as usable evolution lines. Special evolution effects are not modeled.
 function paths(e,seen=new Set()){
  const s=species(e.card);if(seen.has(s))return [];
  const prev=parent(e.card);if(!prev)return [[s]];
  const next=new Set([...seen,s]);return (bySpecies.get(prev)||[]).flatMap(p=>paths(p,next).map(xs=>[...xs,s]));
 }
 const candidates=pokemon.map(e=>{
  const c=e.card,s=species(c),routes=paths(e),{known,unknown}=attackRows(c,supply);
  const fit=known.filter(a=>a.missingBasicSupply===0);
  // Unknown attacks or special energy do not get invented values.
  const supportedDamage=Math.max(0,...fit.map(a=>a.printedDamage));
  const routeCopies=routes.length?Math.max(...routes.map(route=>Math.min(...route.map(n=>bySpecies.get(n).reduce((z,x)=>z+x.count,0))))):0;
  return {species:s,predecessor:parent(c),copies:e.count,routes,routeCopies,attacks:known,unknownAttacks:unknown,
   supportedPrintedDamage:supportedDamage,role:!routes.length?'unresolved_evolution_line':supportedDamage>0?'attack_candidate':unknown||unknownEnergy||c.ability||c.abilities?.length?'effect_review_required':'no_proven_damage_role'};
 });
 const attackers=candidates.filter(c=>c.role==='attack_candidate').sort((a,b)=>b.supportedPrintedDamage-a.supportedPrintedDamage||b.routeCopies-a.routeCopies||b.copies-a.copies||a.species.localeCompare(b.species));
 return {scope:'offline_deck_composition',basicSupply:supply,unknownEnergy,candidates,attackers,annotationApproved:false,adoptionApproved:false};
}
function planDevelopment(player,profile){
 assert(player&&Array.isArray(player.bench)&&Array.isArray(player.hand)&&Array.isArray(profile?.attackers),'invalid development input');
 const field=[player.active,...player.bench].filter(Boolean);
 return field.map((c,i)=>{
  const s=species(c),energies=c.energyCards;
  const known=Array.isArray(energies)&&energies.every(e=>basicEnergy({...e,kind:e.kind||'energy'}));
  const supply=Object.fromEntries([...TYPES].map(t=>[t,0]));
  if(known)for(const e of energies)supply[e.energyType]++;
  const routes=profile.attackers.flatMap(a=>a.routes.filter(r=>r.includes(s)).map(r=>{
   const rest=r.slice(r.indexOf(s)+1);
   const visible=rest.map((n,j)=>player.hand.some(h=>species(h)===n&&parent(h)===r[r.indexOf(s)+j]));
   const attacks=a.attacks.filter(x=>x.missingBasicSupply===0);
   // Avoid estimating color fit from the aggregate printed cost alone. Current
   // field readiness is measured only from the actual field card's attacks.
   return {target:a.species,remainingEvolutionStages:rest.length,visibleStages:visible.filter(Boolean).length,printedDamage:a.supportedPrintedDamage,routeCopies:a.routeCopies,attackOptions:attacks.length};
  })).sort((a,b)=>b.printedDamage-a.printedDamage||a.remainingEvolutionStages-b.remainingEvolutionStages||b.visibleStages-a.visibleStages);
  const current=known?attackRows(c,supply):null;
  return {location:i===0&&player.active?'active':'bench',species:s,routes,currentAttacks:current?.known??null,unknownCurrentAttacks:current?.unknown??null};
 });
}
module.exports={profileTeacherDeck,planDevelopment};

});
define("./teacher-support-roles.cjs",(module,require)=>{
'use strict';
// Offline diagnostics only. Compiled command presence indicates a potential role,
// NOT legal activation, effect success, or a proved strategic benefit.
const assert=require('node:assert/strict');
const TYPES=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const C=new Set(['無色','C']);
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...p.bench].filter(Boolean);
function gap(c){
 if(!Array.isArray(c.attacks)||!c.attacks.length||!Array.isArray(c.energyCards)||c.energyCards.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!TYPES.has(e.energyType)))return null;
 let best=Infinity;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>TYPES.has(t)||C.has(t))||!/^\d+$/.test(String(a.damage)))return null;
  if(Number(a.damage)<=0)continue;
  const pool=c.energyCards.map(e=>e.energyType);let missing=0;
  for(const t of a.cost.filter(t=>!C.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(t=>C.has(t)).length-pool.length);
  best=Math.min(best,missing);
 }
 return Number.isFinite(best)?best:null;
}
function inspectTeacherSupport(state,actor,resolveRecord){
 assert(state?.status==='active'&&Array.isArray(state.players)&&state.players.length===2,'active two-player state required');
 assert(typeof resolveRecord==='function','compiled record resolver required');
 const p=state.players.find(x=>x.id===actor);assert(p&&Array.isArray(p.bench)&&Array.isArray(p.hand),'player missing');
 const roster=field(p),live=roster.filter(c=>Number.isFinite(c.hp)&&Number.isFinite(c.damage)&&c.hp>c.damage);
 const reserve=live.filter(c=>c!==p.active),readiness=reserve.map(c=>({instanceId:id(c),missingBasicEnergy:gap(c)}));
 const hand=p.hand.length,deck=Number.isInteger(p.deckCount)&&p.deckCount>=0?p.deckCount:null;
 const demand={handCount:hand,deckCount:deck,draw:deck===null?'unknown':deck<=1?'deckout_risk':hand<=2?'high':'normal',search:deck===null?'unknown':deck===0?'empty_deck':hand<=2?'high':'normal',energyAcceleration:readiness.some(r=>r.missingBasicEnergy>0)?'reserve_needs_energy':readiness.some(r=>r.missingBasicEnergy===null)?'unknown':'no_known_reserve_gap'};
 const candidates=live.map(c=>{
  const record=resolveRecord(c);const roles=new Set(),effects=[];
  if(record){
   for(const [source,list] of [['ability',record.abilities],['attack',record.attacks]])for(const e of list||[]){
    const commands=e.plan?.commands;if(!Array.isArray(commands)||!commands.every(x=>typeof x==='string'))continue;
    const found=[];for(const [command,role] of [['DRAW','draw'],['SEARCH_DECK','search'],['ATTACH_ENERGY','energy_acceleration']])if(commands.includes(command)){roles.add(role);found.push(role);}
    if(found.length)effects.push({source,effectId:e.effectId??null,roles:found,activation:'unverified'});
   }
  }
  return {instanceId:id(c),location:c===p.active?'active':'bench',roles:[...roles],effects,recordResolved:!!record,remainingHp:c.hp-c.damage,prizeCount:Number.isInteger(c.prizeCount)?c.prizeCount:null};
 });
 return {scope:'offline_support_diagnostics',demand,reserveReadiness:readiness,candidates,annotationApproved:false,adoptionApproved:false};
}
// A wall is only a candidate when a trusted engine adapter has compared a
// complete opponent reply set and a legal return route. No HP-only shortcut.
// This validates the shape and consequences of receipts, not their provenance.
function assessWall(receipt){
 if(!receipt||receipt.replyCoverageComplete!==true||receipt.switchLegal!==true||receipt.returnLegal!==true||receipt.returnAttackReady!==true||receipt.mainSurvivesAllReplies!==true||receipt.selfLoss!==false||!Array.isArray(receipt.replies)||!receipt.replies.length)return {status:'unresolved',adoptionApproved:false};
 if(!Number.isInteger(receipt.returnEnergyCost)||receipt.returnEnergyCost<0||!Number.isInteger(receipt.availableReturnEnergy)||receipt.availableReturnEnergy<receipt.returnEnergyCost||!Number.isInteger(receipt.opponentPrizes)||receipt.opponentPrizes<1||receipt.opponentPrizes>6)return {status:'unresolved',adoptionApproved:false};
 if(receipt.replies.some(r=>r.exact!==true||typeof r.wallSurvives!=='boolean'||!Number.isInteger(r.prizesLost)||r.prizesLost<0||typeof r.opponentWins!=='boolean'))return {status:'unresolved',adoptionApproved:false};
 if(receipt.replies.some(r=>r.opponentWins||r.prizesLost>=receipt.opponentPrizes||!r.wallSurvives))return {status:'unsafe_return_route',adoptionApproved:false};
 return {status:'candidate_only',worstPrizesLost:Math.max(...receipt.replies.map(r=>r.prizesLost)),returnEnergyCost:receipt.returnEnergyCost,annotationApproved:false,adoptionApproved:false};
}
module.exports={inspectTeacherSupport,assessWall};

});

// Canonical operations use the isolated engine, with a fresh sample seed for
// every transition. The root legal actions must match the live policy menu.
self.onmessage=async event=>{
 try{
  const {root,profiles,candidates,build}=event.data;
  assert(/^\d+$/.test(build)&&root?.status==='active','invalid teacher request');
  assert(!Object.hasOwn(root,'referenceRngState'),'live RNG supplied');
  importScripts('./engine.bundle.js?build='+build);
  const E=self.Pokeca,copy=x=>JSON.parse(JSON.stringify(x)),key=JSON.stringify;
  const actor=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
  const terminal=s=>s.status==='active'?null:s.winner==='ai'?1:s.winner==null?0:-1;
  assert(actor(root)==='ai','not the teacher turn');
  const seeds=Array.from(crypto.getRandomValues(new Uint32Array(2)));
  if(seeds[0]===seeds[1])seeds[1]=(seeds[0]+1)>>>0;
  root.referenceRngState=seeds[0];
  const allowed=new Set(candidates.map(key));
  function actions(s){
   const who=actor(s),q=E.getAIPolicyOptions(copy(s),who);
   assert(q?.observation&&Array.isArray(q.legalActions)&&q.legalActions.length&&!q.truncated,'incomplete legal menu');
   assert(!Object.hasOwn(q.observation,'referenceRngState')&&!q.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==who&&p.hand?.length),'private public-policy observation');
   const all=q.legalActions;
   if(s===root){const menu=all.filter(a=>allowed.has(key(a)));assert(menu.length===candidates.length&&new Set(menu.map(key)).size===allowed.size,'teacher/live menu mismatch');return menu;}
   return all;
  }
  const rngOf=seed=>{let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};};
  Math.random=()=>{throw Error('randomness outside teacher simulation');};
  async function transition(s,a,seed){
   assert(actions(s).some(x=>key(x)===key(a)),'illegal simulation action');
   let game=copy(s);game.referenceRngState=seed>>>0;
   Math.random=rngOf(seed);
   try{
    const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
    assert(port.loadGame(game).ok,'simulation checkpoint rejected');
    Math.random=rngOf(seed);
    const result=await E.chooseAndDispatch(port,actor(game),q=>{
     const legal=q.legalActions.find(x=>key(x)===key(a));assert(legal,'simulation action changed');return legal;
    });
    assert(result.ok&&!result.aiDiagnostic?.truncated,'simulation dispatch rejected');
    return copy(port.getSnapshot());
   }finally{Math.random=()=>{throw Error('randomness outside teacher simulation');};}
  }
  const {analyzeEngineTeacher}=requireModule('./teacher-engine-bridge.cjs');
  const bridge={teacherId:'ai',terminal,actor,actions,transition,bundleSha256:'local-release-'+build};
  const result=await analyzeEngineTeacher({bridge,root,decks:profiles,resolveRecord:c=>E.getReferenceEffectRecord(c)||null,depth:2,maxNodes:256,seeds});
  const menu=actions(root);
  // Complete root ties are resolved by the original menu order. No silent
  // standard-AI fallback on a failed or budget-exhausted search.
  const rank=result.results.slice().sort((a,b)=>b.value-a.value||a.index-b.index);
  assert(result.status==='sampled_complete'&&rank.length===menu.length,'teacher search budget exhausted');
  const index=result.exploratoryIndex??rank[0].index;
  self.postMessage({ok:true,action:menu[index],receipt:{policy:'teacher-pro-20261210-v1',reason:result.exploratoryIndex===null?'sampled_score_tie':'sampled_best_action',depth:result.depthReached,transitions:result.transitions,score:rank[0].value}});
 }catch(error){self.postMessage({ok:false,error:String(error?.message||error).slice(0,240)});}
};
