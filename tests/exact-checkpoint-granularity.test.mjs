// Same archived board, same engine and bounds; only checkpoint granularity
// differs. Compare the full final result, incl. actual known bad witness.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {analyzeTacticalArchive} from '../ui/archive-tactical-evidence.mjs';
import {resolveReplayAction} from '../ui/human-exact-review.mjs';
import {buildRoleReader} from '../ui/opponent-target-evidence.mjs';
import {packHumanResearch} from '../ui/learning-client.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),reader=buildRoleReader(bundle),E=reader.engine,engineVersion=createHash('sha256').update(bundle).digest('hex');
const {rows}=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const f=rows.find(x=>x.expected==='improved'&&x.root.turnNumber===10);
const action=await resolveReplayAction(E,f.root,f.actor,f.before);
let state=structuredClone(f.root);
const port=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(port.loadGame(state).ok);
const result=port.dispatch(f.actor,action);assert(result.ok);
const step={sequence:1,turnNumber:f.root.turnNumber,playerId:f.actor,action,beforeState:f.root,afterState:state,legality:'LEGAL',result};
const packed=packHumanResearch({initialState:f.root,steps:[step]});assert.equal(packed.missing,null);
const opts={engineVersion,limit:12,chunk:1,maxSteps:36,exactEnabled:true};
const run=async exactPassLimit=>{
 let checkpoint=null,report,passes=0,elapsed=0,maxMs=0,previous=[0,0,0];
 do{
  const t=performance.now();report=await analyzeTacticalArchive(E,reader,packed,{...opts,exactPassLimit,checkpoint});
  const ms=performance.now()-t;elapsed+=ms;maxMs=Math.max(maxMs,ms);passes++;
  if(!report.complete){
   const cp=report.checkpoint,next=[cp.cursor,cp.exactCursor,cp.moveProgress?.nextOffset??0];
   assert(next[0]>previous[0]||next[0]===previous[0]&&(next[1]>previous[1]||next[1]===previous[1]&&next[2]>previous[2]));
   previous=next;
  }
  checkpoint=JSON.parse(JSON.stringify(report.checkpoint));assert(passes<500);
 }while(!report.complete);
 return {report,passes,elapsed,maxMs};
};
const baseline=await run(24),short=await run(1);
assert.deepEqual(short.report,baseline.report,'changing checkpoint cadence may not change any result or candidate witness');
assert(short.passes>baseline.passes);assert(short.report.exactBad.length>0,'known bad witness must not disappear');
console.log(JSON.stringify({sameFinalReport:true,bad:short.report.exactBad.length,pairs:short.report.exactPairs.length,alternatives:short.report.checkpoint.moveAlternatives,originalPasses:baseline.passes,newPasses:short.passes,originalMaxMs:Math.round(baseline.maxMs),newMaxMs:Math.round(short.maxMs),oldTotalMs:Math.round(baseline.elapsed),newTotalMs:Math.round(short.elapsed)}));
