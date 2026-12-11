'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const [receipts,evidence]=process.argv.slice(2);assert(receipts&&evidence);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
let code=instrumentBundle(bundle),anchor='function previewAIOptions(';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>fs.readFileSync(path.join(__dirname,'command10-allocation-preview.insert.cjs'),'utf8')+'\n'+anchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const {auditAllocationOptions:options,auditAllocationProjection:project}=ctx.__allocationAudit();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...(p.bench||[])].filter(Boolean);
function safe(g,actor){assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));}
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);}
const prior=JSON.parse(fs.readFileSync(path.join(evidence,'summary.json'),'utf8'));
assert.equal(prior.schema,'command10-bench-threat-audit-v1');assert.equal(prior.cases.length,16);
const result={schema:'command10-allocation-projection-v1',sourceRun:48898593304,adoptionApproved:false,counts:{opportunities:0,restored:0,generatedCandidates:0,originalCases:16,known:0,unknown:0,matchingSurvivorDamage:0,mismatchedSurvivorDamage:0,noComparableSurvivors:0,lethalBenchCandidate:0,privateRejected:0},unknownReasons:{},cases:[]};
const files=walk(receipts).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
for(const f of files){
 const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(const row of match.log){
  const g=row.observation,actor=row.actor;safe(g,actor);
  if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.turnPlayer!==actor||g.phase!=='main')continue;
  const menu=row.candidates.filter(a=>a.type==='attack_turn'&&a.selections?.allocation);
  if(!menu.length)continue;
  result.counts.opportunities++;
  const before=JSON.stringify(g),moves=options(g,actor);
  assert.equal(JSON.stringify(g),before);assert(moves.length<=12);
  if(moves.length)result.counts.restored++;
  result.counts.generatedCandidates+=moves.length;
 }
}
assert.equal(result.counts.opportunities,21,'source opportunity count changed');
for(const c of prior.cases){
 const g=c.observation,actor=c.source.actor;safe(g,actor);
 const p=project(g,actor,c.action);
 const denied=project({...g,referenceRngState:1},actor,c.action);
 assert.equal(denied.known,false);result.counts.privateRejected++;
 const row={source:c.source,action:c.action,projection:p,actual:c.benchDifferences};
 if(!p.known){result.counts.unknown++;result.unknownReasons[p.reason]=(result.unknownReasons[p.reason]||0)+1;}
 else{
  result.counts.known++;
  if(p.bench.some(x=>x.lethal))result.counts.lethalBenchCandidate++;
  const compared=c.benchDifferences.filter(x=>x.actual&&p.bench.some(y=>y.id===x.before.id));
  row.compared=compared.map(x=>({id:x.before.id,actual:x.actual.damage,projected:p.bench.find(y=>y.id===x.before.id).damage}));
  if(!compared.length)result.counts.noComparableSurvivors++;
  else if(row.compared.every(x=>x.actual===x.projected))result.counts.matchingSurvivorDamage++;
  else result.counts.mismatchedSurvivorDamage++;
 }
 result.cases.push(row);
}
fs.mkdirSync('artifacts/command10-allocation-projection',{recursive:true});
fs.writeFileSync('artifacts/command10-allocation-projection/summary.json',JSON.stringify(result));
console.log(JSON.stringify({...result,cases:result.cases.length}));
assert.equal(result.counts.privateRejected,16);
assert.equal(result.counts.mismatchedSurvivorDamage,0,'known projection differs from actual survivor damage');
