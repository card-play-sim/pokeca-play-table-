'use strict';
const assert=require('node:assert/strict');
const {chooseTreeCandidate}=require('../engine/pokeca_ai_strategy.cjs');
const attack={type:'attack_turn'}, stop={type:'end_turn'};
const card=(id,hp)=>({id,hp,damage:0,kind:'pokemon',attacks:[]});
const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:5,players:[
{id:'you',active:card('a',100),bench:[],hand:[],deck:[],prizeCards:[],discard:[],prizes:3},
{id:'ai',active:card('b',200),bench:[],hand:[],deck:[],prizeCards:[],discard:[],prizes:1}]};
const runtime={
 previewAIOptions:()=>({moves:[attack],next:[]}),
 previewAIAttack:(state,actor)=>actor==='you'?{damage:20,exact:true,prizes:1}:{damage:state.players[1].active.damage?100:10,exact:true,win:Boolean(state.players[1].active.damage),prizes:1},
 previewAITransition:()=>null
};
const pick=(state,legalActions=[attack,stop],normal=attack,rt=runtime)=>chooseTreeCandidate({observation:state,legalActions},normal,rt);
assert.equal(pick(g),stop,'STOP prevents a visible terminal counterattack');
assert.equal(pick(g,[attack]),attack,'Never invent an illegal end_turn');
assert.equal(pick({...g,referenceRngState:123}),attack,'Reject private RNG input');
assert.equal(pick(g,[attack,stop],attack,{...runtime,previewAIAttack:(s,a)=>a==='you'?{damage:200,exact:true,win:true,prizes:3}:{damage:0,exact:true}}),attack,'Preserve immediate winning attack');
assert.equal(pick(g,[attack,stop],attack,{...runtime,previewAIAttack:(s,a)=>({damage:20,exact:true,prizes:1})}),attack,'Do not pass without a concrete advantage');
console.log('STOP/GO five deterministic regression cases passed');
