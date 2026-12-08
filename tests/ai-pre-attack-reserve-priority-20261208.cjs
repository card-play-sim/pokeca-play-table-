'use strict';
const fs=require('node:fs');
const s=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const block=s.slice(s.indexOf('function chooseReservePreparationBeforeAttack('),s.indexOf('function chooseTacticalCandidate('));
const assert=require('node:assert/strict');
const choose=new Function("const id=c=>c?.id||c?.cardId;const hp=c=>c.hp-(c.damage||0);const strategyFor=()=>({profile:{energy:{}}});const attackPotential=c=>(c.power||0)+(c.energyCards||[]).length*40;const publicExchange=g=>g.exchange??30;\n"+block+"\nreturn chooseReservePreparationBeforeAttack;")();
const a={type:'attack_turn',attackIndex:0},b={type:'attach_energy',target:0,cardIndex:0},e={type:'evolve',cardId:'e',targetInstanceId:'b'},bench={type:'bench_basic',cardId:'c'};
const g={referenceEffectValidation:true,turnPlayer:'you',players:[{id:'you',active:{id:'a',hp:100,attacks:[{plan:{mechanic:'VANILLA_DAMAGE'}}]},bench:[{id:'b',hp:100,power:30,energyCards:[]}],hand:[{kind:'energy',energyType:'炎'},{id:'e',hp:180,power:120},{id:'c',hp:70,power:40}],deck:[],prizeCards:[]},{id:'ai',active:{hp:180},hand:[],deck:[],prizeCards:[]}]};
const q={observation:g,legalActions:[a,b,e]},snap=JSON.stringify(q);
function runtime({win=false,changed=false,uncertain=false,unsafe=false,noAttack=false,fail=false}={}){
 return {energyUnits:()=>[],previewAIAttack:state=>({damage:state.prepared&&changed?40:80,exact:!uncertain,win,prizes:0}),
 previewAIOptions:()=>({moves:noAttack?[]:[a]}),
 previewAITransition:(state,actor,act)=>{if(fail)return null;const p=state.players[0];let cards=p.bench.map(c=>({...c}));if(act===b)cards[0].energyCards=[p.hand[0]];if(act===e)cards[0]={...p.hand[1],id:'b'};if(act===bench)cards.push(p.hand[2]);return {...state,prepared:true,exchange:unsafe?-100:30,players:[{...p,bench:cards},state.players[1]]};}};
}
assert.equal(choose(q,a,runtime()),e);
assert.equal(choose({...q,legalActions:[a,b]},a,runtime()),b);
assert.equal(choose(q,a,runtime({win:true})),a);
assert.equal(choose(q,a,runtime({changed:true})),a);
assert.equal(choose(q,a,runtime({uncertain:true})),a);
assert.equal(choose(q,a,runtime({unsafe:true})),a);
assert.equal(choose(q,a,runtime({noAttack:true})),a);
assert.equal(choose(q,a,runtime({fail:true})),a);
assert.equal(choose({...q,observation:{...g,referenceRngState:1}},a,runtime()),a);
assert.equal(choose({...q,observation:{...g,players:[{...g.players[0],bench:[]},g.players[1]]},legalActions:[a,bench]},a,runtime()),bench);
assert.equal(JSON.stringify(q),snap);
console.log('RESERVE_PRIORITY_11_PASS');
