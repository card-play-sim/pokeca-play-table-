'use strict';
const fs=require('node:fs'),s=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const block=s.slice(s.indexOf('function chooseOpeningRetreatHold('),s.indexOf('function chooseTacticalCandidate('));
const assert=require('node:assert/strict');
const choose=new Function("const id=x=>x.id;const hp=x=>x.hp-(x.damage||0);const attackReward=h=>h.damage;const futureTurn=(g,a,n)=>({...g,turnNumber:g.turnNumber+n,turnPlayer:a,players:g.players.map(p=>({...p,normalEnergyAttached:false}))});const chooseStrategicCandidate=q=>q.legalActions.find(x=>x.type==='end_turn');\n"+block+"\nreturn chooseOpeningRetreatHold;")();
const a={id:'a',name:'A',hp:190,energyCards:[],need:2},b={id:'b',name:'B',hp:210,energyCards:[],need:3},enemy={id:'enemy',hp:100,energyCards:[],need:2};
const g={referenceEffectValidation:true,turnNumber:1,turnPlayer:'you',players:[{id:'you',active:a,bench:[b],hand:[{kind:'energy',energyType:'超'},{kind:'energy',energyType:'草'}],prizes:6},{id:'ai',active:enemy,bench:[],hand:[],prizes:6}]};
const retreat={type:'retreat',benchInstanceId:'b',energyIds:[]},attach={type:'attach_energy',cardIndex:0,target:'active'},attach2={...attach,cardIndex:1},pass={type:'end_turn'};
const q={observation:g,legalActions:[retreat,attach,attach2,pass]},snap=JSON.stringify(q);
const runtime={
 previewAITransition:(s,actor,x)=>{const p=s.players.find(p=>p.id===actor);let next;if(x.type==='retreat')next={...p,active:p.bench[0],bench:[p.active]};else if(x.type==='attach_energy'&&!p.normalEnergyAttached&&p.hand[x.cardIndex])next={...p,active:{...p.active,energyCards:[...p.active.energyCards,p.hand[x.cardIndex]]},hand:p.hand.filter((_,i)=>i!==x.cardIndex),normalEnergyAttached:true};else return null;return {...s,players:s.players.map(p=>p.id===actor?next:p)};},
 previewAIOptions:(s,actor)=>{const p=s.players.find(p=>p.id===actor);return {moves:p.active.energyCards.length>=p.active.need?[{type:'attack_turn'}]:[]};},
 previewAIAttack:(s,actor)=>({exact:true,damage:actor==='you'?60:200})};
assert.equal(choose(q,retreat,runtime),attach);
const own=patch=>({...q,observation:{...g,players:[{...g.players[0],...patch},g.players[1]]}});
assert.equal(choose(own({hand:[g.players[0].hand[0]]}),retreat,runtime),retreat);
assert.equal(choose(own({bench:[{...b,need:2}]}),retreat,runtime),retreat);
assert.equal(choose(own({hand:[...g.players[0].hand,{kind:'pokemon',evolvesFrom:'A'}]}),retreat,runtime),retreat);
assert.equal(choose({...q,observation:{...g,turnNumber:2}},retreat,runtime),retreat);
assert.equal(choose({...q,observation:{...g,referenceRngState:1}},retreat,runtime),retreat);
assert.equal(choose({...q,legalActions:[...q.legalActions,{type:'attack_turn'}]},retreat,runtime),retreat);
assert.equal(choose({...q,observation:{...g,players:[g.players[0],{...g.players[1],active:{...enemy,need:0}}]}},retreat,runtime),retreat);
const attached=own({active:{...a,energyCards:[g.players[0].hand[0]]},normalEnergyAttached:true,hand:[g.players[0].hand[1]]});
assert.equal(choose({...attached,legalActions:[retreat,pass]},retreat,runtime),pass);
assert.equal(JSON.stringify(q),snap);
console.log('OPENING_RETREAT_HOLD_10_PASS');
