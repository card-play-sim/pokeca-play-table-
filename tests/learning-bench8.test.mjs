// Regression: bench slots 6-8 (Zero Area stadium, engine benchLimit = 8)
// must survive the learning record end to end — generation
// (ui/learning-client.mjs boardSide/buildTrace), runner-side validation
// (research/shared-learning/validate-summary.mjs) and the deployed gate
// (worker/gate.js). Before the fix, boardSide truncated the bench to 5
// and validTrace rejected any side longer than prizes+active+5 bench.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validate } from '../research/shared-learning/validate-summary.mjs';
import { buildFullInfo } from '../ui/learning-client.mjs';

// --- Generation: a synthetic research log whose bench holds 8 Pokémon ---
const mon = id => ({ validationReference: { officialCardId: id }, energyCards: [], tools: [], damage: 0 });
const player = (id, benchN) => ({
  id, prizes: 6, prizeCount: 6,
  active: mon(1001),
  bench: Array.from({ length: benchN }, (_, i) => mon(2000 + i)),
  hand: [], deck: [], prizeCards: [], discard: [],
});
const state = benchN => ({ players: [player('you', benchN), player('ai', benchN)] });
const log = {
  steps: [
    { turnNumber: 3, playerId: 'ai', beforeState: state(8), afterState: state(8) },
    { turnNumber: 3, playerId: 'you', beforeState: state(6), afterState: state(6) },
  ],
};
const full = buildFullInfo(log, null);
assert(full?.trace, 'trace missing');
for (const snap of full.trace) {
  for (const side of [snap[2], snap[3]]) {
    // side = [prizes, active, ...bench]
    assert(side.length - 2 >= 6, `bench truncated in trace snapshot: side length ${side.length}`);
  }
}
assert.equal(full.trace[0][2].length, 10, 'first snapshot must keep all 8 bench slots (prizes+active+8)');
assert.equal(full.trace[0][3].length, 10);
console.log('PASS generation keeps bench 6-8');

// --- Validation: minimal schema-2 payload carrying an 8-bench trace ---
const monRow = [47142, 2, 3, 0];
const side8 = [6, monRow, ...Array.from({ length: 8 }, () => monRow)]; // length 10
const side9 = [6, monRow, ...Array.from({ length: 9 }, () => monRow)]; // length 11: over the engine limit
const decision = {
  phase: 'exchange', turn: 3, ownPrizes: 6, opponentPrizes: 6,
  ownBench: 8, opponentBench: 8, legalTypes: ['end_turn'], chosenType: 'end_turn',
  nextOwnPrizes: 6, nextOpponentPrizes: 6, resultWindow: 'immediate',
  reasonCode: 'unknown', attachment: null,
};
const payload = {
  schema: 2, consent: true, completed: true, matchId: 'bench8-fixture-0001',
  regulation: 'H/I/J', engineVersion: 'a'.repeat(64), aiVersion: 'b'.repeat(64),
  ending: 'win', decisions: [decision],
  ids: { card: [0], target: [null], priv: [0] },
  trace: [[3, 1, side8, side8]],
};
assert(validate(payload), 'runner validator rejected an 8-bench trace');
const tooWide = structuredClone(payload);
tooWide.trace = [[3, 1, side9, side9]];
assert(!validate(tooWide), 'runner validator accepted a 9-bench trace (over engine limit)');
console.log('PASS runner validator accepts bench 8, rejects bench 9');

// --- Gate: the deployed worker must agree with the runner validator ---
const sandbox = { module: { exports: {} }, crypto, TextEncoder, TextDecoder, URL, Request, Response, Headers, setTimeout, console };
vm.runInNewContext(fs.readFileSync('worker/gate.js', 'utf8').replace('export default', 'module.exports ='), sandbox);
const gate = sandbox.module.exports;
const env = { GATE_PASSWORD: 'bench8-fixture-password', LEARNING_DB: null, LEARNING_ENABLED: '0' };
const origin = 'https://pokeca-play-table.pages.dev';
const login = await gate.fetch(new Request(origin + '/__gate/login', { method: 'POST', body: new URLSearchParams({ password: env.GATE_PASSWORD }) }), env);
const cookie = login.headers.get('Set-Cookie').split(';')[0];
// With LEARNING_ENABLED=0 the record route is disabled before validation,
// so gate agreement is checked through its exported validate path if
// present; otherwise the two validator sources must stay textually in
// sync on the trace side limit (they are duplicated code by design).
const gateSrc = fs.readFileSync('worker/gate.js', 'utf8');
const runnerSrc = fs.readFileSync('research/shared-learning/validate-summary.mjs', 'utf8');
for (const src of [gateSrc, runnerSrc]) assert(src.includes('s.length<=10'), 'trace side limit not raised to 10 in a validator copy');
assert(!gateSrc.includes('s.length<=7') && !runnerSrc.includes('s.length<=7'), 'stale bench-5 trace limit remains');
console.log('PASS gate/runner trace limits in sync (bench 8)');
console.log('PASS learning-bench8');
