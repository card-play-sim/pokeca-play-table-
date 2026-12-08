'use strict';
// Offline regression screening only. Never auto-promote or use future outcomes as policy input.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {compare}=require('./replay-standard-learning.cjs');
const key=x=>JSON.stringify(x);
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function evaluate(entries,baseline,candidate,replay=compare){
 const matches=new Set(),groups=new Map(),ids=new Set(),stats={};
 const fresh=()=>({matches:0,decisions:0,verified:0,improved:0,regressed:0,unchangedCorrect:0,unchangedWrong:0,unreviewed:0,illegal:0,missingReason:0,unlinked:0});
 const totals={tuning:fresh(),holdout:fresh()},cases=[];
 assert(Array.isArray(entries)&&entries.length,'nonempty manifest required');
 for(const {log,split,deckGroup} of entries){
  const d=log.learning;
  assert(d?.version===1&&d.status==='finished'&&Array.isArray(d.records)&&d.records.length,'finished nonempty learning export required');
  assert(['tuning','holdout'].includes(split),'explicit split required');
  assert(typeof d.matchId==='string'&&d.matchId&&!matches.has(d.matchId),'duplicate or missing match ID');
  matches.add(d.matchId);
  assert(typeof d.group==='string'&&d.group&&typeof deckGroup==='string'&&deckGroup,'explicit deck family and fingerprint required');
  for(const group of ['family:'+deckGroup,'fingerprint:'+d.group]){
   assert(!groups.has(group)||groups.get(group)===split,'deck group crosses tuning/holdout');
   groups.set(group,split);
  }
  for(const r of d.records){
   assert(r.matchId===d.matchId&&r.group===d.group&&typeof r.decisionId==='string'&&r.decisionId&&!ids.has(r.decisionId),'inconsistent or duplicate decision ID');
   ids.add(r.decisionId);
  }
  const a=replay(log,baseline),b=replay(log,candidate);
  assert(a.rows.length===d.records.length&&b.rows.length===d.records.length,'replay coverage mismatch');
  const s=stats[split+':'+deckGroup]??=(fresh()),t=totals[split];
  for(const x of [s,t]) x.matches++;
  for(let i=0;i<d.records.length;i++){
   const r=d.records[i],old=a.rows[i],next=b.rows[i];
   assert(old.decisionId===r.decisionId&&next.decisionId===r.decisionId,'replay order mismatch');
   const linked=r.outcome?.executionMatched===true;
   const verified=linked&&r.annotation?.status==='verified'&&r.features.legalActions.some(x=>key(x)===key(r.annotation.preferredAction));
   const category=!verified?'unreviewed':old.verifiedAgreement===true?(next.verifiedAgreement===true?'unchangedCorrect':'regressed'):(next.verifiedAgreement===true?'improved':'unchangedWrong');
   if(verified) assert(typeof old.verifiedAgreement==='boolean'&&typeof next.verifiedAgreement==='boolean','verified replay mismatch');
   for(const x of [s,t]){
    x.decisions++;x[category]++;if(verified)x.verified++;
    if(!next.legal)x.illegal++;if(!next.newReason)x.missingReason++;if(!linked)x.unlinked++;
   }
   if(category==='regressed'||category==='improved'||!next.legal||!next.newReason||!linked){
    cases.push({matchId:d.matchId,decisionId:r.decisionId,split,deckGroup,category,old:old.new,new:next.new,oldReason:old.newReason,newReason:next.newReason,annotationReason:verified?r.annotation.reason:null,legal:next.legal,linked});
   }
  }
 }
 const blockers=[];
 for(const [split,t] of Object.entries(totals)){
  if(!t.matches||!t.verified)blockers.push(split+':insufficient verified data');
  for(const k of ['regressed','illegal','missingReason','unlinked'])if(t[k])blockers.push(split+':'+k);
 }
 if(!totals.holdout.improved)blockers.push('holdout:no verified improvement');
 return {baselineSha256:hash(baseline),candidateSha256:hash(candidate),totals,byDeck:stats,cases,blockers,
  screeningPassed:blockers.length===0,adoptionApproved:false,requiredNext:'independent full-engine alternatives and match validation'};
}
if(require.main===module){
 const [, ,manifestPath,oldPath,newPath]=process.argv;
 if(manifestPath==='--self-test'){
  const act={type:'attack'},end={type:'end_turn'};
  function entry(id,split,deckGroup,preferred=act){
   return {split,deckGroup,log:{learning:{version:1,status:'finished',matchId:id,group:deckGroup,records:[{matchId:id,group:deckGroup,decisionId:id+':1',features:{legalActions:[act,end]},outcome:{executionMatched:true},annotation:{status:'verified',preferredAction:preferred,reason:'fixture'}}]}}};
  }
  const replay=(log,bundle)=>({rows:log.learning.records.map(r=>({decisionId:r.decisionId,new:bundle==='old'?end:act,newReason:'fixture',legal:true,verifiedAgreement:key(bundle==='old'?end:act)===key(r.annotation.preferredAction)}))});
  const entries=[entry('1','tuning','a'),entry('2','holdout','b')];
  const ok=evaluate(entries,'old','new',replay);
  assert.equal(ok.totals.holdout.improved,1);assert.equal(ok.screeningPassed,true);assert.equal(ok.adoptionApproved,false);
  const bad=evaluate([entries[0],entry('2','holdout','b',end)],'old','new',replay);
  assert.equal(bad.totals.holdout.regressed,1);assert.equal(bad.screeningPassed,false);
  assert.throws(()=>evaluate([entries[0],entry('2','holdout','a')],'old','new',replay),/crosses/);
  assert.throws(()=>evaluate([entries[0],entries[0]],'old','new',replay),/duplicate/);
  entries[1].log.learning.records[0].annotation.status='unreviewed';
  assert.equal(evaluate(entries,'old','new',replay).screeningPassed,false);
  console.log('STANDARD_LEARNING_BATCH_PASS');
 }else{
  assert(manifestPath&&oldPath&&newPath,'Usage: node scripts/screen-standard-learning.cjs manifest.json baseline.bundle.js candidate.bundle.js');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const entries=manifest.map(({path,split,deckGroup})=>({split,deckGroup,log:JSON.parse(fs.readFileSync(path,'utf8'))}));
  const result=evaluate(entries,fs.readFileSync(oldPath,'utf8'),fs.readFileSync(newPath,'utf8'));
  console.log(JSON.stringify(result,null,2));if(!result.screeningPassed)process.exitCode=1;
 }
}
module.exports={evaluate};
