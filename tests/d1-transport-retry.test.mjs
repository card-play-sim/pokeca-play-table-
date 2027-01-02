import assert from 'node:assert/strict';
import {d1Retry,retryClass} from '../ops/d1-transport-retry.mjs';
import {d1Query} from '../research/shared-learning/pro-store.mjs';
const env={CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),POKECA_D1_ID:'b'.repeat(36),CLOUDFLARE_API_TOKEN:'test-token',POKECA_FREE_D1:'1'};
const base='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/d1/database/'+env.POKECA_D1_ID;
const errors=()=>new TypeError('fetch failed');
const opts=(sql,params=[])=>({method:'POST',redirect:'error',body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(15000)});
const reply=()=>new Response(JSON.stringify({success:true,result:[{success:true,results:[{n:73}]}]}),{status:200});
const tests=[];
async function check(name,fn){await fn();tests.push(name)}
await check('actual d1Query read resumes after transient failure',async()=>{
 let calls=0,read=0,events=[];
 const original=globalThis.fetch;
 try{
  globalThis.fetch=d1Retry(async(url,o)=>{
   calls++;
   assert.equal(o.headers.Authorization,'Bearer test-token');
   if(url===base)return new Response(JSON.stringify({success:true,result:{name:'pokeca-learning'}}));
   assert.equal(JSON.parse(o.body).sql,'SELECT 73 AS n');
   if(++read<=2)throw errors();
   return reply();
  },{env,wait:async()=>{},report:e=>events.push(e)});
  const q=await d1Query(env);
  assert.deepEqual(await q('SELECT 73 AS n',[]),[{n:73}]);
  assert.equal(calls,4);
  assert.deepEqual(events,[{d1Retry:'read',cause:'fetch_failed',attempt:1},{d1Retry:'read',cause:'fetch_failed',attempt:2}]);
 }finally{globalThis.fetch=original}
});
await check('read recovers on 503 and timeout',async()=>{
 let n=0;const f=d1Retry(async(u,o)=>{n++;if(n===1)return new Response('temporary',{status:503});if(n===2)throw new DOMException('timeout','TimeoutError');return reply()},{env,wait:async()=>{}});
 assert.equal((await f(base+'/query',opts('SELECT 1'))).status,200);assert.equal(n,3);
});
await check('three attempts only',async()=>{
 let n=0;const f=d1Retry(async()=>{n++;throw errors()},{env,wait:async()=>{}});
 await assert.rejects(f(base+'/query',opts('SELECT 1')),/D1 transport exhausted read fetch failed/);assert.equal(n,3)
});
await check('authorization refusal not retried',async()=>{
 let n=0;const f=d1Retry(async()=>{n++;return new Response('',{status:403})},{env,wait:async()=>{}});
 assert.equal((await f(base+'/query',opts('SELECT 1'))).status,403);assert.equal(n,1);
});
await check('long rate-limit honored without retry',async()=>{
 let n=0;const f=d1Retry(async()=>{n++;return new Response('',{status:429,headers:{'Retry-After':'60'}})},{env,wait:async()=>{}});
 assert.equal((await f(base+'/query',opts('SELECT 1'))).status,429);assert.equal(n,1);
});
await check('approval writes and multiple statements never retried',async()=>{
 let n=0;const f=d1Retry(async()=>{n++;throw errors()},{env,wait:async()=>{}});
 await assert.rejects(f(base+'/query',opts('INSERT INTO approved_learning_policy VALUES (?)',[1])),/uncertain write/);
 await assert.rejects(f(base+'/query',opts('SELECT 1; DELETE FROM learning_matches')),/uncertain write/);assert.equal(n,2);
});
await check('owner-fenced renewal and release safe to retry',async()=>{
 for(const [sql,params,kind] of [
 ['UPDATE learning_cycle_control SET lease_until=unixepoch()+? WHERE regulation=? AND owner=? AND paused=0 AND lease_until>unixepoch()',[1800,'H/I/J','owner'],'heartbeat'],
 ["UPDATE learning_cycle_control SET owner='',lease_until=0 WHERE regulation=? AND owner=?",['H/I/J','owner'],'release']]){
  let calls=0;const options=opts(sql,params);assert.equal(retryClass(base+'/query',options,base),kind);
  const f=d1Retry(async()=>{if(++calls===1)throw errors();return reply()},{env,wait:async()=>{}});
  assert.equal((await f(base+'/query',options)).status,200);assert.equal(calls,2)
 }
});
await check('unrelated URLs, disabled mode and caller abort never retried',async()=>{
 let n=0;const f=d1Retry(async()=>{n++;throw errors()},{env,wait:async()=>{}});
 await assert.rejects(f('https://example.com/query',opts('SELECT 1')),/fetch failed/);
 const off=d1Retry(async()=>{n++;throw errors()},{env:{...env,POKECA_FREE_D1:'0'},wait:async()=>{}});
 await assert.rejects(off(base+'/query',opts('SELECT 1')),/fetch failed/);
 const aborted=d1Retry(async()=>{n++;throw new DOMException('cancelled','AbortError')},{env,wait:async()=>{}});
 await assert.rejects(aborted(base+'/query',opts('SELECT 1')),e=>e.name==='AbortError');assert.equal(n,3)
});
console.log(JSON.stringify({passed:tests.length,tests}));
