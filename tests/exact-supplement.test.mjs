// Supplement ingestion and exact-vote integration using ONLY local fixtures.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {storage} from '../research/shared-learning/pro-store.mjs';
import {proposal} from '../research/shared-learning/pro-cycle.mjs';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {checkpoint} from '../research/shared-learning/durable-cycle.mjs';
import {compat,hash} from '../research/shared-learning/pro-match.mjs';
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const ctx={module:{exports:{}},crypto,URL,TextEncoder,TextDecoder,Request,Response,Headers,console,setTimeout};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),ctx);
const gate=ctx.module.exports,origin='https://pokeca-play-table.pages.dev';
const env={GATE_PASSWORD:'local-fixture-only',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){const q=db.prepare(s);return {bind(...p){return {first:async()=>q.get(...p),run:async()=>({meta:q.run(...p)})};}};}}};
const login=await gate.fetch(new Request(origin+'/__gate/login',{method:'POST',body:new URLSearchParams({password:env.GATE_PASSWORD})}),env),cookie=login.headers.get('Set-Cookie').split(';')[0];
const req=(path='records',body,device='a'.repeat(64),auth=true)=>gate.fetch(new Request(origin+'/api/learning/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':device,...(auth?{Cookie:cookie}:{}),Origin:origin},...(body?{body:JSON.stringify(body)}:{})}),env);
const source=(n)=>({schema:2,consent:true,completed:true,matchId:hash('exact-source-'+n),regulation:compat.regulation,
 engineVersion:compat.engineVersion,aiVersion:hash('pro:'+compat.engineVersion),ending:'loss',
 opening:{decks:[1,2].map(k=>Array.from({length:20},(_,i)=>[n*1000+k*100+i,3])),prizes:[Array(6).fill(n*1000+100),Array(6).fill(n*1000+200)],analysis:[null,null]},
 decisions:[{phase:'exchange',turn:2,ownPrizes:6,opponentPrizes:6,ownBench:0,opponentBench:0,legalTypes:['end_turn'],chosenType:'end_turn',nextOwnPrizes:6,nextOpponentPrizes:6,resultWindow:'immediate',reasonCode:'unknown',attachment:null}]});
const PAIR=[[2,3,2,1,2,1,3,0,0,0,0,0],[2,3,2,1,1,1,3,0,0,0,0,0],[[2,[[2,1,1]]],[2,[[2,1,1]]]]];
function extra(r,chunk=0,pairs=[PAIR]){return {kind:'exact_supplement',v:1,consent:true,chunk,group:{src:r.matchId,eng:r.engineVersion,base:r.aiVersion,decks:r.opening.decks.map(d=>hash(JSON.stringify(d))),pairs,bad:[0]}};}
const all=[1,2,3,4].map(source);
for(const r of all)assert.equal((await req('records',r)).status,201);
const originals=db.prepare('SELECT digest,payload FROM learning_matches ORDER BY rowid').all();
const adapter=storage(async(s,p)=>db.prepare(s).all(...p),compat,'unused');
const durable=checkpoint(adapter.query,{regulation:compat.regulation,engineVersion:compat.engineVersion});
const oldCursor=await durable.cursor();
assert.deepEqual(await (await req('status')).json(),{enabled:true,schema:2});
assert.equal((await req('records',extra(all[0]))).status,503);
assert.equal((await adapter.supplements()).length,0);
const migration=fs.readFileSync('worker/learning-exact-supplements.sql','utf8');
db.exec(migration.split('CREATE TRIGGER')[0]);
assert.equal((await req('records',extra(all[0]))).status,503,'partial migration fail closed');
db.exec(migration);db.exec(migration);
assert.equal((await (await req('status')).json()).exactSupplement,1);
const x=extra(all[0]);
assert.equal((await req('records',x,'b'.repeat(64))).status,409,'different terminal');
assert.equal((await req('records',x,'a'.repeat(64),false)).status,401);
assert.equal((await req('records',{...x,hand:[]})).status,400);
for(const [k,v] of [['eng','f'.repeat(64)],['base','f'.repeat(64)],['decks',['f'.repeat(64),'f'.repeat(64)]],['src','f'.repeat(64)]]){
 assert.equal((await req('records',{...x,group:{...x.group,[k]:v}})).status,409,k);
}
for(const r of all.slice(0,3)){
 const res=await req('records',extra(r));assert.equal(res.status,201,await res.text());
}
const res=await req('records',x);assert.equal(res.status,200);
const receipt=await res.json();assert.equal(receipt.status,'duplicate');
assert.equal(receipt.digest,db.prepare('SELECT digest FROM learning_exact_supplements WHERE match_id=?').get(all[0].matchId).digest);
assert.equal((await req('records',{...x,group:{...x.group,bad:[]}})).status,409);
assert.deepEqual(db.prepare('SELECT digest,payload FROM learning_matches ORDER BY rowid').all(),originals);
assert.equal(db.prepare('SELECT SUM(writes) n FROM learning_daily').get().n,7);
assert.equal(db.prepare('SELECT bytes n FROM learning_usage').get().n,db.prepare('SELECT (SELECT SUM(bytes) FROM learning_matches)+(SELECT SUM(bytes) FROM learning_exact_supplements) n').get().n);
assert.notEqual(await durable.cursor(),oldCursor);
const supplementRows=await adapter.supplements();assert.equal(supplementRows.length,3);
const audit=await (await req('audit')).json();assert.equal(audit.storedCounter,4);assert.equal(audit.writeCounter,7);assert.equal(audit.exactSupplementCounter,3);
const rows=await adapter.recent();
const before=analyze(rows,compat,hash('pro:'+compat.engineVersion),null);
const after=analyze(rows,compat,hash('pro:'+compat.engineVersion),null,new Map(),supplementRows);
assert.equal(after.audit.exact.groups,3);assert.equal(after.audit.exact.pairs,3);assert.equal(after.audit.exact.qualifiedRules,1);assert.equal(after.audit.exact.votesCast,2);assert.equal(after.candidate.approved,false);
assert(after.candidate.rules.some(r=>r.axis===4&&r.from===2&&r.to===1));
const proposalAfter=await proposal(adapter);assert.equal(proposalAfter.state,'candidate');
const noSupp=await proposal({...adapter,supplements:async()=>[]});assert.notEqual(proposalAfter.input,noSupp.input);
process.env.POKECA_EXACT_VOTES='off';const off=analyze(rows,compat,hash('pro:'+compat.engineVersion),null,new Map(),supplementRows);delete process.env.POKECA_EXACT_VOTES;
assert.deepEqual(off.candidate,before.candidate);
assert.equal(db.prepare('SELECT COUNT(*) n FROM approved_learning_policy').get().n,0);
db.exec('UPDATE learning_daily SET writes=1000');assert.equal((await req('records',extra(all[3]))).status,429);
db.exec('UPDATE learning_daily SET writes=7;UPDATE learning_usage SET max_bytes=bytes');assert.equal((await req('records',extra(all[3]))).status,507);
db.exec('UPDATE learning_usage SET max_bytes=350000000');
assert.equal((await req('records',extra(all[3],0,Array(31).fill(PAIR)))).status,201);
assert.equal((await req('records',extra(all[3],1,[PAIR,PAIR]))).status,409);
console.log(JSON.stringify({matches:4,supplements:4,originalsImmutable:true,qualifiedRules:1,votes:2,approvals:0,oldMigrationSafe:true,partialMigrationSafe:true,sameDevice:true,negativeGuards:true,sharedQuota:true,watermarkChanged:true}));
