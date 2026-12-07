'use strict';
const assert=require('node:assert/strict');
const {chooseTreeCandidate}=require('../engine/pokeca_ai_strategy.cjs');
const attack={type:'attack_turn',attackIndex:0};
const pass={type:'end_turn'};
const supporter={type:'play_supporter',cardId:'boss'};
const retreat={type:'retreat',benchInstanceId:'reserve',energyIds:[]};
const item={type:'play_item',cardId:'item'};
function scenario(route,{terminal=false,passing=false}={}){
  const own={id:'you',prizes:terminal?1:3,active:{id:'a',kind:'pokemon',hp:100,damage:0,energyCards:[],attacks:[]},
    bench:[{id:'reserve',kind:'pokemon',hp:100,damage:0,energyCards:[],attacks:[]}],
    hand:[{id:'boss',kind:'trainer'},{id:'item',kind:'trainer'}],discard:[],deckCount:20};
  const enemy={id:'ai',prizes:4,active:{id:'b',hp:100,damage:0},bench:[],hand:[],discard:[]};
  const observation={referenceEffectValidation:true,turnPlayer:'you',turnNumber:8,stage:0,players:[own,enemy]};
  const input={observation,legalActions:[passing?pass:attack,route[0]]};
  const runtime={record:c=>c,energyUnits:()=>[],
    previewAIAttack:(s,actor)=>actor!=='you'||s.turnNumber!==8?{damage:0,exact:true}:
      s.stage===route.length?{damage:100,exact:true,prizes:1,win:terminal}:{damage:10,exact:true,prizes:0,win:false},
    previewAITransition:(s,actor,move)=>route[s.stage]===move?{...s,stage:s.stage+1}:null,
    previewAIOptions:(s,actor)=>({moves:actor==='you'&&s.turnNumber===8?[attack]:[],next:s.stage<route.length?[route[s.stage]]:[]})};
  const before=JSON.stringify(input);
  const selected=chooseTreeCandidate(input,passing?pass:attack,runtime);
  assert.equal(JSON.stringify(input),before,'search must not mutate live state');
  return selected;
}
assert.equal(scenario([supporter]),attack,'preserve attack instead of spending supporter for nonterminal KO');
assert.equal(scenario([retreat]),attack,'preserve attack instead of retreating for nonterminal KO');
assert.equal(scenario([item,supporter]),attack,'guard applies to the entire sampled route');
assert.equal(scenario([supporter],{terminal:true}),supporter,'allow exact match-winning supporter');
assert.equal(scenario([retreat],{terminal:true}),retreat,'allow exact match-winning retreat');
assert.equal(scenario([supporter],{passing:true}),supporter,'allow new attack instead of passing');
assert.equal(scenario([item]),item,'keep noncommitting productive preparation');
console.log('PASS 7 tree commitment scenarios and observation immutability');
