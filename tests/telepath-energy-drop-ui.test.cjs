'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('ui/mobile.js','utf8');
const start=src.indexOf('  function dropOn(el)'),end=src.indexOf('  function pointerStart',start);
assert(start>=0&&end>start,'dropOn slice');
let option,used,resolved,selectedValue,highlighted;
const sandbox={
  actionFor:()=>option,
  dispatch:(actor,action)=>{used.push([actor,action]);return {ok:true};},
  resolveOption:async o=>{resolved.push(o);return true;},
  port:{getHandOptions:()=>[]},
  highlight:()=>{highlighted++;},
};
Object.defineProperty(sandbox,'selected',{get:()=>selectedValue,set:v=>{selectedValue=v;}});
vm.createContext(sandbox);vm.runInContext(src.slice(start,end),sandbox);
const setup=o=>{option=o;used=[];resolved=[];selectedValue='en1';highlighted=0;};
(async()=>{
  // Telepath Psychic Energy: attach option carries a bench-search request.
  // Drag/tap placement must resolve the request (choose up to 2 Basic Psychic
  // Pokemon to bench) instead of dispatching the bare attach action.
  setup({key:'holder1',action:{type:'attach_energy',cardIndex:0,target:'active'},
    requests:[{key:'cards',kind:'CARD',min:0,max:2,candidates:[{id:'d1'},{id:'d2'}],inspection:{privateTo:'you',cards:[]}}]});
  assert.equal(sandbox.dropOn({}),true);
  await new Promise(r=>setImmediate(r));
  assert.equal(resolved.length,1,'attach with requests must go through resolveOption');
  assert.equal(resolved[0],option);
  assert.equal(used.length,0,'bare attach must not be dispatched without selections');

  // Plain energy attach without requests keeps the direct dispatch path.
  setup({key:'holder1',action:{type:'attach_energy',cardIndex:0,target:'active'},requests:[]});
  assert.equal(sandbox.dropOn({}),true);
  assert.equal(used.length,1);
  assert.equal(resolved.length,0);
  assert.equal(selectedValue,null);

  // Tool attach with an on-attach request is resolved the same way.
  setup({key:'holder1',action:{type:'attach_tool',cardId:'tool1',targetInstanceId:'holder1'},
    requests:[{key:'cards',kind:'CARD',min:0,max:1,candidates:[{id:'d1'}]}]});
  assert.equal(sandbox.dropOn({}),true);
  await new Promise(r=>setImmediate(r));
  assert.equal(resolved.length,1);
  assert.equal(used.length,0);

  // No matching option: drop is rejected as before.
  setup(null);
  assert.equal(sandbox.dropOn({}),false);
  assert.equal(used.length,0);
  assert.equal(resolved.length,0);

  console.log('TELEPATH_ENERGY_DROP_UI_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
