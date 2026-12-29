'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ctx={window:{},performance,setTimeout,console};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8')
 .replace('function opponentRoles(', 'window.roles=opponentRoles;function opponentRoles(')
 .replace('function opponentDenialAdjustment(', 'window.adjust=opponentDenialAdjustment;function opponentDenialAdjustment('),ctx);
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
// Enumerable getter catches accidental spreading of a concealed zone.
Object.defineProperty(side,'hand',{enumerable:true,get(){throw Error('private hand')}});
Object.defineProperty(side,'deck',{enumerable:true,get(){throw Error('private deck')}});
Object.defineProperty(side,'prizeCards',{enumerable:true,get(){throw Error('private prizes')}});
side.handCount=7;own.handCount=4;
read();
// A spent hand-entry draw effect is not equivalent to an ongoing engine.
const entry=make(0,['DRAW']);entry.abilities[0].text='このカードを手札からベンチに出したとき';
side.bench.push(entry);assert.equal(read().find(x=>x.card===entry).draw,false);
// Same effect mechanic and printed ability, but only the powered board
// role is a known immediate counter-transfer threat.
const dormant=make(0,['MOVE_DAMAGE_COUNTERS']);dormant.abilities[0].plan.mechanic='ADRENA_BRAIN';
dormant.energyCards=[];side.bench.push(dormant);
assert.equal(read().find(x=>x.card===dormant).counter,false);
assert.equal(read().find(x=>x.card===dormant).latentCounter,true);
dormant.energyCards=[{energyType:'悪'}];side.active.damage=20;
assert.equal(read().find(x=>x.card===dormant).counter,true);
const scaled=make(0,[]);scaled.attacks=[{cost:[],damage:'20×',plan:{mechanic:'SCALED_ATTACK_DAMAGE',metric:'ownHand',unit:20,commands:['DAMAGE']}}];
side.bench.push(scaled);side.handCount=7;assert.equal(read().find(x=>x.card===scaled).ready,140);
side.handCount=2;assert.equal(read().find(x=>x.card===scaled).ready,40);

// Nonlethal role differences are target preferences, not permission to
// spend a Supporter instead of a free action. A sole lethal reply can add
// positive score; a second equivalent lethal attacker removes that bonus.
const own2={active:make(200,[]),bench:[],prizes:6};
const threat=make(100,[]),draw2=make(80,['DRAW']),side2={active:make(90,[]),bench:[threat,draw2],prizes:6,handCount:4,deckCount:20};
const g2={players:[own2,side2]};
assert(ctx.window.adjust(g2,own2,side2,threat,{})<=0);
assert(ctx.window.adjust(g2,own2,side2,draw2,{})<=0);
threat.attacks[0].damage='200';
assert(ctx.window.adjust(g2,own2,side2,threat,{})>0);
side2.active.attacks[0].damage='200';
assert(ctx.window.adjust(g2,own2,side2,threat,{})<=0);
own2.prizes=1;assert.equal(ctx.window.adjust(g2,own2,side2,draw2,{}),0);
console.log('PASS role redundancy, public-only projection, public hand count, entry window, powered versus dormant counter role');
