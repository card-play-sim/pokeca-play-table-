// LEARNING RULES — the single source of truth for how the learning
// loop is allowed to strengthen the AI.
//
// Decided by ホタさん on 2026-12-28, after a morning of discovering
// that these rules lived only in conversation and memory while the
// implementation drifted: the runner's input froze at 7 records,
// humanPublic was dropped in three places, the same candidate id
// short-circuited every run, and zero candidates were ever installed —
// all of it found by ホタさん asking, not by the system. The rules now
// live here, in code, and the runner, the gate, the self-check and the
// report all read them from this file. Do not restate the numbers
// elsewhere; import them.
//
// The rules (ホタさん, 2026-12-28):
//  1. Pro AI improvements are always reflected. The learning gate is
//     NOT applied to the pro side: code-level pro improvements ship
//     through the normal flow as soon as they are verified, and —
//     since ホタさん's dual-delivery decision (2026-12-28 13:03 JST,
//     "候補はプロへ門なし・標準へは10戦全勝で反映") — a pro learning
//     candidate is installed as soon as it is schema-valid and passes
//     the structural safety floors (zero illegal actions, no latency
//     degradation, actually changes a decision). No win/loss
//     condition is applied to the pro side.
//     Partial adoption (ホタさん, decided 2026-12-24 and re-stated
//     through 2026-12-28: "全体が落ちても良い部分は捨てない") is part
//     of this rule, not an exception to it: a candidate is a bundle
//     of individually identified rules, and when the bundle as a
//     whole fails the safety floors, each NEW rule is re-checked on
//     its own (the same games, the same floors, plus proof that the
//     rule actually fired). Rules that pass their own check are
//     installed; rules that fail are dropped — and the drop, with
//     its reasons, is recorded in the evidence, never silent. A
//     whole-bundle failure must not throw away a good part again:
//     that is exactly how the 2026-12-28 12:00 candidate (48-48 /
//     46-48-2 as a bundle, no broken part) was lost whole.
//  2. The win/loss gate guards exactly two things:
//       - the STANDARD side's learning reflection: a standard
//         candidate is installed only when it wins ALL 10 of its
//         check games against the frozen anchor
//         (anchors/anchor-20261228-main8e60a83);
//       - the replacement of the saved version itself (anchor
//         graduation for code versions, measured the same way).
//     The check unit is 10 games; 10 games is the unit of
//     confirmation, not of reflection. Anything short of a clean
//     sweep is not installed on the standard side.
//  3. Match records are taken in per game, never left sleeping in a
//     batch. (The resident intake that performs this is a separate
//     piece of work and starts only on ホタさん's explicit go-ahead;
//     this file records the rule, it does not start anything.)
//  4. Every report and self-check carries three standing facts:
//     how many candidates have ever been installed, the latest
//     10-game result against the saved version, and how many of the
//     audited base-judgment holes (H1-H13) are still open.
//  5. Which AI a learning policy actually reaches is a code fact, not
//     an assumption. The wiring audit lives in
//     fix-learning-rules-embed-report.md; the dual-delivery wiring
//     that closed the gap it found (pro candidates reached only the
//     gated pro side, standard received nothing) is documented in
//     fix-learning-dual-delivery-report.md. If the wiring and rules
//     1-2 disagree again, the report says so — nobody rewires on
//     their own.
//
// Operator escape hatch: POKECA_GATE_MODE=staged restores the staged
// gate (96 + 96 games, ~2h) exactly as it was — for the PRO side
// only; the standard side's anchor gate has no staged variant. Any
// other value, including unset, follows the rules below.
export const LEARNING_RULES = Object.freeze({
  version: '2026-12-28',
  pro: Object.freeze({
    improvements: 'always-reflect',
    candidateGateApplies: false,
    // Dual-delivery decision (2026-12-28 13:03 JST): the pro side
    // installs a candidate on schema validity + structural safety
    // only. The safety check still plays real games against the
    // incumbent — illegal actions and latency are properties of
    // play, not of the model's shape — but the games' win/loss
    // record is not judged.
    candidateInstall: Object.freeze({
      winLossGate: false,
      requires: Object.freeze(['schema-valid', 'safety-floors']),
      safetyCheck: Object.freeze({
        games: 10,
        hardFloors: Object.freeze({
          maxIllegal: 0,
          // Time floors relaxed (ホタさん, 2026-12-28: "正直今は
          // 判断時間長くてもいい" — while the foundation is weak,
          // what a decision says matters more than how long it
          // takes; the stated allowance is 15-20 seconds per turn,
          // "1ターン15秒から20秒"). p95Ms is a per-decision
          // ceiling, not a turn total: a turn holds roughly 5-7
          // policy decisions, so even a turn spent entirely at the
          // ceiling totals 15-21s, inside the allowance — and a
          // p95 is a percentile, so the typical decision sits far
          // below it (measured decision p95 in live checks is
          // ~0.5-1.1s). withMenuP95Ms is the decision ceiling plus
          // room for the menu/UI share of the same decision.
          // timeoutSlack is per check (10 games): thinking longer
          // legitimately reaches the harness budget more often, so
          // the slack grew from +1 to +10; a candidate that times
          // out constantly still fails (the recorded test case is
          // +30). NOT relaxed, here or anywhere in this file: zero
          // illegal actions, and the candidate must actually change
          // a decision — neither has anything to do with time.
          p95Ms: 3000,         // per-decision p95 ceiling (was 950 before the 2026-12-28 relaxation)
          withMenuP95Ms: 5000, // with-menu p95 cap (was 2000)
          timeoutSlack: 10,    // candidate timeouts may exceed the incumbent's by at most this (was 1)
          mustChangeDecisions: true,
        }),
      }),
    }),
    // Partial adoption (rule 1, ホタさん 2026-12-24 / 2026-12-28):
    // when the bundle fails its safety check, the candidate is split
    // into its rules and each NEW rule (one the incumbent does not
    // already carry) faces the same safety check on its own — same
    // game count, same floors as safetyCheck above — in a variant of
    // the candidate carrying only that new rule. A rule is kept only
    // if its own check passes AND the recorded games show the rule
    // actually fired at least once (a rule that never fired is
    // unverified, not safe). Rules already live in the incumbent are
    // not re-judged. Kept rules install as the candidate minus the
    // dropped ones; if no new rule passes, nothing installs. The
    // per-rule evidence (firings, changed decisions, timeouts on
    // firing decisions) is recorded either way, so the next split
    // needs no new games to see which part did what.
    partialAdoption: Object.freeze({
      enabled: true,
      scope: 'new-rules-only',
      basis: 'per-rule-safety-check',
      requiresFiring: true,
    }),
  }),
  standard: Object.freeze({
    // The standard side's learning reflection is gated: install only
    // on a clean sweep of 10 games against the frozen anchor. The
    // anchor is a frozen build (bundle + worker), so the challenger
    // is the current build's standard AI carrying the candidate and
    // the anchor side is the frozen build's standard AI — see the
    // design notes in fix-learning-dual-delivery-report.md.
    candidateGate: Object.freeze({
      games: 10,
      opponent: 'frozen-anchor',
      anchor: 'anchor-20261228-main8e60a83',
      require: 'all-wins', // a draw is not a win; 9-1 is not installed
      hardFloors: Object.freeze({
        // No time floors on this side: standard-evidence records
        // game times but never judges them, so the 2026-12-28 time
        // relaxation (see pro.candidateInstall.safetyCheck) had
        // nothing to change here. The two floors below are not
        // time-related and were NOT relaxed.
        maxIllegal: 0,
        mustChangeDecisions: true,
      }),
    }),
  }),
  candidateGate: Object.freeze({
    // What remains under the win/loss gate at the top level is the
    // replacement of the saved version (anchor graduation). The
    // standard side's own gate lives under `standard` above; the pro
    // side has none (see `pro.candidateInstall`). The numbers below
    // are also the legacy quick gate's, kept so evidence recorded
    // under the pre-dual-delivery rules can still be re-judged as it
    // was produced (pro-store maps stage 'quick' here). The games
    // count and the all-wins requirement are unchanged from that
    // era; the time floors below were relaxed on 2026-12-28 (see the
    // relaxation note under pro.candidateInstall.safetyCheck), so a
    // latency verdict on old evidence is read under the floors
    // ホタさん currently sets, not the ones in force when the
    // evidence was recorded.
    appliesTo: Object.freeze(['anchor-replacement']),
    mode: 'quick',
    games: 10,
    opponent: 'saved-version',
    require: 'all-wins', // a draw is not a win; 9-1 is not installed
    hardFloors: Object.freeze({
      maxIllegal: 0,
      // Same relaxed time floors as the pro safety check above
      // (ホタさん, 2026-12-28; rationale recorded there). The
      // all-wins requirement and the zero-illegal floor above it
      // are NOT relaxed.
      p95Ms: 3000,         // per-decision p95 ceiling (was 950 before the 2026-12-28 relaxation)
      withMenuP95Ms: 5000, // with-menu p95 cap (was 2000)
      timeoutSlack: 10,    // candidate timeouts may exceed the incumbent's by at most this (was 1)
      mustChangeDecisions: true,
    }),
  }),
  intake: Object.freeze({
    mode: 'per-game',
    daemon: 'awaiting-go-ahead', // rule recorded; starting the resident intake needs ホタさん's go-ahead
  }),
  // Exact same-board evidence (design-567-port-20261230 §2.2/§2.3, parts
  // ported from PR #582). Transport is a block bundled into an ordinary
  // record — no dedicated endpoint or table. Qualification is a
  // candidate-ENTRY condition for exact-derived votes only: the pro
  // adoption gate above is unchanged, and exact votes never sign by the
  // carrying matches' win/loss (a pair is itself the verified
  // improvement). The numeric caps are provisional (design §7.1 leaves
  // them open): they are PR #582's verified implementation values.
  exact: Object.freeze({
    transport: 'bundled-record-block',
    maxPairsPerBlock: 32,
    maxBlockBytes: 4096,
    qualification: Object.freeze({
      minConfirmationMatches: 2, // distinct later matches re-measuring the rule
      minConfirmationDecks: 2, // distinct deck fingerprints across confirmations
      confirmationDecksDisjointFromSource: true,
      changedClasses: Object.freeze(['fullGood', 'relativeGood']),
      anyRegressedOrReverse: 'disqualifies',
    }),
    killSwitchEnv: 'POKECA_EXACT_VOTES', // ='off' restores pre-exact candidates byte-identically
  }),
  reporting: Object.freeze({
    mustInclude: Object.freeze(['installsTotal', 'latestAnchorCheck', 'openBaseHoles']),
  }),
});

// Gate mode resolution: the env override is the only way off the rule.
export function gateMode(env = process.env) {
  return env.POKECA_GATE_MODE === 'staged' ? 'staged' : LEARNING_RULES.candidateGate.mode;
}

// Candidate ids fingerprint the gate version, so changing the gate
// re-verifies existing candidates instead of trusting an old verdict.
// These labels are stable: do not rename them without accepting that
// every live candidate will be re-verified under the new id.
//
// 'quick-v2' (2026-12-28, dual-delivery decision): the quick label's
// meaning changed — under v1 the pro candidate itself had to sweep
// 10-0; under v2 the pro side is judged on safety floors only and
// the sweep moved to the standard side's anchor gate. The bump is
// deliberate: candidates short-circuited as 'already-checked' under
// v1 must be reconsidered under the rules ホタさん actually set.
export function gateVersion(mode) {
  return mode === 'staged' ? 'staged-v2' : 'quick-v2';
}

// The standard side's candidate ids fingerprint their own gate label
// (kept apart from the pro labels: the two sides' rules change on
// different decisions).
export function standardGateVersion() {
  return 'anchor-10-v1';
}

// Canonical identity of one candidate rule, shared by the match
// harness (which attributes firings and changed decisions to rules),
// the evidence tally and the partial-adoption split in the cycle, so
// all three name the same rule the same way. Rules are flat objects;
// keys are sorted so construction order cannot split one rule into
// two identities. The gate label deliberately does NOT change for
// partial adoption: candidate ids keep fingerprinting (baseline,
// candidate, input, gate) exactly as before, already-checked
// candidates keep their meaning, and the partial path simply applies
// to every candidate verified from now on — per-game intake changes
// the input fingerprint on the next recorded match anyway, which
// re-enters any previously rejected candidate under the new path.
export function ruleKey(rule) {
  return JSON.stringify(rule, Object.keys(rule).sort());
}
