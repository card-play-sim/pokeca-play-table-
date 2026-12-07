'use strict';
const assert=require('node:assert/strict');
const {chooseReserveForecast}=require('../engine/pokeca_ai_strategy.cjs');
const attack={type:'attack_turn',attackIndex:0},pass={type:'end_turn'},attach={type:'attach_energy',target:0,cardIndex:0};
function scenario({win=false,uncertain=false,unsafe=false,weak=false,special=false,spent=false,hidden=false,transition=true,passOnly=false}={}){
 const energy={id:'e',kind:'energy',energyType:'炎',isSpecial:special};
 const active={id:'a',hp:60,energyCards:[],attacks:[{cost:[],damage:20}]};
 const reserve={id:'b',hp:100,energyCards:[],attacks:[{cost:['炎'],damage:weak?10:120}]};
 const rival={id:'c',hp:180,energyCards:[],attacks:[{cost:[],damage:80}]};
 const own={id:'you',active,bench:[reserve],hand:[energy],deck:[],prizeCards:[],prizes:4,normalEnergyAttached:spent};
 const enemy={id:'ai',active:rival,bench:[],hand:hidden?[{kind:'pokemon'}]:[],deck:[],prizeCards:[],prizes:4};
 const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:5,players:[own,enemy]};
 const selected=passOnly?pass:attack;
 const runtime={
  energyUnits(c){return c.energyCards.map(e=>[e.energyType]);},
  previewAITransition(state,actor,action){
   if(!transition)return null;
   return {...state,players:state.players.map(p=>p.id===actor?{...p,hand:[],normalEnergyAttached:true,bench:[{...p.bench[0],energyCards:[energy]}]}:p)};
  },
  previewAIOptions(state,actor){
   const c=state.players.find(p=>p.id===actor).active;
   const moves=c&&(c.id==='c'||c.id==='a'&&!passOnly||c.id==='b'&&c.energyCards.length)?[attack]:[];
   return {moves,next:[]};
  },
  previewAIAttack(state,actor){
   const p=state.players.find(p=>p.id===actor),c=p.active;
   if(c.id==='c')return {exact:true,damage:80,prizes:1,win:false};
   if(c.id==='b')return {exact:true,damage:weak?10:120,prizes:0,win:false};
   return {exact:!uncertain,damage:unsafe&&p.normalEnergyAttached?10:20,prizes:0,win};
  }
 };
 return {input:{observation:g,legalActions:[selected,attach]},selected,runtime};
}
const cases=[
 ['ready counterattack',{},attach],
 ['prepare instead of passing',{passOnly:true},attach],
 ['preserve win',{win:true},attack],
 ['unknown attack',{uncertain:true},attack],
 ['weaker current attack',{unsafe:true},attack],
 ['weak reserve',{weak:true},attack],
 ['special energy excluded',{special:true},attack],
 ['attachment already spent',{spent:true},attack],
 ['hidden cards rejected',{hidden:true},attack],
 ['unknown transition',{transition:false},attack]
];
for(const [name,opts,expected] of cases){
 const {input,selected,runtime}=scenario(opts);
 assert.equal(chooseReserveForecast(input,selected,runtime),expected,name);
}
console.log('PASS '+cases.length+' reserve forecast cases');
