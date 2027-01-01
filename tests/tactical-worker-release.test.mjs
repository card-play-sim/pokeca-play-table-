import assert from 'node:assert/strict';import fs from 'node:fs';import {execFileSync} from 'node:child_process';import {Worker} from 'node:worker_threads';
import {createLearningClient} from '../ui/learning-client.mjs';
// A resumed mobile game must construct the same configured client. The
// real UI reload/reopen cases also exercise this through the production page.
const mobile=fs.readFileSync(new URL('../ui/mobile.js',import.meta.url),'utf8');
const creation=mobile.split('\n').filter(line=>/(?:learningClient|recorder)=client\.createLearningClient/.test(line));
assert.equal(creation.length,3); // warm, next-match preparation, and restored recorder
assert(creation.every(line=>line.includes('tacticalCompatibility:tacticalReleaseCompatibility')));
const f=JSON.parse(execFileSync(process.execPath,['tests/tactical-browser-fixture.mjs'],{encoding:'utf8',maxBuffer:5_000_000}));
let row={id:'tactical-fixture',blob:new Blob([Buffer.from(f.blob,'base64')]),tactical:null},writes=0,idle=true,fetches=0;
const store={tacticalPending:async()=>row?.tactical?.status==='done'?null:row,tacticalCommit:async(id,expected,next)=>{
 assert.equal(id,row.id);assert.deepEqual(expected,row.tactical);row={...row,tactical:next};writes++;return true;
},pending:async()=>[],stats:async()=>({count:1,pending:0})};
const values=new Map([['pokeca-learning-group-enabled','yes']]),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
let spawned=0;
const create=()=>createLearningClient({store,storage,origin:'https://pokeca-play-table.pages.dev',idle:()=>idle,
 tacticalCompatibility:async()=>({build:'267',engineVersion:f.engineVersion}),
 fetcher:async()=>{fetches++;return new Response(JSON.stringify({enabled:true,schema:2}),{status:200});},
 tacticalWorkerFactory:()=>{
  spawned++;const w=new Worker(new URL('./tactical-worker-node-bootstrap.mjs',import.meta.url),{type:'module'});
  const bridge={postMessage:value=>w.postMessage(value),terminate:()=>w.terminate(),onerror:null,onmessage:null};
  w.on('message',data=>bridge.onmessage?.({data}));w.on('error',()=>bridge.onerror?.());return bridge;
 }});
let c=create();
idle=false;assert.equal((await c.tacticalTick()).status,'paused');assert.equal(spawned,0);
idle=true;let pending=c.tacticalTick();setTimeout(()=>idle=false,50);
assert.equal((await pending).status,'interrupted');assert.equal(writes,0);assert.equal(row.tactical,null);
idle=true;assert.equal((await c.tacticalTick()).status,'pending');assert.equal(writes,1);assert.equal(row.tactical.processed,1);
assert(row.tactical.checkpoint.evidence[0].evaluation.every(x=>x.metrics.length>0));
c.pause(true);storage.setItem('pokeca-learning-paused','no');c=create(); // simulate restart
// The exact stream commits independently after each pass. Restart at a
// durable mid-comparison cursor; interruption may not overwrite it.
const cursor=t=>[t?.checkpoint?.cursor??t?.processed??0,t?.checkpoint?.exactCursor??0,t?.checkpoint?.moveProgress?.nextOffset??0];
const advances=(a,b)=>b[0]>a[0]||b[0]===a[0]&&(b[1]>a[1]||b[1]===a[1]&&b[2]>a[2]);
let cp=cursor(row.tactical),passes=0,restarted=false;
while(row.tactical?.status!=='done'){
 const r=await c.tacticalTick();passes++;
 assert(['pending','done'].includes(r.status),r);
 if(r.status==='pending'){
  const next=cursor(row.tactical);assert(advances(cp,next),JSON.stringify({cp,next}));cp=next;
  if(!restarted&&row.tactical.checkpoint?.moveProgress){
   c.pause(true);storage.setItem('pokeca-learning-paused','no');c=create();
   const before=structuredClone(row.tactical),n=writes;
   const run=c.tacticalTick();setTimeout(()=>idle=false,50);
   assert.equal((await run).status,'interrupted');assert.equal(writes,n);assert.deepEqual(row.tactical,before);
   idle=true;restarted=true;
  }
 }
 assert(passes<500);
}
assert(restarted);assert.equal(row.tactical.evidence.length,1);
assert.equal((await c.tacticalTick()).status,'empty');assert(writes>2);assert.equal(fetches,0,'no server request needed to analyze already-saved match');
const firstWrites=writes;
c.pause(true);assert.equal((await c.tacticalTick()).status,'paused');
// The real finish path calls flush(). Its empty-payload case must schedule
// the local archive processor without any D1 request or manual tick.
row={id:'tactical-fixture-next',blob:row.blob,tactical:null};
storage.setItem('pokeca-learning-paused','no');c=create();
assert.equal((await c.flush()).status,'empty');
// The wait deadline stays generous (240s, not the pre-exact 90s): the
// tick that completes a review now also drives that archive's exact
// move comparisons to completion, which is real added computation.
const deadline=Date.now()+360000;
while(row.tactical?.status!=='done'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,250));
assert.equal(row.tactical?.status,'done');assert.equal(writes,firstWrites*2);assert.equal(fetches,0);
c.pause(true);
console.log(JSON.stringify({moduleWorker:true,interrupted:true,resumed:true,automaticAfterFlush:true,partialCheckpoints:passes,midExactRestart:restarted,evidence:1,DBRequests:0,approved:0}));
