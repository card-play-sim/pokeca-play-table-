'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const W=require('../scripts/lib/shared-effect-engine-worker.cjs');
const ctx={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx,{timeout:30000});
const rows=ctx.window.Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records;
const tasks=rows.flatMap(r=>r.abilities.map((a,i)=>({r,e:{...a,effectIndex:i}}))).filter(({e})=>e.plan?.mechanic==='MEOWTH_ENTRY'||e.plan?.mechanic==='PASSIVE_TYPED_ATTACK_IMMUNITY'&&e.plan.attacker==='ability');
assert(tasks.some(({e})=>e.plan.mechanic==='MEOWTH_ENTRY'),'ENTRY_PRINTS_MISSING');
assert(tasks.some(({e})=>e.plan.mechanic==='PASSIVE_TYPED_ATTACK_IMMUNITY'),'IMMUNITY_PRINTS_MISSING');
let failed=0;const traces=[];
for(const {r,e} of tasks){
 try{
  let trace;
  const result=W.verifyCase(W.prepare(r,e,'ability'),e,steps=>{trace=steps;});
  if(e.plan.mechanic==='MEOWTH_ENTRY'){
   assert(trace?.length===4);
   traces.push({id:r.officialCardId,trace});
  }
  console.log(JSON.stringify({id:r.officialCardId,name:r.name,effect:e.name,result}));
  assert.equal(result.status,'SUCCEEDED');
 }catch(err){failed++;console.error(JSON.stringify({id:r.officialCardId,name:r.name,effect:e.name,error:String(err.stack||err)}));}
}
console.log('ENTRY_AND_IMMUNITY_TOTAL',tasks.length,'FAILED',failed);
assert.equal(failed,0);
fs.mkdirSync('artifacts',{recursive:true});
fs.writeFileSync('artifacts/issue357-entry-browser-traces.json',JSON.stringify(traces));
