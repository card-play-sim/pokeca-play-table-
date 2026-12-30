// LOCAL ONLY: the recorded canonical state is the root, never a similar board.
// Subsequent decisions use the public policy port, not either player's hidden
// information. No root, menu, instance ID or report belongs in the D1 payload.
import {describeMove,proChoice,validProModel,contrastFeatureVotes,featurePreferences,safeObservation,validMoveProfile,experiencePair,purposeKey,validPurposePair} from './learning-policy-runtime.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
// JSON object key order is not game state; array order (deck, selections,
// history) is significant. Compare every value without treating key insertion
// order introduced by the archive delta codec as a game transition mismatch.
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const side=(g,id)=>g.players.find(p=>p.id===id);
const field=p=>[p.active,...(p.bench||[])].filter(Boolean);
const actorOf=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const typed=c=>{
 const cards=c.energyCards||[];
 if(cards.some(e=>e.isSpecial||e.cardType==='SPECIAL_ENERGY'||!e.energyType))return null;
 const routes=(c.attacks||[]).filter(a=>Array.isArray(a.cost)).map(a=>{
  const pool=cards.map(e=>e.energyType);let missing=0,neutral=0;
  for(const t of a.cost){if(['無','無色','C'].includes(t)){neutral++;continue;}const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  return Math.max(0,4-missing-Math.max(0,neutral-pool.length));
 });return Math.max(0,...routes);
};
// Role-specific diagnostics use only the actor's deck analysis and field.
 // They are evidence, not bonus points that can cancel a known loss.
function rolePreparation(p){
 const profile=p.strategyDeckProfile,plan=profile?.prebattle;
 if(!plan)return null;
 const routes=profile.planningRoutes||[];
 const get=(name)=>{
  if(!name)return null;
  const lineage=new Map([[name,0]]);
  for(let i=0;i<3;i++)for(const r of routes)if(lineage.has(r.name)&&r.from&&!lineage.has(r.from))lineage.set(r.from,lineage.get(r.name)+1);
  const route=routes.filter(r=>r.name===name).flatMap(r=>r.attacks||[]);
  if(!route.length)return null;
  const targets=field(p).filter(c=>lineage.has(c.species||c.name));
  if(targets.some(c=>(c.energyCards||[]).some(e=>e.isSpecial||e.cardType==='SPECIAL_ENERGY'||!e.energyType)))return null;
  // Evolution and Energy can progress in parallel, but neither a cheap
  // pre-evolution attack nor a missing evolution counts as a ready axis.
  return Math.max(0,...targets.map(c=>6-Math.max(lineage.get(c.species||c.name),4-typed({...c,attacks:route}))));
 };
 return {primary:get(plan.primary),backup:get(plan.second)};
}
function metrics(g,id){
 const p=side(g,id),o=g.players.find(p=>p.id!==id),f=field(p),e=field(o),readiness=f.map(typed),threat=e.map(typed);
 return {strategy:rolePreparation(p),terminal:g.status==='finished'?(g.winner===id?1:g.winner==null?0:-1):0,
  prizes:o.prizes-p.prizes,ownPrizes:p.prizes,enemyPrizes:o.prizes,
  readiness:readiness.includes(null)?null:readiness.reduce((n,x)=>n+x,0),
  enemyReadiness:threat.includes(null)?null:threat.reduce((n,x)=>n+x,0),
  evolution:f.reduce((n,c)=>n+(c.evolutionCards?.length||0),0),
  material:p.hand.length+f.length+f.reduce((n,c)=>n+(c.energyCards?.length||0),0),
  damage:e.reduce((n,c)=>n+(c.damage||0),0)-f.reduce((n,c)=>n+(c.damage||0),0),
  board:f.length,lock:(g.referenceItemLock||[]).some(x=>x.playerId===o.id&&x.turnNumber>=g.turnNumber)?1:0};
}
// Replayed branch only: common artificial RNG when the live game used an
// unrecorded random stream. Never interpret that as the actual coin result.
async function branch(E,root,id,action,seed,maxSteps){
 let g=copy(root);g.referenceRngState=seed;const port=E.createUIPort({getGame:()=>g,setGame:x=>{g=x;}});
 if(!port.loadGame(g).ok)return {error:'invalid_root'};
 if(!port.canDispatch(id,action))return {error:'illegal_branch'};
 const first=port.dispatch(id,copy(action));if(!first.ok)return {error:'dispatch_rejected'};
 const firstState=metrics(g,id);
 let count=1,reply=null,next=null,replySeen=false;
 const turn=root.turnNumber;
 while(g.status==='active'&&count<maxSteps){
  if(g.turnNumber>=turn+2&&g.turnPlayer===id&&!reply)reply=metrics(g,id);
  if(g.turnNumber>=turn+3){next=metrics(g,id);break;}
  const who=actorOf(g);if(who!==id)replySeen=true;
  const r=await E.chooseAndDispatch(port,who,q=>E.chooseStrategicCandidate(q,false));
  if(!r.ok||r.aiDiagnostic?.truncated)return {error:'continuation_incomplete'};
  count++;
 }
 if(g.status==='active'&&!next)return {error:'continuation_budget'};
 if(g.status==='finished')next=metrics(g,id);
 return {first:firstState,reply:reply||next,next,replySeen,steps:count};
}
const axes=['prizes','readiness','evolution','material','damage','board','lock'];
const strategicGoal={prizes:'prize_route',readiness:'attack_preparation',evolution:'evolution',material:'resource_preservation',damage:'damage_pressure',board:'board_development',lock:'disruption',enemy_readiness:'opponent_reply',reply_prize_risk:'opponent_reply'};
function strategicEvidence(a,b,changes){
 const goals=changes.map(c=>({...c,goal:strategicGoal[c.axis]})),unmeasured=[];
 for(const phase of ['reply','next'])for(const role of ['primary','backup']){
  const x=a[phase].strategy?.[role],y=b[phase].strategy?.[role];
  if(x==null||y==null){unmeasured.push({phase,role});continue;}
  if(x!==y)goals.push({axis:role+'_route_preparation',goal:role==='primary'?'main_attacker':'backup_attacker',phase,delta:x-y});
 }
 return {benefits:goals.filter(c=>c.delta>0),costs:goals.filter(c=>c.delta<0),unmeasured,verdict:'evidence_only'};
}
function contrast(a,b){
 if(a.next.terminal!==b.next.terminal)return {direction:Math.sign(a.next.terminal-b.next.terminal),reasons:['terminal_outcome']};
 const changes=[];let missing=false;
 for(const phase of ['reply','next'])for(const axis of axes){
  if(a[phase][axis]===null||b[phase][axis]===null){missing=true;continue;}
  const d=a[phase][axis]-b[phase][axis];if(d)changes.push({axis,phase,delta:d});
 }
 for(const phase of ['reply','next']){
  const d=b[phase].enemyReadiness-a[phase].enemyReadiness;
  if(a[phase].enemyReadiness===null||b[phase].enemyReadiness===null)missing=true;else if(d)changes.push({axis:'enemy_readiness',phase,delta:d});
  // Opponent prize gain cannot be hidden by our own prize gains.
  const risk=a[phase].enemyPrizes-b[phase].enemyPrizes;if(risk)changes.push({axis:'reply_prize_risk',phase,delta:risk});
 }
 const strategy=strategicEvidence(a,b,changes);
 if(missing)return {direction:null,reasons:['unsupported_energy_cost'],changes,strategy};
 const roleBenefit=strategy.benefits.some(x=>['main_attacker','backup_attacker'].includes(x.goal));
 const roleCost=strategy.costs.some(x=>['main_attacker','backup_attacker'].includes(x.goal));
 if(!changes.length)return {direction:roleBenefit||roleCost?null:0,reasons:roleBenefit||roleCost?['role_outcome_unresolved']:['equal_measured_outcomes'],changes,strategy};
 const plus=changes.some(x=>x.delta>0),minus=changes.some(x=>x.delta<0);
 if((plus&&!minus&&roleCost)||(minus&&!plus&&roleBenefit))return {direction:null,reasons:['strategic_role_tradeoff'],changes,strategy};
 return {direction:plus&&minus?null:plus?1:-1,reasons:plus&&minus?['tradeoff_not_dominated']:['consistent_metric_dominance'],changes,strategy};
}
// Local-only adapter: capture the actual canonical dispatch representative
// using the production chooseAndDispatch boundary. The AI callback receives
// only its normal public menu; no raw action ever goes into the live policy.
// The capture port does not execute anything. Real branches below use a
// normal UI port, legal preflight and dispatch from the same archived root.
function replayPolicyPort(E,root,id){
 const q=E.getAIPolicyOptions(root,id),raw=E.getLegalActions(root,id),cache=new Map();
 // The public port removes keys, not values. Subset matching is just a
 // cheap shortlist; exact mapped representative equality is still required.
 const subset=(a,b)=>a&&typeof a==='object'&&!Array.isArray(a)?
  b&&typeof b==='object'&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&subset(a[k],b[k])):eq(a,b);
 const resolve=async chosen=>{
  if(!chosen)return null;
  const key=JSON.stringify(canonical(chosen));if(cache.has(key))return cache.get(key);
  let mapped=null;
  const port={getSnapshot:()=>root,getView:()=>q.observation,dispatch:(actor,action)=>{
   if(actor===id&&action.type!=='invalid_ai_selection')mapped=action;
   return {ok:!!mapped};
  }};
  const r=await E.chooseAndDispatch(port,id,input=>input.legalActions.find(a=>eq(a,chosen)));
  const value=r.ok&&mapped?mapped:null;cache.set(key,value);return value;
 };
 const shown=async action=>{
  for(const candidate of q.legalActions)if(subset(candidate,action)&&eq(await resolve(candidate),action))return candidate;
  return null;
 };
 return {q,raw,resolve,shown};
}
// Full mapping is used only by offline test instrumentation. Review chunks
// resolve at most their chosen/witness actions, not the entire menu per chunk.
export async function replayPolicyOptions(E,root,id){
 const {q,raw,resolve}=replayPolicyPort(E,root,id),representatives=[];
 if(q.truncated||raw.truncated)return {...q,rawActions:raw.actions,representatives,truncated:true};
 for(const chosen of q.legalActions)representatives.push(await resolve(chosen));
 return {...q,rawActions:raw.actions,representatives};
}
// Exposed for regression. Actual selected action may extend a generated
// menu (e.g. explicit choice order); dispatchability is checked independently.
export async function reviewPosition(E,step,{maxSteps=36,maxAlternatives=3,previous=null,onBetterAlternative=null,onMeasuredPair=null,compactOnly=false}={}){
 // The role/evolution comparator changed; a partially aggregated v2
 // analysis must restart from its exact local root, not mix old/new labels.
 if(previous?.version===2&&previous.evaluationVersion!==3)previous=null;
 const root=step.beforeState,id=step.playerId,selected=step.action;
 const hold=(reason,extra={})=>({seq:step.sequence,status:'unknown',reason,complete:true,...extra});
 if(!root||!step.afterState||!step.result?.ok||step.legality!=='LEGAL')return hold('missing_or_rejected_record');
 if(!root.referenceEffectValidation||root.status!=='active'||actorOf(root)!==id)return hold('unsupported_state');
 if(!previous&&root.referenceRngState!==undefined){
  let verify=copy(root);const port=E.createUIPort({getGame:()=>verify,setGame:g=>{verify=g;}});
  if(!port.loadGame(verify).ok||!port.dispatch(id,copy(selected)).ok||!eq(verify,step.afterState))return hold(step.liveCoins?'historical_transition_or_live_coin_mismatch':'historical_transition_mismatch');
 }
 const {q,raw,resolve,shown}=replayPolicyPort(E,root,id);
 if(q.truncated||raw.truncated)return hold('legal_menu_truncated');
 if(!raw.actions.length)return hold('empty_legal_menu');
 const baseline=E.chooseStrategicCandidate(q,false),baselineRaw=await resolve(baseline);
 const candidates=raw.actions.filter(a=>!eq(a,selected));
 const ordered=[...(baselineRaw&&!eq(baselineRaw,selected)?[baselineRaw]:[]),...candidates.filter(a=>!eq(a,baselineRaw))];
 if(!ordered.length)return hold('only_one_legal_action');
 const menuHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(ordered))))),x=>x.toString(16).padStart(2,'0')).join('');
 const offset=previous?.nextOffset??0,menu=ordered.slice(offset,offset+maxAlternatives),seeds=step.liveCoins||root.referenceRngState===undefined?[173,941]:[root.referenceRngState];
 // Only the immutable chosen branch and compact aggregate need survive a
 // chunk. The exact menu is regenerated from the same archived root.
 if(previous&&(previous.version!==2||previous.total!==ordered.length||previous.menuHash!==menuHash||!eq(previous.seeds,seeds)||offset>ordered.length))return hold('checkpoint_incompatible');
 const chosenBranches=previous?.chosenBranches??[];
 if(!previous)for(const seed of seeds){const x=await branch(E,root,id,selected,seed,maxSteps);if(x.error)return hold(x.error,{legalCount:raw.actions.length});chosenBranches.push(x);}
 const counts={better:0,worse:0,equal:0,held:0,...previous?.counts},reasons={...previous?.reasons},rows=[];
 const pairs=previous?.pairs??{better:[],worse:[]};
 let witness=previous?.witness??null,heldWitness=previous?.heldWitness??null;
 const candidateDiagnostics={...previous?.candidateDiagnostics};
 const bump=k=>candidateDiagnostics[k]=(candidateDiagnostics[k]||0)+1;
 const s=await shown(selected);
 const purposes=previous?.purposes??{better:[],worse:[]};
 for(const action of menu){
  const evidence=[];
  for(const [i,seed] of seeds.entries()){
   const chosen=chosenBranches[i],alternative=await branch(E,root,id,action,seed,maxSteps);
   const row=alternative.error?{seed,error:alternative.error}:{seed,chosen,alternative,evaluation:contrast(chosen,alternative)};
   evidence.push(row);rows.push(row);
  }
  const v=evidence.map(r=>r.evaluation?.direction),direction=v.every(x=>x===v[0])&&v[0]!==undefined?v[0]:null;
  counts[direction===1?'better':direction===-1?'worse':direction===0?'equal':'held']++;
  for(const reason of new Set(evidence.flatMap(r=>r.error?[r.error]:r.evaluation.reasons)))reasons[reason]=(reasons[reason]||0)+1;
  if(direction===null&&v.some(x=>x!==v[0]))reasons.scenario_disagreement=(reasons.scenario_disagreement||0)+1;
  if(direction===null&&(!heldWitness||heldWitness.evidence?.[0]?.error==='legacy_checkpoint_missing_tradeoff_evidence'||eq(action,baselineRaw)))heldWitness={evidence:evidence.map(r=>r.error?{error:r.error}:r.evaluation)};
  // Preserve one concrete reasoned witness. Prefer the actual AI baseline
  // alternative; do not export raw actions, roots or hypothetical cards.
  if(direction===-1||direction===1){
   const alternative=await shown(action);
   if(!witness||eq(action,baselineRaw))witness={direction,evidence:evidence.map(r=>r.evaluation)};
   if(!s)bump('selected_not_in_public_menu:'+selected.type);
   else if(!alternative)bump('alternative_not_in_public_menu:'+action.type);
   else if(!safeObservation(q.observation,id))bump('unsafe_or_pending_observation');
   else {
    const goal=compactOnly?null:experiencePair(q.observation,direction===1?alternative:s,direction===1?s:alternative,E);
    if(goal){const list=purposes[direction===1?'better':'worse'];if(list.length<32&&!list.some(p=>eq(p,goal)))list.push(goal);}
    // Optional offline caller receives only the mapped legal public action.
    // Never persist this witness in the shared review or upload payload.
    if(direction===-1&&goal&&typeof onBetterAlternative==='function')onBetterAlternative({action:copy(alternative),pair:copy(goal)});
    // Both mapped actions and independently measured scenario outcomes are
    // available here, before the cursor advances. The caller can retain
    // compact public evidence; raw boards and actions must not be uploaded.
    if(typeof onMeasuredPair==='function')onMeasuredPair({input:q,selected:s,alternative,direction,outcomes:evidence.map(r=>r.evaluation)});
    if(compactOnly)continue;

    const plan=E.getStrategicDecisionReceipt(baseline)?.plan;
    const x=describeMove(q.observation,s,plan,E),y=describeMove(q.observation,alternative,plan,E);
    const pair=direction===1?{from:y,to:x}:{from:x,to:y};
    if(pair.from[0]<1||pair.from[0]>8||pair.from[0]===4)bump('source_operation_excluded:'+ (direction===1?action.type:selected.type));
    else if(pair.to[0]<1||pair.to[0]>8)bump('target_operation_excluded:'+(direction===1?selected.type:action.type));
    else if(eq(pair.from,pair.to))bump('indistinguishable_profiles');
    else {
     bump('eligible');
     const list=pairs[direction===1?'better':'worse'];
     if(!list.some(x=>eq(x,pair)))list.push(pair);
    }
   }
  }
 }
 if(counts.held&&!heldWitness)heldWitness={evidence:[{error:'legacy_checkpoint_missing_tradeoff_evidence'}]};
 const nextOffset=offset+menu.length,complete=nextOffset===ordered.length;
 const status=!complete?'pending':counts.worse?'bad':counts.held?'unknown':counts.better?'good':'equal';
 const progress={version:2,evaluationVersion:3,total:ordered.length,menuHash,nextOffset,seeds,chosenBranches,counts,reasons,pairs,witness,heldWitness,candidateDiagnostics,purposes};
 return {seq:step.sequence,status,reason:!complete?'comparison_pending':status==='unknown'?'mixed_or_unmodeled':'same_root_engine_comparison',
  legalCount:raw.actions.length,coverage:raw.coverage,alternativeCount:ordered.length,compared:nextOffset,complete,progress:complete?null:progress,
  counts,reasons,witness,heldWitness,candidateDiagnostics,actionType:selected.type,purposePairs:complete&&status==='bad'?purposes.worse:complete&&status==='good'?purposes.better:[],featurePairs:complete&&status==='bad'?pairs.worse:complete&&status==='good'?pairs.better:[],rows};
}

// #569's model remains schema 5. The local shadow trial also pins the
// whole numeric pair, so a broad single-axis rule cannot accidentally
// transfer a correct attachment to an unrelated operation or board.
export function makeTrialEvidence(reports,compat){
 const votes=new Map(),pairVotes=new Map();
 for(const {matchId,positions} of reports)for(const p of positions){
  if(!p.complete||!['good','bad'].includes(p.status))continue;
  for(const pair of p.featurePairs??[]){
   if(!validMoveProfile(pair.from)||!validMoveProfile(pair.to)||eq(pair.from,pair.to))continue;
   contrastFeatureVotes(votes,pair.from,pair.to,matchId);
   const key=JSON.stringify([pair.from,pair.to]),v=pairVotes.get(key)||{pair,matches:new Set()};
   v.matches.add(matchId);pairVotes.set(key,v);
  }
 }
 const rules=featurePreferences(votes).slice(0,16);
 const model={schema:5,regulation:compat.regulation,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,rules};
 const pairs=[...pairVotes.values()].filter(v=>v.matches.size>=2&&!pairVotes.has(JSON.stringify([v.pair.to,v.pair.from]))).map(v=>v.pair);
 return {model:validProModel(model,compat)?model:null,pairs};
}
// Candidate generation remains local, independent of the schema-5 votes.
// One-match observations are hypotheses for held-out validation, never
// approved rules; contradictory direction is vetoed across all matches.
export function makePurposeModel(reports){
 const votes=new Map(),directions=new Set();
 const bare=p=>JSON.stringify([purposeKey(p.from),purposeKey(p.to),p.context]);
 const keyFor=p=>JSON.stringify([bare(p),p.generalize??null]);
 for(const {matchId,positions} of reports)for(const p of positions){
  if(!p.complete||!['good','bad'].includes(p.status))continue;
  for(const pair of p.purposePairs??[]){
   if(!validPurposePair(pair))continue;
   directions.add(bare(pair));const key=keyFor(pair),v=votes.get(key)??{pair,matches:new Set()};
   v.matches.add(matchId);votes.set(key,v);
  }
 }
 const rules=[...votes.values()].filter(v=>(v.pair.generalize==='typed_main_route'&&bare(v.pair)===bare({from:v.pair.to,to:v.pair.from,context:v.pair.context}))||!directions.has(bare({from:v.pair.to,to:v.pair.from,context:v.pair.context})))
  .sort((a,b)=>b.matches.size-a.matches.size||JSON.stringify(a.pair).localeCompare(JSON.stringify(b.pair)))
  .slice(0,32).map(v=>({...v.pair,support:v.matches.size,...(!v.pair.generalize&&v.pair.from[0]==='attach_energy'&&v.pair.to[0]==='attach_energy'&&v.pair.from[4]==='more'&&['one','ready'].includes(v.pair.to[4])?{generalize:'energy_deficit'}:{})}));
 return {schema:'local-purpose-v1',rules};
}
export function makeTrialModel(reports,compat){return makeTrialEvidence(reports,compat).model;}
export function trialChoice(E,input,base,receipt,model,verifiedPairs=null){
 if(!safeObservation(input.observation,input.observation?.turnPlayer))return {before:base,after:base,changed:false,reason:'private_or_pending_observation'};
 const gate=E.publicTerminalSafety(input.observation,input.observation.turnPlayer,input.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(base))return {before:base,after:base,changed:false,reason:'terminal_safety_guard'};
 const chosen=proChoice({...input,legalActions:gate.actions},base,receipt,model,E);
 if(chosen!==base&&verifiedPairs!==null){
  const from=describeMove(input.observation,base,receipt?.strategy?.plan,E),to=describeMove(input.observation,chosen,receipt?.strategy?.plan,E);
  if(!verifiedPairs.some(p=>eq(p.from,from)&&eq(p.to,to)))return {before:base,after:base,changed:false,reason:'unverified_full_feature_context'};
 }
 return {before:base,after:chosen,changed:chosen!==base,reason:chosen===base?'unchanged_or_safety_guard':'verified_feature_trial'};
}

// Test-only before/after application. Same root and same random scenarios.
export async function validateTrial(E,step,trial,{maxSteps=24}={}){
 if(!trial.changed)return {...trial,status:'unchanged'};
 const root=step.beforeState,id=step.playerId,seeds=step.liveCoins||root.referenceRngState===undefined?[173,941]:[root.referenceRngState];
 const outcomes=[];
 const {resolve}=replayPolicyPort(E,root,id);
 const after=await resolve(trial.after),before=await resolve(trial.before);
 if(!after||!before)return {...trial,status:'unknown',outcomes:[{error:'unmapped_public_action'}]};
 for(const seed of seeds){
  const a=await branch(E,root,id,after,seed,maxSteps),b=await branch(E,root,id,before,seed,maxSteps);
  outcomes.push(a.error||b.error?{error:a.error||b.error}:contrast(a,b));
 }
 const first=outcomes[0]?.direction;
 const status=first!==undefined&&first!==null&&outcomes.every(x=>x.direction===first)?first===1?'improved':first===-1?'regressed':'equal':'unknown';
 return {...trial,status,outcomes};
}

// Match the actual recorded Pro selection to the exact canonical step.
// Never substitute the public teacher's new guess for the played AI move.
export async function historicalProChoice(E,step,decisions){
 const {q,shown}=replayPolicyPort(E,step.beforeState,step.playerId);
 if(q.truncated)return null;
 const pick=await shown(step.action);if(!pick)return null;
 const hits=decisions.filter(d=>d.actor===step.playerId&&eq(d.observation,q.observation)&&eq(d.selected,pick));
 if(hits.length!==1||!hits[0].policyReceipt||!Array.isArray(hits[0].legal))return null;
 const d=hits[0],menu=q.legalActions.filter(a=>d.legal.some(b=>eq(a,b)));
 if(!menu.includes(pick)||menu.length!==d.legal.length)return null;
 return {input:{observation:q.observation,legalActions:menu},base:pick,receipt:{...d.policyReceipt,strategy:{plan:d.reason?.plan}}};
}
// Run only after the battle, from an isolated clone; the candidate must be
// legal, relatively better AND good against the full menu. The full-menu
// comparison cursor is resumable and never supplied to a live decision.
export async function reviewHistoricalTrial(E,step,decisions,model,previous=null){
 const actual=await historicalProChoice(E,step,decisions);
 if(!actual)return {complete:true,changed:false,status:'unmatched'};
 const q=actual.input,trial=trialChoice(E,q,actual.base,actual.receipt,model);
 if(!trial.changed)return {complete:true,changed:false,status:'unchanged'};
 const v=previous?.relative??await validateTrial(E,{...step,liveCoins:true},trial,{maxSteps:36});
 if(v.status!=='improved')return {complete:true,changed:true,status:v.status};
 const {resolve}=replayPolicyPort(E,step.beforeState,step.playerId),action=await resolve(trial.after);
 let state=copy(step.beforeState);
 const port=E.createUIPort({getGame:()=>state,setGame:g=>{state=g;}});
 if(!action||!port.loadGame(state).ok||!port.dispatch(step.playerId,copy(action)).ok)return {complete:true,changed:true,status:'illegal'};
 const r=await reviewPosition(E,{...step,action,afterState:state,liveCoins:true},{maxAlternatives:2,maxSteps:36,previous:previous?.progress??null});
 // A proven improvement over the played move is useful even if several
 // other legal moves involve incomparable tradeoffs. Never call it globally
 // best. Require every legal action compared, no known dominating alternative,
 // and no incomplete/unsupported/disagreeing simulations.
 const full=r.complete&&r.compared===r.alternativeCount&&r.compared>0;
 const relativeSafe=full&&r.status==='unknown'&&r.counts?.worse===0&&Object.keys(r.reasons??{}).every(k=>['consistent_metric_dominance','equal_measured_outcomes','tradeoff_not_dominated'].includes(k));
 return {complete:r.complete,changed:true,status:r.complete?(full&&r.status==='good'?'fullGood':relativeSafe?'relativeGood':'unknown'):'pending',
   ...(r.complete?{relativeStatus:v.status,comparison:{status:r.status,counts:r.counts,reasons:r.reasons,compared:r.compared,alternativeCount:r.alternativeCount}}:{relative:{status:v.status},progress:r.progress})};
}

// Research adapters reuse this comparator, not another approval route.
export async function resolveReplayAction(E,root,id,action){
 const {q,raw,resolve}=replayPolicyPort(E,root,id);
 if(q.truncated||raw.truncated)return null;
 const shown=q.legalActions.find(a=>eq(a,action));
 return shown?resolve(shown):null;
}
export {branch as evaluateReplayBranch,contrast as compareReplayBranches};
