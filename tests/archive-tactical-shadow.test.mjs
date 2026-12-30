import fs from 'node:fs';import {gunzipSync} from 'node:zlib';import assert from 'node:assert/strict';
import {screenTacticalShadow,reviewTacticalShadow} from '../research/shared-learning/archive-tactical-evidence.mjs';
import {resolveReplayAction} from '../research/shared-learning/human-exact-review.mjs';
import {buildRoleReader,relativeGustEvidence} from '../research/shared-learning/opponent-target-evidence.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),E=Function('window',bundle+';return window.Pokeca;')({}),reader=buildRoleReader(bundle);
const f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/opponent-target-evidence-natural.json.gz')));
const action=await resolveReplayAction(E,f.root,f.actor,f.before);assert(action);
let g=structuredClone(f.root);const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
assert(port.loadGame(g).ok);assert(port.dispatch(f.actor,action).ok);
const step={sequence:1,playerId:f.actor,beforeState:f.root,afterState:g,action,result:{ok:true},legality:'LEGAL'};
const q=E.getAIPolicyOptions(f.root,f.actor);
// Artificial candidate for transfer/safety testing only. The fixture
// measured equal, so it MUST NOT qualify when replayed.
const evidence=relativeGustEvidence(reader,q,f.before,f.after,{status:'improved',outcomes:[{direction:1},{direction:1}]});
assert(evidence);
const trial=await screenTacticalShadow(E,reader,step,[{evidence,approved:false}]);
assert(trial.changed,JSON.stringify(trial));assert.deepEqual(trial.after,f.after);
const review=await reviewTacticalShadow(E,step,trial);assert.equal(review.complete,true);
assert(['equal','unknown','regressed'].includes(review.status),JSON.stringify(review));assert.equal(review.approved,false);
const bad=structuredClone(evidence);bad.preferred.target.remainingHP+=10;
assert.equal((await screenTacticalShadow(E,reader,step,[{evidence:bad,approved:false}])).changed,false);
assert.equal((await screenTacticalShadow(E,reader,step,[{evidence,approved:true}])).changed,false);
console.log(JSON.stringify({matchedArtificialCandidate:true,rejectedByExactComparison:review.status,approved:0}));
