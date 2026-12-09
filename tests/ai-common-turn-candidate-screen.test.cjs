'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {screen,decision,load}=require('../scripts/screen-common-turn-candidate.cjs');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const old={type:'bench_basic'},next={type:'end_turn'};
const policy=(expr,reason=true)=>'window.Pokeca={chooseTacticalCandidate:q=>{const a=q.legalActions['+expr+'];'+(reason?'q.decisionTrace?.({action:a,reason:"fixture"});':'')+'return a;}};';
function fixture(){
 const logs=new Map(),manifest=[],replay=[],rows=[];
 let k=0;
 for(let i=0;i<24;i++){
  const path='artifacts/standard-learning/development/'+i.toString(16).padStart(64,'0')+'.json',matchId='m'+i;
  const records=[];
  for(let j=0;j<32+Number(i<4);j++,k++){
   const decisionId='d'+k,features={observation:{turnPlayer:'ai',turnNumber:k,players:[{id:'ai',hand:[]},{id:'you',hand:[]}]},legalActions:[old,next]};
   records.push({decisionId,features,selected:old});
   if(k<584)replay.push({matchId,decisionId,old,next:k<104?next:old,changed:k<104});
   if(k<104)rows.push({matchId,decisionId,dimension:'resource_cost',outcome:'candidate_for_independent_validation'});
  }
  manifest.push({path,split:'tuning'});logs.set(path,{matchId,learning:{status:'finished',records}});
 }
 const diagnosis={adoptionApproved:false,publicationApproved:false,rows};
 const model={sourceRun:48189794119,split:'development',adoptionApproved:false,publicationApproved:false,sourceDiagnosisSha256:hash(JSON.stringify(diagnosis)),rules:[['bench_basic','end_turn','resource_cost']]};
 return {manifest,coverage:{split:'development',finished:24,decisions:772,errors:[]},replay,diagnosis,model,oldBundle:policy('0'),newBundle:policy('q.observation.turnNumber<104?1:0'),readLog:p=>logs.get(p),logs};
}
let n=0;function test(name,fn){fn();n++;console.log('PASS '+name);}
test('supported changes only',()=>{const r=screen(fixture());assert.equal(r.examined,772);assert.equal(r.changed,104);assert.equal(r.supportedChanges,104);assert.equal(r.screeningPassed,true);assert.equal(r.adoptionApproved,false);assert.equal(r.publicationApproved,false);});
test('no change rejected',()=>{const f=fixture();f.newBundle=f.oldBundle;assert.equal(screen(f).screeningPassed,false);});
test('unsupported change blocked',()=>{const f=fixture();f.newBundle=policy('q.observation.turnNumber<105?1:0');assert.equal(screen(f).unvalidatedChanges,1);assert.equal(screen(f).screeningPassed,false);});
test('known regression blocked',()=>{const f=fixture();f.diagnosis.rows[0].outcome='regression_or_tradeoff';f.model.sourceDiagnosisSha256=hash(JSON.stringify(f.diagnosis));assert.equal(screen(f).knownRegressions,1);assert.equal(screen(f).screeningPassed,false);});
test('missing reason blocked',()=>{const f=fixture();f.newBundle=policy('q.observation.turnNumber<104?1:0',false);assert.equal(screen(f).missingReason,104);assert.equal(screen(f).screeningPassed,false);});
test('baseline mismatch blocked',()=>{const f=fixture();f.logs.get(f.manifest[0].path).learning.records[0].selected=next;assert.equal(screen(f).baselineMismatch,1);assert.equal(screen(f).screeningPassed,false);});
test('holdout rejected',()=>{const f=fixture();f.manifest[0].split='holdout';assert.throws(()=>screen(f));});
test('wrong diagnosis hash rejected',()=>{const f=fixture();f.model.sourceDiagnosisSha256='wrong';assert.throws(()=>screen(f));});
const features=fixture().logs.values().next().value.learning.records[0].features;
test('private input rejected',()=>{const q=JSON.parse(JSON.stringify(features));q.observation.players[1].hand=[{id:'secret'}];assert.throws(()=>decision(load(policy('0')),q),/private input/);});
test('illegal choice rejected',()=>assert.throws(()=>decision(()=>({type:'illegal'}),features),/illegal decision/));
test('mutation rejected',()=>assert.throws(()=>decision(q=>{q.observation.turnNumber++;return old;},features),/mutated input/));
test('execution randomness rejected',()=>assert.throws(()=>decision(load('window.Pokeca={chooseTacticalCandidate:q=>{Math.random();return q.legalActions[0];}};'),features),/execution randomness/));
console.log('TOTAL '+n);
