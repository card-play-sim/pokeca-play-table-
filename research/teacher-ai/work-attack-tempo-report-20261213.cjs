'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const z = require('node:zlib');
const {readReceipt, writeReceipt} = require('./work-public-race-match-20261213.cjs');
const {pairedStatistics} = require('./work-public-race-report-20261213.cjs');

const reasonNames = new Set(['retain_attack_energy', 'extend_prize_runway', 'prize_before_refill',
  'damage_before_deckout', 'preserve_mandatory_draw', 'open_current_attack', 'prepare_known_followup']);
const compression = {params: {[z.constants.BROTLI_PARAM_QUALITY]: 5, [z.constants.BROTLI_PARAM_LGWIN]: 23}};
const signature = JSON.stringify;

function sideMetrics(game, player, arm) {
  const id = game.spec.decks[player === 'you' ? 0 : 1];
  const own = game.log.filter(row => row.actor === player);
  let prizeTakes = 0;
  let firstPrize = null;
  for (const row of game.log) {
    const before = row.observation.players.find(side => side.id === player).prizes;
    const after = row.after.find(side => side.id === player).prizes;
    if (before > after) {
      firstPrize ??= Math.ceil(row.turn / 2);
      prizeTakes += before - after;
    }
  }
  const turnCount = new Set(own.filter(row => row.observation.turnPlayer === player).map(row => row.turn)).size;
  const reasons = {};
  for (const row of own) {
    if (reasonNames.has(row.chosen.reason)) reasons[row.chosen.reason] = (reasons[row.chosen.reason] || 0) + 1;
  }
  return {id, arm, player, won: game.winner === player, attacks: own.filter(r => r.chosen.action.type === 'attack_turn').length,
    turnCount, firstPrize, prizeTakes, deckOut: game.endReason?.type === 'deck_out' && game.winner && game.winner !== player,
    noAttackPasses: own.filter(row => row.chosen.action.type === 'end_turn' &&
      !row.legalActions.some(action => action.type === 'attack_turn')).length,
    actions: own.length, reasons};
}

function tally(sides) {
  const sum = name => sides.reduce((n, row) => n + (row[name] || 0), 0);
  const median = values => {
    if (!values.length) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  };
  const prizes = sides.filter(side => side.firstPrize !== null);
  return {games: sides.length, wins: sum('won'), attacks: sum('attacks'), turns: sum('turnCount'),
    prizesTaken: sum('prizeTakes'), firstPrizeMedianOwnTurn: median(prizes.map(side => side.firstPrize)),
    noPrizeGames: sides.length - prizes.length, noAttackPasses: sum('noAttackPasses'),
    deckOutLosses: sum('deckOut'), actions: sum('actions'),
    changedActions: sides.reduce((n, side) => n + Object.values(side.reasons).reduce((a, b) => a + b, 0), 0)};
}

function bundle(input, output, phase, indexes) {
  if (!indexes.length) return;
  const file = phase + '-raw-' + indexes[0] + '-' + indexes.at(-1) + '.json.br';
  const first = path.join(output, file);
  if (fs.existsSync(first)) return;
  const members = indexes.map(index => ({index, receipt: readReceipt(path.join(input, index + '.json.gz'))}));
  const compressed = z.brotliCompressSync(Buffer.from(signature(members)), compression);
  fs.writeFileSync(first, compressed);
}

function restore(source, phase, output) {
  fs.mkdirSync(output, {recursive: true});
  for (const file of fs.readdirSync(source).filter(file =>
    file.startsWith(phase + '-raw-') && file.endsWith('.json.br'))) {
    const members = JSON.parse(z.brotliDecompressSync(fs.readFileSync(path.join(source, file))));
    for (const {index, receipt} of members) {
      const destination = path.join(output, index + '.json.gz');
      if (!fs.existsSync(destination)) writeReceipt(destination, receipt);
    }
  }
}

function summarize(input, output, phase, from = 0, to = Infinity) {
  const indexes = fs.readdirSync(input).filter(file => /^\d+\.json\.gz$/.test(file))
    .map(file => Number(file.split('.')[0])).filter(index => index >= from && index < to).sort((a, b) => a - b);
  const games = [];
  const legs = new Map();
  const safety = {privacyChecks: 0, privacyFailures: 0, terminalWins: 0, terminalMismatches: 0, avoidableProvenLosses: 0};
  for (const index of indexes) {
    const game = readReceipt(path.join(input, index + '.json.gz'));
    const {log, ...metadata} = game;
    const candidate = game.spec.candidateSeat;
    const baseline = candidate === 'you' ? 'ai' : 'you';
    assert(['revised','evaluation'].includes(game.spec.baselineVariant));
    for (const row of log) {
      if (row.privacy) {
        safety.privacyChecks++;
        if (!row.privacy.observation || !row.privacy.menu) safety.privacyFailures++;
      }
      if (row.chosen.reason === 'canonical_terminal_win') {
        safety.terminalWins++;
        if (game.winner !== row.actor) safety.terminalMismatches++;
      }
      const terminal = row.diagnostics.terminal || [];
      if (terminal.some(([action, value]) =>
        value.outcome === 'loss' && signature(action) === signature(row.chosen.action)) &&
        terminal.filter(([, value]) => value.outcome === 'loss').length < row.legalActions.length) {
        safety.avoidableProvenLosses++;
      }
    }
    const leg = game.spec.seed + '/' + game.spec.firstPlayer;
    const actions = log.map(row => [row.actor, signature(row.chosen.action), row.step]);
    const other = legs.get(leg);
    let firstDifference = null;
    if (other) {
      const limit = Math.min(actions.length, other.length);
      for (let i = 0; i < limit; i++) {
        if (signature(actions[i]) !== signature(other[i])) {firstDifference = i; break;}
      }
      if (firstDifference === null && actions.length !== other.length) firstDifference = limit;
    } else legs.set(leg, actions);
    games.push({...metadata, index, own: sideMetrics(game, candidate, 'tempo'),
      baseline: sideMetrics(game, baseline, 'revised'), ...(other ? {firstDifference} : {})});
  }
  for (let i = 0; i < indexes.length; i += 10) bundle(input, output, phase, indexes.slice(i, i + 10));
  const own = games.map(game => game.own);
  const baseline = games.map(game => game.baseline);
  const ids = [...new Set(own.map(side => side.id))];
  const wins = games.filter(game => game.outcome === 'win').length;
  const losses = games.filter(game => game.outcome === 'loss').length;
  const unfinished = games.filter(game => game.outcome === 'unfinished').length;
  const paired = pairedStatistics(games);
  const maxActionMs = Math.max(0, ...games.map(game => game.maxActionMs));
  const maxTurnMs = Math.max(0, ...games.map(game => game.maxTurnMs));
  const verified = games.length === 100 && !unfinished && !safety.privacyFailures && !safety.terminalMismatches &&
    !safety.avoidableProvenLosses && maxActionMs <= 5000 && maxTurnMs <= 10000;
  const result = {games: games.length, wins, losses, draws: games.length - wins - losses - unfinished,
    unfinished, maxActionMs, maxTurnMs, safety, candidate: tally(own), baseline: tally(baseline),
    byDeck: Object.fromEntries(ids.map(id => [id, {
      candidate: tally(own.filter(side => side.id === id)), baseline: tally(baseline.filter(side => side.id === id))
    }])),
    differencesAcrossSwappedLegs: games.filter(game => Number.isInteger(game.firstDifference)).length,
    pairedP: paired.twoSidedSignFlipP, expand: verified && wins > losses && paired.twoSidedSignFlipP !== null &&
      paired.twoSidedSignFlipP < .05, details: games};
  fs.writeFileSync(path.join(output, phase + '-summary.json'), JSON.stringify(result, null, 2) + '\n');
  const {details, byDeck, ...summary} = result;
  console.log(signature(summary));
}

if (require.main === module) {
  const [mode, input, output, phase, from = '0', to = 'Infinity'] = process.argv.slice(2);
  if (mode === 'restore') restore(input, phase, output);
  else summarize(input, output, phase, Number(from), Number(to));
}
