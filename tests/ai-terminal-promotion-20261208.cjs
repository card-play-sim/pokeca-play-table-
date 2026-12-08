'use strict';
const assert=require('node:assert/strict');
const {chooseTerminalPromotion:choose}=require('../engine/pokeca_ai_strategy.cjs');
const a={type:'resolve_reference_choice',benchInstanceId:'a'},b={type:'resolve_reference_choice',benchInstanceId:'b'};
const g={referenceEffectValidation:true,turnNumber:4,turnPlayer:'ai',attackUsed:true,pendingReferenceChoice:{kind:'PROMOTE',playerId:'you'},players:[{id:'you',active:null,bench:[{id:'a'},{id:'b'}],hand:[{kind:'energy',id:'e'}],deck:[],prizeCards:[]},{id:'ai',active:{id:'enemy'},bench:[],hand:[],deck:[],prizeCards:[]}]};
const q={observation:g,legalActions:[a,b]},snapshot=JSON.stringify(q);
const mock=(winning,exact=true)=>({
 previewAIOptions:(state,actor,opts)=>({moves:opts.attacks?[{type:'attack_turn'}]:[],next:opts.preparations?[{type:'attach_energy',target:'active',cardIndex:0}]:[]}),
 previewAITransition:state=>({...state,prepared:true}),
 previewAIAttack:state=>({exact,damage:100,win:!!winning(state.players[0].active.id,state.prepared)})
});
assert.equal(choose(q,a,mock((id,p)=>id==='b'&&p)),b);
assert.equal(choose(q,a,mock(id=>id==='b')),b);
assert.equal(choose(q,a,mock(()=>true)),a);
assert.equal(choose(q,a,mock(()=>false)),a);
assert.equal(choose(q,a,mock(()=>true,false)),a);
assert.equal(choose({...q,observation:{...g,referenceRngState:1}},a,mock(()=>true)),a);
assert.equal(JSON.stringify(q),snapshot);
console.log('TERMINAL_PROMOTION_7_PASS');
