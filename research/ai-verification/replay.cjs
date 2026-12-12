'use strict';
const assert=require('node:assert/strict');
const {parseArgs,isDeepStrictEqual}=require('node:util');
const {loadPolicy,actor,trustedEngineSha}=require('./policy.cjs');
const {random}=require('./match.cjs');
const {auditHistoricalIdentifiers,privacyAudit}=require('./audit.cjs');
const fixture=require('./fixtures/v259-knockout-privacy.json');
const key=JSON.stringify;
const identity=leak=>leak.recipient+':'+leak.turn+':'+leak.path;

function publicKnockouts(observation){
 return observation.history.filter(e=>e.type==='knockout').map(({turnNumber,details})=>{
  const {prizeCardId,prizeCardIds,...facts}=details;
  return {turnNumber,facts};
 });
}
function structuralExposure(observation,who){
 const failures=[];
 if(Object.hasOwn(observation,'referenceRngState'))failures.push('referenceRngState');
 for(const p of observation.players){
  for(const name of ['deck','prizeCards',...(p.id===who?[]:['hand','strategyDeckProfile'])]){
   const value=p[name];
   if(Array.isArray(value)?value.length:value!=null)failures.push('players.'+p.id+'.'+name);
  }
 }
 return failures;
}

async function replay({engine,project,policies=[],dataset=fixture}){
 assert.equal(dataset.engineSha256,trustedEngineSha);
 const result={expected:0,reproduced:0,exposures:[],publicEventDifferences:[],structuralExposure:[],invariance:{
  variants:0,observationFailures:[],menuFailures:[],decisionFailures:[]
 }};
 for(const item of dataset.games){
  const {spec}=item;
  const expected=new Set(item.expectedExposures);
  const allReproduced=new Set(),observed=new Set();
  result.expected+=expected.size;
  let sampleAttempted=false;
  const rng=random(spec.seed);
  const decks=spec.pair.map(i=>dataset.decks[i]);
  const made=engine.createReferenceValidationMatch({decks},{rng:()=>rng(),firstPlayer:spec.firstPlayer,firstDeck:0});
  assert(made.ok,'Cannot reconstruct recorded game '+spec.i);
  let game=made.game;
  const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
  assert(port.loadGame(game).ok);
  for(const [step,{actor:who,action}] of item.actions.entries()){
   assert.equal(actor(game),who,'Recorded actor differs at '+spec.i+':'+step);
   const dispatch=await engine.chooseAndDispatch(port,who,raw=>{
    const baseline=auditHistoricalIdentifiers(raw.observation,who);
    for(const leak of baseline)allReproduced.add(identity(leak));
    const candidate=project?project(game,who,raw):raw;
    for(const path of structuralExposure(candidate.observation,who)){
     if(!observed.has(path))result.structuralExposure.push({match:spec.i,step,path});
     observed.add(path);
    }
    if(baseline.length&&!isDeepStrictEqual(structuredClone(publicKnockouts(candidate.observation)),structuredClone(publicKnockouts(raw.observation)))){
     result.publicEventDifferences.push({match:spec.i,step,viewer:who});
    }
    for(const leak of auditHistoricalIdentifiers(candidate.observation,who)){
     const id=identity(leak);
     if(!observed.has(id))result.exposures.push({match:spec.i,step,viewer:who,...leak});
     observed.add(id);
    }
    if(policies.length&&!sampleAttempted&&baseline.length&&!structuralExposure(candidate.observation,who).length){
     const inspectEngine=project?{getAIPolicyOptions:project}:engine;
     const variants=privacyAudit(game,who,inspectEngine,policies,spec.seed^step);
     sampleAttempted=variants.length>0;
     for(const v of variants){
      const where={match:spec.i,step,label:v.label};
      result.invariance.variants++;
      if(!v.observation)result.invariance.observationFailures.push(where);
      if(!v.menu)result.invariance.menuFailures.push(where);
      if(v.decisions.some(x=>!x))result.invariance.decisionFailures.push(where);
     }
    }
    assert(raw.legalActions.some(a=>key(a)===key(action)),'Recorded action missing at '+spec.i+':'+step);
    return action;
   });
   assert(dispatch.ok&&!dispatch.aiDiagnostic?.truncated,'Replay rejected '+spec.i+':'+step+' '+JSON.stringify(dispatch.errors));
  }
  assert.deepEqual([...allReproduced].sort(),[...expected].sort(),'Baseline exposure reproduction changed for '+spec.i);
  result.reproduced+=allReproduced.size;
 }
 result.gates={absenceOfExposure:!result.exposures.length&&!result.structuralExposure.length,
  publicKnockoutsPreserved:!result.publicEventDifferences.length,
  actionInvariance:result.invariance.variants>0&&!result.invariance.decisionFailures.length,
  observationAndMenuInvariance:result.invariance.variants>0&&!result.invariance.observationFailures.length&&!result.invariance.menuFailures.length};
 return result;
}
async function main(){
 const {values}=parseArgs({options:{candidate:{type:'string'},mode:{type:'string',default:'pro'}}});
 assert(['standard','pro'].includes(values.mode));
 const {engine}=loadPolicy('.','standard',true);
 const baseline=loadPolicy('.','standard');
 const candidate=values.candidate?loadPolicy(values.candidate,values.mode):null;
 const result=await replay({engine,project:candidate?.project,policies:[baseline,candidate||loadPolicy('.','pro')]});
 console.log(JSON.stringify({candidateSha256:candidate?.sha256??trustedEngineSha,...result},null,2));
 if(Object.values(result.gates).some(x=>!x))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={replay};
