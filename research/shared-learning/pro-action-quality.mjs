// Research-only audit of actual candidate-vs-incumbent decisions in the
// existing tournament harness. This is not an additional approval route.
// The replay root exists only in local simulated-game memory; evidence
// contains action kinds, aggregate metrics, rule keys and a root digest.
// The legacy gate remains authoritative until a different gate is approved.
import {createHash} from 'node:crypto';
import {setImmediate as yieldToEventLoop} from 'node:timers/promises';
import {validateTrial} from '../../ui/human-exact-review.mjs';
export const QUALITY_VERSION='pro-same-board-quality-v1';
const statuses=['improved','regressed','equal','unknown'];
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fresh=()=>Object.fromEntries(statuses.map(k=>[k,0]));
// Every simulated branch uses the same artificial coin scenarios, not the
// original hidden RNG stream. The public continuation policy is shared
// with exact human-action review; no private-info route for Standard.
function directionalProof(o){
 if(!o||o.error||!Array.isArray(o.reasons))return false;
 if(o.direction===0)return o.reasons.includes('equal_measured_outcomes')&&!(o.changes?.length);
 if(![-1,1].includes(o.direction))return false;
 if(o.reasons.includes('terminal_outcome'))return true;
 return o.reasons.includes('consistent_metric_dominance')&&Array.isArray(o.changes)&&o.changes.length>0&&
  o.changes.every(c=>Number.isFinite(c.delta)&&Math.sign(c.delta)===o.direction);
}
function classify(outcomes){
 const d=outcomes?.[0]?.direction;
 return Array.isArray(outcomes)&&outcomes.length===2&&[-1,0,1].includes(d)&&
  outcomes.every(x=>directionalProof(x)&&x.direction===d)?
  d===1?'improved':d===-1?'regressed':'equal':'unknown';
}
export async function auditChangedActions(E,captures,expected,{maxSteps=36,compare=validateTrial}={}){
 const rows=[],started=performance.now();
 for(const c of captures){
  // The offline exact comparison can be CPU-heavy; don't starve lease I/O.
  await yieldToEventLoop();
  let outcomes=[],reason=null;
  try{
   const v=await compare(E,{beforeState:c.root,playerId:c.actor,liveCoins:true},{changed:true,before:c.before,after:c.after},{maxSteps});
   // Exact review outcomes carry only aggregate metric deltas and purpose
   // labels. Never serialize the trial's before/after action selections.
   outcomes=Array.isArray(v.outcomes)?v.outcomes.map(x=>x.error?{error:x.error}:{
    direction:x.direction,reasons:x.reasons??[],changes:x.changes??[],strategy:x.strategy??null}):[];
   if(!outcomes.length)reason='missing_exact_outcomes';
  }catch{reason='comparison_error';}
  const status=classify(outcomes);
  if(!reason&&status==='unknown')reason=outcomes.some(x=>x.error)?'incomplete_branch':'uncertain_or_tradeoff';
  rows.push({seq:c.seq,turn:c.root.turnNumber,actor:c.actor,from:c.before.type,to:c.after.type,
   rootDigest:sha(c.root),rules:[...new Set(c.rules?.length?c.rules:['joint'])].sort(),
   status,reason,outcomes});
 }
 return {version:QUALITY_VERSION,expected,rows,scenarios:[173,941],maxSteps,elapsedMs:performance.now()-started};
}
// Recompute from the new evidence (never trust stored aggregate claims).
// Old safety reports can still be re-judged by assess()/assessRule();
// missing quality evidence is explicitly UNMEASURED, never a false good.
export function assessLearnedQuality(games,{safety,rule=null}={}){
 const counts=fresh(),byRule={},failures=[];
 let expected=0,measured=0,unmeasured=0,auditElapsedMs=0;
 const reasons={};
 const bump=(key)=>reasons[key]=(reasons[key]||0)+1;
 for(const game of games||[]){
  const n=game.changes;
  if(!Number.isSafeInteger(n)||n<0){failures.push('invalid_change_count');continue;}
  expected+=n;
  const audit=game.actionQuality;
  if(!audit||audit.version!==QUALITY_VERSION){
   // A legacy game or disabled audit contains no proof of quality.
   unmeasured+=n;
   if(n)failures.push('quality_evidence_missing');
   continue;
  }
  if(Number.isFinite(audit.elapsedMs)&&audit.elapsedMs>=0)auditElapsedMs+=audit.elapsedMs;
  if(audit.expected!==n||!Array.isArray(audit.rows)||audit.rows.length!==n){
   unmeasured+=n;failures.push('quality_evidence_count_mismatch');continue;
  }
  const seqs=new Set();
  for(const r of audit.rows){
   if(!r||!Number.isSafeInteger(r.seq)||r.seq<1||r.seq>game.steps||seqs.has(r.seq)||
    r.actor!==game.seat||!Number.isSafeInteger(r.turn)||r.turn<1||
    typeof r.from!=='string'||typeof r.to!=='string'||!(/^[a-f0-9]{64}$/.test(r.rootDigest||''))||
    !Array.isArray(r.rules)||!r.rules.length||new Set(r.rules).size!==r.rules.length||r.rules.some(k=>typeof k!=='string')||
    !Array.isArray(r.outcomes)||r.status!==classify(r.outcomes)){
    unmeasured++;failures.push('invalid_quality_row');continue;
   }
   seqs.add(r.seq);
   measured++;
   counts[r.status]++;
   // These are overlapping credits: a move may have multiple individually
   // reproducing rules; the overall count is always one per played move.
   for(const key of r.rules){const bucket=byRule[key]??(byRule[key]=fresh());bucket[r.status]++;}
   if(r.reason)bump(r.reason);
   for(const o of r.outcomes){if(o.error)bump(o.error);for(const x of o.reasons||[])bump(x);}
  }
 }
 const relevant=rule===null?counts:byRule[rule]??fresh();
 if(!safety?.adopt)failures.push('existing_safety_gate_failed');
 if(relevant.improved<1)failures.push('no_verified_improvement');
 if(relevant.regressed>0)failures.push('verified_regression');
 // A panel may not conceal a verified regression under a different
 // attribution, and missing evidence is not a measured unknown.
 if(rule!==null&&counts.regressed>0)failures.push('variant_verified_regression');
 if(measured!==expected||unmeasured)failures.push('audit_incomplete');
 return {version:QUALITY_VERSION,mode:'proposal_only',wouldAdopt:failures.length===0,
  counts,expected,measured,unmeasured,auditElapsedMs,byRule,reasons,rule,failures:[...new Set(failures)],
  safetyPassed:!!safety?.adopt};
}
