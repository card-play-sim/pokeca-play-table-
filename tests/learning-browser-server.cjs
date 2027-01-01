'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),http=require('node:http'),{DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const exactFixture=process.env.POKECA_EXACT_SUPPLEMENT_FIXTURE==='1';if(exactFixture)db.exec(fs.readFileSync('worker/learning-exact-supplements.sql','utf8'));
const sandbox={module:{exports:{}},crypto,TextEncoder,TextDecoder,URL,Request,Response,Headers,setTimeout,console};
vm.runInNewContext(fs.readFileSync('worker/gate.js','utf8').replace('export default','module.exports ='),sandbox);
const gate=sandbox.module.exports;
const env={GATE_PASSWORD:'learning-test-only',LEARNING_ENABLED:'1',LEARNING_DB:{prepare(s){let stmt=db.prepare(s);return{bind(...a){return{first:async()=>stmt.get(...a)||null,run:async()=>({meta:stmt.run(...a)})}}}}},ASSETS:{async fetch(req){const path=new URL(req.url).pathname;if(path==='/learning-test.html')return new Response('<!doctype html><html><head><meta charset="utf-8"></head><body>learning fixture</body></html>',{headers:{'content-type':'text/html'}});
if(['/tests/exact-supplement-source-fixture.mjs','/ui/learning-client.mjs','/ui/learning-policy-runtime.mjs','/ui/learning-online.mjs','/ui/pro-continuation.mjs','/ui/pro-continuation-worker.mjs','/ui/learning-online-worker.mjs','/ui/engine.bundle.js','/ui/human-exact-review.mjs','/ui/action-order-review.mjs','/ui/archive-tactical-evidence.mjs','/ui/opponent-target-evidence.mjs','/ui/tactical-comparison-metrics.mjs','/ui/tactical-review-worker.mjs'].includes(path))return new Response(fs.readFileSync('.'+path),{headers:{'content-type':'text/javascript'}});
return new Response('not found',{status:404});}}};
const server=http.createServer(async(req,res)=>{try{
 // Test-only inspection endpoint bound to loopback. Never copied into app dist.
 if(req.url==='/__fixture_state'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({matches:db.prepare('SELECT count(*) n FROM learning_matches').get().n,payloads:db.prepare('SELECT payload,digest FROM learning_matches').all(),...(exactFixture?{supplements:db.prepare('SELECT payload,digest FROM learning_exact_supplements').all(),writes:db.prepare('SELECT COALESCE(SUM(writes),0) AS n FROM learning_daily').get().n}:{}),usage:db.prepare('SELECT * FROM learning_usage').get()}));return;}
 const chunks=[];for await(const c of req)chunks.push(c);
 const result=await gate.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),env);
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
}catch(e){console.error(e);res.writeHead(500);res.end('fixture failure');}});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
