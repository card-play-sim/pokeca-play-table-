// Misplay detector for full-information learning records (PR #547
// format: opening / ids / trace on a schema-2 payload).
//
// Design: design-log-driven-learning-20261228.md §4-§5. The prototype
// (detect-misplays-20261228.mjs) proved the four patterns on an
// exported log; this module runs the same four patterns on the D1
// record format itself, inside the learning cycle's analysis stage.
// A record is only a detector input when it carries the new blocks —
// the detector never guesses at what an old record cannot show.
//
// Pure and standalone: one validated payload in, flags out. It does
// not import the board-context buckets (proBoard lives in the UI
// runtime); each flag names the decision whose board context the
// caller should key on (contextIdx / contextType), and the caller
// (pro-analysis.mjs) turns that into a deduction vote on the support
// map's own key shape.
//
// Flag shape: {pattern, print, turn, contextIdx, contextType,
// commands, approx?}. `commands` carries the recorded effect-command
// labels of the flagged print (from opening.analysis) so the caller
// can aggregate pattern x mechanism material for the phase-2 line
// (§5.3) without this module knowing the rule format.
//
// Outcome-only observations (a/b) are separate reviewFlags; no deduction
// or confirmed bad-play vote may be derived from those.
// Pattern ids are stable: the self-check's recurrence check
// (learning-selfcheck.mjs, anomaly 4) accumulates match ids under
// exactly these names.
export const PATTERN_BENCHED_NO_WORK = 'a_benched_no_work';
export const PATTERN_WASTED_ENERGY = 'b_wasted_energy';
export const PATTERN_ZERO_EFFECT_SUPPORTER = 'c_zero_effect_supporter';
export const PATTERN_READY_ATTACKER = 'd_ready_attacker_not_brought_out';
export const PATTERNS = [PATTERN_BENCHED_NO_WORK, PATTERN_WASTED_ENERGY,
  PATTERN_ZERO_EFFECT_SUPPORTER, PATTERN_READY_ATTACKER];

// The AI is side 1 in every block (SIDE_IDS = ['you', 'ai'] in
// ui/learning-client.mjs): ids.target[0] === 1 is an AI-side target,
// trace snapshots are [turn, turnSide, youSide, aiSide], and
// opening.* arrays are [you, ai].
const AI = 1;

// A Supporter whose recorded effect commands are all MODIFY_DAMAGE is
// a this-turn attack modifier — the same classification the baseline
// policy's supporterEffectiveThisTurn applies to the damage-boost
// branch (engine/pokeca_ai_baseline_policy.cjs). The recorded labels
// are NOT the raw command codes: classifyPrebattleEffect maps each
// command through PREBATTLE_COMMAND_LABELS before the client records
// it, so MODIFY_DAMAGE arrives as its label 'ダメージ変更'. The
// prize-bonus branch (plan mechanic TRAINER_ATTACK_PRIZE_BONUS) is
// NOT decidable from a record: the mechanic is not recorded, and its
// commands (['ADD_STATE'], label '状態・継続効果') are shared with
// unrelated state-adding effects. The detector deliberately does not
// flag on that label; the subclass stays a known blind spot of the
// record format, not a guess.
const MODIFY_DAMAGE_LABEL = 'ダメージ変更'; // PREBATTLE_COMMAND_LABELS.MODIFY_DAMAGE
const isThisTurnAttackModifier = labels =>
  labels.length > 0 && labels.every(l => l === MODIFY_DAMAGE_LABEL);

function analysisMaps(opening) {
  const side = Array.isArray(opening?.analysis) ? opening.analysis[AI] : null;
  const effects = new Map(), routes = new Map();
  if (side) {
    for (const e of side.effects || []) effects.set(e[0], {worst: e[1], codes: e[2], labels: e[3]});
    for (const r of side.routes || []) {
      const list = routes.get(r[0]) || [];
      list.push({attack: r[1], cost: Array.isArray(r[2]) ? r[2].length : 0, damage: r[3], kind: r[4]});
      routes.set(r[0], list);
    }
  }
  return {present: Boolean(side), effects, routes, noAttack: new Set(side?.noAttack || [])};
}

// AI-side field of one snapshot: positions 0..5 where 0 is the Active
// and 1.. are bench slots — the same numbering ids.target uses
// (trace side arrays are [prizes, active, ...bench]).
function aiMons(snap) {
  const side = snap?.[3];
  if (!Array.isArray(side)) return [];
  const out = [];
  for (let pos = 0; pos + 1 < side.length; pos++) {
    const m = side[pos + 1];
    if (m) out.push({pos, print: m[0], energy: m[1], damage: m[2]});
  }
  return out;
}

// Track field individuals across snapshots. Identity is positional
// with print continuity: same print first (same position preferred,
// then nearest), then a same-position print change read as evolution
// (the new print joins the individual's print list). Anything
// ambiguous splits into a new individual — work attribution below is
// print-level, so a split cannot manufacture a "did nothing" flag for
// a print that did act somewhere in the match.
function trackIndividuals(trace) {
  const individuals = [];
  const occupant = new Map(); // snapIdx -> Map(pos -> individual)
  let live = new Map();       // pos -> individual, previous snapshot
  let prevYouPrizes = null;
  trace.forEach((snap, snapIdx) => {
    const mons = aiMons(snap);
    const youPrizes = Array.isArray(snap?.[2]) ? snap[2][0] : null;
    const prizeTaken = prevYouPrizes != null && youPrizes != null && youPrizes < prevYouPrizes;
    const matched = new Set(), next = new Map();
    const byPos = new Map(mons.map(m => [m.pos, m]));
    const claim = (ind, mon) => {
      matched.add(ind);
      ind.lastSnap = snapIdx; ind.snaps++; ind.lastPos = mon.pos;
      ind.printAt.set(snapIdx, mon.print);
      if (mon.pos === 0) ind.everActive = true; else ind.everBenched = true;
      next.set(mon.pos, ind);
    };
    // 1. Same print: prefer the individual that stood at this position.
    for (const mon of mons) {
      let best = null, bestDist = Infinity;
      for (const ind of live.values()) {
        if (matched.has(ind) || ind.prints[ind.prints.length - 1] !== mon.print) continue;
        const dist = Math.abs(ind.lastPos - mon.pos);
        if (dist < bestDist) { best = ind; bestDist = dist; }
      }
      if (best) claim(best, mon);
    }
    // 2. Evolution: an unmatched mon on a position whose previous
    // occupant is unmatched and whose print is gone from the field.
    for (const mon of mons) {
      if (next.has(mon.pos)) continue;
      const prev = live.get(mon.pos);
      if (prev && !matched.has(prev) && !mons.some(m => m.print === prev.prints[prev.prints.length - 1])) {
        prev.prints.push(mon.print);
        claim(prev, mon);
      }
    }
    // 3. New arrivals.
    for (const mon of mons) {
      if (next.has(mon.pos)) continue;
      const ind = {prints: [mon.print], firstSnap: snapIdx, lastSnap: snapIdx, snaps: 1,
        firstTurn: snap[0], lastPos: mon.pos, everActive: mon.pos === 0, everBenched: mon.pos > 0,
        printAt: new Map([[snapIdx, mon.print]]), departedPrize: false};
      individuals.push(ind);
      next.set(mon.pos, ind);
    }
    // Departures: unmatched previous individuals end here; a prize
    // drop on the human's side across this boundary marks the
    // departure as a knockout for the (a) condition.
    for (const ind of live.values()) if (!matched.has(ind) && prizeTaken) ind.departedPrize = true;
    occupant.set(snapIdx, next);
    live = next;
    prevYouPrizes = youPrizes;
  });
  return {individuals, occupant};
}

// detectRecord(payload) -> null when the record predates the
// full-information blocks (no opening or no ids: nothing is
// detectable and the caller counts it as such). Otherwise:
// {format: 'full' | 'no-trace', flags, privateUsage,
//  unclassifiable: {c}, skipped: {b, d}}
// 'no-trace' means opening+ids exist but trace was trimmed away:
// only pattern (c), which needs no board history, is run.
export function detectRecord(p) {
  if (!p || p.schema !== 2 || !p.opening || !p.ids) return null;
  const decisions = p.decisions || [];
  const ids = p.ids;
  const card = i => ids.card?.[i] || 0;
  const target = i => ids.target?.[i] || null;
  const analysis = analysisMaps(p.opening);
  const labelsOf = print => analysis.effects.get(print)?.labels || [];
  const flags = [], reviewFlags = [];
  const unclassifiable = {c: 0};
  const skipped = {b: 0, d: 0};
  const privateUsage = {decisions: (ids.priv || []).length, evaluated: 0, changed: 0};
  for (const v of ids.priv || []) { if (v > 0) privateUsage.evaluated++; if (v === 2) privateUsage.changed++; }

  // ---- (c) zero-effect supporter: needs ids + opening only ----
  const attackTurns = new Set(decisions.filter(d => d.chosenType === 'attack_turn').map(d => d.turn));
  decisions.forEach((d, i) => {
    if (d.chosenType !== 'play_supporter') return;
    const print = card(i);
    if (!print) { unclassifiable.c++; return; }
    const entry = analysis.effects.get(print);
    if (!entry) { unclassifiable.c++; return; }
    if (isThisTurnAttackModifier(entry.labels) && !attackTurns.has(d.turn))
      flags.push({pattern: PATTERN_ZERO_EFFECT_SUPPORTER, print, turn: d.turn,
        contextIdx: i, contextType: 'play_supporter', commands: [...entry.labels]});
  });

  const trace = Array.isArray(p.trace) && p.trace.length ? p.trace : null;
  if (!trace) return {format: 'no-trace', flags, reviewFlags, privateUsage, unclassifiable, skipped};

  const {individuals, occupant} = trackIndividuals(trace);
  // Turn-start snapshots by (turn, side). The first snapshot recorded
  // for a key wins: buildTrace emits one per turn boundary.
  const turnStart = new Map();
  trace.forEach((snap, idx) => {
    const key = snap[0] + ':' + snap[1];
    if (!turnStart.has(key)) turnStart.set(key, idx);
  });

  // Print-level work attribution for (a): a print that attacked or
  // used an ability anywhere in the match counts as having worked,
  // whichever individual copy did it.
  const attackPrints = new Set(), abilityPrints = new Set();
  decisions.forEach((d, i) => {
    if (!card(i)) return;
    if (d.chosenType === 'attack_turn') attackPrints.add(card(i));
    if (d.chosenType === 'use_ability') abilityPrints.add(card(i));
  });

  // ---- (a) benched, never worked, knocked out or left idle ----
  for (const ind of individuals) {
    if (!ind.everBenched || ind.everActive) continue;         // Active individuals are (d)'s side of the line (§5.5)
    if (ind.snaps < 2 && !ind.departedPrize) continue;        // appeared and vanished inside one boundary: no turn was spent on it
    if (ind.prints.some(pr => attackPrints.has(pr) || abilityPrints.has(pr))) continue;
    const firstPrint = ind.prints[0];
    // Trace is sampled before each turn/actor boundary. Tie a bench event
    // only to the interval in which this individual first appears, not
    // the first play of the same print anywhere in the match.
    const lower = ind.firstSnap > 0 ? trace[ind.firstSnap-1][0] : null;
    const candidates = lower == null ? [] : decisions.flatMap((d,i) =>
      d.chosenType === 'bench_basic' && card(i) === firstPrint &&
      d.turn >= lower && d.turn <= ind.firstTurn ? [i] : []);
    const contextIdx = candidates.length === 1 ? candidates[0] : -1;
    const evolved = decisions.some((d,i) => d.chosenType === 'evolve' &&
      target(i)?.[0] === AI && ind.prints.includes(target(i)[2]) &&
      ind.prints.includes(card(i)) && target(i)[2] !== card(i) &&
      d.turn >= ind.firstTurn && d.turn <= trace[ind.lastSnap][0]);
    // A bench role can produce passive benefits, evolution or backup
    // availability without a use_ability/attack. Fate is not a
    // counterfactual of the decision to bench. Retain a review only.
    reviewFlags.push({pattern: PATTERN_BENCHED_NO_WORK, print: firstPrint,
      turn: contextIdx >= 0 ? decisions[contextIdx].turn : ind.firstTurn,
      contextIdx, contextType: 'bench_basic', commands: labelsOf(firstPrint),
      reason: evolved ? 'evolution_observed' : 'passive_or_backup_role_unresolved',
      ...(contextIdx < 0 ? {approx:'unresolved_placement'} : {})});
  }

  // Resolved attacks for (b): the attacking individual, identified by
  // who stood Active at that turn's start snapshot.
  const resolvedAttacks = [];
  decisions.forEach((d, j) => {
    if (d.chosenType !== 'attack_turn') return;
    const snapIdx = turnStart.get(d.turn + ':' + AI);
    if (snapIdx == null) return;
    const ind = occupant.get(snapIdx)?.get(0);
    if (ind) resolvedAttacks.push({idx: j, ind});
  });

  // ---- (b) hand-attached energy the individual never attacked with ----
  decisions.forEach((d, i) => {
    if (d.chosenType !== 'attach_energy') return;
    const t = target(i);
    if (!t || t[0] !== AI) return;
    const snapIdx = turnStart.get(d.turn + ':' + AI);
    const ind = snapIdx == null ? null : occupant.get(snapIdx)?.get(t[1]);
    if (!ind || ind.printAt.get(snapIdx) !== t[2]) { skipped.b++; return; }
    const attacked = resolvedAttacks.some(a => a.idx > i && a.ind === ind) ||
      (ind.prints.some(pr => attackPrints.has(pr)) &&
        [...ind.printAt.keys()].some(s => s > snapIdx && occupant.get(s)?.get(0) === ind) &&
        decisions.some((d2, j) => j > i && d2.chosenType === 'attack_turn' && ind.prints.includes(card(j))));
    if (!attacked)
      // An energy not spent attacking can be a correct preparation,
      // retreat payment, ability requirement or future reserve. The
      // summary does not carry the exact energy/alternative actions
      // and cannot certify an inferior attachment.
      reviewFlags.push({pattern: PATTERN_WASTED_ENERGY, print: t[2], turn: d.turn,
        contextIdx: i, contextType: 'attach_energy', commands: labelsOf(t[2]),
        reason:'unused_attack_energy_outcome_only'});
  });

  // ---- (d) a completed attacker stayed on the bench ----
  if (!analysis.present) skipped.d = -1; // no analysis at all: (d) cannot be judged for this record
  else {
    const byTurn = new Map();
    decisions.forEach((d, i) => {
      const list = byTurn.get(d.turn) || [];
      list.push([d, i]);
      byTurn.set(d.turn, list);
    });
    for (const [turn, list] of byTurn) {
      const types = new Set(list.map(([d]) => d.chosenType));
      if (!types.has('end_turn') || types.has('attack_turn') || types.has('retreat')) continue;
      const snapIdx = turnStart.get(turn + ':' + AI);
      if (snapIdx == null) { skipped.d++; continue; }
      const ready = aiMons(trace[snapIdx]).filter(mon => {
        if (mon.pos === 0 || analysis.noAttack.has(mon.print)) return false;
        const routes = analysis.routes.get(mon.print);
        return routes?.length && mon.energy >= Math.min(...routes.map(r => r.cost));
      });
      if (!ready.length) continue;
      const endIdx = list.filter(([d]) => d.chosenType === 'end_turn').at(-1)[1];
      // The final decision's legal action TYPES can confirm a retreat
      // opportunity, not the precise target, typed Energy eligibility,
      // attack locks or whether that sequence was strategically better.
      // No legal retreat means the hypothesized sequence is unsupported.
      const legalRetreat = (decisions[endIdx].legalTypes || []).includes('retreat');
      reviewFlags.push({pattern: PATTERN_READY_ATTACKER, print: ready[0].print, turn,
        contextIdx: endIdx, contextType: 'end_turn', commands: labelsOf(ready[0].print),
        readyPrints: ready.map(r => r.print), legalRetreat,
        reason: legalRetreat ? 'legal_retreat_opportunity_unverified_attack' : 'no_legal_retreat_at_end'});
    }
  }

  return {format: 'full', flags, reviewFlags, privateUsage, unclassifiable, skipped};
}
