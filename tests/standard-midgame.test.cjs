'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const src=require('node:fs').readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const {midgameEvaluator,preferMidgame}=Function('module','require',src+'\nreturn {midgameEvaluator,preferMidgame}')({exports:{}},require);
const mon=(id,damage=100,extra={})=>({id,hp:150,name:id,attacks:[{cost:[],damage}],...extra});
const main=mon('main',150,{prizeCount:2}), spare=mon('spare',80);
const own={active:main,bench:[spare],deckCount:10,hand:[]};
const rival={active:mon('enemy',160),bench:[],prizes:3};
const strategy={plan:{primary:{targetId:'main'},backup:{targetId:'spare'}},profile:{}};
const measure=(stage,side,enemy=rival)=>midgameEvaluator(own,enemy,strategy,{},stage)(side);
test('live backup matters',()=>assert(measure(1,{...own,bench:[]})<0));
test('ready reply outweighs speculative energy',()=>{
 const side={...own,active:{...main,hp:200}};
 assert(measure(2,side)>measure(2,side,{...rival,active:mon('x',0,{attacks:[{cost:['C'],damage:160}]})}));
});
test('equal size hands, live evolution vs dead card',()=>{
 const hand=evolvesFrom=>measure(3,{...own,hand:[{evolvesFrom}]});
 assert(hand('spare')>hand('missing'));
});
test('repeat draw engine',()=>assert(measure(4,{...own,bench:[{...spare,abilities:[{plan:{mechanic:'RECON'}}]}]})>0));
test('bench liability',()=>assert(measure(5,{...own,bench:[{...spare,prizeCount:2}]})<0));
test('combined checkup damage',()=>assert(measure(6,{...own,active:{...main,statusCondition:'BURNED',referenceExtraStatuses:['POISONED']}})<-10));
test('expose cheap backup under lethal pressure',()=>{
 const swap={...own,active:spare,bench:[main]};
 assert(measure(7,swap)>measure(6,swap));
});
test('bounded variation',()=>{
 assert(preferMidgame(30,30,0,()=>0));
 assert(!preferMidgame(30,30,0,()=>.99));
 assert(!preferMidgame(25,30,0,()=>0));
 assert(!preferMidgame(-800,-800,0,()=>0));
});
test('energy matching and redundant copies',()=>{
 const target=mon('charge',0,{attacks:[{cost:['R'],damage:200}]});
 const utility=(...types)=>measure(3,{...own,active:target,hand:types.map(energyType=>({kind:'energy',energyType}))});
 assert(utility('R')>utility('G'));
 assert.equal(utility('R'),utility('R','R'));
});
test('search and draw are live trainer resources',()=>{
 const utility=command=>measure(3,{...own,hand:[{kind:'trainer',mainPlan:{commands:[command]}}]});
 assert(utility('SEARCH_DECK')>utility('DISCARD'));
 assert(utility('DRAW')>utility('DISCARD'));
});
test('deck style changes relative value of pressure and lock',()=>{
 const locked=mon('lock',0,{attacks:[{damage:0,cost:[],plan:{mechanic:'ITEM_LOCK'}}]});
 const position={...own,active:locked};
 const delta=(deck,profile)=>midgameEvaluator(own,rival,{...strategy,deck,profile},{},7)(position);
 assert(delta('balanced',{openingRoles:{control:1}})>delta('balanced',{}));
 assert(delta('pressure',{})<delta('balanced',{}));
});
test('opponent hand is never inspected by midgame scoring',()=>{
 const visible={...rival,get hand(){throw Error('private');}};
 assert.equal(measure(7,own,visible),0);
});
