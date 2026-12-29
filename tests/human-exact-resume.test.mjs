import assert from 'node:assert/strict';
import {createLearningClient} from '../ui/learning-client.mjs';
const payload={schema:2,matchId:'a'.repeat(64),engineVersion:'b'.repeat(64),aiVersion:'c'.repeat(64)};
const row={id:payload.matchId,payload,review:true,localReview:null,finishedAt:1};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
let reviews=0,posts=0,online=false,interrupt=true,now=100,revision=0;
const store={pending:async()=>row.payload?[{...row}]:[],archive:async()=>new Blob(['mock']),recentReviews:async()=>[],
 reviewResult:async(id,report,p)=>{assert.equal(id,row.id);assert.equal(report.revision,++revision);row.localReview=report;row.review=!report.complete;row.payload=p;return true;},
 ack:async()=>{row.payload=null;},stats:async()=>({})};
const fetcher=async(url,opt)=>{if(url.pathname.endsWith('/status'))return new Response(JSON.stringify({enabled:true,schema:2}),{status:200});posts++;assert.deepEqual(JSON.parse(opt.body),payload);if(!online)throw Error('offline');return new Response('{"status":"stored"}',{status:201});};
globalThis.Worker=class{
 postMessage(data){reviews++;const old=data.previous?.revision??0;
  if(old===1&&interrupt){queueMicrotask(()=>this.onerror());return;}
  queueMicrotask(()=>this.onmessage({data:{payload,localReview:{revision:old+1,complete:old===1,positions:[{seq:1,status:'good'}]}}}));
 }terminate(){}
};
const make=()=>createLearningClient({store,storage,origin:'https://pokeca-play-table.pages.dev',fetcher,idle:()=>true,now:()=>now});
let client=make();assert.equal((await client.flush()).status,'retained');assert.equal(revision,1);assert.equal(posts,0);
interrupt=false;client=make();assert.equal((await client.flush()).status,'retained');assert.equal(revision,2);assert.equal(posts,1);assert.equal(row.review,false);
online=true;now+=300001;client=make();assert.equal((await client.flush()).sent,1);assert.equal(reviews,3);assert.equal(posts,2);assert.equal(revision,2);assert.equal((await client.flush()).status,'empty');
delete globalThis.Worker;
console.log('PASS interrupted review resumes from committed revision; network retry no duplicate analysis; local evidence never posted');
