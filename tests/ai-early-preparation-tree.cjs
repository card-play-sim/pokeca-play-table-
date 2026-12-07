'use strict';
const assert=require('node:assert/strict');
const {chooseEarlyPreparationCandidate}=require('../engine/pokeca_ai_strategy.cjs');
const card=(id,hp)=>({id,hp,kind:'pokemon',energyCards:[],attacks:[]});
const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:7,players:[
{id:'you',active:card('a',200),bench:[card('b',200)],hand:[],deck:[],prizeCards:[],discard:[],prizes:3},
{id:'ai',active:card('c',150),bench:[],hand:[],deck:[],prizeCards:[],discard:[],prizes:3}]};
const normal={type:'attach_energy',cardIndex:0,target:'active'};
const better={type:'attach_energy',cardIndex:0,target:0};
const evolve={type:'evolve',cardId:'evo',targetInstanceId:'b'};
const attack={type:'attack_turn',attackIndex:0};
const stop={type:'end_turn'};
let calls=0;
const runtime={
 energyUnits:()=>[],record:()=>null,
 previewAITransition:(s,actor,a)=>{calls++;const n=JSON.parse(JSON.stringify(s));
  if(!s.stage&&a===normal)n.stage='normal';
  else if(!s.stage&&a===better)n.stage='better';
  else if(s.stage==='better'&&a===evolve)n.stage='combo';
  else return null;
  return n;
 },
 previewAIOptions:s=>({moves:['normal','combo'].includes(s.stage)?[attack]:[],next:s.stage==='better'?[evolve]:[]}),
 previewAIAttack:s=>({damage:s.stage==='combo'?150:s.stage==='normal'?20:0,exact:true,prizes:s.stage==='combo'?2:0})
};
const input={observation:g,legalActions:[normal,better,stop]};
const before=JSON.stringify(input);
assert.equal(chooseEarlyPreparationCandidate(input,normal,runtime),better,'find superior two-step preparation before normal attach');
assert.equal(JSON.stringify(input),before);
assert.equal(chooseEarlyPreparationCandidate({...input,observation:{...g,referenceRngState:1}},normal,runtime),normal);
assert.equal(chooseEarlyPreparationCandidate(input,normal,{...runtime,previewAITransition:()=>null}),normal);
assert.equal(chooseEarlyPreparationCandidate({...input,legalActions:[normal,better,attack,stop]},normal,{...runtime,previewAIAttack:()=>({damage:150,exact:true,prizes:2})}),normal);
assert.equal(chooseEarlyPreparationCandidate(input,normal,{...runtime,previewAIAttack:s=>({damage:s.stage==='combo'?150:20,exact:false,prizes:2})}),normal);
calls=0;assert.equal(chooseEarlyPreparationCandidate(input,normal,runtime,{nodeBudget:1}),normal);assert.equal(calls,1);
console.log('EARLY_PREPARATION_TREE_PASS');
