'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {verify}=require('../scripts/validate-release-print-preservation.cjs');
const corrected=JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json')).records.find(r=>r.officialCardId==='47168');
const wrong={...structuredClone(corrected),facts:{...corrected.facts,prizeCount:1,rulePokemon:false}};
const base={records:[wrong]},next={records:[corrected]};
assert.deepEqual(verify(base,next).correctedExPrizeMetadata,['47168']);
assert.deepEqual(verify(next,next).correctedExPrizeMetadata,[]);
assert.throws(()=>verify(base,{records:[]}),/PREVIOUS_RELEASE_CHANGED/);
for(const tamper of [
 r=>{r.facts.hp++},r=>{r.attacks[0].damage='999'},r=>{r.source.htmlSha256='bad'},
 r=>{r.facts.prizeCount=3},r=>{r.name='別のex'}
]){
 const modified=structuredClone(corrected);tamper(modified);
 assert.throws(()=>verify(base,{records:[modified]}),/PREVIOUS_RELEASE_CHANGED/);
}
assert.throws(()=>verify(base,next,()=>({html:'not the official evidence'})),/OFFICIAL_EVIDENCE_MISMATCH/);
console.log('PASS evidence-gated ex prize correction only; rejects unrelated facts, effect changes, missing records and invalid evidence');
