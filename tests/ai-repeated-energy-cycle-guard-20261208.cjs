'use strict';
const assert=require('node:assert/strict');
// The production bundler resolves the extensionless adapter module.
 // Isolate the pure policy guard here; the exact-match job exercises the real bundle.
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../engine/pokeca_ai_port.cjs'),'utf8');
const mod={exports:{}};
vm.runInNewContext(source,{module:mod,exports:mod.exports,require:name=>{
 if(name==='./pokeca_mobile_adapter')return {};
 throw Error('Unexpected unit-test dependency '+name);
}},{filename:'pokeca_ai_port.cjs'});
const guard=(...args)=>Array.from(mod.exports.avoidRepeatedEnergyCycles(...args));
const plan={mechanic:'MASS_ATTACHED_ENERGY_MOVE',repeated:true,count:1,source:'ownField',target:'ownField',commands:['MOVE_ENERGY']};
const runtime={record:c=>c?.id==='a'?{abilities:[{effectId:'move',plan}]}:null};
const mon=(id,energyCards=[])=>({id,energyCards});
const base={referenceEffectValidation:true,turnPlayer:'you',turnNumber:20,players:[{id:'you',active:mon('a'),bench:[mon('b',[{id:'e'}]),mon('c')],hand:[]},{id:'ai',hand:[]}]};
const pass={type:'end_turn'},move=dest=>({type:'use_ability',sourceInstanceId:'a',abilityId:'move',selections:{energy:['e'],moveTo0:[dest]}}),back=move('a'),forward=move('c'),empty={...back,selections:{energy:[]}};
const event=(type,details)=>({turnNumber:20,player:'you',type,details});
const prior=[event('effect_command',{command:'MOVE_ENERGY',energyId:'e',sourceInstanceId:'a',targetInstanceId:'b'}),event('ability_used',{effectId:'move'})];
const run=(g=base,h=prior,as=[back,forward,empty,pass])=>guard(g,'you',as,h,runtime);
assert.deepEqual(run(),[forward,pass]);
assert.deepEqual(run(base,[]),[back,forward,pass]);
assert.deepEqual(run(base,[...prior,event('attach_energy',{})]),[back,forward,pass]);
assert.deepEqual(run({...base,turnNumber:21}),[back,forward,pass]);
assert.deepEqual(run({...base,pendingReferenceChoice:{kind:'PROMOTE'}}),[back,forward,empty,pass]);
assert.deepEqual(run({...base,referenceRngState:2}),[back,forward,empty,pass]);
assert.deepEqual(run(base,prior,[back]),[back]);
assert.deepEqual(run(base,prior,[move('b'),pass]),[pass]);
const multi=[event('effect_command',{command:'MOVE_ENERGY',energyId:'e',sourceInstanceId:'c',targetInstanceId:'a'}),event('ability_used',{effectId:'move'}),...prior];
assert.deepEqual(run(base,multi),[pass]);
console.log('ENERGY_CYCLE_GUARD_9_PASS');
