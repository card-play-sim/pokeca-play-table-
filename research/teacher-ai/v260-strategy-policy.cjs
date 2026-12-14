'use strict';

const assert = require('node:assert/strict');
const {planSharedDevelopment} = require('./v260-shared-development.cjs');
const {routeProfile} = require('./v260-attack-readiness.cjs');
const {stadiumImpact, optionalStadiumAction} = require('./v260-stadium-evaluation.cjs');
const {conserveDeck, createPlanningSearch} = require('./v260-planning-search.cjs');
const {filterLockPurpose} = require('./v260-lock-purpose.cjs');
const {rolePayment} = require('./v260-dynamic-roles.cjs');
function protectUnfundedLockRetreat(input,rt,{expired=()=>false}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 const unchanged={input,declined:[]};
 if(expired()||!Array.isArray(menu)||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return unchanged;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||!Array.isArray(own.bench))return unchanged;
 const retreats=menu.filter(a=>a.type==='retreat');
 if(!retreats.length||retreats.length>8)return unchanged;
 const id=c=>c?.id??c?.cardId,rec=c=>rt.record(c);
 const lock=menu.find(a=>a.type==='attack_turn'&&!a.toolAttackId&&!a.evolutionAttackId&&rec(own.active)?.attacks?.[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK'&&rec(own.active)?.attacks?.[a.attackIndex]?.cost?.length===0);
 if(!lock)return unchanged;
 try{
  const hit=rt.previewAIAttack(g,actor,lock,{evaluateKnockout:true,publicEnergyMove:true}),proof=rt.previewAITerminal(g,actor,lock);
  if(expired()||!hit?.exact||!(hit.damage>0)||!proof||proof.outcome)return unchanged;
  // Active-only preparation can make an unfunded retreat useful. Do not
  // guess about opaque abilities, special energy or unresolved trainer plans.
  for(const a of menu){
   if(expired())return unchanged;
   if(a.type==='use_ability'||a.type==='use_stadium'||a.type==='play_stadium')return unchanged;
   if(a.type==='attach_energy'){
    const e=own.hand?.[a.cardIndex];
    if(!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!e.name?.startsWith('基本'))return unchanged;
   }
   if(['play_item','play_supporter','attach_tool'].includes(a.type)){
    const card=own.hand?.find(c=>id(c)===a.cardId);
    const p=card&&rec(card)?.mainPlan;
    if(!p||!Array.isArray(p.commands)||p.commands.some(c=>['ATTACH_ENERGY','MOVE_ENERGY','RETURN_ENERGY','SWITCH','SWITCH_SELF','EVOLVE','ADD_STATE','COPY_ATTACK','PLAY_FROM_ZONE'].includes(c)))return unchanged;
    if(a.type==='attach_tool')return unchanged;
   }
  }
  const declined=[];
  for(const a of retreats){
   if(expired())break;
   if(!Array.isArray(a.energyIds)||a.energyIds.length)continue;
   const next=rt.previewAITransition(g,actor,a,{tactical:true});
   if(!next||expired())continue;
   const n=next.players.find(p=>p.id===actor),c=n?.active,r=c&&rec(c);
   if(!c||id(c)!==a.benchInstanceId||id(c)===id(own.active)||!r||!Array.isArray(r.abilities)||r.abilities.length||c.tools?.length||c.evolutionCards?.length||!Array.isArray(r.attacks)||!r.attacks.length||r.attacks.length>8)continue;
   const units=rt.energyUnits(c);
   const allUnpaid=r.attacks.every(w=>{
    if(w.plan?.costOverride)return false;
    const cost=rt.publicResearch.cost(next,c,w);
    const p=rolePayment(cost,units);
    return p&&p.total>0;
   });
   if(!allUnpaid||expired())continue;
   const options=rt.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true});
   const printed=rt.pokemonActions(next,actor,id(c));
   if(expired()||!Array.isArray(options?.moves)||options.moves.length||!Array.isArray(printed)||printed.some(x=>x.kind==='ability'||x.action?.toolAttackId||x.action?.evolutionAttackId))continue;
   declined.push({action:a,reason:'unfunded_retreat_before_lock_search'});
  }
  if(!declined.length)return unchanged;
  const blocked=new Set(declined.map(x=>x.action));
  return {input:{...input,legalActions:menu.filter(a=>!blocked.has(a))},declined};
 }catch{return unchanged;}
}

function protectPartialLockRetreat(input,rt,{expired=()=>false,exchange,payment,lockBonus}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 const unchanged={input,declined:[]};
 if(expired()||typeof exchange!=='function'||typeof payment!=='function'||typeof lockBonus!=='function'||!Array.isArray(menu)||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return unchanged;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||!Array.isArray(own.bench)||!Number.isInteger(own.prizes)||!Number.isInteger(opp.prizes)||own.prizes<=1||opp.prizes<=1)return unchanged;
 const id=c=>c?.id??c?.cardId,rec=c=>rt.record(c);
 const direct=menu.filter(a=>a.type==='attack_turn'),retreats=menu.filter(a=>a.type==='retreat');
 if(!direct.length||direct.length>8||!retreats.length||retreats.length>8)return unchanged;
 try{
  const lock=direct.find(a=>!a.toolAttackId&&!a.evolutionAttackId&&rec(own.active)?.attacks?.[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK'&&rec(own.active)?.attacks?.[a.attackIndex]?.cost?.length===0);
  if(!lock)return unchanged;
  for(const a of direct){
   if(expired())return unchanged;
   const p=rt.previewAITerminal(g,actor,a);
   if(!p||p.outcome||p.taken!==0)return unchanged;
  }
  const opts={evaluateKnockout:true,publicEnergyMove:true};
  const hit=rt.previewAIAttack(g,actor,lock,opts);
  if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0)return unchanged;
  // Unknown active-only preparation must remain available. Basic attachment
  // to the bench is legal before retreat and the menu is replanned afterward.
  for(const a of menu){
   if(expired())return unchanged;
   if(['attack_turn','retreat','end_turn','bench_basic'].includes(a.type))continue;
   if(a.type==='attach_energy'){
    const e=own.hand?.[a.cardIndex];
    if(e?.kind==='energy'&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&e.name?.startsWith('基本'))continue;
   }
   return unchanged;
  }
  const bonus=lockBonus(g,actor,rt,expired);
  if(expired())return unchanged;
  const hasLockValue=Number.isFinite(bonus)&&bonus>0;
  const base=hasLockValue?exchange(g,actor,hit,rt,{probes:6,terminalThreats:true}):null;
  if(expired())return unchanged;
  const declined=[];
  for(const a of retreats){
   if(expired())return unchanged;
   if(!Array.isArray(a.energyIds)||a.energyIds.length)continue;
   const next=rt.previewAITransition(g,actor,a,{tactical:true});
   const c=next?.players.find(p=>p.id===actor)?.active;
   if(!c||id(c)!==a.benchInstanceId||id(c)===id(own.active)||c.tools?.length||expired())continue;
   const record=rec(c),attacks=record?.attacks;
   if(!Array.isArray(record?.abilities)||record.abilities.length||!Array.isArray(attacks)||attacks.length<2||attacks.length>8)continue;
   if(attacks.some(w=>!['VANILLA_DAMAGE','PHANTOM'].includes(w.plan?.mechanic)||w.plan?.costOverride||!/^\d+$/.test(String(w.damage))))continue;
   const units=rt.energyUnits(c);
   const profiles=attacks.map(w=>({w,p:payment(rt.publicResearch.cost(next,c,w),units)}));
   if(profiles.some(x=>!x.p||!Number.isInteger(x.p.total)||x.p.total<0))continue;
   // Experimental thresholds: weak plain attack <=80, major attack >=150
   // and at least twice as strong, exactly one payment unit still missing.
   const funded=profiles.filter(x=>x.p.total===0);
   const weakPower=Math.max(0,...funded.map(x=>Number(x.w.damage)));
   if(!funded.length||weakPower<=0||weakPower>80||funded.some(x=>x.w.plan.mechanic!=='VANILLA_DAMAGE')||
     !profiles.some(x=>x.p.total===1&&Number(x.w.damage)>=150&&Number(x.w.damage)>=2*weakPower)||
     profiles.some(x=>x.p.total===0&&Number(x.w.damage)>=150))continue;
   const moves=rt.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
   if(!Array.isArray(moves)||!moves.length||moves.length>=8||moves.length!==funded.length)continue;
   let defer=true,weakValue=-Infinity;
   for(const m of moves){
    if(expired())return unchanged;
    const p=rt.previewAITerminal(next,actor,m),v=rt.previewAIAttack(next,actor,m,opts);
    if(m.toolAttackId||m.evolutionAttackId||attacks[m.attackIndex]?.plan?.mechanic!=='VANILLA_DAMAGE'||!p||p.outcome||p.taken!==0||!v?.exact||!Number.isFinite(v.damage)||v.damage<=0||v.damage>80){defer=false;break;}
    if(hasLockValue&&Number.isFinite(base)){
     const value=exchange(next,actor,v,rt,{probes:6,terminalThreats:true});
     if(!Number.isFinite(value))weakValue=Infinity;
     else weakValue=Math.max(weakValue,value);
    }
   }
   if(!defer)continue;
   // Same-turn sequencing: if a visible legal basic attachment can fund
   // the major attack on the bench, keep the retreat until after attachment.
   // Both transitions and the resulting attack must be canonical previews.
   // Do not rely on the opponent's lock heuristic for this ordering.
   const targetIndex=own.bench.findIndex(mon=>id(mon)===id(c));
   let readyFirst=false;
   if(targetIndex>=0){
    for(const prep of menu.filter(x=>x.type==='attach_energy'&&x.target===targetIndex).slice(0,8)){
     if(expired())return unchanged;
     const attached=rt.previewAITransition(g,actor,prep,{tactical:true});
     if(!attached||expired()||id(attached.players.find(p=>p.id===actor)?.active)!==id(own.active))continue;
     const swapped=rt.previewAITransition(attached,actor,a,{tactical:true});
     const main=swapped?.players.find(p=>p.id===actor)?.active;
     if(!main||id(main)!==id(c)||expired())continue;
     const choices=rt.previewAIOptions(swapped,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
     if(!Array.isArray(choices)||choices.length>=8)continue;
     for(const move of choices){
      if(expired())return unchanged;
      const w=rec(main)?.attacks?.[move.attackIndex];
      if(move.toolAttackId||move.evolutionAttackId||!w||!profiles.some(x=>x.w.name===w.name&&x.w===attacks[move.attackIndex]&&x.p.total===1&&Number(x.w.damage)>=150&&Number(x.w.damage)>=2*weakPower))continue;
      const p=payment(rt.publicResearch.cost(swapped,main,w),rt.energyUnits(main));
      const v=rt.previewAIAttack(swapped,actor,move,opts),proof=rt.previewAITerminal(swapped,actor,move);
      if(p?.total===0&&v?.exact&&Number.isFinite(v.damage)&&v.damage>80&&proof&&proof.outcome!=='loss'){readyFirst=true;break;}
     }
     if(readyFirst)break;
    }
   }
   if(readyFirst)declined.push({action:a,reason:'complete_main_on_bench_before_retreat'});
   else if(hasLockValue&&Number.isFinite(base)&&weakValue<base+bonus)declined.push({action:a,reason:'partially_funded_main_retain_public_item_lock'});
  }
  if(expired()||!declined.length)return unchanged;
  const blocked=new Set(declined.map(x=>x.action));
  return {input:{...input,legalActions:menu.filter(a=>!blocked.has(a))},declined};
 }catch{return unchanged;}
}

const {chooseLockDevelopment} = require('./v260-lock-development.cjs');
const {chooseLockRelease} = require('./v260-lock-release.cjs');
const {chooseLockPressure, retainLockAgainstRetreat, publicLockBonus} = require('./v260-lock-pressure.cjs');
const {evaluateTeacherBoard} = require('./teacher-board-value.cjs');
const {describePrizePlans} = require('./v260-prize-plan.cjs');
const {rankPrizeRoutes} = require('./v260-prize-route.cjs');
const {chooseIntegratedPreparation} = require('./v260-strategy-integration.cjs');

function assertVisible(input, actor) {
  const {observation} = input;
  assert(!Object.hasOwn(observation, 'referenceRngState'));
  for (const side of observation.players) {
    assert(!side.deck?.length && !side.prizeCards?.length);
    if (side.id !== actor) assert(!side.hand?.length && !side.strategyDeckProfile);
  }
}

function scoreLegacy(state, actor) {
  try {
    return evaluateTeacherBoard(state, actor).value;
  } catch {
    return 0;
  }
}

function createEvaluation(runtime, expired, metrics) {
  const cache = new WeakMap();
  return (state, actor) => {
    if (cache.has(state)) return cache.get(state);
    const legacy = scoreLegacy(state, actor);
    if (expired()) return legacy;
    const development = planSharedDevelopment(state, actor, runtime, {
      expired, maxEnergy: 5, maxPairs: 900, describeAttack: routeProfile,
    });
    if (!development || expired()) return legacy;
    const old = evaluateTeacherBoard(state, actor);
    const readiness = route => route
      ? Math.min(1, route.value / 225) / (1 + route.initialDeficit * 0.3 + route.depth * 0.25)
      : 0;
    const rival = state.players.find(p => p.id !== actor);
    const own = state.players.find(p => p.id === actor);
    const rivalPlans = [rival.active, ...rival.bench].filter(Boolean).map(card => Math.max(0,
      ...(runtime.record(card)?.attacks ?? []).map(attack => {
        const line = routeProfile(state, rival, own, card, attack, runtime);
        return line ? Math.min(1, line.potential / 225) / (1 + line.payment.total) ** 2 : 0;
      })));
    if (expired()) return legacy;
    const prize = rankPrizeRoutes(describePrizePlans(state, actor, runtime));
    if (expired()) return legacy;
    const [enemyMain = 0, enemyReserve = 0] = rivalPlans.sort((a, b) => b - a);
    const {prize: prizeLead, survival, hp} = old.terms;
    // Score known routes independently. An unknown attack or energy no
    // longer removes preparation credit from both sides.
    const value = Math.max(-0.95, Math.min(0.95, prizeLead + survival + hp
      + 0.14 * (readiness(development.primary) - enemyMain)
      + 0.14 * (readiness(development.reserve) - enemyReserve)
      + 0.04 * readiness(development.primary?.depth ? development.primary : null)
      + 0.035 * (prize?.primary?.score ?? 0)));
    cache.set(state, value);
    metrics.planned++;
    if (value !== legacy) metrics.reweighted++;
    return value;
  };
}

function selectStrategy(engineContext, input, {
  candidate, expired, gateExpired, tacticalExpired, broadened = true,
}) {
  const {engine, runtime, publicExchange, filterRepeatedEnergyMoves} = engineContext;
  const {observation, legalActions} = input;
  const actor = observation.pendingPrizeSelection?.playerId
    ?? observation.pendingReferenceChoice?.playerId ?? observation.turnPlayer;
  assertVisible(input, actor);
  const withoutDraw = legalActions.filter(action => action.type !== 'draw');
  const legal = withoutDraw.length ? withoutDraw : legalActions;
  const gate = engine.publicTerminalSafety(observation, actor, legal, {expired: gateExpired});
  let safeInput = {observation, legalActions: gate.actions};
  const metrics = {planned: 0, reweighted: 0, treeEvaluations: 0, energyMovesFiltered: 0, declined: [], opportunities: []};
  const branches = new Map();
  const report = (action, reason, extra = {}) => ({
    action, reason, ...extra, ...metrics, branchScores: [...branches.values()],
  });
  if (gate.win) return report(gate.win, 'terminal_gate');
  if (candidate && broadened && !expired()) {
    const lockDeadline = performance.now() + 45;
    const guard = protectUnfundedLockRetreat(safeInput, runtime, {expired: () => expired() || performance.now() >= lockDeadline});
    safeInput = guard.input;
    metrics.declined.push(...guard.declined);
    const partial = protectPartialLockRetreat(safeInput, runtime, {expired: () => expired() || performance.now() >= lockDeadline, exchange: publicExchange, payment: rolePayment, lockBonus: publicLockBonus});
    safeInput = partial.input;
    metrics.declined.push(...partial.declined);
  }
  if (candidate && broadened && !expired()) {
    const blocked = new Set();
    for (const action of safeInput.legalActions) {
      if (gateExpired()) break;
      if (action.type !== 'play_stadium') continue;
      const proof = runtime.previewAITerminal(observation, actor, action);
      if (proof?.outcome === 'win') return report(action, 'terminal_stadium');
      const impact = stadiumImpact(observation, actor, action, runtime);
      if (proof?.outcome === 'loss' || impact?.net < -18) {
        blocked.add(action);
        metrics.declined.push({action, impact, reason: proof?.outcome === 'loss' ? 'terminal_loss' : 'keep_current_stadium'});
      }
    }
    safeInput = {...safeInput, legalActions: safeInput.legalActions.filter(a => !blocked.has(a))};
    if (!safeInput.legalActions.length) safeInput = {observation, legalActions: gate.actions};
    const reserve = conserveDeck(safeInput, runtime, actor);
    safeInput = reserve.input;
    metrics.declined.push(...reserve.declined);
  }
  if (candidate && !expired()) {
    const filtered = filterRepeatedEnergyMoves(safeInput, runtime);
    if (!expired()) {
      metrics.energyMovesFiltered = safeInput.legalActions.length - filtered.legalActions.length;
      safeInput = filtered;
    }
  }

  // Root-only experimental lock purpose guard, after terminal safety.
  // It can remove low-value alternatives without ending the turn.
  if (candidate && broadened && !expired()) {
    const lockFilter = filterLockPurpose(safeInput, runtime, {expired: tacticalExpired, exchange: publicExchange});
    if (!tacticalExpired()) {
      safeInput = lockFilter.input;
      metrics.declined.push(...lockFilter.declined);
    }
  }
  
  const research = candidate && broadened
    ? createPlanningSearch(runtime, safeInput, actor, expired, metrics) : undefined;
  let action = safeInput.legalActions.find(a => a.type === 'attack_turn')
    ?? safeInput.legalActions.find(a => a.type === 'end_turn') ?? safeInput.legalActions[0];
  assert(action);
  let receipt = {reason: 'safe_legal_action'};
  let progressed = action;
  if (safeInput.legalActions.length > 1 && !expired()) {
    const selected = engine.chooseTeacherProCandidate(safeInput, {
      expired,
      evaluate: candidate ? createEvaluation(runtime, expired, metrics) : scoreLegacy,
      research,
      onProgress(next, why) {
        if (expired() || !safeInput.legalActions.includes(next)) return;
        action = next;
        progressed = next;
        receipt = why;
      },
      onEvaluate(first, score, _state, depth) {
        if (expired()) return;
        metrics.treeEvaluations++;
        if ((branches.get(first)?.score ?? -Infinity) < score) {
          branches.set(first, {action: first, score, depth});
        }
      },
    });
    if (!expired() && safeInput.legalActions.includes(selected)) {
      action = selected;
      if (action !== progressed) receipt = {reason: 'public_tree_choice'};
    }
  }
  const incumbent = action;
  if (candidate && !expired()) {
    const proposal = chooseIntegratedPreparation(safeInput, incumbent, runtime, {
      expired: tacticalExpired, reason: receipt.reason, exchange: publicExchange,
      allowSearchReceipt: broadened && receipt.score < 9000,
    });
    if (proposal.action !== incumbent && !tacticalExpired()) {
      const proof = runtime.previewAITerminal(observation, actor, proposal.action);
      if (!tacticalExpired() && proof?.outcome !== 'loss') {
        metrics.opportunities.push({action: proposal.action, reason: proposal.reason});
        return report(proposal.action, proposal.reason, {incumbent, receipt});
      }
    }
  }
  if (candidate && broadened && !tacticalExpired()) {
    const optional = optionalStadiumAction(safeInput, action, runtime);
    if (optional && !tacticalExpired()) {
      metrics.opportunities.push({action: optional, reason: 'optional_stadium', disposition: 'selected'});
      return report(optional, 'optional_stadium', {incumbent, receipt});
    }
  }
  if (candidate && broadened && !expired()) {
    const localDeadline = performance.now() + 60;
    const preparationExpired = () => expired() || performance.now() >= localDeadline;
    const preparation = chooseLockDevelopment(safeInput, action, runtime, {
      expired: preparationExpired, score: receipt.score ?? 0,
    });
    if (preparation !== action && !preparationExpired()) {
      metrics.opportunities.push({action: preparation, reason: 'lock_development', disposition: 'selected'});
      return report(preparation, 'lock_development', {incumbent, receipt});
    }
    // Re-evaluate lock release even for tree-selected lock attacks, after
    // the development helper. Keep all existing legal and terminal gates.
    if ((receipt.score ?? 0) < 9000 && !preparationExpired()) {
      const releaseOptions = {
        expired: preparationExpired, exchange: publicExchange, score: receipt.score ?? 0,
      };
      const retained = retainLockAgainstRetreat(safeInput, action, runtime, releaseOptions);
      if (retained !== action && !preparationExpired()) {
        metrics.opportunities.push({action: retained, reason: 'lock_public_pressure_retained', disposition: 'selected'});
        return report(retained, 'lock_public_pressure_retained', {incumbent, receipt});
      }
      const prizeRelease = chooseLockRelease(safeInput, action, runtime, releaseOptions);
      if (prizeRelease !== action && !preparationExpired()) {
        metrics.opportunities.push({action: prizeRelease, reason: 'lock_release_prize', disposition: 'selected'});
        return report(prizeRelease, 'lock_release_prize', {incumbent, receipt});
      }
      const pressureRelease = chooseLockPressure(safeInput, action, runtime, releaseOptions);
      if (pressureRelease !== action && !preparationExpired()) {
        metrics.opportunities.push({action: pressureRelease, reason: 'lock_release_pressure', disposition: 'selected'});
        return report(pressureRelease, 'lock_release_pressure', {incumbent, receipt});
      }
    }
  }
  for (const option of metrics.opportunities) {
    option.disposition = option.action === action ? 'selected'
      : branches.has(option.action) ? 'branch_outscored' : expired() ? 'deadline_or_branch_cap' : 'branch_not_completed';
    if (option.reason === 'stadium_replacement') option.impact = research?.stadium(observation, option.action);
  }
  return report(action, receipt.reason, {incumbent, receipt});
}

module.exports = {assertVisible, selectStrategy, protectUnfundedLockRetreat, protectPartialLockRetreat};
