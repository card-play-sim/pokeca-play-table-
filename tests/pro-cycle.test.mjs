// In-memory D1 adapter. Simulated gate results below only exercise the reject
// paths and the next-match contract; never use this fixture as evidence.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import vm from 'node:vm';
import {storage} from '../research/shared-learning/pro-store.mjs';
import {proposal} from '../research/shared-learning/pro-cycle.mjs';
import {assess} from '../research/shared-learning/pro-evidence.mjs';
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
assert.equal(rows.length,3);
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
assert.equal(analyze(rows,compat,hash('standard:'+engine)).candidate,null);
assert.equal(analysis.audit.compared,3);
for(const values of [null,[0,0,0,0,0],[40,0,2,0,9],[40,-1,0,0,9]]){
 const changed=rows.map(({payload})=>{
  const r=JSON.parse(payload),d=r.decisions[0];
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
 const d=r.decisions[0];d.comparison.paths.reverse();d.comparison.profiles.reverse();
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
const upload=row=>fetcher(origin+'/api/learning/records',{method:'POST',
 headers:{'X-Pokeca-Learning-Device':'d'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify(row)});
const malformed=structuredClone(records[0]);
malformed.decisions.find(d=>d.comparison?.profiles).comparison.profiles[0][0]='private';
assert.equal((await upload(malformed)).status,400);
for(const row of records)assert.equal((await upload(row)).status,201);
db.prepare('DELETE FROM approved_learning_policy').run();
// The saved feature-trial evidence belongs to its historical engine hash.
// A new engine must never silently adopt it. Replay the old evidence against
// its own compatibility identity, and verify the new engine stays isolated.
const historical={regulation:profile.regulation,engineVersion:profile.engineVersion,basePolicy:profile.basePolicy};
const historicalAdapter=storage(async(sql,params)=>db.prepare(sql).all(...params),historical,onlineKey);
assert.deepEqual(analyze(await historicalAdapter.recent(historical.basePolicy),historical,historical.basePolicy).candidate,profile);
if(historical.engineVersion!==compat.engineVersion)assert.equal((await proposal(adapter)).analysis.candidate,null);
const v5=await historicalAdapter.install(profile,historical.basePolicy,{...evidence(profile),incumbent:historical.basePolicy});
assert.equal((await historicalAdapter.current()).version,v5);
assert.equal((await loadManifest({...historical,teacher:true})).status,200);
if(historical.engineVersion!==compat.engineVersion)assert.equal((await loadManifest(teacher)).status,204);
assert.equal((await loadManifest({...compat,engineVersion:engine})).status,204);
console.log('PASS isolated feature policy round trip and invalid profile rejection');
