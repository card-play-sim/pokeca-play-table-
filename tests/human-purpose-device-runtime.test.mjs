import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {compat} from '../research/shared-learning/pro-match.mjs';
import {qualifyDevicePurpose,createApprovedRuntime,validProModel,STRATEGIC_LEARNING_VERSION,screenLocalExperience,experiencePair} from '../ui/learning-policy-runtime.mjs';
import {makePurposeModel,historicalProChoice,reviewHistoricalTrial} from '../ui/human-exact-review.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});globalThis.Pokeca=E;
const fixture=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const rule={from:['attach_energy','energy',3,'bench','more','none'],to:['attach_energy','energy',3,'bench','one','none'],context:['even',0,0],generalize:'energy_deficit'};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),hash=x=>createHash('sha256').update(x).digest('hex');
const model={schema:'local-purpose-v1',rules:[rule]};
const actual=[];let learnedRoute=null;
for(const a of fixture.rows){
 const q=E.getAIPolicyOptions(a.root,a.actor);
 const i=q.legalActions.findIndex(x=>eq(x,a.before));assert(i>=0);
 let raw=null;const capturing={getSnapshot:()=>a.root,getView:()=>q.observation,dispatch:(id,x)=>{raw=x;return {ok:true};}};await E.chooseAndDispatch(capturing,a.actor,input=>input.legalActions.find(x=>eq(x,a.before)));let g=structuredClone(a.root);
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 assert(raw&&port.loadGame(g).ok&&port.dispatch(a.actor,raw).ok);
 const step={sequence:1,beforeState:a.root,afterState:g,playerId:a.actor,action:raw,result:{ok:true},legality:'LEGAL'};
 const decision={actor:a.actor,observation:q.observation,selected:q.legalActions[i],legal:q.legalActions,policyReceipt:a.receipt};
 let candidate=model;
 if(a.expected==='improved'){
  const to=q.legalActions.find(x=>eq(x,a.after));
  const observed=experiencePair(q.observation,q.legalActions[i],to,E);
  assert.equal(observed.generalize,'typed_main_route');
  candidate=makePurposeModel([{matchId:'recorded-55721',positions:[{complete:true,status:'bad',purposePairs:[observed]}]}]);
  assert.equal(candidate.rules[0].generalize,'typed_main_route');learnedRoute=candidate;
 }
 const matched=await historicalProChoice(E,step,[decision]);assert(matched&&eq(matched.base,a.before));
 assert.equal(await historicalProChoice(E,step,[{...decision,selected:a.after}]),null);
 let review=null,revisions=0;
 do{review=await reviewHistoricalTrial(E,step,[decision],candidate,review);assert(++revisions<=100);}while(!review.complete);
 actual.push({seed:a.seed,turn:a.root.turnNumber,status:review.status,changed:review.changed,comparison:review.comparison});
 if(a.expected==='regressed')assert.equal(review.status,'unchanged');else assert.equal(review.status,'relativeGood');
 assert(!['illegal','regressed','unmatched'].includes(review.status));console.log('Exact Pro review',JSON.stringify(actual.at(-1)));
}
console.log('Natural exact archived Pro choices:',JSON.stringify(actual));
// Controlled qualification contract only. Do not count injected evidence as
// natural improvement; exercising the load/pin/choose/restore boundary is the
// purpose of this positive control.
const trainingDecks=[hash('training A'),hash('training B')];const {support,...learnedRule}=learnedRoute.rules[0];
const report=(n,deck=hash('holdout '+n),over={})=>({aiReviewVersion:1,complete:true,missing:null,engineVersion:compat.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,deckKey:deck,matchId:hash('match '+n),purposeValidation:{rule:learnedRule,trainingDecks,complete:true,changed:1,fullGood:1,relativeGood:0,improved:1,regressed:0,unknown:0,equal:0,illegal:0,unmatched:0,...over}});
const first=report(1),second=report(2);
assert.equal(qualifyDevicePurpose([first],compat),null);
assert.equal(qualifyDevicePurpose([first,report(2,first.deckKey)],compat),null);
assert.equal(qualifyDevicePurpose([first,report(2,trainingDecks[0])],compat),null);
assert.equal(qualifyDevicePurpose([first,report(2,second.deckKey,{unknown:1})],compat),null);
assert.equal(qualifyDevicePurpose([first,report(2,second.deckKey,{regressed:1})],compat),null);
assert.equal(qualifyDevicePurpose([first,report(2,second.deckKey,{unmatched:1})],compat),null);
assert(qualifyDevicePurpose([first,report(2,second.deckKey,{fullGood:0,relativeGood:1})],compat));
const qualified=qualifyDevicePurpose([first,second],compat);assert(qualified&&!validProModel(qualified,compat));
let idle=true,rows=[first,second];
const runtime=()=>createApprovedRuntime({compatibility:{...compat,teacher:true},idle:()=>idle,loadManifest:async()=>({status:204}),loadLocalReviews:async()=>rows});
const rt=runtime();assert.equal((await rt.refresh()).status,'device_approved');
assert(rt.begin('next-test'));idle=false;
const a=fixture.rows[1],q=E.getAIPolicyOptions(a.root,a.actor),b=q.legalActions.find(x=>eq(x,a.before)),after=q.legalActions.find(x=>eq(x,a.after));
const chosen=rt.choose('next-test',q,b,a.receipt);assert(chosen!==b&&q.legalActions.includes(chosen)&&chosen.target===after.target);
assert.equal(rt.choose('unrelated',q,b,a.receipt),b);
assert.equal(rt.choose('next-test',q,b,{...a.receipt,privateEvaluated:true}),b);
const pin=rt.checkpoint('next-test');assert(pin.deviceModel&&pin.manifest===null);const restarted=runtime();
assert(await restarted.restore('next-test',JSON.parse(JSON.stringify(pin))));
assert.equal(restarted.choose('next-test',q,b,a.receipt),chosen);
const tampered=structuredClone(pin);tampered.deviceModel.proof.changed+=1;tampered.deviceModel.proof.fullGood+=1;assert.equal(await runtime().restore('next-test',tampered),false);
rows=[];assert.equal((await rt.refresh()).status,'paused');assert.equal(rt.choose('next-test',q,b,a.receipt),chosen);
rt.finish('next-test');idle=true;assert.equal((await rt.refresh()).status,'base');assert(rt.begin('fresh'));assert.equal(rt.choose('fresh',q,b,a.receipt),b);
console.log('Controlled next-match runtime: qualification/rejection, actual legal changed choice, private guard, pin, reload, reversion passed. No real policy approved.');
