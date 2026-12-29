// Reproducible, stoppable research only. No new learning route, approval,
// shared match payload, D1 writes, or live decision logic.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {play,compat,trainingDecks,validationDecks} from './pro-match.mjs';
import {adjacentOrderPairs,reviewActionOrder,reviewChallengerOrder,discoverLostOpportunity,orderEvidence,summarizeOrderEvidence,dependencyFamilies} from './action-order-review.mjs';
const output=path.resolve(process.argv[2]??'');
assert(process.argv[2]&&!output.startsWith(process.cwd()+path.sep)&&output!==process.cwd(),'private archive must be outside repo');
fs.mkdirSync(output,{recursive:true,mode:0o700});
const read=f=>JSON.parse(fs.readFileSync(f,'utf8')),save=(f,x)=>{fs.writeFileSync(f+'.tmp',JSON.stringify(x),{mode:0o600});fs.renameSync(f+'.tmp',f);};
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const cases=[[98400,'you',0],[98401,'ai',0],[98402,'you',1],[98403,'ai',1]];
const pairs=[trainingDecks,validationDecks];
const cfg={engineVersion:compat.engineVersion,cases,decisionLimit:32,pairLimit:32,perKind:32,challengersPerMatch:3,opportunitiesPerMatch:4,version:4};
const cf=path.join(output,'config.json');if(fs.existsSync(cf))assert.deepEqual(read(cf),cfg);else save(cf,cfg);
const results=[],challengers=[],opportunities=[],captures=[];
const paused=()=>fs.existsSync(path.join(output,'PAUSE'));
for(const [seed,seat,pair] of cases){
 if(paused())break;
 const f=path.join(output,'capture-'+seed+'.json');
 let archive;
 if(fs.existsSync(f)){archive=read(f);assert.equal(archive.version,compat.engineVersion);}
 else{
  const rows=[];
  const g=await play({seed,seat,deckPair:pairs[pair],decisionLimit:cfg.decisionLimit,decisionAudit:r=>rows.push(r)});
  archive={version:compat.engineVersion,seed,seat,rows,steps:g.steps,judgments:g.audited,illegal:g.illegal,timeouts:g.timeouts,result:g.result};save(f,archive);
 }
 captures.push({seed,seat,steps:archive.steps,judgments:archive.judgments,illegal:archive.illegal,timeouts:archive.timeouts,result:archive.result});
 for(const [i,j] of adjacentOrderPairs(archive.rows,cfg.pairLimit,cfg.perKind)){
  if(paused())break;
  const f=path.join(output,'review-'+seed+'-'+i+'.json');
  let x;if(fs.existsSync(f))x=read(f);else{
   x={matchKey:String(seed),indexes:[i,j],report:await reviewActionOrder(E,archive.rows[i],archive.rows[j])};
   save(f,x);
  }
  results.push(x);console.log(JSON.stringify({seed,indexes:x.indexes,...x.report,evidence:orderEvidence(x.report)}));
 }
 // A separate, bounded counterfactual lane explores actual first choices
 // that were not followed by the other legal action in the record.
 const used=new Set();
 for(const [i,row] of archive.rows.entries()){
  if(paused()||used.size>=cfg.challengersPerMatch)break;
  if(row.timedOut||!['play_item','play_supporter','bench_basic','attach_energy','evolve','use_ability','play_stadium'].includes(row.after?.type)||used.has(row.after.type))continue;
  used.add(row.after.type);
  const f=path.join(output,'challenger-'+seed+'-'+i+'.json');
  let x;if(fs.existsSync(f))x=read(f);else{x={matchKey:String(seed),index:i,report:await reviewChallengerOrder(E,row)};save(f,x);}
  challengers.push(x);console.log(JSON.stringify({seed,index:i,...x.report,evidence:orderEvidence(x.report)}));
 }
 const scanned=new Set();
 for(const [i,row] of archive.rows.entries()){
  if(paused()||scanned.size>=cfg.opportunitiesPerMatch)break;
  if(row.timedOut||!['evolve','play_supporter','bench_basic','play_stadium','play_item'].includes(row.after?.type)||scanned.has(row.after.type))continue;
  scanned.add(row.after.type);
  const f=path.join(output,'opportunity-'+seed+'-'+i+'.json');
  let x;if(fs.existsSync(f))x=read(f);else{x={matchKey:String(seed),index:i,report:await discoverLostOpportunity(E,row)};save(f,x);}
  opportunities.push(x);console.log(JSON.stringify({seed,index:i,...x.report,evidence:orderEvidence(x.report)}));
 }
}
const counts={};for(const r of results)counts[r.report.status]=(counts[r.report.status]||0)+1;
const counterfactualCounts={};for(const r of challengers)counterfactualCounts[r.report.status]=(counterfactualCounts[r.report.status]||0)+1;
const opportunityCounts={};for(const r of opportunities)opportunityCounts[r.report.status]=(opportunityCounts[r.report.status]||0)+1;
const summary={engineVersion:compat.engineVersion,captures,counts,positions:results.length,hypotheses:summarizeOrderEvidence(results),dependencyFamilies:dependencyFamilies(results),counterfactual:{positions:challengers.length,counts:counterfactualCounts,hypotheses:summarizeOrderEvidence(challengers)},opportunities:{positions:opportunities.length,counts:opportunityCounts,hypotheses:summarizeOrderEvidence(opportunities)},paused:paused(),approved:false};
save(path.join(output,'summary.json'),summary);console.log('SUMMARY',JSON.stringify(summary));
