'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {loadPolicy,actor}=require('./policy.cjs');
const {random}=require('./match.cjs');
const {inspectDecision,knockoutClass,stripPrizeIdentifiers}=require('./audit.cjs');
const {decks}=require('./fixtures/v259-knockout-privacy.json');
const key=JSON.stringify;

async function main(){
 const {engine,runtime}=loadPolicy('.','standard',true);
 const fixture=JSON.parse(gunzipSync(fs.readFileSync(require.resolve('./fixtures/historical-knockouts.json.gz'))));
 for(const c of fixture.cases){
  const {firstPlayer,actions}=c.trajectory;
  assert.equal(actions.length,c.step+1);
  const made=engine.createReferenceValidationMatch({decks},{rng:random(c.seed),firstPlayer,firstDeck:0});
  assert(made.ok);
  let game=made.game;
  const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
  assert(port.loadGame(game).ok);
  for(const [step,frame] of actions.entries()){
   const where=c.sourceFile+':'+step;
   assert.equal(actor(game),frame.actor,where);
   let input;
   const result=await engine.chooseAndDispatch(port,frame.actor,q=>{
    assert(q.legalActions.some(a=>key(a)===key(frame.action)),where+' action missing');
    input=q;
    return frame.action;
   });
   assert(result.ok&&!result.aiDiagnostic?.truncated,where+' dispatch failed '+JSON.stringify(result.errors));
   if(step!==c.step)continue;
   const observation=stripPrizeIdentifiers(input.observation,frame.actor).observation;
   const after=stripPrizeIdentifiers(port.getView(frame.actor),frame.actor).observation;
   const findings=inspectDecision({action:frame.action,candidates:input.legalActions,observation,after,result},runtime);
   const classified=findings.filter(f=>knockoutClass(f,c.actor));
   assert.deepEqual(structuredClone(classified),c.expected,where);
   assert.equal(knockoutClass(classified[0],c.actor),c.category,where);
  }
  console.log(JSON.stringify({file:c.sourceFile,step:c.step,category:c.category}));
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
