// Finished device archives only. DB preparation and local human review are
// separate jobs. Neither local root nor report is ever serialized for upload.
import {summarize,readLocalArchive,humanResearchSteps} from './learning-client.mjs';
import {reviewPosition,makeTrialEvidence,makePurposeModel,trialChoice,validateTrial,reviewHistoricalTrial} from './human-exact-review.mjs';
import {STRATEGIC_LEARNING_VERSION,purposeRuleKey} from './learning-policy-runtime.mjs';
globalThis.window=globalThis;
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',s)),x=>x.toString(16).padStart(2,'0')).join('');
// Fingerprint only the deck composition, never retain card identities in the
// policy. This stays local; the server payload is independently allowlisted.
async function deckKeys(initial){
 const decks=(initial?.players??[]).map(p=>{
  const field=[p.active,...(p.bench??[])].filter(Boolean);
  const cards=[...(p.deck??[]),...(p.hand??[]),...(p.prizeCards??[]),...(p.discard??[]),...field,
   ...field.flatMap(c=>[...(c.energyCards??[]),...(c.evolutionCards??[]),...(c.toolCards??[])])];
  return cards.map(c=>String(c.referenceOfficialCardId??c.validationReference?.officialCardId??c.name)).sort();
 });
 if(decks.length!==2||decks.some(d=>d.length!==60))return null;
 return Promise.all(decks.map(d=>sha(new TextEncoder().encode(JSON.stringify(d)))));
}
function planTrial(prior,current){
 if(!current)return null;
 const training=prior.filter(r=>Array.isArray(r.deckKeys)&&r.deckKeys.length===2&&!r.deckKeys.includes(current)&&r.aiReviewVersion===1&&r.strategyVersion===STRATEGIC_LEARNING_VERSION&&!r.missing);
 const rules=makePurposeModel(training).rules;
 const candidates=rules.map(({support,...rule})=>{
  const key=purposeRuleKey(rule);
  const outcomes=prior.filter(r=>r.purposeValidation?.rule&&purposeRuleKey(r.purposeValidation.rule)===key);
  // Freeze the original training set after the first independent trial.
  const first=outcomes.slice().sort((a,b)=>a.finishedAt-b.finishedAt)[0];
  const trainingDecks=first?.purposeValidation.trainingDecks??[...new Set(training.filter(r=>makePurposeModel([r]).rules.some(x=>purposeRuleKey(x)===key)).flatMap(r=>r.deckKeys))].sort();
  return {rule,trainingDecks,tested:outcomes.length,positive:outcomes.filter(r=>r.purposeValidation?.improved>0).length,rejected:outcomes.some(r=>{const t=r.purposeValidation;return t.regressed||t.equal||t.unknown||t.illegal;})};
 }).filter(r=>r.trainingDecks.length&&!r.trainingDecks.includes(current)&&!r.rejected);
 candidates.sort((a,b)=>Number(b.positive===1)-Number(a.positive===1)||a.tested-b.tested||purposeRuleKey(a.rule).localeCompare(purposeRuleKey(b.rule)));
 return candidates[0]??null;
}
const resultCounts=(positions,plan,complete)=>{
 if(!plan)return null;
 const t={rule:plan.rule,trainingDecks:plan.trainingDecks,complete,changed:0,fullGood:0,relativeGood:0,improved:0,regressed:0,unknown:0,equal:0,illegal:0,unmatched:0};
 for(const p of positions){const v=p.actualPurposeTrial;if(!v?.complete)continue;if(v.changed)t.changed++;
  if(v.status==='fullGood'||v.status==='relativeGood'){t[v.status]++;t.improved++;}else if(Object.hasOwn(t,v.status))t[v.status]++;
 }
 return t;
};
self.onmessage=async ({data})=>{
 try{
  const record=await readLocalArchive(data.blob);
  const id=await sha(new TextEncoder().encode('learning:'+record.matchId+':'+record.engineVersion));
  if(data.id!==id)throw Error('archive mismatch');
  const url='./engine.bundle.js?build='+data.build;
  const digest=await sha(await (await fetch(url)).arrayBuffer());
  let expected=digest;
  if(record.aiVersion.startsWith('pro:')){const worker=await sha(await (await fetch('./teacher-pro-worker.js?build='+data.build)).arrayBuffer());expected=await sha(new TextEncoder().encode('pro-cycle-v1:'+digest+':'+worker));}
  await import(url);
  if(data.mode==='prepare'){
   self.postMessage({payload:await summarize(record,record.engineVersion===expected?globalThis.Pokeca:null)});return;
  }
  const previous=data.previous?.version===2?data.previous:null;
  const positions=previous?.positions?.slice()??[];let total=0,missing=record.humanResearch?.missing??null,complete=true,processed=0;
  const compat={regulation:record.regulation,engineVersion:record.engineVersion,basePolicy:await sha(new TextEncoder().encode('pro:'+record.engineVersion))};
  const evidence=previous?{model:previous.model,pairs:previous.pairs??[]}:makeTrialEvidence(data.prior||[],compat);
  const {model,pairs}=evidence;
  const purposeModel=previous?.purposeModel??makePurposeModel(data.prior||[]);
  const keys=await deckKeys(record.humanResearch?.initial),dKey=keys?.[record.humanResearch?.initial?.players?.findIndex(p=>p.id==='ai')]??null;
  const hasAI=record.aiVersion.startsWith('pro:')&&record.decisions?.length>0,hasReceipts=hasAI&&record.decisions.some(d=>d.policyReceipt);
  const plan=previous&&Object.hasOwn(previous,'trialPlan')?previous.trialPlan:(hasReceipts&&!record.partial&&!record.humanResearch?.missing?planTrial(data.prior||[],dKey):null);
  // Do not count an incomplete or oversized archive as independent evidence.
  const eligibleAI=step=>step.playerId==='ai'&&!step.beforeState.pendingPrizeSelection&&!step.beforeState.pendingReferenceChoice&&
   !['draw','take_prizes','resolve_reference_choice','concede'].includes(step.action?.type);
  if(record.engineVersion!==expected)missing='engine_version_mismatch';
  else if(!record.humanResearch)missing='legacy_missing_exact_root';
  else {
   // Evenly sample ordinary AI decisions across the entire match so
   // early setup cannot crowd out attack and end-game decisions. Pending
   // effects are excluded below; the selected sequence IDs are deterministic.
   const seqs=record.humanResearch.steps.filter(s=>s.playerId==='ai'&&s.legality==='LEGAL'&&
    !['draw','take_prizes','resolve_reference_choice','concede'].includes(s.action?.type)).map(s=>s.sequence);
   const chosenSeqs=new Set(Array.from({length:Math.min(32,seqs.length)},(_,i)=>seqs[Math.floor(i*seqs.length/Math.min(32,seqs.length))]));
   for(const step of humanResearchSteps(record.humanResearch,hasAI)){
   if(step.playerId==='ai'&&(!eligibleAI(step)||!chosenSeqs.has(step.sequence)))continue;
   total++;
   const at=positions.findIndex(p=>p.seq===step.sequence),old=positions[at];
   if(old?.complete)continue;
   if(processed>=1){complete=false;continue;}
   const E=globalThis.Pokeca,p=old?.baseComplete?old:await reviewPosition(E,{...step,liveCoins:true},{maxSteps:36,maxAlternatives:2,previous:old?.progress??null});
   let trial=null;
   if(model&&p.complete&&step.playerId==='you'){const q=E.getAIPolicyOptions(step.beforeState,step.playerId),base=E.chooseStrategicCandidate(q,false);trial=await validateTrial(E,{...step,liveCoins:true},trialChoice(E,q,base,{strategy:E.getStrategicDecisionReceipt(base)},model,pairs),{maxSteps:36});}
   if(!p.complete)complete=false;
   const {rows,...summary}=p;
   // Purpose candidates stay shadow-only until independent Pro validation.
   // Use the teacher's public stage here (not private simulation); the
   // real teacher/private decision path is measured by the offline trial.
   let purposeTrial=null;
   if(p.complete&&purposeModel.rules.length&&step.playerId==='you'){
    const q=E.getAIPolicyOptions(step.beforeState,step.playerId);
    let receipt={};const start=performance.now(),expired=()=>performance.now()-start>300;
    const base=E.chooseTeacherProCandidate(q,{expired,onProgress:(_a,r)=>{receipt=r;}});
    if(!expired()&&q.legalActions.includes(base)){
     const v=await validateTrial(E,{...step,liveCoins:true},trialChoice(E,q,base,receipt,purposeModel),{maxSteps:36});
     purposeTrial={changed:v.changed,status:v.status,reason:v.reason};
    }
   }
   let actualPurposeTrial=old?.actualPurposeTrial??null;
   const baseComplete=!!(old?.baseComplete||p.complete);
   if(baseComplete&&plan&&step.playerId==='ai'&&!actualPurposeTrial?.complete)
    actualPurposeTrial=await reviewHistoricalTrial(E,step,record.decisions,{schema:'device-purpose-v1',rules:[plan.rule]},actualPurposeTrial);
   const positionComplete=baseComplete&&(!plan||step.playerId!=='ai'||actualPurposeTrial?.complete);
   if(!positionComplete)complete=false;
   const row={...summary,actor:step.playerId,baseComplete,complete:positionComplete,actualPurposeTrial,trial:trial?{changed:trial.changed,status:trial.status,reason:trial.reason,outcomes:trial.outcomes}:null,purposeTrial};
   if(at<0)positions.push(row);else positions[at]=row;processed++;
  }}
  const localReview={version:2,revision:(data.revision??0)+1,matchId:id,finishedAt:record.finishedAt??0,engineVersion:record.engineVersion,aiVersion:record.aiVersion,total,missing,positions,model,pairs,purposeModel,complete,aiReviewVersion:1,strategyVersion:STRATEGIC_LEARNING_VERSION,deckKey:dKey,deckKeys:keys,trialPlan:plan,purposeValidation:resultCounts(positions,plan,complete&&!missing&&!record.partial)};
  self.postMessage({localReview});
 }catch{self.postMessage(null);}
};
