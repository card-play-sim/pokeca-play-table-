import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import crypto from 'node:crypto';
import {createLearningClient,summarize,packHumanResearch,humanResearchSteps} from '../ui/learning-client.mjs';

// Stage 0 of the #567 port: finish() packs the canonical research chain
// into the device archive as record.humanResearch. The shared summarize()
// payload must stay byte-identical, the packed chain must reconstruct the
// exact recorded transitions, every gap must carry an explicit missing
// reason, and an oversize archive must drop only humanResearch.

const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'));
const gunzipJson=async blob=>JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());
const gzipSize=async text=>(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()).size;
const bytesOf=o=>Buffer.byteLength(JSON.stringify(o));

async function playMatch(seedStart,firstPlayer){
 let seed=seedStart;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const math=Object.create(Math);math.random=rng;const ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;globalThis.Pokeca=E;
 const setup=E.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0});assert(setup.ok);
 let game=setup.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
 const rows=new Map(),store={save:async r=>{if(rows.has(r.id))return 'duplicate';rows.set(r.id,r);return 'queued';},pending:async()=>[...rows.values()].filter(r=>r.payload),ack:async id=>{rows.get(id).payload=null;},stats:async()=>({count:rows.size,pending:0})};
 const data=new Map([['pokeca-learning-group-enabled','yes']]),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 let idle=true;
 const client=createLearningClient({store,storage,origin:'https://pokeca-play-table.pages.dev',idle:()=>idle,fetcher:async()=>{throw Error('no network in test');}});
 const session=port.getSessionId(),version='standard:'+engineVersion;
 assert(client.begin(session,engineVersion,version));idle=false;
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
 // Snapshot the log in the exact form finish() receives it: the engine
 // shares card objects across snapshots and may materialize derived
 // caches on them later, so the live log is not a stable oracle.
 let snapshot=null;
 await client.finish(session,game,()=>{const log=port.getResearchLog();snapshot=JSON.parse(JSON.stringify(log));return log;});
 assert.equal(rows.size,1);
 return {row:[...rows.values()][0],log:snapshot};
}

// Part A: two real tournament-deck matches. The packed chain reconstructs
// every recorded transition exactly, and capacity is measured.
for(const [seedStart,firstPlayer] of [[730011,'ai'],[730101,'you']]){
 const {row,log}=await playMatch(seedStart,firstPlayer);
 const packed=await gunzipJson(row.blob),hr=packed.header.humanResearch;
 assert(hr,'humanResearch missing from the archive header');
 assert.equal(hr.missing,null,'research chain should be complete: '+JSON.stringify(hr.missing));
 assert.equal(hr.steps.length,log.steps.length);
 const yielded=[...humanResearchSteps(hr,true)];
 const expected=log.steps.filter(s=>s.result?.ok&&s.legality==='LEGAL');
 assert.equal(yielded.length,expected.length);
 for(const [i,step] of yielded.entries()){
  assert.equal(step.sequence,expected[i].sequence);
  // Structural equality: the delta format appends newly added keys, so
  // key order inside a state is not part of the reconstruction contract.
  assert.deepEqual(step.beforeState,expected[i].beforeState,'beforeState mismatch at sequence '+step.sequence);
  assert.deepEqual(step.afterState,expected[i].afterState,'afterState mismatch at sequence '+step.sequence);
  assert.deepEqual(step.action,expected[i].action,'action mismatch at sequence '+step.sequence);
 }
 const humanOnly=[...humanResearchSteps(hr)];
 assert(humanOnly.every(s=>s.playerId==='you'));
 assert.equal(humanOnly.length,expected.filter(s=>s.playerId==='you').length);
 // Capacity: raw packed size, archive blob with and without humanResearch.
 const without={...packed,header:{...packed.header}};delete without.header.humanResearch;
 const measure={rawBytes:bytesOf(hr),blobWith:row.blob.size,blobWithout:await gzipSize(JSON.stringify(without))};
 measure.blobIncrement=measure.blobWith-measure.blobWithout;
 measure.matchesInDeviceCap=Math.floor(40_000_000/measure.blobWith);
 assert(measure.blobWith<=4_000_000,'archive blob over MAX_RECORD');
 console.log('PASS A real match humanResearch',JSON.stringify(measure));
}

// Part B: the shared payload is byte-identical with and without
// humanResearch (summarize never reads it).
{
 const mon0={id:'ai',prizes:6,bench:[],hand:[],active:null},mon1={id:'you',prizes:6,bench:[],hand:[],active:null};
 const mkDecision=()=>({actor:'ai',observation:{referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:3,players:[structuredClone(mon0),structuredClone(mon1)]},legal:[{type:'end_turn'}],selected:{type:'end_turn'},reason:{phase:'exchange',priv:0},after:{players:[{id:'ai',prizes:6},{id:'you',prizes:6}]}});
 const base={schema:1,matchId:'hr-fixture',regulation:'H/I/J',engineVersion:'a'.repeat(64),aiVersion:'standard:fixture',winner:'ai',ending:'finished',decisions:[mkDecision(),mkDecision()],fullInfo:null};
 const plain=JSON.stringify(await summarize(structuredClone(base)));
 const withFull=JSON.stringify(await summarize({...structuredClone(base),humanResearch:{version:1,initial:{players:[]},steps:[{sequence:1}],missing:null}}));
 const withStub=JSON.stringify(await summarize({...structuredClone(base),humanResearch:{version:1,missing:'local_archive_capacity',steps:[]}}));
 assert.equal(withFull,plain,'summarize output changed when humanResearch was added');
 assert.equal(withStub,plain,'summarize output changed when humanResearch stub was added');
 console.log('PASS B summarize byte-identical with/without humanResearch');
}

// Part C: missing reasons and the step reader, on synthetic chains.
{
 assert.equal(packHumanResearch(null).missing,'no_research_chain');
 assert.equal(packHumanResearch({}).missing,'no_research_chain');
 assert.equal(packHumanResearch({initialState:{players:[]}}).missing,'no_research_chain');
 const s0={players:[],turn:1},s1={players:[],turn:2};
 const broken=packHumanResearch({initialState:s0,steps:[{sequence:1,playerId:'you',action:{type:'end_turn'},result:{ok:true},legality:'LEGAL',beforeState:s1,afterState:s1}]});
 assert.equal(broken.missing,'broken_research_chain');assert.equal(broken.steps.length,0);
 const big={pad:'x'.repeat(7_999_900)};
 const over=packHumanResearch({initialState:big,steps:[{sequence:1,playerId:'you',action:{type:'end_turn'},result:{ok:true},legality:'LEGAL',beforeState:big,afterState:{...big,marker:1}}]});
 assert.equal(over.missing,'local_replay_capacity');assert.equal(over.steps.length,0);
 const small={version:1,initial:{a:1},steps:[
  {sequence:1,playerId:'you',action:{type:'x'},result:{ok:true},legality:'LEGAL',plannedEffectCommands:[],effectCommands:[],delta:[['+',['b'],2]]},
  {sequence:2,playerId:'ai',action:{type:'y'},result:{ok:true},legality:'LEGAL',plannedEffectCommands:[],effectCommands:[],delta:[['+',['c'],3]]}]};
 const all=[...humanResearchSteps(small,true)];
 assert.equal(all.length,2);assert.deepEqual(all[0].afterState,{a:1,b:2});assert.deepEqual(all[1].beforeState,{a:1,b:2});
 assert.equal([...humanResearchSteps(small)].length,1);
 assert.throws(()=>[...humanResearchSteps({version:1,initial:{},steps:[{sequence:2,playerId:'you',action:{},result:{ok:true},legality:'LEGAL',delta:[]}]})],/sequence mismatch/);
 console.log('PASS C missing reasons + step reader');
}

// Part D: an archive blob over MAX_RECORD drops only humanResearch and
// still saves the record.
{
 let seed=12345;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const alpha='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 let pad='';for(let i=0;i<6_200_000;i++)pad+=alpha[Math.floor(rng()*64)];
 const initial={pad},after={pad,marker:1};
 const log={matchId:'cap-session',initialState:initial,steps:[{sequence:1,playerId:'you',turnNumber:1,action:{type:'end_turn'},result:{ok:true},legality:'LEGAL',plannedEffectCommands:[],effectCommands:[],beforeState:initial,afterState:after}]};
 assert.equal(packHumanResearch(log).missing,null);
 const rows=new Map(),store={save:async r=>{rows.set(r.id,r);return 'queued';},pending:async()=>[],ack:async()=>{},stats:async()=>({count:rows.size,pending:0})};
 const data=new Map([['pokeca-learning-group-enabled','yes']]),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const client=createLearningClient({store,storage,origin:'https://pokeca-play-table.pages.dev',idle:()=>true,fetcher:async()=>{throw Error('no network in test');}});
 assert(client.begin('cap-session','b'.repeat(64),'standard:fixture'));
 await client.finish('cap-session',{status:'finished',winner:'you',history:[]},()=>log);
 assert.equal(rows.size,1,'record was not saved after dropping humanResearch');
 const packed=await gunzipJson([...rows.values()][0].blob);
 assert.equal(packed.header.humanResearch.missing,'local_archive_capacity');
 assert(packed.header.humanResearch.steps.length===0);
 console.log('PASS D oversize archive drops only humanResearch');
}
console.log('PASS learning-human-research: pack/reconstruct, payload invariance, missing reasons, archive capacity fallback');
