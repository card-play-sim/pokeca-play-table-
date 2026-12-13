'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');

const {runtime} = loadStrategyEngine();
const dir = process.env.POKECA_STRATEGY_OUTPUT ?? 'test-results/v260-strategy';
const count = Number(process.argv[2] ?? 10);
assert(Number.isInteger(count) && count >= 2 && count % 2 === 0);
const matches = Array.from({length: count}, (_, index) =>
  JSON.parse(fs.readFileSync(join(dir, `${index}.json`), 'utf8')));
const sum = values => values.reduce((total, value) => total + value, 0);
const average = values => values.length ? sum(values) / values.length : null;
const tally = (rows, type) => rows.filter(row => row.action.type === type).length;
const actionGroups = ['attack_turn', 'attach_energy', 'evolve', 'bench_basic',
  'use_ability', 'play_supporter', 'play_stadium', 'use_stadium'];

function metrics(match, candidate) {
  const rows = match.rows.filter(row => row.candidate === candidate);
  const actor = rows[0]?.actor;
  const decisionsByTurn = new Map();
  for (const row of rows) {
    decisionsByTurn.set(row.turn, (decisionsByTurn.get(row.turn) ?? 0) + row.thinkMs);
  }
  const firstTurn = rows[0]?.turn;
  const firstReady = rows.find(r => r.development?.primary?.prepLowerBound === 0);
  const firstReadyReserve = rows.find(r => r.development?.reserve?.prepLowerBound === 0);
  const firstHighImpactAttack = rows.find(row => {
    if (row.action.type !== 'attack_turn') return false;
    const proof = runtime.previewAITerminal(row.observation, row.actor, row.action);
    if (proof?.taken > 0) return true;
    const hit = runtime.previewAIAttack(row.observation, row.actor, row.action, {
      evaluateKnockout: true, publicEnergyMove: true,
    });
    return hit.exact && hit.damage >= 90;
  });
  const firstDevelopmentTurn = row => row ? 1 + Math.floor((row.turn - firstTurn) / 2) : null;
  const old = rows[0]?.observation.players.find(p => p.id === actor);
  const final = match.finalBoard.find(p => p.id === actor);
  return {
    actions: rows.length,
    byType: Object.fromEntries(actionGroups.map(type => [type, tally(rows, type)])),
    prizes: old ? old.prizes - final.prizes : 0,
    firstReadyTurn: firstDevelopmentTurn(firstReady),
    firstReserveReadyTurn: firstDevelopmentTurn(firstReadyReserve),
    firstHighImpactAttackTurn: firstDevelopmentTurn(firstHighImpactAttack),
    mainPlanObservations: rows.filter(row => row.development?.primary).length,
    reservePlanObservations: rows.filter(row => row.development?.reserve).length,
    treeExecuted: rows.filter(row => row.treeEvaluations > 0).length,
    treeChosen: rows.filter(row => row.reason === 'teacher_tree').length,
    tacticalReasons: Object.fromEntries(['stage_skip_prize', 'stadium_before_pass', 'tree_before_lock', 'keep_lock', 'release_lock']
      .map(reason => [reason, rows.filter(row => row.reason === reason).length])),
    plansScored: sum(rows.map(row => row.planned)),
    energyMovesFiltered: sum(rows.map(row => row.energyMovesFiltered ?? 0)),
    scoreChanges: sum(rows.map(row => row.reweighted)),
    tacticalChanges: rows.filter(row => row.action !== undefined
      && JSON.stringify(row.action) !== JSON.stringify(row.incumbent) && row.incumbent).length,
    privacyAudits: rows.filter(row => row.privacy).length,
    maxActionMs: Math.max(0, ...rows.map(row => row.thinkMs)),
    maxOwnDecisionTurnMs: Math.max(0, ...decisionsByTurn.values()),
    targetOverruns: rows.filter(row => row.thinkMs > row.targetMs)
      .map(({step, turn, complexity, targetMs, thinkMs}) => ({step, turn, complexity, targetMs, thinkMs})),
  };
}

function lossReview(match) {
  const evidence = [];
  const rows = match.rows.filter(row => row.candidate);
  for (const row of rows) {
    const {actor, observation, legalActions, action, step, turn} = row;
    const own = observation.players.find(p => p.id === actor);
    const opponent = observation.players.find(p => p.id !== actor);
    const latest = row.after.find(p => p.id === actor);
    const proposed = ['attack_turn', 'end_turn', 'use_ability'].includes(action.type)
      ? runtime.previewAITerminal(observation, actor, action) : null;
    const alternatives = legalActions.filter(a => ['attack_turn', 'use_ability'].includes(a.type))
      .map(a => ({action: a, proof: runtime.previewAITerminal(observation, actor, a)}));
    const winning = alternatives.find(a => a.proof?.outcome === 'win');
    const knockout = alternatives.find(a => (a.proof?.taken ?? 0) > (proposed?.taken ?? 0));
    const reason = proposed?.outcome === 'loss' ? 'proven_immediate_loss'
      : winning && proposed?.outcome !== 'win' ? 'proven_win_available'
      : action.type === 'end_turn' && knockout ? 'passed_prize_taking_line'
      : action.type === 'attack_turn' && knockout ? 'attack_with_higher_immediate_prize_available'
      : action.type === 'end_turn' && legalActions.some(a => a.type === 'attack_turn') ? 'passed_with_legal_attack'
      : action.type === 'attach_energy' && row.development?.primary && row.development?.reserve
        && latest?.active?.id === row.development.primary.holder && !row.development.reserve.prepLowerBound
        ? 'attachment_with_ready_reserve' : null;
    if (reason) evidence.push({
      step, turn, reason, action, ownActive: own.active?.name, opponentActive: opponent.active?.name,
      prizes: [own.prizes, opponent.prizes], alternative: (winning ?? knockout)?.action,
    });
  }
  const mirror = matches[match.spec.index ^ 1];
  const firstDifference = mirror?.rows.findIndex((row, i) =>
    !match.rows[i] || JSON.stringify(row.action) !== JSON.stringify(match.rows[i].action));
  const divergence = Number.isInteger(firstDifference) && firstDifference >= 0
    ? {step: firstDifference, selected: match.rows[firstDifference]?.action, mirror: mirror.rows[firstDifference]?.action,
      cause: match.rows[firstDifference]?.reason, mirrorCause: mirror.rows[firstDifference]?.reason}
    : null;
  return {
    index: match.spec.index, winner: match.winner, divergence,
    finalBoard: match.finalBoard,
    ownPressure: {
      attacks: tally(rows, 'attack_turn'),
      blockingActionsBeforeAttack: rows.filter(row => row.action.type === 'attack_turn').map(row => ({
        step: row.step,
        visibleAlternatives: row.legalActions.filter(a => a.type === 'play_item' && a.selections?.stageTarget
          || a.type === 'use_stadium').length,
      })).filter(row => row.visibleAlternatives > 0),
    },
    lastCandidateSteps: rows.slice(-6).map(({step, turn, action, reason, after}) => ({step, turn, action, reason, after})),
    evidence,
  };
}

const games = matches.map(match => ({
  ...match.spec, outcome: match.outcome, failure: match.failure, winner: match.winner,
  maxTurnMs: Math.max(0, ...match.turns), candidate: metrics(match, true), control: metrics(match, false),
}));
const aggregate = (side, set = games) => {
  const sides = set.map(game => game[side]);
  return {
    actions: sum(sides.map(s => s.actions)),
    byType: Object.fromEntries(actionGroups.map(type => [type, sum(sides.map(s => s.byType[type]))])),
    prizes: sum(sides.map(s => s.prizes)),
    mainReady: sides.filter(s => s.firstReadyTurn !== null).length,
    meanMainReadyTurn: average(sides.map(s => s.firstReadyTurn).filter(v => v !== null)),
    reserveReady: sides.filter(s => s.firstReserveReadyTurn !== null).length,
    meanReserveReadyTurn: average(sides.map(s => s.firstReserveReadyTurn).filter(v => v !== null)),
    gamesWithHighImpactAttack: sides.filter(s => s.firstHighImpactAttackTurn !== null).length,
    meanFirstHighImpactAttackTurn: average(sides.map(s => s.firstHighImpactAttackTurn).filter(v => v !== null)),
    mainPlanObservations: sum(sides.map(s => s.mainPlanObservations)),
    reservePlanObservations: sum(sides.map(s => s.reservePlanObservations)),
    treeExecuted: sum(sides.map(s => s.treeExecuted)),
    treeChosen: sum(sides.map(s => s.treeChosen)),
    tacticalReasons: Object.fromEntries(Object.keys(sides[0]?.tacticalReasons ?? {})
      .map(reason => [reason, sum(sides.map(s => s.tacticalReasons[reason]))])),
    plansScored: sum(sides.map(s => s.plansScored)),
    energyMovesFiltered: sum(sides.map(s => s.energyMovesFiltered)),
    scoreChanges: sum(sides.map(s => s.scoreChanges)),
    tacticalChanges: sum(sides.map(s => s.tacticalChanges)),
    privacyAudits: sum(sides.map(s => s.privacyAudits)),
    maxActionMs: Math.max(0, ...sides.map(s => s.maxActionMs)),
    maxOwnDecisionTurnMs: Math.max(0, ...sides.map(s => s.maxOwnDecisionTurnMs)),
    targetOverruns: sum(sides.map(s => s.targetOverruns.length)),
  };
};
const candidate = aggregate('candidate');
const control = aggregate('control');
const outcomes = Object.fromEntries(['win', 'loss', 'draw', 'unfinished']
  .map(result => [result, games.filter(g => g.outcome === result).length]));
const pairOutcomes = {positive: 0, negative: 0, neutral: 0, incomplete: 0};
for (let i = 0; i < games.length; i += 2) {
  const pair = games.slice(i, i + 2);
  if (pair.some(g => g.outcome === 'unfinished')) {
    pairOutcomes.incomplete++;
    continue;
  }
  const result = sum(pair.map(g => g.outcome === 'win' ? 1 : g.outcome === 'loss' ? -1 : 0));
  pairOutcomes[result > 0 ? 'positive' : result < 0 ? 'negative' : 'neutral']++;
}
const discordant = pairOutcomes.positive + pairOutcomes.negative;
let probability = 0;
let mass = 2 ** -discordant;
for (let k = 0; k <= Math.min(pairOutcomes.positive, pairOutcomes.negative); k++) {
  probability += mass;
  mass *= (discordant - k) / (k + 1);
}
const signTestP = Math.min(1, 2 * probability);
const maxTurnMs = Math.max(...games.map(g => g.maxTurnMs));
const allCompleted = outcomes.unfinished === 0;
const eligibility = allCompleted && !candidate.targetOverruns && candidate.maxActionMs <= 5000
  && maxTurnMs <= 10000 && outcomes.win > outcomes.loss && pairOutcomes.positive > pairOutcomes.negative;
const completedPairs = games.filter(game => game.outcome !== 'unfinished'
  && games[game.index ^ 1]?.outcome !== 'unfinished');
const matchedComplete = {
  games: completedPairs.length,
  wins: completedPairs.filter(game => game.outcome === 'win').length,
  losses: completedPairs.filter(game => game.outcome === 'loss').length,
  candidate: aggregate('candidate', completedPairs),
  control: aggregate('control', completedPairs),
};
const report = {
  count, outcomes, pairOutcomes, signTestP, candidate, control, maxTurnMs, matchedComplete, games,
  scope: 'Actual v260 gateway. Thinking time includes legal menu generation and policy, with no device or Worker transport timing. Main and reserve metrics use visible nominal energy and evolution readiness.',
  expandTo100: count === 10 && eligibility && candidate.prizes >= control.prizes,
  expandTo500: count === 100 && eligibility && signTestP < 0.05,
};
fs.writeFileSync(join(dir, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
fs.writeFileSync(join(dir, 'loss-analysis.json'), JSON.stringify(matches.filter(m => m.outcome === 'loss').map(lossReview), null, 2) + '\n');
console.log(JSON.stringify({...report, games: undefined}, null, 2));
