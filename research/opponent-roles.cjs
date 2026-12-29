'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ctx={window:{},performance,setTimeout,console};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8')
 .replace('function opponentRoles(', 'window.roles=opponentRoles;function opponentRoles('),ctx);
ctx.window.Pokeca.getReferenceEffectCatalog({includeExtensions:true});
const make=(damage,commands,mechanic='DAMAGE')=>({hp:180,damage:0,energyCards:[],
 attacks:[{cost:[],damage:String(damage),plan:{mechanic,commands:['DAMAGE']}}],
 abilities:[{plan:{commands}}]});
const own={active:make(0,[]),bench:[]};
const side={active:make(200,[]),bench:[make(60,['DRAW'],'ITEM_LOCK'),make(0,['MOVE_DAMAGE_COUNTERS'])]};
const read=()=>ctx.window.roles(side,{}, {players:[side,own]},own);
const [a,b,c]=read();
assert(a.primary&&b.backup&&b.draw&&b.lock&&c.counter);
side.bench.push(make(200,[]));
assert(read()[0].denial<a.denial);
side.bench.push(make(0,['DRAW','MOVE_DAMAGE_COUNTERS']));
const after=read();
assert(after.find(x=>x.card===b.card).denial<b.denial);
assert(after.find(x=>x.card===c.card).denial<c.denial);
Object.defineProperty(side,'hand',{get(){throw Error('private hand')}});
read();
