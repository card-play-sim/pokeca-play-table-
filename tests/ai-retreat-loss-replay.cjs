'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const vm = require('node:vm');
const { decks, alternateDecks } = require('./ai-strength-benchmark-real.cjs');

function loadEngine(bundle) {
  const scope = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(bundle, scope);
  return scope.window.Pokeca;
}

function historicalEngine(commit) {
  const bundle = execFileSync('git', ['show', commit + ':ui/engine.bundle.js'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return loadEngine(bundle);
}

const engine = loadEngine(fs.readFileSync('ui/engine.bundle.js', 'utf8'));
const before = historicalEngine('18cd748ac').chooseTacticalCandidate;
const control = historicalEngine('b914628c6').chooseStrategicCandidate;
const after = engine.chooseTacticalCandidate;
const cases = [
  { seed: 191089423, decks: [decks[1], decks[3]], firstPlayer: 'you', trial: 'you', divergence: 18, expectedMove: 'attack_turn', attackTurn: 3 },
  { seed: 1091988333, decks: [alternateDecks[1], alternateDecks[3]], firstPlayer: 'ai', trial: 'you', divergence: 22, expectedMove: 'attack_turn', attackTurn: 8 },
  { seed: 4246706327, decks: [decks[0], decks[1]], firstPlayer: 'ai', trial: 'ai', divergence: 20, expectedMove: 'retreat', attackTurn: 7 }
];

function restore(saved) {
  let state = JSON.parse(saved);
  const rng = state.referenceRngState;
  assert(Number.isInteger(rng), 'the replay has a match-owned RNG stream');
  const port = engine.createUIPort({ getGame: () => state, setGame: next => { state = next; } });
  assert(port.loadGame(state).ok, 'the recorded battle restores through the real UI port');
  assert.equal(port.getSnapshot().referenceRngState, rng, 'restore preserves the battle RNG');
  return port;
}

async function play(port, trial, policy, step) {
  const state = port.getSnapshot();
  const actor = state.pendingPrizeSelection?.playerId || state.pendingReferenceChoice?.playerId || state.turnPlayer;
  let action;
  const result = await engine.chooseAndDispatch(port, actor, input => {
    const options = { ...input, legalActions: input.legalActions.filter(move => move.type !== 'draw') };
    action = (actor === trial ? policy : control)(options);
    assert(options.legalActions.includes(action));
    return action;
  });
  assert(result.ok && !result.aiDiagnostic?.truncated, JSON.stringify({ step, errors: result.errors }));
  return { actor, action, turn: state.turnNumber };
}

async function finish(saved, fixture, policy) {
  const port = restore(saved);
  let firstMove, nextAttack;
  for (let step = fixture.divergence; step <= 400; step++) {
    const state = port.getSnapshot();
    if (state.status === 'finished') return { firstMove, nextAttack, winner: state.winner, steps: step };
    assert(step < 400, 'the benchmark action limit still applies');
    const turn = await play(port, fixture.trial, policy, step);
    firstMove ??= turn.action.type;
    if (turn.actor === fixture.trial && turn.action.type === 'attack_turn') nextAttack ??= turn.turn;
  }
}

async function main() {
  for (const fixture of cases) {
    let seed = fixture.seed;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const match = engine.createReferenceValidationMatch({ decks: fixture.decks },
      { rng, firstPlayer: fixture.firstPlayer, firstDeck: 0 });
    assert(match.ok);
    const port = restore(JSON.stringify(match.game));
    for (let step = 0; step < fixture.divergence; step++) await play(port, fixture.trial, before, step);
    const saved = JSON.stringify(port.getSnapshot());
    const state = JSON.parse(saved);
    assert.equal(state.turnPlayer, fixture.trial);
    const options = engine.getAIPolicyOptions(state, fixture.trial);
    assert.equal(control(options).type, 'attack_turn');
    assert.equal(before(options).type, 'retreat');
    assert.equal(JSON.stringify(restore(saved).getSnapshot()) === JSON.stringify(restore(saved).getSnapshot()),
      true, 'both branches use the same normalized snapshot');
    const prior = await finish(saved, fixture, before);
    const candidate = await finish(saved, fixture, after);
    assert.equal(candidate.firstMove, fixture.expectedMove, `seed ${fixture.seed}: retreat must earn its cost`);
    assert.equal(candidate.nextAttack, fixture.attackTurn, `seed ${fixture.seed}: legal attack timing`);
    console.log(JSON.stringify({ seed: fixture.seed, step: fixture.divergence, prior, candidate }));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
