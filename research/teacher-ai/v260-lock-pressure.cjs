'use strict';
// Research only; public observations and exact previews.
const {rolePayment}=require('./v260-dynamic-roles.cjs');
function publicLockBonus(g,actor,rt,expired=()=>false){
 // Extra margin only, not a probability of holding Items. Unknown evidence
 // leaves the existing conservative fixed margin intact.
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return 0;
 const opp=g.players.find(p=>p.id!==actor);
 if(!opp?.active||!Array.isArray(opp.bench)||opp.bench.length>8||!Number.isInteger(opp.handCount)||opp.handCount<4||typeof rt?.publicResearch?.cost!=='function'||typeof rt.energyUnits!=='function')return 0;
 let near=false;
 try{
  for(const c of [opp.active,...opp.bench]){
   if(expired())return 0;
   const attacks=rt.record(c)?.attacks;
   if(!Array.isArray(attacks)||!attacks.length||attacks.length>8)return 0;
   const units=rt.energyUnits(c);
   for(const w of attacks){
    if(expired())return 0;
    // Avoid treating a variable or unknown attack as a weak attacker.
    if(!/^\d+$/.test(String(w.damage))||!['VANILLA_DAMAGE','PHANTOM','ITEM_LOCK'].includes(w.plan?.mechanic))return 0;
    const pay=rolePayment(rt.publicResearch.cost(g,c,w),units);
    if(!pay)return 0;
    if(Number(w.damage)>=70){
     if(pay.total===0)return 0;
     if(pay.total===1)near=true;
    }
   }
  }
 }catch{return 0;}
 // Sparse board + a substantial public hand + no funded damage route:
 // more room for Items to change the opponent's development. Heuristic
 // weights deliberately not trained on opponent hidden information.
 const bonus=Math.min(120,35+10*Math.min(opp.handCount,7)+15*Math.max(0,3-opp.bench.length)-(near?45:0));
 return expired()?0:Math.max(0,bonus);
}
function chooseLockPressure(input,normal,rt,{expired=()=>false,exchange,score=0,onAssessment}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||score>=9000||typeof exchange!=='function'||normal?.type!=='attack_turn'||!Array.isArray(menu)||!menu.includes(normal)||normal.toolAttackId||normal.evolutionAttackId||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||rt.record(own.active)?.attacks?.[normal.attackIndex]?.plan?.mechanic!=='ITEM_LOCK')return normal;
 if(menu.some(a=>!['attack_turn','retreat','end_turn'].includes(a.type)))return normal;
 const direct=menu.filter(a=>a.type==='attack_turn'),retreats=menu.filter(a=>a.type==='retreat');
 if(direct.length>8||!retreats.length||retreats.length>8)return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 for(const a of direct){if(expired())return normal;const p=rt.previewAITerminal(g,actor,a);if(!p||p.outcome||p.taken!==0)return normal;}
 const hit=rt.previewAIAttack(g,actor,normal,opts),remaining=opp.active.hp-opp.active.damage;
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0||!Number.isFinite(remaining)||hit.damage>=remaining)return normal;
 const base=exchange(g,actor,hit,rt,{probes:6,terminalThreats:true});
 if(!Number.isFinite(base)||expired())return normal;
 const bonus=publicLockBonus(g,actor,rt,expired);
 if(expired())return normal;
 let best=normal,bestGain=0,tie=false,staticGain=0,complete=true;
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
   if(!proof||proof.outcome||proof.taken!==0)return normal;
   const mech=rt.record(target)?.attacks?.[m.attackIndex]?.plan?.mechanic;
   if(m.toolAttackId||m.evolutionAttackId||!['VANILLA_DAMAGE','PHANTOM'].includes(mech)){complete=false;continue;}
   const v=rt.previewAIAttack(after,actor,m,opts);
   if(!v?.exact||!Number.isFinite(v.damage)){complete=false;continue;}
   if(v.damage>=remaining||v.damage-hit.damage<100||2*v.damage<remaining){complete=false;continue;}
   const trade=exchange(after,actor,v,rt,{probes:6,terminalThreats:true});
   if(!Number.isFinite(trade)||trade<0||expired()){complete=false;continue;}
   const fixedGain=trade-base-100-8-24*a.energyIds.length;
   staticGain=Math.max(staticGain,fixedGain);
   const gain=fixedGain-bonus;
   if(gain>bestGain){best=a;bestGain=gain;tie=false;}
   else if(gain>0&&gain===bestGain&&best!==a)tie=true;
  }
 }
 if(expired())return normal;
 if(complete&&typeof onAssessment==='function')onAssessment({bonus,staticGain,bestGain});
 return tie?normal:best;
}
function retainLockAgainstRetreat(input,normal,rt,options={}){
 const {expired=()=>false,score=0}=options;
 if(expired()||score>=9000||normal?.type!=='retreat'||!input?.legalActions?.includes(normal))return normal;
 const g=input.observation,own=g?.players?.find(p=>p.id===g.turnPlayer);
 if(!own?.active||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection)return normal;
 const lock=input.legalActions.find(a=>a.type==='attack_turn'&&!a.toolAttackId&&!a.evolutionAttackId&&rt.record(own?.active)?.attacks?.[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK');
 if(!lock)return normal;
 let assessment;
 const scoped={...input,legalActions:input.legalActions.filter(a=>a.type!=='retreat'||a===normal)};
 chooseLockPressure(scoped,lock,rt,{...options,onAssessment:r=>{assessment=r;}});
 // Only reverse a tree-selected retreat when the exact, non-prize
 // comparison was completed and the extra lock margin changes the result.
 return !expired()&&assessment?.bonus>0&&assessment.staticGain>0&&assessment.bestGain<=0?lock:normal;
}
function runLockValueTests(){
 const cases=[
 ['sparse unready opponent retains lock',true,x=>{}],
 ['ready opponent releases',false,x=>x.opp.active.energyCards=[['超']]],
 ['small public hand releases',false,x=>x.opp.handCount=2],
 ['unknown variable attack keeps previous heuristic',false,x=>x.opp.active.w.damage='100+'],
 ['unknown canonical cost keeps previous heuristic',false,x=>x.rt.publicResearch.cost=()=>null],
 ['overwhelming exchange still releases',false,x=>x.trade=400],
 ['private hand rejected',true,x=>x.opp.hand=[{id:'secret'}]],
 ['deadline preserves lock incumbent',true,x=>x.opt.expired=()=>true],
 ['prize route left to existing gate',true,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:1,outcome:null})],
 ['no extra margin without hand count',false,x=>delete x.opp.handCount]
 ];
 const results=[];
 function fixture(){
  const lock={type:'attack_turn',attackIndex:0},ret={type:'retreat',benchInstanceId:'b',energyIds:[]};
  const a={id:'a',w:{damage:10,plan:{mechanic:'ITEM_LOCK'}}},b={id:'b',w:{damage:200,plan:{mechanic:'PHANTOM'}}};
  const enemy={id:'e',hp:330,damage:0,w:{damage:100,cost:['超'],plan:{mechanic:'VANILLA_DAMAGE'}},energyCards:[]};
  const own={id:'ai',active:a,bench:[b],prizes:4},opp={id:'opp',active:enemy,bench:[],handCount:6,prizes:4},g={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]};
  const input={observation:g,legalActions:[lock,ret,{type:'end_turn'}]},x={lock,ret,g,opp,input,trade:180};
  x.rt={record:c=>({attacks:[c.w]}),energyUnits:c=>c.energyCards??[],publicResearch:{cost:(s,c,w)=>w.cost},previewAITerminal:()=>({taken:0,outcome:null}),previewAITransition:()=>({...g,players:[{...own,active:b,bench:[a]},opp]}),previewAIOptions:()=>({moves:[lock]}),previewAIAttack:s=>({exact:true,damage:s===g?10:200})};
  x.opt={exchange:s=>s===g?10:x.trade};return x;
 }
 for(const [name,expected,edit] of cases){const x=fixture();edit(x);const before=JSON.stringify(x.input),actual=chooseLockPressure(x.input,x.lock,x.rt,x.opt);if((actual===x.lock)!==expected||JSON.stringify(x.input)!==before||!x.input.legalActions.includes(actual))throw Error(name);results.push({name,pass:true});}
 const checks=[
 ['root selected retreat reversed by proven margin',true,x=>{}],
 ['root ready opponent retreat stays',false,x=>x.opp.active.energyCards=[['超']]],
 ['root prize route stays',false,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:1,outcome:null})],
 ['root incomplete attack comparison stays',false,x=>x.rt.previewAIAttack=()=>null],
 ['root time limit stays',false,x=>x.opt.expired=()=>true],
 ['root priority score stays',false,x=>x.opt.score=9000],
 ['root other preparations stay available',false,x=>x.input.legalActions.push({type:'evolve'})],
 ['root hidden data rejected',false,x=>x.opp.hand=[{id:'secret'}]]
 ];
 for(const [name,expected,edit] of checks){const x=fixture();edit(x);const before=JSON.stringify(x.input),actual=retainLockAgainstRetreat(x.input,x.ret,x.rt,x.opt);if((actual===x.lock)!==expected||JSON.stringify(x.input)!==before||!x.input.legalActions.includes(actual))throw Error(name);results.push({name,pass:true});}
 return results;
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

module.exports={chooseLockPressure,publicLockBonus,retainLockAgainstRetreat};
if(require.main===module)console.log(JSON.stringify({scope:'mock runtime',results:[...runTests(),...runLockValueTests()]}));
