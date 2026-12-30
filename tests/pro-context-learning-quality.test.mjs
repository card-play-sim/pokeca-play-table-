import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {describeMove,contextualVotes,contextualPreferences,validProModel,proChoice,strategicLearningGuard} from '../ui/learning-policy-runtime.mjs';
import {validateTrial} from '../ui/human-exact-review.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const {rows}=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));
const votes=new Map();
const xs=rows.map(f=>{const q=E.getAIPolicyOptions(f.root,f.actor),find=x=>q.legalActions.find(a=>JSON.stringify(x)===JSON.stringify(a));return {f,q,base:find(f.before),alt:find(f.after)}});
let measured=0;
for(const {f,q,base,alt} of xs){
 assert(base&&alt);
 const r=await validateTrial(E,{beforeState:f.root,playerId:f.actor,liveCoins:true},{changed:true,before:base,after:alt},{maxSteps:60});
 // Existing fixtures used an exact recorded RNG state. Requiring both
 // alternate random scenarios can be stricter; never turn a hold into a vote.
 if(r.status!=='improved')continue;
 contextualVotes(votes,describeMove(q.observation,base,f.receipt?.strategy?.plan,E),
  describeMove(q.observation,alt,f.receipt?.strategy?.plan,E),'fixture-'+f.seed);
 measured++;
}
const model={schema:5,...compat,approved:false,rules:contextualPreferences(votes)};
assert(validProModel(model,compat));
let improved=0,blocked=0;
for(const {f,q,base,alt} of xs){
 const chosen=proChoice(q,base,f.receipt,model,E);
 if(f.expected==='regressed'){assert.equal(chosen,base);blocked++;continue;}
 if(chosen===base)continue;
 const r=await validateTrial(E,{beforeState:f.root,playerId:f.actor,liveCoins:true},{changed:true,before:base,after:chosen},{maxSteps:60});
 assert.equal(r.status,'improved');improved++;
}
assert(improved>0);assert.equal(blocked,1);
const bad=structuredClone(model);
bad.rules[0].source[0]=-1;assert(!validProModel(bad,compat));
console.log(JSON.stringify({measured,improved,blocked,approval:false,independentHoldout:false}));
