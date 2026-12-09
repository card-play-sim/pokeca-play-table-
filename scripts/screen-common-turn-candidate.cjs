'use strict';
// Experimental screening of the actual generated engine, not a live policy update.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const key=JSON.stringify,read=p=>JSON.parse(fs.readFileSync(p,'utf8')),hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function load(bundle){
 const sandbox={window:{},console,performance,setTimeout,Math:Object.create(Math)};
 sandbox.Math.random=()=>{throw Error('policy used execution randomness');};
 vm.runInNewContext(bundle,sandbox);
 assert(typeof sandbox.window.Pokeca?.chooseTacticalCandidate==='function','candidate export missing');
 return sandbox.window.Pokeca.chooseTacticalCandidate;
}
function decision(policy,features){
 const q=JSON.parse(key(features)),g=q.observation;
 assert(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==(g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer)&&p.hand?.length),'private input');
 const before=key(q),trace=[],input={...q,decisionTrace:e=>trace.push(e)};
 const result=policy(input);
 assert.equal(key(q),before,'mutated input');
 assert(q.legalActions.some(a=>key(a)===key(result)),'illegal decision');
 return {result,reason:trace.findLast(e=>key(e.action)===key(result))?.reason??null};
}
function screen({manifest,coverage,replay,diagnosis,model,oldBundle,newBundle,readLog=read}){
 assert.equal(coverage.split,'development');assert.equal(coverage.finished,24);assert.equal(coverage.decisions,772);assert.equal(coverage.errors.length,0);
 assert.equal(manifest.length,24);assert(manifest.every(m=>m.split==='tuning'&&/^artifacts\/standard-learning\/development\/[a-f0-9]{64}\.json$/.test(m.path)));
 assert.equal(model.sourceRun,48189794119);assert.equal(model.split,'development');assert.equal(model.adoptionApproved,false);assert.equal(model.publicationApproved,false);
 assert.equal(model.sourceDiagnosisSha256,hash(key(diagnosis)));assert(model.rules.length>0);
 assert.equal(diagnosis.adoptionApproved,false);assert.equal(diagnosis.publicationApproved,false);
 const a=load(oldBundle),b=load(newBundle);
 const replayIndex=new Map(replay.map(r=>[key([r.matchId,r.decisionId]),r]));
 assert.equal(replay.length,584);assert.equal(replayIndex.size,584);
 const diagIndex=new Map(diagnosis.rows.map(r=>[key([r.matchId,r.decisionId]),r]));
 assert.equal(diagIndex.size,104);
 const seen=new Set(),rows=[],totals={examined:0,changed:0,supportedChanges:0,unvalidatedChanges:0,knownRegressions:0,baselineMismatch:0,missingReason:0};
 for(const m of manifest){
  const log=readLog(m.path);assert.equal(log.learning.status,'finished');
  for(const row of log.learning.records){
   const id=key([log.matchId,row.decisionId]);assert(!seen.has(id));seen.add(id);
   const old=decision(a,row.features),next=decision(b,row.features);
   totals.examined++;if(key(old.result)!==key(row.selected))totals.baselineMismatch++;
   if(key(old.result)===key(next.result))continue;
   totals.changed++;
   if(!next.reason)totals.missingReason++;
   const r=replayIndex.get(id),d=diagIndex.get(id);
   const supported=!!(r?.changed&&d&&key(r.old)===key(old.result)&&key(r.next)===key(next.result)&&model.rules.some(x=>key(x)===key([old.result.type,next.result.type,d.dimension])));
   const regression=d?.outcome==='regression_or_tradeoff'||d?.outcome==='incomplete';
   if(regression)totals.knownRegressions++;
   totals[supported?'supportedChanges':'unvalidatedChanges']++;
   rows.push({matchId:log.matchId,decisionId:row.decisionId,old:old.result,next:next.result,reason:next.reason,supported,regression:!!regression});
  }
 }
 assert.equal(totals.examined,772);
 const blockers=[];
 for(const k of ['unvalidatedChanges','knownRegressions','baselineMismatch','missingReason'])if(totals[k])blockers.push(k);
 if(!totals.supportedChanges)blockers.push('no supported behavior change');
 return {split:'development',baselineSha256:hash(oldBundle),candidateSha256:hash(newBundle),...totals,blockers,screeningPassed:!blockers.length,adoptionApproved:false,publicationApproved:false,rows,nextStage:blockers.length?'revise_or_validate_new_roots':'independent_hidden_state_and_fresh_holdout_validation'};
}
if(require.main===module){
 const [,,oldPath,newPath,ledgerDir,replayDir,out]=process.argv;
 assert(oldPath&&newPath&&ledgerDir&&replayDir&&out);
 const root='artifacts/standard-learning/development';
 const result=screen({manifest:read(root+'/manifest.json'),coverage:read(root+'/coverage.json'),replay:[0,1,2,3].flatMap(i=>read(path.join(replayDir,'shard-'+i,'rows.json'))),diagnosis:read(path.join(ledgerDir,'diagnosis.json')),model:read(path.join(ledgerDir,'candidate','candidate-model.json')),oldBundle:fs.readFileSync(oldPath,'utf8'),newBundle:fs.readFileSync(newPath,'utf8')});
 fs.writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx'});
 const {rows,...summary}=result;console.log('COMMON_TURN_CANDIDATE_SCREEN '+key(summary));
}
module.exports={screen,decision,load};
