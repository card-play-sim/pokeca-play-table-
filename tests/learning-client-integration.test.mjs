import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
import {createLearningClient} from '../ui/learning-client.mjs';
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const sandbox={module:{exports:{}},crypto,TextEncoder,TextDecoder,URL,Request,Response,Headers,setTimeout,console};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),sandbox);
const gate=sandbox.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'fixture',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){let stmt=db.prepare(s);return{bind(...a){return{first:async()=>stmt.get(...a)||null,run:async()=>({meta:stmt.run(...a)})}}}}},ASSETS:{fetch:async()=>new Response('fixture')}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
const rows=new Map(),store={save:async r=>{if(rows.has(r.id))return 'duplicate';rows.set(r.id,r);return 'queued';},pending:async()=>[...rows.values()].filter(r=>r.payload),ack:async id=>{rows.get(id).payload=null;},stats:async()=>({count:rows.size,pending:[...rows.values()].filter(r=>r.payload).length})};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
let idle=true,online=true,calls=0,clock=0;
const fetcher=async(u,options)=>{if(!online)throw Error('offline');calls++;return gate.fetch(new Request(u,{...options,headers:{...options?.headers,Cookie:cookie,Origin:origin}}),env)};
const make=()=>createLearningClient({store,storage,origin,fetcher,idle:()=>idle,now:()=>clock});
let client=make();assert(await client.authorize());
const o={referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:2,players:[{id:'ai',prizes:6,deckCount:40,active:{species:'Main',energyCards:[]},bench:[{species:'Other',energyCards:[]}],hand:[{kind:'energy',name:'PRIVATE_SHOULD_NOT_UPLOAD'}],deck:[],prizeCards:[]},{id:'you',prizes:6,bench:[],hand:[],deck:[],prizeCards:[]}]};
const base={type:'attach_energy',cardIndex:0,target:0},alt={type:'attach_energy',cardIndex:0,target:'active'},receipt={phase:'setup',attachment:{reason:'develop_attack'},plan:{primary:{species:'Main'}}};
assert(client.begin('fixture-session','a'.repeat(64),'standard:'+'a'.repeat(64)));
idle=false;client.capture('fixture-session',{observation:o,legalActions:[base,alt]},base,receipt);
const count=calls;assert.equal((await client.flush()).status,'paused');assert.equal(calls,count);
client.confirmed('fixture-session',base,{ok:true},o);await client.finish('fixture-session',{status:'finished',winner:'ai',history:[]});
assert.equal((await client.stats()).pending,1);idle=true;
online=false;assert.equal((await client.flush()).status,'not-authorized');assert.equal((await client.stats()).pending,1);
client=make();online=true;
assert.equal((await client.flush()).sent,1);assert.equal((await client.stats()).pending,0);assert.equal((await client.stats()).count,1);
assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,1);
const saved=db.prepare('SELECT payload FROM learning_matches').get().payload;assert(!saved.includes('PRIVATE_SHOULD_NOT_UPLOAD'));
const payload=JSON.parse(saved);assert.equal(payload.schema,2);assert.equal(payload.decisions[0].reasonCode,'develop_attack');assert.equal(payload.decisions[0].attachment.alternatives.length,1);
assert.equal((await client.flush()).status,'empty');
// Reproduce a render/finish race: a flush reads an empty snapshot while
// the terminal save is committing. The caller's second flush is busy.
// The client must drain the pending record without another UI event.
let releasePending,seenPending;
const readStarted=new Promise(resolve=>{seenPending=resolve;});
let blockOnce=true;
const pending=store.pending;
store.pending=async(...args)=>{
 const snapshot=await pending(...args);
 if(blockOnce){blockOnce=false;seenPending();await new Promise(resolve=>{releasePending=resolve;});}
 return snapshot;
};
assert(client.begin('overlap-session','a'.repeat(64),'standard:'+'a'.repeat(64)));
client.capture('overlap-session',{observation:o,legalActions:[base,alt]},base,receipt);
client.confirmed('overlap-session',base,{ok:true},o);
const oldFlush=client.flush();await readStarted;
await client.finish('overlap-session',{status:'finished',winner:'ai',history:[]});
assert.equal((await client.flush()).status,'paused');
releasePending();assert.equal((await oldFlush).status,'empty');
for(let i=0;i<40&&(await client.stats()).pending;i++)await new Promise(resolve=>setTimeout(resolve,100));
assert.equal((await client.stats()).pending,0,'terminal record must drain without next match or render');
assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,2);
client.pause(true);assert(!client.begin('new-session','a'.repeat(64),'standard'));
console.log('PASS integration checks including concurrent finish/flush recovery: actual client -> gate -> mock D1, reason + alternative, paused during battle, retained offline, sync after restart. Memory storage adapter, not real browser IDB.');
