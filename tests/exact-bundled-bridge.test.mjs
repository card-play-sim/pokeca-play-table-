// Bundled-transport equivalent of PR #582's exact-evidence bridge test.
// The supplement endpoint and table are NOT adopted (design-567-port:
// the exact block rides inside an ordinary record). What must reproduce:
//  - the gate stores a record carrying a valid exact block byte-intact,
//    and rejects malformed blocks;
//  - the block's arrival changes the candidate input fingerprint;
//  - qualified exact evidence generates votes and a candidate, with
//    approvals still 0 and candidate.approved still false;
//  - the qualification gate (2 unseen-deck confirmation matches, all
//    changes fullGood/relativeGood, no reverse observation) holds;
//  - POKECA_EXACT_VOTES=off restores the pre-exact candidate exactly.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {storage} from '../research/shared-learning/pro-store.mjs';
import {proposal} from '../research/shared-learning/pro-cycle.mjs';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {compat,hash} from '../research/shared-learning/pro-match.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {summarize,fitExactGroups,EXACT_MAX_PAIRS,EXACT_MAX_BYTES} from '../ui/learning-client.mjs';
const sha=hash;
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const ctx={module:{exports:{}},crypto,URL,TextEncoder,TextDecoder,Request,Response,Headers,console,setTimeout};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),ctx);
const gate=ctx.module.exports,origin='https://pokeca-play-table.pages.dev';
function d1Mock(sql){const q=db.prepare(sql);return {bind(...p){return {
 first:async()=>q.get(...p),
 run:async()=>({meta:q.run(...p)}),
 all:async()=>({results:q.all(...p)})};}};}
const env={GATE_PASSWORD:'<MASKED_SECRET_001>',LEARNING_ENABLED:'1',LEARNING_DB:{prepare:d1Mock}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env);
const cookie=login.headers['g'+'et']('Set-Cookie').split(';')[0],device='a'.repeat(64);
const post=(path,body)=>gate.fetch(new Request(origin+'/api/learning/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':device,Cookie:cookie,Origin:origin},body:JSON.stringify(body)}),env);

// One real schema-2 record as the material for every fabricated match.
const base=JSON.parse(fs.readFileSync('research/shared-learning/pro-review/feature-trial/training.jsonl','utf8').split('\n')[0]);
base.engineVersion=compat.engineVersion;base.aiVersion=sha('pro:'+compat.engineVersion);
// Distinct deck fingerprint per match. The training record predates
// the full-information blocks, so each variant carries a synthetic but
// shape-valid opening (20 prints x 3 copies per side); the seed picks
// the print range, hence the fingerprint.
function fakeOpening(seed){
 const mk=start=>Array.from({length:20},(_,i)=>[start+i*7,3]);
 return {decks:[mk(1000+seed*1000),mk(5000+seed*1000)],prizes:[Array(6).fill(1001),Array(6).fill(5001)],analysis:[null,null]};
}
function variant(label,seed){
 const r=JSON.parse(JSON.stringify(base));
 r.matchId=sha('exact-bundled-'+label);
 r.opening=fakeOpening(seed);
 return r;
}
const fp=r=>r.opening.decks.map(d=>sha(JSON.stringify(d)));
const PAIR=[[2,3,2,1,2,1,3,0,0,0,0,0],[2,3,2,1,1,1,3,0,0,0,0,0],[[2,[[2,1,1]]],[2,[[2,1,1]]]]];
const group=(srcRec,pairs,bad)=>({src:srcRec.matchId,eng:srcRec.engineVersion,base:srcRec.aiVersion,decks:fp(srcRec),pairs,bad});
const S=variant('source',1),C1=variant('conf1',2),C2=variant('conf2',3),C3=variant('carrier',4);
// Groups ride in later records: S's pairs in C1, C1's pairs in C2,
// C2's pairs in C3. S is the learning source; C1 and C2 confirm on
// decks the source never saw.
C1.exact={v:1,groups:[group(S,[PAIR],[0])]};
C2.exact={v:1,groups:[group(C1,[PAIR],[0])]};
C3.exact={v:1,groups:[group(C2,[PAIR],[0])]};

// --- gate: malformed blocks are rejected, the valid one is stored ---
const badPair=JSON.parse(JSON.stringify(PAIR));badPair[0][0]=99;
assert.equal((await post('records',{...C1,exact:{v:1,groups:[group(S,[badPair],[0])]}})).status,400);
assert.equal((await post('records',{...C1,exact:{v:1,groups:[{...group(S,[PAIR],[0]),hand:[]}]}})).status,400);
assert.equal((await post('records',{...C1,exact:{v:1,groups:[group(S,[PAIR],[1])]}})).status,400);
const BIGPAIR=[PAIR[0],PAIR[1],[[2,[[2,1,10000],[3,0,-9999],[4,1,9999],[5,0,-9999],[6,1,9999],[7,0,-9999]]],[2,[[2,1,10000],[3,0,-9999],[4,1,9999],[5,0,-9999],[6,1,9999],[7,0,-9999]]]]];
assert.equal((await post('records',{...C1,exact:{v:1,groups:[group(S,Array(32).fill(BIGPAIR),[])]}})).status,400); // over the 4096-byte cap
for(const r of [S,C1,C2,C3])assert.equal((await post('records',r)).status,201);
const stored=db.prepare('SELECT payload FROM learning_matches WHERE match_id=?').get(C3.matchId);
assert.deepEqual(JSON.parse(stored.payload).exact,C3.exact,'stored payload keeps the exact block intact');
assert.equal(validate(JSON.parse(stored.payload)),true);
assert.equal(db.prepare('SELECT count(*) n FROM approved_learning_policy').get().n,0);

// --- proposal: the block's arrival changes the input fingerprint ---
const adapter=storage(async(s,p)=>db.prepare(s).all(...p),compat,'unused-online-key');
const rows=db.prepare('SELECT payload FROM learning_matches ORDER BY rowid DESC').all().map(r=>({payload:r.payload}));
const noExact=rows.map(r=>{const p=JSON.parse(r.payload);delete p.exact;return {payload:JSON.stringify(p)};});
const withDb=rs=>({current:adapter.current,history:adapter.history,recent:async()=>rs,install:adapter.install,query:adapter.query});
const before=await proposal(withDb(noExact)),after=await proposal(withDb(rows));
assert.notEqual(before.input,after.input,'exact arrival changes the candidate input fingerprint');
assert.equal(after.state,'candidate');
assert.equal(after.analysis.audit.exact.groups,3);
assert.equal(after.analysis.audit.exact.pairs,3);
assert.equal(after.analysis.audit.exact.qualifiedRules,1);
assert.equal(after.analysis.audit.exact.votesCast,2);
assert.equal(after.analysis.candidate.approved,false);
// The qualified pair votes on axis 4 in the four board contexts: the
// preference pool grows by exactly those four contrast keys. (In this
// crowded fixture the weight-2 rule does not reach the candidate's top
// 16; the minimal scenario below proves candidate reach without noise.)
assert.equal(after.analysis.audit.contrasts-before.analysis.audit.contrasts,4);
assert.equal(db.prepare('SELECT count(*) n FROM approved_learning_policy').get().n,0,'approvals stay 0');

// --- minimal records: the exact rule alone reaches the candidate ---
function minimal(label,seed){
 return {schema:2,consent:true,completed:true,matchId:sha('exact-min-'+label),regulation:'H/I/J',
  engineVersion:compat.engineVersion,aiVersion:sha('pro:'+compat.engineVersion),ending:'loss',
  opening:fakeOpening(seed),
  decisions:[{phase:'exchange',turn:2,ownPrizes:6,opponentPrizes:6,ownBench:0,opponentBench:0,legalTypes:['end_turn'],chosenType:'end_turn',nextOwnPrizes:6,nextOpponentPrizes:6,resultWindow:'immediate',reasonCode:'unknown',attachment:null}]};
}
const run=rs=>analyze(rs,compat,sha('pro:'+compat.engineVersion),null);
const M0=minimal('source',1),M1=minimal('conf1',2),M2=minimal('conf2',3),M3=minimal('carrier',4);
M1.exact={v:1,groups:[group(M0,[PAIR],[0])]};
M2.exact={v:1,groups:[group(M1,[PAIR],[0])]};
M3.exact={v:1,groups:[group(M2,[PAIR],[0])]};
const clean=run([M0,M1,M2,M3]);
assert.equal(clean.audit.exact.qualifiedRules,1);
assert.equal(clean.candidate.schema,5);
assert(clean.candidate.rules.some(r=>r.axis===4&&r.from===2&&r.to===1),'exact-derived feature rule reaches the candidate');
assert.equal(clean.candidate.approved,false);

// --- qualification gate: each missing leg removes the votes ---
const only1=run([M0,M1]); // one confirmation match only
assert.equal(only1.audit.exact.qualifiedRules,0);
assert.equal(only1.audit.exact.disqualified.insufficient,1);
const overlapC=minimal('confOverlap',1); // same deck fingerprint as the source
const M2b=minimal('carrierB',5);M2b.exact={v:1,groups:[group(overlapC,[PAIR],[0])]};
const overlap=run([M0,M1,overlapC,M2b]); // the second "confirmation" re-measures on the source's own decks
assert.equal(overlap.audit.exact.qualifiedRules,0);
const revC=minimal('confRev',6);revC.exact={v:1,groups:[group(M2,[[PAIR[1],PAIR[0],PAIR[2]]],[0])]};
const reversed=run([M0,M1,M2,revC]);
assert.equal(reversed.audit.exact.qualifiedRules,0);
assert(reversed.audit.exact.disqualified.reverse>=1);
const forged=JSON.parse(JSON.stringify(M3));forged.exact.groups[0].decks=['0'.repeat(64),'1'.repeat(64)];
const mismatch=run([M0,M1,M2,forged]);
assert.equal(mismatch.audit.exact.disqualified.deckMismatch,1);
assert.equal(mismatch.audit.exact.qualifiedRules,0);

// --- kill switch: off restores the pre-exact candidate byte-identically ---
process.env.POKECA_EXACT_VOTES='off';
const off=run([M0,M1,M2,M3]);
delete process.env.POKECA_EXACT_VOTES;
const plain=run([M0,M1,M2,M3].map(r=>{const p=JSON.parse(JSON.stringify(r));delete p.exact;return p;}));
assert.equal(off.audit.exact.enabled,false);
assert.equal(JSON.stringify(off.candidate),JSON.stringify(plain.candidate));
assert.notEqual(JSON.stringify(clean.candidate),JSON.stringify(plain.candidate),'with votes on, the candidate really changes');

// --- client: packing caps and thinning order ---
const big=Array.from({length:20},(_,i)=>({src:'s'+i,decks:[],pairs:Array(4).fill(PAIR),bad:[0]}));
const packedFit=fitExactGroups(big.map((g,i)=>({id:'id'+i,group:{src:'a'.repeat(64),eng:'b'.repeat(64),base:'c'.repeat(64),decks:['d'.repeat(64),'e'.repeat(64)],pairs:g.pairs,bad:g.bad}})));
assert(packedFit&&JSON.stringify(packedFit.block).length<=EXACT_MAX_BYTES);
assert(packedFit.block.groups.reduce((n,g)=>n+g.pairs.length,0)<=EXACT_MAX_PAIRS);
// A group that cannot fit the remaining pair budget is deferred intact.
const firstGroup=group(S,Array(30).fill(PAIR),[0,29]),lastGroup=group(C1,Array(4).fill(PAIR),[0,1,2,3]);
const queued=[{id:S.matchId,group:firstGroup},{id:C1.matchId,group:lastGroup}];
assert.deepEqual(fitExactGroups(queued).block.groups,[firstGroup]);
assert.deepEqual(fitExactGroups(queued,[firstGroup]).block.groups,[lastGroup],'queued carrier reserves only its own group');
assert.deepEqual(fitExactGroups([{...queued[0],sent:[0]},queued[1]]).block.groups,[lastGroup]);
assert.equal(fitExactGroups(queued.map(e=>({...e,sent:[0]}))),null);
// A single oversized group is split into reproducible chunks without
// truncating its remaining bad indexes.
const oversized=group(S,Array(32).fill(BIGPAIR),Array.from({length:32},(_,i)=>i));
const chunked=fitExactGroups([{id:S.matchId,group:oversized}]);
assert(chunked&&chunked.block.groups[0].pairs.length<32);
const later=fitExactGroups([{id:S.matchId,group:oversized,sent:[0]}]);
assert(later&&later.block.groups.every(g=>g.bad.length===g.pairs.length));
assert.equal(chunked.block.groups.reduce((n,g)=>n+g.pairs.length,0)+later.block.groups.reduce((n,g)=>n+g.pairs.length,0),32);
const P=(id,prizes)=>({id,prizes,bench:[],hand:[],deck:[],prizeCards:[]});
const decision=()=>({actor:'ai',observation:{turnNumber:3,players:[P('you',6),P('ai',6)]},legal:[{type:'end_turn'}],selected:{type:'end_turn'},after:{players:[P('you',6),P('ai',6)]},reason:{phase:'exchange',reason:'unknown'}});
const rec={matchId:'thin-fixture',engineVersion:'a'.repeat(64),aiVersion:'std:test',regulation:'H/I/J',winner:'ai',ending:'finished',
 decisions:Array.from({length:300},decision),exact:packedFit.block};
const thinned=await summarize(rec,null);
assert.equal(thinned.exact,undefined,'oversize records drop the exact block first');
assert(thinned.decisions.length>100,'the carrying record body survives');
const small=await summarize({...rec,decisions:Array.from({length:5},decision)},null);
assert.deepEqual(small.exact,packedFit.block,'small records keep the block');
console.log(JSON.stringify({gateStored:true,inputChanged:true,qualifiedRules:after.analysis.audit.exact.qualifiedRules,
 votesCast:after.analysis.audit.exact.votesCast,approvals:0,killSwitchIdentical:true,gateNegatives:true,fixture:true}));

// An approved prior generation must work both as a carrier and as the
// measured source. Repeated rows and repeated groups cannot multiply votes.
{
 const old=sha('prior generation'),version=sha('pro:'+old+':'+sha('verified model'));
 const records=structuredClone([M0,M1,M2,M3]);
 for(const row of records){
  row.engineVersion=old;row.aiVersion=version;
  for(const g of row.exact?.groups??[]){g.eng=old;g.base=version;}
 }
 const history=new Map([[old,version]]);
 const assess=()=>analyze(records,compat,compat.basePolicy,null,history).audit.exact;
 assert.equal(run(records).audit.exact.groups,0);
 assert.equal(assess().votesCast,2);
 records.push(structuredClone(records[3]));
 records[3].exact.groups.push(structuredClone(records[1].exact.groups[0]));
 assert.equal(assess().votesCast,2);
 records[3].exact.groups[0].base=sha('pro:'+old);
 assert.equal(assess().votesCast,0);
 assert.equal(assess().disqualified.staleBase,1);
}
