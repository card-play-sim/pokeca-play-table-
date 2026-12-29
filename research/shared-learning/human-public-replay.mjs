// Independent counterfactual search on real tournament-deck positions. A
// checkpoint is evidence of a public configuration, not the historical
// private state. Only current engine simulations can vote; never old scores.
import {boardSide,decisionIds,comparePublicMoves} from '../../ui/learning-client.mjs';
import {verdict} from './pro-analysis.mjs';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const changeable=new Set(['attach_energy','evolve','bench_basic','play_item','play_supporter','play_stadium','attach_tool']);
const supported=new Set([...changeable,'attack_turn','retreat','use_ability']);
// Require complete recorded turn-start public board and a uniquely
// identifiable action. No use of recorded hands, prize IDs or deck order.
export function findHumanAction(input,observation){
 const f=observation.facts;
 if(!f.checkpoint||!f.card||!supported.has(f.action)||observation.missing.some(m=>['public_effect_coverage','legacy_five_slot_checkpoint_ambiguous','target_outside_checkpoint'].includes(m)))return null;
 const me=input.observation.players.find(p=>p.id==='ai'),op=input.observation.players.find(p=>p.id==='you');
 if(!me||!op||!eq([boardSide(me),boardSide(op)],f.checkpoint))return null;
 const desired=f.targets.map(([side,pos,print])=>[1-side,pos,print]);
 // A row with multiple targets or a hidden selection cannot identify one
 // legal action uniquely. Do not pick the first matching alternative.
 if(desired.length>1)return null;
 const targetRequired=['attach_energy','attach_tool','evolve'].includes(f.action);
 if(targetRequired&&desired.length!==1)return null;
 const matches=input.legalActions.filter(a=>{
  if(a.type!==f.action)return false;
  if(a.type==='attack_turn'&&(f.move===null||a.attackIndex!==f.move))return false;
  if(a.type==='use_ability'&&(f.move===null||me.active?.id!==a.sourceInstanceId&& !me.bench.some(c=>c.id===a.sourceInstanceId)))return false;
  if(a.type==='use_ability'){const source=[me.active,...me.bench].find(c=>c?.id===a.sourceInstanceId);if((source?.abilities||[]).findIndex(x=>(x.effectId??x.id)===a.abilityId)!==f.move)return false;}
  const [card,target]=decisionIds(input.observation,'ai',a,{});
  return card===f.card&&(desired.length?eq(target,desired[0]):target===null);
 });
 return matches.length===1?matches[0]:null;
}
export function compareHumanPosition(E,input,item){
 const human=findHumanAction(input,item);
 if(!human)return {status:'held',reason:'no_unique_matching_legal_action'};
 const safe=E.publicTerminalSafety(input.observation,'ai',input.legalActions,{expired:()=>false});
 const q={...input,legalActions:safe.actions};
 const base=safe.win||E.chooseTacticalCandidate(q);
 const eligible=!safe.win&&safe.actions.includes(human)&&!safe.actions.some(a=>a.type==='attack_turn')&&item.context[0]>2&&item.context[1]>2&&changeable.has(human.type)&&changeable.has(base?.type);
 if(base===human)return {status:'held',reason:'ai_already_agrees'};
 if(!supported.has(base?.type)||!safe.actions.includes(base))return {status:'held',reason:'unsupported_baseline'};
 const result=comparePublicMoves({actor:'ai',observation:q.observation,selected:human,legal:[human,base],reason:E.getStrategicDecisionReceipt(base)},E,base);
 if(!result?.paths?.[1]||!result.profiles)return {status:'held',reason:'incomplete_engine_continuation'};
 const direction=verdict(...result.paths);
 return {status:direction?'compared':'held',reason:direction?'independent_current_engine_scenario':'no_robust_advantage',direction,eligible,paths:result.paths,profiles:result.profiles};
}
// Retired shared-summary path. Diagnostic helpers above are fixture-only;
// they must never transfer labels from a coincidental public board.
export async function replayHuman(observations){
 return {attempted:0,positions:0,comparisons:[],held:{local_exact_archive_required:observations.length},candidate:null};
}
