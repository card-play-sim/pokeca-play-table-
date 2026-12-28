'use strict';
// Regression: a completed race retaining the public recommendation used to
// bypass the existing private correction. Exercise the real generated Worker
// and real compareLines with only the initial public recommendation controlled.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),worker=fs.readFileSync('ui/teacher-pro-worker.js','utf8');
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(bundle,ctx);
const E=ctx.window.Pokeca;
let seed=730011;
const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const built=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:1});
assert(built.ok);
const g=clone(built.game),own=g.players.find(p=>p.id==='ai'),opp=g.players.find(p=>p.id==='you');
// Reposition physical cards from the registered tournament lists for a
// deterministic unit board (not a win-rate measurement or a generated deck).
for(const p of [own,opp]){
 p.deck.push(...p.hand,p.active,...p.bench,...p.prizeCards);
 p.hand=[];p.bench=[];p.prizeCards=[];delete p.prizeSlots;
}
function take(p,name){
 const i=p.deck.findIndex(c=>c.name===name);assert(i>=0,name);
 const c=p.deck.splice(i,1)[0];
 for(const key of ['energyCards','damage','enteredTurn','statusCondition','tools','energies','evolutionCards','validationBase'])delete c[key];
 return c;
}
function field(p,name,energy=0){
 return {...take(p,name),damage:0,energyCards:Array.from({length:energy},()=>take(p,'基本水エネルギー')),enteredTurn:0,tools:[],energies:[],evolutionCards:[]};
}
// The shared damage estimate now treats the evolution's 50x attack as scaled.
// Leave Snorunt uncharged so one Water unlocks the attack, not merely a second option.
own.active=field(own,'ケロマツ');own.bench=[field(own,'ヨマワル'),field(own,'ユキワラシ',0)];
own.hand=[take(own,'基本水エネルギー')];const top=take(own,'メガユキメノコex');
opp.active=field(opp,'Nのゼクロム');opp.bench=[field(opp,'Nのゾロア')];
for(const p of [own,opp]){p.prizeCards=p.deck.splice(-6);p.prizes=6;p.turnLimits={};}
own.deck.unshift(top);own.normalEnergyAttached=false;g.turnNumber=5;g.turnPlayer='ai';g.attackUsed=false;
g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;delete g.referenceRngState;
const q=E.getAIPolicyOptions(g,'ai');
const prior=q.legalActions.find(a=>a.type==='attach_energy'&&a.target===0);
const correction=q.legalActions.find(a=>a.type==='attach_energy'&&a.target===1);
assert(prior&&correction);
const before=JSON.stringify(g);
const same=(a,b)=>assert.equal(JSON.stringify(a),JSON.stringify(b));
async function run({reason='controlled_public_incumbent',compare=true,abort=false}={}){
 const output=[],trace=[];
 // Logical clock controls only the unit test's time budget, not rules,
 // decisions, or compareLines. Wall-clock speed is measured separately.
 let tick=0;
 const clock={now:()=>tick++/100};
 const self={postMessage:x=>output.push(clone(x)),Math:Object.create(Math),performance:clock,console,setTimeout,
  importScripts:()=>{
   vm.runInContext(bundle,sub);
   const original=self.Pokeca.chooseTeacherProCandidate;
   const forced=(input,options)=>{
    const a=input.legalActions.find(x=>x.type==='attach_energy'&&x.target===0);
    options.onProgress(a,{reason});return a;
   };
   Object.assign(forced,original);
   forced.compareLines=(root,input,anchor,expired)=>{
    trace.push({anchor:clone(anchor)});
    return abort?undefined:original.compareLines(root,input,anchor,expired);
   };
   self.Pokeca.chooseTeacherProCandidate=forced;
  }};
 self.self=self;const sub=vm.createContext(self);vm.runInContext(worker,sub);
 await self.onmessage({data:{requestId:1,observation:q.observation,privateRoot:g,legalActions:q.legalActions,build:'267',budgetMs:3300,compare}});
 const done=output.at(-1);assert(done?.done&&!done.error,JSON.stringify(output));
 for(const row of output){
  assert(!('privateRoot' in row)&&!('observation' in row)&&!('players' in row));
  assert(q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(row.action)));
 }
 assert.equal(JSON.stringify(g),before);
 return {done,trace,output};
}
(async()=>{
 const off=await run({compare:false});
 same(off.done.action,correction);assert.equal(off.done.receipt.reason,'private_draw_evolution');assert.equal(off.trace.length,0);
 const on=await run();
 same(on.done.action,correction);same(on.trace[0].anchor,correction);
 assert.equal(on.done.receipt.privateRetained,true);assert.equal(on.done.receipt.reason,'private_draw_evolution');
 assert.equal(on.done.receipt.comparisonReason,'teacher_race');assert(on.done.receipt.opponentPlayed);
 const fallback=await run({abort:true});
 same(fallback.done.action,correction);assert(fallback.output.slice(0,-1).some(x=>JSON.stringify(x.action)===JSON.stringify(correction)));
 for(const reason of ['public_terminal_win','public_next_turn_loss_avoidance']){
  const guard=await run({reason});same(guard.done.action,prior);assert.equal(guard.trace.length,0);
  assert.equal(guard.done.receipt.reason,reason);assert.equal(guard.done.receipt.privateEvaluated,false);
 }
 console.log('PASS real Pro Worker: private correction + actual race, retained/aborted race, terminal guards, legal menu, no private snapshot');
})().catch(e=>{console.error(e);process.exitCode=1});
