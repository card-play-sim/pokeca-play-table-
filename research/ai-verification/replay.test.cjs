'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {loadPolicy}=require('./policy.cjs');
const {stripPrizeIdentifiers}=require('./audit.cjs');
const {replay}=require('./replay.cjs');

test('known baseline is red and a boundary-only positive control is green',async()=>{
 const {engine}=loadPolicy('.','standard',true);
 const policies=[loadPolicy('.','standard'),loadPolicy('.','pro')];
 const before=await replay({engine,policies});
 assert.equal(before.reproduced,26);
 assert.equal(before.exposures.length,26);
 assert.equal(before.gates.absenceOfExposure,false);
 assert.equal(before.gates.actionInvariance,true);
 assert.equal(before.gates.observationAndMenuInvariance,true);
 const project=(state,who,raw=engine.getAIPolicyOptions(state,who))=>({
  ...raw,observation:stripPrizeIdentifiers(raw.observation,who).observation
 });
 const after=await replay({engine,project,policies});
 assert.equal(after.reproduced,26);
 assert.deepEqual(after.gates,{absenceOfExposure:true,publicKnockoutsPreserved:true,actionInvariance:true,
  observationAndMenuInvariance:true});
 console.log(JSON.stringify({baseline:{exposures:before.exposures,gates:before.gates,variants:before.invariance.variants},
  positiveControl:{exposures:after.exposures.length,gates:after.gates,variants:after.invariance.variants}}));
});
