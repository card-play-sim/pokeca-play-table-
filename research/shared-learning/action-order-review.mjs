// Local research: two actual successive actions, same physical cards and
// selections, two orders, same root and common artificial RNG. Only compact
// purpose labels and outcome metrics leave this module. No D1 or live policy.
import {resolveReplayAction,evaluateReplayBranch,compareReplayBranches} from './human-exact-review.mjs';
import {compactComparison} from './tactical-comparison-metrics.mjs';
import {describeExperience,describeMove} from '../../ui/learning-policy-runtime.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const actorOf=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const actor=(g,id)=>g.players.find(p=>p.id===id);
const id=c=>c?.id??c?.cardId;
const prep=new Set(['bench_basic','attach_energy','evolve','use_ability','play_item','play_supporter','play_stadium','attach_tool','retreat']);
const sampleKey=(a,b)=>a.after.type+'>'+b.after.type;
const pending=g=>!!(g.pendingPrizeSelection||g.pendingReferenceChoice);

// The physical identity remains the same even if a hand or bench index
// changes after search/draw/placement. Keep every exact selection intact.
function intent(root,who,raw){
 const p=actor(root,who),action=copy(raw);
 if(!p||!prep.has(raw?.type))return null;
 const hand=Number.isInteger(raw.cardIndex)?id(p.hand?.[raw.cardIndex]):null;
 const target=raw.target==='active'?id(p.active):Number.isInteger(raw.target)?id(p.bench?.[raw.target]):null;
 if(Number.isInteger(raw.cardIndex)&&!hand||(raw.target==='active'||Number.isInteger(raw.target))&&!target)return null;
 return {action,hand,target};
}
function remap(root,who,intention){
 const p=actor(root,who),a=copy(intention.action);
 if(!p)return null;
 if(intention.hand){const index=p.hand.findIndex(c=>id(c)===intention.hand);if(index<0)return null;a.cardIndex=index;}
 if(intention.target){
  if(id(p.active)===intention.target)a.target='active';
  else{const index=p.bench.findIndex(c=>id(c)===intention.target);if(index<0)return null;a.target=index;}
 }
 return a;
}
function isolated(E,root,seed){
 let g=copy(root);if(seed!==undefined)g.referenceRngState=seed;
 const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
 if(!port.loadGame(g).ok)return null;
 return {port,get state(){return g;}};
}
function attempt(box,who,i){
 const a=remap(box.state,who,i);
 if(!a||box.state.status!=='active'||actorOf(box.state)!==who||pending(box.state)||!box.port.canDispatch(who,a))return null;
 return a;
}
function execute(box,who,i){
 const a=attempt(box,who,i);if(!a)return {error:'action_unavailable'};
 const result=box.port.dispatch(who,a);
 return result.ok?{action:a}:{error:'dispatch_rejected'};
}
async function sequence(E,root,who,one,two,seed,maxSteps){
 const box=isolated(E,root,seed);if(!box)return {error:'invalid_root'};
 const a=execute(box,who,one);if(a.error)return {error:'first_'+a.error};
 if(box.state.status!=='active'||box.state.turnNumber!==root.turnNumber||pending(box.state))return {error:'first_action_incomplete_or_turn_ended'};
 const b=attempt(box,who,two);if(!b)return {error:'second_action_unavailable'};
 // evaluateReplayBranch resets only to this branch's already-advanced RNG;
 // the second action and continuation are dispatched by the existing engine.
 return evaluateReplayBranch(E,box.state,who,b,box.state.referenceRngState,maxSteps-1);
}
export function describeOrderPurpose(E,row,raw){
 const q=E.getAIPolicyOptions(row.root,row.actor);
 let purpose=describeExperience(q.observation,row.after,E);
 // The common purpose model has no retreat choice class yet. For order
 // research use its public context and the existing bounded move profile.
 // Do not create an approval rule or invent the exact retreat payoff.
 if(!purpose&&raw.type==='retreat'){
  const c=describeExperience(q.observation,{type:'end_turn'},E);
  if(c){const f=describeMove(q.observation,row.after,row.receipt?.strategy?.plan,E);
   purpose={move:['retreat','switch',f[1],f[6]===1?'active':f[6]?'bench':'none',f[4]===0?'ready':f[4]===1?'one':'more','none'],context:c.context};}
 }
 if(!purpose)return null;
 const p=actor(row.root,row.actor),card=raw.type==='use_ability'?[p.active,...p.bench].find(c=>id(c)===raw.sourceInstanceId):
  p.hand.find(c=>id(c)===raw.cardId)??p.hand[raw.cardIndex];
 let record;try{record=E.getReferenceEffectRecord(card);}catch{}
 const plan=raw.type==='use_ability'?record?.abilities?.find(a=>a.effectId===raw.abilityId)?.plan:record?.mainPlan;
 const commands=plan?.commands||[];
 // Coarse mechanics, not named cards. In particular, a direct deck-to-bench
 // search is NOT interchangeable with a search that adds cards to hand.
 const flows=[];
 if(commands.includes('SEARCH_DECK')&&commands.includes('BENCH_FROM_ZONE'))flows.push('search_to_bench');
 if(commands.includes('SEARCH_DECK')&&commands.includes('ADD_TO_HAND'))flows.push('search_to_hand');
 if(commands.includes('DRAW'))flows.push('draw');
 if(commands.includes('ATTACH_ENERGY'))flows.push('accelerate');
 if(commands.includes('MOVE_DAMAGE_COUNTERS')||commands.includes('PLACE_DAMAGE_COUNTERS'))flows.push('counters');
 if(commands.includes('SWITCH'))flows.push('switch');
 const flow=raw.type==='bench_basic'?'hand_to_bench':raw.type==='attach_energy'?'manual_attach':
  raw.type==='evolve'?'evolve':raw.type==='attach_tool'?'equip':raw.type==='retreat'?'retreat':flows.length?flows.sort().join('+'):purpose.move[1];
 const discard=raw.selections?.discard??raw.selections?.discardCards;
 // Only coarse resource costs and flow; never expose selections, card IDs,
 // exact hidden hand composition, or a newly invented player's intention.
 return {...purpose,flow,discardCost:Array.isArray(discard)?Math.min(4,discard.length):0,
  retreatCost:raw.type==='retreat'&&Array.isArray(raw.energyIds)?Math.min(8,raw.energyIds.length):0,
  supporterSlot:raw.type==='play_supporter'};
}
export function adjacentOrderPairs(rows,limit=8,perKind=1){
 const used=new Map(),out=[];
 for(let i=0;i+1<rows.length&&out.length<limit;i++){
  const a=rows[i],b=rows[i+1];
  if(!a||!b||a.timedOut||b.timedOut||a.actor!==b.actor||a.root?.turnNumber!==b.root?.turnNumber||
   !Number.isSafeInteger(a.root?.referenceActionSequence)||b.root?.referenceActionSequence!==a.root.referenceActionSequence+1||
   !prep.has(a.after?.type)||!prep.has(b.after?.type)||pending(a.root)||pending(b.root))continue;
  // Diversity before knowing the outcome: do not cherry-pick good pairs.
  const key=sampleKey(a,b),n=used.get(key)??0;if(n>=perKind)continue;used.set(key,n+1);out.push([i,i+1]);
 }
 return out;
}

export async function reviewActionOrder(E,first,second,{maxSteps=36,seeds=[173,941]}={}){
 const result=(status,reason,rest={})=>({status,reason,turn:first.root?.turnNumber,first:first.after?.type,second:second.after?.type,...rest});
 if(!adjacentOrderPairs([first,second],1).length)return result('held','not_consecutive_actual_preparation');
 const root=first.root,who=first.actor;
 const ar=first.rawAction?copy(first.rawAction):await resolveReplayAction(E,root,who,first.after),br=second.rawAction?copy(second.rawAction):await resolveReplayAction(E,second.root,who,second.after);
 if(!ar||!br)return result('held','unmapped_actually_played_action');
 const a=intent(root,who,ar),b=intent(second.root,who,br);if(!a||!b||eq(a,b))return result('held','no_distinct_physical_intent');
 // Prove the archived first action really yields the second root.
 const actual=isolated(E,root);if(!actual)return result('held','invalid_root');
 if(execute(actual,who,a).error||!eq(actual.state,second.root))return result('held','historical_transition_mismatch');
 if(!attempt(actual,who,b))return result('held','historical_second_illegal');
 const purposes={first:describeOrderPurpose(E,first,ar),second:describeOrderPurpose(E,second,br)};
 const initial=isolated(E,root);
 const initialB=attempt(initial,who,b);
 if(!initialB){
  // Direct dependency: the recorded second action is not legal at the
  // original root. This does not prove the whole action pair globally best.
  return result('dependency','second_action_requires_prior_state',{purposes});
 }
 // For a preference between two actually interchangeable legal moves,
 // describe both at the common initial root. The second recorded action's
 // post-first readiness must not be mistaken for an initial condition.
 const rootPurposes={first:purposes.first,second:describeOrderPurpose(E,{...second,root,after:initialB},initialB)};
 const reverse=isolated(E,root);
 if(execute(reverse,who,b).error)return result('held','reverse_first_rejected',{purposes,rootPurposes});
 if(pending(reverse.state))return result('held','reverse_pending_choice',{purposes,rootPurposes});
 if(!attempt(reverse,who,a))return result('dependency','reverse_order_loses_first_action',{purposes,rootPurposes});
 if(!Array.isArray(seeds)||seeds.length!==2||new Set(seeds).size!==2)return result('held','invalid_scenario_seeds',{purposes,rootPurposes});
 const outcomes=[];
 for(const seed of seeds){
  const [forward,backward]=[await sequence(E,root,who,a,b,seed,maxSteps),await sequence(E,root,who,b,a,seed,maxSteps)];
  // Missing/randomly unavailable actions are not a directional verdict.
  if(forward.error||backward.error){outcomes.push({forwardError:forward.error??null,reverseError:backward.error??null});continue;}
  const evaluation=compareReplayBranches(forward,backward);
  outcomes.push({direction:evaluation.direction,evaluation,forwardSteps:forward.steps+1,reverseSteps:backward.steps+1});
 }
 const d=outcomes[0].direction;
 if(d===undefined||d===null||!outcomes.every(x=>x.direction===d))return result('held','unresolved_or_scenario_disagreement',{purposes,rootPurposes,outcomes});
 return result(d>0?'recorded_better':d<0?'reversed_better':'equal',d===0?'equal_measured_outcomes':'consistent_order_benefit',{purposes,rootPurposes,outcomes});
}


// Adapter for the EXISTING post-match canonical archive (human OR AI).
// It adds no record fields and makes no new database/approval call. The raw
// action is only replayed locally, never serialized in the evidence.
// A root that cannot reproduce its exact recorded transition is held.
export async function reviewRecordedActionOrder(E,first,second,options={}){
 const held=reason=>({status:'held',reason,source:'actual_adjacent'});
 if(!first?.beforeState||!first.afterState||!second?.beforeState||!second.afterState||
  first.playerId!==second.playerId||second.sequence!==first.sequence+1||
  first.legality!=='LEGAL'||second.legality!=='LEGAL'||!first.result?.ok||!second.result?.ok||
  !eq(first.afterState,second.beforeState))return held('nonadjacent_or_unverified_archive');
 // Verify the recorded second transition too, before calling the common
 // two-order evaluator. Do not reconstruct missing live random outcomes.
 const box=isolated(E,second.beforeState),b=intent(second.beforeState,second.playerId,second.action);
 if(!box||!b||execute(box,second.playerId,b).error||!eq(box.state,second.afterState))return held('historical_second_transition_mismatch');
 const row=step=>({root:step.beforeState,actor:step.playerId,after:step.action,rawAction:step.action,timedOut:false});
 return reviewActionOrder(E,row(first),row(second),options);
}
// Compact hypothesis for the SINGLE shared approval pipeline. A directional
// finding is relative to these two sequences only; a legal dependency is
// NOT evidence that this sequence is the globally best play.
export const orderDescriptor=x=>({action:x.move[0],goal:x.move[1],flow:x.flow,role:x.move[2],position:x.move[3],
 readiness:x.move[4],impact:x.move[5],discardCost:x.discardCost,retreatCost:x.retreatCost,supporterSlot:x.supporterSlot});
export function orderEvidence(report){
 const {first,second}=report.rootPurposes??report.purposes??{};
 if(report.source==='counterfactual_opportunity'&&report.status!=='reversed_better')return null;
 if(!first||!second||!['recorded_better','reversed_better','dependency'].includes(report.status))return null;
 const descriptor=orderDescriptor;
 const a=descriptor(first),b=descriptor(second);
 if(eq(a,b))return null; // no meaningful transferable distinction
 const preferred=report.status==='reversed_better'?[b,a]:[a,b];
 return {source:report.source??'actual_adjacent',kind:report.status==='dependency'?'legal_dependency':report.source==='counterfactual_opportunity'?'preserve_opportunity':'relative_order',
  preferred,context:first.context,reason:report.reason,
  directions:report.outcomes?.map(x=>x.direction)??[],
  evaluation:compactComparison(report.outcomes,report.status==='recorded_better'?1:report.status==='reversed_better'?-1:0)};
}
export function summarizeOrderEvidence(records){
 const votes=new Map();
 for(const r of records){
  const evidence=orderEvidence(r.report);if(!evidence)continue;
  const {source,kind,preferred,context}=evidence,k=JSON.stringify({source,kind,preferred,context});
  const v=votes.get(k)??{evidence,matches:new Set()};v.matches.add(r.matchKey);votes.set(k,v);
 }
 return [...votes.values()].filter(v=>{
  const e=v.evidence,reverse=JSON.stringify({source:e.source,kind:e.kind,preferred:[...e.preferred].reverse(),context:e.context});
  return !votes.has(reverse);
 }).map(v=>({...v.evidence,independentMatches:v.matches.size,approved:false}));
}

// Independent counterfactual lane: for a real selected first action,
// ask the existing common ranker for a different currently legal
// preparation action. Both orders must execute the SAME two actions.
// The second move was not necessarily played historically: never combine
// this result with actual adjacent-order counts or label the live move bad.
export async function reviewChallengerOrder(E,row,{maxSteps=36,seeds=[173,941]}={}){
 const root=row.root,who=row.actor,first=row.after;
 const held=reason=>({status:'held',reason,turn:root?.turnNumber,first:first?.type,source:'counterfactual_order'});
 if(row.timedOut||!prep.has(first?.type)||pending(root))return held('unsupported_actual_first');
 if(!Array.isArray(seeds)||seeds.length!==2||new Set(seeds).size!==2)return held('invalid_scenario_seeds');
 const q=E.getAIPolicyOptions(root,who);
 const incumbent=q.legalActions.find(a=>eq(a,first));
 if(!incumbent||q.truncated)return held('actual_first_unmapped');
 const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(incumbent))return held('terminal_safety_guard');
 const menu=gate.actions.filter(a=>a!==incumbent&&prep.has(a.type)&&a.type!==incumbent.type);
 if(!menu.length)return held('no_distinct_preparation_challenger');
 const proposed=E.chooseStrategicCandidate({...q,legalActions:menu},false);
 const alternative=menu.find(a=>eq(a,proposed));if(!alternative)return held('challenger_unmapped');
 const ar=await resolveReplayAction(E,root,who,incumbent),br=await resolveReplayAction(E,root,who,alternative);
 if(!ar||!br)return held('canonical_action_unmapped');
 const a=intent(root,who,ar),b=intent(root,who,br);if(!a||!b||eq(a,b))return held('no_distinct_physical_intent');
 const purposes={first:describeOrderPurpose(E,row,ar),second:describeOrderPurpose(E,{...row,after:alternative},br)};
 const outcomes=[];
 for(const seed of seeds){
  const forward=await sequence(E,root,who,a,b,seed,maxSteps),backward=await sequence(E,root,who,b,a,seed,maxSteps);
  if(forward.error||backward.error){outcomes.push({forwardError:forward.error??null,reverseError:backward.error??null});continue;}
  const evaluation=compareReplayBranches(forward,backward);
  outcomes.push({direction:evaluation.direction,evaluation,forwardSteps:forward.steps+1,reverseSteps:backward.steps+1});
 }
 const d=outcomes[0]?.direction,consistent=d!==undefined&&d!==null&&outcomes.length===2&&outcomes.every(x=>x.direction===d);
 return {source:'counterfactual_order',turn:root.turnNumber,first:first.type,second:alternative.type,purposes,rootPurposes:purposes,outcomes,
  status:consistent?(d>0?'recorded_better':d<0?'reversed_better':'equal'):'held',
  reason:consistent?(d===0?'equal_measured_outcomes':'consistent_order_benefit'):'unresolved_or_scenario_disagreement'};
}

// A more serious order error is losing a legal action altogether (for
// example using a hand-reset effect before a useful hand action). Compare
// the actual first action's natural continuation against doing a legal
// challenger first AND retaining the actual first action. This is NOT a
// same-two-actions swap and is reported in its own evidence category.
export async function discoverLostOpportunity(E,row,{maxCandidates=8,maxSteps=36,seeds=[173,941]}={}){
 const root=row.root,who=row.actor,first=row.after;
 const held=reason=>({status:'held',reason,turn:root?.turnNumber,first:first?.type,source:'counterfactual_opportunity'});
 if(row.timedOut||pending(root)||!prep.has(first?.type)||!Array.isArray(seeds)||seeds.length!==2||new Set(seeds).size!==2)return held('unsupported_actual_first');
 const q=E.getAIPolicyOptions(root,who),incumbent=q.legalActions.find(a=>eq(a,first));
 if(!incumbent||q.truncated)return held('actual_first_unmapped');
 const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(incumbent))return held('terminal_safety_guard');
 const ar=await resolveReplayAction(E,root,who,incumbent),a=ar&&intent(root,who,ar);
 if(!a)return held('actual_first_unmapped');
 const actual=isolated(E,root);if(!actual||execute(actual,who,a).error||pending(actual.state)||actual.state.status!=='active')return held('actual_first_incomplete');
 const alternatives=gate.actions.filter(b=>b!==incumbent&&prep.has(b.type));
 if(!alternatives.length)return held('no_other_preparation_action');
 // The common ranker suggests a strong alternative; then consider
 // distinct mechanism classes in legal menu order. No named-card rules.
 const suggested=E.chooseStrategicCandidate({...q,legalActions:alternatives},false);
 const menu=[...alternatives.filter(b=>eq(b,suggested)),...alternatives.filter(b=>!eq(b,suggested))];
 let examined=0;
 for(const alternative of menu){
  if(examined>=maxCandidates)break;examined++;
  const br=await resolveReplayAction(E,root,who,alternative),b=br&&intent(root,who,br);
  if(!b||attempt(actual,who,b))continue; // still available after A
  const opposite=isolated(E,root);if(!opposite||execute(opposite,who,b).error||!attempt(opposite,who,a))continue;
  const purposes={first:describeOrderPurpose(E,row,ar),second:describeOrderPurpose(E,{...row,after:alternative},br)};
  const outcomes=[];
  for(const seed of seeds){
   // The lost opportunity must survive each common scenario too. A
   // different random draw that happens to restore B is not evidence.
   const forward=isolated(E,root,seed),reverse=isolated(E,root,seed);
   if(!forward||!reverse||execute(forward,who,a).error||pending(forward.state)||attempt(forward,who,b)||
    execute(reverse,who,b).error||!attempt(reverse,who,a)){
    outcomes.push({forwardError:'lost_opportunity_not_reproduced',reverseError:null});continue;
   }
   const baseline=await evaluateReplayBranch(E,root,who,ar,seed,maxSteps);
   const alternativeSequence=await sequence(E,root,who,b,a,seed,maxSteps);
   if(baseline.error||alternativeSequence.error){outcomes.push({forwardError:baseline.error??null,reverseError:alternativeSequence.error??null});continue;}
   const evaluation=compareReplayBranches(baseline,alternativeSequence);
   outcomes.push({direction:evaluation.direction,evaluation,forwardSteps:baseline.steps,reverseSteps:alternativeSequence.steps+1});
  }
  const d=outcomes[0]?.direction,consistent=d!==undefined&&d!==null&&outcomes.length===2&&outcomes.every(x=>x.direction===d);
  return {source:'counterfactual_opportunity',turn:root.turnNumber,first:first.type,second:alternative.type,purposes,rootPurposes:purposes,outcomes,examined,
   status:consistent?(d>0?'recorded_better':d<0?'reversed_better':'equal'):'held',
   reason:consistent?'lost_action_compare':'unresolved_or_scenario_disagreement'};
 }
 return {...held('no_preservable_lost_action'),examined};
}

// Repeated effect-flow dependencies across decks are useful training
// material even when their exact tactical contexts differ. Keep the
// condition "second action not legal at that root"; never convert them
// into an unconditional order rule.
export function dependencyFamilies(records){
 const groups=new Map();
 for(const r of records){
  if(r.report.status!=='dependency')continue;
  const a=r.report.purposes?.first,b=r.report.purposes?.second;
  if(!a||!b)continue;
  const k=JSON.stringify([a.flow,b.flow,r.report.reason]);
  const v=groups.get(k)??{before:a.flow,after:b.flow,condition:r.report.reason,matches:new Set(),observations:0};
  v.matches.add(r.matchKey);v.observations++;groups.set(k,v);
 }
 return [...groups.values()].map(({matches,...v})=>({...v,independentMatches:matches.size,approved:false}))
  .sort((a,b)=>b.independentMatches-a.independentMatches||b.observations-a.observations||a.before.localeCompare(b.before));
}
