// Existing #575 canonical archive -> tactical evidence for the ONE shared
// learner. Offline/shadow only; no storage, network, policy or vote writes.
// Checkpoints contain bounded evidence and a cursor, never a board or action.
import {humanResearchSteps} from './learning-client.mjs';
import {reviewRecordedActionOrder,orderEvidence,describeOrderPurpose,orderDescriptor} from './action-order-review.mjs';
import {gustTargetEvidence,relativeGustEvidence} from './opponent-target-evidence.mjs';
import {resolveReplayAction,validateTrial,reviewPosition} from './human-exact-review.mjs';
import {safeObservation,strategicLearningGuard,validMoveProfile,describeExactMove} from './learning-policy-runtime.mjs';
import {compactComparison} from './tactical-comparison-metrics.mjs';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const keyOf=v=>JSON.stringify(canonical(v));
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(keyOf(v)))),b=>b.toString(16).padStart(2,'0')).join('');
const prep=new Set(['bench_basic','attach_energy','evolve','use_ability','play_item','play_supporter','play_stadium','attach_tool','retreat']);
const actorOf=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const held=reason=>({status:'held',reason,evidence:[]});
const count=(o,k)=>o[k]=(o[k]||0)+1;
function exactTransition(E,s){
 let g=structuredClone(s.beforeState);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
 return port.loadGame(g).ok&&port.canDispatch(s.playerId,s.action)&&port.dispatch(s.playerId,structuredClone(s.action)).ok&&eq(g,s.afterState);
}
export async function reviewRecordedGust(E,reader,s,{maxTargets=3,maxSteps=36}={}){
 if(!s?.beforeState||!s.afterState||!s.result?.ok||s.legality!=='LEGAL'||actorOf(s.beforeState)!==s.playerId||
 !['play_supporter','play_item'].includes(s.action?.type))return held('unsupported_recorded_action');
 const root=s.beforeState,who=s.playerId,q=E.getAIPolicyOptions(root,who);
 if(q.truncated||q.observation.turnPlayer!==who)return held('legal_menu_truncated_or_pending');
 const choices=q.legalActions.filter(a=>gustTargetEvidence(reader,q,a));
 if(choices.length<2)return held('no_distinct_gust_targets');
 let actual=null;
 for(const a of choices){if(eq(await resolveReplayAction(E,root,who,a),s.action)){actual=a;break;}}
 if(!actual||!exactTransition(E,s))return held('historical_transition_mismatch');
 const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(actual))return held('terminal_safety_guard');
 const alternatives=choices.filter(a=>a!==actual&&gate.actions.includes(a)&&
 a.cardId===actual.cardId&&!eq(a.selections?.bench,actual.selections?.bench));
 if(!alternatives.length)return held('no_distinct_safe_gust_targets');
 const counts={},evidence=[];
 for(const a of alternatives.slice(0,maxTargets)){
  const result=await validateTrial(E,{beforeState:root,playerId:who,liveCoins:true},{changed:true,before:actual,after:a},{maxSteps});
  count(counts,result.status);const v=relativeGustEvidence(reader,q,actual,a,result);if(v)evidence.push(v);
 }
 return {status:'compared',counts,evidence,compared:Math.min(maxTargets,alternatives.length),remaining:Math.max(0,alternatives.length-maxTargets)};
}
function exactPair(source,target,outcomes,direction){
 if(!validMoveProfile(source)||!validMoveProfile(target)||eq(source,target))return null;
 const axes=['prizes','reply_prize_risk','readiness','enemy_readiness','primary_route_preparation','backup_route_preparation','evolution','material','damage','board','lock'];
 const proof=compactComparison(outcomes,direction).map(o=>[
  o.reasons.includes('terminal_outcome')?1:2,
  o.metrics.filter(m=>axes.includes(m.axis)&&Number.isSafeInteger(m.delta)&&m.delta!==0)
   .sort((a,b)=>axes.indexOf(a.axis)-axes.indexOf(b.axis)).slice(0,6)
   .map(m=>[axes.indexOf(m.axis),m.phase==='reply'?0:1,m.delta])
 ]);
 if(proof.length!==2||proof.some(([reason,metrics])=>reason===2&&!metrics.some(m=>m[2]>0)))return null;
 const pair=[...(direction===1?[source,target]:[target,source]),proof];
 if(pair[0][0]===4||pair.slice(0,2).some(x=>x[0]<1||x[0]>8))return null;
 return pair;
}
// Full-menu comparison in small restartable chunks. Unlike the quick probe,
// this can find an actually better move even when it is not the static
// teacher's highest-ranked alternative.
export async function reviewRecordedMoveChunk(E,s,{maxSteps=36,maxAlternatives=2,previous=null}={}){
 if(!s?.beforeState||!s.afterState||!s.result?.ok||s.legality!=='LEGAL'||actorOf(s.beforeState)!==s.playerId||
    !safeObservation(E.getAIPolicyOptions(s.beforeState,s.playerId).observation,s.playerId)||
    (!previous&&!exactTransition(E,s)))return {complete:true,status:'unknown',reason:'unverifiable_root',compared:0,total:0,counts:{},progress:null,pairs:[]};
 const pairs=[];
 const result=await reviewPosition(E,{...s,liveCoins:true},{maxSteps,maxAlternatives,previous,compactOnly:true,
  onMeasuredPair({input,selected,alternative,direction,outcomes}){
   const rejected=direction===1?alternative:selected,preferred=direction===1?selected:alternative;
   if(!prep.has(rejected.type)||!prep.has(preferred.type))return;
   const gate=E.publicTerminalSafety(input.observation,s.playerId,input.legalActions,{expired:()=>false});
   if(gate.win||!gate.actions.includes(rejected)||!gate.actions.includes(preferred)||
    !strategicLearningGuard(input,rejected,preferred,{},E).allow)return;
   const pair=exactPair(describeExactMove(input.observation,alternative,E),describeExactMove(input.observation,selected,E),outcomes,direction);
   if(pair)pairs.push({pair,incumbentBad:direction===-1});
  }});
 return {complete:result.complete,status:result.status,reason:result.reason,compared:result.compared??0,total:result.alternativeCount??0,
  counts:result.counts??{},progress:result.progress??null,pairs};
}
// Measure ordinary decisions at their real recorded root. Return only
// numeric relative pairs; no labels for untested alternatives or private state.
export async function reviewRecordedMovePair(E,s,{maxSteps=36}={}){
 const root=s.beforeState,who=s.playerId,q=E.getAIPolicyOptions(root,who);
 if(q.truncated||!safeObservation(q.observation,who)||!exactTransition(E,s))return held('unverifiable_root');
 let actual=null;
 for(const a of q.legalActions.filter(a=>a.type===s.action.type)){
  if(eq(await resolveReplayAction(E,root,who,a),s.action)){actual=a;break;}
 }
 if(!actual)return held('unmapped_incumbent');
 const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(actual))return held('terminal_safety_guard');
 const candidates=gate.actions.filter(a=>a!==actual&&prep.has(a.type)&&strategicLearningGuard(q,actual,a,{},E).allow);
 if(!candidates.length)return held('no_distinct_safe_candidate');
 const preferred=E.chooseStrategicCandidate({...q,legalActions:candidates},false);
 const ordered=[preferred,...candidates].filter((a,i,v)=>a&&candidates.includes(a)&&v.indexOf(a)===i);
 const source=describeExactMove(q.observation,actual,E),pairs=[],counts={};
 for(const alt of ordered.slice(0,2)){
  const target=describeExactMove(q.observation,alt,E);
  if(!validMoveProfile(source)||!validMoveProfile(target)||eq(source,target))continue;
  const v=await validateTrial(E,{...s,liveCoins:true},{changed:true,before:actual,after:alt},{maxSteps});
  count(counts,v.status);
  if(v.status!=='improved'&&v.status!=='regressed')continue;
  const direction=v.status==='improved'?1:-1;
  const pair=exactPair(source,target,v.outcomes,direction);
  // incumbentBad records whether the recorded move is the pair's worse
  // side (following the pair would change this decision). PR #582's
  // supplement dropped this flag for quick-probe pairs; the bundled
  // qualification gate needs it, so it is carried explicitly here.
  if(pair)pairs.push({pair,incumbentBad:v.status==='improved'});
 }
 return {status:'compared',counts,evidence:[],pairs};
}
// Deck fingerprints of one archived match, in the summary's own terms:
// sha256 of the JSON of each side's opening.decks entry (print/count
// pairs sorted by print), so the research side can recompute the same
// values from the source record's opening block and compare. Returns
// null when either side's composition cannot be fully identified.
const exactPrintId=c=>{const n=Number(c?.evolutionCards?.at(-1)?.validationReference?.officialCardId??c?.validationReference?.officialCardId??c?.officialCardId);return Number.isSafeInteger(n)&&n>=1&&n<=9999999?n:0;};
export async function deckFingerprints(initial){
 if(!initial||!Array.isArray(initial.players))return null;
 const out=[];
 for(const id of ['you','ai']){
  const p=initial.players.find(x=>x.id===id);if(!p)return null;
  const cards=[];const add=c=>{if(!c||typeof c!=='object')return;cards.push(c);for(const k of ['energyCards','tools','evolutionCards'])for(const ch of c[k]||[])add(ch);};
  for(const c of p.deck||[])cards.push(c);
  for(const c of p.hand||[])cards.push(c);
  for(const c of p.prizeCards||[])cards.push(c);
  for(const c of p.discard||[])cards.push(c);
  add(p.active);for(const c of p.bench||[])add(c);
  if(cards.length!==60||cards.some(c=>!exactPrintId(c)))return null;
  const counts=new Map();
  for(const c of cards)counts.set(exactPrintId(c),(counts.get(exactPrintId(c))||0)+1);
  out.push(await digest([...counts.entries()].sort((a,b)=>a[0]-b[0])));
 }
 return out;
}
// Preserve the difference between a legal dependency and a measured order
// preference. A sampled gust comparison is relative, never a full-menu label.
function wrapOrder(report){
 const e=orderEvidence(report);
 if(!e)return {status:report.status,reason:report.reason,evidence:[]};
 if(e.kind!=='legal_dependency'&&(!Array.isArray(e.directions)||e.directions.length!==2||
 !e.directions.every(d=>d===(report.status==='recorded_better'?1:-1))))return held('unverified_order_direction');
 return {status:report.status,reason:report.reason,evidence:[{...e,approved:false}]};
}
// Fixed sample selection, prior to observing outcomes. Every sample taken
// uses the exact archived event. Unselected events are counted, not called
// understood. Archive gaps cannot become a preference or an approval.
export function tacticalPlan(E,steps,{limit=12}={}){
 const order=[],gust=[],seen=new Set();let eligible=0;
 for(let i=0;i<steps.length;i++){
  const a=steps[i],b=steps[i+1];
  if(b&&a.sequence+1===b.sequence&&a.playerId===b.playerId&&a.beforeState.turnNumber===b.beforeState.turnNumber&&prep.has(a.action.type)&&prep.has(b.action.type)){
   eligible++;const key='order:'+a.playerId+':'+a.action.type+'>'+b.action.type;
   if(!seen.has(key)){seen.add(key);order.push({kind:'order',index:i});}
  }
  if(['play_supporter','play_item'].includes(a.action.type)){
   const p=a.beforeState.players.find(x=>x.id===a.playerId);
   const card=p?.hand?.find(c=>(c.id??c.cardId)===a.action.cardId)??p?.hand?.[a.action.cardIndex];
   if(card&&E.getReferenceEffectRecord(card)?.mainPlan?.commands?.includes('FORCE_SWITCH')){
    eligible++;gust.push({kind:'gust',index:i});
   }
  }
 }
 // Allocate roughly half the finite sample to each category, with actual
 // force-switch choices first; never consume the sample on unrelated items.
 const tasks=[];while(tasks.length<limit&&(order.length||gust.length)){
  if(gust.length)tasks.push(gust.shift());
  if(tasks.length<limit&&order.length)tasks.push(order.shift());
 }
 return {tasks,eligible};
}
export async function analyzeTacticalArchive(E,reader,packed,{engineVersion,limit=12,chunk=2,checkpoint=null,maxSteps=36,exactEnabled=false,exactPassLimit=24}={}){
 if(typeof engineVersion!=='string'||!engineVersion||!Number.isInteger(limit)||limit<1||limit>64||
 !Number.isInteger(chunk)||chunk<1||chunk>16||!Number.isInteger(exactPassLimit)||exactPassLimit<1||exactPassLimit>24)throw Error('invalid research bounds');
 if(!packed||packed.version!==1||packed.missing||!packed.initial)return {complete:true,approved:false,status:'held',reason:packed?.missing||'missing_archive',evidence:[]};
 let steps;try{steps=[...humanResearchSteps(packed,true)];}catch{return {complete:true,approved:false,status:'held',reason:'invalid_archive',evidence:[]};}
 const planned=tacticalPlan(E,steps,{limit}),tasks=planned.tasks;
 const eligible=planned.eligible;
 // Fixed, top-level action-type sample for the exact same-board
 // comparison (PR #582 parts port). The exact stream is a separate list
 // with its own checkpoint cursor: it never enters the tactical task
 // list, so the tactical summary below (eligible, selected, processed,
 // counts, reasons, evidence) is exactly what it was before this stream
 // existed, and exact outcomes are accounted separately in the
 // checkpoint (exactCounts/exactReasons). The pairs stay local until
 // the client bundles them into a later ordinary record's exact block.
 const moveTasks=[];
 if(exactEnabled){
  const kinds=new Set(),picked=new Set();
  const sample=(i)=>{
   const a=steps[i];if(picked.has(i)||!prep.has(a.action.type))return;
   const p=a.beforeState.players.find(p=>p.id===a.playerId),o=a.beforeState.players.find(p=>p.id!==a.playerId);
   // Different prize pressure and developed boards are different contexts,
   // even for the same action type. No turn-number or card-name rules.
   const pressure=Math.min(p?.prizes??6,o?.prizes??6)<=2?'close':Math.min(p?.prizes??6,o?.prizes??6)<6?'race':'setup';
   const occupied=(p?.bench?.length??0)>=3?'wide':'narrow';
   const k=[a.playerId,a.action.type,pressure,occupied].join(':');
   if(kinds.has(k))return;kinds.add(k);picked.add(i);
   moveTasks.push(i);
  };
  for(let i=0;i<steps.length&&picked.size<4;i++)sample(i);
  for(let i=steps.length-1;i>=0&&picked.size<8;i--)sample(i);
 }
 const key=await digest({version:1,engineVersion,limit,maxSteps,packed,...(exactEnabled?{exactEnabled:true,exactVersion:3}:{})});
 if(exactEnabled&&checkpoint&&checkpoint.exactVersion!==3)checkpoint=null;
 if(checkpoint&&(checkpoint.key!==key||checkpoint.version!==1||!Number.isInteger(checkpoint.cursor)||checkpoint.cursor<0||checkpoint.cursor>tasks.length))throw Error('checkpoint archive/engine mismatch');
 const cp=checkpoint?structuredClone(checkpoint):{version:1,key,cursor:0,counts:{},reasons:{},evidence:[],comparedTargets:0,uncomparedTargets:0};
 if(exactEnabled){cp.exactVersion=3;if(!Number.isInteger(cp.exactCursor)||cp.exactCursor<0||cp.exactCursor>moveTasks.length)cp.exactCursor=0;}
 const end=Math.min(tasks.length,cp.cursor+chunk);
 for(;cp.cursor<end;cp.cursor++){
  const task=tasks[cp.cursor],a=steps[task.index];let report;
  if(task.kind==='order')report=wrapOrder(await reviewRecordedActionOrder(E,a,steps[task.index+1],{maxSteps}));
  else report=await reviewRecordedGust(E,reader,a,{maxSteps});
  count(cp.counts,task.kind+':'+report.status);
  if(report.reason)count(cp.reasons,report.reason);
  if(task.kind==='gust'){
   for(const [k,v] of Object.entries(report.counts||{}))cp.counts['gust_target:'+k]=(cp.counts['gust_target:'+k]||0)+v;
   if(report.counts?.regressed)count(cp.counts,'gust_position:incumbent_relatively_better');
   if(report.counts?.improved)count(cp.counts,'gust_position:alternative_relatively_better');
  }
  cp.comparedTargets+=report.compared||0;cp.uncomparedTargets+=report.remaining||0;
  // De-duplicate repeated identical evidence from this match; approval
  // deliberately absent. Only digest and abstract fields are returned.
  for(const e of report.evidence){if(!cp.evidence.some(x=>eq(x,e)))cp.evidence.push(e);}
 }
 // Exact phase starts only after completing the unchanged tactical stream.
 // Production workers use one comparison pass per durable checkpoint;
 // the optional offline batch size does not affect sampling, labels or
 // checkpoint keys. The aggregate resumes without repeating prior passes.

 if(exactEnabled&&cp.cursor===tasks.length){
  let passes=0;
  while(cp.exactCursor<moveTasks.length&&passes<exactPassLimit){
   const r=await reviewRecordedMoveChunk(E,steps[moveTasks[cp.exactCursor]],{maxSteps,maxAlternatives:2,previous:cp.moveProgress??null});
   passes++;
   const list=cp.exactPairs??(cp.exactPairs=[]),bad=cp.exactBad??(cp.exactBad=[]);
   // Prioritize observed mistakes over confirmations of already-good moves.
   for(const {pair,incumbentBad} of r.pairs){
    const k=keyOf(pair.slice(0,2));let i=list.findIndex(x=>keyOf(x.slice(0,2))===k);
    if(i>=0){if(incumbentBad&&!bad.includes(k))bad.push(k);continue;}
    if(incumbentBad){
     while(list.length&&(list.length>=32||JSON.stringify([...list,pair]).length>=3800)){
      i=list.findLastIndex(x=>!bad.includes(keyOf(x.slice(0,2))));if(i<0)break;list.splice(i,1);
     }
    }
    if(list.length<32&&JSON.stringify([...list,pair]).length<3800){list.push(pair);if(incumbentBad)bad.push(k);}
   }
   if(!r.complete){cp.moveProgress=r.progress;continue;}
   delete cp.moveProgress;
   const ec=cp.exactCounts??(cp.exactCounts={});count(ec,r.status);
   if(r.reason){const er=cp.exactReasons??(cp.exactReasons={});count(er,r.reason);}
   cp.moveAlternatives=(cp.moveAlternatives||0)+(r.compared||0);
   cp.exactCursor++;
  }
 }
 const exactOut={};
 if(exactEnabled){
  const list=cp.exactPairs??[],bad=new Set(cp.exactBad??[]);
  exactOut.exactPairs=list;
  exactOut.exactBad=list.flatMap((p,i)=>bad.has(keyOf(p.slice(0,2)))?[i]:[]);
  exactOut.exactDecks=await deckFingerprints(packed.initial);
 }
 return {complete:cp.cursor===tasks.length&&(!exactEnabled||cp.exactCursor>=moveTasks.length),approved:false,status:'shadow_only',steps:steps.length,eligible,selected:tasks.length,unselected:eligible-tasks.length,
  processed:cp.cursor,counts:cp.counts,reasons:cp.reasons,...exactOut,comparedTargets:cp.comparedTargets,uncomparedTargets:cp.uncomparedTargets,evidence:cp.evidence,checkpoint:cp};
}

// Offline handoff to the existing learner's future stage 3. Keep condition
// and measured preference separate; conflicting observations are not votes.
// Only count each source match once, and keep match identity local.
export function collectTacticalHypotheses(reports){
 const groups=new Map();
 for(const r of reports){
  if(!r?.report?.complete||r.report.approved!==false||r.report.status!=='shadow_only'||typeof r.matchKey!=='string'||!r.matchKey)continue;
  for(const e of r.report.evidence){
   if(e.approved!==false)continue;
   let sides,context,kind=e.kind,source=e.source??'gust_target';
   if(kind==='relative_gust_target'){
    sides=[e.preferred,e.rejected];
    const shared=c=>c&&({ownActiveRemaining:c.ownActiveRemaining,ownPrizes:c.ownPrizes,opponentPrizes:c.opponentPrizes});
    context=shared(e.preferred?.context);if(!context||!eq(context,shared(e.rejected?.context)))continue;
    // alternativeLethal is target-dependent; keep it on each side.
   }
   else if(['relative_order','legal_dependency','preserve_opportunity'].includes(kind)){sides=e.preferred;context=e.context;}
   else continue;
   if(!Array.isArray(sides)||sides.length!==2||eq(sides[0],sides[1])||!context)continue;
   if(kind==='legal_dependency'){if(e.directions?.length!==0)continue;}
   else if(e.directions?.length!==2||!e.directions.every(d=>d===e.directions[0])||![1,-1].includes(e.directions[0]))continue;
   const scope={kind,source,context,condition:kind==='legal_dependency'?e.reason:null};
   const key=keyOf({scope,sides}),reverse=keyOf({scope,sides:[sides[1],sides[0]]});
   const v=groups.get(key)??{evidence:e,reverse,matches:new Set()};v.matches.add(r.matchKey);groups.set(key,v);
  }
 }
 const hypotheses=[],conflicts=[];
 for(const [key,v] of groups){
  if(groups.has(v.reverse)){conflicts.push(key);continue;}
  hypotheses.push({evidence:v.evidence,independentMatches:v.matches.size,eligibleForIndependentReview:v.matches.size>=2,approved:false});
 }
 return {hypotheses,conflictingDirections:conflicts.length,approved:0};
}

// Research-only candidate screening on another recorded exact root. Never
// treat a legal dependency as a behavioural preference. All matched proposals
// must agree; the existing strategic and terminal guards still have veto.
// Return actual menu objects, not a new rule or a live approval.
export async function screenTacticalShadow(E,reader,step,hypotheses){
 const root=step.beforeState,who=step.playerId,q=E.getAIPolicyOptions(root,who);
 const unchanged=reason=>({changed:false,reason});
 if(q.truncated||!safeObservation(q.observation,who)||!exactTransition(E,step))return unchanged('unverifiable_root');
 let base=null;
 for(const a of q.legalActions.filter(a=>a.type===step.action.type)){
  if(eq(await resolveReplayAction(E,root,who,a),step.action)){base=a;break;}
 }
 if(!base)return unchanged('unmapped_incumbent');
 const gate=E.publicTerminalSafety(q.observation,who,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(base))return unchanged('terminal_safety_guard');
 const proposed=new Set();
 const rootRow={root,actor:who,after:base};
 const fromGust=gustTargetEvidence(reader,q,base);
 let fromOrder=null;
 if(prep.has(base.type)){const p=describeOrderPurpose(E,rootRow,step.action);if(p)fromOrder={descriptor:orderDescriptor(p),context:p.context};}
 for(const h of hypotheses){
  const e=h.evidence;if(e?.approved!==false||h.approved!==false||e.directions?.length!==2||
   !e.directions.every(d=>d===e.directions[0])||![1,-1].includes(e.directions[0]))continue;
  if(e.kind==='relative_gust_target'&&fromGust&&eq(fromGust,e.rejected)){
   for(const a of gate.actions){if(a!==base&&a.cardId===base.cardId&&eq(gustTargetEvidence(reader,q,a),e.preferred))proposed.add(a);}
  }else if(e.kind==='relative_order'&&fromOrder&&eq(fromOrder.context,e.context)&&eq(fromOrder.descriptor,e.preferred?.[1])){
   for(const a of gate.actions){
    if(a===base||!prep.has(a.type)||a.type!==e.preferred?.[0]?.action)continue;
    const raw=await resolveReplayAction(E,root,who,a);if(!raw)continue;
    const p=describeOrderPurpose(E,{...rootRow,after:a},raw);
    if(p&&eq(p.context,e.context)&&eq(orderDescriptor(p),e.preferred[0]))proposed.add(a);
   }
  }
 }
 if(proposed.size!==1)return unchanged(proposed.size?'conflicting_candidates':'no_matching_candidate');
 const alternative=[...proposed][0];
 if(!strategicLearningGuard(q,base,alternative,{},E).allow)return unchanged('strategic_learning_guard');
 return {changed:true,before:base,after:alternative,reason:'research_tactical_match'};
}
// Same approval prerequisites, no duplicate approval: relative improvement
// followed by full-menu review. The existing learner decides qualification
// across independent held-out decks. This function never installs a policy.
export async function reviewTacticalShadow(E,step,trial,{previous=null,maxSteps=36,maxAlternatives=2}={}){
 if(!trial.changed)return {complete:true,changed:false,status:'unchanged',approved:false};
 const key=await digest({kind:'tactical_shadow_v1',step,trial,maxSteps});
 if(previous&&previous.key!==key)throw Error('shadow checkpoint mismatch');
 const q=E.getAIPolicyOptions(step.beforeState,step.playerId),base=q.legalActions.find(a=>eq(a,trial.before)),alt=q.legalActions.find(a=>eq(a,trial.after));
 if(q.truncated||!base||!alt||base===alt||!eq(await resolveReplayAction(E,step.beforeState,step.playerId,base),step.action)||!exactTransition(E,step))
  return {complete:true,changed:false,status:'unmatched',approved:false};
 const gate=E.publicTerminalSafety(q.observation,step.playerId,q.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(base)||!gate.actions.includes(alt)||!strategicLearningGuard(q,base,alt,{},E).allow)
  return {complete:true,changed:false,status:'safety_guard',approved:false};
 const relative=previous?.relative??await validateTrial(E,{...step,liveCoins:true},trial,{maxSteps});
 if(relative.status!=='improved')return {complete:true,changed:true,status:relative.status,approved:false};
 const a=await resolveReplayAction(E,step.beforeState,step.playerId,trial.after);
 let state=structuredClone(step.beforeState);
 const port=E.createUIPort({getGame:()=>state,setGame:g=>state=g});
 if(!a||!port.loadGame(state).ok||!port.dispatch(step.playerId,structuredClone(a)).ok)return {complete:true,changed:true,status:'illegal',approved:false};
 const r=await reviewPosition(E,{...step,action:a,afterState:state,liveCoins:true},{maxSteps,maxAlternatives,previous:previous?.progress??null});
 const full=r.complete&&r.compared===r.alternativeCount&&r.compared>0;
 const safe=full&&r.status==='unknown'&&r.counts?.worse===0&&Object.keys(r.reasons??{}).every(k=>['consistent_metric_dominance','equal_measured_outcomes','tradeoff_not_dominated'].includes(k));
 return {complete:r.complete,changed:true,status:r.complete?(full&&r.status==='good'?'fullGood':safe?'relativeGood':'unknown'):'pending',
  ...(r.complete?{relativeStatus:relative.status,compared:r.compared,alternativeCount:r.alternativeCount}:{key,progress:r.progress,relative:{status:relative.status}}),approved:false};
}
