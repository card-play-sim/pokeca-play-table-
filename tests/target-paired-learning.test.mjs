import fs from 'node:fs';import assert from 'node:assert/strict';import {gunzipSync} from 'node:zlib';import {describeMove,describeTargetMove,sameSwitchAction,targetFeatureVotes,targetFeaturePreferences,targetFeatureChoice,proChoice,validProModel,validTargetRule} from '../ui/learning-policy-runtime.mjs';
import {summarizeTraining} from '../research/shared-learning/selfplay-training.mjs';import {qualityRows} from './fixtures/pro-quality-store-fixture.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),E=Function('window',bundle+';return window.Pokeca;')({});
const f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/opponent-target-evidence-natural.json.gz')));assert.equal(f.source,'synthetic_tournament_replay');
const q=E.getAIPolicyOptions(f.root,f.actor),o=q.observation;
const a=q.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(f.before)),b=q.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(f.after));assert(a&&b);
const from=describeTargetMove(o,a,E),to=describeTargetMove(o,b,E);assert(from&&to);assert(sameSwitchAction(o,a,b,E));assert.deepEqual(describeMove(o,a,null,E),describeMove(o,b,null,E));assert.notDeepEqual(from,to);
const votes=new Map();targetFeatureVotes(votes,from,to,'seed1');targetFeatureVotes(votes,from,to,'seed1');assert.equal(targetFeaturePreferences(votes).length,0);targetFeatureVotes(votes,from,to,'seed2');const rules=targetFeaturePreferences(votes);assert.equal(rules.length,1);assert.equal(rules[0].weight,2);assert(validTargetRule(rules[0]));
const compatibility={regulation:'H/I/J',engineVersion:'a'.repeat(64),basePolicy:'b'.repeat(64)};const model={schema:7,...compatibility,approved:false,rules,fallback:null};assert(validProModel(model,compatibility));
const input={...q,legalActions:[a,b]};assert.equal(targetFeatureChoice(input,a,model,E,{}),b);assert.equal(targetFeatureChoice({...input,legalActions:[a,b,{...b}]},a,model,E,{}),a);
// The prior fixed board was merely equal, so these synthetic labels prove
// only the legal choice path. They are not approval evidence.
assert.equal(proChoice(input,a,{},model,E,{}),b);assert.equal(proChoice(input,a,{reason:'public_terminal_win'},model,E,{}),a);assert.equal(proChoice(input,a,{privateEvaluated:true},model,E,{}),a);
const altered={...b,cardId:'different-source'};assert(!sameSwitchAction(o,a,altered,E));assert.equal(targetFeatureChoice({...input,legalActions:[a,altered]},a,model,E,{}),a);
const secret=structuredClone(o);secret.players.find(p=>p.id!==secret.turnPlayer).hand=[{id:'PRIVATE'}];assert.equal(describeTargetMove(secret,a,E),null);
assert(!validProModel({...model,rules:[{...rules[0],to:[...to,'PRIVATE']}]},compatibility));assert(!JSON.stringify(model).includes('reference-'));assert(!JSON.stringify(model).includes('PRIVATE'));
targetFeatureVotes(votes,to,from,'seed3');assert.equal(targetFeaturePreferences(votes).length,0);
// Keep previously approved strategy whenever the new target model is not applicable.
const oldBase={type:'play_item',cardId:'old'},oldBetter={type:'play_supporter',cardId:'better'};const simple={status:'active',referenceEffectValidation:true,turnPlayer:'ai',players:[{id:'ai',prizes:5,deckCount:30,hand:[{id:'old'},{id:'better'}],active:{hp:100},bench:[]},{id:'you',prizes:5,deckCount:30,hand:[],active:{hp:100},bench:[]}]};
const oldModel={schema:4,...compatibility,approved:false,rules:[{race:'even',space:'open',from:'play_item',to:'play_supporter'}]};const preserved={...model,fallback:oldModel};const fakeEngine={chooseStrategicCandidate:()=>oldBetter};const oldInput={observation:simple,legalActions:[oldBase,oldBetter]};assert(validProModel(preserved,compatibility));assert.equal(proChoice(oldInput,oldBase,{},oldModel,fakeEngine,{}),oldBetter);assert.equal(proChoice(oldInput,oldBase,{},preserved,fakeEngine,{}),oldBetter);assert(!validProModel({...model,fallback:{...oldModel,engineVersion:'c'.repeat(64)}},compatibility));

const match=(seed,status='improved')=>({seed,review:qualityRows([{mode:'pro',seat:'ai',changes:1}],'target',status)[0].actionQuality,profiles:[{seq:1,from:describeMove(o,a,null,E),to:describeMove(o,b,null,E),targetFrom:from,targetTo:to}]});
assert.equal(summarizeTraining([match(1),match(1)],compatibility).targetCandidate,null);assert.equal(summarizeTraining([match(1),match(2)],compatibility).targetCandidate.schema,7);assert.equal(summarizeTraining([match(1),match(2),match(3,'regressed')],compatibility).targetCandidate,null);
console.log('PASS real tournament fixture distinguishes same-effect targets, unique selection, protected decisions, source equality, independent seeds, reverse veto, no private content');
// Actual Worker endpoint, not a separate validator or approval route.
import vm from 'node:vm';import {DatabaseSync} from 'node:sqlite';import {createHash,webcrypto} from 'node:crypto';
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const sandbox={module:{exports:{}},crypto:webcrypto,TextEncoder,TextDecoder,URL,URLSearchParams,Request,Response,Headers,setTimeout,console};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),sandbox);
const gate=sandbox.module.exports,origin='https://pokeca-play-table.pages.dev',env={GATE_PASSWORD:'test-only',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(sql){const stmt=db.prepare(sql);return{bind(...args){return{first:async()=>stmt.get(...args)||null,run:async()=>({meta:stmt.run(...args)})}}}}},ASSETS:{fetch:async()=>new Response('fixture')}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);assert.equal(login.status,302);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
const route='/api/learning/policy?regulation=H/I/J&engineVersion='+model.engineVersion+'&basePolicy='+model.basePolicy;
const get=()=>gate.fetch(new Request(origin+route,{headers:{Cookie:cookie}}),env);
const insert=(m,approved)=>{const json=JSON.stringify(m),sha=createHash('sha256').update(json).digest('hex');db.prepare('INSERT INTO learning_policy_profiles VALUES(?,?,?,?,?)').run(sha,m.regulation,m.engineVersion,m.basePolicy,json);db.prepare('INSERT OR REPLACE INTO approved_learning_policy VALUES(?,?,?,?,?)').run(m.regulation,m.engineVersion,sha,'e'.repeat(64),approved);return sha;};
const version=insert(preserved,0);assert.equal((await get()).status,204);db.prepare('UPDATE approved_learning_policy SET approved=1').run();const response=await get();assert.equal(response.status,200);assert.equal((await response.json()).policyVersion,version);
const energyRule={from:[2,3,3,0,8,2,2,0,0,2],to:[2,3,3,2,0,2,2,0,0,2],weight:2};const energyModel={...model,rules:[energyRule]};assert(validProModel(energyModel,compatibility));const energyVersion=insert(energyModel,1);const energyResponse=await get();assert.equal(energyResponse.status,200);assert.equal((await energyResponse.json()).policyVersion,energyVersion);
insert({...model,rules:[{...rules[0],to:[...to,'PRIVATE']}]},1);assert.equal((await get()).status,204);db.close();
console.log('PASS actual Worker rejects unapproved or invalid target models, returns only valid approved profile');
// Generic same-effect own switching is classified independently of force-switch.
const ownBoard=structuredClone(o),me=ownBoard.players.find(p=>p.id===ownBoard.turnPlayer);me.hand=[{id:'source-switch'}];me.bench=[{id:'own-one',hp:70,abilities:[],energyCards:[],attacks:[]},{id:'own-two',hp:200,abilities:[],energyCards:[],attacks:[]}];
const switchEngine={getReferenceEffectRecord:c=>c?.id==='source-switch'?{mainPlan:{commands:['SWITCH']}}:null};
const ownOne={type:'play_item',cardId:'source-switch',selections:{bench:['own-one']}},ownTwo={...ownOne,selections:{bench:['own-two']}};
assert(sameSwitchAction(ownBoard,ownOne,ownTwo,switchEngine));assert.notDeepEqual(describeTargetMove(ownBoard,ownOne,switchEngine),describeTargetMove(ownBoard,ownTwo,switchEngine));assert.equal(describeTargetMove(ownBoard,ownOne,switchEngine)[1],1);assert.equal(from[1],2);
// Current manager proposal retains the incumbent older model, then retains
// the approved target rules even when a generic candidate is proposed later.
import {proposal} from '../research/shared-learning/pro-cycle.mjs';import {compat} from '../research/shared-learning/pro-match.mjs';
const oldActual={...oldModel,...compat},targetActual={...model,...compat};const base={version:compat.basePolicy,model:oldActual,aiVersion:compat.basePolicy};const store=baseline=>({current:async()=>baseline,recent:async()=>[],history:async()=>[],selfplay:async()=>({candidate:null,targetCandidate:targetActual,digest:'fixture'})});
const proposed=await proposal(store(base),false,'selfplayTarget');assert.equal(proposed.state,'candidate');assert.deepEqual(proposed.analysis.candidate.fallback,oldActual);
const newGeneric={...oldActual,rules:[{race:'even',space:'open',from:'play_supporter',to:'play_item'}]};const targetInstalled={...base,model:proposed.analysis.candidate};const genericStore={...store(targetInstalled),selfplay:async()=>({candidate:newGeneric,targetCandidate:null,digest:'fixture-2'})};const next=await proposal(genericStore,false,'selfplay');assert.deepEqual(next.analysis.candidate.rules,targetInstalled.model.rules);assert.deepEqual(next.analysis.candidate.fallback,newGeneric);
console.log('PASS generic own switch and target rules preserve previous approved model across candidate families');
