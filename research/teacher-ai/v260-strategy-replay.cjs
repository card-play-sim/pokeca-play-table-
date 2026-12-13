'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {brotliDecompressSync} = require('node:zlib');
const {join} = require('node:path');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');
const {chooseIntegratedPreparation} = require('./v260-strategy-integration.cjs');
const {selectStrategy} = require('./v260-strategy-policy.cjs');
const data = require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');

const archive = process.argv[2] ?? 'reports/v260-human-strategy-20261213/strategy-match-archive/before';
const readMatch = index => JSON.parse(brotliDecompressSync(fs.readFileSync(join(archive, `${index}.json.br`))));
const gameContext = loadStrategyEngine();
const {engine, runtime, filterRepeatedEnergyMoves} = gameContext;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function replayStageSkip() {
  const {rows, spec} = readMatch(1);
  let seed = spec.seed;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const decks = spec.decks.map(id => data.decks.find(deck => deck.id === id));
  const built = engine.createReferenceValidationMatch({decks}, {rng, firstPlayer: spec.firstPlayer, firstDeck: 0});
  assert(built.ok);
  let game = built.game;
  const port = engine.createUIPort({getGame: () => game, setGame: next => { game = next; }});
  const focus = 65;
  for (const row of rows.slice(0, focus)) {
    const result = await engine.chooseAndDispatch(port, row.actor, current => {
      assert(same(current.observation, row.observation), `replay state at ${row.step}`);
      const action = current.legalActions.find(a => same(a, row.action));
      assert(action, `original action at ${row.step}`);
      return action;
    });
    assert(result.ok && !result.aiDiagnostic.truncated);
  }
  const row = rows[focus];
  const current = engine.getAIPolicyOptions(game, row.actor);
  const normal = current.legalActions.find(a => same(a, row.action));
  assert(normal);
  assert(same(row.observation, current.observation));
  const options = {expired: () => false, reason: 'public_strategy'};
  const chosen = chooseIntegratedPreparation(current, normal, runtime, options);
  assert.equal(chosen.reason, 'stage_skip_prize');
  assert.equal(chooseIntegratedPreparation(current, normal, runtime, {
    ...options, expired: () => true,
  }).action, normal);
  assert.equal(chooseIntegratedPreparation(current, normal, runtime, {
    ...options, reason: 'terminal_gate',
  }).action, normal);
  const choice = await engine.chooseAndDispatch(port, row.actor, q => q.legalActions.find(a => same(a, chosen.action)));
  assert(choice.ok && !choice.aiDiagnostic.truncated);
  const side = game.players.find(p => p.id === row.actor);
  assert.equal(side.active.name, 'フーディン');

  const attack = await engine.chooseAndDispatch(port, row.actor, q => {
    const selected = q.legalActions.find(a => a.type === 'attack_turn'
      && runtime.previewAITerminal(q.observation, row.actor, a)?.taken === 1);
    assert(selected);
    return selected;
  });
  assert(attack.ok && !attack.aiDiagnostic.truncated);
  const prizesBefore = row.observation.players.find(p => p.id === row.actor).prizes;
  const prizesAfter = game.players.find(p => p.id === row.actor).prizes;
  const pending = game.pendingPrizeSelection?.playerId === row.actor ? game.pendingPrizeSelection.count : 0;
  assert.equal(prizesBefore - prizesAfter + pending, 1);
  return {pastActionsReplayed: focus, evolvedAt: row.step, prizesProvenAndAwarded: 1};
}

function replayEnergyRouting() {
  const match = readMatch(4);
  const rows = match.rows.filter(row => row.turn === match.rows.at(-1).turn
    && row.action.type === 'use_ability');
  const blocked = rows.filter(row => !filterRepeatedEnergyMoves(row, runtime).legalActions.some(action => same(action, row.action)));
  assert(blocked.length > 0);
  const input = blocked[0];
  const decision = selectStrategy(gameContext, input, {
    candidate: true, expired: () => false, gateExpired: () => false, tacticalExpired: () => false,
  });
  assert(input.legalActions.includes(decision.action));
  assert(decision.energyMovesFiltered > 0 && !same(decision.action, input.action));
  const chosen = runtime.previewAITerminal(input.observation, input.actor, decision.action);
  assert(chosen?.outcome !== 'loss');
  return {historicalMoves: rows.length, lowValueMovesRejected: blocked.length, checkedStep: input.step};
}

(async () => {
  const stageSkip = await replayStageSkip();
  const energyRouting = replayEnergyRouting();
  console.log(JSON.stringify({stageSkip, energyRouting}, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
