'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');

const dir = process.argv[2] ?? 'test-results/v260-activation-final';
const count = Number(process.argv[3] ?? 10);
assert(Number.isInteger(count) && count > 0 && count % 2 === 0);
const games = Array.from({length: count}, (_, n) =>
  JSON.parse(fs.readFileSync(join(dir, `${n}.json`), 'utf8')));
const paired = games.filter(g => g.outcome !== 'unfinished' && games[g.spec.index ^ 1]?.outcome !== 'unfinished');
const sum = rows => rows.reduce((n, x) => n + x, 0);
const max = values => Math.max(0, ...values);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tally = (rows, key) => {
  const result = {};
  for (const row of rows) result[key(row)] = (result[key(row)] ?? 0) + 1;
  return result;
};
const counts = ['win', 'loss', 'draw', 'unfinished'];

function stats(games, candidate) {
  const decisions = games.flatMap(g => g.rows.filter(r => r.candidate === candidate));
  const sides = games.flatMap(g => {
    const rows = g.rows.filter(r => r.candidate === candidate);
    if (!rows.length) return [];
    const actor = rows[0].actor;
    const other = g.finalBoard.find(p => p.id === actor);
    return [{rows, actor, prizes: rows[0].observation.players.find(p => p.id === actor).prizes - other.prizes,
      ownDeck: other.deckCount, won: g.winner === actor}];
  });
  const byId = action => action.type;
  const mainStates = decisions.filter(r => r.development?.primary?.prepLowerBound === 0).length;
  const reserveStates = decisions.filter(r => r.development?.reserve?.prepLowerBound === 0).length;
  const visible = decisions.filter(r => r.development !== null).length;
  const firstReady = role => sides.map(({rows}) => {
    const first = rows.find(r => r.development?.[role]?.prepLowerBound === 0);
    return first ? 1 + Math.floor((first.turn - rows[0].turn) / 2) : null;
  });
  const mainTurns = firstReady('primary');
  const reserveTurns = firstReady('reserve');
  const opportunities = decisions.flatMap(row => (row.opportunities ?? []).map(option => ({
    key: option.reason, step: row.step, turn: row.turn, action: option.action, before: row.stadiumType,
    status: same(row.action, option.action) ? 'selected' : option.disposition ?? 'superseded_by_tactic',
    impact: option.impact,
    effect: same(row.action, option.action) ? row.effect : undefined,
  })));
  const declines = decisions.flatMap(row => (row.declined ?? []).map(d => d.reason));
  const seconds = Object.fromEntries(['simple','normal','complex'].map(kind => [
    kind, {maximumMs: max(decisions.filter(r => r.complexity === kind).map(r => r.thinkMs)),
      overruns: decisions.filter(r => r.complexity === kind && r.thinkMs > r.targetMs).length},
  ]));
  return {
    decisions: decisions.length, recognizedPositionCount: visible, mainStates, reserveStates,
    mainReadyGames: mainTurns.filter(n => n !== null).length,
    reserveReadyGames: reserveTurns.filter(n => n !== null).length,
    meanFirstMainTurn: mainTurns.some(n => n !== null)
      ? sum(mainTurns.filter(n => n !== null)) / mainTurns.filter(n => n !== null).length : null,
    meanFirstReserveTurn: reserveTurns.some(n => n !== null)
      ? sum(reserveTurns.filter(n => n !== null)) / reserveTurns.filter(n => n !== null).length : null,
    byAction: tally(decisions.map(r => r.action), byId),
    prizes: sum(sides.map(s => s.prizes)), deckOuts: sides.filter(s => s.ownDeck === 0 && !s.won).length,
    treeEvaluated: decisions.filter(r => r.treeEvaluations > 0).length,
    treeSelected: decisions.filter(r => r.reason === 'teacher_tree').length,
    readinessEvaluations: sum(decisions.map(r => r.planned)),
    substitutedHiddenZones: decisions.filter(r => r.privacy).length,
    energyMovesFiltered: sum(decisions.map(r => r.energyMovesFiltered)),
    opportunityOutcomes: tally(opportunities, o => `${o.key}:${o.status}`),
    selectedTactics: opportunities.filter(o => o.status === 'selected'),
    declined: tally(declines, reason => reason), thinking: seconds,
    maxActionMs: max(decisions.map(r => r.thinkMs)),
    maxOwnDecisionTurnMs: max(sides.flatMap(({rows}) => {
      const totals = new Map();
      for (const r of rows) totals.set(r.turn, (totals.get(r.turn) ?? 0) + r.thinkMs);
      return [...totals.values()];
    })),
  };
}

const all = Object.fromEntries(counts.map(key => [key, games.filter(g => g.outcome === key).length]));
const completePairs = Object.fromEntries(counts.map(key => [key, paired.filter(g => g.outcome === key).length]));
const details = games.map(g => ({
  spec: g.spec, winner: g.winner, outcome: g.outcome, failure: g.failure, maxTurnMs: max(g.turns),
  privacyAudits: g.rows.filter(r => r.privacy).length,
  candidateDeckOut: g.outcome === 'loss' && g.finalBoard.some(p => p.id === g.spec.candidateSeat && p.deckCount === 0 && p.active),
}));
const output = {all, completePairs, maxTurnMs: max(games.flatMap(g => g.turns)),
  candidate: stats(games, true), control: stats(games, false),
  pairedCandidate: stats(paired, true), pairedControl: stats(paired, false), games: details};
console.log(JSON.stringify(output, null, 2));
