'use strict';
const assert=require('node:assert/strict');
const {chooseRepeatedEnergyLookahead,repeatedEnergyMoveGain}=require('../engine/pokeca_ai_strategy.cjs');
const card=(id,damage,energyCards=[])=>({id,hp:200,kind:'pokemon',energyCards,attacks:[{damage,cost:['草']}]});
const grass={id:'e1',energyType:'草'},psychic={id:'e2',energyType:'超'};
const own={id:'you',active:card('a',120,[grass]),bench:[card('b',10,[psychic])],hand:[],deck:[],prizeCards:[]};
const opp={id:'ai',active:card('c',10),bench:[],hand:[],deck:[],prizeCards:[]};
const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:7,players:[own,opp]};
const plan={mechanic:'MASS_ATTACHED_ENERGY_MOVE',repeated:true,count:1,source:'ownField',target:'ownOther'};
const move=(e,to)=>({type:'use_ability',sourceInstanceId:'a',abilityId:'m',selections:{energy:[e],moveTo0:[to]}});
const first=move('e1','b'),second=move('e2','a'),reverse=move('e1','a');
const stop={type:'end_turn'},attack={type:'attack_turn',attackIndex:0};
const stage=s=>s.players[0].active.energyCards.some(e=>e.id==='e2')?2:s.players[0].active.energyCards.length?0:1;
let calls=0;
const runtime={
 record:()=>({abilities:[{effectId:'m',plan}]}),
 energyUnits:c=>c.energyCards.map(e=>[e.energyType]),
 previewAIRepeatedEnergyMoves:s=>stage(s)===1?[reverse,second]:[],
 previewAITransition:(s,actor,a)=>{calls++;const n=JSON.parse(JSON.stringify(s)),p=n.players[0],cards=[p.active,...p.bench];const from=cards.find(c=>c.energyCards.some(e=>e.id===a.selections.energy[0]));const to=cards.find(c=>c.id===a.selections.moveTo0[0]);if(!from||!to||from===to)return null;to.energyCards.push(from.energyCards.splice(from.energyCards.findIndex(e=>e.id===a.selections.energy[0]),1)[0]);return n;},
 previewAIOptions:s=>({moves:stage(s)===2?[attack]:[],next:[]}),
 previewAIAttack:(s)=>({damage:stage(s)===2?200:0,exact:true,prizes:2})
};
const input={observation:g,legalActions:[first,stop]},before=JSON.stringify(input);
assert(repeatedEnergyMoveGain(own,first,runtime)<0,'first step is locally inferior');
assert.deepEqual(chooseRepeatedEnergyLookahead(input,runtime),first,'find complete two-step knockout');
assert.equal(JSON.stringify(input),before);
assert.equal(chooseRepeatedEnergyLookahead(input,runtime,{maxDepth:1}),null);
assert.equal(chooseRepeatedEnergyLookahead(input,{...runtime,previewAIRepeatedEnergyMoves:()=>[reverse]}),null,'reject repeated allocation');
assert.equal(chooseRepeatedEnergyLookahead({...input,observation:{...g,referenceRngState:2}},runtime),null);
assert.equal(chooseRepeatedEnergyLookahead({...input,legalActions:[first,attack,stop]},{...runtime,previewAIAttack:()=>({damage:200,exact:true,prizes:2})}),null);
calls=0;chooseRepeatedEnergyLookahead(input,runtime,{nodeBudget:1});assert.equal(calls,1);
console.log('REPEATED_ENERGY_LOOKAHEAD_PASS');
