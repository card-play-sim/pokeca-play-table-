// Actual tournament-derived replay fixture from #574, packed using #575.
// Output a short local-only archive for the Chromium Worker regression.
import fs from 'node:fs';import {gunzipSync,gzipSync} from 'node:zlib';import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {packHumanResearch} from '../ui/learning-client.mjs';
import {resolveReplayAction} from '../ui/human-exact-review.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),engineVersion=createHash('sha256').update(bundle).digest('hex');
const E=Function('window',bundle+';return window.Pokeca;')({}),f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/action-order-natural-98400.json.gz')));
let g=structuredClone(f.rows[0].root);const initialState=structuredClone(g),steps=[];
const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok);
for(const [i,row] of f.rows.entries()){
 const beforeState=structuredClone(g),action=await resolveReplayAction(E,beforeState,row.actor,row.after);assert(action);
 assert(port.dispatch(row.actor,action).ok);
 steps.push({sequence:i+1,playerId:row.actor,beforeState,afterState:structuredClone(g),action,result:{ok:true},legality:'LEGAL'});
}
// The actual canonical chain is a sampled prefix, not a claim this was a
// full finished tournament match. Header simulates the saved archive API.
const humanResearch=packHumanResearch({initialState,steps});assert.equal(humanResearch.missing,null);
const archive={codec:1,header:{schema:1,finished:true,regulation:'H/I/J',aiVersion:'standard:'+engineVersion,engineVersion,humanResearch},steps:[]};
console.log(JSON.stringify({engineVersion,blob:gzipSync(JSON.stringify(archive)).toString('base64')}));
