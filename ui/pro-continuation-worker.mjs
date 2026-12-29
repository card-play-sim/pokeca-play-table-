// Finished device archives only. Shared payload remains the old allowlist.
import {summarize,readLocalArchive,humanResearchSteps} from './learning-client.mjs';
import {reviewPosition,makeTrialModel,trialChoice,validateTrial} from './human-exact-review.mjs';
globalThis.window=globalThis;
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',s)),x=>x.toString(16).padStart(2,'0')).join('');
self.onmessage=async ({data})=>{
 try{
  const record=await readLocalArchive(data.blob);
  const url='./engine.bundle.js?build='+data.build;
  const digest=await sha(await (await fetch(url)).arrayBuffer());
  let expected=digest;
  if(record.aiVersion.startsWith('pro:')){const worker=await sha(await (await fetch('./teacher-pro-worker.js?build='+data.build)).arrayBuffer());expected=await sha(new TextEncoder().encode('pro-cycle-v1:'+digest+':'+worker));}
  await import(url);
  const previous=data.previous;
  const positions=previous?.positions?.slice()??[];let total=0,missing=record.humanResearch?.missing??null,complete=true,processed=0;
  const compat={regulation:record.regulation,engineVersion:record.engineVersion,basePolicy:await sha(new TextEncoder().encode('pro:'+record.engineVersion))};
  // Pin the previous-match trial model across restart. Never install it in
  // the live runtime. Only independent earlier completed records vote.
  const model=previous?previous.model:makeTrialModel(data.prior||[],compat);
  if(record.engineVersion!==expected)missing='engine_version_mismatch';
  else if(!record.humanResearch)missing='legacy_missing_exact_root';
  else for(const step of humanResearchSteps(record.humanResearch)){
   total++;
   const at=positions.findIndex(p=>p.seq===step.sequence),old=positions[at];
   if(old&&old.done)continue;
   if(processed>=2){complete=false;continue;}
   const E=globalThis.Pokeca,p=await reviewPosition(E,{...step,liveCoins:true},{maxSteps:24,maxAlternatives:2,previous:old?.progress??null});
   let trial=null;
   if(model&&p.complete){const q=E.getAIPolicyOptions(step.beforeState,step.playerId),base=E.chooseTacticalCandidate(q);trial=await validateTrial(E,{...step,liveCoins:true},trialChoice(E,q,base,E.getStrategicDecisionReceipt(base),model));}
   const done=p.complete!==false;
   if(!done)complete=false;
   const row={seq:p.seq,done,progress:done?null:{nextOffset:p.nextOffset,rows:p.rows},status:p.status,reason:p.reason,compared:p.compared??0,legalCount:p.legalCount??0,selected:p.selected??step.action,baseline:p.baseline??null,legal:p.legal??[],plannedCommands:step.plannedEffectCommands||[],actualEffects:step.effectCommands||[],featurePair:p.featurePair??null,judgments:p.judgments??[],trial,
    evidence:(p.rows||[]).map(r=>({seed:r.seed,error:r.error,chosen:r.chosen,alternative:r.alternative,evaluation:r.evaluation}))};
   if(at<0)positions.push(row);else positions[at]=row;processed++;
   if(JSON.stringify(positions).length>220000){if(at<0)positions.pop();else positions[at]=old;missing='local_review_capacity';complete=true;break;}
  }
  const localReview={version:1,revision:(previous?.revision??0)+1,matchId:record.matchId,finishedAt:record.finishedAt??0,engineVersion:record.engineVersion,aiVersion:record.aiVersion,total,missing,positions,model,complete};
  self.postMessage({payload:complete?await summarize(record,record.engineVersion===expected?globalThis.Pokeca:null):data.payload,localReview});
 }catch{self.postMessage(null);}
};
