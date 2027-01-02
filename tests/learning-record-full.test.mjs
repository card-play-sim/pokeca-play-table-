import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import crypto from 'node:crypto';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {createLearningClient,summarize} from '../ui/learning-client.mjs';

// Part A: a real tournament-deck match through the real client, gate and a
// mock D1. The payload must carry opening / ids / trace, validate on both
// the runner-side validator and the deployed gate, and stay within 32768B.
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'));
let seed=730011;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const math=Object.create(Math);math.random=rng;const ctx={window:{},Math:math,performance,console,setTimeout};
vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;globalThis.Pokeca=E;
const setup=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});assert(setup.ok);
let game=setup.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
const rows=new Map(),store={save:async r=>{if(rows.has(r.id))return 'duplicate';rows.set(r.id,r);return 'queued';},pending:async()=>[...rows.values()].filter(r=>r.payload),ack:async id=>{rows.get(id).payload=null;},stats:async()=>({count:rows.size,pending:[...rows.values()].filter(r=>r.payload).length})};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const sandbox={module:{exports:{}},crypto,TextEncoder,TextDecoder,URL,Request,Response,Headers,setTimeout,console};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),sandbox);
const gate=sandbox.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'fixture',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){const stmt=db.prepare(s);return{bind(...a){return{first:async()=>stmt.get(...a)||null,run:async()=>({meta:stmt.run(...a)})}}}}},ASSETS:{fetch:async()=>new Response('fixture')}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
let idle=true;
const fetcher=(u,options)=>gate.fetch(new Request(u,{...options,headers:{...options?.headers,Cookie:cookie,Origin:origin}}),env);
const client=createLearningClient({store,storage,origin,idle:()=>idle,fetcher});
const session=port.getSessionId(),version='standard:'+engineVersion;
assert(await client.authorize());assert(client.begin(session,engineVersion,version));idle=false;
for(let i=0;i<600&&game.status==='active';i++){
 const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;let chosen;
 const result=await E.chooseAndDispatch(port,actor,q=>{
  chosen=E.chooseTacticalCandidate(q);const receipt=E.getStrategicDecisionReceipt(chosen);
  if(actor==='ai')client.capture(session,q,chosen,receipt);
  return chosen;
 });
 assert(result.ok,JSON.stringify(result.errors));if(actor==='ai')client.confirmed(session,chosen,result,port.getView('ai'));
}
assert.equal(game.status,'finished');idle=true;
await client.finish(session,game,()=>port.getResearchLog());
assert.equal(rows.size,1);const row=[...rows.values()][0],payload=row.payload;
const bytesOf=o=>Buffer.byteLength(JSON.stringify(o));
assert.equal(payload.schema,2);
assert(payload.opening,'opening block missing');
assert(payload.ids,'ids block missing');
assert(payload.trace,'trace block missing');
assert(validate(payload),'runner-side validator rejected the real payload');
assert(row.bytes<=32768,'payload over the 32768B envelope: '+row.bytes);
// Deck lists match the tournament manifests exactly (print id + count).
for(const [i,side] of payload.opening.decks.entries()){
 const expected=new Map();
 for(const c of decks[i].cards)expected.set(Number(c.referenceOfficialCardId),(expected.get(Number(c.referenceOfficialCardId))||0)+c.count);
 assert.equal(side.reduce((n,p)=>n+p[1],0),60);
 assert.deepEqual(new Map(side),expected);
}
assert.deepEqual(payload.opening.prizes.map(s=>s.length),[6,6]);
assert(payload.opening.hands.every(h=>h.length>=5&&h.length<=8));
// Analysis: axes are the previewDeck axes for the same deck lists, the
// per-print effect classification zip lined up, and routes carry prints.
for(const [i,a] of payload.opening.analysis.entries()){
 assert(a,'analysis missing for side '+i);
 const preview=E.previewDeck(decks[i].cards);
 assert.equal(a.axes[0],Number(preview.primary?.print)||0);
 assert.equal(a.axes[1],Number(preview.second?.print)||0);
 assert(a.effects,'effect classification zip failed for side '+i);
 assert(a.effects.length>=20&&a.effects.every(e=>e[0]>0&&[0,1,2].includes(e[1])));
 assert(a.routes.length>0&&a.routes.every(r=>r[0]>0));
}
// ids are parallel to decisions and identify real cards.
assert.equal(payload.ids.card.length,payload.decisions.length);
assert.equal(payload.ids.target.length,payload.decisions.length);
assert.equal(payload.ids.priv.length,payload.decisions.length);
assert(payload.ids.card.some(n=>n>0),'no decision identified a card');
assert(payload.ids.priv.every(n=>n===0));
// trace: first snapshot is the opening placement of the research log.
const log=port.getResearchLog(),s0=log.steps[0].beforeState;
const fieldPrints=s=>[s.active,...s.bench].filter(Boolean).map(c=>Number(c.validationReference.officialCardId)).sort((a,b)=>a-b);
assert(payload.trace.length>=2);
assert.deepEqual(payload.trace[0][2].slice(1).filter(Boolean).map(m=>m[0]).sort((a,b)=>a-b),fieldPrints(s0.players[0]));
assert.deepEqual(payload.trace[0][3].slice(1).filter(Boolean).map(m=>m[0]).sort((a,b)=>a-b),fieldPrints(s0.players[1]));
// No raw identifiers or private snapshots leak as strings.
for(const banned of ['strategyDeckProfile','referenceRngState','cardId'])assert(!JSON.stringify(payload).includes(banned),banned);
// Gate accepts, stores once, treats a resend as duplicate, and a mutated
// resend of the same match as a conflict. Count stays 1 throughout.
assert.equal((await client.flush()).sent,1);
assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,1);
const device=data.get('pokeca-learning-device-v1');assert(/^[a-f0-9]{64}$/.test(device));
const post=body=>gate.fetch(new Request(origin+'/api/learning/records',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Pokeca-Learning-Device':device},body:JSON.stringify(body)}),env);
assert.equal((await post(payload)).status,200);
const conflict=structuredClone(payload);conflict.decisions=[];delete conflict.ids;
assert.equal((await post(conflict)).status,409);
assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,1);
// A record without the new blocks (the pre-change shape) still validates.
const legacy=structuredClone(payload);delete legacy.opening;delete legacy.ids;delete legacy.trace;
assert(validate(legacy));
// Gate-side and runner-side rejection of broken blocks.
const rejects={
 deckSum:p=>{p.opening.decks[0][0][1]++;},
 prizeCount:p=>{p.opening.prizes[0].pop();},
 openingKey:p=>{p.opening.rawDeck=[];},
 badClassCode:p=>{p.opening.analysis[0].effects[0][2]=['made_up_code'];},
 idsLength:p=>{p.ids.card.pop();},
 badPriv:p=>{p.ids.priv[0]=3;},
 badTarget:p=>{p.ids.target[0]=[0,9,12345];},
 traceShape:p=>{p.trace[0][2][1]=[12345];},
 traceTurn:p=>{p.trace[0][0]=501;}
};
for(const [name,mutate] of Object.entries(rejects)){
 const copy=structuredClone(payload);mutate(copy);
 assert(!validate(copy),'runner validator accepted '+name);
 assert.equal((await post(copy)).status,400,'gate accepted '+name);
}
assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,1);
const sizes={total:row.bytes,opening:bytesOf(payload.opening),ids:bytesOf(payload.ids),trace:bytesOf(payload.trace),decisions:payload.decisions.length,snapshots:payload.trace.length};
console.log('PASS A real-match full record',JSON.stringify(sizes));

// Part B: trimming order and priv flags on synthetic records.
const mon=[47142,2,3,0],heavySide=[6,mon,mon,mon,mon,mon,mon];
const heavyTrace=Array.from({length:96},(_,i)=>[Math.floor(i/2)+1,i%2,heavySide,heavySide]);
const openingB=structuredClone(payload.opening);
const mkDecision=priv=>({actor:'ai',observation:{referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:3,players:[{id:'ai',prizes:6,bench:[],hand:[],active:null},{id:'you',prizes:6,bench:[],hand:[],active:null}]},legal:[{type:'end_turn'}],selected:{type:'end_turn'},reason:{phase:'exchange',priv},after:{players:[{id:'ai',prizes:6},{id:'you',prizes:6}]}});
const baseRecord={schema:1,matchId:'trim-fixture',regulation:'H/I/J',engineVersion:'a'.repeat(64),aiVersion:'standard:fixture',winner:'ai',ending:'finished'};
// Moderate overflow: trace thins across both players, hands survive, and no
// decision is cut.
const moderate=await summarize({...baseRecord,decisions:Array.from({length:60},()=>mkDecision(0)),fullInfo:{opening:structuredClone(openingB),trace:structuredClone(heavyTrace)}});
assert(bytesOf(moderate)<=32768);
assert(moderate.opening.hands,'hands should survive moderate trimming');
assert.deepEqual([...new Set(moderate.trace.map(s=>s[1]))],[0,1],'thinning preserves both sides');
assert.deepEqual(moderate.trace[0],heavyTrace[0]);assert.deepEqual(moderate.trace.at(-1),heavyTrace.at(-1));
assert.equal(moderate.decisions.length,60);
assert(validate(moderate));
// Heavy overflow: hands are dropped before decisions, opening and ids stay.
const heavy=await summarize({...baseRecord,decisions:Array.from({length:300},(_,i)=>mkDecision(i%3)),fullInfo:{opening:structuredClone(openingB),trace:structuredClone(heavyTrace)}});
assert(bytesOf(heavy)<=32768);
assert(heavy.opening,'opening must never be dropped');
assert(!heavy.opening.hands,'hands are dropped before decisions are cut');
assert(heavy.ids&&heavy.ids.card.length===heavy.decisions.length&&heavy.decisions.length<300);
assert.deepEqual([...new Set(heavy.ids.priv)].sort(),[0,1,2]);
assert(validate(heavy));
// 20-turn loss with a crowded record and human public moves. Even
// when the 32KiB cap is reached, never erase all late-game decisions.
const spread=await summarize({...baseRecord,matchId:'long-turn-coverage',decisions:Array.from({length:300},(_,i)=>{
 const d=mkDecision(Math.floor(i/30)%3);d.observation.turnNumber=2+2*Math.floor(i/30);return d;
}),fullInfo:{opening:structuredClone(openingB),trace:structuredClone(heavyTrace.slice(0,20))},
humanPublic:{totalActions:40,actions:Array.from({length:40},(_,i)=>({seq:i+1,turn:1+Math.floor(i/2),type:'end_turn',card:0,move:null,targets:[],effectCount:0,effects:[]}))}});
assert(validate(spread));assert(bytesOf(spread)<=32768);
assert.deepEqual([...new Set(spread.decisions.map(d=>d.turn))],[2,4,6,8,10,12,14,16,18,20]);
assert.equal(spread.humanPublic.actions.length,40);
assert(spread.decisions.every((d,i)=>spread.ids.priv[i]===Math.floor((d.turn-2)/2)%3));
console.log('PASS C full-turn representation',JSON.stringify({bytes:bytesOf(spread),retained:spread.decisions.length,turns:[...new Set(spread.decisions.map(d=>d.turn))],human:spread.humanPublic.actions.length}));
// Preserve explicit overrides even when their attachment purpose is
// independently present, and retain turns beyond the old 300-row cutoff.
const learnedFixture=await summarize({...baseRecord,matchId:'learned-coverage',decisions:Array.from({length:360},(_,i)=>{
 const d=mkDecision(0);d.observation.turnNumber=2+2*Math.floor(i/30);
 if([5,150,355].includes(i))d.reason={phase:'exchange',reason:'validated_experience',attachment:{reason:'develop_attack'}};
 return d;
}),fullInfo:{opening:structuredClone(openingB),trace:structuredClone(heavyTrace)}});
assert(validate(learnedFixture));assert(bytesOf(learnedFixture)<=32768);
assert.deepEqual([...new Set(learnedFixture.decisions.map(d=>d.turn))],[2,4,6,8,10,12,14,16,18,20,22,24]);
assert.equal(learnedFixture.decisions.filter(d=>d.reasonCode==='validated_experience').length,3,'confirmed overrides retained, not merely loaded profiles');
console.log('PASS explicit learned decisions and late-turn coverage',JSON.stringify({retained:learnedFixture.decisions.length,learned:3,bytes:bytesOf(learnedFixture)}));
console.log('PASS B trimming order + priv flags',JSON.stringify({moderate:bytesOf(moderate),heavy:bytesOf(heavy),heavyDecisions:heavy.decisions.length}));
console.log('PASS learning-record-full: real match blocks, gate/runner validation, duplicates, trimming order');
