// Exercise the queue boundary. A new match must interrupt analysis without
// sending a partial report or overwriting the queued finished game.
import assert from 'node:assert/strict';
import {createLearningClient,readProArchive} from '../ui/learning-client.mjs';
import {verdict} from '../research/shared-learning/pro-analysis.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
let idle=true,row,stops=0,posted=0,starts=0,started;
const running=new Promise(resolve=>{started=resolve;});
globalThis.Worker=class{
 constructor(){assert(idle);starts++;}
 postMessage({blob,mode,id}){
  assert.equal(mode,'prepare');assert.equal(id,row.id);
  if(starts===1){started();return;}
  assert.equal(blob,row.blob);
  queueMicrotask(()=>this.onmessage({data:{payload:row.payload}}));
 }
 terminate(){stops++;}
};
const store={save:async x=>{row=x;return 'queued';},pending:async()=>row?[{...row}]:[],
 archive:async()=>row.blob,prepareResult:async(id,payload)=>{assert.equal(id,row.id);row={...row,payload,prepare:false};return payload;},ack:async()=>{row=null;}};
const client=createLearningClient({store,storage:{getItem:()=>null,setItem(){}},origin:'https://test.invalid',
 idle:()=>idle,fetcher:async url=>{
  if(url.pathname.endsWith('status'))return Response.json({enabled:true,schema:2});
  assert(idle);posted++;return Response.json({status:'stored'});
 }});
assert(await client.authorize());
const key='a'.repeat(64),tag='pro:'+key;
assert(client.begin('match-a',key,tag));idle=false;
const observation={referenceEffectValidation:true,turnNumber:1,status:'active',turnPlayer:'ai',
 players:['ai','you'].map(id=>({id,prizes:6,bench:[]}))};
const selected={type:'bench_basic'};
client.capture('match-a',{observation,legalActions:[selected,{type:'end_turn'}]},selected,
 {basis:'public_rank',phase:'setup',reason:'develop_attack'});
client.confirmed('match-a',selected,{ok:true},observation);
assert.equal(starts,0);
await client.finish('match-a',{status:'finished',winner:'ai'});
assert(row.prepare&&!row.review&&validate(row.payload));
assert.equal((await readProArchive(row.blob)).decisions.length,1);
assert.equal((await client.flush()).sent,0);
assert.equal(starts,0);
idle=true;
const flushing=client.flush();
await running;
idle=false;assert(client.begin('match-b',key,tag));
assert.equal((await flushing).sent,0);
assert.equal(stops,1);assert.equal(posted,0);
assert(row);
idle=true;
assert.equal((await client.flush()).sent,1);
assert.equal(stops,2);assert.equal(posted,1);
assert.equal(row,null);
const baseline=[[0,0,0,0,0,0,1,1,3],[0,0,1,0,0,0,4,1,4]];
const best=baseline.map(v=>[4,...v.slice(1)]);
assert.equal(verdict(best,baseline),1);
assert.equal(verdict(baseline,best),-1);
assert.equal(verdict([best[0],baseline[1]],baseline),0);
assert.equal(verdict([best[0],[4,0,2,0,0,-1,4,0,3]],baseline),0);
assert.equal(verdict([best[0],best[0]],[baseline[0],baseline[0]]),0);
console.log('PASS post-match isolation, interruption, retry and conflicting continuations');
