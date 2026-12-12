'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {parseArgs}=require('node:util');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {gzipSync,gunzipSync}=require('node:zlib');
const {roster,pairedPlan,sha}=require('./decks.cjs');
const {loadPolicy,trustedEngineSha}=require('./policy.cjs');
const {play}=require('./match.cjs');
const {replay}=require('./replay.cjs');
const {matchMetrics,summarizeMetrics}=require('./metrics.cjs');
const {inspectDecision,classifyWinConversion}=require('./audit.cjs');
const schemaVersion=1;
const modules=['compare.cjs','match.cjs','policy.cjs','decks.cjs','audit.cjs','replay.cjs','metrics.cjs','fixtures/v259-knockout-privacy.json'];
const harnessSha256=sha(JSON.stringify(modules.map(file=>[file,sha(fs.readFileSync(path.join(__dirname,file)))])));
function defaultJobs(){
 const available=os.availableParallelism();
 try{
  const [quota,period]=fs.readFileSync('/sys/fs/cgroup/cpu.max','utf8').trim().split(/\s+/);
  if(quota!=='max')return Math.max(1,Math.min(available,Math.floor(Number(quota)/Number(period))));
 }catch(_){/* Fall back to the runtime's available CPU count. */}
 return Math.min(4,available);
}
const write=(file,data)=>{
 const tmp=file+'.'+process.pid+'.tmp';
 fs.writeFileSync(tmp,data,{mode:0o600});
 fs.renameSync(tmp,file);
};
const json=(file,data)=>write(file,JSON.stringify(data,null,2)+'\n');
const tally=()=>({wins:0,losses:0,draws:0,unfinished:0});
const exchange=()=>({prizesTaken:0,prizesConceded:0,netPrizes:0,knockoutsAwarded:0,multiKnockoutTurns:0});
function count(row,key,value=1){row[key]=(row[key]||0)+value;}
function result(match){
 return !match.finished?'unfinished':match.winner===null?'draws':match.winner===match.spec.candidateSeat?'wins':'losses';
}
function timing(ms){
 ms.sort((a,b)=>a-b);
 const p=q=>ms[Math.ceil(ms.length*q)-1]??null;
 return {turns:ms.length,meanMs:ms.length?ms.reduce((a,b)=>a+b,0)/ms.length:null,medianMs:p(.5),p95Ms:p(.95),
  maxMs:p(1),over10Seconds:ms.filter(x=>x>10000).length};
}
function matchReceipt(out,id){return path.join(out,'matches',id+'.json.gz');}
async function shard(){
 const {out,plan,digest,indices}=workerData;
 const {engine,runtime}=loadPolicy('.', 'standard',true);
 const control=loadPolicy('.',plan.control.mode);
 const candidate=loadPolicy(path.join(out,'candidate'),plan.candidate.mode);
 for(const [expected,actual] of [[plan.control,control],[plan.candidate,candidate]]){
  assert.equal(actual.sha256,expected.sha256,'Policy bundle changed during comparison');
  assert.equal(actual.workerSha256,expected.workerSha256,'Policy worker changed during comparison');
 }
 for(const i of indices){
  const spec=plan.matches[i],file=matchReceipt(out,i);
  if(fs.existsSync(file)){
   const previous=JSON.parse(gunzipSync(fs.readFileSync(file)));
   assert.equal(previous.planSha256,digest,'Resume receipt has mismatched plan');
   assert.equal(JSON.stringify(previous.spec),JSON.stringify(spec),'Resume receipt has mismatched match');
   parentPort.postMessage({i,resumed:true,finished:previous.finished,failure:previous.failure});
   continue;
  }
  const group=Math.floor(i/4);
  const pairCount=plan.decks.length*(plan.decks.length+1)/2;
  const privacyEnabled=i%4===0&&(group<pairCount||group%plan.auditEvery===0);
  const row=await play({engine,runtime,deckRoster:plan.decks,control,candidate,spec,privacyEnabled});
  write(file,gzipSync(JSON.stringify({schemaVersion,planSha256:digest,...row}),{level:1}));
  parentPort.postMessage({i,finished:row.finished,failure:row.failure,actions:row.log.length});
 }
}

function report(out,plan,digest,wallMs,limit,qualification){
 const aggregate={schemaVersion,harnessSha256,planSha256:digest,engineSha256:trustedEngineSha,control:plan.control,candidate:plan.candidate,
  requested:limit,attempted:0,results:tally(),byDeck:{},byOrder:{first:tally(),second:tally()},
  legalActions:0,decisions:{candidate:0,control:0},exchange:{},privacy:{variants:0,failures:[],exposedPrizeIdentifiers:0},findings:{},failures:[],wallMs,receipts:[]};
 const ms={candidate:[],control:[]},decisions=[];
 for(const spec of plan.matches.slice(0,limit)){
  const filename=matchReceipt(out,spec.i);
  if(!fs.existsSync(filename))continue;
  const bytes=fs.readFileSync(filename),match=JSON.parse(gunzipSync(bytes)),outcome=result(match);
  assert.equal(match.planSha256,digest);
  assert.equal(JSON.stringify(match.spec),JSON.stringify(spec));
  decisions.push(matchMetrics(match.log));
  aggregate.attempted++;aggregate.results[outcome]++;
  const deck=match.deckIds[spec.candidateSeat==='you'?0:1];
  (aggregate.byDeck[deck]??=tally())[outcome]++;
  aggregate.byOrder[spec.candidateSeat===spec.firstPlayer?'first':'second'][outcome]++;
  for(const t of match.turns)ms[t.role].push(t.ms);
  aggregate.legalActions+=match.log.filter(r=>r.result.ok&&!r.result.diagnostic?.truncated).length;
  for(const audit of match.privacy){
   aggregate.privacy.variants++;
   if(!audit.observation||!audit.menu||audit.decisions.some(x=>!x))aggregate.privacy.failures.push({i:spec.i,...audit});
  }
  aggregate.privacy.exposedPrizeIdentifiers+=match.exposedPrizeIdentifiers.length;
  const turnKnockouts=new Map();
  for(const r of match.log){
   aggregate.decisions[r.role]++;
   for(const f of r.findings){
    const byRole=(aggregate.findings[r.role]??={});
    count(byRole,f.type);
    if(f.type!=='prize_exchange')continue;
    const trade=(aggregate.exchange[r.role]??=exchange());
    const other=(aggregate.exchange[r.role==='candidate'?'control':'candidate']??=exchange());
    trade.prizesTaken+=f.prizeGain;
    trade.prizesConceded+=f.prizesConceded;
    trade.netPrizes+=f.net;
    other.prizesTaken+=f.prizesConceded;
    other.prizesConceded+=f.prizeGain;
    other.netPrizes-=f.net;
    for(const ko of f.knockouts){
     const role=ko.recipient===spec.candidateSeat?'candidate':'control';
     const stats=(aggregate.exchange[role]??=exchange());
     stats.knockoutsAwarded++;
     const id=role+':'+r.turn;
     turnKnockouts.set(id,(turnKnockouts.get(id)||0)+1);
    }
   }
  }
  for(const [id,count] of turnKnockouts){
   if(count>1)aggregate.exchange[id.split(':')[0]].multiKnockoutTurns++;
  }
  if(match.failure)aggregate.failures.push({i:spec.i,reason:match.failure});
  aggregate.receipts.push({i:spec.i,winner:match.winner,sha256:sha(bytes)});
 }
 for(const trade of Object.values(aggregate.exchange))trade.prizesPerConceded=trade.prizesConceded?trade.prizesTaken/trade.prizesConceded:null;
 aggregate.timing={candidate:timing(ms.candidate),control:timing(ms.control)};
 aggregate.metrics=summarizeMetrics(decisions);
 const completed=aggregate.results.wins+aggregate.results.losses+aggregate.results.draws;
 aggregate.winRates={
  candidate:completed?aggregate.results.wins/completed:null,
  control:completed?aggregate.results.losses/completed:null
 };
 aggregate.privacy.actionInvariance={variants:aggregate.privacy.variants,
  failures:aggregate.privacy.failures.filter(f=>f.decisions.some(x=>!x)).length};
 aggregate.privacy.observationAndMenuInvariance={variants:aggregate.privacy.variants,
  failures:aggregate.privacy.failures.filter(f=>!f.observation||!f.menu).length};
 aggregate.privacy.baselineExposureAbsent=aggregate.privacy.exposedPrizeIdentifiers===0;
 if(qualification)aggregate.candidateProjection=qualification.gates;
 aggregate.gates={completed:aggregate.attempted===aggregate.requested&&!aggregate.results.unfinished,
  actionInvariance:aggregate.privacy.variants>0&&!aggregate.privacy.actionInvariance.failures,
  observationAndMenuInvariance:aggregate.privacy.variants>0&&!aggregate.privacy.observationAndMenuInvariance.failures,
  absenceOfExposure:qualification?qualification.gates.absenceOfExposure:aggregate.privacy.baselineExposureAbsent,
  candidateWithin10Seconds:aggregate.timing.candidate.turns>0&&!aggregate.timing.candidate.over10Seconds};
 return aggregate;
}
function runWorker(data){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(__filename,{workerData:data});
  worker.on('message',message=>console.log(JSON.stringify(message)));
  worker.on('error',reject);
  worker.on('exit',code=>code===0?resolve():reject(Error('Comparison worker exited '+code)));
 });
}
function copyCandidate(source,out,mode){
 const dest=path.join(out,'candidate/ui');
 fs.mkdirSync(dest,{recursive:true});
 for(const file of ['engine.bundle.js',...(mode==='pro'?['teacher-pro-worker.js']:[])]){
  const bytes=fs.readFileSync(path.join(source,'ui',file)),target=path.join(dest,file);
  if(fs.existsSync(target))assert.equal(sha(fs.readFileSync(target)),sha(bytes),'Candidate bytes differ from the existing run');
  else write(target,bytes);
 }
 return loadPolicy(path.join(out,'candidate'),mode);
}
async function main(){
 const {values:v}=parseArgs({options:{
  games:{type:'string',default:'1000'},jobs:{type:'string',default:String(defaultJobs())},
  seed:{type:'string',default:'25912211'},out:{type:'string',default:'artifacts/v259-verify'},
  candidate:{type:'string',default:'.'},control:{type:'string',default:'pro'},'candidate-mode':{type:'string',default:'pro'},
  'saved-decks':{type:'string'},'plan-only':{type:'boolean'},'audit-every':{type:'string',default:'25'},
  'replay-dir':{type:'string'},'evidence-report':{type:'string'},stage:{type:'string'}
 }});
 const out=path.resolve(v.out);
 if(v['replay-dir']){
  assert(v['evidence-report'],'Historical replay requires a report with pinned receipt hashes');
  const prior=JSON.parse(fs.readFileSync(v['evidence-report'],'utf8'));
  const {runtime}=loadPolicy('.','standard',true);
  const counts={},witnesses=[];let decisions=0;
  const files=Object.entries(prior.receiptHashes||{});
  assert(files.length,'Historical report contains no receipt hashes');
  for(const [file,expected] of files){
   assert(/^\d+\.json\.gz$/.test(file));
   const bytes=fs.readFileSync(path.join(v['replay-dir'],file));
   assert.equal(sha(bytes),expected,'Historical receipt checksum mismatch: '+file);
   const match=JSON.parse(gunzipSync(bytes));
   for(const r of match.log)r.findings=inspectDecision(r,runtime);
   classifyWinConversion(match.log,match.finished);
   for(const r of match.log){
    decisions++;
    for(const f of r.findings){
     count(counts,f.type);
     if(counts[f.type]<=20)witnesses.push({file,step:r.step,role:r.role||(r.pro?'pro':'standard'),finding:f});
    }
   }
  }
  fs.mkdirSync(out,{recursive:true});
  json(path.join(out,'historical-audit.json'),{sourceReportSha256:sha(fs.readFileSync(v['evidence-report'])),
   sourceBundleSha256:prior.bundleSha256,files:files.length,decisions,counts,witnesses});
  return;
 }
 const jobs=Number(v.jobs),auditEvery=Number(v['audit-every']);
 const stages=[10,100,500,1000];
 const stage=v.stage===undefined?null:Number(v.stage);
 if(stage!==null)assert(stages.includes(stage)&&Number(v.games)===1000,'Stage must be 10, 100, 500 or 1000 and uses a 1,000-game plan');
 const limit=stage??Number(v.games);
 assert(Number.isInteger(jobs)&&jobs>=1&&jobs<=32&&Number.isInteger(auditEvery)&&auditEvery>=1);
 assert([v.control,v['candidate-mode']].every(m=>m==='standard'||m==='pro'));
 loadPolicy('.','standard',true);
 fs.mkdirSync(out,{recursive:true});
 const planfile=path.join(out,'plan.json');
 const lock=path.join(out,'.run.lock');
 const fd=fs.openSync(lock,'wx',0o600);
 try{
  fs.writeFileSync(fd,String(process.pid)+'\n');
  const prior=fs.existsSync(planfile)?JSON.parse(fs.readFileSync(planfile,'utf8')):null;
  const savedDeckSha256=v['saved-decks']?sha(fs.readFileSync(v['saved-decks'])):null;
  if(prior)assert.equal(prior.savedDeckSha256,savedDeckSha256,'Resume saved-deck export mismatch');
  const decks=prior?.decks||await roster(v['saved-decks']);
  const identity=({mode,sha256,workerSha256})=>({mode,sha256,workerSha256});
  const plan={schemaVersion,harnessSha256,engineSha256:trustedEngineSha,seed:Number(v.seed),auditEvery,savedDeckSha256,decks,
   control:identity(loadPolicy('.',v.control)),candidate:identity(copyCandidate(v.candidate,out,v['candidate-mode'])),
   matches:pairedPlan(Number(v.games),decks.length,Number(v.seed))};
  const digest=sha(JSON.stringify(plan));
  if(prior)assert.equal(sha(JSON.stringify(prior)),digest,'Run plan differs from existing receipts');
  else json(planfile,plan);
  if(v['plan-only']){
   console.log(JSON.stringify({matches:limit,planSize:plan.matches.length,decks:decks.map(d=>d.id),planSha256:digest}));
   return;
  }
  let qualification;
  if(stage!==null){
   const previous=stages[stages.indexOf(stage)-1];
   if(previous){
    const previousFile=path.join(out,'stage-'+previous+'.json');
    assert(fs.existsSync(previousFile),'Run the '+previous+'-game stage first');
    const receipt=JSON.parse(fs.readFileSync(previousFile,'utf8'));
    assert(receipt.planSha256===digest&&receipt.attempted===previous&&Object.values(receipt.gates).every(Boolean),
     'Previous qualification stage did not pass under this plan');
   }
   const privacyFile=path.join(out,'candidate-projection.json');
   if(fs.existsSync(privacyFile)){
    const pinned=JSON.parse(fs.readFileSync(privacyFile,'utf8'));
    assert.equal(pinned.planSha256,digest);
    qualification=pinned.result;
   }else{
    const {engine}=loadPolicy('.','standard',true);
    const controlPolicy=loadPolicy('.',plan.control.mode);
    const candidatePolicy=loadPolicy(path.join(out,'candidate'),plan.candidate.mode);
    qualification=await replay({engine,project:candidatePolicy.project,policies:[controlPolicy,candidatePolicy]});
    json(privacyFile,{planSha256:digest,result:qualification});
   }
   assert(Object.values(qualification.gates).every(Boolean),'Candidate projection regression failed; see '+privacyFile);
  }
  fs.mkdirSync(path.join(out,'matches'),{recursive:true});
  const indices=Array.from({length:Math.min(jobs,limit)},()=>[]);
  plan.matches.slice(0,limit).forEach((m,i)=>indices[i%indices.length].push(m.i));
  const start=performance.now();
  const workers=await Promise.allSettled(indices.map(indices=>runWorker({out,plan,digest,indices})));
  const summary=report(out,plan,digest,performance.now()-start,limit,qualification);
  if(stage!==null)json(path.join(out,'stage-'+stage+'.json'),summary);
  json(path.join(out,'summary.json'),summary);
  console.log(JSON.stringify({...summary,receipts:undefined}));
  for(const worker of workers)if(worker.status==='rejected')console.error(worker.reason);
  if(workers.some(w=>w.status==='rejected')||Object.values(summary.gates).some(g=>!g))process.exitCode=1;
 }finally{fs.closeSync(fd);fs.unlinkSync(lock);}
}
(isMainThread?main:shard)().catch(error=>{console.error(error);process.exitCode=1;});
