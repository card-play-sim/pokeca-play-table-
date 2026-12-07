'use strict';
const assert=require('node:assert/strict');
const {chooseDevelopmentRoute,visibleDevelopmentValue}=require('../engine/pokeca_ai_strategy.cjs');
const mon=(id,damage)=>({id,name:id,kind:'pokemon',hp:200,damage:0,energyCards:[],attacks:damage?[{cost:['草'],damage}]:[]});
const energy={id:'e',kind:'energy',energyType:'草'};
const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:3,players:[
{id:'you',active:mon('a',0),bench:[mon('b',200)],hand:[energy],discard:[],deck:[],prizeCards:[],prizes:5},
{id:'ai',active:mon('c',0),bench:[],hand:[],discard:[],deck:[],prizeCards:[],prizes:5}]};
const active={type:'attach_energy',cardIndex:0,target:'active'},reserve={type:'attach_energy',cardIndex:0,target:0},stop={type:'end_turn'},attack={type:'attack_turn',attackIndex:0};
const runtime={energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),record:()=>null,
previewAIOptions:()=>({moves:[],next:[]}),previewAIAttack:()=>({exact:true,damage:0}),
previewAITransition:(state,actor,a)=>{if(a.type!=='attach_energy'||!state.players[0].hand.length)return null;const n=JSON.parse(JSON.stringify(state)),p=n.players[0];(a.target==='active'?p.active:p.bench[a.target]).energyCards.push(p.hand.shift());return n;}};
const input={observation:g,legalActions:[active,reserve,stop]},before=JSON.stringify(input);
assert(visibleDevelopmentValue(runtime.previewAITransition(g,'you',reserve),'you',runtime)>visibleDevelopmentValue(g,'you',runtime));
assert.equal(chooseDevelopmentRoute(input,active,runtime),reserve,'develop reserve rather than waste attachment');
assert.equal(chooseDevelopmentRoute(input,stop,runtime),reserve,'develop reserve rather than pass');
assert.equal(chooseDevelopmentRoute({...input,legalActions:[active,stop]},stop,runtime),stop,'do not waste energy');
assert.equal(chooseDevelopmentRoute({...input,observation:{...g,referenceRngState:1}},active,runtime),active);
assert.equal(chooseDevelopmentRoute({...input,legalActions:[...input.legalActions,attack]},active,{...runtime,previewAIAttack:()=>({exact:true,damage:200,win:true})}),active);
assert.equal(chooseDevelopmentRoute({...input,legalActions:[...input.legalActions,attack]},active,{...runtime,previewAIAttack:()=>({exact:false,damage:null})}),active);
assert.equal(chooseDevelopmentRoute(input,active,runtime,{nodeBudget:1}),active);
assert.equal(JSON.stringify(input),before);
// Preserve existing placement/evolution priorities; reserve value alone must
// not replace them (paired tournament loss seed 4093835116).
for(const normal of [{type:'bench_basic',cardId:'new'},{type:'evolve',cardId:'stage1',targetInstanceId:'b'}]){
 let probes=0;
 const spy={...runtime,previewAITransition:(...args)=>{probes++;return runtime.previewAITransition(...args);}};
 assert.equal(chooseDevelopmentRoute({...input,legalActions:[...input.legalActions,normal]},normal,spy),normal);
 assert.equal(probes,0);
}
// The exact ability gate must protect an attachment which unlocks a usable
// counter transfer, even if the alternative has a higher setup score.
const abilityRuntime={...runtime,publicCounterTransferReady:(state,actor,holder)=>holder==='a'&&state.players[0].active.energyCards.length>0};
assert.equal(chooseDevelopmentRoute(input,active,abilityRuntime),active);
assert.equal(chooseDevelopmentRoute(input,active,{...abilityRuntime,publicCounterTransferReady:()=>false}),reserve);
console.log('VISIBLE_DEVELOPMENT_ROUTE_PASS');
console.log('COUNTER_TRANSFER_SETUP_GUARD_PASS');
