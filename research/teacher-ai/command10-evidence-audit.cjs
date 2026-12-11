'use strict';
// Audit existing tournament receipts only. No policy writes, new matches,
// hidden-state reconstruction, or learning labels. Canonical public previews
// are used to separate a fielded lock card from a payable legal attack route.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const root=process.argv[2];assert(root,'receipt directory required');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e','v259 source mismatch');
const anchor='function chooseTeacherProCandidate(';
let code=instrumentBundle(bundle);
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=> "globalThis.__command10EvidenceRuntime=()=>require('./pokeca_reference_effect_runtime');\n"+anchor);
const ctx={window:{},performance,setTimeout};
vm.runInNewContext(code,ctx);
const rt=ctx.__command10EvidenceRuntime();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=c=>c?.id||c?.cardId;
const roster=p=>[p.active,...p.bench].filter(c=>c&&(c.damage||0)<c.hp);
function safe(g,actor){
 assert(!Object.hasOwn(g,'referenceRngState'),'private RNG');
 assert(g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)),'private card or deck profile');
}
function hasLock(card){return !!rt.record(card)?.attacks?.some(a=>a.plan?.mechanic==='ITEM_LOCK');}
function peek(g,actor,action){
 const h=rt.previewAIAttack(g,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
 return {action,mechanic:h.strategicMechanic??null,damage:Number.isFinite(h.damage)?h.damage:null,exact:h.exact===true,win:h.win===true};
}
function list(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?list(path.join(dir,x.name)):[path.join(dir,x.name)]);}
const files=list(root).filter(x=>x.endsWith('.json.gz')).sort();
assert.equal(files.length,12,'expected previous 12 G matches');
const result={schema:'command10-purpose-coverage-v1',sourceRun:48894043818,bundleSha256:sha,matches:files.length,adoptionApproved:false,byPolicy:{},cases:[]};
const empty=()=>({decisions:0,mainDecisions:0,lockInField:0,lockOnBench:0,lockDirectExact:0,lockRetreatExact:0,lockAvailableEither:0,lockAvailableButOtherAttackChosen:0,lockDirectSelected:0,lockRouteFirstStepSelected:0,lockPreviewUnknown:0,retreatPreviewUnavailable:0,canonicalExactWin:0,purposeReceipts:0,purposeWithLockCompared:0,treeAccepted:0,treeEvaluationEvidence:0,underItemLock:0,underLockDevelopmentChoices:0,underLockDevelopmentChosen:0,underLockAttackChosen:0,unknownOrIncomplete:0});
const add=(s,k)=>s[k]++;
for(const file of files){
 const match=JSON.parse(gunzipSync(fs.readFileSync(file)));
 assert(match.finished&&!match.failure,'incomplete source match');
 for(const row of match.log){
  const g=row.observation,actor=row.actor,menu=row.candidates,policy=row.policy;
  assert(['G','v259'].includes(policy),'unexpected policy label');
  assert(Array.isArray(menu)&&menu.some(a=>same(a,row.action)),'selected action outside saved menu');
  safe(g,actor);
  const s=result.byPolicy[policy]??=empty();
  add(s,'decisions');
  const receipts=row.evaluated||[];
  const purpose=receipts.filter(r=>['purpose_attack_comparison','purpose_exact_win'].includes(r.reason));
  if(purpose.length)add(s,'purposeReceipts');
  if(purpose.some(r=>r.compared?.some(x=>x.disruption)))add(s,'purposeWithLockCompared');
  if(row.receipt?.reason==='teacher_tree')add(s,'treeAccepted');
  if(row.candidateEvaluations?.some(x=>Number.isFinite(x.score)))add(s,'treeEvaluationEvidence');
  if(!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||g.phase!=='main')continue;
  add(s,'mainDecisions');
  const own=g.players.find(p=>p.id===actor);
  if(!own?.active)continue;
  const locked=(g.referenceItemLock||[]).some(x=>x.playerId===actor&&x.turnNumber===g.turnNumber);
  if(locked){
   add(s,'underItemLock');
   const develop=new Set(['attach_energy','evolve','bench_basic','use_ability','play_supporter']);
   if(menu.some(a=>develop.has(a.type)))add(s,'underLockDevelopmentChoices');
   if(develop.has(row.action.type))add(s,'underLockDevelopmentChosen');
   if(row.action.type==='attack_turn')add(s,'underLockAttackChosen');
  }
  const lockCards=roster(own).filter(hasLock);
  if(!lockCards.length)continue;
  add(s,'lockInField');
  const benchLock=own.bench.filter(c=>lockCards.includes(c));
  if(benchLock.length)add(s,'lockOnBench');
  const direct=menu.filter(a=>a.type==='attack_turn').map(a=>peek(g,actor,a));
  if(direct.some(r=>r.win&&r.exact))add(s,'canonicalExactWin');
  const directLock=direct.filter(r=>r.mechanic==='ITEM_LOCK'&&r.exact);
  if(directLock.length)add(s,'lockDirectExact');
  if(direct.some(r=>r.mechanic==='ITEM_LOCK'&&!r.exact)||direct.some(r=>r.mechanic===null&&hasLock(own.active)))add(s,'lockPreviewUnknown');
  const routes=[];
  for(const a of menu.filter(a=>a.type==='retreat'&&benchLock.some(c=>id(c)===a.benchInstanceId))){
   const next=rt.previewAITransition(g,actor,a,{tactical:true});
   if(!next){add(s,'retreatPreviewUnavailable');continue;}
   safe(next,actor);
   const moves=rt.previewAIOptions(next,actor,{attacks:12,preparations:0,publicEnergyMove:true}).moves;
   for(const m of moves){
    const h=peek(next,actor,m);
    if(h.mechanic==='ITEM_LOCK'&&h.exact)routes.push({first:a,attack:h});
   }
  }
  if(routes.length)add(s,'lockRetreatExact');
  const available=directLock.length||routes.length;
  if(available)add(s,'lockAvailableEither');
  const chosenDirect=directLock.some(r=>same(r.action,row.action)),chosenRoute=routes.some(r=>same(r.first,row.action));
  if(chosenDirect)add(s,'lockDirectSelected');
  if(chosenRoute)add(s,'lockRouteFirstStepSelected');
  if(available&&row.action.type==='attack_turn'&&!chosenDirect)add(s,'lockAvailableButOtherAttackChosen');
  // Retain exact public root and menu for actionable independent regression,
  // not a judgment that the lock choice is strategically optimal.
  if(available&&(row.action.type==='attack_turn'||row.action.type==='retreat'||row.action.type==='end_turn')){
   result.cases.push({source:{file:path.basename(file),seed:match.seed,step:row.step,policy,actor,turn:g.turnNumber},observation:g,legalActions:menu,chosen:row.action,direct,retreatLockRoutes:routes,actualReceipt:row.receipt,purposeCompared:purpose.length>0,qualification:'public legal/previewed opportunity; not a verified better move or exact user-match replay'});
  }
 }
}
fs.mkdirSync('artifacts/command10-evidence',{recursive:true});
fs.writeFileSync('artifacts/command10-evidence/lock-opportunities.json',JSON.stringify(result));
console.log(JSON.stringify({...result,cases:result.cases.length}));
