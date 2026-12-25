import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {gunzipSync} from 'node:zlib';
import {createLearningClient} from '../ui/learning-client.mjs';import {priorities} from '../research/shared-learning/shared-learning-priority.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'));assert(decks.length===2&&decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
let seed=730011;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const math=Object.create(Math);math.random=rng;const ctx={window:{},Math:math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;
const setup=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});assert(setup.ok);let game=setup.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
const rows=new Map(),store={save:async r=>{rows.set(r.id,r);return 'queued';},pending:async()=>[...rows.values()].filter(r=>r.payload),ack:async id=>{rows.get(id).payload=null;},stats:async()=>({count:rows.size,pending:[...rows.values()].filter(r=>r.payload).length})};
const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
let idle=true;const client=createLearningClient({store,storage,origin:'https://test.invalid',idle:()=>idle,fetcher:async()=>new Response(JSON.stringify({enabled:true,schema:2}),{status:200})});
assert(await client.authorize());assert(client.begin('real-tournament-simulation',engineVersion,'standard:'+engineVersion));idle=false;
const times=[],choiceTimes=[];
for(let i=0;i<400&&game.status==='active';i++){
 const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;let chosen;
 const result=await E.chooseAndDispatch(port,actor,q=>{
  const start=performance.now();chosen=E.chooseTacticalCandidate(q);const receipt=E.getStrategicDecisionReceipt(chosen);const choiceMs=performance.now()-start;
  if(actor==='ai'){const t=performance.now();client.capture('real-tournament-simulation',q,chosen,receipt);times.push(performance.now()-t);choiceTimes.push(choiceMs);}
  return chosen;
 });
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));if(actor==='ai')client.confirmed('real-tournament-simulation',chosen,result,port.getView('ai'));
}
assert.equal(game.status,'finished');idle=true;await client.finish('real-tournament-simulation',game);
assert.equal(rows.size,1,JSON.stringify(await client.stats()));const row=[...rows.values()][0],packed=JSON.parse(gunzipSync(Buffer.from(await row.blob.arrayBuffer())));
assert(packed.steps.length>0);assert.equal(row.payload.schema,2);assert(row.payload.decisions.every(d=>typeof d.reasonCode==='string'));
assert(!JSON.stringify(row.payload).includes('strategyDeckProfile')&&!JSON.stringify(row.payload).includes('referenceRngState')&&!JSON.stringify(row.payload).includes('cardId'));
const meta={regulation:row.payload.regulation,engineVersion,aiVersion:row.payload.aiVersion},queue=priorities([row.payload],meta);assert.equal(queue.accepted,1);
const p95=a=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
const report={baseEngine:engineVersion,deckNames:decks.map(d=>d.name),winner:game.winner,confirmedLocalDecisions:packed.steps.length,sharedDecisions:row.payload.decisions.length,localGzipBytes:row.blob.size,sharedJSONBytes:row.bytes,captureP95Ms:p95(times),choiceP95Ms:p95(choiceTimes),sharedReasonCount:row.payload.decisions.filter(d=>d.reasonCode!=='unknown').length,sharedAttachmentExamples:row.payload.decisions.filter(d=>d.attachment?.alternatives.length).length,dbAcceptedByResearchReader:queue.accepted,externalUpload:0};
console.log(JSON.stringify(report));fs.writeFileSync('/tmp/pokeca-learning-real-report.json',JSON.stringify(report,null,2));
