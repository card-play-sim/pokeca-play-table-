import fs from 'node:fs';import assert from 'node:assert/strict';import {gunzipSync} from 'node:zlib';
import {describeMove,describeTargetMove,sameTargetAction,targetFeatureVotes,targetFeaturePreferences,targetFeatureChoice,validTargetRule,validProModel,proChoice} from '../ui/learning-policy-runtime.mjs';
import {validateTrial} from '../research/shared-learning/human-exact-review.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-strategic-regression.json.gz')));assert.equal(f.source,'synthetic_tournament_replay');
const c={regulation:'H/I/J',engineVersion:'a'.repeat(64),basePolicy:'b'.repeat(64)};let good=0,bad=0,unchanged=0;const votes=new Map();
for(const r of f.rows){const q=E.getAIPolicyOptions(r.root,r.actor),find=x=>q.legalActions.find(y=>JSON.stringify(x)===JSON.stringify(y)),a=find(r.before),b=find(r.after);assert(a&&b);assert(sameTargetAction(q.observation,a,b,E));
 const from=describeTargetMove(q.observation,a,E),to=describeTargetMove(q.observation,b,E);assert(from&&to);assert.notDeepEqual(from,to);const rule={from,to,weight:2};assert(validTargetRule(rule));
 const model={schema:7,...c,rules:[rule],approved:false,fallback:null};assert(validProModel(model,c));
 const proof=await validateTrial(E,{beforeState:r.root,playerId:r.actor},{changed:true,before:a,after:b},{maxSteps:36});assert.equal(proof.status,r.expected);
 const trace={};const picked=proChoice({...q,legalActions:[a,b]},a,r.receipt,model,E,trace);const legacy=x=>[0,1,2,6,8].map(k=>describeMove(q.observation,x,r.receipt?.strategy?.plan,E)[k]);
 if(r.expected==='improved'){assert.deepEqual(legacy(a),legacy(b));assert.equal(from[3],0);assert.equal(to[3],2);targetFeatureVotes(votes,from,to,r.seed);assert.equal(picked,b);
 const duplicated=structuredClone(q.observation),me=duplicated.players.find(p=>p.id===duplicated.turnPlayer);const index=me.hand.length;me.hand.push({...me.hand[b.cardIndex],id:'equivalent-basic-fixture'});const equivalent={...b,cardIndex:index};assert.equal(targetFeatureChoice({observation:duplicated,legalActions:[a,equivalent,b]},a,model,E,{}),b);good++;}else{assert.equal(picked,a);bad++;}
 if(picked===a)unchanged++;
 console.log(JSON.stringify({seed:r.seed,turn:r.root.turnNumber,proved:proof.status,oldSame:JSON.stringify(legacy(a))===JSON.stringify(legacy(b)),changed:picked!==a,trace:trace.reason}));
}
assert.equal(good,2);assert.equal(bad,1);assert.equal(targetFeaturePreferences(votes).length,0,'two turns in same seed are not independent');
console.log('PASS real tournament exact routes: 2 improved choices enabled, 1 regression blocked, same seed not approved');
