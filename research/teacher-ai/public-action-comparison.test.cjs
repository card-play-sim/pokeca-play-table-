'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {comparePublicActions}=require('./public-action-comparison.cjs');
const src=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const i=src.indexOf('const publicWeightedBoard=(()=>{'),j=src.indexOf('function weightedEvaluator',i);
const weighted=vm.runInNewContext(src.slice(i,j)+'\npublicWeightedBoard');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert(bundle.includes('window.Pokeca={'));
const context={window:{},performance,console,setTimeout};
vm.runInNewContext(bundle.replace('window.Pokeca={','window.Pokeca={__runtime:req("pokeca_reference_effect_runtime"),'),context);
const E=context.window.Pokeca,R=E.__runtime;
const clone=x=>JSON.parse(JSON.stringify(x));
function compare(q,normal,ms=900){
 const start=performance.now(),stage=weighted(q.observation,q.observation.turnPlayer).stage;
 const r=comparePublicActions(q,normal,{runtime:R,evaluate:(s,id)=>weighted(s,id,{stage}).value,expired:()=>performance.now()-start>=ms});
 assert(q.legalActions.includes(r.action));return {...r,ms:performance.now()-start};
}
const fixtures=[require('../../tests/fixtures/ai-pro-tournament-opening-attachment.json'),...require('../../tests/fixtures/ai-pro-tournament-search-bench.json')];
for(const [n,q] of fixtures.entries())for(const mode of ['standard','pro'])test('actual saved tournament observation '+n+' '+mode,()=>{
 const before=JSON.stringify(q),normal=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}});
 assert(q.legalActions.includes(normal));
 const r=compare(q,normal);
 assert.equal(JSON.stringify(q),before);
 console.log(JSON.stringify({fixture:n,mode,before:normal.type,after:r.action.type,reason:r.reason,ms:r.ms,rows:r.rows}));
});
const end={type:'end_turn'},attack={type:'attack_turn',attackIndex:0},prep={type:'attach_energy',cardIndex:0,target:'active'};
const root={status:'active',referenceEffectValidation:true,turnPlayer:'ai',players:[{id:'ai',active:{},hand:[],prizes:6},{id:'you',active:{},hand:[],prizes:6}]};
const fake=(h,transition=null)=>({previewAITerminal:(s,id,a)=>h(s,a),previewAITransition:()=>transition,previewAIOptions:()=>({moves:[attack]}),previewAIReplyThreat:s=>s.risk||'no_direct_win_found'});
const reply=(value,risk)=>({taken:0,reply:{value,risk}});
const unit=(actions,normal,runtime,extra={})=>comparePublicActions({observation:root,legalActions:actions},normal,{runtime,evaluate:s=>s.value,...extra});
test('direct proven win replaces pass',()=>assert.equal(unit([end,attack],end,fake((s,a)=>a===attack?{taken:2,outcome:'win'}:reply(0))).action,attack));
test('losing retaliation is not selected despite higher board score',()=>assert.equal(unit([end,attack],end,fake((s,a)=>a===attack?reply(0.8,'win'):reply(0))).action,end));
test('known loss replaced by a known nonloss route',()=>assert.equal(unit([end,attack],attack,fake((s,a)=>a===attack?reply(0.8,'win'):reply(0))).action,end));
test('unknown incumbent is retained',()=>assert.equal(unit([end,attack],end,fake((s,a)=>a===end?null:{taken:2,outcome:'win'})).reason,'incumbent_unknown'));
test('unknown alternative is not assigned zero',()=>assert.equal(unit([end,attack],end,fake((s,a)=>a===attack?null:reply(-0.9))).action,end));
test('preparation followed by better attack compared against pass',()=>{
 const projected={...root,prepared:true};
 assert.equal(unit([end,prep],end,fake((s,a)=>a===prep?null:s.prepared&&a===attack?reply(0.6):reply(0),projected)).action,prep);
});
test('opaque followup invalidates incomplete preparation comparison',()=>{
 const projected={...root,prepared:true};
 assert.equal(unit([end,prep],end,fake((s,a)=>a===prep||s.prepared&&a===attack?null:reply(0),projected)).action,end);
});
test('small heuristic gain preserves incumbent',()=>assert.equal(unit([end,attack],end,fake((s,a)=>reply(a===attack?.02:0))).action,end));
test('deadline keeps incumbent',()=>assert.equal(unit([end,attack],end,fake(()=>reply(0)),{expired:()=>true}).action,end));
test('private observation rejected before preview',()=>{
 const q={observation:clone(root),legalActions:[end,attack]};q.observation.players[1].hand.push({id:'hidden'});
 assert.equal(comparePublicActions(q,end,{runtime:null,evaluate:null}).reason,'not_comparable');
});
// Existing canonical terminal fixture, constructed only to test execution.
const records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const mid=records.find(r=>r.name==='サマヨール'&&r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout));
const base=records.find(r=>r.name==='ヨマワル'&&r.facts?.basic&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));
const byId=i=>records.find(r=>String(r.officialCardId)===i);
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const decks=[{id:'bomb',name:'bomb',cards:[entry(base,4),entry(mid,4),entry(byId('49463'),52)]},{id:'other',name:'other',cards:[entry(byId('45202'),4),entry(byId('46559'),4),entry(byId('49463'),52)]}];
const ident=c=>c.id||c.cardId;
const bombId=mid.abilities.find(a=>a.name==='カースドボム').effectId;
function makeBomb(bench,weaken){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 let g=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'you',firstDeck:0}).game;
 const p=g.players.find(p=>p.id==='you');
 const pull=(p,r)=>{for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.validationReference.officialCardId===r.officialCardId);if(i>=0)return z.splice(i,1)[0];}throw Error('missing fixture card');};
 const evo=pull(p,mid);p.hand.push(evo);g.turnNumber=3;g.pendingReferenceChoice=null;
 const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 assert(port.dispatch('you',E.getLegalActions(g,'you').actions.find(a=>a.type==='evolve'&&a.cardId===ident(evo))).ok);
 if(bench){const p=g.players.find(p=>p.id==='you'),card=pull(p,base);p.hand.push(card);assert(port.dispatch('you',E.getLegalActions(g,'you').actions.find(a=>a.type==='bench_basic'&&a.cardId===ident(card))).ok);}
 if(weaken){const o=g.players.find(p=>p.id==='ai');o.active.damage=o.active.hp-10;}
 const q=E.getAIPolicyOptions(g,'you'),bomb=q.legalActions.find(a=>a.type==='use_ability'&&a.abilityId===bombId),pass=q.legalActions.find(a=>a.type==='end_turn');
 assert(bomb&&pass);
 return {q:{...q,legalActions:[bomb,pass]},bomb,pass,port,get:()=>g};
}
test('real canonical self-KO loss is not preferred over pass',()=>{
 const {q,bomb,pass}=makeBomb(false,false),r=compare(q,pass);
 assert.equal(r.action,pass);
 console.log(JSON.stringify({fixture:'self KO',reason:r.reason,rows:r.rows,ms:r.ms}));
});
test('real canonical winning self-KO with reserve is recognized and dispatched',()=>{
 const {q,bomb,pass,port,get}=makeBomb(true,true);
 const gate=E.publicTerminalSafety(q.observation,'you',q.legalActions);assert.equal(gate.win,bomb);
 const r=compare(q,pass);
 console.log(JSON.stringify({fixture:'winning bomb',reason:r.reason,rows:r.rows,ms:r.ms}));
 // Comparison is subordinate to the terminal gate, even if the pass horizon is opaque.
 const selected=gate.win||r.action;assert.equal(selected,bomb);
 assert(port.dispatch('you',selected).ok);
 const g=get();assert(g.pendingPrizeSelection||g.status==='finished');
});
