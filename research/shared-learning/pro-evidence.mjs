import {createHash} from 'node:crypto';
import {LEARNING_RULES} from './learning-rules.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const p95=times=>times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1];
function signTest(w,l){
 const n=w+l;
 let term=2**-n,p=term;
 for(let k=1;k<=l;k++){term*=(n-k+1)/k;p+=term;}
 return Math.min(1,p);
}
// Only the local runner supplies evidence. Public records cannot set results.
// Staged gate (2026-12-28): a 24-pair sign test at p<=0.05 cannot pass for
// the small candidates this pipeline produces (a candidate changes ~6% of
// decisions, leaving only a handful of decided pairs), so adoption no longer
// demands statistical proof. Stage 'screen' judges the first 96 games and
// drops only clear regressions; stage 'final' judges the combined games of
// every seed base and requires no degradation plus a winning record.
// Illegality and latency gates are unchanged and apply at both stages.
//
// Quick gate (stage 'quick', 2026-12-28, temporary measure): ホタさん's
// call to run the loop short — "10 games, reflect what improved, 10 more".
// The staged gate above took ~2h per candidate, so verification is cut to
// 10 pro games against the incumbent on the standard matchups. But 10
// games is the unit of *confirmation*, not of reflection: installation
// requires a clean sweep, 10 wins and 0 losses (a draw is not a win).
// The hard floors are read from learning-rules.mjs (candidateGate):
// zero illegal actions, the latency caps and timeout slack recorded
// there (relaxed on 2026-12-28 per ホタさん — see the note in
// learning-rules.mjs), and the candidate must actually change at
// least one decision. Restore the staged gate with
// POKECA_GATE_MODE=staged (see pro-cycle.mjs).
// Every number in this gate (games, sweep, floors) is read from
// learning-rules.mjs — the single source of truth for the rules
// ホタさん set on 2026-12-28. Do not restate them here.
//
// Dual delivery (2026-12-28 13:03 JST, ホタさん: "候補はプロへ門なし・
// 標準へは10戦全勝で反映"): the pro side no longer installs through
// 'quick'. Stage 'safety' (below) judges the same 10 games on the
// hard floors alone — no sweep, no win/loss condition at all — and
// the sweep requirement moved to the standard side's anchor gate
// (standard-evidence.mjs). 'quick' remains only so pre-decision
// evidence re-judges exactly as it was produced.
export function assess(games,training,start,stage='final'){
 if(stage==='quick')return assessQuick(games,training,start);
 if(stage==='safety')return assessSafety(games,training,start);
 if(stage==='quality')return assessQuality(games,training,start);
 const bases=(Array.isArray(start)?start:[start]).filter(Number.isSafeInteger);
 const failures=[],modes={};
 if(!Array.isArray(games)||!bases.length||games.length!==96*bases.length||training.length!==2||!training.every(digest))
  return {adopt:false,failures:['incomplete'],stage};
 const fixtures=new Map();
 for(const mode of ['standard','pro']){
  const rows=games.filter(g=>g.mode===mode);
  const pairs=new Map(),matchups=new Set();
  const times=[],oldTimes=[],total=[],oldTotal=[];
  let wins=0,losses=0,pairWins=0,pairLosses=0,changes=0,timeouts=0,oldTimeouts=0,illegal=0;
  for(const g of rows){
   if(!Number.isSafeInteger(g.seed)||!bases.some(b=>g.seed>=b&&g.seed<b+24)||
     !['ai','you'].includes(g.seat)||!['W','L','D'].includes(g.result)||
     !Array.isArray(g.decks)||g.decks.length!==2||g.decks.some(d=>!digest(d)||training.includes(d))||
     ![g.ms,g.otherMs,g.totalMs,g.otherTotal].every(a=>Array.isArray(a)&&a.length&&a.every(t=>Number.isFinite(t)&&t>=0))||
     g.ms.length!==g.totalMs.length||g.otherMs.length!==g.otherTotal.length||g.ms.length+g.otherMs.length!==g.steps||
     ![g.illegal,g.changes,g.timeouts,g.otherTimeouts].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=g.steps)||
     g.changes>g.ms.length||g.timeouts>g.ms.length||g.otherTimeouts>g.otherMs.length){
    failures.push('invalid game');continue;
   }
   const fixture=hash(JSON.stringify([...g.decks].sort()));
   if(fixtures.has(g.seed)&&fixtures.get(g.seed)!==fixture)failures.push('different decks');
   fixtures.set(g.seed,fixture);matchups.add(fixture);
   const pair=pairs.get(g.seed)||new Map();
   if(pair.has(g.seat))failures.push('duplicate seat');
   pair.set(g.seat,g.result);pairs.set(g.seed,pair);
   wins+=Number(g.result==='W');losses+=Number(g.result==='L');
   times.push(...g.ms);oldTimes.push(...g.otherMs);total.push(...g.totalMs);oldTotal.push(...g.otherTotal);
   changes+=g.changes;timeouts+=g.timeouts;oldTimeouts+=g.otherTimeouts;illegal+=g.illegal;
  }
  for(const pair of pairs.values()){
   const score=[...pair.values()].reduce((n,r)=>n+(r==='W'?1:r==='L'?-1:0),0);
   if(score>0)pairWins++;if(score<0)pairLosses++;
  }
  const p=signTest(pairWins,pairLosses);
  if(rows.length!==48*bases.length||matchups.size<2||pairs.size!==24*bases.length||[...pairs.values()].some(p=>p.size!==2))failures.push(mode+': unpaired');
  if(illegal||!times.length||p95(times)>950||p95(total)>2000||timeouts>oldTimeouts+1)failures.push(mode+': safety or latency');
  if(mode==='standard'&&changes)failures.push('standard isolation');
  if(mode==='pro'){
   if(!changes)failures.push('pro: no changed decisions');
   else if(stage==='screen'&&(wins<losses||pairWins<pairLosses))failures.push('pro: screen regression');
   else if(stage!=='screen'&&(wins<=losses||pairWins<pairLosses))failures.push('pro: improvement not established');
  }
  modes[mode]={wins,losses,draws:rows.length-wins-losses,winRate:wins/rows.length,pairWins,pairLosses,p,changes,illegal,
   actions:times.length,oldActions:oldTimes.length,p95:p95(times),oldP95:p95(oldTimes),withMenuP95:p95(total),
   oldWithMenuP95:p95(oldTotal),timeouts,oldTimeouts};
 }
 return {adopt:!failures.length,failures,modes,stage};
}
// Quick gate: exactly GAMES pro games (seed pairs x 2 seats) against the
// incumbent, seeds base..base+pairs-1, on at least two deck fixtures
// (the standard verification matchups). Adopt only on a clean sweep.
// GAMES and the floors come from learning-rules.mjs (rule 2).
// Since the dual-delivery decision (2026-12-28 13:03 JST) this stage
// is legacy: pro-cycle no longer produces 'quick' reports (the pro
// side is judged by 'safety' below, the sweep moved to the standard
// side's anchor gate). It stays so evidence recorded under the old
// rules can be re-judged exactly as produced, and pro-store keeps
// mapping stage 'quick' here.
const QG=LEARNING_RULES.candidateGate, QGAMES=QG.games, QPAIRS=QGAMES/2, QF=QG.hardFloors;
// Safety check (stage 'safety'): the pro side's only judgement under
// the dual-delivery rules. Same games and same structural validation
// as the quick gate — paired seats, non-training fixtures, complete
// timing arrays — and the same hard floors (zero illegal actions, no
// latency degradation, the candidate must change at least one
// decision). The win/loss record is tallied for the report but never
// judged: ホタさん's rule is that the pro side reflects without a
// win/loss gate. Counts and floors come from
// LEARNING_RULES.pro.candidateInstall.safetyCheck.
const SG=LEARNING_RULES.pro.candidateInstall.safetyCheck, SGAMES=SG.games, SPAIRS=SGAMES/2, SF=SG.hardFloors;
function tallyQuickGames(games,training,start,expected,stage){
 const bases=(Array.isArray(start)?start:[start]).filter(Number.isSafeInteger);
 const failures=[];
 if(!Array.isArray(games)||bases.length!==1||games.length!==expected||training.length!==2||!training.every(digest))
  return {adopt:false,failures:['incomplete'],stage};
 const base=bases[0],npairs=expected/2;
 const pairs=new Map(),fixtures=new Map(),matchups=new Set();
 const times=[],oldTimes=[],total=[],oldTotal=[];
 const ruleStats={};
 let wins=0,losses=0,pairWins=0,pairLosses=0,changes=0,timeouts=0,oldTimeouts=0,illegal=0;
 for(const g of games){
  if(!Number.isSafeInteger(g.seed)||g.seed<base||g.seed>=base+npairs||
    g.mode!=='pro'||!['ai','you'].includes(g.seat)||!['W','L','D'].includes(g.result)||
    !Array.isArray(g.decks)||g.decks.length!==2||g.decks.some(d=>!digest(d)||training.includes(d))||
    ![g.ms,g.otherMs,g.totalMs,g.otherTotal].every(a=>Array.isArray(a)&&a.length&&a.every(t=>Number.isFinite(t)&&t>=0))||
    g.ms.length!==g.totalMs.length||g.otherMs.length!==g.otherTotal.length||g.ms.length+g.otherMs.length!==g.steps||
    ![g.illegal,g.changes,g.timeouts,g.otherTimeouts].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=g.steps)||
    g.changes>g.ms.length||g.timeouts>g.ms.length||g.otherTimeouts>g.otherMs.length||
    (g.ruleStats!==undefined&&(!g.ruleStats||typeof g.ruleStats!=='object'||Array.isArray(g.ruleStats)||
     Object.values(g.ruleStats).some(v=>!v||typeof v!=='object'||
      ![v.fired,v.changed,v.firedTimeouts].every(n=>Number.isSafeInteger(n)&&n>=0)||
      v.changed>v.fired||v.firedTimeouts>v.fired||v.fired>g.ms.length)))){
   failures.push('invalid game');continue;
  }
  // Per-rule attribution recorded by the harness (pro-match.mjs):
  // how often each candidate rule fired, how many decisions it
  // changed, and how many of its firing decisions timed out. This is
  // what lets the next split judge parts from evidence alone.
  for(const [k,v] of Object.entries(g.ruleStats||{})){
   const cur=ruleStats[k]||(ruleStats[k]={fired:0,changed:0,firedTimeouts:0});
   cur.fired+=v.fired;cur.changed+=v.changed;cur.firedTimeouts+=v.firedTimeouts;
  }
  const fixture=hash(JSON.stringify([...g.decks].sort()));
  if(fixtures.has(g.seed)&&fixtures.get(g.seed)!==fixture)failures.push('different decks');
  fixtures.set(g.seed,fixture);matchups.add(fixture);
  const pair=pairs.get(g.seed)||new Map();
  if(pair.has(g.seat))failures.push('duplicate seat');
  pair.set(g.seat,g.result);pairs.set(g.seed,pair);
  wins+=Number(g.result==='W');losses+=Number(g.result==='L');
  times.push(...g.ms);oldTimes.push(...g.otherMs);total.push(...g.totalMs);oldTotal.push(...g.otherTotal);
  changes+=g.changes;timeouts+=g.timeouts;oldTimeouts+=g.otherTimeouts;illegal+=g.illegal;
 }
 for(const pair of pairs.values()){
  const score=[...pair.values()].reduce((n,r)=>n+(r==='W'?1:r==='L'?-1:0),0);
  if(score>0)pairWins++;if(score<0)pairLosses++;
 }
 const p=signTest(pairWins,pairLosses);
 const modes={pro:{wins,losses,draws:games.length-wins-losses,winRate:wins/games.length,pairWins,pairLosses,p,changes,illegal,
  actions:times.length,oldActions:oldTimes.length,p95:p95(times),oldP95:p95(oldTimes),withMenuP95:p95(total),
  oldWithMenuP95:p95(oldTotal),timeouts,oldTimeouts}};
 return {failures,pairs,matchups,modes,stats:{wins,losses,changes,illegal,timeouts,oldTimeouts,times,total,ruleStats}};
}
function assessQuick(games,training,start){
 const t=tallyQuickGames(games,training,start,QGAMES,'quick');
 if(!t.modes)return t;
 const {failures}=t;
 if(t.pairs.size!==QPAIRS||t.matchups.size<2||[...t.pairs.values()].some(pr=>pr.size!==2))failures.push('pro: unpaired');
 const s=t.stats;
 if(s.illegal>QF.maxIllegal||!s.times.length||p95(s.times)>QF.p95Ms||p95(s.total)>QF.withMenuP95Ms||s.timeouts>s.oldTimeouts+QF.timeoutSlack)failures.push('pro: safety or latency');
 if(QF.mustChangeDecisions&&!s.changes)failures.push('pro: no changed decisions');
 else if(s.wins!==QGAMES||s.losses!==0)failures.push('pro: not a clean sweep');
 return {adopt:!failures.length,failures,modes:t.modes,stage:'quick',ruleStats:s.ruleStats};
}
function assessSafety(games,training,start){
 const t=tallyQuickGames(games,training,start,SGAMES,'safety');
 if(!t.modes)return t;
 const {failures}=t;
 if(t.pairs.size!==SPAIRS||t.matchups.size<2||[...t.pairs.values()].some(pr=>pr.size!==2))failures.push('pro: unpaired');
 const s=t.stats;
 if(s.illegal>SF.maxIllegal||!s.times.length||p95(s.times)>SF.p95Ms||p95(s.total)>SF.withMenuP95Ms||s.timeouts>s.oldTimeouts+SF.timeoutSlack)failures.push('pro: safety or latency');
 if(SF.mustChangeDecisions&&!s.changes)failures.push('pro: no changed decisions');
 // No win/loss condition: the record rides along in modes for the
 // report, and ホタさん's rule installs the pro candidate on the
 // floors above alone.
 return {adopt:!failures.length,failures,modes:t.modes,stage:'safety',ruleStats:s.ruleStats};
}
// The trusted runner must account for every changed move. Only exact
// same-root replay in both random scenarios can demonstrate a better
// decision; a victory or a mere change cannot substitute for proof.
export function assessMoveQuality(games){
 const counts={improved:0,regressed:0,equal:0,unknown:0};
 const improvedSeeds=new Set(),improvedDecks=new Set();
 let missing=0;
 for(const g of games??[]){
  if(g.mode!=='pro')continue;
  if(!Array.isArray(g.quality)||g.quality.length!==g.changes){missing+=Math.max(1,g.changes||0);continue;}
  for(const q of g.quality){
   const direction=q?.status==='improved'?1:q?.status==='regressed'?-1:q?.status==='equal'?0:null;
   const valid=Array.isArray(q?.outcomes)&&q.outcomes.length===2&&direction!==null&&q.outcomes.every(x=>x?.direction===direction&&!x.error);
   const status=valid?q.status:'unknown';
   counts[status]++;
   if(status==='improved'){
    improvedSeeds.add(g.seed);
    if(digest(g.trialDeck)&&g.decks.includes(g.trialDeck))improvedDecks.add(g.trialDeck);
   }
  }
 }
 const failures=[];
 if(missing)failures.push('pro: incomplete move comparison');
 if(!counts.improved)failures.push('pro: no better moves demonstrated');
 if(counts.regressed)failures.push('pro: worse moves demonstrated');
 if(counts.unknown)failures.push('pro: unresolved changed moves');
 // Repeated evidence must span separate random seeds, not a duplicate
 // decision in the same game. Equal moves are reported but do not teach.
 if(improvedSeeds.size<2)failures.push('pro: improvement not reproduced');
 if(improvedDecks.size<2)failures.push('pro: improvement not reproduced across acting decks');
 return {adopt:!failures.length,failures,counts,missing,improvedSeeds:improvedSeeds.size,improvedDecks:improvedDecks.size};
}
function assessQuality(games,training,start){
 const safety=assessSafety(games,training,start),quality=assessMoveQuality(games);
 const failures=[...safety.failures,...quality.failures];
 return {...safety,stage:'quality',adopt:!failures.length,failures,quality};
}
// Per-rule safety check (stage 'rule-safety'): the partial-adoption
// judgement for ONE new rule of a bundle that failed as a whole
// (learning-rules.mjs, pro partialAdoption). The games are the same
// safety-check games, played with a variant of the candidate that
// carries only this new rule (plus the rules that are not new), so
// the structural validation and the aggregate floors — zero illegal
// actions, the p95 caps, timeout growth within the same slack — are
// exactly the bundle's. On top of those, the rule itself must have
// fired at least once in its variant games: a rule that never fired
// is unverified, not safe, and is dropped for this round (candidate
// generation re-derives it from the records whenever the evidence
// still supports it, so a dropped rule is deferred, not erased).
// The rule's own tallies — firings, changed decisions, timeouts on
// its firing decisions — ride along in the verdict either way, so
// timeout growth is traceable per rule, not only per bundle.
export function assessRule(games,training,start,key){
 const t=tallyQuickGames(games,training,start,SGAMES,'rule-safety');
 if(!t.modes)return {...t,rule:key,ruleStats:{fired:0,changed:0,firedTimeouts:0}};
 const {failures}=t;
 if(t.pairs.size!==SPAIRS||t.matchups.size<2||[...t.pairs.values()].some(pr=>pr.size!==2))failures.push('pro: unpaired');
 const s=t.stats;
 if(s.illegal>SF.maxIllegal||!s.times.length||p95(s.times)>SF.p95Ms||p95(s.total)>SF.withMenuP95Ms||s.timeouts>s.oldTimeouts+SF.timeoutSlack)failures.push('pro: safety or latency');
 const stats=s.ruleStats[key]||{fired:0,changed:0,firedTimeouts:0};
 if(stats.fired<1)failures.push('pro: rule never fired');
 const quality=assessMoveQuality(games);failures.push(...quality.failures);
 return {adopt:!failures.length,failures,modes:t.modes,stage:'rule-safety',rule:key,ruleStats:stats,quality};
}
