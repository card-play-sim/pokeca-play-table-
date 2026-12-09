'use strict';
const assert=require('node:assert/strict');
const {analyzeCommonTurnPlans}=require('../engine/pokeca_ai_strategy.cjs');
const mon=(id,hp,damage,extra={})=>({id,name:id,kind:'pokemon',basic:true,hp,damage:0,energyCards:[],prizeCount:1,attacks:[{cost:[],damage}],...extra});
const end={type:'end_turn'},atk={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'wall',energyIds:[]},attach={type:'attach_energy',target:'active',cardIndex:0};
const e={id:'e',kind:'energy',energyType:'超'};
const make=()=>({referenceEffectValidation:true,turnNumber:8,turnPlayer:'ai',players:[
 {id:'ai',active:mon('lead',60,40,{energyCards:[{...e,id:'invested'}]}),bench:[mon('wall',100,0),mon('reserve',120,100)],hand:[e],prizes:6,discard:[]},
 {id:'you',active:mon('enemy',200,90),bench:[],hand:[],prizes:6,discard:[]}]});
const runtime={
 record:c=>({attacks:(c.attacks||[]).map(a=>({...a,plan:{mechanic:'VANILLA_DAMAGE'}}))}),
 energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),
 previewAIAttack:(g,actor,a)=>{const p=g.players.find(x=>x.id===actor),o=g.players.find(x=>x.id!==actor);const damage=p.active.attacks[a.attackIndex].damage;return {exact:true,damage,win:damage>=o.active.hp-o.active.damage&&(!o.bench.length||p.prizes<=o.active.prizeCount)};},
 previewAIOptions:(g,actor)=>({moves:g.players.find(x=>x.id===actor).active?.attacks.some(a=>a.damage>0)?[atk]:[],next:[]}),
 previewAITransition:(g,actor,a)=>{
  const p=g.players.find(x=>x.id===actor);
  let q;
  if(a.type==='retreat'){const wall=p.bench.find(c=>c.id===a.benchInstanceId);q={...p,active:wall,bench:[p.active,...p.bench.filter(c=>c!==wall)]};}
  else if(a.type==='attach_energy')q={...p,active:{...p.active,energyCards:[...p.active.energyCards,p.hand[0]]},hand:p.hand.slice(1)};
  else return null;
  return {...g,players:g.players.map(x=>x===p?q:x)};
 }
};
let g=make(),before=JSON.stringify(g);
let report=analyzeCommonTurnPlans({observation:g,legalActions:[atk,retreat,end]},atk,runtime);
assert.equal(report.choice,retreat,'protect invested attacker and avoid public prize loss');
assert(report.plans.some(p=>p.first===end),'always evaluate pass');
assert(report.plans.some(p=>p.first===atk),'always evaluate attack');
assert.equal(JSON.stringify(g),before);
g=make();g.players[0].active={...g.players[0].active,hp:200,attacks:[{cost:[],damage:0}]};
report=analyzeCommonTurnPlans({observation:g,legalActions:[attach,end]},attach,runtime);
assert.equal(report.choice,end,'save a redundant attachment');
g=make();g.players[1].active={...g.players[1].active,hp:40};
report=analyzeCommonTurnPlans({observation:g,legalActions:[atk,retreat,end]},retreat,runtime);
assert.equal(report.choice,atk,'proved win is first priority');
g=make();g.players[1].hand=[{id:'private'}];
assert.equal(analyzeCommonTurnPlans({observation:g,legalActions:[atk,end]},atk,runtime).reason,'not a public free-action position');
g=make();
report=analyzeCommonTurnPlans({observation:g,legalActions:[attach,end]},attach,{...runtime,previewAITransition:()=>null});
assert.equal(report.choice,attach,'unknown effect must not be misrepresented as a proved waste');
assert.equal(report.reason,'old route unresolved');
console.log('COMMON_TURN_PLAN_SYNTHETIC_PASS');


 // Revision fixtures: distinguish useful backup development from bench clutter.
 // These are unit fixtures, not tournament-strength evidence.
 const benchAction={type:'bench_basic',cardId:'new-reserve'};
 const supporterAction={type:'play_supporter',cardId:'support'};
 const quiet=make();
 quiet.players[0].active=mon('lead',200,100);
 quiet.players[0].bench=[mon('backup',120,20)];
 quiet.players[0].hand=[mon('new-reserve',120,80)];
 quiet.players[1].active=mon('enemy',200,0);
 const quietRuntime={...runtime,previewAIOptions:()=>({moves:[],next:[]}),
 previewAITransition:(state,actor,action)=>{
   const p=state.players.find(x=>x.id===actor);
   const card=p.hand.find(c=>c.id===action.cardId);
   if(!card)return null;
   const q={...p,hand:p.hand.filter(c=>c!==card),bench:action.type==='bench_basic'?[...p.bench,card]:p.bench};
   return {...state,players:state.players.map(x=>x===p?q:x)};
 }};
 let q={observation:quiet,legalActions:[benchAction,end]};
 assert.equal(analyzeCommonTurnPlans(q,benchAction,quietRuntime).choice,end,'legacy maximum ignores useful second attacker');
 assert.equal(analyzeCommonTurnPlans(q,benchAction,quietRuntime,{developmentRevision:true}).choice,benchAction,'retain useful reserve');
 const weak=JSON.parse(JSON.stringify(quiet));weak.players[0].hand[0].attacks=[{cost:[],damage:0}];
 q={observation:weak,legalActions:[benchAction,end]};
 assert.equal(analyzeCommonTurnPlans(q,benchAction,quietRuntime,{developmentRevision:true}).choice,end,'do not fill bench with zero-value reserve');
 const support=JSON.parse(JSON.stringify(quiet));support.players[0].hand=[{id:'support',kind:'trainer'}];
 q={observation:support,legalActions:[supporterAction,end]};
 assert.equal(analyzeCommonTurnPlans(q,supporterAction,quietRuntime).choice,end,'legacy cost-only preference');
 assert.equal(analyzeCommonTurnPlans(q,supporterAction,quietRuntime,{developmentRevision:true}).choice,supporterAction,'unknown future benefit is not proved waste');
 console.log('COMMON_TURN_DEVELOPMENT_REVISION_PASS');


 // A surviving wall can retreat back to a prepared attacker next turn.
 // Verify both the successful route and rejection of assumed free access.
 const wallPosition=make(),wallBefore=JSON.stringify(wallPosition);
 const returnMove={type:'retreat',benchInstanceId:'reserve',energyIds:[]};
 const returnRuntime={...runtime,
  pokemonActions:(s,actor,activeId)=>actor==='ai'&&activeId==='wall'&&!s.retreatUsed?[{kind:'retreat',action:returnMove}]:[],
  previewAITransition:(s,actor,a)=>{
   const result=runtime.previewAITransition(s,actor,a);
   return result&&a.type==='retreat'?{...result,retreatUsed:true}:result;
  }};
 const wallInput={observation:wallPosition,legalActions:[atk,retreat,end]};
 const wallMetrics=r=>r.plans.find(p=>p.first===retreat&&p.path.join(',')==='retreat,end_turn').metrics;
 assert.equal(wallMetrics(analyzeCommonTurnPlans(wallInput,atk,returnRuntime)).nextDamage,0);
 assert.equal(wallMetrics(analyzeCommonTurnPlans(wallInput,atk,returnRuntime,{developmentRevision:true})).nextDamage,100);
 const paidReturn={...returnRuntime,pokemonActions:()=>[{kind:'retreat',action:{...returnMove,energyIds:['cost']}}]};
 assert.equal(wallMetrics(analyzeCommonTurnPlans(wallInput,atk,paidReturn,{developmentRevision:true})).nextDamage,0);
 const unavailableReturn={...returnRuntime,previewAITransition:(s,actor,a)=>a.benchInstanceId==='reserve'?null:returnRuntime.previewAITransition(s,actor,a)};
 assert.equal(wallMetrics(analyzeCommonTurnPlans(wallInput,atk,unavailableReturn,{developmentRevision:true})).nextDamage,0);
 assert.equal(JSON.stringify(wallPosition),wallBefore);
 console.log('COMMON_TURN_RETURN_ROUTE_PASS');


 // Paid return: only credit an attack after the actual payment leaves the field.
 const paidPosition=make();
 paidPosition.players[0].bench.find(c=>c.id==='wall').energyCards=[{...e,id:'return-cost'}];
 const paidMove={...returnMove,energyIds:['return-cost']};
 const paidRuntime={...returnRuntime,
  pokemonActions:(s,actor,activeId)=>actor==='ai'&&activeId==='wall'&&!s.retreatUsed?[{kind:'retreat',action:paidMove}]:[],
  previewAITransition:(s,actor,a)=>{
   if(a.benchInstanceId!=='reserve')return returnRuntime.previewAITransition(s,actor,a);
   const result=returnRuntime.previewAITransition(s,actor,a);
   if(!result)return null;
   const p=result.players.find(x=>x.id===actor);
   return {...result,players:result.players.map(x=>x===p?{...p,bench:p.bench.map(c=>({...c,energyCards:(c.energyCards||[]).filter(e=>!a.energyIds.includes(e.id))}))}:x)};
  }};
 const paidInput={observation:paidPosition,legalActions:[atk,retreat,end]};
 const paidMetrics=wallMetrics(analyzeCommonTurnPlans(paidInput,atk,paidRuntime,{developmentRevision:true}));
 assert.equal(paidMetrics.nextRawDamage,100);
 assert.equal(paidMetrics.nextReturnCost,1);
 assert.equal(paidMetrics.nextDamage,70,'payment must reduce the value of the return route');
 const unpaidRuntime={...paidRuntime,previewAITransition:returnRuntime.previewAITransition};
 assert.equal(wallMetrics(analyzeCommonTurnPlans(paidInput,atk,unpaidRuntime,{developmentRevision:true})).nextDamage,0,'payment left on field must not receive credit');
 assert.equal(wallMetrics(analyzeCommonTurnPlans(paidInput,atk,paidRuntime)).nextDamage,0,'default policy remains unchanged');
 console.log('COMMON_TURN_PAID_RETURN_PASS');
