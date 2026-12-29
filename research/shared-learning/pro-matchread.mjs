// Per-match reader: turns one full-information learning record
// (PR #547 format: opening / ids / trace on a schema-2 payload) into
// the system's own finished judgments about that match — AI bad
// plays, AI good plays, and noteworthy human plays — each with a
// reason, a confidence, and a self-verification against what the
// same record shows happened afterwards.
//
// These judgments are complete as system judgments. They are NOT a
// candidate list for the user to confirm: nothing in this module or
// in its consumers waits for a human verdict. The corroboration
// guardrails that do exist (detector deductions need the same board
// context flagged in two or more matches; support votes need two
// matches with a winning margin) are the system's own rules inside
// pro-analysis.mjs, not a user gate.
//
// Bad plays come from the misplay detector (pro-detector.mjs) so the
// judgments here and the deduction votes in pro-analysis can never
// disagree about the four patterns. One reader-only pattern is added
// (e_active_attack_passed, low confidence): the record cannot show
// status conditions or attack locks, so it is deliberately kept out
// of the detector and out of the deduction path — it is audit
// material only, and says so in its own reason text.
//
// What the record format cannot decide is listed under
// `unidentifiable` with the reason, never guessed at: AI ability
// effects (decisions record no effects), non-KO attack quality (no
// damage amounts on AI decisions), human hand disruption (the
// target scope is not in the recorded labels), weakness targeting
// (no weakness data in the record), and the quality of energy
// distribution (intent is not recorded; the raw distribution is
// attached as reference data only).
import {detectRecord, PATTERN_BENCHED_NO_WORK, PATTERN_WASTED_ENERGY,
  PATTERN_ZERO_EFFECT_SUPPORTER, PATTERN_READY_ATTACKER} from './pro-detector.mjs';

const HUMAN = 0, AI = 1;
export const PATTERN_ACTIVE_ATTACK_PASSED = 'e_active_attack_passed';
const GUST_LABEL = '相手を呼び出す'; // PREBATTLE_COMMAND_LABELS for gust effects

function sideAnalysis(opening, side) {
  const s = Array.isArray(opening?.analysis) ? opening.analysis[side] : null;
  const effects = new Map(), routes = new Map();
  if (s) {
    for (const e of s.effects || []) effects.set(e[0], {labels: e[3] || []});
    for (const r of s.routes || []) {
      const list = routes.get(r[0]) || [];
      list.push({cost: Array.isArray(r[2]) ? r[2].length : 0});
      routes.set(r[0], list);
    }
  }
  return {present: Boolean(s), effects, routes, noAttack: new Set(s?.noAttack || [])};
}
const labelsOf = (analysis, print) => analysis.effects.get(print)?.labels || [];

// Field of one side in one trace snapshot: positions 0.. where 0 is
// the Active (trace side arrays are [prizes, active, ...bench] and a
// mon is [print, energy, damage, ...]).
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
function turnStartMap(trace) {
  const map = new Map();
  trace.forEach((snap, idx) => {
    const key = snap[0] + ':' + snap[1];
    if (!map.has(key)) map.set(key, idx);
  });
  return map;
}

const J = (side, valence, kind, turn, idx, print, reason, confidence, verification) =>
  ({side, valence, kind, turn, idx, print, reason, confidence, verification});
const confirmed = evidence => ({status: 'confirmed', evidence});
const supported = evidence => ({status: 'supported', evidence});
const weakened = evidence => ({status: 'weakened', evidence});
const unverifiable = evidence => ({status: 'unverifiable', evidence});

// readMatch(payload) -> null when the payload is not a schema-2
// record at all; {eligible:false, reason} when it is schema 2 but
// predates the full-information blocks; otherwise the full summary.
export function readMatch(p) {
  if (!p || p.schema !== 2) return null;
  const det = detectRecord(p);
  if (!det) return {eligible: false, reason: 'no-full-blocks', matchId: p.matchId || null,
    ending: p.ending || null};
  const decisions = p.decisions || [];
  const ids = p.ids || {};
  const card = i => ids.card?.[i] || 0;
  const target = i => ids.target?.[i] || null;
  const aiA = sideAnalysis(p.opening, AI), humanA = sideAnalysis(p.opening, HUMAN);
  const trace = det.format === 'full' && Array.isArray(p.trace) ? p.trace : null;
  const turnStart = trace ? turnStartMap(trace) : new Map();
  const aiBad = [], aiGood = [], humanNotable = [];
  const humanWon = p.ending === 'loss'; // schema-2 endings are AI-perspective

  // ---------- AI bad plays: detector flags, enriched ----------
  // Fate of one print on the AI field across the whole trace, for
  // the (a)/(b) verifications: did it ever stand Active, and how did
  // it leave (human prize drop across the boundary = knocked out).
  const fateOf = print => {
    if (!trace) return null;
    let everActive = false, present = false, ko = false;
    let prevYouPrizes = null;
    for (const snap of trace) {
      const mons = sideMons(snap, AI);
      const here = mons.some(m => m.print === print);
      if (mons[0]?.print === print) everActive = true;
      const youPrizes = snap[2]?.[0];
      if (present && !here && prevYouPrizes != null && youPrizes != null && youPrizes < prevYouPrizes) ko = true;
      present = here;
      if (youPrizes != null) prevYouPrizes = youPrizes;
    }
    return {everActive, ko, presentAtEnd: present};
  };
  const byTurn = new Map();
  decisions.forEach((d, i) => {
    const list = byTurn.get(d.turn) || [];
    list.push([d, i]);
    byTurn.set(d.turn, list);
  });
  for (const f of det.flags) {
    if (f.pattern === PATTERN_BENCHED_NO_WORK) {
      const fate = fateOf(f.print);
      const evidence = !fate ? '盤面履歴なし'
        : fate.ko ? 'そのポケモンは最後まで前に出ず、相手に倒されてサイドを取られた'
        : fate.presentAtEnd ? '対戦終了までベンチに残り、攻撃も特性も使わなかった'
        : 'ベンチから姿を消すまで攻撃も特性も使わなかった';
      // Confidence is capped at medium for this pattern: a bench
      // Pokémon whose Ability works passively from the bench leaves
      // no use_ability decision in the record, so "no work" cannot
      // be fully separated from "worked without a recorded action".
      aiBad.push(J('ai', 'bad', f.pattern, f.turn, f.contextIdx, f.print,
        'ベンチに出したが、その後いちども攻撃も特性も使わず、仕事をしないまま終わった',
        'medium',
        fate ? confirmed(evidence + '（ただしベンチで働く特性は記録に残らないため、特性で仕事をしていた可能性は排除できない）')
          : unverifiable(evidence)));
    } else if (f.pattern === PATTERN_WASTED_ENERGY) {
      const fate = fateOf(f.print);
      aiBad.push(J('ai', 'bad', f.pattern, f.turn, f.contextIdx, f.print,
        '手札からエネルギーを貼ったが、そのポケモンは最後まで攻撃しなかった',
        'high',
        fate?.ko ? confirmed('貼ったエネルギーは攻撃に使われないまま、そのポケモンが倒されて失われた')
          : confirmed('そのポケモンがその後攻撃した記録は対戦終了まで無い')));
    } else if (f.pattern === PATTERN_ZERO_EFFECT_SUPPORTER) {
      aiBad.push(J('ai', 'bad', f.pattern, f.turn, f.contextIdx, f.print,
        'その番の攻撃を強くするサポートを使ったのに、その番に攻撃せず、効果が消えた',
        'high', confirmed('同じ番に攻撃の判断が無いことが記録で確認できる')));
    } else if (f.pattern === PATTERN_READY_ATTACKER) {
      // Self-verification: what did the AI do on its next turn?
      const next = byTurn.get(f.turn + 2) || [];
      const nextAttack = next.find(([d]) => d.chosenType === 'attack_turn');
      let verification, confidence;
      if (nextAttack && card(nextAttack[1]) === f.print) {
        verification = weakened('次の自分の番にはそのポケモンを前に出して攻撃していた（1番遅れた）');
        confidence = 'medium';
      } else if (nextAttack && nextAttack[0].nextOwnPrizes < nextAttack[0].ownPrizes) {
        verification = weakened('次の自分の番は別のポケモンの攻撃できぜつを取っていた');
        confidence = 'medium';
      } else {
        verification = confirmed('次の自分の番もそのポケモンでは攻撃しておらず、番を無駄にした');
        confidence = 'high';
      }
      aiBad.push(J('ai', 'bad', f.pattern, f.turn, f.contextIdx, f.print,
        '攻撃できる状態のポケモンがベンチにいたのに前に出さず、攻撃せずに番を終えた',
        confidence, verification));
    }
  }
  // Reader-only pattern (e): the Active itself could attack and the
  // AI ended the turn without attacking or retreating. Status
  // conditions and attack locks are not in the record, so this stays
  // low confidence and out of the detector / deduction path.
  if (trace && aiA.present) {
    for (const [turn, list] of byTurn) {
      const types = new Set(list.map(([d]) => d.chosenType));
      if (!types.has('end_turn') || types.has('attack_turn') || types.has('retreat')) continue;
      if (det.flags.some(f => f.pattern === PATTERN_READY_ATTACKER && f.turn === turn)) continue;
      const snapIdx = turnStart.get(turn + ':' + AI);
      if (snapIdx == null) continue;
      const active = sideMons(trace[snapIdx], AI)[0];
      if (!active || aiA.noAttack.has(active.print)) continue;
      const routes = aiA.routes.get(active.print);
      if (!routes?.length || active.energy < Math.min(...routes.map(r => r.cost))) continue;
      const endIdx = list.filter(([d]) => d.chosenType === 'end_turn').at(-1)[1];
      aiBad.push(J('ai', 'bad', PATTERN_ACTIVE_ATTACK_PASSED, turn, endIdx, active.print,
        'バトル場のポケモンが攻撃できる状態だったのに、攻撃もにげるもせずに番を終えた。ただし特殊状態やワザの制限は記録に残らないため、攻撃できなかった可能性を排除できない（この判定は減点には使わない）',
        'low', unverifiable('記録の形式では攻撃可否の例外を確認できない')));
    }
  }

  // ---------- AI good plays ----------
  const gustAssisted = (list, beforeIdx) => list.some(([d, i]) =>
    i < beforeIdx && (d.chosenType === 'play_supporter' || d.chosenType === 'play_item') &&
    labelsOf(aiA, card(i)).includes(GUST_LABEL));
  let plainAttacks = 0;
  decisions.forEach((d, i) => {
    if (d.chosenType !== 'attack_turn') return;
    const print = card(i);
    const delta = (d.ownPrizes ?? 6) - (d.nextOwnPrizes ?? 6);
    const t = target(i);
    const list = byTurn.get(d.turn) || [];
    const evolvedHere = list.some(([d2, j]) => j < i && d2.chosenType === 'evolve' && card(j) === print);
    let broughtOut = false;
    if (trace) {
      const snapIdx = turnStart.get(d.turn + ':' + AI);
      if (snapIdx != null && snapIdx > 0) {
        const prev = sideMons(trace[snapIdx - 1], AI);
        if (prev[0] && prev[0].print !== print && prev.some(m => m.pos > 0 && m.print === print)) broughtOut = true;
      }
    }
    if (delta > 0 && t && t[1] > 0) {
      aiGood.push(J('ai', 'good', 'bench_ko_attack', d.turn, i, print,
        gustAssisted(list, i)
          ? '相手のベンチのポケモンを呼び出して倒し、サイドを取った'
          : '相手のベンチのポケモンを攻撃して倒し、サイドを取った',
        'high', confirmed(`サイドが ${d.ownPrizes}→${d.nextOwnPrizes} に減り、対象がベンチだったことが記録で確認できる`)));
    } else if (evolvedHere) {
      aiGood.push(J('ai', 'good', delta > 0 ? 'evolve_ko_attack' : 'evolve_attack_same_turn', d.turn, i, print,
        delta > 0 ? 'その番に進化させて、そのまま攻撃してきぜつを取った' : 'その番に進化させて、そのまま攻撃した',
        delta > 0 ? 'high' : 'medium',
        delta > 0 ? confirmed(`サイドが ${d.ownPrizes}→${d.nextOwnPrizes} に減ったことが記録で確認できる`)
          : supported('進化と攻撃の実行は記録で確認できる（きぜつには至らなかった）')));
    } else if (broughtOut) {
      aiGood.push(J('ai', 'good', delta > 0 ? 'brought_out_ko_attack' : 'brought_out_attack', d.turn, i, print,
        delta > 0 ? 'ベンチで育てたポケモンを前に出して攻撃し、きぜつを取った' : 'ベンチで育てたポケモンを前に出して攻撃した',
        delta > 0 ? 'high' : 'medium',
        delta > 0 ? confirmed(`サイドが ${d.ownPrizes}→${d.nextOwnPrizes} に減ったことが記録で確認できる`)
          : supported('繰り出しと攻撃の実行は盤面履歴と記録で確認できる（きぜつには至らなかった）')));
    } else if (delta > 0) {
      aiGood.push(J('ai', 'good', d.nextOwnPrizes === 0 ? 'ko_attack_final' : 'ko_attack', d.turn, i, print,
        d.nextOwnPrizes === 0 ? '攻撃で最後のサイドを取り切った' : '攻撃できぜつを取り、サイドを取った',
        'high', confirmed(`サイドが ${d.ownPrizes}→${d.nextOwnPrizes} に減ったことが記録で確認できる`)));
    } else plainAttacks++;
  });
  // Disruption plays (the AI's own reason code marks the intent).
  // The hand itself is not in the record, so the verification reads
  // the human's next turn from humanPublic: did it still take a
  // knockout / prizes, or was it stopped?
  const humanActions = p.humanPublic?.actions || [];
  decisions.forEach((d, i) => {
    if (d.reasonCode !== 'disrupt') return;
    const nextTurn = humanActions.filter(a => a.turn === d.turn + 1);
    const humanKO = nextTurn.some(a => (a.effects || []).some(e => e[0] === 'knockout'));
    const humanPrizes = nextTurn.filter(a => a.type === 'take_prizes').length;
    let verification, confidence;
    if (!nextTurn.length) { verification = unverifiable('相手の次の番の行動が記録に無い'); confidence = 'low'; }
    else if (humanKO || humanPrizes > 0) { verification = weakened('相手は次の番もきぜつ・サイドを取っており、干渉で止められなかった'); confidence = 'low'; }
    else { verification = supported('相手の次の番はきぜつもサイド取得も無く、干渉が効いた形になっている'); confidence = 'medium'; }
    aiGood.push(J('ai', 'good', 'disruption_play', d.turn, i, card(i),
      '相手の手札への干渉を意図した判断（AI自身の理由コード disrupt）',
      confidence, verification));
  });

  // ---------- Human noteworthy plays ----------
  const hByTurn = new Map();
  for (const a of humanActions) {
    const list = hByTurn.get(a.turn) || [];
    list.push(a);
    hByTurn.set(a.turn, list);
  }
  const koOf = a => (a.effects || []).find(e => e[0] === 'knockout');
  const damageOf = a => (a.effects || []).find(e => e[0] === 'DAMAGE');
  // Counter placements that a later human knockout cashed in.
  const counterSetups = new Map(); // action seq -> judgment
  for (const a of humanActions) {
    for (const e of a.effects || []) {
      if (e[0] !== 'PLACE_DAMAGE_COUNTERS' && e[0] !== 'MOVE_DAMAGE_COUNTERS') continue;
      const tgt = e[2];
      if (!Array.isArray(tgt) || tgt[0] !== AI) continue;
      const later = humanActions.find(a2 => a2.seq > a.seq && a2.type === 'attack_turn' &&
        koOf(a2) && koOf(a2)[2]?.[2] === tgt[2]);
      if (later) counterSetups.set(a.seq, J('human', 'good', 'counter_setup_ko', a.turn, a.seq, a.card,
        'ダメカンを置いて（移して）おいたポケモンを、後の攻撃できぜつまで持っていった',
        'medium', confirmed(`置いた対象（版 ${tgt[2]}）が ${later.turn} 番目の攻撃できぜつしたことが効果の記録で確認できる`)));
    }
  }
  let unlinkedCounters = 0;
  for (const a of humanActions)
    if ((a.effects || []).some(e => (e[0] === 'PLACE_DAMAGE_COUNTERS' || e[0] === 'MOVE_DAMAGE_COUNTERS') && Array.isArray(e[2]) && e[2][0] === AI)
      && !counterSetups.has(a.seq)) unlinkedCounters++;
  for (const j of counterSetups.values()) humanNotable.push(j);
  for (const a of humanActions) {
    const list = hByTurn.get(a.turn) || [];
    if (a.type === 'use_ability' && koOf(a)) {
      humanNotable.push(J('human', 'good', 'ability_ko', a.turn, a.seq, a.card,
        '特性で相手のポケモンをきぜつさせた', 'high',
        confirmed('きぜつの効果が記録で確認できる')));
      continue;
    }
    if (a.type !== 'attack_turn') continue;
    const ko = koOf(a), dmg = damageOf(a);
    const evolvedHere = list.some(a2 => a2.seq < a.seq && a2.type === 'evolve' && a2.card === a.card);
    let broughtOut = false;
    if (trace && !evolvedHere) {
      const snapIdx = turnStart.get(a.turn + ':' + HUMAN);
      if (snapIdx != null && snapIdx > 0) {
        const prev = sideMons(trace[snapIdx - 1], HUMAN);
        if (prev[0] && prev[0].print !== a.card && prev.some(m => m.pos > 0 && m.print === a.card)) broughtOut = true;
      }
    }
    const prizes = list.filter(a2 => a2.type === 'take_prizes').length;
    if (ko && ko[2]?.[1] > 0) {
      const gust = list.some(a2 => a2.seq < a.seq &&
        (a2.type === 'play_supporter' || a2.type === 'play_item') &&
        labelsOf(humanA, a2.card).includes(GUST_LABEL));
      humanNotable.push(J('human', 'good', 'gust_or_snipe_ko', a.turn, a.seq, a.card,
        gust ? '相手のベンチのポケモンを呼び出して倒し、サイドを取った' : '相手のベンチのポケモンを攻撃して倒し、サイドを取った',
        'high', confirmed(`きぜつの効果とサイド取得（その番 ${prizes} 枚）が記録で確認できる`)));
    } else if (evolvedHere) {
      humanNotable.push(J('human', 'good', ko ? 'evolve_ko_attack' : 'evolve_attack_same_turn', a.turn, a.seq, a.card,
        ko ? 'その番に進化させて、そのまま攻撃してきぜつを取った' : 'その番に進化させて、そのまま攻撃した',
        ko ? 'high' : 'medium',
        ko ? confirmed('きぜつの効果が記録で確認できる') : supported('進化と攻撃の実行は記録で確認できる（きぜつには至らなかった）')));
    } else if (broughtOut) {
      humanNotable.push(J('human', 'good', ko ? 'brought_out_ko_attack' : 'brought_out_attack', a.turn, a.seq, a.card,
        ko ? 'ベンチで育てたポケモンを前に出して攻撃し、きぜつを取った' : 'ベンチで育てたポケモンを前に出して攻撃した',
        ko ? 'high' : 'medium',
        ko ? confirmed('きぜつの効果が記録で確認できる') : supported('繰り出しと攻撃の実行は盤面履歴と記録で確認できる（きぜつには至らなかった）')));
    } else if (ko) {
      humanNotable.push(J('human', 'good', 'ko_attack', a.turn, a.seq, a.card,
        '攻撃できぜつを取り、サイドを取った', 'high',
        confirmed(`きぜつの効果${dmg ? `（${dmg[3]} ダメージ）` : ''}とサイド取得（その番 ${prizes} 枚）が記録で確認できる`)));
    }
  }

  // ---------- What this format cannot decide ----------
  const energyDistribution = {};
  for (const a of humanActions)
    for (const e of a.effects || [])
      if (e[0] === 'ATTACH_ENERGY' && Array.isArray(e[2]))
        energyDistribution[e[2][2]] = (energyDistribution[e[2][2]] || 0) + 1;
  const unidentifiable = [
    {kind: 'ai_ability_effect', count: decisions.filter(d => d.chosenType === 'use_ability').length,
      reason: 'AIの特性使用は効果が記録されず、良し悪しを特定できない'},
    {kind: 'ai_attack_quality_nonko', count: plainAttacks,
      reason: 'AIの攻撃はダメージ量が記録されず、きぜつに至らなかった攻撃の質は特定できない'},
    {kind: 'human_disruption', count: null,
      reason: '人間の手札干渉は、対象範囲（相手だけ／両方とも）が記録のラベルに残らず、干渉として特定できない'},
    {kind: 'weakness_targeting', count: null,
      reason: '弱点の情報が記録に含まれず、弱点を突いたかどうかは特定できない'},
    {kind: 'energy_distribution_quality', count: null, data: energyDistribution,
      reason: 'エネルギーの散らし方は数えられるが、意図が記録に残らないため良し悪しは特定できない（分布は参考データ）'},
    {kind: 'counter_placement_unlinked', count: unlinkedCounters,
      reason: 'ダメカン配置のうち、後のきぜつに結びついたと確認できないものは良し悪しを特定できない'},
  ].filter(u => u.count === null || u.count > 0);

  const all = [...aiBad, ...aiGood, ...humanNotable];
  const verificationTally = {confirmed: 0, supported: 0, weakened: 0, unverifiable: 0};
  for (const j of all) verificationTally[j.verification.status]++;
  return {
    eligible: true, format: det.format, matchId: p.matchId, ending: p.ending,
    humanWon, turns: decisions.length ? Math.max(...decisions.map(d => d.turn)) : 0,
    counts: {aiBad: aiBad.length, aiGood: aiGood.length, humanNotable: humanNotable.length},
    aiBad, aiGood, humanNotable, unidentifiable,
    privateUsage: det.privateUsage,
    detectorMeta: {unclassifiable: det.unclassifiable, skipped: det.skipped},
    verificationTally,
  };
}
