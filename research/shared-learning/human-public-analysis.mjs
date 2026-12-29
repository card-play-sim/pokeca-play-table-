// Only the already accepted recording fields are read. A turn checkpoint is
// not a pre-action state for later moves; never manufacture a legal menu.
const type=t=>['attack','effect_attack'].includes(t)?'attack_turn':t;
const needsSource=new Set(['attach_energy','attach_tool','evolve','bench_basic','play_item','play_supporter','play_stadium','use_ability','attack_turn','retreat']);
const needsTarget=new Set(['attach_energy','attach_tool','evolve','retreat']);
const goal=t=>({attach_energy:'prepare_energy',attach_tool:'prepare_tool',evolve:'advance_line',bench_basic:'develop_board',attack_turn:'attack',retreat:'switch',use_ability:'ability',play_item:'item',play_supporter:'support',play_stadium:'stadium'}[t]||'unknown');
const role=(analysis,id)=>!id||!analysis?'unknown':analysis.axes[0]===id?'primary':analysis.axes[1]===id?'secondary':analysis.noAttack.includes(id)?'support':analysis.routes.some(r=>r[0]===id)?'attacker':'other';
const field=s=>s.slice(1).filter(Boolean);
export function schema2Human(p){
 const actions=p.humanPublic?.actions||[],observations=[];
 const first=new Map();
 for(const a of actions)if(!first.has(a.turn))first.set(a.turn,a.seq);
 for(const a of actions){
  const action=type(a.type),missing=[];
  const snaps=(p.trace||[]).filter(s=>s[0]===a.turn&&s[1]===0);
  // If trimming removed actions, even the first retained one may be later.
  const complete=p.humanPublic.totalActions===actions.length;
  const start=complete&&snaps.length===1&&first.get(a.turn)===a.seq?snaps[0]:null;
  if(!complete)missing.push('human_action_coverage');
  if(!start)missing.push('exact_turn_start_checkpoint');
  if(start&&(start[2].length===7||start[3].length===7))missing.push('legacy_five_slot_checkpoint_ambiguous');
  if(start&&a.targets.some(t=>t[1]+1>=start[2+t[0]].length))missing.push('target_outside_checkpoint');
  if(!p.opening)missing.push('opening');
  if(!p.opening?.analysis?.[0])missing.push('deck_role_and_effect_analysis');
  if(!p.ids)missing.push('ai_action_identity');
  if(needsSource.has(action)&&!a.card)missing.push('public_source_print');
  if(needsTarget.has(action)&&!a.targets.length)missing.push('public_target');
  if(a.effectCount!==a.effects.length)missing.push('public_effect_coverage');
  // Even the first action lacks current hand, energy types, evolution timing,
  // stadium/status, turn flags and RNG. These are not recoverable from counts.
  missing.push('action_time_legal_state','typed_energy_and_evolution_history','turn_flags_and_modifiers','private_draw_and_random_outcomes');
  const analysis=p.opening?.analysis?.[0],opponent=p.opening?.analysis?.[1];
  const ownTarget=a.targets.find(t=>t[0]===0),target=ownTarget||a.targets[0];
  const sourceEffect=analysis?.effects?.find(e=>e[0]===a.card);
  const facts={action,card:a.card,move:a.move,targets:a.targets,effects:a.effects,turn:a.turn,seq:a.seq,
   checkpoint:start?start.slice(2):null,checkpointKind:start?'turn_start':'unavailable',
   sourceCommands:sourceEffect?.[3]??null,
   targetRole:target?role(target[0]===0?analysis:opponent,target[2]):null,
   targetPosition:target?(target[1]?'bench':'active'):null,
   targetEnergy:start&&target?start[2+target[0]][target[1]+1]?.[1]??null:null,
   ownRoutes:analysis?.routes.length??null,opponentRoutes:opponent?.routes.length??null};
  const context=start?[start[2][0],start[3][0],field(start[2]).length-Number(!!start[2][1]),field(start[3]).length-Number(!!start[3][1])]:null;
  const aiCandidates=context?p.decisions.filter(d=>d.ownPrizes===context[0]&&d.opponentPrizes===context[1]&&d.ownBench===context[2]&&d.opponentBench===context[3]).map(d=>{
   const i=p.decisions.indexOf(d);return {type:d.chosenType,legalTypes:d.legalTypes,card:p.ids?.card[i]??null,target:p.ids?.target[i]??null};
  }):[];
  observations.push({matchId:p.matchId,facts,context,aiCandidates,hypothesis:{goal:goal(action),basis:'inferred'},status:'held',missing});
 }
 return observations;
}
