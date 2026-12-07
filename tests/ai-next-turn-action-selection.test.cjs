'use strict';
const assert=require('node:assert/strict');
const {chooseNextTurnAction}=require('../engine/pokeca_ai_strategy.cjs');
const attack={type:'attack_turn',attackIndex:0},pass={type:'end_turn'},retreat={type:'retreat',benchInstanceId:'b',energyIds:[]},attach={type:'attach_energy',cardIndex:0,target:'active'};
function scenario(opts={}){
 const own={id:'you',active:{id:'a',hp:100,energyCards:[]},bench:[{id:'b',hp:100,energyCards:[]}],hand:opts.noHand?[]:[{id:'e',kind:'energy',energyType:'炎'}],deck:[],prizeCards:[],prizes:4};
 const rival={id:'ai',active:{id:'c',hp:150},bench:[],hand:opts.hidden?[{kind:'energy'}]:[],handCount:1,deck:[],prizeCards:[],prizes:4};
 const observation={referenceEffectValidation:true,turnPlayer:'you',turnNumber:5,players:[own,rival]};
 if(opts.rng)observation.referenceRngState=1;
 if(opts.pending)observation.pendingReferenceChoice={};
 const r=opts.paid?{...retreat,energyIds:['e']}:retreat;
 const selected=opts.pass?pass:attack;
 const input={observation,legalActions:[selected,r]};
 const runtime={
  previewAIOptions(g,actor,{preparations}){
   const p=g.players.find(s=>s.id===actor);
   if(actor==='ai')return {moves:[attack],next:[]};
   return {moves:opts.pass&&g.turnNumber===5?[]:[attack],next:preparations&&p.active.id==='b'&&p.hand.length&&!p.active.energyCards.length?[attach]:[]};
  },
  previewAITransition(g,actor,a){
   if(opts.reject)return null;
   const p=g.players[0];
   if(a.type==='retreat')return {...g,players:[{...p,active:p.bench[0],bench:[p.active]},g.players[1]]};
   if(a.type==='attach_energy')return {...g,players:[{...p,hand:[],active:{...p.active,energyCards:[p.hand[0]]}},g.players[1]]};
   return null;
  },
  previewAIAttack(g,actor){
   if(actor==='ai')return {exact:true,damage:10};
   const p=g.players[0],b=p.active.id==='b',future=g.turnNumber>5;
   const damage=!b&&opts.ko?150:!opts.noGain&&b&&future&&p.active.energyCards.length?150:b&&opts.worse?10:20;
   return {exact:!opts.unknown,damage,prizes:1,win:damage>=150};
  }
 };
 return {input,selected,r,runtime};
}
for(const [name,opts,changed] of [
 ['next turn recovery changes real action',{},true],['pass can prepare next turn',{pass:true},true],
 ['preserve immediate KO',{ko:true},false],['preserve unknown attack',{unknown:true},false],
 ['preserve stronger immediate damage',{worse:true},false],['no forecast gain',{noGain:true},false],
 ['no known hand',{noHand:true},false],['paid retreat rejected',{paid:true},false],
 ['hidden hand rejected',{hidden:true},false],['hidden rng rejected',{rng:true},false],
 ['pending choice rejected',{pending:true},false],['illegal transition rejected',{reject:true},false]
]){
 const {input,selected,r,runtime}=scenario(opts),snapshot=JSON.stringify(input);
 assert.equal(chooseNextTurnAction(input,selected,runtime),changed?r:selected,name);
 assert.equal(JSON.stringify(input),snapshot,name+' immutable observation');
}
console.log('PASS 12 direct next-turn action selection cases');
