'use strict';
const {publicLockBonus}=require('./v260-lock-pressure.cjs');
// Research only. Compare lock continuation against a legal ordinary retreat
// with a proven nonterminal prize-taking attack. The exchange value is a
// public heuristic, not a proof against hidden opponent responses.
// Policy thresholds are experimental, not calibrated by match results.
function chooseLockRelease(input,normal,runtime,{expired=()=>false,exchange,maxRetreats=8,onePrizeMargin=80,multiPrizeMargin=40}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||typeof exchange!=='function'||normal?.type!=='attack_turn'||!menu?.includes(normal)||!g?.referenceEffectValidation||
  g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
  g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||normal.toolAttackId||normal.evolutionAttackId||
 runtime.record(own.active)?.attacks?.[normal.attackIndex]?.plan?.mechanic!=='ITEM_LOCK')return normal;
 // Caller must apply terminal gate and proven preparation before this ablation.
 const direct=menu.filter(a=>a.type==='attack_turn'),retreats=menu.filter(a=>a.type==='retreat');
 if(direct.length>8||!retreats.length||retreats.length>maxRetreats)return normal;
 // A free development action is evaluated by the preceding strategy rather
 // than being silently superseded by this experimental retreat.
 if(menu.some(a=>['evolve','attach_energy','use_stadium','bench_basic','use_ability','play_stadium','play_item','play_supporter','attach_tool'].includes(a.type)))return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 for(const a of direct){
  if(expired())return normal;
  const p=runtime.previewAITerminal(g,actor,a);
  if(!p||p.outcome||p.taken!==0)return normal;
 }
 const hit=runtime.previewAIAttack(g,actor,normal,opts);
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0||hit.damage>=opp.active.hp-opp.active.damage)return normal;
 const base=exchange(g,actor,hit,runtime,{probes:6,terminalThreats:true});
 if(!Number.isFinite(base)||expired())return normal;
 const bonus=publicLockBonus(g,actor,runtime,expired);
 if(expired())return normal;
 let best=normal,bestGain=0,tied=false;
 for(const a of retreats){
  if(expired())return normal;
  if(!Array.isArray(a.energyIds))continue;
  const after=runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!after||expired())continue;
  const next=after.players.find(p=>p.id===actor);
  if(!next?.active||next.active===own.active||(next.active.id||next.active.cardId)===(own.active.id||own.active.cardId))continue;
  const moves=runtime.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
  if(!moves?.length||moves.length>=8)continue;
  const cost=8+24*a.energyIds.length;
  for(const m of moves){
   if(expired())return normal;
   const mech=runtime.record(next.active)?.attacks?.[m.attackIndex]?.plan?.mechanic;
   if(m.toolAttackId||m.evolutionAttackId||!['VANILLA_DAMAGE','PHANTOM'].includes(mech))continue;
   const proof=runtime.previewAITerminal(after,actor,m),v=runtime.previewAIAttack(after,actor,m,opts);
   if(!proof||proof.outcome||!Number.isInteger(proof.taken)||proof.taken<1||proof.taken>=own.prizes||
    !v?.exact||!Number.isFinite(v.damage)||v.damage<opp.active.hp-opp.active.damage)continue;
   const trade=exchange(after,actor,v,runtime,{probes:6,terminalThreats:true});
   if(!Number.isFinite(trade)||trade<0||expired())continue;
   const gain=trade-cost-base-(proof.taken===1?onePrizeMargin:multiPrizeMargin)-bonus;
   if(gain>bestGain){best=a;bestGain=gain;tied=false;}
   else if(gain>0&&gain===bestGain&&best!==a)tied=true;
  }
 }
 return expired()||tied?normal:best;
}
module.exports={chooseLockRelease};
if(require.main===module){
 const assert=require('node:assert/strict');
 function setup(){
  const lock={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'b',energyIds:[]},alt={type:'attack_turn',attackIndex:0};
  const own={id:'you',active:{id:'a',mode:'ITEM_LOCK'},bench:[{id:'b',mode:'VANILLA_DAMAGE'},{id:'c',mode:'VANILLA_DAMAGE'}],prizes:4};
  const opp={id:'ai',active:{id:'e',hp:100,damage:0},prizes:4};
  const g={referenceEffectValidation:true,status:'active',turnPlayer:'you',players:[own,opp]};
  const input={observation:g,legalActions:[lock,retreat]};
  const r={record:c=>({attacks:[{plan:{mechanic:c.mode}}]}),previewAITerminal:s=>s===g?{taken:0,outcome:null}:{taken:1,outcome:null},previewAIAttack:s=>({exact:true,damage:s===g?10:150}),
   previewAITransition:(s,w,a)=>({...s,players:[{...own,active:own.bench.find(c=>c.id===a.benchInstanceId),bench:[own.active]},opp]}),previewAIOptions:()=>({moves:[alt]})};
  const opt={exchange:s=>s===g?10:120};
  return {input,g,own,opp,lock,retreat,r,opt};
 }
 const cases=[
 ['one prize with clear margin','b',x=>{}],
 ['one prize with marginal advantage',null,x=>x.opt.exchange=s=>s===x.g?10:90],
 ['two prizes with clear margin','b',x=>{x.r.previewAITerminal=s=>({taken:s===x.g?0:2,outcome:null});x.opt.exchange=s=>s===x.g?10:70;}],
 ['two prizes with unsafe exchange',null,x=>{x.r.previewAITerminal=s=>({taken:s===x.g?0:2,outcome:null});x.opt.exchange=s=>s===x.g?-200:-10;}],
 ['paid retreat erases advantage',null,x=>x.retreat.energyIds=['e1','e2']],
 ['one energy cost within margin',null,x=>x.retreat.energyIds=['e1']],
 ['no attack after retreat',null,x=>x.r.previewAIOptions=()=>({moves:[]})],
 ['no exact attack',null,x=>x.r.previewAIAttack=s=>({exact:s===x.g,damage:150})],
 ['nonknockout attack',null,x=>x.r.previewAIAttack=s=>({exact:true,damage:s===x.g?10:90})],
 ['uncertain terminal',null,x=>x.r.previewAITerminal=()=>null],
 ['existing winning attack',null,x=>x.r.previewAITerminal=()=>({taken:4,outcome:'win'})],
 ['existing prize-taking attack',null,x=>x.r.previewAITerminal=()=>({taken:1,outcome:null})],
 ['last own prize',null,x=>x.own.prizes=1],
 ['last opponent prize',null,x=>x.opp.prizes=1],
 ['after retreat proven win stays with terminal gate',null,x=>x.r.previewAITerminal=s=>({taken:s===x.g?0:4,outcome:s===x.g?null:'win'})],
 ['opponent hidden hand',null,x=>x.opp.hand=[{id:'private'}]],
 ['hidden own deck',null,x=>x.own.deck=[{id:'private'}]],
 ['hidden prize',null,x=>x.opp.prizeCards=[{id:'private'}]],
 ['rng state',null,x=>x.g.referenceRngState=123],
 ['deadline',null,x=>x.opt.expired=()=>true],
 ['deadline during comparison',null,x=>{let n=0;x.opt.expired=()=>++n>=5;}],
 ['development before attack',null,x=>x.input.legalActions.push({type:'use_stadium'})],
 ['evolution before attack',null,x=>x.input.legalActions.push({type:'evolve'})],
 ['no retreat',null,x=>x.input.legalActions.pop()],
 ['failed transition',null,x=>x.r.previewAITransition=()=>null],
 ['unpriced retreat',null,x=>delete x.retreat.energyIds],
 ['nonlock active',null,x=>x.own.active.mode='VANILLA_DAMAGE'],
 ['pending choice',null,x=>x.g.pendingReferenceChoice={}],
 ['opponent remaining hp',null,x=>x.opp.active.hp=160],
 ['opponent already in lock knockout range',null,x=>x.opp.active.damage=95],
 ['unknown exchange',null,x=>x.opt.exchange=()=>NaN],
 ['tie across retreats',null,x=>x.input.legalActions.push({...x.retreat,benchInstanceId:'c'})],
 ['better second retreat','c',x=>{x.input.legalActions.push({...x.retreat,benchInstanceId:'c'});x.opt.exchange=s=>s===x.g?10:s.players[0].active.id==='c'?160:120;}],
 ['reversed order same preference','c',x=>{x.input.legalActions.unshift({...x.retreat,benchInstanceId:'c'});x.opt.exchange=s=>s===x.g?10:s.players[0].active.id==='c'?160:120;}],
 ['full bench not mandatory','b',x=>{}],
 ['unsupported attack mechanic',null,x=>x.own.bench[0].mode='UNKNOWN']
 ];
 const results=cases.map(([name,expected,edit])=>{const x=setup();edit(x);const before=JSON.stringify(x.input);const chosen=chooseLockRelease(x.input,x.lock,x.r,x.opt);const actual=chosen===x.lock?null:chosen.benchInstanceId;assert.equal(actual,expected,name);assert.equal(JSON.stringify(x.input),before,name+' mutated input');assert(x.input.legalActions.includes(chosen),name+' legal menu');return {name,actual,pass:true};});
 console.log(JSON.stringify({scope:'mock runtime and synthetic public observations, not live engine',checks:results.length,results},null,2));
}
