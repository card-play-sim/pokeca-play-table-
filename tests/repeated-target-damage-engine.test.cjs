'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const context={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),context);
const E=context.window.Pokeca,W=require('../scripts/lib/shared-effect-engine-worker.cjs');
const records=E.getReferenceEffectCatalog({includeExtensions:true}).records.filter(r=>r.name==='オリーヴァex');
assert(records.length,'no registered prints');
for(const r of records){
 const i=r.attacks.findIndex(a=>a.name==='オイルマシンガン');assert(i>=0,r.officialCardId);
 const e={...r.attacks[i],effectIndex:i};
 assert.equal(e.plan.mechanic,'ATTACK_REPEAT_TARGET_DAMAGE');assert.equal(e.plan.count,6);assert.equal(e.plan.unit,20);
 const result=W.verifyCase(W.prepare(r,e,'attack'),e);
 assert.equal(result.status,'SUCCEEDED',JSON.stringify(result));
 console.log('OIL_MACHINE_GUN_ENGINE_PASS',r.officialCardId);
}
console.log('OIL_MACHINE_GUN_PRINT_COUNT',records.length);
