'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const helper=fs.readFileSync('research/teacher-ai/v260-evolution-information.cjs','utf8').replace('module.exports={preserveEvolutionInformation};','');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(bundle.split(needle).length,2);
const instrumented=bundle.replace(needle,helper+"\nglobalThis.__preserve=(input,normal,options)=>preserveEvolutionInformation(input,normal,require('./pokeca_reference_effect_runtime'),options);\n"+needle);
const ctx={window:{},console,performance,setTimeout};vm.runInNewContext(instrumented,ctx);
const e=ctx.window.Pokeca,id=c=>c?.id||c?.cardId,clone=x=>JSON.parse(JSON.stringify(x));
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const own=g=>g.players.find(p=>p.id==='you');
function take(p,name){for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.name===name);if(i>=0)return z.splice(i,1)[0];}return null;}
let g,source;
for(let seed=100;seed<600;seed++){
 const built=e.createReferenceValidationMatch({decks:data.decks.slice(0,2)},{rng:rng(seed),firstPlayer:'you',firstDeck:0});
 if(!built.ok||built.game.pendingReferenceChoice)continue;
 const p=own(built.game),basic=p.bench.find(c=>c.name==='ドラメシヤ');
 if(!basic)continue;
 const mid=take(p,'ドロンチ'),high=take(p,'ドラパルトex');
 if(!mid||!high)continue;
 g=built.game;p.hand.push(mid,high);g.turnNumber=3;
 const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 const a=e.getLegalActions(g,'you').actions.find(a=>a.type==='evolve'&&a.cardId===id(mid)&&a.targetInstanceId===id(basic));
 if(!a||!port.dispatch('you',a).ok)continue;
 source=own(g).bench.find(c=>c.name==='ドロンチ');
 if(source)break;
}
assert(g&&source,'tournament bench evolution fixture');
g.turnNumber=5;
const q=e.getAIPolicyOptions(g,'you');
const normal=q.legalActions.find(a=>a.type==='evolve'&&a.targetInstanceId===id(source));
const ability=q.legalActions.find(a=>a.type==='use_ability'&&a.sourceInstanceId===id(source));
assert(normal&&ability,JSON.stringify({source:source.name,turn:g.turnNumber,hand:own(g).hand.map(c=>c.name),actions:q.legalActions}));
const input={observation:q.observation,legalActions:q.legalActions};
const snapshot=JSON.stringify(input),choice=ctx.__preserve(input,normal);
assert.equal(choice,ability,'preserve information before evolution');
assert.equal(JSON.stringify(input),snapshot,'no input mutation');
let checks=2;
function unchanged(name,edit){const i=clone(input);const n=i.legalActions.find(a=>a.type==='evolve'&&a.targetInstanceId===id(source));edit(i);assert.equal(ctx.__preserve(i,n),n,name);checks++;}
unchanged('own final prize',i=>i.observation.players.find(p=>p.id==='you').prizes=1);
unchanged('opponent final prize',i=>i.observation.players.find(p=>p.id==='ai').prizes=1);
unchanged('deck-out reserve',i=>i.observation.players.find(p=>p.id==='you').deckCount=3);
unchanged('private RNG input',i=>i.observation.referenceRngState=1);
unchanged('opponent private hand input',i=>i.observation.players.find(p=>p.id==='ai').hand=[{id:'private'}]);
unchanged('ability unavailable',i=>i.legalActions=i.legalActions.filter(a=>a.type!=='use_ability'));
assert.equal(ctx.__preserve(input,normal,{expired:()=>true}),normal);checks++;
const changed=clone(g);for(const p of changed.players){p.deck.reverse();p.prizeCards.reverse();}
const v=e.getAIPolicyOptions(changed,'you');
const vn=v.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(normal));
assert(vn);assert.equal(JSON.stringify(ctx.__preserve({observation:v.observation,legalActions:v.legalActions},vn)),JSON.stringify(choice));checks++;
const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
(async()=>{
 const dispatch=await e.chooseAndDispatch(port,'you',({legalActions})=>legalActions.find(a=>JSON.stringify(a)===JSON.stringify(choice)));
 assert(dispatch.ok,JSON.stringify(dispatch.errors));checks++;
 for(let i=0;i<6&&g.pendingReferenceChoice?.playerId==='you';i++){
   const a=e.getLegalActions(g,'you').actions[0];assert(a);assert(port.dispatch('you',a).ok);
 }
 const next=e.getLegalActions(g,'you').actions.find(a=>a.type==='evolve'&&a.targetInstanceId===id(source));
 assert(next,'evolution preserved after ability resolution');assert(port.dispatch('you',next).ok);checks++;
 const report={checks,baseline:data.baseline,scope:'constructed legal tournament-deck position, not original match replay',selected:choice.type,followup:next.type,final:own(g).bench.map(c=>c.name),actualWinRate:null};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-evolution-information.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
