// LOCAL ONLY: the recorded canonical state is the root, never a similar board.
// Subsequent decisions use the public policy port, not either player's hidden
// information. No root, menu, instance ID or report belongs in the D1 payload.
import {describeMove,proChoice,validProModel} from './learning-policy-runtime.mjs';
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
function metrics(g,id){
 const p=side(g,id),o=g.players.find(p=>p.id!==id),f=field(p),e=field(o),readiness=f.map(typed),threat=e.map(typed);
 return {terminal:g.status==='finished'?(g.winner===id?1:g.winner==null?0:-1):0,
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
 if(missing)return {direction:null,reasons:['unsupported_energy_cost'],changes};
 if(!changes.length)return {direction:0,reasons:['equal_measured_outcomes'],changes};
 const plus=changes.some(x=>x.delta>0),minus=changes.some(x=>x.delta<0);
 return {direction:plus&&minus?null:plus?1:-1,reasons:plus&&minus?['tradeoff_not_dominated']:['consistent_metric_dominance'],changes};
}
// Exposed for regression. Actual selected action may extend a generated
// menu (e.g. explicit choice order); dispatchability is checked independently.
export async function reviewPosition(E,step,{maxSteps=36,maxAlternatives=3,previous=null}={}){
 const root=step.beforeState,id=step.playerId,selected=step.action;
 const hold=(reason,extra={})=>({seq:step.sequence,status:'unknown',reason,...extra});
 if(!root||!step.afterState||!step.result?.ok||step.legality!=='LEGAL')return hold('missing_or_rejected_record');
 if(!root.referenceEffectValidation||root.status!=='active'||actorOf(root)!==id)return hold('unsupported_state');
 // For recorded deterministic roots, verify the original transition before
 // trusting counterfactuals. Live unrecorded randomness uses common scenarios.
 if(root.referenceRngState!==undefined){
  let verify=copy(root);const port=E.createUIPort({getGame:()=>verify,setGame:g=>{verify=g;}});
  if(!port.loadGame(verify).ok||!port.dispatch(id,copy(selected)).ok||!eq(verify,step.afterState))return hold(step.liveCoins?'historical_transition_or_live_coin_mismatch':'historical_transition_mismatch');
 }
 const q=E.getAIPolicyOptions(root,id);if(q.truncated)return hold('legal_menu_truncated');
 const raw=E.getLegalActions(root,id);if(raw.truncated)return hold('legal_menu_truncated');
 if(!raw.actions.length)return hold('empty_legal_menu');
 // Pending choices are compared using raw legal menu, not a guessed board.
 const baseline=E.chooseStrategicCandidate(q,false);
 const baselineRaw=raw.actions.find(a=>eq(a,baseline));
 const candidates=raw.actions.filter(a=>!eq(a,selected));
 const ordered=[...(baselineRaw&&!eq(baselineRaw,selected)?[baselineRaw]:[]),...candidates.filter(a=>!eq(a,baselineRaw))];
 if(!ordered.length)return hold('only_one_legal_action');
 const offset=previous?.nextOffset??0,menu=ordered.slice(offset,offset+maxAlternatives),seeds=step.liveCoins||root.referenceRngState===undefined?[173,941]:[root.referenceRngState];
 const rows=previous?.rows?.slice()??[];let featurePair=null;
 for(const seed of seeds){
  const chosen=await branch(E,root,id,selected,seed,maxSteps);if(chosen.error)return hold(chosen.error);
  for(const action of menu){
   const alternative=await branch(E,root,id,action,seed,maxSteps);
   if(alternative.error){rows.push({action,seed,error:alternative.error});continue;}
   rows.push({action,seed,chosen,alternative,evaluation:contrast(chosen,alternative)});
  }
 }
 const nextOffset=offset+menu.length,all=ordered.slice(0,nextOffset);
 const groups=all.map(a=>rows.filter(r=>eq(r.action,a)));
 const judgments=groups.map(rs=>{const v=rs.map(r=>r.evaluation?.direction);return v.length===seeds.length&&v.every(x=>x===v[0])&&v[0]!==undefined?v[0]:null;});
 const bad=judgments.includes(-1),complete=nextOffset===ordered.length;
 const status=bad?'bad':complete&&judgments.every(x=>x===0||x===1)?judgments.includes(1)?'good':'equal':'unknown';
 // Only proven pairwise dominance may become a test rule; no attack or
 // safety override. Existing runtime approval remains mandatory.
 const idx=judgments.findIndex(x=>x===-1||x===1);
 if(idx>=0&&q.legalActions.some(a=>eq(a,selected))&&q.legalActions.some(a=>eq(a,all[idx]))&&q.observation.turnPlayer===id){
  const s=q.legalActions.find(a=>eq(a,selected)),a=q.legalActions.find(a=>eq(a,all[idx]));
  const plan=E.getStrategicDecisionReceipt(baseline)?.plan;
  const x=describeMove(q.observation,s,plan,E),y=describeMove(q.observation,a,plan,E);
  featurePair=judgments[idx]===1?{from:y,to:x}:{from:x,to:y};
 }
 return {seq:step.sequence,status,reason:status==='unknown'?(complete?'mixed_or_unmodeled':'alternatives_budget'):'same_root_engine_comparison',
  selected,baseline,scenarioBasis:step.liveCoins?'common_simulated_live_coin_stream':'recorded_rng_when_available',baselineAvailable:!!baselineRaw,legalCount:raw.actions.length,legal:raw.actions,coverage:raw.coverage,plannedCommands:step.plannedEffectCommands||[],actualEffects:step.effectCommands||[],
  compared:all.length,complete,nextOffset,rows,judgments,featurePair};
}
export function makeTrialModel(reports,compat){
 const votes=new Map();
 for(const {matchId,positions} of reports)for(const p of positions){
  if(!p.featurePair)continue;const {from,to}=p.featurePair;
  for(let axis=0;axis<8;axis++)for(let context=8;context<12;context++){
   if(!from[0]||!to[0]||from[axis]===to[axis]||from[context]!==to[context])continue;
   const rule={axis,from:from[axis],to:to[axis],context,when:from[context]},k=JSON.stringify(rule);
   const v=votes.get(k)||{rule,matches:new Set()};v.matches.add(matchId);votes.set(k,v);
  }
 }
 const rules=[...votes.values()].filter(v=>v.matches.size>=2&&!votes.has(JSON.stringify({...v.rule,from:v.rule.to,to:v.rule.from}))).slice(0,16).map(v=>({...v.rule,weight:Math.min(48,v.matches.size)}));
 const model={schema:5,regulation:compat.regulation,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,rules};
 return validProModel(model,compat)?model:null;
}
export function trialChoice(E,input,base,receipt,model){
 const gate=E.publicTerminalSafety(input.observation,input.observation.turnPlayer,input.legalActions,{expired:()=>false});
 if(gate.win||!gate.actions.includes(base))return {before:base,after:base,changed:false,reason:'terminal_safety_guard'};
 const chosen=proChoice({...input,legalActions:gate.actions},base,receipt,model,E);return {before:base,after:chosen,changed:chosen!==base,reason:chosen===base?'unchanged_or_safety_guard':'verified_feature_trial'};
}

// Test-only before/after application. Same root and same random scenarios.
export async function validateTrial(E,step,trial,{maxSteps=24}={}){
 if(!trial.changed)return {...trial,status:'unchanged'};
 const root=step.beforeState,id=step.playerId,seeds=step.liveCoins||root.referenceRngState===undefined?[173,941]:[root.referenceRngState];
 const outcomes=[];
 for(const seed of seeds){
  const a=await branch(E,root,id,trial.after,seed,maxSteps),b=await branch(E,root,id,trial.before,seed,maxSteps);
  outcomes.push(a.error||b.error?{error:a.error||b.error}:contrast(a,b));
 }
 const first=outcomes[0]?.direction;
 const status=first!==undefined&&first!==null&&outcomes.every(x=>x.direction===first)?first===1?'improved':first===-1?'regressed':'equal':'unknown';
 return {...trial,status,outcomes};
}
