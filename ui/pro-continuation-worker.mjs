// Finished device archives only. DB preparation and local human review are
// separate jobs. Neither local root nor report is ever serialized for upload.
import {summarize,readLocalArchive,humanResearchSteps} from './learning-client.mjs';
import {reviewPosition,makeTrialEvidence,makePurposeModel,trialChoice,validateTrial} from './human-exact-review.mjs';
globalThis.window=globalThis;
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',s)),x=>x.toString(16).padStart(2,'0')).join('');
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
  if(record.engineVersion!==expected)missing='engine_version_mismatch';
  else if(!record.humanResearch)missing='legacy_missing_exact_root';
  else for(const step of humanResearchSteps(record.humanResearch)){
   total++;
   const at=positions.findIndex(p=>p.seq===step.sequence),old=positions[at];
   if(old?.complete)continue;
   if(processed>=1){complete=false;continue;}
   const E=globalThis.Pokeca,p=await reviewPosition(E,{...step,liveCoins:true},{maxSteps:36,maxAlternatives:2,previous:old?.progress??null});
   let trial=null;
   if(model&&p.complete){const q=E.getAIPolicyOptions(step.beforeState,step.playerId),base=E.chooseStrategicCandidate(q,false);trial=await validateTrial(E,{...step,liveCoins:true},trialChoice(E,q,base,{strategy:E.getStrategicDecisionReceipt(base)},model,pairs),{maxSteps:36});}
   if(!p.complete)complete=false;
   const {rows,...summary}=p;
   // Purpose candidates stay shadow-only until independent Pro validation.
   // Use the teacher's public stage here (not private simulation); the
   // real teacher/private decision path is measured by the offline trial.
   let purposeTrial=null;
   if(p.complete&&purposeModel.rules.length){
    const q=E.getAIPolicyOptions(step.beforeState,step.playerId);
    let receipt={};const start=performance.now(),expired=()=>performance.now()-start>300;
    const base=E.chooseTeacherProCandidate(q,{expired,onProgress:(_a,r)=>{receipt=r;}});
    if(!expired()&&q.legalActions.includes(base)){
     const v=await validateTrial(E,{...step,liveCoins:true},trialChoice(E,q,base,receipt,purposeModel),{maxSteps:36});
     purposeTrial={changed:v.changed,status:v.status,reason:v.reason};
    }
   }
   const row={...summary,trial:trial?{changed:trial.changed,status:trial.status,reason:trial.reason,outcomes:trial.outcomes}:null,purposeTrial};
   if(at<0)positions.push(row);else positions[at]=row;processed++;
  }
  const localReview={version:2,revision:(data.revision??0)+1,matchId:id,finishedAt:record.finishedAt??0,engineVersion:record.engineVersion,aiVersion:record.aiVersion,total,missing,positions,model,pairs,purposeModel,complete};
  self.postMessage({localReview});
 }catch{self.postMessage(null);}
};
