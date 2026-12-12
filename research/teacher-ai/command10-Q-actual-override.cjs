'use strict';
// Verify the actual Q override through recorded canonical dispatch and
// replay only the mandatory settlement, not a new tournament comparison.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const root=process.argv[2];assert(root);
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz'));assert.equal(files.length,12);
const report={schema:'command10-Q-actual-override-audit-v1',sourceRun:48914745690,adoptionApproved:false,matches:files.length,checked:0,overrides:0,verified:0,unknown:0,terminalMatches:0,terminalMismatches:0,unresolved:0,cases:[]};
for(const f of files){
 const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
 for(let i=0;i<match.log.length;i++){
  const row=match.log[i],g=row.guard;if(!g)continue;
  report.checked++;
  if(!g.verifiedWin){report.unknown++;continue;}
  report.verified++;
  if(g.reason!=='verified_multi_win_override')continue;
  report.overrides++;
  assert(row.pro&&row.result.ok&&g.prediction.known&&g.prediction.win);
  assert(row.candidates.some(a=>JSON.stringify(a)===JSON.stringify(g.action)));
  assert.deepEqual(row.action,g.action);
  // Full match receipt proves final outcome, but only call the override
  // itself terminal if all subsequent actions are mandatory settlements.
  const tail=match.log.slice(i+1);
  const mandatory=tail.every(r=>r.observation.pendingPrizeSelection||r.observation.pendingReferenceChoice?.kind==='PROMOTE');
  const settled=match.finished&&mandatory;
  const actualWinner=match.winner??null;
  if(!settled)report.unresolved++;
  else if(actualWinner===row.actor)report.terminalMatches++;
  else report.terminalMismatches++;
  report.cases.push({file:path.basename(f),seed:match.seed,step:row.step,actor:row.actor,turn:row.turnNumber,action:row.action,prediction:g.prediction,dispatchAccepted:row.result.ok,tailActionTypes:tail.map(r=>r.action.type),mandatorySettlementOnly:mandatory,actualWinner,finished:match.finished,settled});
 }
}
fs.mkdirSync('artifacts/command10-Q-actual-override',{recursive:true});
fs.writeFileSync('artifacts/command10-Q-actual-override/summary.json',JSON.stringify(report));
console.log(JSON.stringify(report));
assert.equal(report.checked,5);assert.equal(report.overrides,1);assert.equal(report.terminalMismatches,0);assert.equal(report.terminalMatches,1,'actual override was not proven terminal by full receipt');
