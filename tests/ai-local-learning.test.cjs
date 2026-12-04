'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const src=fs.readFileSync('ui/mobile.js','utf8').split('// AI_LEARNING_BEGIN:')[1].split('// AI_LEARNING_END')[0];
const create=new Function(src.slice(src.indexOf('\n'))+'\nreturn createLocalAiLearner;')();
function fixtures(create,baseline,assert){
 const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
 const a={type:'attack_turn',attackIndex:0},b={type:'attack_turn',attackIndex:1};
 const o={turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:3,active:{officialCardId:'1',hp:150,types:['雷'],energyCards:[],attacks:[{name:'a',damage:30,cost:[]},{name:'b',damage:30,cost:[]}]} ,bench:[],hand:[]},{id:'you',prizes:3,active:{officialCardId:'2',hp:120},bench:[{}],hand:[]}]};
 const won={status:'finished',winner:'ai'},lost={status:'finished',winner:'you'};
 const play=(id,expected,outcome)=>{const l=create(storage,baseline),before=JSON.stringify(o),c=l.choose(id,o,[a,b]);assert.equal(c.action,expected);assert.equal(JSON.stringify(o),before);assert.ok(c.credit);l.record(id,c.credit);l.finish(id,outcome);l.finish(id,outcome);};
 for(let i=0;i<3;i++)play('loss'+i,a,lost);
 for(let i=0;i<3;i++)play('win'+i,b,won);
 let l=create(storage,baseline);assert.equal(l.choose('next',o,[a,b]).action,b,'learned preference survives reload');
 const data=JSON.parse([...memory.values()][0]),row=Object.values(data.stats)[0];assert.deepEqual(row,{a:{n:3,w:0},b:{n:3,w:3}},'duplicate completion ignored');
 assert.equal(l.choose('only',o,[a]).action,a,'no invented action');
 const c=l.choose('abandoned',o,[a,b]);l.record('abandoned',c.credit);l.finish('abandoned',{status:'active'});assert.deepEqual(JSON.parse([...memory.values()][0]).stats,data.stats);
 l.invalidate('abandoned');l.finish('abandoned',won);assert.deepEqual(JSON.parse([...memory.values()][0]).stats,data.stats);
 o.players[1].active.hp=30;assert.equal(l.choose('ko',o,[a,b]).credit,null,'known knockout is not explored');
 o.players[1].active.hp=120;o.players[0].active.attacks[1].damage=20;assert.equal(l.choose('strong',o,[a,b]).action,a,'never prefer weaker printed damage');
 const unavailable=create({getItem(){throw Error('disabled')},setItem(){throw Error('disabled')}},baseline);assert.equal(unavailable.choose('s',o,[a,b]).action,a);
}
fixtures(create,chooseBaseline,assert);
console.log('PASS local AI tie learning, persistence, completed outcomes, deduplication, legality and storage fallback');
