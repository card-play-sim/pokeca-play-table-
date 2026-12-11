'use strict';
// Independent check of the exact v259 public attack preview against already
// completed match actions. No full matches, no policy edits, no labels of
// optimality. Bench disappearance is distinct from a proven knockout.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
let code=instrumentBundle(bundle);
const anchor='function chooseTeacherProCandidate(';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=> "globalThis.__counterAudit=()=>({runtime:require('./pokeca_reference_effect_runtime'),afterDamage});\n"+anchor);
const ctx={window:{},performance,setTimeout};
vm.runInNewContext(code,ctx);
const {runtime:rt,afterDamage}=ctx.__counterAudit();
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...(p.bench||[])].filter(Boolean);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function safe(g,actor){
 assert(g&&!Object.hasOwn(g,'referenceRngState'));
 assert(g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
}
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();
assert.equal(files.length,12);
const result={schema:'command10-bench-threat-audit-v1',sourceRun:48894043818,bundleSha256:sha,matches:12,adoptionApproved:false,counts:{decisions:0,chosenAttacks:0,exactAttackPreviews:0,allocationAttackOpportunities:0,allocationOmittedFromFutureMenu:0,chosenCounterAllocationAttacks:0,exactChosenAllocationAttacks:0,benchCounterDifference:0,benchRemovedDifference:0,actualMultiFieldRemoval:0,projectedPrizeMismatch:0,unresolvedPrizeOrPromotion:0,visibleSelfKoAbilityBoards:0,visibleCounterControlAbilityBoards:0},mechanics:{},cases:[]};
function allocation(a){return a?.selections?.allocation&&typeof a.selections.allocation==='object'?a.selections.allocation:null;}
function chosenAttackHit(g,actor,a){return rt.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});}
function summarize(c){return c?{id:id(c),damage:c.damage||0,hp:c.hp,prizeCount:c.prizeCount??1}:null;}
for(const f of files){
 const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
 assert(match.finished&&!match.failure);
 for(const row of match.log){
  result.counts.decisions++;
  const g=row.observation,actor=row.actor,menu=row.candidates;
  safe(g,actor);assert(menu.some(a=>same(a,row.action)));
  if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||g.phase!=='main')continue;
  const enemy=g.players.find(p=>p.id!==actor),own=g.players.find(p=>p.id===actor);
  if(!enemy.active||!own.active)continue;
  const enemyAbilities=field(enemy).flatMap(c=>(rt.record(c)?.abilities||[]).map(a=>a.plan||{}));
  if(enemyAbilities.some(p=>p.selfKnockout===true&&(p.commands||[]).includes('PLACE_DAMAGE_COUNTERS')))result.counts.visibleSelfKoAbilityBoards++;
  if(enemyAbilities.some(p=>(p.commands||[]).includes('MOVE_DAMAGE_COUNTERS')))result.counts.visibleCounterControlAbilityBoards++;
  const allocActions=menu.filter(a=>a.type==='attack_turn'&&allocation(a));
  if(allocActions.length){
   result.counts.allocationAttackOpportunities++;
   const projectedMenu=rt.previewAIOptions(g,actor,{attacks:12,preparations:0,publicEnergyMove:true}).moves;
   if(!projectedMenu.some(a=>allocation(a)&&allocActions.some(b=>same(a,b))))result.counts.allocationOmittedFromFutureMenu++;
  }
  if(row.action.type!=='attack_turn')continue;
  result.counts.chosenAttacks++;
  const hit=chosenAttackHit(g,actor,row.action);
  if(hit.exact)result.counts.exactAttackPreviews++;
  const alloc=allocation(row.action);
  if(!alloc)continue;
  result.counts.chosenCounterAllocationAttacks++;
  if(!hit.exact||!Number.isFinite(hit.damage))continue;
  result.counts.exactChosenAllocationAttacks++;
  const mechanic=hit.strategicMechanic||'unknown';result.mechanics[mechanic]=(result.mechanics[mechanic]||0)+1;
  const after=row.after;if(!after?.players)continue;
  safe(after,actor);
  const actualEnemy=after.players.find(p=>p.id!==actor),actualOwn=after.players.find(p=>p.id===actor);
  const promotion=hit.damage>=Math.max(0,enemy.active.hp-(enemy.active.damage||0))?enemy.bench.find(c=>id(c)===id(actualEnemy.active))||null:null;
  const projected=afterDamage(g,actor,hit,promotion);
  const projEnemy=projected.players.find(p=>p.id!==actor),projOwn=projected.players.find(p=>p.id===actor);
  const actualMap=new Map(field(actualEnemy).map(c=>[id(c),c])),projectedMap=new Map(field(projEnemy).map(c=>[id(c),c]));
  const differences=enemy.bench.filter(c=>Object.hasOwn(alloc,id(c))&&Number(alloc[id(c)])>0).map(c=>{
   const a=actualMap.get(id(c)),p=projectedMap.get(id(c));
   return {before:summarize(c),allocatedCounters:Number(alloc[id(c)]),actual:summarize(a),projected:summarize(p),actualAbsent:!a,projectedAbsent:!p,
    damageMismatch:!!a&&!!p&&(a.damage||0)!==(p.damage||0),presenceMismatch:!!a!==!!p};
  });
  const unresolved=!!after.pendingReferenceChoice||!!after.pendingPrizeSelection;
  if(unresolved)result.counts.unresolvedPrizeOrPromotion++;
  const removed=field(enemy).filter(c=>!actualMap.has(id(c))).length;
  if(removed>=2)result.counts.actualMultiFieldRemoval++;
  if(differences.some(x=>x.damageMismatch))result.counts.benchCounterDifference++;
  if(differences.some(x=>x.presenceMismatch))result.counts.benchRemovedDifference++;
  const prizeMismatch=!unresolved&&actualOwn.prizes!==projOwn.prizes;
  if(prizeMismatch)result.counts.projectedPrizeMismatch++;
  result.cases.push({source:{file:path.basename(f),seed:match.seed,step:row.step,actor,turn:g.turnNumber,policy:row.policy},mechanic,action:row.action,hit,benchDifferences:differences,actualFieldRemoval:removed,unresolved,projectedRemainingPrizes:projOwn.prizes,actualRemainingPrizes:actualOwn.prizes,prizeMismatch,observation:g,legalActions:menu,qualification:'selected legal action and actual saved result; absence alone does not prove knockout; reactions and pending choices can affect comparison'});
 }
}
fs.mkdirSync('artifacts/command10-bench-threat',{recursive:true});
fs.writeFileSync('artifacts/command10-bench-threat/summary.json',JSON.stringify(result));
console.log(JSON.stringify({...result,cases:result.cases.length}));
