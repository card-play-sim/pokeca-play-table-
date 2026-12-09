'use strict';
// Offline prototype only. The caller must generate legal hidden-world samples
// consistent with one public observation, and execute every root action with
// matched conditions. IDs alone cannot prove independence or sampling validity.
// No raw hidden state is accepted or returned. No runtime policy is installed.
const assert = require('node:assert/strict');
function summarizeTeacher({actionCount, baselineIndex, worlds}) {
  assert(Number.isSafeInteger(actionCount) && actionCount >= 2 && actionCount <= 10000, 'invalid action count');
  assert(Number.isInteger(baselineIndex) && baselineIndex >= 0 && baselineIndex < actionCount, 'invalid baseline');
  assert(Array.isArray(worlds) && worlds.length >= 8, 'at least eight worlds required');
  const seen = new Set();
  const stats = Array.from({length:actionCount},(_,index)=>({index,better:0,worse:0,equal:0,total:0}));
  for (const w of worlds) {
    assert(w && typeof w.id === 'string' && w.id.length && !seen.has(w.id),'duplicate or missing world');
    seen.add(w.id);
    assert(w.complete === true && w.legal === true,'unverified world');
    assert(Array.isArray(w.rewards) && w.rewards.length === actionCount && w.rewards.every(r=>[-1,0,1].includes(r)), 'incomplete or invalid terminal rewards');
    const base = w.rewards[baselineIndex];
    for (const s of stats) {
      const delta = w.rewards[s.index]-base;
      s.total += delta;
      s[delta>0?'better':delta<0?'worse':'equal']++;
    }
  }
  const ranked = stats.filter(s=>s.index!==baselineIndex && s.better>=4 && s.worse===0).sort((a,b)=>b.total-a.total||b.better-a.better||a.index-b.index);
  // Avoid arbitrary labels when evidence cannot distinguish the best actions.
  const tied = ranked.length>1 && ranked[0].total===ranked[1].total && ranked[0].better===ranked[1].better;
  const best = ranked.length && !tied ? ranked[0] : null;
  return {status:best?'candidate_only':tied?'ambiguous':'insufficient_evidence',preferredIndex:best?.index??null,
    samples:worlds.length,actionStats:stats.map(s=>({index:s.index,better:s.better,worse:s.worse,equal:s.equal,meanRewardDelta:s.total/worlds.length})),
    annotationApproved:false,adoptionApproved:false};
}
module.exports={summarizeTeacher};
