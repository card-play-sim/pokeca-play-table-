// In-memory D1 adapter. Simulated gate results below only exercise the reject
// paths and the next-match contract; never use this fixture as evidence.
import assert from 'node:assert/strict';
import {qualityRows} from './fixtures/pro-quality-store-fixture.mjs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {RESEARCH_SOURCE_VERSION,researchSourceVersion} from '../research/shared-learning/cycle-source-version.mjs';
import {standardProposal} from '../research/shared-learning/standard-cycle.mjs';
import vm from 'node:vm';
import {storage} from '../research/shared-learning/pro-store.mjs';
import {proposal} from '../research/shared-learning/pro-cycle.mjs';
import {assess} from '../research/shared-learning/pro-evidence.mjs';
import {assessRule} from '../research/shared-learning/pro-evidence.mjs';
import {ruleKey} from '../research/shared-learning/learning-rules.mjs';
import {attributeRuleChanges} from '../research/shared-learning/pro-match.mjs';
import {standardStorage,standardCompat} from '../research/shared-learning/standard-store.mjs';
import {assessStandardCheck} from '../research/shared-learning/standard-evidence.mjs';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {compat,hash,onlineKey} from '../research/shared-learning/pro-match.mjs';
import {createApprovedRuntime,approvedProfileLoader,proCompatibility,verifyApprovedProfile} from '../ui/learning-policy-runtime.mjs';
import {createLearningClient} from '../ui/learning-client.mjs';
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const adapter=storage(async(sql,params)=>db.prepare(sql).all(...params),compat,onlineKey);
const ctx={module:{exports:{}},crypto,URL,TextEncoder,TextDecoder,Request,Response,Headers,console,setTimeout};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),ctx);
const gate=ctx.module.exports;
const env={GATE_PASSWORD:'local-fixture',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){
 const q=db.prepare(s);return {bind:(...p)=>({first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})})};
}}};
const origin='https://pokeca-play-table.pages.dev';
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
const fetcher=(u,o)=>gate.fetch(new Request(u,{...o,headers:{...o.headers,Cookie:cookie,Origin:origin}}),env);
const engine=hash(fs.readFileSync('ui/engine.bundle.js')),worker=hash(fs.readFileSync('ui/teacher-pro-worker.js'));
const teacher=await proCompatibility(engine,worker);
assert.deepEqual(teacher,{...compat,teacher:true});
const saved=new Map(),prefs=new Map();
let idle=true;
const client=createLearningClient({origin,fetcher,idle:()=>idle,storage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v),removeItem:k=>prefs.delete(k)},
 store:{save:async r=>{saved.set(r.id,r);return 'queued';},pending:async()=>[...saved.values()],ack:async id=>saved.delete(id)}});
assert(await client.authorize());
const base={type:'play_item'},alt={type:'bench_basic'};
const obs={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[{id:'ai',prizes:6,deckCount:34,bench:[],hand:[{name:'SENSITIVE'}]},{id:'you',prizes:6,bench:[],hand:[]}]};
const input={observation:obs,legalActions:[base,alt]};
// Two deterministic public transitions through the recording/validation path.
Object.assign(obs.players[0],{handCount:1,active:{attacks:[],hp:100},discard:[]});
Object.assign(obs.players[1],{handCount:1,deckCount:30,active:{attacks:[],hp:100},discard:[{kind:'energy',energyType:'C'}]});
globalThis.Pokeca={createUIPort:({getGame})=>({getPokemonActions:()=>[],canDispatch:()=>true,dispatch(actor,a){
 const g=getGame(),p=g.players[0];
 if(a.type==='end_turn'){g.turnNumber++;g.turnPlayer=actor==='ai'?'you':'ai';}
 if(a.type===base.type||a.type===alt.type)assert.equal(p.bench.length,0);
 if(a.type==='bench_basic')p.bench.push({attacks:[{cost:[]}]});
 return {ok:true};
}})};
for(let i=0;i<4;i++){
 const match='pro-case-'+i,standard=i===3;
 assert(client.begin(match,standard?engine:compat.engineVersion,standard?'standard:'+engine:'pro:'+compat.engineVersion));
 idle=false;obs.turnNumber=i+1;
 client.capture(match,{...input,observation:{...obs,referenceRngState:45}},base,{reason:'private_disrupt'});
 client.confirmed(match,base,{ok:true},obs);
 client.capture(match,input,base,{reason:'private_disrupt'});client.confirmed(match,base,{ok:false},obs);
 client.capture(match,input,base,{reason:standard?'unknown':'private_disrupt'});
 client.confirmed(match,base,{ok:true},obs);idle=true;
 await client.finish(match,{status:'finished',winner:'you'});
 assert.equal((await client.flush()).sent,1);
}
delete globalThis.Pokeca;
const rows=await adapter.recent(compat.basePolicy);
// recent() now reads across generations and AI lineages; analyze() is
// responsible for excluding the standard record by lineage (audit.pro=3
// is asserted below), so all 4 stored records come back here.
assert.equal(rows.length,4);
for(const {payload} of rows){
 assert(!payload.includes('SENSITIVE')&&!payload.includes('referenceRngState'));
 assert.equal(JSON.parse(payload).decisions.length,1);
}
const online={schema:3,source:'human_online',consent:true,completed:true,regulation:'H/I/J',engineVersion:onlineKey,aiVersion:hash('human-online-v1'),
 matchId:hash('peer'),ending:'win',winner:'host',totalActions:1,decisions:[{actor:'host',turn:1,seq:1,chosenType:'bench_basic',selection:[1,null],before:[[6,null],[6,null]],after:[[6,null,[1,0,60]],[6,null]]}]};
const post=await fetcher(origin+'/api/learning/records',{method:'POST',headers:{'X-Pokeca-Learning-Device':'b'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify(online)});
assert.equal(post.status,201);
const {analysis}=await proposal(adapter);
assert.equal(analysis.audit.pro,3);assert.equal(analysis.audit.human,1);
assert.equal(analysis.audit.humanResults.benchGrowth,1);
assert.equal(analysis.audit.reported.private_disrupt,3);
assert.equal(analyze([...rows,...rows],compat,compat.basePolicy).audit.pro,3);
// Pro records are accepted by lineage (aiVersion derived from their own
// engine generation), not by equality with the active policy version, so a
// foreign activeVersion no longer suppresses the candidate.
assert.deepEqual(analyze(rows,compat,hash('standard:'+engine)).candidate,analysis.candidate);
assert.equal(analysis.audit.compared,3);
for(const values of [null,[0,0,0,0,0],[40,0,2,0,9],[40,-1,0,0,9]]){
 const changed=rows.map(({payload})=>{
  const r=JSON.parse(payload),d=r.decisions[0];
  if(!d.comparison)return r; // the standard record carries no comparison and is lineage-excluded anyway
  if(!values)delete d.comparison;
  else for(const path of d.comparison.paths[1])path.splice(0,4,...values.slice(0,4));
  return r;
 });
 const result=analyze(changed,compat,compat.basePolicy);
 assert.equal(result.audit.pro,3);
 assert.equal(result.candidate,null);
}
// The exact same move must not switch polarity when the game result changes.
const wins=rows.map(({payload})=>({...JSON.parse(payload),ending:'win'}));
const mistakes=analyze(wins,compat,compat.basePolicy);
assert.equal(mistakes.audit.judgments.win.bad,3);
assert.deepEqual(mistakes.candidate,analysis.candidate);
const losses=wins.map(r=>{
 const d=r.decisions[0];
 if(!d.comparison)return r;
 d.comparison.paths.reverse();d.comparison.profiles.reverse();
 d.chosenType='bench_basic';d.comparison.alternatives[0][0]='play_item';
 return {...r,ending:'loss'};
});
const correct=analyze(losses,compat,compat.basePolicy);
assert.equal(correct.audit.judgments.loss.good,3);
assert.deepEqual(correct.candidate,analysis.candidate);
const model=analysis.candidate;assert(model);
const loadManifest=approvedProfileLoader({origin},fetcher);
const runtime=createApprovedRuntime({compatibility:teacher,loadManifest,idle:()=>idle});
await runtime.refresh();runtime.begin('before');
const games=[];
for(const mode of ['standard','pro'])for(let i=0;i<24;i++)for(const seat of ['ai','you']){
 games.push({mode,seat,seed:i,steps:2,decks:[hash('a'),hash(i%2?'b':'c')],result:mode==='pro'||seat==='ai'?'W':'L',
  illegal:0,changes:Number(mode==='pro'),ms:[10],otherMs:[10],totalMs:[12],otherTotal:[12],timeouts:0,otherTimeouts:0});
}
const check=rows=>assess(rows,[hash('d'),hash('e')],0).adopt;
assert(check(games));assert(!check(games.slice(1)));
for(const bad of [{illegal:1},{changes:1},{ms:[NaN]},{seat:'you'},{decks:[hash('d'),hash('e')]}]){
 const copy=structuredClone(games);Object.assign(copy[0],bad);assert(!check(copy));
}
assert(!check(games.map(g=>({...g,ms:[951]}))));
assert(!check(games.map(g=>({...g,totalMs:[2001]}))));
assert(check(games.map(g=>({...g,totalMs:[2000]}))));
assert(!check(games.map(g=>({...g,result:g.seat==='ai'?'W':'L'}))));
// Quick gate (stage 'quick'): 10 pro games against the incumbent, and
// reflection only on a 10-0 clean sweep — a single loss or draw, an
// illegal action, a latency breach or a candidate that changes nothing
// all keep the candidate out. 10 games confirms; it does not reflect.
const quickGames=[];
for(let i=0;i<5;i++)for(const seat of ['ai','you']){
 quickGames.push({mode:'pro',seat,seed:i,steps:2,decks:[hash('a'),hash(i%2?'b':'c')],result:'W',
  illegal:0,changes:1,ms:[10],otherMs:[10],totalMs:[12],otherTotal:[12],timeouts:0,otherTimeouts:0});
}
const quickCheck=rows=>assess(rows,[hash('d'),hash('e')],0,'quick').adopt;
assert(quickCheck(quickGames));
assert(!quickCheck(quickGames.slice(1)));
for(const bad of [{result:'L'},{result:'D'},{illegal:1},{ms:[3001]},{seed:5},{mode:'standard'}]){
 const copy=structuredClone(quickGames);Object.assign(copy[0],bad);assert(!quickCheck(copy));
}
assert(!quickCheck(quickGames.map(g=>({...g,changes:0}))));
// A quick-gate sweep installs through the same store path (install
// re-judges under the recorded stage); a 9-1 record is rejected even
// with decision.adopt set, because install re-assesses the games.
const db2=new DatabaseSync(':memory:');
db2.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const adapter2=storage(async(sql,params)=>db2.prepare(sql).all(...params),compat,onlineKey);
const quickEvidence=(candidate,rows)=>({qualityGate:'required-v1',analysis:{candidate},start:0,games:qualityRows(rows),trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true,stage:'quick'}});
assert.equal(await adapter2.install(model,compat.basePolicy,quickEvidence(model,quickGames)),hash(JSON.stringify(model)));
const nineOne=structuredClone(quickGames);nineOne[0].result='L';
await assert.rejects(()=>adapter2.install(model,compat.basePolicy,quickEvidence(model,nineOne)),/benchmark rejected/);
const evidence=candidate=>({qualityGate:'required-v1',analysis:{candidate},start:0,games:qualityRows(games),trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true}});
await assert.rejects(()=>adapter.install(model,compat.basePolicy,{...evidence(model),games:games.slice(1)}),/benchmark rejected/);
await assert.rejects(()=>adapter.install(model,compat.basePolicy,evidence(null)),/benchmark rejected/);
const version=await adapter.install(model,compat.basePolicy,evidence(model));
assert.equal(runtime.choose('before',input,base,{}),base);
idle=false;assert.equal((await runtime.refresh()).status,'paused');
idle=true;runtime.finish('before');assert.equal((await runtime.refresh()).status,'approved');
runtime.begin('after');assert.equal(runtime.version('after'),version);
assert.equal(runtime.choose('after',input,base,{}),alt);
for(const guard of [{reason:'public_terminal_win'},{reason:'public_next_turn_loss_avoidance'},{privateEvaluated:true},{fallbackReason:'worker_timeout'}])
 assert.equal(runtime.choose('after',input,base,guard),base);
assert.equal(runtime.choose('after',{...input,legalActions:[base,alt,{...alt}]},base,{}),base);
assert.equal(runtime.choose('after',{...input,legalActions:[base,alt,{type:'attack_turn'}]},base,{}),base);
assert.equal(runtime.choose('other',input,base,{}),base);
const manifest=await (await loadManifest(compat)).json();
assert.equal(await verifyApprovedProfile(manifest,compat),null);
assert.equal((await loadManifest({...compat,engineVersion:engine})).status,204);
const secondRule=model.schema===6?{...model.rules[0],to:model.rules[0].to.map((v,i)=>i===3?(v+1)%4:v)}:{...model.rules[0],to:3};
const second={...model,rules:[secondRule]};
await assert.rejects(()=>adapter.install(second,compat.basePolicy,evidence(second)),/concurrently/);
assert.equal((await adapter.current()).version,version);
db.prepare('UPDATE approved_learning_policy SET approved=0').run();
await assert.rejects(()=>adapter.current(),/paused/);
runtime.finish('after');await runtime.refresh();runtime.begin('revoked');
assert.equal(runtime.choose('revoked',input,base,{}),base);
console.log('PASS Pro recording, D1 separation, peer observations, next-match pinning, revocation and paired gate');

// Replay the feature trial through the real gate backed only by in-memory
// SQLite. The administrator store and production database are never contacted.
db.prepare('DELETE FROM learning_matches').run();
const featureDir='research/shared-learning/pro-review/feature-trial/';
const profile=JSON.parse(fs.readFileSync(featureDir+'candidate.json','utf8'));
const records=fs.readFileSync(featureDir+'training.jsonl','utf8').trim().split('\n').map(JSON.parse);
// The archived trial predates this engine. Verify its version pairing
// before replaying the synthetic inputs under the current in-memory gate.
assert.equal(profile.basePolicy,hash('pro:'+profile.engineVersion));
for(const row of records){
 assert.equal(row.engineVersion,profile.engineVersion);
 assert.equal(row.aiVersion,profile.basePolicy);
 row.engineVersion=compat.engineVersion;
 row.aiVersion=compat.basePolicy;
}
Object.assign(profile,compat);
const upload=row=>fetcher(origin+'/api/learning/records',{method:'POST',
 headers:{'X-Pokeca-Learning-Device':'d'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify(row)});
const malformed=structuredClone(records[0]);
malformed.decisions.find(d=>d.comparison?.profiles).comparison.profiles[0][0]='private';
assert.equal((await upload(malformed)).status,400);
for(const row of records)assert.equal((await upload(row)).status,201);
db.prepare('DELETE FROM approved_learning_policy').run();
assert.deepEqual((await proposal(adapter)).analysis.candidate,profile);
const v5=await adapter.install(profile,compat.basePolicy,evidence(profile));
assert.equal((await adapter.current()).version,v5);
assert.equal((await loadManifest(teacher)).status,200);
assert.equal((await loadManifest({...compat,engineVersion:engine})).status,204);
console.log('PASS isolated feature policy round trip and invalid profile rejection');

// Dual delivery (2026-12-28): the pro side installs on safety floors
// alone — a 9-1 record with clean floors adopts under stage 'safety'
// (the same record is still rejected under the legacy 'quick' sweep),
// while an illegal action, a latency breach or a no-change candidate
// still blocks it.
const safetyCheck=rows=>assess(rows,[hash('d'),hash('e')],0,'safety').adopt;
const nineOnePro=structuredClone(quickGames);nineOnePro[0].result='L';
assert(safetyCheck(nineOnePro));
assert(safetyCheck(quickGames.map(g=>({...g,result:'L'}))));
for(const bad of [{illegal:1},{ms:[3001]},{totalMs:[5001]},{seed:5},{mode:'standard'}]){
 const copy=structuredClone(quickGames);Object.assign(copy[0],bad);assert(!safetyCheck(copy));
}
assert(!safetyCheck(quickGames.map(g=>({...g,changes:0}))));
assert(!safetyCheck(quickGames.slice(1)));
// Time floors relaxed (ホタさん, 2026-12-28): games sitting exactly
// on the new ceilings pass the safety check — per-decision p95 of
// 3000ms, with-menu p95 of 5000ms, and a timeout excess of exactly
// the +10 slack (1 per game over 10 games) over the incumbent's 0.
assert(safetyCheck(quickGames.map(g=>({...g,ms:[3000]}))));
assert(safetyCheck(quickGames.map(g=>({...g,totalMs:[5000]}))));
assert(safetyCheck(quickGames.map(g=>({...g,timeouts:1}))));
const db3=new DatabaseSync(':memory:');
db3.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const q3=async(sql,params)=>db3.prepare(sql).all(...params);
const adapter3=storage(q3,compat,onlineKey);
const safetyEvidence=(candidate,rows)=>({qualityGate:'required-v1',analysis:{candidate},start:0,games:qualityRows(rows),trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true,stage:'safety'}});
for(const status of ['equal','unknown','regressed']){
 const r={...safetyEvidence(model,nineOnePro),games:qualityRows(nineOnePro,'fixture',status)};
 await assert.rejects(()=>adapter3.install(model,compat.basePolicy,r),/benchmark rejected/);
}
await assert.rejects(()=>adapter3.install(model,compat.basePolicy,{...safetyEvidence(model,nineOnePro),qualityGate:undefined}),/quality evidence required/);
assert.equal((await adapter3.current()).version,compat.basePolicy);
assert.equal(await adapter3.install(model,compat.basePolicy,safetyEvidence(model,nineOnePro)),hash(JSON.stringify(model)));
const illegalPro=structuredClone(quickGames);illegalPro[0].illegal=1;
await assert.rejects(()=>adapter3.install(model,compat.basePolicy,safetyEvidence(model,illegalPro)),/benchmark rejected/);
console.log('PASS dual-delivery pro safety install (no win/loss gate, floors intact)');

// Standard side: its own compat (bundle-hash engine version, tactical
// base policy), its own store, and the anchor gate — install only on
// a 10-0 sweep of standard-mode check games. Both sides coexist in
// one database under different engine-version keys.
const stdCompat=standardCompat();
assert.equal(stdCompat.engineVersion,engine);
assert.equal(stdCompat.basePolicy,hash(JSON.stringify({engineVersion:engine,policy:'chooseTacticalCandidate'})));
const stdModel={schema:1,regulation:'H/I/J',engineVersion:stdCompat.engineVersion,basePolicy:stdCompat.basePolicy,approved:false,
 rules:[{phase:'setup',purpose:'develop_attack',from:{role:'primary',position:'bench',energyCount:0},to:{role:'primary',position:'bench',energyCount:1}}]};
const stdGames=[];
for(let i=0;i<5;i++)for(const seat of ['ai','you']){
 stdGames.push({mode:'standard',seat,seed:i,steps:2,decks:[hash('a'),hash(i%2?'b':'c')],result:'W',
  illegal:0,changes:1,ms:[10],otherMs:[10],totalMs:[12],otherTotal:[12],timeouts:0,otherTimeouts:0});
}
const anchorCheck=rows=>assessStandardCheck(rows,[hash('d'),hash('e')],0).adopt;
assert(anchorCheck(stdGames));
assert(!anchorCheck(stdGames.slice(1)));
for(const bad of [{result:'L'},{result:'D'},{illegal:1},{mode:'pro'},{seed:5}]){
 const copy=structuredClone(stdGames);Object.assign(copy[0],bad);assert(!anchorCheck(copy));
}
assert(!anchorCheck(stdGames.map(g=>({...g,changes:0}))));
const stdStore=standardStorage(q3);
const stdEvidence=(candidate,rows)=>({analysis:{candidate},start:0,games:rows,trainingIds:[hash('d'),hash('e')],incumbent:stdCompat.basePolicy,decision:{adopt:true,stage:'anchor'}});
const stdVersion=await stdStore.install(stdModel,stdCompat.basePolicy,stdEvidence(stdModel,stdGames));
assert.equal(stdVersion,hash(JSON.stringify(stdModel)));
assert.equal((await stdStore.current()).version,stdVersion);
const stdNineOne=structuredClone(stdGames);stdNineOne[0].result='L';
await assert.rejects(()=>stdStore.install(stdModel,stdCompat.basePolicy,stdEvidence(stdModel,stdNineOne)),/anchor benchmark rejected/);
// The pro profile installed above is untouched by the standard install.
assert.equal((await adapter3.current()).version,hash(JSON.stringify(model)));
console.log('PASS standard-side anchor-gated delivery coexists with the pro profile');

// Partial adoption (2026-12-28): per-rule attribution in the harness,
// per-rule safety verdicts, and a partial install that keeps only the
// rules whose own checks passed — a bundle failure no longer throws
// the good parts away with the bad.
const ruleA={race:'even',space:'crowded',from:'attach_energy',to:'use_ability'};
const ruleB={race:'even',space:'open',from:'play_item',to:'bench_basic'};
const keyA=ruleKey(ruleA),keyB=ruleKey(ruleB);
const fakeBase={type:'attach_energy'},fakeAlt={type:'use_ability'};
const fakeCandidate={schema:4,rules:[ruleA,ruleB]};
const stubPick=model=>(model.rules||[]).includes(ruleA)?fakeAlt:fakeBase;
const attr1=attributeRuleChanges(stubPick,fakeBase,fakeAlt,fakeBase,fakeCandidate,false);
assert.deepEqual(attr1.get(keyA),{fired:1,changed:1,firedTimeouts:0});
assert(!attr1.has(keyB));
const attr2=attributeRuleChanges(stubPick,fakeBase,fakeAlt,fakeAlt,fakeCandidate,false);
assert.deepEqual(attr2.get(keyA),{fired:1,changed:0,firedTimeouts:0});
const attr3=attributeRuleChanges(stubPick,fakeBase,fakeAlt,fakeBase,fakeCandidate,true);
assert.deepEqual(attr3.get(keyA),{fired:1,changed:0,firedTimeouts:1});
const attrJoint=attributeRuleChanges(()=>fakeBase,fakeBase,fakeAlt,fakeBase,fakeCandidate,false);
assert.deepEqual(attrJoint.get('joint'),{fired:1,changed:1,firedTimeouts:0});
assert.equal(attributeRuleChanges(stubPick,fakeBase,fakeBase,fakeBase,fakeCandidate,false).size,0);
const ruleGames=stats=>{
 const rows=[];
 for(let i=0;i<5;i++)for(const seat of ['ai','you']){
  rows.push({mode:'pro',seat,seed:i,steps:2,decks:[hash('a'),hash(i%2?'b':'c')],result:'W',
   illegal:0,changes:1,ms:[10],otherMs:[10],totalMs:[12],otherTotal:[12],timeouts:0,otherTimeouts:0,
   ...(stats?{ruleStats:{[keyA]:stats}}:{})});
 }
 return rows;
};
const ruleCheck=(rows,key=keyA)=>assessRule(rows,[hash('d'),hash('e')],0,key);
const firedGames=ruleGames({fired:1,changed:1,firedTimeouts:0});
assert(ruleCheck(firedGames).adopt);
assert.equal(ruleCheck(firedGames).ruleStats.fired,10);
assert(!ruleCheck(ruleGames(null)).adopt);
assert(!ruleCheck(ruleGames({fired:0,changed:0,firedTimeouts:0})).adopt);
for(const bad of [{illegal:1},{ms:[3001]},{totalMs:[5001]}]){
 const copy=structuredClone(firedGames);Object.assign(copy[0],bad);assert(!ruleCheck(copy).adopt);
}
const slowGames=ruleGames({fired:1,changed:1,firedTimeouts:1});
for(const g of slowGames)Object.assign(g,{ms:[10,10,10],totalMs:[12,12,12],steps:4,timeouts:3});
assert(!ruleCheck(slowGames).adopt);
assert.equal(ruleCheck(slowGames).ruleStats.firedTimeouts,10);
const db4=new DatabaseSync(':memory:');
db4.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const adapter4=storage(async(sql,params)=>db4.prepare(sql).all(...params),compat,onlineKey);
const origModel={schema:4,regulation:compat.regulation,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,rules:[ruleA,ruleB]};
const composedModel={...origModel,rules:[ruleA]};
const partialReport={qualityGate:'required-v1',analysis:{candidate:origModel},start:0,bases:[0],games:quickGames,trainingIds:[hash('d'),hash('e')],
 incumbent:compat.basePolicy,decision:{adopt:false,stage:'safety',failures:['pro: safety or latency']},
 partial:{keptKeys:[keyA],dropped:[{key:keyB,failures:['pro: rule never fired']}],
  ruleDecisions:{[keyA]:{adopt:true,stage:'rule-safety',rule:keyA}},
  variants:{[keyA]:qualityRows(firedGames,keyA)},composedGames:qualityRows(firedGames,keyA)}};
await assert.rejects(()=>adapter4.install(composedModel,compat.basePolicy,{...partialReport,partial:{...partialReport.partial,composedGames:qualityRows(firedGames,keyA,'equal')}}),/composed quality/);
assert.equal(await adapter4.install(composedModel,compat.basePolicy,partialReport),hash(JSON.stringify(composedModel)));
assert.equal((await adapter4.current()).version,hash(JSON.stringify(composedModel)));
await assert.rejects(()=>adapter4.install(origModel,compat.basePolicy,partialReport),/benchmark rejected/);
const tamperedReport=structuredClone(partialReport);
tamperedReport.partial.variants[keyA][0].illegal=1;
await assert.rejects(()=>adapter4.install(composedModel,compat.basePolicy,tamperedReport),/benchmark rejected/);
const missingReport=structuredClone(partialReport);
delete missingReport.partial.variants[keyA];
await assert.rejects(()=>adapter4.install(composedModel,compat.basePolicy,missingReport),/benchmark rejected/);
console.log('PASS partial adoption (attribution, per-rule safety, partial install)');

// AI good-play votes (2026-12-29): the per-match reader's verified
// good plays enter the support map as half-weight, capped,
// corroboration-gated votes in a separate map — the channel the
// reader's judgments were missing (fix-goodmove-channel-report.md).
// Synthetic full-information records with known good plays planted.
const gvDec=(turn,chosenType,extra={})=>({phase:'exchange',turn,ownPrizes:6,opponentPrizes:6,ownBench:1,opponentBench:1,
 legalTypes:[chosenType],chosenType,nextOwnPrizes:6,nextOpponentPrizes:6,resultWindow:'unknown',reasonCode:'unknown',attachment:null,...extra});
const gvRecord=(matchId,spec,{ending='win',humanPublic=null}={})=>({schema:2,consent:true,completed:true,matchId,
 regulation:compat.regulation,engineVersion:compat.engineVersion,aiVersion:compat.basePolicy,ending,
 decisions:spec.map(s=>gvDec(s.turn,s.type,s.dec||{})),
 opening:{decks:[[[1,60]],[[1,60]]],prizes:[[1,1,1,1,1,1],[1,1,1,1,1,1]],hands:[[],[]],
  analysis:[null,{axes:[9003,0],noAttack:[],effects:[[9001,0,['basic_pattern'],['ドロー']],[9003,0,['basic_pattern'],['ダメージ']]],routes:[[9003,0,['無色'],120,0]]}]},
 ids:{card:spec.map(s=>s.card||0),target:spec.map(s=>s.target||null),priv:spec.map(()=>0)},
 ...(humanPublic?{humanPublic}:{})});
const koSpec=[{turn:1,type:'attack_turn',card:9003,target:[0,0,8001],dec:{nextOwnPrizes:5}}];
const attackKey=JSON.stringify({race:'even',space:'open',to:'attack_turn'});
const appliedMap=a=>new Map(a.audit.aiGoodVotes.appliedKeys.map(x=>[x.key,x.net]));
// One match alone: the vote is cast but corroboration keeps it inert.
const one=analyze([gvRecord('gvote-a-00000001',koSpec)],compat,compat.basePolicy);
assert.equal(one.audit.aiGoodVotes.voting,1);
assert.equal(one.audit.aiGoodVotes.appliedKeys.length,0);
// Two won matches, same context: net = 0.5 * (1 + 1) = 1.
const two=analyze([gvRecord('gvote-a-00000001',koSpec),gvRecord('gvote-a-00000002',koSpec)],compat,compat.basePolicy);
assert.equal(appliedMap(two).get(attackKey),1);
// The channel off: no votes at all, and the rest of the analysis is untouched.
process.env.POKECA_AI_GOOD_VOTES='off';
const off=analyze([gvRecord('gvote-a-00000001',koSpec),gvRecord('gvote-a-00000002',koSpec)],compat,compat.basePolicy);
assert.equal(off.audit.aiGoodVotes.enabled,false);
assert.equal(off.audit.aiGoodVotes.keys,0);
assert.equal(off.audit.aiGoodVotes.appliedKeys.length,0);
delete process.env.POKECA_AI_GOOD_VOTES;
// Verified good plays inside lost matches count negative.
const lost=analyze([gvRecord('gvote-a-00000001',koSpec,{ending:'loss'}),gvRecord('gvote-a-00000002',koSpec,{ending:'loss'})],compat,compat.basePolicy);
assert.equal(appliedMap(lost).get(attackKey),-1);
// The per-key cap: six won matches would sum to 3, capped at 2.
const six=analyze([1,2,3,4,5,6].map(i=>gvRecord('gvote-a-0000000'+i,koSpec)),compat,compat.basePolicy);
assert.equal(appliedMap(six).get(attackKey),2);
// Evolve-and-attack also votes for the enabling evolve decision.
const evoSpec=[{turn:1,type:'evolve',card:9003},{turn:1,type:'attack_turn',card:9003,target:[0,0,8001],dec:{nextOwnPrizes:5}}];
const evo=analyze([gvRecord('gvote-e-00000001',evoSpec),gvRecord('gvote-e-00000002',evoSpec)],compat,compat.basePolicy);
assert.equal(evo.audit.aiGoodVotes.enabling,2);
assert.equal(appliedMap(evo).get(JSON.stringify({race:'even',space:'open',to:'evolve'})),1);
// Disruption: 'supported' votes at half strength; 'weakened' never votes.
const quiet={totalActions:1,actions:[{seq:1,turn:2,type:'end_turn',card:0,move:null,targets:[],effectCount:0,effects:[]}]};
const loud={totalActions:1,actions:[{seq:1,turn:2,type:'attack_turn',card:8001,move:0,targets:[[1,0,9003]],effectCount:2,
 effects:[['DAMAGE',null,[1,0,9003],100,0],['knockout',null,[1,0,9003],0,0]]}]};
const disSpec=[{turn:1,type:'play_item',dec:{legalTypes:['play_item','play_supporter']}},
 {turn:1,type:'play_supporter',card:9001,dec:{reasonCode:'disrupt'}},{turn:1,type:'end_turn'}];
const dis=analyze([gvRecord('gvote-d-00000001',disSpec,{humanPublic:quiet}),gvRecord('gvote-d-00000002',disSpec,{humanPublic:quiet})],compat,compat.basePolicy);
assert.equal(appliedMap(dis).get(JSON.stringify({race:'even',space:'open',to:'play_supporter'})),0.5);
const disWeak=analyze([gvRecord('gvote-d-00000001',disSpec,{humanPublic:loud}),gvRecord('gvote-d-00000002',disSpec,{humanPublic:loud})],compat,compat.basePolicy);
assert.equal(disWeak.audit.aiGoodVotes.voting,0);
// Decisive effect: human support for {even, open, play_supporter} is
// split 1-1 (net 0), so no rule derives on human votes alone; the AI
// disruption votes above tip the same key to net 0.5 and the rule
// appears, flagged as AI-backed rather than human-backed.
const hSpec=[{turn:1,type:'end_turn'}];
const hPub={totalActions:1,actions:[{seq:1,turn:2,type:'play_supporter',card:8001,move:null,targets:[],effectCount:0,effects:[]}]};
const mixed=[gvRecord('gvote-d-00000001',disSpec,{humanPublic:quiet}),gvRecord('gvote-d-00000002',disSpec,{humanPublic:quiet}),
 gvRecord('gvote-h-00000001',hSpec,{ending:'loss',humanPublic:hPub}),gvRecord('gvote-h-00000002',hSpec,{ending:'win',humanPublic:hPub})];
const tipped=analyze(mixed,compat,compat.basePolicy);
const tippedRule=tipped.ranked.find(e=>e.rule.to==='play_supporter'&&e.rule.from==='play_item');
assert(tippedRule);assert.equal(tippedRule.aiGoodNet,0.5);assert.equal(tippedRule.humanSupport,false);assert.equal(tippedRule.aiGoodSupport,true);
process.env.POKECA_AI_GOOD_VOTES='off';
const untipped=analyze(mixed,compat,compat.basePolicy);
assert(!untipped.ranked.find(e=>e.rule.to==='play_supporter'&&e.rule.from==='play_item'));
delete process.env.POKECA_AI_GOOD_VOTES;
console.log('PASS AI good-play votes (corroboration, half weight, cap, evolve attribution, decisive tip)');

// Synthetic approval evidence only. Exercise the real offline proposal, Worker,
// pin and bundled engine together across a generation boundary.
{
 const old=JSON.parse(fs.readFileSync(featureDir+'candidate.json'));
 const prior=storage(async(sql,params)=>db.prepare(sql).all(...params),old,onlineKey);
 const oldVersion=await prior.install(old,old.basePolicy,{...quickEvidence(old,quickGames),incumbent:old.basePolicy});
 db.prepare('DELETE FROM approved_learning_policy WHERE engine_version=?').run(compat.engineVersion);
 const next=await proposal(adapter);
 assert.equal(next.analysis.revalidate,oldVersion);
 assert.deepEqual(next.analysis.candidate,profile);
 assert.equal(next.baseline.model,null);
 // Real proposal from an isolated copy with exactly one research-only
 // source edit. Neither the engine/worker, model, input rows, settings,
 // previous approval nor tournament decks change. A completed result from
 // the earlier code must not be found at the new candidate-id filename.
 const temp=fs.mkdtempSync(join(tmpdir(),'pokeca-management-version-'));
 const root=process.cwd(), copyResearch=join(temp,'research/shared-learning');
 const originalStd=process.env.POKECA_STANDARD_CANDIDATE_DIR;
 const originalAnchor=process.env.POKECA_ANCHOR_DIR;
 try{
  fs.mkdirSync(copyResearch,{recursive:true});
  for(const name of fs.readdirSync('research/shared-learning'))
   if(/\.(?:mjs|cjs)$/.test(name)||name==='training-tournament-decks.json')fs.copyFileSync(join('research/shared-learning',name),join(copyResearch,name));
  for(const name of ['ui','ops','tests'])fs.symlinkSync(join(root,name),join(temp,name),'dir');
  fs.symlinkSync(join(root,'research/teacher-ai'),join(temp,'research/teacher-ai'),'dir');
  fs.symlinkSync(join(root,'research/prebattle-input.json'),join(temp,'research/prebattle-input.json'));
  assert.equal(researchSourceVersion({root:temp}),RESEARCH_SOURCE_VERSION);
  const deckManifest=join(copyResearch,'training-tournament-decks.json'),deckBytes=fs.readFileSync(deckManifest);
  fs.appendFileSync(deckManifest,'\n');assert.notEqual(researchSourceVersion({root:temp}),RESEARCH_SOURCE_VERSION);fs.writeFileSync(deckManifest,deckBytes);
  fs.appendFileSync(join(copyResearch,'pro-detector.mjs'),'\n// detector revision fingerprint fixture\n');
  const bumpedSource=researchSourceVersion({root:temp});
  assert.notEqual(bumpedSource,RESEARCH_SOURCE_VERSION);
  const imported=await import(pathToFileURL(join(copyResearch,'pro-cycle.mjs')).href);
  const changed=await imported.proposal(adapter);
  assert.equal(changed.baseline.version,next.baseline.version);
  assert.equal(changed.input,next.input);
  assert.deepEqual(changed.analysis.candidate,next.analysis.candidate);
  assert.notEqual(changed.id,next.id);
  fs.writeFileSync(join(temp,next.id+'.live.json'),'{}');
  assert.equal(fs.existsSync(join(temp,changed.id+'.live.json')),false);
  // The same source-only revision invalidates Standard's already-checked
  // cache too, even when candidate/anchor/engine/baseline do not change.
  const stdDir=join(temp,'std'),anchorDir=join(temp,'anchor');
  fs.mkdirSync(stdDir);fs.mkdirSync(join(anchorDir,'ui'),{recursive:true});
  fs.copyFileSync('ui/engine.bundle.js',join(anchorDir,'ui/engine.bundle.js'));
  fs.writeFileSync(join(stdDir,'candidate.json'),JSON.stringify(stdModel));
  process.env.POKECA_STANDARD_CANDIDATE_DIR=stdDir;
  process.env.POKECA_ANCHOR_DIR=anchorDir;
  const standardOld=await standardProposal(async(sql,params)=>db.prepare(sql).all(...params),temp);
  const importedStandard=await import(pathToFileURL(join(copyResearch,'standard-cycle.mjs')).href);
  const standardNew=await importedStandard.standardProposal(async(sql,params)=>db.prepare(sql).all(...params),temp);
  assert.equal(standardNew.input,standardOld.input);
  assert.deepEqual(standardNew.candidate,standardOld.candidate);
  assert.equal(standardNew.current.version,standardOld.current.version);
  assert.notEqual(standardNew.id,standardOld.id);
  fs.writeFileSync(join(temp,'standard-'+standardOld.id+'.live.json'),'{}');
  assert.equal(fs.existsSync(join(temp,'standard-'+standardNew.id+'.live.json')),false);
  // Loaded code with a modified checkout is stopped, rather than using
  // stale Node import cache while claiming it was the new version.
  fs.appendFileSync(join(copyResearch,'pro-detector.mjs'),'\n// update while running\n');
  await assert.rejects(()=>imported.proposal(adapter),/stop and restart/);
  await assert.rejects(()=>importedStandard.standardProposal(async(sql,params)=>db.prepare(sql).all(...params),temp),/stop and restart/);
  assert.equal((await prior.current()).version,oldVersion);
  console.log('PASS research-only source change invalidates both live-result IDs; stale loaded code stops; previous approval preserved');
 }finally{
  if(originalStd===undefined)delete process.env.POKECA_STANDARD_CANDIDATE_DIR;else process.env.POKECA_STANDARD_CANDIDATE_DIR=originalStd;
  if(originalAnchor===undefined)delete process.env.POKECA_ANCHOR_DIR;else process.env.POKECA_ANCHOR_DIR=originalAnchor;
  fs.rmSync(temp,{recursive:true,force:true});
 }
 assert.equal((await loadManifest(teacher)).status,204);
 const record=JSON.parse(fs.readFileSync(featureDir+'training.jsonl','utf8').split('\n')[0]);
 record.aiVersion=hash('pro:'+old.engineVersion+':'+oldVersion);
 assert.equal(analyze([record],compat,compat.basePolicy).audit.pro,0);
 const lineage=new Map((await adapter.history()).map(h=>[h.model.engineVersion,h.aiVersion]));
 assert.equal(analyze([record],compat,compat.basePolicy,null,lineage).audit.pro,1);
 assert.equal(analyze([{...record,engineVersion:hash('unrelated')}],compat,compat.basePolicy,null,lineage).audit.pro,0);
 await assert.rejects(()=>adapter.install(profile,compat.basePolicy,quickEvidence(profile,nineOne)),/benchmark rejected/);
 assert.equal((await loadManifest(teacher)).status,204);
 const live=createApprovedRuntime({compatibility:teacher,loadManifest,idle:()=>true});
 await live.refresh();live.begin('pending');
 await adapter.install(next.analysis.candidate,compat.basePolicy,{...quickEvidence(profile,quickGames),analysis:next.analysis});
 assert.equal((await prior.current()).version,oldVersion);
 await live.refresh();
 const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
 globalThis.Pokeca=E;
 const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
 let n=1;
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 let {game}=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 let checked=false;
 for(let i=0;i<3;i++){
  const result=await E.chooseAndDispatch(port,game.turnPlayer,async q=>{
   if(i<2)return E.chooseStrategicCandidate(q,false);
   const tool=q.legalActions.find(a=>a.type==='attach_tool');
   const bench=q.legalActions.find(a=>a.type==='bench_basic');
   const hand=q.observation.players.find(p=>p.id===q.observation.turnPlayer).hand;
   assert.equal(hand.find(c=>c.id===bench.cardId).name,'Nのゾロア');
   assert(hand.some(c=>c.name==='Nのゾロアークex'));
   assert.equal(live.choose('pending',q,tool,{}),tool);
   live.finish('pending');live.begin('next');
   const trace={};
   const pick=live.choose('next',q,tool,{},trace);
   assert.equal(pick,bench);
   assert.equal(trace.reason,'applied');assert.equal(trace.policy,v5);
   assert.equal(live.choose('next',q,bench,{}),bench);
   assert.equal(live.choose('next',q,tool,{privateEvaluated:true}),tool);
   assert.equal(live.choose('next',q,tool,{},trace,0),tool);
   checked=true;
   return pick;
  });
  assert(result.ok);
 }
 assert(checked);
 delete globalThis.Pokeca;
 console.log('PASS verified history, failed gate isolation, next-match evolution setup and retained good move');
}

// Outcome-only observations must never penalize a decision: even if
// multiple different matches end with an unused Bench or Energy, there
// was no legal alternative replay and the decision may be justified.
{
 const {detectRecord}=await import('../research/shared-learning/pro-detector.mjs');
 const {readMatch}=await import('../research/shared-learning/pro-matchread.mjs');
 const spec=[
  {turn:1,type:'bench_basic',card:9001},
  {turn:3,type:'bench_basic',card:9001},
  {turn:3,type:'bench_basic',card:9002},
  {turn:5,type:'evolve',card:9004,target:[1,3,9002]},
  {turn:5,type:'attach_energy',card:9005,target:[1,0,9003]},
 ];
 const mk=id=>{
  const p=gvRecord(id,spec,{ending:'loss'});
  p.opening.analysis[1].effects.push([9002,0,['basic_pattern'],['ダメージ']]);
  p.trace=[
   [1,1,[6,[8001,0,0,0]],[6,[9003,0,0,0]]],
   [2,0,[6,[8001,0,0,0]],[6,[9003,0,0,0],[9001,0,0,0]]],
   [3,1,[6,[8001,0,0,0]],[6,[9003,0,0,0],[9001,0,0,0]]],
   [4,0,[6,[8001,0,0,0]],[6,[9003,0,0,0],[9001,0,0,0],[9001,0,0,0],[9002,0,0,0]]],
   [5,1,[6,[8001,0,0,0]],[6,[9003,0,0,0],[9001,0,0,0],[9001,0,0,0],[9002,0,0,0]]],
   [6,0,[6,[8001,0,0,0]],[6,[9003,1,0,0],[9001,0,0,0],[9001,0,0,0],[9004,0,0,0]]],
  ];
  return p;
 };
 const a=mk('review-000000001'),b=mk('review-000000002');
 const d=detectRecord(a);
 assert.equal(d.flags.length,0);
 assert.deepEqual(d.reviewFlags.filter(f=>f.print===9001).map(f=>f.contextIdx),[0,1]);
 assert.equal(d.reviewFlags.find(f=>f.print===9002).reason,'evolution_observed');
 assert.equal(d.reviewFlags.find(f=>f.print===9003).reason,'unused_attack_energy_outcome_only');
 assert.equal(readMatch(a).counts.aiBad,0);
 assert.equal(readMatch(a).counts.aiReview,4);
 const audit=analyze([a,b],compat,compat.basePolicy).audit;
 assert.equal(audit.pro,2);
 assert.equal(audit.detector.deductions.totalWeight,0);
 assert.equal(audit.detector.reviewByPattern.a_benched_no_work,6);
 assert.equal(audit.detector.reviewByPattern.b_wasted_energy,2);
 // An opening field occurrence without a matching decision is not
 // attributed to decision zero. Keep confirmed independent flags.
 const c=mk('review-000000003');
 c.trace[0][3].push([9006,0,0,0]);
 c.trace.slice(1).forEach(s=>s[3].push([9006,0,0,0]));
 const opening=detectRecord(c).reviewFlags.find(f=>f.print===9006);
 assert.equal(opening.contextIdx,-1);
 const confirmed=gvRecord('review-000000004',[{turn:1,type:'play_supporter',card:9010}]);
 confirmed.opening.analysis[1].effects.push([9010,0,['basic_pattern'],['ダメージ変更']]);
 assert.equal(detectRecord(confirmed).flags[0].pattern,'c_zero_effect_supporter');
 assert.equal(readMatch(confirmed).counts.aiBad,1);
 console.log('PASS outcome-only Bench/energy review is separated from confirmed flags and deductions');
}

// A bench attacker with sufficient Energy COUNT is not proof that the
// AI could retreat to it and legally attack. An observed retreat
// opportunity remains visible, but cannot trigger deduction learning.
{
 const {detectRecord}=await import('../research/shared-learning/pro-detector.mjs');
 const {readMatch}=await import('../research/shared-learning/pro-matchread.mjs');
 const mk=(id,legalTypes)=> {
  const p=gvRecord(id,[{turn:3,type:'end_turn',dec:{legalTypes}}],{ending:'loss'});
  p.trace=[
   [3,1,[6,[8001,0,0,0]],[6,[9001,0,0,0],[9003,1,0,0]]],
   [4,0,[6,[8001,0,0,0]],[6,[9001,0,0,0],[9003,1,0,0]]]];
  return p;
 };
 const immobile=mk('retreat-review-0001',['end_turn']);
 const movable=mk('retreat-review-0002',['end_turn','retreat']);
 for(const [p,legal,reason] of [[immobile,false,'no_legal_retreat_at_end'],[movable,true,'legal_retreat_opportunity_unverified_attack']]){
  const result=detectRecord(p);
  assert(!result.flags.some(f=>f.pattern==='d_ready_attacker_not_brought_out'));
  const review=result.reviewFlags.find(f=>f.pattern==='d_ready_attacker_not_brought_out');
  assert.equal(review?.legalRetreat,legal);
  assert.equal(review?.reason,reason);
  assert.equal(review?.contextIdx,0);
  assert.equal(readMatch(p).counts.aiBad,0);
 }
 const audit=analyze([immobile,movable],compat,compat.basePolicy).audit;
 assert.equal(audit.detector.reviewByPattern.d_ready_attacker_not_brought_out,2);
 assert.equal(audit.detector.deductions.totalWeight,0);
 console.log('PASS retreat availability is distinguished without claiming a legal attack');
}
