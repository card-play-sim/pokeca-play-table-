'use strict';
const assert=require('node:assert/strict');
const {nextTurnRecovery}=require('../engine/pokeca_ai_strategy.cjs');
const energy={id:'e',kind:'energy',energyType:'炎'},evolution={id:'ev',kind:'pokemon'},attack={type:'attack_turn',attackIndex:0};
const attach={type:'attach_energy',cardIndex:0,target:'active'},evolve={type:'evolve',cardId:'ev',targetInstanceId:'a'},retreat={type:'retreat',benchInstanceId:'b',energyIds:[]};
function scenario(opts={}){
 const own={id:'you',active:{id:'a',hp:100,energyCards:[]},bench:[{id:'b',hp:100,energyCards:[]}],hand:[energy,evolution],deck:[],prizeCards:[],prizes:4};
 const rival={id:'ai',active:{id:'c',hp:100},bench:[],hand:[{kind:'unknown'}],handCount:1,deck:[],prizeCards:[],prizes:4};
 const state={referenceEffectValidation:true,turnPlayer:'you',players:[own,rival]};
 if(opts.rng)state.referenceRngState=1;
 if(opts.hidden)rival.hand=[energy];
 if(opts.deck)rival.deck=[energy];
 if(opts.pending)state.pendingReferenceChoice={};
 if(opts.unknownOwn)own.hand=[{kind:'unknown'}];
 let transitions=0;
 const runtime={
  previewAIOptions(g,actor,{preparations}){
   const p=g.players[0],ready=opts.two?p.active.evolved&&p.active.energyCards.length:opts.retreat?p.active.id==='b':p.active.energyCards.length;
   const next=preparations?[...(!p.active.energyCards.length?[attach]:[]),...(!p.active.evolved?[evolve]:[]),...(p.active.id==='a'?[opts.paid?{...retreat,energyIds:['x']}:retreat]:[])]:[];
   return {moves:ready?[attack]:[],next};
  },
  previewAITransition(g,actor,a){
   transitions++;assert.equal(g.players[1].hand.length,0);assert.equal(g.players[1].handCount,1);
   if(opts.reject)return null;
   const p=g.players[0],active=a.type==='attach_energy'?{...p.active,energyCards:[energy]}:a.type==='evolve'?{...p.active,evolved:true}:p.bench[0];
   return {...g,players:[{...p,active},g.players[1]]};
  },
  previewAIAttack(){return {exact:!opts.uncertain,damage:100,prizes:1,win:!!opts.win};}
 };
 return {state,runtime,transitions:()=>transitions};
}
for(const [name,opts,expected] of [
 ['known attachment',{},117],['two-step evolution and attachment',{two:true},109],
 ['free retreat',{retreat:true},117],['paid retreat rejected',{retreat:true,paid:true},0],
 ['unknown damage',{uncertain:true},0],['private hand rejected',{hidden:true},0],
 ['private deck rejected',{deck:true},0],['private rng rejected',{rng:true},0],
 ['pending selection rejected',{pending:true},0],['unknown own draw rejected',{unknownOwn:true},0],
 ['illegal transition rejected',{reject:true},0],['future victory capped',{win:true},227]
]){
 const {state,runtime,transitions}=scenario(opts),before=JSON.stringify(state);
 assert.equal(nextTurnRecovery(state,'you',runtime,6),expected,name);
 assert.ok(transitions()<=6,name+' transition budget');
 assert.equal(JSON.stringify(state),before,name+' immutable observation');
}
console.log('PASS 12 next-turn recovery cases, privacy and bounded search');
