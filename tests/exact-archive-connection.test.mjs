import fs from 'node:fs';import assert from 'node:assert/strict';import {gunzipSync,gzipSync} from 'node:zlib';import {createHash} from 'node:crypto';import {Worker} from 'node:worker_threads';
import {packHumanResearch} from '../ui/learning-client.mjs';
import {resolveReplayAction} from '../ui/human-exact-review.mjs';
import {describeExactMove,contextualVotes,contextualPreferences,proChoice,proLearningEligible} from '../ui/learning-policy-runtime.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
// Chronological sampling used to fill all slots with repeated early/late
// actions. Enforce coverage across actual decision families and actors.
const {exactMovePlan}=await import('../ui/archive-tactical-evidence.mjs');
const sampleRoot=(prizes,wide)=>({players:[{id:'ai',prizes,bench:wide?[1,2,3]:[],active:{energyCards:[]}},
 {id:'you',prizes:6,bench:[],active:{energyCards:[]}}]});
const sampleStep=(type,playerId='ai',prizes=6,wide=false)=>({action:{type},playerId,beforeState:sampleRoot(prizes,wide)});
const repeated=[...Array.from({length:40},()=>sampleStep('play_item')),sampleStep('attach_energy'),
 sampleStep('evolve'),sampleStep('bench_basic','you'),sampleStep('play_supporter','you'),sampleStep('attach_tool'),sampleStep('use_ability','you'),
 ...Array.from({length:40},()=>sampleStep('play_item','ai',2,true))];
const sample=exactMovePlan(repeated,{limit:7});
assert.equal(sample.eligible,8);
assert.equal(sample.indices.length,7);
assert.equal(new Set(sample.indices.map(i=>repeated[i].action.type)).size,7);
assert(sample.indices.some(i=>repeated[i].playerId==='ai'));
assert(sample.indices.some(i=>repeated[i].playerId==='you'));
assert.deepEqual(exactMovePlan(repeated,{limit:7}),sample);
// Repeated support must outrank a one-off rule even though both use
// the protocol's minimum weight of two.
const ranking=new Map();
const low={source:[1,1,1,0,0,0,0,0,0,0],target:[2,1,2,0,0,0,0,0,0,0],weight:2};
const high={source:[3,1,3,0,0,0,0,0,0,0],target:[5,1,5,0,0,0,0,0,0,0],weight:2};
ranking.set('low',{rule:low,matches:new Set(['one'])});
ranking.set('high',{rule:high,matches:new Set(['two','three'])});
assert.deepEqual(contextualPreferences(ranking),[high,low]);
ranking.get('low').badMatches=new Set(['one']);
assert.deepEqual(contextualPreferences(ranking),[low,high]);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const E=Function('window',bundle+';return window.Pokeca;')({});
const {rows}=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const f=rows.find(x=>x.expected==='improved'&&x.root.turnNumber===10);
const action=await resolveReplayAction(E,f.root,f.actor,f.before);
let state=structuredClone(f.root);
const port=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(port.loadGame(state).ok);
const result=port.dispatch(f.actor,action);assert(result.ok);
const packed=packHumanResearch({initialState:f.root,steps:[{sequence:1,playerId:f.actor,action,beforeState:f.root,afterState:state,legality:'LEGAL',result}]});
assert.equal(packed.missing,null);
const blob=new Blob([gzipSync(JSON.stringify({codec:1,header:{finished:true,regulation:'H/I/J',engineVersion,aiVersion:'standard-test-fixture',humanResearch:packed}}))]);
const w=new Worker(new URL('./tactical-worker-node-bootstrap.mjs',import.meta.url),{type:'module'});
let response,checkpoint=null,attempts=0;
do{
 response=await new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);w.postMessage({id:'fixture',blob,engineVersion,build:'267',exactEnabled:true,checkpoint});});
 assert.equal(response.status,'shadow_only');
 checkpoint=JSON.parse(JSON.stringify(response.checkpoint));
 assert(++attempts<30);
}while(!response.complete);
await w.terminate();
assert.equal(response.status,'shadow_only');assert(response.complete);assert.equal(response.approved,false);assert(response.exactPairs.length>0);assert(response.exactBadIndices.length>0);
assert(response.exactPairs.every(pair=>pair.length===3&&pair[2].length===2&&pair[2].every(x=>[1,2].includes(x[0]))));
const votes=new Map();for(const [a,b] of response.exactPairs)contextualVotes(votes,a,b,'fixture');
const model={schema:5,...compat,approved:false,rules:contextualPreferences(votes)};
const q=E.getAIPolicyOptions(f.root,f.actor),base=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(f.before)),alt=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(f.after));
assert(base&&alt);
assert(proLearningEligible(q,base,f.receipt));
const terminal=structuredClone(q.observation);terminal.players.find(p=>p.id===f.actor).prizes=2;
assert.equal(proLearningEligible({...q,observation:terminal},base),false);
assert.equal(proLearningEligible({...q,legalActions:[...q.legalActions,{type:'attack_turn'}]},base),false);
assert.equal(proLearningEligible(q,base,{privateEvaluated:true}),false);

const chosen=proChoice(q,base,f.receipt,model,E);
assert.equal(chosen,alt);
console.log(JSON.stringify({workerExact:true,measuredPairs:response.exactPairs.length,modelRules:model.rules.length,actualFixtureChoiceChanged:chosen!==base,approved:false,independentHoldout:false}));
// Full POSITIVE-PATH integration regression. The acceptance benchmark below
// is explicitly a synthetic test double (not strength evidence). The
// measured archive pairs, gate API, SQL store, proposer, approval validator,
// manifest, pinning and engine dispatch are the real production entrypoints.
const {DatabaseSync}=await import('node:sqlite');
const {default:vm}=await import('node:vm');
const {storage}=await import('../research/shared-learning/pro-store.mjs');
const {proposal}=await import('../research/shared-learning/pro-cycle.mjs');
const {assess}=await import('../research/shared-learning/pro-evidence.mjs');
const {onlineKey,trainingIds,hash}=await import('../research/shared-learning/pro-match.mjs');
const {createApprovedRuntime,approvedProfileLoader}=await import('../ui/learning-policy-runtime.mjs');
const {summarize}=await import('../ui/learning-client.mjs');
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const context={module:{exports:{}},crypto,URL,TextEncoder,TextDecoder,Request,Response,Headers,console,setTimeout};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),context);
const gate=context.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'fixture-only',LEARNING_ENABLED:'1',LEARNING_EXACT_ENABLED:'1',LEARNING_DB:{prepare(s){const q=db.prepare(s);return {bind:(...p)=>({first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})})}}}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
const fetcher=(u,o)=>gate.fetch(new Request(u,{...o,headers:{...o?.headers,Cookie:cookie,Origin:origin}}),env);
const post=(path,body)=>fetcher(origin+'/api/learning/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':'a'.repeat(64)},body:JSON.stringify(body)});
const summary=await summarize({matchId:'exact-positive-integration-fixture',regulation:'H/I/J',engineVersion:compat.engineVersion,aiVersion:'pro:'+compat.engineVersion,
 decisions:[{observation:q.observation,actor:f.actor,legal:q.legalActions,selected:base,reason:{reason:'fixture'},after:{players:state.players.map(p=>({id:p.id,prizes:p.prizes}))}}],winner:f.actor},null);
assert.equal((await post('records',summary)).status,201);
assert.equal((await post('exact-evidence',{version:1,matchId:summary.matchId,pairs:response.exactPairs,bad:[response.exactPairs.length]})).status,400);
assert.equal((await post('exact-evidence',{version:1,matchId:summary.matchId,pairs:response.exactPairs,bad:response.exactBadIndices})).status,201);
const adapter=storage(async(sql,params)=>db.prepare(sql).all(...params),compat,onlineKey);
const p=await proposal(adapter);assert.equal(p.state,'candidate');assert(p.analysis.audit.exactCandidates>0);assert.equal(p.analysis.audit.exactObservedBad,response.exactBadIndices.length);
const generated=p.analysis.candidate;assert.equal(proChoice(q,base,f.receipt,generated,E),alt);
globalThis.Pokeca=E;
let idle=true;
const runtime=createApprovedRuntime({compatibility:{...compat,teacher:true},loadManifest:approvedProfileLoader({origin},fetcher),idle:()=>idle});
assert.equal((await runtime.refresh()).status,'base');runtime.begin('current');
assert.equal(runtime.choose('current',q,base,f.receipt),base);
const start=70000001,fixtures=[hash('synthetic-qualification-fixture-A'),hash('synthetic-qualification-fixture-B')];
// Mock outcomes only to drive the two branches of the real acceptance
// validator. No real games or win claims are derived from this array.
const games=Array.from({length:10},(_,i)=>({seed:start+Math.floor(i/2),seat:i%2?'you':'ai',mode:'pro',result:i%2?'W':'L',
 decks:i<4?[fixtures[0],fixtures[0]]:fixtures,trialDeck:fixtures[i%2],steps:2,ms:[10],otherMs:[10],totalMs:[20],otherTotal:[20],
 illegal:0,changes:1,timeouts:0,otherTimeouts:0,quality:[{status:'improved',outcomes:[{direction:1},{direction:1}]}]}));
const rejected=structuredClone(games);rejected[0].quality=[{status:'regressed',outcomes:[{direction:-1},{direction:-1}]}];
const report=g=>({analysis:{candidate:generated},incumbent:compat.basePolicy,trainingIds,start,bases:[start],games:g,decision:assess(g,trainingIds,start,'quality')});
assert.equal(report(rejected).decision.adopt,false);
await assert.rejects(()=>adapter.install(generated,compat.basePolicy,report(rejected)),/benchmark rejected/);
assert.equal(db.prepare('SELECT count(*) n FROM approved_learning_policy').get().n,0);
assert.equal(report(games).decision.adopt,true);
const version=await adapter.install(generated,compat.basePolicy,report(games));
idle=false;assert.equal((await runtime.refresh()).status,'paused');
assert.equal(runtime.choose('current',q,base,f.receipt),base);
runtime.finish('current');idle=true;
assert.equal((await runtime.refresh()).status,'approved');
assert(runtime.begin('next'));assert.equal(runtime.version('next'),version);
const nextAction=runtime.choose('next',q,base,f.receipt);assert.equal(nextAction,alt);
let nextState=structuredClone(f.root);const nextPort=E.createUIPort({getGame:()=>nextState,setGame:x=>nextState=x});
assert(nextPort.loadGame(nextState).ok);
const applied=await E.chooseAndDispatch(nextPort,f.actor,input=>input.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(nextAction)));
assert(applied.ok);assert.notDeepEqual(nextState,state);
const savedPin=runtime.checkpoint('next');const restored=createApprovedRuntime({compatibility:{...compat,teacher:true},loadManifest:approvedProfileLoader({origin},fetcher),idle:()=>true});
assert(await restored.restore('reopened',savedPin));assert.equal(restored.choose('reopened',q,base,f.receipt),alt);
console.log(JSON.stringify({positivePathFixture:true,measuredPairs:response.exactPairs.length,realGate:true,realStore:true,realProposal:true,rejectedCandidateBlocked:true,approvalBenchmark:'synthetic-test-double',approvedRuntime:true,sameMatchUnchanged:true,nextMatchChoiceChanged:true,legalDispatch:true,reopenPreserved:true,independentHoldout:false,production:false}));
