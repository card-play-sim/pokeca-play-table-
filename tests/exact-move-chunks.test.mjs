import fs from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {reviewRecordedMoveChunk} from '../ui/archive-tactical-evidence.mjs';
import {resolveReplayAction} from '../ui/human-exact-review.mjs';
import {describeExactMove} from '../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const {rows}=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const f=rows.find(x=>x.expected==='improved'&&x.root.turnNumber===10);
const action=await resolveReplayAction(E,f.root,f.actor,f.before);
let state=structuredClone(f.root);
const port=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(port.loadGame(state).ok);
const result=port.dispatch(f.actor,action);assert(result.ok);
const step={sequence:1,playerId:f.actor,action,beforeState:f.root,afterState:state,legality:'LEGAL',result};
const source=describeExactMove(E.getAIPolicyOptions(f.root,f.actor).observation,f.before,E);
let progress=null,total=0,found=0,chunks=0,report;
do{
 report=await reviewRecordedMoveChunk(E,step,{maxSteps:36,maxAlternatives:2,previous:progress});
 assert(report.compared>total||report.complete);
 total=report.compared;progress=report.progress?JSON.parse(JSON.stringify(report.progress)):null;chunks++;
 for(const x of report.pairs){
  assert.equal(x.pair.length,3);
  assert.deepEqual(x.pair[x.incumbentBad?0:1],source);
  if(x.incumbentBad)found++;
 }
 assert(chunks<200);
}while(!report.complete);
assert.equal(total,report.total);
assert(found>0);
console.log(JSON.stringify({compared:total,chunks,badWitnesses:found,counts:report.counts,fixture:true}));
