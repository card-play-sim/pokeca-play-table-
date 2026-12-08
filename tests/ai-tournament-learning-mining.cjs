'use strict';
// Reuse the development corpus; never fit or mine the independent holdout.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {mine}=require('../scripts/mine-standard-learning.cjs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const shard=Number(process.env.LEARNING_SHARD);
(async()=>{
 assert(Number.isInteger(shard)&&shard>=0&&shard<4,'invalid shard');
 const root='artifacts/standard-learning/development',out='artifacts/standard-mining/shard-'+shard;
 fs.mkdirSync(out,{recursive:true});
 const manifest=read(root+'/manifest.json'),coverage=read(root+'/coverage.json');
 assert.equal(coverage.split,'development');assert.equal(manifest.length,coverage.finished);
 const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),build=hash(bundle);
 const seen=new Set(),summary=[];
 for(const [index,m] of manifest.slice().sort((a,b)=>a.path.localeCompare(b.path)).entries()){
  assert.equal(m.split,'tuning');assert(typeof m.deckGroup==='string'&&m.deckGroup);
  assert(/^artifacts\/standard-learning\/development\/[a-f0-9]{64}\.json$/.test(m.path),'unexpected corpus path');
  if(index%4!==shard)continue;
  const log=read(path.join(root,path.basename(m.path)));
  assert.equal(log.policyBundleSha256,build,'baseline mismatch');
  assert(!seen.has(log.matchId),'duplicate match');seen.add(log.matchId);
  const eligible=log.learning.records.filter(r=>{
   const g=r.features.observation;
   return g.turnPlayer==='ai'&&!g.pendingPrizeSelection&&!g.pendingReferenceChoice&&
     !g.players.some(p=>p.prizes===1)&&!r.features.legalActions.some(a=>['attack_turn','attack','effect_attack'].includes(a.type))&&
     ['strategic_choice_retained','tree_route'].includes(r.selectionReason)&&r.outcome.executionMatched&&
     r.features.legalActions.some(a=>a.type!==r.selected?.type);
  });
  const subset={...log,learning:{...log.learning,records:eligible}};
  const report=await mine(subset,bundle,{maxDecisions:1,maxAlternatives:2,maxActions:400});
  fs.writeFileSync(out+'/'+log.matchId+'.json',JSON.stringify({...report,deckGroup:m.deckGroup,split:m.split},null,2));
  const row={matchId:log.matchId,deckGroup:m.deckGroup,eligible:eligible.length,tested:report.tested,candidates:report.candidates,errors:report.errors,completedPairs:report.cases.reduce((n,c)=>n+(c.evidence?.completedPairs||0),0),cases:report.cases.map(c=>({status:c.status,old:c.old?.type,alternative:c.alternative?.type,better:c.better,worse:c.worse,error:c.error}))};
  summary.push(row);console.log('MINING_MATCH',JSON.stringify(row));
 }
 const result={shard,matches:summary.length,eligible:summary.reduce((n,r)=>n+r.eligible,0),tested:summary.reduce((n,r)=>n+r.tested,0),candidates:summary.reduce((n,r)=>n+r.candidates,0),errors:summary.reduce((n,r)=>n+r.errors,0),completedPairs:summary.reduce((n,r)=>n+r.completedPairs,0),summary,verified:0,adoptionApproved:false};
 fs.writeFileSync(out+'/summary.json',JSON.stringify(result,null,2));console.log('TOURNAMENT_MINING',JSON.stringify(result));
 assert.equal(result.errors,0,'failed alternative experiments');
})().catch(e=>{console.error(e);process.exitCode=1;});
