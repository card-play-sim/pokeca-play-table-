'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {makeEngine, readReceipt} = require('./work-public-race-match-20261213.cjs');
const {findStallExit} = require('./work-public-race-policy-20261213.cjs');
const {conserveDrawAttack} = require('./tree-conserve-draw-attack-20261213.cjs');

const key = JSON.stringify;
const max = values => Math.max(0, ...values);
const winsOf = games => games.filter(g => g.outcome === 'win').length;
const lossesOf = games => games.filter(g => g.outcome === 'loss').length;
const aggregate = games => ({
  wins: winsOf(games), losses: lossesOf(games), draws: games.filter(g => g.outcome === 'draw').length,
  unfinished: games.filter(g => g.outcome === 'unfinished').length,
  maxActionMs: max(games.map(g => g.maxActionMs)),
  maxTurnMs: max(games.map(g => g.maxTurnMs))
});

function rootCandidates(row, runtime) {
  const state = row.observation;
  const active = state.players.find(p => p.id === row.actor)?.active;
  if (!active || state.pendingReferenceChoice || state.pendingPrizeSelection) return [];
  const opponent = state.players.find(p => p.id !== row.actor);
  const selected = key(row.chosen.action);
  const base = row.diagnostics.terminal.find(([a]) => key(a) === selected)?.[1];
  const alternatives = [];
  for (const [action, preview] of row.diagnostics.terminal) {
    if (key(action) === selected || preview.outcome === 'loss' || preview.outcome === 'draw') continue;
    if (preview.outcome !== 'win' && preview.taken <= (base?.taken || 0)) continue;
    if (preview.outcome !== 'win' && row.chosen.action.type !== 'end_turn' &&
        row.chosen.action.type !== 'attack_turn') continue;
    const actionName = action.type === 'attack_turn' ? runtime.record(active)?.attacks?.[action.attackIndex]?.name : null;
    alternatives.push({
      kind: preview.outcome === 'win' ? 'canonical_win' : 'additional_immediate_prizes',
      action, attack: actionName, prizes: preview.taken, knockouts: preview.knockouts
    });
  }

  const canAssessRetreat = row.chosen.action.type === 'end_turn' && row.legalActions.some(a => a.type === 'retreat');
  if (!canAssessRetreat) return alternatives;
  for (const action of row.legalActions.filter(a => a.type === 'retreat').slice(0, 12)) {
    const preview = runtime.previewAITransition(state, row.actor, action, {tactical: true});
    if (!preview) continue;
    const follow = runtime.previewAIOptions(preview, row.actor, {attacks: 8, preparations: 0, publicEnergyMove: true});
    for (const move of follow.moves) {
      const exact = runtime.previewAIAttack(preview, row.actor, move, {evaluateKnockout: true, publicEnergyMove: true});
      if (!exact.exact || !opponent.active || exact.damage < opponent.active.hp - opponent.active.damage) continue;
      const result = runtime.previewAITerminal(preview, row.actor, move);
      if (!result?.taken || result.outcome === 'loss' || result.outcome === 'draw') continue;
      alternatives.push({kind: 'retreat_into_exact_knockout', action, follow: move, prizes: result.taken});
      break;
    }
  }
  return alternatives;
}

function analyseLoss(game, index) {
  const runtime = makeEngine(game.spec.seed, true).runtime;
  const actor = game.spec.candidateSeat;
  const ownRows = game.log.filter(row => row.actor === actor);
  const opportunities = [];
  const passTurns = [];
  const exhaustion = [];
  const branchEvidence = [];
  for (const row of ownRows) {
    const own = row.observation.players.find(p => p.id === actor);
    const after = row.after.find(p => p.id === actor);
    const action = row.chosen.action;
    const label = {step: row.step, turn: row.turn, active: own.active?.name};
    const original = row.legalActions.find(move => key(move) === key(action));
    const input = {observation: row.observation, legalActions: row.legalActions};
    const alternatives = rootCandidates(row, runtime);
    if (original) {
      const conserved = conserveDrawAttack(input, original, runtime, {maxReserveEnergy: 2});
      if (conserved !== original) alternatives.push({kind: 'conserve_deck_with_exact_knockout', action: conserved});
      const stallExit = findStallExit(input, original, runtime, () => false);
      if (stallExit) alternatives.push({kind: 'free_retreat_into_hand_refill', action: stallExit});
    }
    if (alternatives.length) opportunities.push({...label, selected: action, alternatives});
    const considered = Object.entries(row.diagnostics.evaluated).sort((a, b) => b[1].score - a[1].score);
    const alternate = considered.find(([candidate]) => candidate !== key(action));
    if (alternate && branchEvidence.length < 6) {
      branchEvidence.push({...label, selected: action, alternative: JSON.parse(alternate[0]),
        projectedScore: alternate[1].score, depth: alternate[1].depth});
    }
    if (action.type === 'end_turn' && !row.legalActions.some(a => a.type === 'attack_turn')) {
      passTurns.push({...label, deck: own.deckCount, hand: own.hand.length, bench: own.bench.length,
        legalPreparations: row.legalActions.filter(a => a.type !== 'end_turn').map(a => a.type)});
    }
    if (own.deckCount <= 8 || after.deck <= 3) exhaustion.push({
      ...label, action, before: own.deckCount, after: after.deck
    });
  }
  const final = game.finalBoard.find(p => p.id === actor);
  const rival = game.finalBoard.find(p => p.id !== actor);
  const cause = game.endReason?.type === 'deck_out' ? 'deck_out' :
    rival.prizes === 0 ? 'opponent_completed_prizes' :
      !final.active && !final.bench.length ? 'lost_all_pokemon' : 'other_engine_terminal';
  const candidates = opportunities.flatMap(row => row.alternatives);
  const advice = candidates.length ? [...new Set(candidates.map(candidate => candidate.kind))] :
    exhaustion.length && cause === 'deck_out' ? ['leave_draw_reserve_before_final_mandatory_draw'] :
      passTurns.length >= 3 ? ['inspect_legal_single_turn_development_and_bench_progress'] :
        ['inspect_promotion_and_retaliation_on_the_last_prize_exchange'];
  return {
    index, spec: game.spec, cause, advice, final, rival,
    candidateTurns: new Set(ownRows.map(row => row.turn)).size,
    attackCount: ownRows.filter(row => row.chosen.action.type === 'attack_turn').length,
    passTurns, exhaustion, opportunities, branchEvidence
  };
}

function pairedStatistics(games) {
  const groups = new Map();
  for (const game of games) {
    if (!groups.has(game.spec.seed)) groups.set(game.spec.seed, []);
    groups.get(game.spec.seed).push(game);
  }
  const blocks = [...groups.values()].map(group => ({
    seed: group[0].spec.seed,
    completed: group.filter(game => game.outcome !== 'unfinished').length,
    ...aggregate(group)
  }));
  if ([...groups.values()].some(group => group.length !== 4) || blocks.some(group => group.completed !== 4)) {
    return {blocks, twoSidedSignFlipP: null};
  }
  const observed = winsOf(games) - lossesOf(games);
  let distribution = new Map([[0, 1]]);
  for (const group of blocks) {
    const difference = group.wins - group.losses;
    const next = new Map();
    for (const [score, count] of distribution) {
      for (const value of [score + difference, score - difference]) {
        next.set(value, (next.get(value) ?? 0) + count);
      }
    }
    distribution = next;
  }
  const extreme = [...distribution].reduce((n, [difference, count]) =>
    n + (Math.abs(difference) >= Math.abs(observed) ? count : 0), 0);
  return {blocks, twoSidedSignFlipP: extreme / 2 ** blocks.length};
}

function report(input, output, phase) {
  fs.mkdirSync(output, {recursive: true});
  const indexed = fs.readdirSync(input).filter(file => /^\d+\.json\.gz$/.test(file))
    .map(file => [Number(file.split('.')[0]), file]).sort((a, b) => a[0] - b[0]);
  const games = [];
  const losses = [];
  for (const [index, file] of indexed) {
    const source = path.join(input, file);
    const game = readReceipt(source);
    if (game.outcome === 'loss') losses.push(analyseLoss(game, index));
    const destination = path.join(output, phase + '-' + index + '.json.br');
    if (!fs.existsSync(destination)) {
      const json = zlib.gunzipSync(fs.readFileSync(source));
      fs.writeFileSync(destination, zlib.brotliCompressSync(json, {params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
        [zlib.constants.BROTLI_PARAM_LGWIN]: 23
      }}));
    }
    const {log, ...small} = game;
    const reasons = {};
    for (const row of log) {
      if (row.actor === game.spec.candidateSeat) reasons[row.chosen.reason] = (reasons[row.chosen.reason] ?? 0) + 1;
    }
    games.push({...small, index, actions: log.length, reasons,
      privacy: log.filter(row => row.privacy).map(row => ({step: row.step, ...row.privacy}))});
  }
  const deckIds = [...new Set(games.flatMap(g => g.spec.decks))];
  const report = {
    ...aggregate(games), actions: games.reduce((n, g) => n + g.actions, 0),
    privacyAudits: games.flatMap(g => g.privacy).length,
    privacyFailures: games.flatMap(g => g.privacy).filter(a => !a.observation || !a.menu).length,
    byCandidateDeck: Object.fromEntries(deckIds.map(id => [id, aggregate(games.filter(g =>
      g.spec.decks[g.spec.candidateSeat === 'you' ? 0 : 1] === id))])),
    byStart: {
      first: aggregate(games.filter(g => g.spec.candidateSeat === g.spec.firstPlayer)),
      second: aggregate(games.filter(g => g.spec.candidateSeat !== g.spec.firstPlayer))
    },
    paired: pairedStatistics(games), games
  };
  for (const [name, value] of [['summary', report], ['losses', losses]]) {
    fs.writeFileSync(path.join(output, phase + '-' + name + '.json'), JSON.stringify(value, null, 2) + '\n');
  }
  console.log(key({...aggregate(games), actions: report.actions, privacyAudits: report.privacyAudits,
    analysedLosses: losses.length, pairedP: report.paired.twoSidedSignFlipP}));
}

if (require.main === module) report(...process.argv.slice(2));
module.exports = {report, analyseLoss, pairedStatistics};
