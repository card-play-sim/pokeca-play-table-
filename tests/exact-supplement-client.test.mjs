// Same finishSource fixture as Chromium, actual client and gate, local SQLite.
// Memory adapter is deliberate: Chromium verifies real IndexedDB separately.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {createLearningClient,advanceExactOutbox} from '../ui/learning-client.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {finishSource} from './exact-supplement-source-fixture.mjs';
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));db.exec(fs.readFileSync('worker/learning-exact-supplements.sql','utf8'));
const ctx={module:{exports:{}},crypto,URL,TextEncoder,TextDecoder,Request,Response,Headers,console,setTimeout};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),ctx);
const gate=ctx.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'local-fixture-only',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){const q=db.prepare(s);return {bind(...p){return {first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})};}};}}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env),cookie=login.headers.get('Set-Cookie').split(';')[0];
let row,acked=false,idle=true,dropReply=false;
const store={save:async r=>{row=r;return 'queued';},pending:async()=>row?.payload?[{...row}]:[],
 ack:async()=>{row.payload=null;return true;},tacticalPending:async()=>row?.tactical?.status==='pending'?{...row}:null,
 tacticalCommit:async(id,expected,next)=>{assert.equal(id,row.id);assert.deepEqual(expected,row.tactical);row.tactical=next;return true;},
 supplementPending:async()=>!row?.payload&&!acked&&row?.tactical?.status==='done'&&row.tactical.exact?{id:row.id,chunk:0,group:row.tactical.exact}:null,
 ackSupplement:async(id,chunk,g)=>{assert.equal(id,row.id);assert.equal(chunk,0);assert.deepEqual(g,row.tactical.exact);acked=true;return true;}};
const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),b=>b.toString(16).padStart(2,'0')).join('');
const PAIR=[[2,3,2,1,2,1,3,0,0,0,0,0],[2,3,2,1,1,1,3,0,0,0,0,0],[[2,[[2,1,1]]],[2,[[2,1,1]]]]];
// Checkpoints must not revise or duplicate an already transmitted chunk.
const head={src:'source-test',eng:'c'.repeat(64),base:'d'.repeat(64),decks:['a'.repeat(64),'b'.repeat(64)]};
const pair2=structuredClone(PAIR);pair2[0][10]=pair2[1][10]=1;
const pair3=structuredClone(PAIR);pair3[0][10]=pair3[1][10]=2;
let out=advanceExactOutbox([], {...head,pairs:[PAIR,pair2],bad:[1]});
assert.equal(out.length,1);assert.deepEqual(out[0].pairs,[pair2]);assert.deepEqual(out[0].bad,[0]);
const frozen=JSON.stringify(out[0]);
out=advanceExactOutbox(out,{...head,pairs:[PAIR,pair2,pair3],bad:[1,2]});
assert.equal(out.length,2);assert.equal(JSON.stringify(out[0]),frozen);
out=advanceExactOutbox(out,{...head,pairs:[pair3,PAIR,pair2],bad:[0,1,2]},true);
assert.equal(out.length,3);assert.equal(JSON.stringify(out[0]),frozen);
assert.deepEqual(advanceExactOutbox(out,{...head,eng:'e'.repeat(64),pairs:[PAIR],bad:[0]},true),out);
assert.deepEqual(advanceExactOutbox(out,{...head,pairs:[PAIR,pair2,pair3],bad:[0,1,2]},true),out);
const source=()=>db.prepare('SELECT payload,digest FROM learning_matches').get();
const tally=()=>db.prepare('SELECT (SELECT COUNT(*) FROM learning_matches) AS matches,(SELECT COUNT(*) FROM learning_exact_supplements) AS supplements,(SELECT SUM(writes) FROM learning_daily) AS writes').get();
const make=()=>createLearningClient({store,storage,origin,idle:()=>idle,
 tacticalCompatibility:()=>({build:'267',engineVersion:'c'.repeat(64)}),
 tacticalWorkerFactory:()=>({terminate(){},postMessage(data){(async()=>{
  const p=JSON.parse(source().payload),decks=await Promise.all(p.opening.decks.map(d=>sha(JSON.stringify(d))));
  this.onmessage({data:{id:data.id,status:'shadow_only',approved:false,complete:true,checkpoint:{cursor:1},evidence:[],exactPairs:[PAIR],exactBad:[0],exactDecks:decks,exactEng:p.engineVersion,exactBase:p.aiVersion}});
 })().catch(e=>this.onerror(e));}}),
 fetcher:async(url,o)=>{
  const r=await gate.fetch(new Request(url,{...o,headers:{...o.headers,Cookie:cookie,Origin:origin}}),env);
  if(dropReply&&url.pathname.endsWith('/records')&&JSON.parse(o.body).kind==='exact_supplement'){dropReply=false;assert.equal(r.status,201);throw Error('lost accepted reply');}
  return r;
 }});
let client=make();assert(await client.authorize());
assert(await finishSource(client,store,v=>idle=v));
assert.equal(row.payload.trace[0][0],2);assert(validate(JSON.parse(JSON.stringify(row.payload))));
assert.equal((await client.flush()).sent,1);const original=source();
assert.deepEqual({...tally()},{matches:1,supplements:0,writes:1});
dropReply=true;assert.equal((await client.tacticalTick()).status,'done');
for(let i=0;i<200&&dropReply;i++)await new Promise(r=>setTimeout(r,10));
assert.equal(dropReply,false);await new Promise(r=>setTimeout(r,25));
assert.deepEqual({...tally()},{matches:1,supplements:1,writes:2});assert(!acked);assert.deepEqual(source(),original);
client.pause(true);client=make();client.pause(false);assert(await client.authorize());
const retried=await client.flush();assert.equal(retried.supplementSent,1);assert.equal(retried.sent,0);
assert(acked);assert.deepEqual({...tally()},{matches:1,supplements:1,writes:2});assert.deepEqual(source(),original);
assert.equal((await client.flush()).status,'empty');client.pause(true);
console.log(JSON.stringify({sameBrowserFixture:true,originalStored:true,traceTurn:2,nextGame:false,supplements:1,writes:2,lostResponseRetried:true,originalDigestUnchanged:true,memoryAdapter:true}));
