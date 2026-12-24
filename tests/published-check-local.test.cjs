'use strict';
// The published checks must never point at the retired public address again:
// production is passphrase-gated, so the checks run against the locally built
// Pages dist, and the only external assertion is that the gate stays locked.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {spawn}=require('node:child_process');
function runNode(script,env){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[script],{env,stdio:['ignore','pipe','pipe']});
  let out='';
  child.stdout.on('data',d=>out+=d);
  child.stderr.on('data',d=>out+=d);
  child.on('error',reject);
  child.on('close',code=>resolve({code,out}));
 });
}
const root=path.resolve(__dirname,'..');
const OLD='card-play-sim'+'.github.io';
function walk(dir,out=[]){
 for(const e of fs.readdirSync(dir,{withFileTypes:true})){
  if(e.name==='node_modules'||e.name==='.git'||e.name==='dist')continue;
  const p=path.join(dir,e.name);
  if(e.isDirectory())walk(p,out);else out.push(p);
 }
 return out;
}
const scanned=[
 ...walk(path.join(root,'.github','workflows')),
 ...walk(path.join(root,'scripts')),
 ...walk(path.join(root,'tests')),
].filter(p=>/\.(yml|yaml|cjs|mjs|js|py)$/.test(p));
for(const file of scanned){
 assert(!fs.readFileSync(file,'utf8').includes(OLD),'retired public address still referenced in '+path.relative(root,file));
}
console.log('PASS no retired public address in workflows, scripts or tests');
(async()=>{
 const server=http.createServer((req,res)=>{
  if(req.url==='/__gate/login'){res.writeHead(200,{'Content-Type':'text/html'});res.end('login');}
  else if(req.url==='/'){res.writeHead(302,{Location:'/__gate/login'});res.end();}
  else{res.writeHead(401);res.end('locked');}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const run=await runNode(path.join(root,'scripts','verify-gate-locked.cjs'),{...process.env,GATE_CHECK_BASE:base});
 server.close();
 assert.equal(run.code,0,'gate lock check failed against a locked stub: '+run.out);
 console.log('PASS gate lock check accepts a locked stub origin');
})().catch(e=>{console.error(e);process.exitCode=1;});
