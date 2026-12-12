'use strict';
// Research-only control-flow checks; NOT the canonical game engine or a production patch.
// Baseline: 70d73c24a6cc3e8acc441c50eff51a4f056068ae
// Existing stage5 patch: ai/pro-terminal-deadline-20261211/reports/ai-pro-terminal-outcomes-stage5.patch
// Prior audit: f91f42ee0de197c126608d2530cf6794ff4aa7f7
// Unknown is explicitly not a safe certification. A confirmed draw is preferred
// to unknown only for the deadline fallback; this policy choice needs qualification.
// Preview must itself be fair, deterministic, and canonical before a win/loss is trusted.
function terminalGate(actions, preview) {
  const rows=actions.map(action=>{
    const result=preview(action);
    return {action,outcome:["win","loss","draw"].includes(result)?result:"unknown"};
  });
  const wins=rows.filter(row=>row.outcome==="win");
  if(wins.length)return {rows,actions:wins.map(row=>row.action),forcedWin:true,allProvenLoss:false};
  const alternatives=rows.filter(row=>row.outcome!=="loss");
  return {rows,actions:(alternatives.length?alternatives:rows).map(row=>row.action),forcedWin:false,allProvenLoss:rows.length>0&&!alternatives.length};
}
function deadlineFallback(gate) {
  if(gate.forcedWin)return gate.actions[0];
  const draw=gate.rows.find(row=>row.outcome==="draw");
  if(draw)return draw.action;
  return gate.actions.find(a=>a.type==="attack_turn")||gate.actions.find(a=>a.type==="end_turn")||gate.actions[0]||null;
}
function runChecks(){
  const checks=[];
  const check=(name,test)=>{if(!test)throw Error(name);checks.push(name);};
  const bomb={type:"use_ability",sourceInstanceId:"last",abilityId:"bomb"};
  const attack={type:"attack_turn"},end={type:"end_turn"},draw={type:"use_ability",abilityId:"draw"};
  // Exact v259 last-Pokemon filter predicate for a board with one living holder,
  // an available end-turn action, and a self-knockout ability.
  const oldFilter=actions=>!actions.some(a=>a.type==="end_turn")?actions:actions.filter(a=>a!==bomb);
  // Stage 5 calls this filter on the already guarded menu, so a single
  // confirmed win is not removed by this specific filter if end_turn was removed.
  check("stage5_preserves_win_when_end_turn_is_not_in_guarded_menu",oldFilter([bomb])[0]===bomb);
  // If end_turn itself is a confirmed win, the guard can retain both;
  // a second heuristic can alter the proven-win set. Bypass it entirely.
  check("stage5_second_filter_can_remove_a_proven_win",oldFilter([bomb,end]).length===1);
  let gate=terminalGate([bomb,attack,end],a=>a===bomb?"win":a===attack?"loss":null);
  check("self_knockout_can_be_a_proven_win",gate.forcedWin&&deadlineFallback(gate)===bomb);
  gate=terminalGate([bomb,attack,end],a=>a===bomb?"loss":null);
  check("known_loss_removed_when_alternatives_exist",!gate.actions.includes(bomb)&&gate.actions.length===2);
  check("unknown_is_not_certified_safe",gate.rows.filter(r=>r.outcome==="unknown").length===2);
  gate=terminalGate([attack,end],a=>a===attack?"loss":null);
  check("timeout_does_not_restore_removed_attack",deadlineFallback(gate)===end);
  gate=terminalGate([bomb,attack,draw],a=>a===bomb?"loss":a===draw?"draw":null);
  check("timeout_prefers_proven_draw_to_unknown",deadlineFallback(gate)===draw);
  gate=terminalGate([bomb,attack],()=> "loss");
  check("all_proven_loss_menu_stays_legal",gate.allProvenLoss&&gate.actions.length===2);
  gate=terminalGate([],()=>null);
  check("empty_menu_does_not_invent_action",deadlineFallback(gate)===null);
  gate=terminalGate([bomb,end],()=> "win");
  check("multiple_wins_remain_in_proven_set",gate.forcedWin&&gate.actions.length===2&&deadlineFallback(gate)===bomb);
  return checks;
}
if(require.main===module)console.log(JSON.stringify({passed:runChecks().length,checks:runChecks(),scope:'mock terminal outcomes only'},null,2));
module.exports={terminalGate,deadlineFallback,runChecks};
