'use strict';
const assert=require('node:assert/strict');
const {chooseImmediatePublicWin}=require('../engine/pokeca_ai_strategy.cjs');
const prepare={type:'attach_energy'},a={type:'attack_turn',attackIndex:0},b={type:'attack_turn',attackIndex:1};
const own={id:'you',hand:[],active:{id:'own'},bench:[]},enemy={id:'ai',hand:[],active:{id:'enemy'},bench:[]};
const observation={referenceEffectValidation:true,turnPlayer:'you',players:[own,enemy]};
const input={observation,legalActions:[prepare,a,b,{type:'end_turn'}]};
const ko={exact:true,win:false},win={exact:true,win:true},unknown={exact:false,win:true};
const runtime=(first,second)=>({previewAIAttack:(_g,_p,action)=>{assert(action===a||action===b);return action===a?first:second;}});
assert.equal(chooseImmediatePublicWin(input,runtime(ko,win)),b);
assert.equal(chooseImmediatePublicWin(input,runtime(win,ko)),a);
assert.equal(chooseImmediatePublicWin(input,runtime(ko,unknown)),null);
assert.equal(chooseImmediatePublicWin(input,runtime(ko,ko)),null);
const noPreview={previewAIAttack:()=>{throw Error('Forbidden preview');}};
for(const g of [{...observation,referenceRngState:1},{...observation,pendingReferenceChoice:{}},{...observation,pendingPrizeSelection:{}},{...observation,players:[own,{...enemy,hand:[{}]}]},{...observation,players:[{...own,deck:[{}]},enemy]},{...observation,players:[own,{...enemy,prizeCards:[{}]}]}]){
  assert.equal(chooseImmediatePublicWin({...input,observation:g},noPreview),null);
}
console.log('EARLY_TERMINAL_WIN_10_PASS');
