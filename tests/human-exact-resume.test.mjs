import assert from 'node:assert/strict';
import {createLearningClient} from '../ui/learning-client.mjs';
const payload={schema:2,matchId:'a'.repeat(64),engineVersion:'b'.repeat(64),aiVersion:'c'.repeat(64)};
const row={id:payload.matchId,payload,prepare:false,review:true,localReview:null,finishedAt:1,engineVersion:payload.engineVersion};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
let reviews=0,posts=0,online=true,interrupt=true,now=100,revision=0;
const store={pending:async()=>row.payload?[{...row}]:[],reviewQueue:async()=>row.review?[{...row}]:[],archive:async()=>new Blob(['mock']),recentReviews:async()=>[],
 reviewResult:async(id,report)=>{assert.equal(id,row.id);assert.equal(report.revision,++revision);row.localReview=report;row.review=!report.complete;return true;},
 ack:async()=>{row.payload=null;},stats:async()=>({})};
const fetcher=async(url,opt)=>{if(url.pathname.endsWith('/status'))return new Response(JSON.stringify({enabled:true,schema:2}),{status:200});posts++;assert.deepEqual(JSON.parse(opt.body),payload);if(!online)throw Error('offline');return new Response('{"status":"stored"}',{status:201});};
globalThis.Worker=class{
 postMessage(data){reviews++;assert.equal(data.mode,'review');const old=data.revision;
  if(old===1&&interrupt){queueMicrotask(()=>this.onerror());return;}
  queueMicrotask(()=>this.onmessage({data:{localReview:{matchId:row.id,engineVersion:row.engineVersion,version:2,revision:old+1,complete:old===1,positions:[{seq:1,status:old===1?'good':'pending'}]}}}));
 }terminate(){}
};
const make=()=>createLearningClient({store,storage,origin:'https://pokeca-play-table.pages.dev',fetcher,idle:()=>true,now:()=>now});
let client=make();assert.equal((await client.flush()).sent,1);assert.equal(row.payload,null);assert.equal(posts,1);
await client.reviewPending();assert.equal(revision,1);assert.equal(row.review,true);
interrupt=false;client=make();online=false;
assert.equal((await client.reviewPending()).status,'complete');assert.equal(revision,2);assert.equal(row.review,false);assert.equal(posts,1);
assert.equal((await client.flush()).status,'empty');
// Inverse failure: upload fails while local review finishes; retry is one
// identical shared payload; learning never rewrites the upload row.
row.payload=payload;row.review=true;row.localReview=null;revision=0;
assert.equal((await client.flush()).status,'retained');await client.reviewPending();assert.equal(revision,2);assert.equal(row.payload,payload);
online=true;now+=300001;client=make();assert.equal((await client.flush()).sent,1);assert.equal(row.payload,null);assert.equal(posts,3);assert.equal(row.review,false);
delete globalThis.Worker;
console.log('PASS independent upload/review, ack retains cursor, review resumes offline, failed upload retries without replay or private evidence');
