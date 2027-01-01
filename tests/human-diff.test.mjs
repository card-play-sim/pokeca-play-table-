// Human-difference tests (pro-humandiff.mjs).
// Synthetic fixtures drive the three verdict paths; the real-record
// section runs only when the locally saved D1 evidence file exists
// (it is operator material, not repo material) and asserts what the
// record format can and cannot extract — held is a designed outcome
// for undecidable contrasts, not a failure.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.POKECA_HIGHLIGHTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-hl-'));
const {diffRecord, humanTurnContext, humanDiffEnabled, REPLAY_HELD_REASON} =
  await import('../research/shared-learning/pro-humandiff.mjs');
const {analyze} = await import('../research/shared-learning/pro-analysis.mjs');

const dec = (turn, chosenType, extra = {}) => ({
  turn, chosenType, ownPrizes: 6, opponentPrizes: 6, ownBench: 0, opponentBench: 0,
  nextOwnPrizes: 6, nextOpponentPrizes: 6, legalTypes: [chosenType], reasonCode: 'unknown',
  phase: 'main', attachment: null, ...extra});
const act = (seq, turn, type, extra = {}) => ({
  seq, turn, type, card: 0, move: null, targets: [], effectCount: 0, effects: [], ...extra});
const snap = (turn, side, you, ai) => [turn, side, you, ai];
const side = (prizes, active, ...bench) => [prizes, active, ...bench];
const mon = (print, energy = 0, dmg = 0) => [print, energy, dmg, 0];

// ---- verified_better: human attacks in even/open, AI never does ----
{
  const p = {schema: 2, matchId: 'syn-better', ending: 'loss',
    decisions: [dec(1, 'play_item'), dec(1, 'end_turn')],
    humanPublic: {totalActions: 1, actions: [
      act(1, 2, 'attack_turn', {card: 100, move: 0, targets: [[1, 0, 200]],
        effectCount: 1, effects: [['DAMAGE', null, [1, 0, 200], 50, 0]]})]},
    trace: [snap(2, 0, side(6, mon(100)), side(6, mon(200)))]};
  const r = diffRecord(p);
  assert.equal(r.eligible, true);
  const d = r.differences.find(x => x.contextKey.to === 'attack_turn');
  assert(d, 'attack difference exists');
  assert.equal(d.verdict, 'verified_better');
  assert.equal(d.aiCounterpart.type !== 'attack_turn', true);
  assert.equal(d.replay.status, 'held');
  assert.equal(d.replay.reason, REPLAY_HELD_REASON);
  assert(d.facts.length >= 2 && d.inference === null || d.inference !== undefined);
  console.log('PASS synthetic verified_better');
}

// ---- verified_worse: human benches a print that never works; ----
// ---- the AI's counterpart choice in the context took a prize ----
{
  const p = {schema: 2, matchId: 'syn-worse', ending: 'win',
    decisions: [dec(1, 'attack_turn', {nextOwnPrizes: 5})],
    humanPublic: {totalActions: 1, actions: [act(1, 2, 'bench_basic', {card: 300})]},
    trace: [
      snap(2, 0, side(6, mon(100)), side(6, mon(200))),
      snap(3, 1, side(6, mon(100), mon(300)), side(5, mon(200))),
      snap(4, 0, side(6, mon(100), mon(300)), side(5, mon(200)))]};
  const r = diffRecord(p);
  const d = r.differences.find(x => x.contextKey.to === 'bench_basic');
  assert(d, 'bench difference exists');
  assert.equal(d.verdict, 'verified_worse');
  console.log('PASS synthetic verified_worse');
}

// Same action type, human immediately uses Energy, AI does not. Outcome-
// only absence of work is not a verified timing advantage.
{
  const p={schema:2,matchId:'syn-bench-review',ending:'loss',
    decisions:[dec(1,'bench_basic')],
    opening:{analysis:[null,{effects:[]}]},ids:{card:[201],target:[null],priv:[0]},
    humanPublic:{totalActions:2,actions:[act(1,2,'bench_basic',{card:300}),
      act(2,2,'attach_energy',{card:301,targets:[[0,1,300]],effects:[['ATTACH_ENERGY',null,[0,1,300],1,0]]})]},
    trace:[snap(1,1,side(6,mon(100)),side(6,mon(200))),
      snap(2,0,side(6,mon(100)),side(6,mon(200),mon(201))),
      snap(3,1,side(6,mon(100),mon(300,1)),side(6,mon(200),mon(201)))]};
  const d=diffRecord(p).differences.find(d=>d.contextKey?.to==='bench_basic');
  assert(d,'timing contrast retained');
  assert.equal(d.verdict,'held');
  assert.equal(d.heldReason,'outcome-only-bench-comparison');
  console.log('PASS outcome-only human bench timing cannot cast a superiority vote');
}

// ---- held: ability with no recorded effects cannot be verified ----
{
  const p = {schema: 2, matchId: 'syn-held', ending: 'loss',
    decisions: [dec(1, 'play_item'), dec(1, 'end_turn')],
    humanPublic: {totalActions: 1, actions: [act(1, 2, 'use_ability', {card: 100})]},
    trace: [snap(2, 0, side(6, mon(100)), side(6, mon(200)))]};
  const r = diffRecord(p);
  const d = r.differences.find(x => x.contextKey.to === 'use_ability');
  assert(d, 'ability difference exists');
  assert.equal(d.verdict, 'held');
  assert.equal(d.heldReason, 'human-work-unverifiable');
  console.log('PASS synthetic held');
}

// ---- context source: trace snapshot wins, approx is the fallback ----
{
  const withTrace = {decisions: [dec(1, 'play_item')],
    trace: [snap(2, 0, side(5, mon(100)), side(6, mon(200)))]};
  assert.equal(humanTurnContext(withTrace, 2).source, 'trace');
  assert.equal(humanTurnContext(withTrace, 2).race, 'ahead'); // human has fewer prizes left
  const noSnap = {decisions: [dec(1, 'play_item')], trace: [snap(3, 1, side(6, mon(100)), side(6, mon(200)))]};
  assert.equal(humanTurnContext(noSnap, 2).source, 'approx');
  assert.equal(humanTurnContext({decisions: [], trace: []}, 2), null);
  console.log('PASS context source trace/approx');
}

// ---- schema separation and old records ----
{
  assert.equal(diffRecord({schema: 3, decisions: []}), null, 'schema 3 never enters humandiff');
  const old = diffRecord({schema: 2, matchId: 'old', ending: 'loss', decisions: [],
    humanPublic: {totalActions: 1, actions: [act(1, 2, 'bench_basic', {card: 1})]}});
  assert.equal(old.eligible, false);
  assert.equal(old.reason, 'no-trace');
  assert.deepEqual(old.differences, []);
  console.log('PASS schema-3 separation / old record without trace does not crash');
}

// ---- kill switch: analyze() exposes humandiff and the switch ----
{
  const compat = {regulation: 'H/I/J', engineVersion: 'e'.repeat(64), basePolicy: 'b'.repeat(64)};
  const on = analyze([], compat, 'v');
  assert.equal(on.audit.humandiff.enabled, true);
  assert.equal(on.audit.humandiff.differences, 0);
  process.env.POKECA_HUMAN_DIFF = 'off';
  assert.equal(humanDiffEnabled(), false);
  const off = analyze([], compat, 'v');
  assert.equal(off.audit.humandiff.enabled, false);
  assert.equal(off.audit.humandiff.records, 0);
  delete process.env.POKECA_HUMAN_DIFF;
  console.log('PASS kill switch (POKECA_HUMAN_DIFF=off)');
}

// ---- real record (rowid 35) when the evidence file is present ----
const evidencePath = process.env.POKECA_HUMANDIFF_EVIDENCE ||
  '/home/hatch/workspace/goals/pokeca-play-table-ai/hidden_files/human-learning-evidence/records-1-35.json';
if (fs.existsSync(evidencePath)) {
  const rows = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  const p35 = rows.find(r => r.rowid === 35)?.payload;
  assert(p35, 'rowid 35 present in evidence');
  const r = diffRecord(p35);
  assert.equal(r.eligible, true);
  const better = r.differences.filter(d => d.verdict === 'verified_better');
  // Known contrasts from analysis-match-20261229-am.md that the
  // record format CAN express at type/timing level:
  //  (1) the held-back bench print that received energy the same
  //      turn and later worked (timing difference, bench_basic);
  //  (2) attacking immediately in the opening even/open context.
  assert(!better.some(d => d.contextKey.to === 'bench_basic' && d.aiCounterpart.detail),
    'outcome-only timing does not prove a better bench decision');
  assert(r.differences.some(d => d.heldReason==='outcome-only-bench-comparison'),
    'timing contrast retained as review only');
  assert(better.some(d => d.contextKey.to === 'attack_turn'),
    'immediate-attack contrast extracted');
  // The same report's other contrasts (a dedicated rebuild turn, the
  // prize-line arithmetic over three turns) are NOT single-action
  // type/timing differences: they must surface as held or not at
  // all, never as fabricated verified differences.
  assert(r.summary.byVerdict.held > 0, 'undecidable contrasts stay held');
  assert.equal(r.summary.byVerdict.verified_worse, 0);
  for (const row of rows) {
    const d = diffRecord(row.payload); // every real record: no crash
    if (d?.eligible) assert.equal(d.summary.replayHeld, d.summary.differences);
  }
  console.log('PASS real record rowid 35 contrasts (attack comparison preserved; outcome-only bench held)');
} else {
  console.log('SKIP real-record section (evidence file not present)');
}
console.log('PASS human-diff');
