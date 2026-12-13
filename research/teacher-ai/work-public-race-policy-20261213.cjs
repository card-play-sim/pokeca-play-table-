'use strict';

const {evaluateTeacherBoard, createPublicBoardEvaluator, unpaidUnits} = require('./teacher-board-value.cjs');
const {makeCandidate} = require('./tree-preserve-completed-branch-20261213.cjs');
const {makeReuseCandidate} = require('./tree-reuse-public-prediction-20261213.cjs');
const {makeCombinationCandidate} = require('./tree-retain-combinations-20261213.cjs');
const {makeThreatCandidate} = require('./tree-visible-pass-threat-20261213.cjs');
const {makeReserveCandidate} = require('./tree-known-next-reserve-20261213.cjs');
const {removeRelocatedActiveBonus} = require('./tree-reserve-relocation-credit-20261213.cjs');
const {wrapRaceEvaluator} = require('./tree-public-race-20261213.cjs');
const {wrapEngineTempo} = require('./tree-public-engine-tempo-20261213.cjs');
const {planKnownPreparation} = require('./tree-known-preparation-20261213.cjs');
const {conserveDrawAttack} = require('./tree-conserve-draw-attack-20261213.cjs');
const {improve} = require('./work-attack-tempo-20261213.cjs');
const {conserveOptionalDraw} = require('./tree-conserve-optional-draw-20261213.cjs');

function researchStrategy(source) {
  const start = source.indexOf('function diverseTreeBranches(');
  const end = source.indexOf('\nfunction ', source.indexOf('function chooseTreeCandidate(') + 1);
  if (start < 0 || end < start) throw Error('Tree source did not match the research checkpoint');
  const transforms = [
    makeCandidate, makeReuseCandidate, makeCombinationCandidate, makeThreatCandidate,
    makeReserveCandidate, removeRelocatedActiveBonus
  ];
  const tree = transforms.reduce((result, transform) => transform(result), source.slice(start, end));
  return source.slice(0, start) + tree + source.slice(end);
}

function evaluationStrategy(source) {
 const opening = 'function attackPotential(card, added = [], energySupply = {}, resolvedUnits) {';
 const changes = [
  [opening, 'let evaluationPower;\n' + opening.replace('resolvedUnits)', 'resolvedUnits, state, actor)') +
   '\n  if (evaluationPower && card) return evaluationPower(card, added, resolvedUnits, state, actor);'],
  ['attackPotential(card, [], supply, runtime.energyUnits(card))', 'attackPotential(card, [], supply, runtime.energyUnits(card), g, own.id)'],
  ['attackPotential(candidate, [], own.strategyDeckProfile?.energy, runtime.energyUnits(candidate))', 'attackPotential(candidate, [], own.strategyDeckProfile?.energy, runtime.energyUnits(candidate), next, actor)'],
  ['attackPotential(card, [], strategy.profile.energy, runtime.energyUnits(card))', 'attackPotential(card, [], strategy.profile.energy, runtime.energyUnits(card), g, own.id)'],
  ['attackPotential(c,[],own.strategyDeckProfile?.energy||{},runtime.energyUnits(c))', 'attackPotential(c,[],own.strategyDeckProfile?.energy||{},runtime.energyUnits(c),state,actor)'],
  ['attackPotential(b) - attackPotential(a)).slice(0, 2) : [null];\n  if (!keep.length)', 'attackPotential(b,[],{},undefined,g,opponent.id) - attackPotential(a,[],{},undefined,g,opponent.id)).slice(0, 2) : [null];\n  if (!keep.length)'],
  ['0.4 * attackPotential(other.active)', '0.4 * attackPotential(other.active,[],{},undefined,reply,other.id)'],
  ['[...ownAfter.bench].sort((a, b) => attackPotential(b) - attackPotential(a))', '[...ownAfter.bench].sort((a, b) => attackPotential(b,[],{},undefined,reply,actor) - attackPotential(a,[],{},undefined,reply,actor))'],
  ['module.exports = {', 'module.exports = { setEvaluationPower: fn => { evaluationPower = fn; },']
 ];
 for (const [from,to] of changes) {
   if (source.split(from).length!==2) throw Error('Evaluation strategy source mismatch: '+from);
   source=source.replace(from,to);
 }
 return source;
}

function evaluationPotential(publicEvaluator, runtime, card, added, units, state, actor) {
 if (state && actor && !added.length) {
  const value=publicEvaluator.cardValue(state,actor,card);
  if(value && (value.known || value.score>0)) return 300*value.score;
 }
 // No board context for a few legacy calls, such as repeated energy moves.
 // Keep quantitative energy readiness and retain unknown damage explicitly.
 const available=[...(units||runtime.energyUnits(card)),...added.map(type=>[type])];
 let best=0;
 for(const move of runtime.record(card)?.attacks||card.attacks||[]) {
  if(!Array.isArray(move.cost))continue;
  const need=unpaidUnits(move.cost,available);
  const missing=1.35*need.typed+need.colorless;
  const damage=/^\d+$/.test(String(move.damage))?Number(move.damage):null;
  const capacity=damage===null?.33:damage>0?.16+.84*Math.min(1,damage/300):.08;
  best=Math.max(best,300*capacity/(1+missing)**1.65);
 }
 return best;
}

function boardValue(state, actor) {
  try {
    return evaluateTeacherBoard(state, actor).value;
  } catch {
    return 0;
  }
}

function publicObservation(observation, actor) {
  return !Object.hasOwn(observation, 'referenceRngState') && observation.players.every(p =>
    !p.deck?.length && !p.prizeCards?.length &&
    (p.id === actor || !p.hand?.length && !p.strategyDeckProfile)
  );
}

function findStallExit(input, action, runtime, expired) {
  const state = input.observation;
  const actor = state.turnPlayer;
  if (action.type !== 'end_turn' || state.pendingReferenceChoice || state.pendingPrizeSelection ||
      state.attackUsed || input.legalActions.some(move => move.type === 'attack_turn')) return null;
  const own = state.players.find(p => p.id === actor);
  if (!own?.active || own.hand.length > 3 || own.deckCount < 10) return null;
  for (const retreat of input.legalActions.filter(move => move.type === 'retreat' && !move.energyIds?.length)) {
    if (expired()) return null;
    const target = own.bench.find(mon => mon.id === retreat.benchInstanceId || mon.instanceId === retreat.benchInstanceId);
    const attacks = runtime.record(target)?.attacks;
    if (!attacks?.some(attack => attack.plan?.mechanic === 'ATTACK_DISCARD_HAND_DRAW')) continue;
    const after = runtime.previewAITransition(state, actor, retreat, {tactical: true});
    if (!after || expired()) continue;
    const moves = runtime.previewAIOptions(after, actor, {attacks: 8, preparations: 0}).moves;
    if (expired()) return null;
    const draw = moves.find(move => {
      const effect = attacks[move.attackIndex]?.plan;
      return effect?.mechanic === 'ATTACK_DISCARD_HAND_DRAW' && effect.amount >= own.hand.length + 3 &&
        own.deckCount >= 2 * effect.amount + 2;
    });
    if (draw) return retreat;
  }
  return null;
}

function choose(engine, input, options) {
 const {variant,expired,diagnostics}=options;
 if(!variant.startsWith('evaluation')) return choosePolicy(engine,input,options);
 return engine.withEvaluation((runtime,stats)=>{
  const evaluator=createPublicBoardEvaluator(runtime,{expired});
  const strategy=engine.strategy;
  strategy.setEvaluationPower((...args)=>evaluationPotential(evaluator,runtime,...args));
  try {
   return choosePolicy({...engine,runtime},input,{...options,evaluator});
  } finally {
   strategy.setEvaluationPower(null);
   diagnostics.memo={...stats};
  }
 });
}

function choosePolicy(engine, originalInput, {actor, expired, variant, diagnostics, evaluator}) {
  const runtime = engine.runtime;
  const terminal = new Map();
  for (const action of originalInput.legalActions) {
    const preview = runtime.previewAITerminal(originalInput.observation, actor, action);
    if (preview) terminal.set(action, preview);
  }
  diagnostics.terminal = [...terminal].filter(([, value]) => value.outcome || value.knockouts);
  const win = [...terminal].find(([, value]) => value.outcome === 'win');
  if (win) return {action: win[0], reason: 'canonical_terminal_win'};
  const safe = originalInput.legalActions.filter(action => terminal.get(action)?.outcome !== 'loss');
  let input = safe.length ? {...originalInput, legalActions: safe} : originalInput;
  if (variant !== 'control') input = conserveOptionalDraw(input, runtime, expired);
  const fallback = input.legalActions.find(action => action.type === 'end_turn') || input.legalActions[0];
  let chosen = {action: fallback, reason: 'safe_fallback'};
  if (expired() || input.legalActions.length === 1) return chosen;

  const enhanced = variant !== 'control';
  const value = evaluator ? (state,id) => {
    try {return evaluator.evaluate(state,id).value;} catch {return boardValue(state,id);}
  } : boardValue;
  const evaluate = enhanced
    ? wrapEngineTempo(wrapRaceEvaluator(value, runtime, expired), runtime, expired)
    : boardValue;
  const selected = engine.strategy.chooseTeacherProCandidate(input, {
    expired, evaluate,
    onProgress(action, receipt) {
      if (!expired() && input.legalActions.includes(action)) chosen = {action, ...receipt};
    },
    onDiagnostic(receipt) {
      diagnostics.search.push(receipt);
    },
    onEvaluate(action, score, _state, depth) {
      const key = JSON.stringify(action);
      if (!diagnostics.evaluated[key] || diagnostics.evaluated[key].score < score) {
        diagnostics.evaluated[key] = {score, depth};
      }
    }
  });
  if (!expired() && input.legalActions.includes(selected) && selected !== chosen.action) {
    chosen = {action: selected, reason: 'tree_result'};
  }
  if (!enhanced || expired()) return chosen;

  if (variant === 'tempo' || variant === 'evaluation-tempo') {
    const improvement = improve(input, chosen.action, runtime, terminal, expired, diagnostics);
    if (improvement) return improvement;
  }
  const revised = variant === 'revised' || variant === 'tempo' || Boolean(evaluator);
  const direct = conserveDrawAttack(input, chosen.action, runtime, {maxReserveEnergy: revised ? 2 : 1});
  if (!expired() && direct !== chosen.action) return {action: direct, reason: 'deck_conserving_knockout'};

  const double = [...terminal].filter(([, value]) => value.knockouts >= 2 && value.taken >= 2 &&
    value.outcome !== 'loss' && value.outcome !== 'draw')
    .sort((a, b) => b[1].taken - a[1].taken)[0];
  if (!expired() && double && double[1].taken > (terminal.get(chosen.action)?.taken || 0)) {
    return {action: double[0], reason: 'canonical_multi_knockout'};
  }
  const plan = planKnownPreparation(input, chosen.action, runtime, {expired});
  diagnostics.preparation = {reason: plan.reason, attempted: plan.attempted, accepted: plan.accepted};
  if (!expired() && plan.changed) return {action: plan.choice, reason: plan.reason};
  if (revised && !expired()) {
    const exit = findStallExit(input, chosen.action, runtime, expired);
    if (exit && !expired()) return {action: exit, reason: 'free_retreat_to_refill'};
  }
  return chosen;
}

module.exports = {researchStrategy, evaluationStrategy, evaluationPotential, choose, publicObservation, findStallExit};
