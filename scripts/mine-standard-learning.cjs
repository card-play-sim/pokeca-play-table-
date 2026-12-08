'use strict';
// Offline proposal mining. An observed win or a sampled hidden state is not a verified label.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {evaluate}=require('./verify-standard-counterfactual.cjs');
const key=x=>JSON.stringify(x),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function rank(row){
 const o=row.outcome||{};
 return (o.selfLoss?1000:0)+Math.max(0,o.prizesLostByNextTurn||0)*20+
 (o.terminalReward===-1?5:0)+(row.selected?.type==='end_turn'?3:0);
}
function alternatives(row){
 const list=row.features.legalActions.filter(a=>key(a)!==key(row.selected));
 // Interleave action families rather than exhaust one kind of target.
 const buckets=new Map();
 for(const a of list){const k=a.type;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(a);}
 const result=[];
 while([...buckets.values()].some(b=>b.length))for(const b of buckets.values())if(b.length)result.push(b.shift());
 return result;
}
function assess(report,seeds){
 assert(report.pairs.length===seeds.length&&report.pairs.every((p,i)=>p.seed===seeds[i]),'invalid paired report');
 const complete=report.pairs.every(p=>p.comparable===true&&p.old?.rootExecuted===true&&p.old?.rootActionMatchesRecorded===true&&p.next?.rootExecuted===true&&!p.old.stopped&&!p.next.stopped&&p.old.status==='finished'&&p.next.status==='finished'&&[-1,0,1].includes(p.old.terminalReward)&&[-1,0,1].includes(p.next.terminalReward)&&p.rewardDelta===p.next.terminalReward-p.old.terminalReward);
 const better=report.pairs.filter(p=>p.comparable&&p.rewardDelta>0).length,worse=report.pairs.filter(p=>p.comparable&&p.rewardDelta<0).length;
 const status=!complete?'inconclusive':worse?'tradeoff':seeds.length>=8&&better>=4?'candidate':'insufficient_advantage';
 return {status,better,worse,complete,pairedTrials:seeds.length,approved:false};
}
async function mine(log,bundle,{seeds=[17,29,43,71,101,137,179,223],maxDecisions=4,maxAlternatives=4,maxActions=200}={},experiment=evaluate){
 const d=log.learning;
 assert(d?.status==='finished'&&d.version===1&&Array.isArray(d.records),'finished dataset required');
 assert(Number.isInteger(maxDecisions)&&maxDecisions>=1&&maxDecisions<=100&&Number.isInteger(maxAlternatives)&&maxAlternatives>=1&&maxAlternatives<=100,'invalid budget');
 assert(Array.isArray(seeds)&&seeds.length>0&&seeds.length<=64&&new Set(seeds).size===seeds.length&&seeds.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff),'invalid seeds');
 const eligible=d.records.filter(r=>r.outcome?.executionMatched===true&&r.selectionReason&&r.annotation?.status==='unreviewed'&&r.features?.legalActions?.length>1&&r.features.legalActions.some(a=>key(a)===key(r.selected)));
 const chosen=eligible.slice().sort((a,b)=>rank(b)-rank(a)||a.decisionId.localeCompare(b.decisionId)).slice(0,maxDecisions);
 const bundleSha256=hash(bundle),cases=[];
 for(const row of chosen){
  for(const alternative of alternatives(row).slice(0,maxAlternatives)){
   const entry={matchId:d.matchId,decisionId:row.decisionId,group:d.group,policy:row.policy,featuresSha256:hash(key(row.features)),old:row.selected,alternative,selectionReason:row.selectionReason,bundleSha256};
   try{
    const report=await experiment(log,row.decisionId,alternative,bundle,{seeds,maxActions});
    assert(report.matchId===d.matchId&&report.decisionId===row.decisionId&&report.bundleSha256===bundleSha256,'report identity mismatch');
    assert(report.pairs.every(p=>key(p.old.root)===key(row.selected)&&key(p.next.root)===key(alternative)),'report action mismatch');
    cases.push({...entry,...assess(report,seeds),evidence:report});
   }catch(e){cases.push({...entry,status:'error',approved:false,error:String(e.message)});}
  }
 }
 return {version:1,matchId:d.matchId,bundleSha256,seeds,eligible:eligible.length,examined:chosen.length,tested:cases.length,candidates:cases.filter(c=>c.status==='candidate').length,errors:cases.filter(c=>c.status==='error').length,cases,annotationApproved:false,adoptionApproved:false,limitations:'same observed private checkpoint; synthetic paired seeds; continuation uses current policy; independent hidden-state and deck-family validation still required'};
}
async function selfTest(bundle,mobile){
 const a={type:'end_turn'},b={type:'attack_turn',attackIndex:0};
 const seeds=[1,2,3,4,5,6,7,8];
 const mk=(seed,old,next)=>({seed,comparable:true,old:{root:a,rootExecuted:true,rootActionMatchesRecorded:true,status:'finished',terminalReward:old},next:{root:b,rootExecuted:true,status:'finished',terminalReward:next},rewardDelta:next-old});
 const good={pairs:seeds.map(s=>mk(s,-1,1))};
 assert.equal(assess(good,seeds).status,'candidate');
 const bad={pairs:good.pairs.map((p,i)=>i===0?mk(p.seed,1,-1):p)};
 assert.equal(assess(bad,seeds).status,'tradeoff');
 const incomplete={pairs:good.pairs.map((p,i)=>i===0?{...p,comparable:false}:p)};
 assert.equal(assess(incomplete,seeds).status,'inconclusive');
 assert.equal(assess({pairs:good.pairs.slice(0,2)},seeds.slice(0,2)).status,'insufficient_advantage');
 const {collect}=require('./collect-standard-learning.cjs');
 const records=new Map(JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=records.get(id);assert(r);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const decks=[{id:'test-psychic',name:'test-psychic',cards:[entry('45202',4),entry('46559',4),entry('49463',52)]},{id:'test-fire',name:'test-fire',cards:[entry('45202',4),entry('46559',4),entry('49460',52)]}];
 const {log}=await collect({decks,seed:123,firstPlayer:'ai',bundle,mobile});
 assert(log,'finished fixture required');
 const before=key(log);
 const mined=await mine(log,bundle,{seeds:[17,29],maxDecisions:1,maxAlternatives:1,maxActions:120});
 assert.equal(mined.tested,1);assert.equal(mined.errors,0,JSON.stringify(mined.cases.map(c=>c.error)));assert.equal(mined.candidates,0);
 assert.equal(mined.annotationApproved,false);assert.equal(key(log),before);
 console.log('STANDARD_LEARNING_MINING_PASS '+JSON.stringify({eligible:mined.eligible,tested:mined.tested,status:mined.cases[0].status,completedPairs:mined.cases[0].evidence.completedPairs,better:mined.cases[0].better,worse:mined.cases[0].worse}));
}
if(require.main===module){
 (async()=>{const [,,input,output,bundlePath='ui/engine.bundle.js']=process.argv;
 const bundle=fs.readFileSync(bundlePath,'utf8');
 if(input==='--self-test')return selfTest(bundle,fs.readFileSync('ui/mobile.js','utf8'));
 assert(input&&output,'Usage: node scripts/mine-standard-learning.cjs log.json proposals.json [bundle]');
 const result=await mine(JSON.parse(fs.readFileSync(input,'utf8')),bundle);
 fs.writeFileSync(output,JSON.stringify(result,null,2),{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({examined:result.examined,tested:result.tested,candidates:result.candidates,errors:result.errors}));
 if(result.errors)process.exitCode=1;
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={mine,assess,alternatives};
