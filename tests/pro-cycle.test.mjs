// In-memory D1 adapter. Simulated gate results below only exercise the reject
// paths and the next-match contract; never use this fixture as evidence.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import vm from 'node:vm';
import {storage} from '../research/shared-learning/pro-store.mjs';
import {proposal,runQualityGames} from '../research/shared-learning/pro-cycle.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {assess} from '../research/shared-learning/pro-evidence.mjs';
import {assessRule} from '../research/shared-learning/pro-evidence.mjs';
import {ruleKey} from '../research/shared-learning/learning-rules.mjs';
import {attributeRuleChanges} from '../research/shared-learning/pro-match.mjs';
import {standardStorage,standardCompat} from '../research/shared-learning/standard-store.mjs';
import {assessStandardCheck} from '../research/shared-learning/standard-evidence.mjs';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {compat,hash,onlineKey} from '../research/shared-learning/pro-match.mjs';
import {createApprovedRuntime,approvedProfileLoader,proCompatibility,verifyApprovedProfile,experiencePair,validProModel} from '../ui/learning-policy-runtime.mjs';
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
const quickEvidence=(candidate,rows)=>({analysis:{candidate},start:0,games:rows,trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true,stage:'quick'}});
assert.equal(await adapter2.install(model,compat.basePolicy,quickEvidence(model,quickGames)),hash(JSON.stringify(model)));
const nineOne=structuredClone(quickGames);nineOne[0].result='L';
await assert.rejects(()=>adapter2.install(model,compat.basePolicy,quickEvidence(model,nineOne)),/benchmark rejected/);
const evidence=candidate=>({analysis:{candidate},start:0,games,trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true}});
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
const second={...model,rules:[{...model.rules[0],to:3}]};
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
assert.deepEqual(analyze(records,compat,compat.basePolicy).candidate,profile);
const purposeProposal=(await proposal(adapter)).analysis;
assert(purposeProposal.audit.operationHypotheses.length>0);
assert(purposeProposal.candidate.rules.some(r=>r.axis===0),'actual logged operation contrasts must reach the shared candidate');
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
const safetyEvidence=(candidate,rows)=>({analysis:{candidate},start:0,games:rows,trainingIds:[hash('d'),hash('e')],incumbent:compat.basePolicy,decision:{adopt:true,stage:'safety'}});
assert.equal(await adapter3.install(model,compat.basePolicy,safetyEvidence(model,nineOnePro)),hash(JSON.stringify(model)));
const illegalPro=structuredClone(quickGames);illegalPro[0].illegal=1;
await assert.rejects(()=>adapter3.install(model,compat.basePolicy,safetyEvidence(model,illegalPro)),/benchmark rejected/);
console.log('PASS dual-delivery pro safety install (no win/loss gate, floors intact)');

// The new quick runner must not equate a changed decision with a better
// decision. These synthetic counts exercise only the contract, not AI quality.
const qualityGames=nineOnePro.map(g=>({...g,quality:{version:1,deck:g.decks[g.seat==='you'?(g.seed>>1)&1:1-((g.seed>>1)&1)],improved:1,regressed:0,equal:0,unknown:0,trials:[{turn:1,from:'play_item',to:'bench_basic',status:'improved',outcomes:[{direction:1,reasons:['test']},{direction:1,reasons:['test']}]}]}}));
const qualityCheck=rows=>assess(rows,[hash('d'),hash('e')],0,'decision-quality');
assert(qualityCheck(qualityGames).adopt);
assert(qualityCheck(qualityGames.map(g=>({...g,result:'L'}))).adopt,'game outcome cannot invert move quality');
assert(!qualityCheck(quickGames).adopt);
for(const bad of [{improved:0,regressed:1},{improved:0,unknown:1},{improved:0,equal:1,deck:hash('not-the-actor-deck')},{improved:2}]){
 const copy=structuredClone(qualityGames);Object.assign(copy[0].quality,bad);assert(!qualityCheck(copy).adopt);
}
assert(!qualityCheck(qualityGames.map(g=>({...g,quality:{...g.quality,improved:Number(g.quality.deck===hash('a')),equal:Number(g.quality.deck!==hash('a')),trials:g.quality.deck===hash('a')?g.quality.trials:[{turn:1,from:'play_item',to:'bench_basic',status:'equal',outcomes:[{direction:0,reasons:['test']},{direction:0,reasons:['test']}]}]}}))).adopt);
const qualityDb=new DatabaseSync(':memory:');qualityDb.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const qualityAdapter=storage(async(sql,params)=>qualityDb.prepare(sql).all(...params),compat,onlineKey);
const qualityReport={...safetyEvidence(model,qualityGames),gate:'quick-v3-decision-quality',decision:{adopt:true,stage:'decision-quality'}};
await assert.rejects(()=>qualityAdapter.install(model,compat.basePolicy,{...qualityReport,games:quickGames}),/benchmark rejected/);
await assert.rejects(()=>qualityAdapter.install(model,compat.basePolicy,{...qualityReport,decision:{adopt:true,stage:'safety'}}),/benchmark rejected/);
assert.equal(await qualityAdapter.install(model,compat.basePolicy,qualityReport),hash(JSON.stringify(model)));

// Controlled in-memory D1 through the real password-gated policy endpoint
// and the same runtime used by mobile. The quality decision takes effect
// only at the next match; no actual D1 access or real AI strength claim.
const qualityEnv={...env,LEARNING_DB:{prepare(s){const q=qualityDb.prepare(s);return {bind:(...p)=>({first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})})};}}};
const qualityFetch=(u,o)=>gate.fetch(new Request(u,{...o,headers:{...o.headers,Cookie:cookie,Origin:origin}}),qualityEnv);
const qr=createApprovedRuntime({compatibility:teacher,loadManifest:approvedProfileLoader({origin},qualityFetch),idle:()=>idle});
qr.begin('already-started');assert.equal(qr.choose('already-started',input,base,{}),base);
assert.equal((await qr.refresh()).status,'approved');assert.equal(qr.choose('already-started',input,base,{}),base);
qr.finish('already-started');qr.begin('next');assert.equal(qr.choose('next',input,base,{}),alt);

console.log('PASS shared decision-quality proof, per-deck evidence, reject forged or missing counts, no victory gate');

// A refined purpose policy is a new data-only model shape in the EXISTING
// tables, not a new record schema. Exercise both server and browser
// validators with the same input, and the real next-match runtime.
const pf6=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/shared-purpose-operation-positive.json.gz')));
const e6=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const rules6=pf6.rows.map(r=>{const q=e6.getAIPolicyOptions(r.root,r.actor);return experiencePair(q.observation,r.before,r.after,e6);});
const model6={schema:6,...compat,approved:false,rules:rules6};assert(validProModel(model6,compat));
const db6=new DatabaseSync(':memory:');db6.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const store6=storage(async(sql,params)=>db6.prepare(sql).all(...params),compat,onlineKey);
const report6={...qualityReport,analysis:{candidate:model6}};
await assert.rejects(()=>store6.install(model6,compat.basePolicy,{...report6,gate:'quick-v2',decision:{adopt:true,stage:'safety'}}),/benchmark rejected/);
const version6=await store6.install(model6,compat.basePolicy,report6);
const env6={...env,LEARNING_DB:{prepare(s){const q=db6.prepare(s);return {bind:(...p)=>({first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})})};}}};
const fetch6=(u,o)=>gate.fetch(new Request(u,{...o,headers:{...o.headers,Cookie:cookie,Origin:origin}}),env6);
const loader6=approvedProfileLoader({origin},fetch6),res6=await loader6(teacher);assert.equal(res6.status,200);
const manifest6=await res6.json();assert.equal(manifest6.policyVersion,version6);assert(await verifyApprovedProfile(manifest6,teacher));assert.equal(await verifyApprovedProfile(manifest6,{...teacher,teacher:false}),null);
for(const bad of [{...rules6[0],cardId:'private'},{...rules6[0],from:['play_item','PRIVATE',0,'none','more','none']}]){
 assert(!validProModel({...model6,rules:[bad]},compat));
 const json=JSON.stringify({...model6,rules:[bad]}),badVersion=hash(json);
 db6.prepare('INSERT INTO learning_policy_profiles(policy_version,regulation,engine_version,base_policy,model_json) VALUES(?,?,?,?,?)').run(badVersion,compat.regulation,compat.engineVersion,compat.basePolicy,json);
 db6.prepare('UPDATE approved_learning_policy SET policy_version=?').run(badVersion);
 assert.equal((await loader6(teacher)).status,204);
}
db6.prepare('UPDATE approved_learning_policy SET policy_version=?').run(version6);
globalThis.Pokeca=e6;
try{
 const rt6=createApprovedRuntime({compatibility:teacher,loadManifest:loader6,idle:()=>true,gate:()=>null});
 rt6.begin('old');assert.equal((await rt6.refresh()).status,'approved');
 const r=pf6.rows[0],q=e6.getAIPolicyOptions(r.root,r.actor),b=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(r.before)),a=q.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(r.after));
 assert(b&&a);assert.equal(rt6.choose('old',q,b,r.receipt),b);rt6.finish('old');rt6.begin('new');
 assert.equal(rt6.choose('new',q,b,r.receipt),a);
}finally{delete globalThis.Pokeca;}
console.log('PASS shared purpose schema-6 in existing D1 tables and next-match runtime, hidden-field rejection');


const checkpointDir=fs.mkdtempSync(join(tmpdir(),'pokeca-quality-'));
try{
 const file=join(checkpointDir,'checkpoint.json');let calls=0,stop=false;
 const run=async(seed,seat)=>{calls++;if(calls===3)stop=true;return qualityGames.find(g=>g.seed===seed&&g.seat===seat);};
 const opts={base:0,expected:10,identity:'test-quality-identity',file,paused:()=>stop,run};
 assert.equal(await runQualityGames(opts),null);assert.equal(calls,3);
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).games.length,3);
 stop=false;const resumed=await runQualityGames(opts);assert.equal(calls,10);assert.deepEqual(resumed,qualityGames);
 assert(qualityCheck(resumed).adopt);
 await assert.rejects(()=>runQualityGames({...opts,identity:'changed-candidate'}),/incompatible quality checkpoint/);
}finally{fs.rmSync(checkpointDir,{recursive:true,force:true});}
console.log('PASS shared quality cycle resumes at next completed game without duplicated work');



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
const partialReport={analysis:{candidate:origModel},start:0,bases:[0],games:quickGames,trainingIds:[hash('d'),hash('e')],
 incumbent:compat.basePolicy,decision:{adopt:false,stage:'safety',failures:['pro: safety or latency']},
 partial:{keptKeys:[keyA],dropped:[{key:keyB,failures:['pro: rule never fired']}],
  ruleDecisions:{[keyA]:{adopt:true,stage:'rule-safety',rule:keyA}},
  variants:{[keyA]:firedGames}}};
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

const qPartialDb=new DatabaseSync(':memory:');qPartialDb.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const qPartialStore=storage(async(sql,params)=>qPartialDb.prepare(sql).all(...params),compat,onlineKey);
const qVariant=qualityGames.map(g=>({...g,ruleStats:{[keyA]:{fired:1,changed:1,firedTimeouts:0}}}));
const qComposed=qualityGames.map(g=>({...g,seed:g.seed+100000}));
const qPartial={...partialReport,gate:'quick-v3-decision-quality',decision:{adopt:false,stage:'decision-quality'},
 partial:{...partialReport.partial,variants:{[keyA]:qVariant},composedStart:100000,composedGames:qComposed,
 composedDecision:{adopt:true,stage:'decision-quality'}}};
await assert.rejects(()=>qPartialStore.install(composedModel,compat.basePolicy,{...qPartial,partial:{...qPartial.partial,composedGames:[]}}),/benchmark rejected/);
const unsafeComposition=structuredClone(qPartial);unsafeComposition.partial.composedGames[0].quality.regressed=1;
await assert.rejects(()=>qPartialStore.install(composedModel,compat.basePolicy,unsafeComposition),/benchmark rejected/);
assert.equal(await qPartialStore.install(composedModel,compat.basePolicy,qPartial),hash(JSON.stringify(composedModel)));
console.log('PASS new quality gate does not approve an untested combination of individually verified rules');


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
