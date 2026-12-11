'use strict';
// Research-only. These are effect-derived purposes, not card-name rules.
// Candidate choices still come from the canonical legal menu and public previews.
function planRoleContext(g,actor,runtime){
 const own=g.players.find(p=>p.id===actor),rival=g.players.find(p=>p.id!==actor);
 const roster=p=>[p.active,...(p.bench||[])].filter(c=>c&&(c.damage||0)<c.hp);
 const key=c=>c.id||c.cardId;
 const record=c=>{try{return runtime.record(c)||{};}catch{return {};}};
 const facts=c=>{
  const r=record(c),attacks=r.attacks||[],abilities=r.abilities||[];
  const effects=[...attacks,...abilities].map(x=>x.plan||{});
  const commands=new Set(effects.flatMap(p=>p.commands||[]));
  const mechanics=new Set(effects.map(p=>p.mechanic));
  const roles=[];
  if(mechanics.has('ITEM_LOCK'))roles.push('disruption');
  if(commands.has('DRAW')||commands.has('SEARCH_DECK')||commands.has('ADD_TO_HAND'))roles.push('hand_support');
  if(commands.has('ATTACH_ENERGY')||commands.has('MOVE_ENERGY'))roles.push('energy_support');
  if(commands.has('PLACE_DAMAGE_COUNTERS')||commands.has('MOVE_DAMAGE_COUNTERS')||mechanics.has('PHANTOM'))roles.push('counter_control');
  if(effects.some(p=>p.selfKnockout===true))roles.push('self_ko_exchange');
  const damage=Math.max(0,...attacks.map(a=>/^\d+$/.test(String(a.damage))?Number(a.damage):0));
  return {roles,damage,lock:mechanics.has('ITEM_LOCK'),stage:r.facts?.stage??c.stage??null};
 };
 const profiles=roster(own).map(c=>{
  const v=facts(c),roles=[...v.roles],species=c.species||c.name;
  const development=(own.hand||[]).some(x=>x.kind==='pokemon'&&x.evolvesFrom===species)||Number(own.strategyDeckProfile?.evolutionLines?.[species]||0)>0;
  if(development)roles.push('evolution_route');
  if(v.damage>=100)roles.push(c===own.active?'primary_candidate':'reserve_candidate');
  if(c===own.active&&v.lock&&own.bench.length)roles.push('development_cover');
  if(!roles.length)roles.push('preserve_or_unclassified');
  return {id:key(c),roles,damage:v.damage,lock:v.lock,development,stage:v.stage};
 });
 const enemy=roster(rival).map(facts);
 const ownDeveloping=profiles.filter(x=>x.development).length;
 const opposingDeveloping=enemy.filter(x=>x.stage===0&&x.damage<100).length;
 const primaryPresent=profiles.some(x=>x.damage>=100&&!x.development);
 const phase=own.prizes<=2||rival.prizes<=2?'finish':ownDeveloping&&!primaryPresent?'development':'exchange';
 const goal=phase==='finish'?'close_prize_route':phase==='development'?'protect_development':'sustain_attack_and_exchange';
 return {goal,phase,profiles,ownDeveloping,opposingDeveloping,enemyHandCount:Number.isFinite(rival.handCount)?rival.handCount:0};
}
function disruptionValue(ctx){
 // Public proxy for likely development denial; never asserts an opponent has
 // a particular item or that a future evolution is actually prevented.
 const raw=12+Math.min(18,ctx.ownDeveloping*6)+Math.min(12,ctx.opposingDeveloping*4)+Math.min(8,Math.max(0,ctx.enemyHandCount));
 return ctx.phase==='finish'?Math.min(12,raw*.25):Math.min(42,raw);
}
function choosePurposefulAttack(input,normal,runtime,expired,exchange,onProgress,roles,lockValue){
 const g=input.observation, actor=g?.turnPlayer, legal=input.legalActions;
 if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    !['attack_turn','retreat','end_turn'].includes(normal?.type)||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length)||expired())return normal;
 const own=g.players.find(p=>p.id===actor);if(!own?.active)return normal;
 const ctx=roles(g,actor,runtime), id=c=>c?.id||c?.cardId, rows=[];
 if(!ctx.profiles.some(p=>p.lock))return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function inspect(action,move,state,retreatCost){
  if(expired())return;
  const hit=runtime.previewAIAttack(state,actor,move,opts);
  if(!hit?.exact||!Number.isFinite(hit.damage))return;
  const lock=hit.strategicMechanic==='ITEM_LOCK';
  const base=exchange(state,actor,hit,runtime,{probes:4,terminalThreats:true});
  if(!Number.isFinite(base))return;
  const bonus=lock?lockValue(ctx):0;
  const score=hit.win?10000-retreatCost:base+bonus-retreatCost;
  rows.push({action,move,damage:hit.damage,terminalWin:hit.win===true,disruption:lock,exchange:base,disruptionBonus:bonus,retreatCost,score});
 }
 for(const a of legal.filter(a=>a.type==='attack_turn').slice(0,12)){inspect(a,a,g,0);if(expired())return normal;}
 const directWin=rows.find(r=>r.terminalWin&&r.action.type==='attack_turn');
 if(directWin){onProgress(directWin.action,{reason:'purpose_exact_win',goal:ctx.goal,roles:ctx.profiles,compared:rows,transitions:0,depth:0});return directWin.action;}
 const retreats=legal.filter(a=>a.type==='retreat'&&(same(a,normal)||ctx.profiles.some(p=>p.id===a.benchInstanceId&&p.lock))).slice(0,6);
 let transitions=0;
 for(const a of retreats){
  if(expired())return normal;
  const state=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!state)continue;
  transitions++;
  const moves=runtime.previewAIOptions(state,actor,{attacks:5,preparations:0,publicEnergyMove:true}).moves;
  const target=own.bench.find(c=>id(c)===a.benchInstanceId);
  const cost=8+(a.energyIds?.length||0)*12+((target?.damage||0)>=((target?.hp||0)-20)?6:0);
  for(const m of moves)inspect(a,m,state,cost);
 }
 if(expired()||!rows.some(r=>r.disruption))return normal;
 const incumbent=rows.filter(r=>same(r.action,normal)).sort((a,b)=>b.score-a.score)[0];
 // No comparison against an opaque incumbent; never guess a missing effect.
 if(!incumbent&&normal.type!=='end_turn')return normal;
 const best=rows.slice().sort((a,b)=>b.score-a.score)[0];
 const threshold=incumbent?.score??0;
 const chosen=best.terminalWin||best.score>threshold+5?best.action:normal;
 onProgress(chosen,{reason:'purpose_attack_comparison',goal:ctx.goal,phase:ctx.phase,roles:ctx.profiles,compared:rows,score:same(chosen,best.action)?best.score:threshold,transitions,depth:transitions?1:0});
 return chosen;
}
module.exports={planRoleContext,disruptionValue,choosePurposefulAttack};
