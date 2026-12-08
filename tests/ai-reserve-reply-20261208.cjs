'use strict';
const assert=require('node:assert/strict');
const {chooseReserveReply}=require('../engine/pokeca_ai_strategy.cjs');
const mon=(id,hp,damage=0)=>({id,kind:'pokemon',name:id,hp,damage,prizeCount:1,energyCards:[]});
const energy={id:'e',kind:'energy',energyType:'草'};
const normal={type:'attach_energy',cardIndex:0,target:'active'},alternative={type:'attach_energy',cardIndex:0,target:0};
const observation={referenceEffectValidation:true,turnPlayer:'you',turnNumber:5,players:[
{id:'you',active:mon('active',60),bench:[mon('reserve',120)],prizes:4,hand:[energy],handCount:1,discard:[],deckCount:20},
{id:'ai',active:mon('enemy',100),bench:[],prizes:4,hand:[],handCount:3,discard:[],deckCount:20}
]};
const input={observation,legalActions:[normal,alternative,{type:'end_turn'}]};
const runtime={
record:()=>({attacks:[{plan:{mechanic:'VANILLA_DAMAGE'}}]}),
previewAITransition(g,actor,a){if(a.type!=='attach_energy')return null;const n=JSON.parse(JSON.stringify(g)),p=n.players[0];(a.target==='active'?p.active:p.bench[a.target]).energyCards.push(p.hand.splice(a.cardIndex,1)[0]);p.handCount=p.hand.length;return n;},
previewAIOptions(g,actor,{attacks}){const p=g.players.find(p=>p.id===actor);return {moves:attacks&&(actor==='ai'||p.active?.id==='reserve'&&p.active.energyCards.length)?[{type:'attack_turn',attackIndex:0}]:[],next:[]};},
previewAIAttack(g,actor){return {exact:true,damage:actor==='ai'?70:110,prizes:1,win:false};}
};
const select=(i=input,r=runtime)=>chooseReserveReply(i,normal,r);
assert.equal(select(),alternative);
assert.equal(select({...input,legalActions:[normal,alternative,{type:'attack_turn',attackIndex:0}]}),normal);
assert.equal(select({...input,legalActions:[normal,alternative,{type:'retreat'}]}),alternative);
assert.equal(select({...input,observation:{...observation,referenceRngState:1}}),normal);
assert.equal(select({...input,observation:{...observation,players:[observation.players[0],{...observation.players[1],hand:[energy]}]}}),normal);
assert.equal(select({...input,observation:{...observation,players:[observation.players[0],{...observation.players[1],prizes:1}]}}),normal);
assert.equal(select(input,{...runtime,previewAIAttack:()=>({exact:false,damage:100,prizes:1})}),normal);
assert.equal(select(input,{...runtime,record:()=>({attacks:[{plan:{mechanic:'ATTACK_APPLY_STATUS'}}]})}),normal);
assert.equal(select(input,{...runtime,previewAIAttack:(g,actor)=>({exact:true,damage:actor==='ai'?70:20,prizes:1,win:false})}),normal);
const before=JSON.stringify(input);select();assert.equal(JSON.stringify(input),before);
assert.equal(select({...input,legalActions:[normal,alternative,{type:'evolve'}]}),alternative);
const retreat={type:'retreat',energyIds:[],benchInstanceId:'reserve'};
const r2={...runtime,previewAITransition(g,actor,a){
 if(a.type!=='retreat')return runtime.previewAITransition(g,actor,a);
 const n=JSON.parse(JSON.stringify(g)),p=n.players[0];[p.active,p.bench[0]]=[p.bench[0],p.active];return n;
},previewAIOptions(g,actor,{attacks,preparations}){
 const p=g.players.find(p=>p.id===actor);
 return {moves:attacks&&(actor==='ai'||p.active?.id==='reserve'&&p.active.energyCards.length)?[{type:'attack_turn',attackIndex:0}]:[],next:preparations&&actor==='you'&&p.hand.length?[normal]:[]};
},previewAIAttack(g,actor){return {exact:true,damage:actor==='ai'?70:110,prizes:1,win:actor==='you'};}};
assert.equal(select({...input,legalActions:[normal,retreat]},r2),retreat);
assert.equal(chooseReserveReply(input,normal,runtime,{nodeBudget:0}),normal);
console.log('RESERVE_REPLY_ROUTES_13_PASS');
