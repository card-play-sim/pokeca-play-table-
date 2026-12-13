'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const roles=fs.readFileSync('research/teacher-ai/v260-dynamic-roles.cjs','utf8').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const chooser=fs.readFileSync('research/teacher-ai/v260-role-evolution.cjs','utf8').replace("const {describeRoles,roleInformation,rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={chooseRoleEvolution};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(bundle.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(bundle.replace(needle,roles+'\n'+chooser+"\nglobalThis.__choose=(i,n,o)=>chooseRoleEvolution(i,n,require('./pokeca_reference_effect_runtime'),o);globalThis.__roles=(g,a)=>describeRoles(g,a,require('./pokeca_reference_effect_runtime'));\n"+needle),ctx);
const e=ctx.window.Pokeca,id=c=>c?.id||c?.cardId,clone=x=>JSON.parse(JSON.stringify(x));
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const own=g=>g.players.find(p=>p.id==='you');
function take(p,name){for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.name===name);if(i>=0)return z.splice(i,1)[0];}return null;}
let g,port;
const actions=()=>e.getLegalActions(g,'you').actions;
const dispatch=a=>a&&port.dispatch('you',a).ok;
for(let seed=100;seed<650;seed++){
 const built=e.createReferenceValidationMatch({decks:data.decks.slice(0,2)},{rng:rng(seed),firstPlayer:'you',firstDeck:0});
 if(!built.ok||built.game.pendingReferenceChoice)continue;
 g=built.game;port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 if(!own(g).bench.some(c=>c.name==='ドラメシヤ'))continue;
 if(own(g).bench.filter(c=>c.name==='ドラメシヤ').length<2){
  const basic=take(own(g),'ドラメシヤ');if(!basic)continue;own(g).hand.push(basic);
  if(!dispatch(actions().find(a=>a.type==='bench_basic'&&a.cardId===id(basic))))continue;
 }
 // Setup is deliberately constructed, not a replay of the human match.
 g.turnNumber=3;
 for(const target of own(g).bench.filter(c=>c.name==='ドラメシヤ').slice(0,2)){
  const mid=take(own(g),'ドロンチ');if(!mid)break;own(g).hand.push(mid);
  if(!dispatch(actions().find(a=>a.type==='evolve'&&a.cardId===id(mid)&&a.targetInstanceId===id(target))))break;
 }
 if(own(g).bench.filter(c=>c.name==='ドロンチ').length>=2)break;
}
const mids=own(g).bench.filter(c=>c.name==='ドロンチ');assert(mids.length>=2,'two legal bench evolutions');
g.turnNumber=5;
const high=take(own(g),'ドラパルトex'),fire=take(own(g),'基本炎エネルギー');assert(high&&fire);
own(g).hand.push(high,fire);
const charged=id(mids[1]),unprepared=id(mids[0]);
const target=own(g).bench.findIndex(c=>id(c)===charged);
assert(dispatch(actions().find(a=>a.type==='attach_energy'&&a.target===target&&own(g).hand[a.cardIndex]?.id===id(fire))));
const q=e.getAIPolicyOptions(g,'you'),input={observation:q.observation,legalActions:q.legalActions};
const n=q.legalActions.find(a=>a.type==='evolve'&&a.cardId===id(high)&&a.targetInstanceId===unprepared);
const alt=q.legalActions.find(a=>a.type==='evolve'&&a.cardId===id(high)&&a.targetInstanceId===charged);
assert(n&&alt,'legal menu alternatives');
const checks=[];function check(name,fn){fn();checks.push(name);}
const before=JSON.stringify(input),selected=ctx.__choose(input,n);
check('prefer charged evolution target',()=>assert.equal(selected,alt));
check('unchanged public input',()=>assert.equal(JSON.stringify(input),before));
check('already better choice retained',()=>assert.equal(ctx.__choose(input,alt),alt));
check('expired budget',()=>assert.equal(ctx.__choose(input,n,{expired:()=>true}),n));
check('preview bound',()=>assert.equal(ctx.__choose(input,n,{maxPreviews:1}),n));
for(const [name,edit] of [
 ['own final prize',i=>i.observation.players.find(p=>p.id==='you').prizes=1],
 ['opponent final prize',i=>i.observation.players.find(p=>p.id==='ai').prizes=1],
 ['reject private hand',i=>i.observation.players.find(p=>p.id==='ai').hand=[{id:'private'}]],
 ['reject private RNG',i=>i.observation.referenceRngState=1],
 ['no alternate legal target',i=>i.legalActions=i.legalActions.filter(a=>a.type!=='evolve'||a.targetInstanceId!==charged)]
]){
 const i=clone(input),normal=i.legalActions.find(a=>a.type==='evolve'&&a.cardId===id(high)&&a.targetInstanceId===unprepared);
 edit(i);check(name,()=>assert.equal(ctx.__choose(i,normal),normal));
}
const variant=clone(g);for(const p of variant.players){p.deck.reverse();p.prizeCards.reverse();}
const v=e.getAIPolicyOptions(variant,'you'),vn=v.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(n));assert(vn);
check('hidden order invariance',()=>assert.equal(JSON.stringify(ctx.__choose({observation:v.observation,legalActions:v.legalActions},vn)),JSON.stringify(selected)));
(async()=>{
 const result=await e.chooseAndDispatch(port,'you',({legalActions})=>legalActions.find(a=>JSON.stringify(a)===JSON.stringify(selected)));
 check('canonical gateway dispatch',()=>assert(result.ok,JSON.stringify(result.errors)));
 const state=e.getAIPolicyOptions(g,'you').observation,after=ctx.__roles(state,'you');
 const evolved=own(g).bench.find(c=>c.name==='ドラパルトex');
 check('retain repeatable information role',()=>assert(after.informationSources.includes(unprepared)));
 check('evolved target retains attached energy',()=>assert(evolved?.energyCards?.some(c=>c.energyType==='炎')));
 check('prepared main attack deficit now one',()=>assert.equal(after.rows.find(r=>r.id===id(evolved)).attacks.find(a=>a.name==='ファントムダイブ').payment.total,1));
 const report={checks:checks.length,rows:checks,baseline:data.baseline,scope:'constructed tournament position; compare supplied legal evolution candidate, not end-to-end policy win rate',selected:'charged bench target',remainingInformationSources:after.informationSources.length,actualWinRate:null};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-role-evolution.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
