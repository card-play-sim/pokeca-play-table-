'use strict';
const assert=require('node:assert/strict');
const {attackPotential,knownEvolutionAttachmentGain,preparationRank}=require('../engine/pokeca_ai_strategy.cjs');
const fire={kind:'energy',energyType:'炎'},water={kind:'energy',energyType:'水'};
const basic={id:'b',kind:'pokemon',name:'Basic',hp:70,energyCards:[],attacks:[{cost:[],damage:10}]};
const other={id:'o',kind:'pokemon',name:'Other',hp:70,energyCards:[],attacks:[{cost:[],damage:10}]};
const evolution={id:'e',kind:'pokemon',name:'Evolution',evolvesFrom:'Basic',hp:150,attacks:[{cost:['炎'],damage:120}]};
const own={active:other,bench:[basic],hand:[fire,water,evolution]};
const runtime={energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType])};
const power=c=>attackPotential(c,[],{'炎':8,'水':8},runtime.energyUnits(c));
assert(knownEvolutionAttachmentGain(own,basic,fire,power)>0);
assert.equal(knownEvolutionAttachmentGain(own,basic,water,power),0);
assert.equal(knownEvolutionAttachmentGain(own,other,fire,power),0);
assert.equal(knownEvolutionAttachmentGain({...own,hand:[fire]},basic,fire,power),0);
assert.equal(knownEvolutionAttachmentGain(own,{...basic,energyCards:[fire]},fire,power),0);
// Since PR #442, preparation value follows the continuous objective
// priorities from objectiveFor, not the phase label: setup value declines
// as finish pressure rises but never drops to zero, because a lost attacker
// makes development necessary again. strategyFor always supplies the
// objective, so the test does the same. Priorities below mirror
// objectiveFor outputs for a non-operational board (setup) and an
// operational board at two prizes (finish).
const strategy={phase:'setup',deck:'evolution',profile:{energy:{'炎':8,'水':8}}};
const rank=(cardIndex,target,priorities)=>preparationRank({},own,{}, {type:'attach_energy',cardIndex,target},{...strategy,objective:{priorities}},runtime);
const setupPriorities={setup:0.75,exchange:0.2,finish:0.05};
const finishPriorities={setup:0.19,exchange:0.45,finish:0.36};
assert(rank(0,0,setupPriorities)>rank(1,0,setupPriorities));
assert(rank(0,0,setupPriorities)>rank(0,'active',setupPriorities));
assert.equal(rank(1,0,setupPriorities),0);
// In finish, attaching to a Bench Basic whose evolution is in hand prepares
// a concrete closing attacker, so it retains value; the wrong energy type
// still gains nothing, and finish pressure never raises the value.
assert(rank(0,0,finishPriorities)>0);
assert(rank(0,0,finishPriorities)<=rank(0,0,setupPriorities));
assert.equal(rank(1,0,finishPriorities),0);
console.log('ATTACHMENT_EVOLUTION_VALUE_PASS');
