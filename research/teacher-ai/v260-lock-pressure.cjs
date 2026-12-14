'use strict';
// Experimental exact non-prize lock release. Public observation only.
function chooseLockPressure(input,normal,rt,{expired=()=>false,exchange,score=0}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||score>=9000||typeof exchange!=='function'||normal?.type!=='attack_turn'||!Array.isArray(menu)||!menu.includes(normal)||normal.toolAttackId||normal.evolutionAttackId||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||rt.record(own.active)?.attacks?.[normal.attackIndex]?.plan?.mechanic!=='ITEM_LOCK')return normal;
 // Unknown preparations can still be useful. Narrow ablation: don't end a
 // potential development line merely to obtain a better damage number.
 if(menu.some(a=>!['attack_turn','retreat','end_turn'].includes(a.type)))return normal;
 const direct=menu.filter(a=>a.type==='attack_turn'),retreats=menu.filter(a=>a.type==='retreat');
 if(direct.length>8||!retreats.length||retreats.length>8)return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 for(const a of direct){if(expired())return normal;const p=rt.previewAITerminal(g,actor,a);if(!p||p.outcome||p.taken!==0)return normal;}
 const hit=rt.previewAIAttack(g,actor,normal,opts),remaining=opp.active.hp-opp.active.damage;
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0||!Number.isFinite(remaining)||hit.damage>=remaining)return normal;
 const base=exchange(g,actor,hit,rt,{probes:6,terminalThreats:true});
 if(!Number.isFinite(base)||expired())return normal;
 let best=normal,bestGain=0,tie=false;
 for(const a of retreats){
  if(expired())return normal;
  if(!Array.isArray(a.energyIds))return normal;
  const after=rt.previewAITransition(g,actor,a,{tactical:true});
  if(!after||expired())return normal;
  const next=after.players.find(p=>p.id===actor),target=next?.active;
  if(!target||(target.id??target.cardId)===(own.active.id??own.active.cardId))return normal;
  const moves=rt.previewAIOptions(after,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
  if(!Array.isArray(moves)||moves.length>=8)return normal;
  for(const m of moves){
   if(expired())return normal;
   const proof=rt.previewAITerminal(after,actor,m);
   if(!proof||proof.outcome||proof.taken!==0)return normal; // leave all prize or terminal routes to existing gates
   const mech=rt.record(target)?.attacks?.[m.attackIndex]?.plan?.mechanic;
   if(m.toolAttackId||m.evolutionAttackId||!['VANILLA_DAMAGE','PHANTOM'].includes(mech))continue;
   const v=rt.previewAIAttack(after,actor,m,opts);
   if(!v?.exact||!Number.isFinite(v.damage)||v.damage>=remaining||v.damage-hit.damage<100||2*v.damage<remaining)continue;
   const trade=exchange(after,actor,v,rt,{probes:6,terminalThreats:true});
   if(!Number.isFinite(trade)||trade<0||expired())continue;
   // Conservative uncalibrated margin for losing lock, plus payment cost.
   const gain=trade-base-100-8-24*a.energyIds.length;
   if(gain>bestGain){best=a;bestGain=gain;tie=false;}
   else if(gain>0&&gain===bestGain&&best!==a)tie=true;
  }
 }
 return expired()||tie?normal:best;
}
function runTests(){
 const cases=[
 ['strong two-hit route',true,x=>{}],
 ['weak damage',false,x=>x.damage=80],
 ['cannot two-hit',false,x=>x.opp.active.hp=450],
 ['small exchange gain',false,x=>x.trade=110],
 ['unsafe trade',false,x=>x.trade=-1],
 ['retreat cost outweighs gain',false,x=>x.ret.energyIds=['a','b','c']],
 ['unknown preparation retained',false,x=>x.input.legalActions.push({type:'evolve'})],
 ['irrelevant prep not guessed',false,x=>x.input.legalActions.push({type:'attach_energy'})],
 ['unknown preview',false,x=>x.rt.previewAIAttack=()=>null],
 ['unknown transition',false,x=>x.rt.previewAITransition=()=>null],
 ['no payable attack',false,x=>x.rt.previewAIOptions=()=>({moves:[]})],
 ['prize route delegated',false,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:1,outcome:null})],
 ['winning route delegated',false,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:4,outcome:s===x.g?null:'win'})],
 ['direct prize preserved',false,x=>x.rt.previewAITerminal=()=>({taken:1,outcome:null})],
 ['last prize preserved',false,x=>x.opp.prizes=1],
 ['private data rejected',false,x=>x.opp.hand=[{id:'secret'}]],
 ['deadline',false,x=>x.opt.expired=()=>true],
 ['mid deadline',false,x=>{let n=0;x.opt.expired=()=>++n>=6}],
 ['priority score',false,x=>x.opt.score=9000],
 ['phantom route',true,x=>x.b.mode='PHANTOM'],
 ['unknown mechanic',false,x=>x.b.mode='UNKNOWN'],
 ['bench not full',true,x=>{}],
 ['one retreat energy affordable',true,x=>x.ret.energyIds=['a']],
 ['missing exact payment',false,x=>delete x.ret.energyIds],
 ['exact ties unchanged',false,x=>x.input.legalActions.push({...x.ret,benchInstanceId:'c'})],
 ];
 const results=[];
 for(const [name,expected,edit] of cases){
 const lock={type:'attack_turn',attackIndex:0},ret={type:'retreat',benchInstanceId:'b',energyIds:[]},b={id:'b',mode:'VANILLA_DAMAGE'},a={id:'a',mode:'ITEM_LOCK'},own={id:'ai',active:a,bench:[b],prizes:4},opp={id:'opp',active:{hp:330,damage:0},prizes:4},g={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]},input={observation:g,legalActions:[lock,ret,{type:'end_turn'}]};
 const x={lock,ret,b,own,opp,g,input,damage:200,trade:180};
 x.rt={record:c=>({attacks:[{plan:{mechanic:c.mode}}]}),previewAITerminal:()=>({taken:0,outcome:null}),previewAITransition:()=>({...g,players:[{...own,active:b,bench:[a]},opp]}),previewAIOptions:()=>({moves:[lock]}),previewAIAttack:s=>({exact:true,damage:s===g?10:x.damage})};
 x.opt={exchange:s=>s===g?10:x.trade};
 edit(x);const before=JSON.stringify(input),actual=chooseLockPressure(input,lock,x.rt,x.opt);
 if((actual!==lock)!==expected||!input.legalActions.includes(actual)||JSON.stringify(input)!==before)throw Error(name);
 results.push({name,pass:true});
 }
 return results;
}
module.exports={chooseLockPressure};
if(require.main===module)console.log(JSON.stringify({scope:'mock runtime',results:runTests()}));
