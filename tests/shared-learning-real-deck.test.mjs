import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {gunzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';import crypto from 'node:crypto';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {createLearningClient,extractHumanPublic,summarize} from '../ui/learning-client.mjs';import {priorities} from '../research/shared-learning/shared-learning-priority.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'));assert(decks.length===2&&decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
let seed=730011;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const math=Object.create(Math);math.random=rng;const ctx={window:{},Math:math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;
const setup=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});assert(setup.ok);let game=setup.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
const rows=new Map(),store={save:async r=>{rows.set(r.id,r);return 'queued';},pending:async()=>[...rows.values()].filter(r=>r.payload),ack:async id=>{rows.set(id,{...rows.get(id),payload:null});},stats:async()=>({count:rows.size,pending:[...rows.values()].filter(r=>r.payload).length})};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const sandbox={module:{exports:{}},crypto,TextEncoder,TextDecoder,URL,Request,Response,Headers,setTimeout,console};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),sandbox);
const gate=sandbox.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'fixture',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){const stmt=db.prepare(s);return{bind(...a){return{first:async()=>stmt.get(...a)||null,run:async()=>({meta:stmt.run(...a)})}}}}},ASSETS:{fetch:async()=>new Response('fixture')}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers.get('Set-Cookie').split(';')[0];
let idle=true;let posts=0;
const fetcher=(u,options)=>{if(options?.method==='POST')posts++;return gate.fetch(new Request(u,{...options,headers:{...options?.headers,Cookie:cookie,Origin:origin}}),env);};
const make=()=>createLearningClient({store,storage,origin,idle:()=>idle,fetcher});
let client=make();const session=port.getSessionId(),version='standard:'+engineVersion;
assert(await client.authorize());assert(client.begin(session,engineVersion,version));idle=false;
const times=[],choiceTimes=[];
for(let i=0;i<400&&game.status==='active';i++){
 const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;let chosen;
 const result=await E.chooseAndDispatch(port,actor,q=>{
  const start=performance.now();chosen=E.chooseTacticalCandidate(q);const receipt=E.getStrategicDecisionReceipt(chosen);const choiceMs=performance.now()-start;
  if(actor==='ai'){const t=performance.now();client.capture(session,q,chosen,receipt);times.push(performance.now()-t);choiceTimes.push(choiceMs);}
  return chosen;
 });
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));if(actor==='ai')client.confirmed(session,chosen,result,port.getView('ai'));
 if(i===15){
  const checkpoint=JSON.parse(JSON.stringify(client.checkpoint(session))),saved=JSON.parse(JSON.stringify(port.getResumeSnapshot()));
  const before=extractHumanPublic(saved.research);assert(before.actions.length>0);
  assert(port.restoreSession(saved).ok);client=make();assert(client.restore(session,engineVersion,version,checkpoint));
  assert.deepEqual(extractHumanPublic(port.getResearchLog()),before);
 }
}
assert.equal(game.status,'finished');idle=true;await client.finish(session,game,()=>port.getResearchLog());assert.equal(posts,0);
assert.equal(rows.size,1,JSON.stringify(await client.stats()));const row=[...rows.values()][0],packed=JSON.parse(gunzipSync(Buffer.from(await row.blob.arrayBuffer())));
assert(packed.steps.length>0);assert(packed.header.humanResearch?.steps.length>0);assert(!Object.hasOwn(row.payload,'humanResearch'));assert.equal(row.payload.schema,2);assert(row.payload.decisions.every(d=>typeof d.reasonCode==='string'));
assert(!JSON.stringify(row.payload).includes('strategyDeckProfile')&&!JSON.stringify(row.payload).includes('referenceRngState')&&!JSON.stringify(row.payload).includes('cardId'));
const human=row.payload.humanPublic,all=extractHumanPublic(port.getResearchLog());
assert(human.actions.length>0&&human.totalActions===all.totalActions);
assert(human.actions.every(a=>all.actions.some(b=>JSON.stringify(a)===JSON.stringify(b))));
assert(human.actions.some(a=>a.card>0));assert(human.actions.some(a=>a.targets.length>0));
assert(validate(row.payload));assert(row.bytes<=32768);
const old=structuredClone(row.payload);delete old.humanPublic;assert(validate(old));
const malicious=structuredClone(row.payload);malicious.humanPublic.actions[0].privateHand=['PRIVATE'];assert(!validate(malicious));
const malformed=structuredClone(row.payload);malformed.humanPublic.actions[0].targets=[[0,0,'PRIVATE']];assert(!validate(malformed));
for(const body of [malicious,malformed]){
 const res=await gate.fetch(new Request(origin+'/api/learning/records',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Pokeca-Learning-Device':'c'.repeat(64)},body:JSON.stringify(body)}),env);assert.equal(res.status,400);
}
assert.equal((await client.flush()).sent,1);const dbRow=db.prepare('SELECT payload,bytes FROM learning_matches').get();assert.deepEqual(JSON.parse(dbRow.payload),row.payload??JSON.parse(dbRow.payload));assert.deepEqual(JSON.parse(dbRow.payload).humanPublic,human);assert.equal(dbRow.bytes,row.bytes||Buffer.byteLength(dbRow.payload));assert.equal(db.prepare('SELECT count(*) n FROM learning_matches').get().n,1);
assert.equal((await client.flush()).status,'empty');
const meta={regulation:row.payload.regulation,engineVersion,aiVersion:row.payload.aiVersion},queue=priorities([row.payload],meta);assert.equal(queue.accepted,1);
const p95=a=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
const report={baseEngine:engineVersion,deckNames:decks.map(d=>d.name),winner:game.winner,confirmedLocalDecisions:packed.steps.length,sharedDecisions:row.payload.decisions.length,localGzipBytes:row.blob.size,sharedJSONBytes:row.bytes,captureP95Ms:p95(times),choiceP95Ms:p95(choiceTimes),sharedReasonCount:row.payload.decisions.filter(d=>d.reasonCode!=='unknown').length,sharedAttachmentExamples:row.payload.decisions.filter(d=>d.attachment?.alternatives.length).length,dbAcceptedByResearchReader:queue.accepted,humanActions:human.totalActions,humanShared:human.actions.length,dbRows:1,dbBytes:dbRow.bytes,privacyRejects:2,resume:true,externalUpload:0};
console.log(JSON.stringify(report));fs.writeFileSync('/tmp/pokeca-learning-real-report.json',JSON.stringify(report,null,2));
