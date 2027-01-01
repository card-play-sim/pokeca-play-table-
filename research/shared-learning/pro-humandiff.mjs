// Human-vs-AI action difference detector (2026-12-29, U2 core).
//
// One schema-2 record in, differences out. For every human public
// action this module restores the board context from the trace
// snapshot at the start of that human turn (the same restoration
// pro-analysis now uses for support votes), describes the action
// (type, target kind, effect kinds, order inside the turn), and
// compares it with what the AI itself chose in an equivalent board
// context ({race, space} buckets) of the same match. A difference
// exists when the AI, in that context, never chose the human's type
// and did choose something else.
//
// Verification is two-staged and the stages are kept apart:
//  Stage 1 (record-internal, facts only): did the human action
//   actually do work later in the SAME record (the benched print
//   later attacked / used an ability / came Active / was evolved
//   onto; the attack dealt damage or took a knockout; the attached
//   target later attacked), and did the AI's counterpart choice in
//   the equivalent context do work (prize gain, or a follow-up
//   attack in the same AI turn)? Only direct record evidence counts;
//   the match outcome alone is never treated as proof of work.
//  Stage 2 (engine replay): investigated against
//   collect-paired-replay.cjs and pro-match.mjs. Both need a LIVE
//   engine game snapshot (hands, deck order, RNG state) —
//   collect-paired-replay branches from an in-engine snapshot and
//   pro-match plays fresh matches. A learning record's trace holds
//   only [print, energy, damage, tool] per field slot: no hands, no
//   deck order, no RNG. No record difference can therefore be
//   reconstructed into a legal engine state, so stage 2 classifies
//   every difference as held with reason
//   'engine-replay-state-not-reconstructible-from-record'. That is
//   recorded per difference (replay field), never hidden, and stage-1
//   verdicts are labelled as record-internal facts, not replay proof.
//
// Facts and inference are separate fields: `facts` lists only what
// the record shows; `inference` is null unless a judgment needed an
// interpretive step, in which case it says so. Differences whose
// stage-1 evidence is incomplete are `held` with a reason — holding
// is the designed outcome for undecidable differences, not a failure.
//
// Pure and standalone like pro-detector: no card or attack names are
// ever branched on; everything is type / target-kind / print level.
import {proBoard} from '../../ui/learning-policy-runtime.mjs';
import {detectRecord, PATTERN_BENCHED_NO_WORK} from './pro-detector.mjs';

// Action types an AI decision can also take (the support types of
// pro-analysis). Other human action types (take_prizes, end_turn,
// resolve_reference_choice, ...) are bookkeeping, not choices the AI
// makes in the same form, so they are not compared at all.
const COMPARABLE = new Set(['attach_energy', 'attach_tool', 'attack_turn', 'bench_basic',
  'evolve', 'play_item', 'play_supporter', 'play_stadium', 'use_ability', 'retreat']);

export const HUMAN_DIFF_WEIGHT = 0.5; // <= one human support vote (1)
export const HUMAN_DIFF_CAP = 2;
export const HUMAN_DIFF_MIN_MATCHES = 2;
export const REPLAY_HELD_REASON = 'engine-replay-state-not-reconstructible-from-record';

const HUMAN = 0, AI = 1;
const normType = t => (['attack', 'effect_attack'].includes(t) ? 'attack_turn' : t);

export function humanDiffEnabled(env = process.env) {
  return env.POKECA_HUMAN_DIFF !== 'off';
}

function sideMons(snap, side) {
  const arr = snap?.[2 + side];
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (let pos = 0; pos + 1 < arr.length; pos++) {
    const m = arr[pos + 1];
    if (m) out.push({pos, print: m[0], energy: m[1], damage: m[2]});
  }
  return out;
}

// Turn-start snapshots for both sides, keyed turn:side (first wins,
// as in pro-detector / pro-matchread).
export function turnStartSnapshots(trace) {
  const map = new Map();
  if (!Array.isArray(trace)) return map;
  trace.forEach((snap, idx) => {
    if (!Array.isArray(snap)) return;
    const key = snap[0] + ':' + snap[1];
    if (!map.has(key)) map.set(key, {snap, idx});
  });
  return map;
}

// Board context {race, space} for one human turn, from the trace
// snapshot at that turn's start; when that snapshot is missing (the
// trace was thinned to AI-turn snapshots only, which real records
// do), falls back to the same approximation pro-analysis uses — the
// AI's last decision before the human turn, read from the human's
// seat — and says so in `source`. Null when neither exists.
export function humanTurnContext(p, turn) {
  const entry = turnStartSnapshots(p.trace).get(turn + ':' + HUMAN);
  if (entry) {
    const you = entry.snap[2], ai = entry.snap[3];
    if (Array.isArray(you) && Array.isArray(ai) &&
        Number.isFinite(you[0]) && Number.isFinite(ai[0]))
      return {...proBoard(you[0], ai[0], Math.max(0, you.length - 2)), source: 'trace', snapIdx: entry.idx};
  }
  let ctx = null;
  for (const d of p.decisions || []) if (d.turn < turn) ctx = d; else break;
  if (ctx) return {...proBoard(ctx.opponentPrizes, ctx.ownPrizes, ctx.opponentBench), source: 'approx', snapIdx: -1};
  return null;
}

function targetKind(a) {
  const ts = a.targets || [];
  if (!ts.length) return 'none';
  const kinds = new Set(ts.map(t => {
    const [side, pos] = t;
    if (side === HUMAN) return pos === 0 ? 'own_active' : 'own_bench';
    if (side === AI) return pos === 0 ? 'opp_active' : 'opp_bench';
    return 'unknown';
  }));
  return kinds.size === 1 ? [...kinds][0] : 'mixed';
}

// Stage-1 work evidence for one human action, from the same record
// only. Returns true (work shown), false (record complete enough to
// show the subject never worked), or null (cannot tell).
function humanWorked(p, a, t, snaps) {
  const actions = p.humanPublic.actions;
  const later = actions.filter(x => x.seq > a.seq);
  const ko = (a.effects || []).some(e => e[0] === 'knockout');
  const dmg = (a.effects || []).some(e => e[0] === 'DAMAGE');
  if (t === 'attack_turn') {
    if (ko) return {worked: true, facts: ['attack action carries a knockout effect']};
    if (dmg) return {worked: true, facts: ['attack action carries a DAMAGE effect']};
    if (later.some(x => x.turn === a.turn && x.type === 'take_prizes'))
      return {worked: true, facts: ['prizes were taken later in the same human turn']};
    return {worked: null, facts: ['attack left no damage/knockout effect in the record']};
  }
  if (t === 'use_ability') {
    if (ko) return {worked: true, facts: ['ability action carries a knockout effect']};
    if ((a.effects || []).length) return {worked: true, facts: ['ability action carries recorded effects']};
    return {worked: null, facts: ['ability effects are not recorded for this action']};
  }
  // Subject print whose later career decides work: the benched /
  // evolved / attached-to print.
  let subject = 0, subjectWhat = '';
  if (t === 'bench_basic') { subject = a.card || 0; subjectWhat = 'benched print'; }
  else if (t === 'attach_energy' || t === 'attach_tool') {
    subject = a.targets?.[0]?.[2] || 0; subjectWhat = 'attachment target print';
  } else if (t === 'evolve') { subject = a.targets?.[0]?.[2] || a.card || 0; subjectWhat = 'evolution target print'; }
  if (!subject) {
    // Generic fallback for other types: recorded effects, or a
    // same-turn knockout attack afterwards, count as work.
    if ((a.effects || []).length) return {worked: true, facts: ['action carries recorded effects']};
    if (later.some(x => x.turn === a.turn && normType(x.type) === 'attack_turn' &&
        (x.effects || []).some(e => e[0] === 'knockout')))
      return {worked: true, facts: ['a knockout attack followed in the same human turn']};
    return {worked: null, facts: ['no recorded effects and no same-turn knockout follow-up']};
  }
  const usedLater = later.some(x => x.card === subject) ||
    later.some(x => (x.effects || []).some(e => e[1]?.[2] === subject || e[2]?.[2] === subject));
  if (usedLater) return {worked: true, facts: [`${subjectWhat} ${subject} appears as actor/effect subject of a later human action`]};
  if (Array.isArray(p.trace)) {
    let becameActive = false, gainedEnergy = false, lastSeenIdx = -1;
    p.trace.forEach((snap, idx) => {
      for (const m of sideMons(snap, HUMAN)) if (m.print === subject) {
        lastSeenIdx = idx;
        if (m.pos === 0) becameActive = true;
      }
    });
    const start = humanTurnContext(p, a.turn);
    if (start) {
      const atStart = sideMons(p.trace[start.snapIdx], HUMAN).find(m => m.print === subject);
      p.trace.forEach((snap, idx) => {
        if (idx <= start.snapIdx) return;
        for (const m of sideMons(snap, HUMAN))
          if (m.print === subject && atStart && m.energy > atStart.energy) gainedEnergy = true;
      });
    }
    if (becameActive) return {worked: true, facts: [`${subjectWhat} ${subject} later stood Active in the trace`]};
    if (gainedEnergy) return {worked: true, facts: [`${subjectWhat} ${subject} gained energy in later trace snapshots`]};
    if (lastSeenIdx >= 0) {
      // The record's trace covers the rest of the match and the
      // subject never acted, never came Active: that is a factual
      // "did no recorded work", with the standing caveat that a
      // bench-passive ability leaves no action in the record.
      return {worked: false, facts: [`${subjectWhat} ${subject} stayed on the field in the trace but no later action, Active stand or energy gain is recorded for it`],
        caveat: 'a bench-passive ability would leave no recorded action'};
    }
  }
  return {worked: null, facts: [`${subjectWhat} ${subject} cannot be followed in this record`]};
}

// Stage-1 work evidence for the AI's counterpart choices in the
// equivalent context: prize gain on the decision row, or a follow-up
// attack in the same AI turn.
function aiWorked(counterparts, decisions) {
  if (!counterparts.length) return {worked: null, facts: ['no AI decision in an equivalent context']};
  for (const d of counterparts) {
    if ((d.ownPrizes ?? 6) - (d.nextOwnPrizes ?? 6) > 0)
      return {worked: true, facts: ['an AI counterpart decision took a prize']};
    if (decisions.some(x => x.turn === d.turn && x.chosenType === 'attack_turn'))
      return {worked: true, facts: ['the AI attacked later in the same turn as a counterpart decision']};
  }
  return {worked: false, facts: ['no counterpart decision took a prize and no same-turn AI attack followed any of them']};
}

// diffRecord(payload) -> null when not schema 2; otherwise
// {eligible, reason?, matchId, ending, differences, summary}.
// One record at a time: this is the per-game intake unit.
export function diffRecord(p) {
  if (!p || p.schema !== 2) return null;
  const base = {matchId: p.matchId || null, ending: p.ending || null};
  if (!p.humanPublic?.actions?.length)
    return {...base, eligible: false, reason: 'no-human-actions', differences: [], summary: emptySummary()};
  if (!Array.isArray(p.trace) || !p.trace.length)
    return {...base, eligible: false, reason: 'no-trace', differences: [], summary: emptySummary()};
  const decisions = p.decisions || [];
  const humanWon = p.ending === 'loss'; // schema-2 endings are AI-perspective
  // AI decisions grouped by their own board-context bucket.
  const aiByContext = new Map();
  for (const d of decisions) {
    const b = proBoard(d.ownPrizes, d.opponentPrizes, d.ownBench);
    const key = b.race + '|' + b.space;
    const list = aiByContext.get(key) || [];
    list.push(d);
    aiByContext.set(key, list);
  }
  const byTurn = new Map();
  for (const a of p.humanPublic.actions) {
    const list = byTurn.get(a.turn) || [];
    list.push(a);
    byTurn.set(a.turn, list);
  }
  const differences = [];
  const seen = new Set();
  const pushHeld = (a, t, contextKey, reason, facts) => {
    const dedupe = 'held|' + JSON.stringify(contextKey) + '|' + reason;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    differences.push(heldDiff(p, a, t, contextKey, reason, facts, null));
  };
  // Detector flags for the same-type timing comparison below.
  let benchFlags = [];
  try {
    const det = detectRecord(p);
    if (det) benchFlags = (det.reviewFlags || []).filter(f => f.pattern === PATTERN_BENCHED_NO_WORK);
  } catch { benchFlags = []; }
  for (const a of p.humanPublic.actions) {
    const t = normType(a.type);
    if (!COMPARABLE.has(t)) continue;
    const ctx = humanTurnContext(p, a.turn);
    if (!ctx) {
      pushHeld(a, t, null, 'no-board-context',
        ['no trace snapshot and no earlier AI decision for this human turn']);
      continue;
    }
    const contextKey = {race: ctx.race, space: ctx.space, to: t};
    const counterparts = aiByContext.get(ctx.race + '|' + ctx.space) || [];
    const aiTypes = [...new Set(counterparts.map(d => normType(d.chosenType)))];
    if (!counterparts.length) {
      pushHeld(a, t, contextKey, 'no-ai-counterpart-in-context',
        ['the AI made no decision in an equivalent (actor-relative) board context in this match']);
      continue;
    }
    if (aiTypes.includes(t)) {
      // Same type exists on the AI side. One timing difference is
      // still decidable: a human bench_basic whose subject was given
      // immediate work in the SAME turn (energy attached to it, or
      // its ability used), while the AI has an outcome-only Bench
      // review. The contrast is AUDIT ONLY, not a superiority vote.
      if (t === 'bench_basic' && benchFlags.length && a.card) {
        const turnActions = byTurn.get(a.turn) || [];
        const immediate = turnActions.some(x => x.seq > a.seq &&
          ((normType(x.type) === 'attach_energy' && x.targets?.[0]?.[2] === a.card) ||
           (normType(x.type) === 'use_ability' && x.card === a.card)));
        const dedupe = 'timing|' + JSON.stringify(contextKey);
        if (immediate && !seen.has(dedupe)) {
          seen.add(dedupe);
          const hw = humanWorked(p, a, t, null);
          if (hw.worked === true) {
            differences.push({
              contextKey,
              humanAction: {seq: a.seq, turn: a.turn, type: t, card: a.card || 0, targetKind: targetKind(a),
                effectKinds: [...new Set((a.effects || []).map(e => e[0]))],
                orderInTurn: turnActions.indexOf(a), actionsInTurn: turnActions.length},
              aiCounterpart: {type: 'bench_basic', detail: 'review observed no recorded attack/activated ability for an AI benched print',
                flaggedPrints: benchFlags.map(f => f.print)},
              verdict: 'held', heldReason: 'outcome-only-bench-comparison',
              facts: ['human benched a print and gave it immediate same-turn work (attach/ability)',
                ...hw.facts.map(f => 'human: ' + f),
                'ai: outcome-only bench review for print(s) ' + benchFlags.map(f => f.print).join(',')],
              inference: 'the AI print may have a passive or reserve role; timing and alternative utility cannot be compared from these summaries',
              confidence: 'low',
              replay: {status: 'held', reason: REPLAY_HELD_REASON},
              humanWon,
            });
          }
        }
      }
      continue;
    }
    const aiChoice = modal(counterparts.map(d => normType(d.chosenType)));
    const dedupe = JSON.stringify(contextKey) + '|' + aiChoice;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const hw = humanWorked(p, a, t, null);
    const aw = aiWorked(counterparts.filter(d => normType(d.chosenType) === aiChoice), decisions);
    const facts = [
      `human chose ${t} in context ${ctx.race}/${ctx.space}; AI chose ${aiTypes.join(',')} in the equivalent context, never ${t}`,
      ...hw.facts.map(f => 'human: ' + f), ...aw.facts.map(f => 'ai: ' + f)];
    let verdict = 'held', heldReason = null, inference = null, confidence = 'low';
    if (hw.worked === true && aw.worked === false) {
      verdict = 'verified_better'; confidence = hw.caveat ? 'medium' : 'high';
      if (hw.caveat) inference = 'human work is read from recorded actions/trace only; ' + hw.caveat;
    } else if (hw.worked === false && aw.worked === true) {
      verdict = 'verified_worse'; confidence = hw.caveat ? 'medium' : 'high';
      if (hw.caveat) inference = 'no-work reading cannot exclude an unrecorded bench-passive ability; ' + hw.caveat;
    } else {
      heldReason = hw.worked === null ? 'human-work-unverifiable' : aw.worked === null ? 'ai-work-unverifiable' : 'both-sides-worked-or-neither';
    }
    if (verdict !== 'held' && ctx.source === 'approx') {
      confidence = 'medium';
      inference = ((inference ? inference + '; ' : '') + 'board context is the AI-decision approximation, not a trace snapshot');
    }
    const turnActions = byTurn.get(a.turn) || [];
    differences.push({
      contextKey,
      humanAction: {seq: a.seq, turn: a.turn, type: t, card: a.card || 0, targetKind: targetKind(a),
        effectKinds: [...new Set((a.effects || []).map(e => e[0]))],
        orderInTurn: turnActions.indexOf(a), actionsInTurn: turnActions.length},
      aiCounterpart: {type: aiChoice, typesInContext: aiTypes, decisionsInContext: counterparts.length},
      verdict, heldReason,
      facts, inference, confidence,
      replay: {status: 'held', reason: REPLAY_HELD_REASON},
      humanWon,
    });
  }
  const summary = emptySummary();
  for (const d of differences) {
    summary.differences++;
    summary.byVerdict[d.verdict]++;
    if (d.heldReason) summary.heldReasons[d.heldReason] = (summary.heldReasons[d.heldReason] || 0) + 1;
    summary.replayHeld++;
  }
  return {...base, eligible: true, reason: null, differences, summary};
}

function heldDiff(p, a, t, contextKey, reason, facts, inference) {
  return {
    contextKey: contextKey || {race: null, space: null, to: t},
    humanAction: {seq: a.seq, turn: a.turn, type: t, card: a.card || 0, targetKind: targetKind(a),
      effectKinds: [...new Set((a.effects || []).map(e => e[0]))], orderInTurn: 0, actionsInTurn: 0},
    aiCounterpart: null, verdict: 'held', heldReason: reason,
    facts, inference, confidence: 'low',
    replay: {status: 'held', reason: REPLAY_HELD_REASON},
    humanWon: p.ending === 'loss',
  };
}
function modal(xs) {
  const counts = new Map();
  for (const x of xs) counts.set(x, (counts.get(x) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0][0];
}
function emptySummary() {
  return {differences: 0, byVerdict: {verified_better: 0, verified_worse: 0, held: 0}, heldReasons: {}, replayHeld: 0};
}
