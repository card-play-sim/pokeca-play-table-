'use strict';
// Offline comparison only. Never use the actual future outcomes, hidden
// execution checkpoint or annotations as policy input. No automatic adoption.
// Usage: node scripts/replay-standard-learning.cjs log.json [candidate.bundle.js]
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function compare(log,bundle){
 const dataset=log.learning;
 assert(dataset?.version===1&&dataset.status==='finished','finished learning export required');
 const sandbox={window:{},console,performance,setTimeout,Math:Object.create(Math)};
 sandbox.Math.random=()=>{throw Error('policy must not consume execution RNG');};
 vm.runInNewContext(bundle,sandbox);
 const policy=sandbox.window.Pokeca.chooseTacticalCandidate;
 const rows=[];
 for(const r of dataset.records){
  const q=JSON.parse(JSON.stringify(r.features)),g=q.observation;
  const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  assert.equal(actor,'ai');assert(!Object.hasOwn(g,'referenceRngState'));
  assert(!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length),'hidden zone in policy input');
  const before=JSON.stringify(q),trace=[];
  const choice=policy({...q,decisionTrace:e=>trace.push(JSON.parse(JSON.stringify(e)))});
  assert.equal(JSON.stringify(q),before,'policy mutated features');
  const k=JSON.stringify(choice),legal=q.legalActions.some(a=>JSON.stringify(a)===k);
  const changed=JSON.stringify(r.selected)!==k;
  const annotation=r.annotation;
  const reviewed=annotation?.status==='verified'&&annotation.preferredAction&&q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(annotation.preferredAction));
  rows.push({decisionId:r.decisionId,group:r.group,old:r.selected,new:choice,oldReason:r.selectionReason,
    newReason:trace.findLast(e=>e.stage==='tactical_final'&&JSON.stringify(e.action)===k)?.reason??null,
    legal,changed,trace,observedOutcome:r.outcome,
    // A change is not an improvement without an independently verified label.
    verifiedAgreement:reviewed?k===JSON.stringify(annotation.preferredAction):null});
 }
 return {matchId:dataset.matchId,group:dataset.group,total:rows.length,changed:rows.filter(r=>r.changed).length,
  illegal:rows.filter(r=>!r.legal).length,missingReason:rows.filter(r=>!r.newReason).length,
  verifiedLabels:rows.filter(r=>r.verifiedAgreement!==null).length,rows};
}
if(require.main===module){
 const [, ,path,bundlePath='ui/engine.bundle.js']=process.argv;
 if(!path)throw Error('Usage: node scripts/replay-standard-learning.cjs log.json [candidate.bundle.js]');
 console.log(JSON.stringify(compare(JSON.parse(fs.readFileSync(path,'utf8')),fs.readFileSync(bundlePath,'utf8')),null,2));
}
module.exports={compare};
