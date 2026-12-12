'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {predecessorInformation,developAttacker} = require('./command11-strategy.cjs');

function fixture(legalActions) {
  return {
    observation:{
      turnPlayer:'you',
      players:[
        {id:'you',active:{id:'lead'},bench:[{id:'reserve'}],deckCount:18,hand:[{}],prizes:4},
        {id:'ai',prizes:4},
      ],
    },
    legalActions,
  };
}

test('use legal information from the same predecessor before committing evolution',()=>{
  const evolve={type:'evolve',targetInstanceId:'reserve'};
  const use={type:'use_ability',sourceInstanceId:'reserve',abilityId:'draw'};
  const runtime={record:()=>({abilities:[{effectId:'draw',
    plan:{commands:['DRAW'],mechanic:'ABILITY_DRAW_CARDS',amount:2}}]})};
  const q=fixture([evolve,use]);
  assert.equal(predecessorInformation(q,evolve,runtime,()=>false),use);
  assert.equal(predecessorInformation(q,evolve,runtime,()=>true),evolve);
  q.observation.players[0].deckCount=4;
  assert.equal(predecessorInformation(q,evolve,runtime,()=>false),evolve);
});

test('direct an attachment toward a stronger known route when it preserves the current attack window',()=>{
  const attach={type:'attach_energy',cardIndex:0,target:'active'};
  const reserve={type:'attach_energy',cardIndex:0,target:0};
  const q=fixture([attach,reserve]);
  const runtime={previewAITransition:()=>({}),previewAIOptions:()=>({moves:[]})};
  const rankRoute=(_board,_own,_rival,action)=>action===reserve?16:0;
  assert.equal(developAttacker(q,attach,runtime,()=>false,6,rankRoute),reserve);
  const gainsAttack={...runtime,previewAIOptions:()=>({moves:[{}]})};
  assert.equal(developAttacker(q,attach,gainsAttack,()=>false,6,rankRoute),attach);
  assert.equal(developAttacker(q,attach,runtime,()=>true,6,rankRoute),attach);
});
