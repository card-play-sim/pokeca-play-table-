import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {buildRoleReader,gustTargetEvidence,relativeGustEvidence} from '../research/shared-learning/opponent-target-evidence.mjs';
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),E=Function('window',bundle+';return window.Pokeca;')({});
const reader=buildRoleReader(bundle),f=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/opponent-target-evidence-natural.json.gz')));
assert.equal(f.source,'synthetic_tournament_replay');
const q=E.getAIPolicyOptions(f.root,f.actor),a=gustTargetEvidence(reader,q,f.before),b=gustTargetEvidence(reader,q,f.after);
assert(a&&b);assert.notDeepEqual(a,b);
assert.equal(b.target.counter,false);assert.equal(b.target.latentCounter,true);
assert.equal(relativeGustEvidence(reader,q,f.before,f.after,{status:'equal'}),null);
assert.equal(relativeGustEvidence(reader,q,f.before,f.after,{status:'improved',outcomes:[{direction:1},{direction:0}]}),null);
// Controlled positive label tests serialization only. Real comparison
// for this synthetic natural root was equal, NOT improved.
const e=relativeGustEvidence(reader,q,f.before,f.after,{status:'improved',outcomes:[{direction:1},{direction:1}]});
assert(e&&e.approved===false);assert.notDeepEqual(e.preferred,e.rejected);
assert(!JSON.stringify(e).includes('reference-'));assert(!JSON.stringify(e).includes('マシマシラ'));
assert.equal(gustTargetEvidence(reader,q,{type:'end_turn'}),null);
const concealed=structuredClone(q.observation);concealed.players.find(p=>p.id!==concealed.turnPlayer).hand=[{id:'PRIVATE_SHOULD_NOT_UPLOAD'}];
assert.equal(gustTargetEvidence(reader,{...q,observation:concealed},f.before),null);
console.log('PASS distinguish same gust effect by public target role and readiness; no fabricated improvement');
