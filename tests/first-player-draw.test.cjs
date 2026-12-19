'use strict';
// Regression: the first player must draw one card at the start of the first
// turn, like every other turn start. Setup deals seven cards and placement
// moves the Active (and any Bench) out of the hand, so a first player who
// places only an Active begins the game with six cards unless the turn-start
// draw is applied. Turn-start draws for later turns happen in endTurn; the
// opening turn needs the same draw when the match is created.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const deckA = { id: 'deck-a', name: 'デッキA', cards: [print('45770', 4), print('49263', 4), print('49460', 26), print('49463', 26)] };
const deckB = { id: 'deck-b', name: 'デッキB', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)] };
// Deterministic rng so the scenario is stable.
const rng = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const player = (g, id) => g.players.find(p => p.id === id);
const zoneCount = p => p.hand.length + p.deck.length + p.prizes + (p.active ? 1 : 0) + p.bench.length + p.discard.length;

function createMatch(E, firstPlayer, seed) {
  const manifest = { decks: [deckA, deckB] };
  const result = E.createReferenceValidationMatch(manifest, { rng: rng(seed), firstPlayer, startingBench: { you: [], ai: [] } });
  assert(result.ok, 'match creation succeeds: ' + JSON.stringify(result.stage || ''));
  return result.game;
}

// --- First player draws at the start of turn 1 (both seats) ---
for (const firstPlayer of ['you', 'ai']) {
  const E = loadEngine();
  const g = createMatch(E, firstPlayer, 20261219);
  const first = player(g, firstPlayer), second = player(g, firstPlayer === 'you' ? 'ai' : 'you');
  assert.equal(g.turnPlayer, firstPlayer);
  assert.equal(g.turnNumber, 1);
  // Seven opening cards minus placed Pokemon plus the turn-start draw.
  assert.equal(first.hand.length, 7 - (first.active ? 1 : 0) - first.bench.length + 1,
    `first player (${firstPlayer}) hand includes the turn-start draw`);
  assert.equal(second.hand.length, 7 - (second.active ? 1 : 0) - second.bench.length,
    `second player (${second.id}) has not drawn yet`);
  assert.equal(zoneCount(first), 60, 'first player card conservation');
  assert.equal(zoneCount(second), 60, 'second player card conservation');
  assert(g.history.some(h => h.type === 'draw' && h.details.playerId === firstPlayer && h.details.count === 1),
    'turn-start draw is recorded in history');
  console.log('PASS first-player turn-start draw:', firstPlayer);
}

// --- Later turn starts still draw exactly once ---
{
  const E = loadEngine();
  const g = createMatch(E, 'you', 777);
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const beforeSecond = player(g, 'ai').hand.length;
  const ended = port.dispatch('you', { type: 'end_turn' });
  assert(ended.ok, 'first player ends turn: ' + JSON.stringify(ended.errors || ''));
  assert.equal(player(g, 'ai').hand.length, beforeSecond + 1, 'second player draws at turn 2 start');
  const beforeFirst = player(g, 'you').hand.length;
  const ended2 = port.dispatch('ai', { type: 'end_turn' });
  assert(ended2.ok, 'second player ends turn: ' + JSON.stringify(ended2.errors || ''));
  assert.equal(player(g, 'you').hand.length, beforeFirst + 1, 'first player draws at turn 3 start');
  console.log('PASS later turn-start draws unchanged');
}

// --- Online lockstep: both devices build the same opening state ---
{
  const E1 = loadEngine(), E2 = loadEngine();
  const g1 = createMatch(E1, 'you', 424242), g2 = createMatch(E2, 'you', 424242);
  assert.equal(JSON.stringify(g1.players.map(p => p.hand.map(c => c.id))),
    JSON.stringify(g2.players.map(p => p.hand.map(c => c.id))), 'opening hands are deterministic across instances');
  console.log('PASS deterministic opening across instances');
}
console.log('first-player-draw PASS');
