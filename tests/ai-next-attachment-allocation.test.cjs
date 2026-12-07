'use strict';
const assert=require('node:assert/strict');
const {chooseAttachmentAllocation}=require('../engine/pokeca_ai_strategy.cjs');
const a={type:'attach_energy',target:'active',cardIndex:0},b={type:'attach_energy',target:0,cardIndex:0},attack={type:'attack_turn',attackIndex:0};
function scenario(opts={}){
 const energy={kind:'energy',energyType:'炎',isSpecial:!!opts.special};
 const active={id:'a',hp:60,energyCards:[],attacks:[{cost:[],damage:20}]};
 const reserve={id:'b',hp:100,energyCards:[],attacks:[{cost:['炎'],damage:120}]};
 const rival={id:'c',hp:180,energyCards:[],attacks:[{cost:[],damage:80}]};
 const own={id:'you',active,bench:[reserve],hand:[energy],deck:[],prizeCards:[],prizes:4,normalEnergyAttached:!!opts.spent};
 const enemy={id:'ai',active:rival,bench:[],hand:opts.hidden?[{kind:'pokemon'}]:[],deck:[],prizeCards:[],prizes:4};
 const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:5,players:[own,enemy]};
 if(opts.rng)g.referenceRngState=123;
 const runtime={
  previewAITransition(state,actor,action){
   if(opts.reject&&action===a)return null;
   const p=state.players[0],attach=c=>({...c,energyCards:[energy]});
   return {...state,players:[{...p,hand:[],normalEnergyAttached:true,active:action.target==='active'?attach(p.active):p.active,bench:action.target===0?[attach(p.bench[0])]:p.bench},state.players[1]]};
  },
  previewAIOptions(state,actor){
   const c=state.players.find(p=>p.id===actor).active;
   return {moves:c&&(c.id==='a'||c.id==='c'||c.id==='b'&&c.energyCards.length)?[attack]:[]};
  },
  previewAIAttack(state,actor){
   const p=state.players.find(p=>p.id===actor),c=p.active;
   if(c.id==='c')return {exact:true,damage:opts.survives?10:80,prizes:1,win:false};
   if(c.id==='b')return {exact:true,damage:120,prizes:0,win:false};
   const attached=c.energyCards.length>0;
   return {exact:!(opts.unknown&&attached),damage:opts.power&&attached?180:opts.chip&&attached?100:20,prizes:opts.power&&attached?1:0,win:!!(opts.win&&attached)};
  }
 };
 return {input:{observation:g,legalActions:[a,b]},runtime};
}
const cases=[
 ['reserve counterattack',{},b],
 ['preserve current knockout',{power:true},a],
 ['preserve immediate win',{win:true},a],
 ['no reserve benefit when active survives',{survives:true},a],
 ['unknown attack',{unknown:true},a],
 ['special energy',{special:true},a],
 ['spent attachment',{spent:true},a],
 ['hidden hand',{hidden:true},a],
 ['hidden rng',{rng:true},a],
 ['unknown transition',{reject:true},a]
];
for(const [name,opts,expected] of cases){
 const {input,runtime}=scenario(opts),snapshot=JSON.stringify(input);
 assert.equal(chooseAttachmentAllocation(input,a,runtime),expected,name);
 assert.equal(JSON.stringify(input),snapshot,'observation changed: '+name);
}
const guardCases=[
 ['keep reserve despite immediate chip gain',{chip:true,survives:true},b],
 ['permit additional immediate knockout',{power:true},a],
 ['permit terminal victory',{win:true},a],
 ['keep reserve if active attack uncertain',{unknown:true},b],
 ['keep reserve when rival can knock out active',{chip:true},b]
];
for(const [name,opts,expected] of guardCases){
 const {input,runtime}=scenario(opts),snapshot=JSON.stringify(input);
 assert.equal(chooseAttachmentAllocation(input,b,runtime),expected,name);
 assert.equal(JSON.stringify(input),snapshot,'observation changed: '+name);
}
console.log('PASS '+(cases.length+guardCases.length)+' attachment allocation cases and observation immutability');
