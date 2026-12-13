'use strict';
// Research ablation only. Prefer a legal opaque Great Tree request on a
// bench target before a nonterminal item-lock attack. Replan after resolution.
// No attack is fabricated and no hidden deck/search identities are consulted.
const sid=c=>c?.id||c?.cardId;
function chooseTreeBeforeLock(input,normal,runtime,{expired=()=>false}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||normal?.type!=='attack_turn'||!menu?.includes(normal)||!g?.referenceEffectValidation||
 g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
 g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||own.deckCount<3)return normal;
 if(normal.toolAttackId||normal.evolutionAttackId||runtime.record(own.active)?.attacks?.[normal.attackIndex]?.plan?.mechanic!=='ITEM_LOCK')return normal;
 const plan=runtime.record(g.stadium)?.mainPlan;
 if(plan?.mechanic!=='STADIUM_ACTIVE'||plan.mode!=='greatTree'||plan.endTurn)return normal;
 const attacks=menu.filter(a=>a.type==='attack_turn');
 if(attacks.length>8)return normal;
 for(const a of attacks){
  if(expired())return normal;
  const proof=runtime.previewAITerminal(g,actor,a);
  if(!proof||proof.outcome||!Number.isFinite(proof.taken)||proof.taken!==0)return normal;
 }
 const hit=runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true,publicEnergyMove:true});
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0||hit.damage>=opp.active.hp-opp.active.damage)return normal;
 const rows=[];
 for(const a of menu){
  if(expired())return normal;
  if(a.type!=='use_stadium'||a.sourceInstanceId!==sid(g.stadium))continue;
  const s=a.selections||{};
  if(!Array.isArray(s.treeTarget)||s.treeTarget.length!==1||
    Object.entries(s).some(([k,v])=>k!=='treeTarget'&&(!/^tree(First|Second)\d+(?:_\d+)?$/.test(k)||!Array.isArray(v)||v.length!==0)))continue;
  const c=own.bench.find(c=>sid(c)===s.treeTarget[0]);
  if(!c||c.basic!==true||!Number.isFinite(c.enteredTurn)||c.enteredTurn>=g.turnNumber||c.evolvedTurn===g.turnNumber||c.hp<=c.damage)continue;
  const units=runtime.energyUnits(c);
  if(!Array.isArray(units))return normal;
  rows.push({action:a,species:c.species||c.name,energy:units.length,hp:c.hp-c.damage});
 }
 if(!rows.length||!rows[0].species||rows.some(r=>r.species!==rows[0].species))return normal;
 // Compare only equivalent evolution lines; attached energy count is a
 // readiness heuristic, not proof that the future attack is payable.
 rows.sort((a,b)=>b.energy-a.energy||b.hp-a.hp);
 if(rows.length>1&&rows[0].energy===rows[1].energy&&rows[0].hp===rows[1].hp)return normal;
 return expired()?normal:rows[0].action;
}
module.exports={chooseTreeBeforeLock};

if(require.main===module){
 const assert=require('node:assert/strict');
 function setup(){
  const active={id:'lock',hp:30,damage:0,kind:'lock'},a={id:'a',name:'ドラメシヤ',basic:true,enteredTurn:1,hp:70,damage:0,units:[]},b={...a,id:'b',units:[['超']]};
  const attack={type:'attack_turn',attackIndex:0},tree=id=>({type:'use_stadium',sourceInstanceId:'st',selections:{treeTarget:[id]}});
  const input={observation:{referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:5,stadium:{id:'st',kind:'tree'},players:[{id:'ai',active,bench:[a,b],prizes:3,deckCount:20},{id:'you',active:{hp:100,damage:0},prizes:3}]},legalActions:[attack,tree('a'),tree('b')]};
  const runtime={record:c=>c?.kind==='tree'?{mainPlan:{mechanic:'STADIUM_ACTIVE',mode:'greatTree'}}:c?.kind==='lock'?{attacks:[{plan:{mechanic:'ITEM_LOCK'}}]}:null,energyUnits:c=>c.units,previewAITerminal:()=>({taken:0,outcome:null}),previewAIAttack:()=>({exact:true,damage:10})};
  return {input,runtime,attack,own:input.observation.players[0],opp:input.observation.players[1],a,b,options:{}};
 }
 const cases=[
 ['energy-ready equivalent bench','b',x=>{}],
 ['reversed legal menu','b',x=>x.input.legalActions.reverse()],
 ['single eligible bench','a',x=>x.input.legalActions.pop()],
 ['different lines unresolved',null,x=>x.b.name='別のたね'],
 ['equal readiness unresolved',null,x=>x.b.units=[]],
 ['damaged equal energy','a',x=>{x.a.units=x.b.units;x.b.damage=20}],
 ['same turn target','a',x=>x.b.enteredTurn=5],
 ['stage one excluded','a',x=>x.b.basic=false],
 ['no legal stadium',null,x=>x.input.legalActions=[x.attack]],
 ['immediate win preserved',null,x=>x.runtime.previewAITerminal=()=>({taken:1,outcome:'win'})],
 ['prize-taking preserved',null,x=>x.runtime.previewAITerminal=()=>({taken:1,outcome:null})],
 ['uncertain terminal preserved',null,x=>x.runtime.previewAITerminal=()=>null],
 ['own last prize',null,x=>x.own.prizes=1],
 ['opponent last prize',null,x=>x.opp.prizes=1],
 ['low deck',null,x=>x.own.deckCount=2],
 ['hidden opponent hand',null,x=>x.opp.hand=[{id:'private'}]],
 ['hidden deck',null,x=>x.own.deck=[{id:'private'}]],
 ['time limit',null,x=>x.options.expired=()=>true],
 ['nonexact damage',null,x=>x.runtime.previewAIAttack=()=>({exact:false,damage:10})],
 ['active evolution not chosen','a',x=>{x.input.legalActions[2].selections.treeTarget=['lock']}],
 ['private selection rejected','a',x=>{x.input.legalActions[2].selections.treeFirst0=['private']}],
 ['pending choice',null,x=>x.input.observation.pendingReferenceChoice={}],
 ['nonlock attack',null,x=>x.runtime.record=c=>c?.kind==='lock'?{attacks:[{plan:{mechanic:'VANILLA_DAMAGE'}}]}:{mainPlan:{mechanic:'STADIUM_ACTIVE',mode:'greatTree'}}],
 ['opponent hidden prize',null,x=>x.opp.prizeCards=[{id:'private'}]],
 ['other attack wins',null,x=>{const other={type:'attack_turn',attackIndex:1};x.input.legalActions.push(other);x.runtime.previewAITerminal=(g,w,a)=>a===other?{taken:2,outcome:'win'}:{taken:0,outcome:null}}]
 ];
 const results=cases.map(([name,expected,change])=>{const x=setup();change(x);const before=JSON.stringify(x.input);const chosen=chooseTreeBeforeLock(x.input,x.attack,x.runtime,x.options);const actual=chosen===x.attack?null:chosen.selections.treeTarget[0];assert.equal(actual,expected,name);assert.equal(JSON.stringify(x.input),before,name+' mutation');assert(x.input.legalActions.includes(chosen),name+' legality');return {name,actual,pass:true};});
 console.log(JSON.stringify({scope:'synthetic observations and mocked runtime only',checks:results.length,results},null,2));
}
