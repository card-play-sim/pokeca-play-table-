'use strict';
// Research only; public observations and exact previews.
const {rolePayment,roleInformation}=require('./v260-dynamic-roles.cjs');
function ownDelayCost(g,actor,rt,expired=()=>false){
 // A bounded, visible readiness estimate. Never assume a bench attack
 // is legal, repeatable, or a prize proof; only reduce extra lock credit.
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return 0;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||!Array.isArray(own.bench)||own.bench.length>8||!Number.isInteger(own.prizes)||own.prizes<2||own.prizes>6)return 0;
 const remaining=opp.active.hp-opp.active.damage;
 if(!Number.isFinite(remaining)||remaining<=0)return 0;
 const holders=new Set();let pressure=0;
 try{
  for(const c of own.bench){
   if(expired())return 0;
   const id=c.id??c.cardId;
   if(!id||id===(own.active.id??own.active.cardId)||!Number.isFinite(c.hp)||!Number.isFinite(c.damage)||c.hp<=c.damage)continue;
   const attacks=rt.record(c)?.attacks;
   if(!Array.isArray(attacks)||attacks.length>8)continue;
   const units=rt.energyUnits(c);
   for(const w of attacks){
    if(expired())return 0;
    if(!/^\d+$/.test(String(w.damage))||!['VANILLA_DAMAGE','PHANTOM'].includes(w.plan?.mechanic)||w.plan?.costOverride)continue;
    const power=Number(w.damage);
    if(power<100)continue;
    const p=rolePayment(rt.publicResearch.cost(g,c,w),units);
    if(p?.total!==0)continue;
    holders.add(id);pressure=Math.max(pressure,power);
   }
  }
  if(!holders.size||expired())return 0;
  const prizeClass=rt.record(opp.active)?.facts?.prizeCount;
  const finish=own.prizes<=3&&Number.isInteger(prizeClass)&&prizeClass>=1&&prizeClass<=3&&prizeClass>=own.prizes-1&&pressure*2>=remaining;
  return expired()?0:(holders.size>=2?40:0)+(finish?45:0);
 }catch{return 0;}
}
function runOwnDelayTests(){
 const cases=[
 ['one funded attacker, reserve unfinished',0,x=>{}],
 ['two distinct funded attackers',40,x=>x.reserve.energyCards=[['炎']]],
 ['two attacks on one holder not counted twice',0,x=>x.main.attacks.push({...x.main.attacks[0]})],
 ['duplicate bench identifier not counted twice',0,x=>{x.reserve.id=x.main.id;x.reserve.energyCards=[['炎']];}],
 ['reserve knocked out not counted',0,x=>{x.reserve.energyCards=[['炎']];x.reserve.damage=x.reserve.hp;}],
 ['two prizes left and two-hit route',45,x=>x.own.prizes=2],
 ['three prizes left with two-prize target',45,x=>x.own.prizes=3],
 ['three prizes left with one-prize target',0,x=>{x.own.prizes=3;x.enemy.facts.prizeCount=1;}],
 ['finish and reserve both ready',85,x=>{x.own.prizes=2;x.reserve.energyCards=[['炎']];}],
 ['no plausible two-hit finish',0,x=>{x.own.prizes=2;x.enemy.hp=450;}],
 ['unknown prize class no finish credit',0,x=>{x.own.prizes=2;delete x.enemy.facts.prizeCount;}],
 ['unpaid main no finish credit',0,x=>{x.own.prizes=2;x.main.energyCards=[];}],
 ['variable attack not guessed',0,x=>{x.own.prizes=2;x.main.attacks[0].damage='200+';}],
 ['special cost override not guessed',0,x=>{x.own.prizes=2;x.main.attacks[0].plan.costOverride={};}],
 ['non attack role not counted',0,x=>{x.own.prizes=2;x.main.attacks[0].plan.mechanic='ITEM_LOCK';}],
 ['hidden hand rejected',0,x=>{x.own.prizes=2;x.opp.hand=[{id:'hidden'}];}],
 ['deadline no reduction',0,x=>{x.own.prizes=2;x.expired=()=>true;}],
 ['last prize left to terminal gate',0,x=>x.own.prizes=1]
 ];
 return cases.map(([name,expected,edit])=>{
  const mon=(id,power,cost,energy)=>({id,hp:300,damage:0,energyCards:energy,attacks:[{damage:power,cost,plan:{mechanic:'VANILLA_DAMAGE'}}]});
  const main=mon('main',200,['炎','超'],[['炎'],['超']]),reserve=mon('reserve',150,['炎'],[]),enemy=mon('enemy',30,['超','超','超'],[]);enemy.facts={prizeCount:2};
  const own={id:'ai',active:{id:'lock',hp:30,damage:0},bench:[main,reserve],prizes:4},opp={id:'opp',active:enemy,bench:[],handCount:6,prizes:4};
  const g={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]},rt={record:c=>({attacks:c.attacks,facts:c.facts}),energyUnits:c=>c.energyCards,publicResearch:{cost:(g,c,w)=>w.cost}};
  const x={g,own,opp,main,reserve,enemy,rt,expired:()=>false};edit(x);
  const before=JSON.stringify(g),actual=ownDelayCost(g,'ai',rt,x.expired);
  if(actual!==expected||JSON.stringify(g)!==before)throw Error(name+': '+actual+' != '+expected);
  const combined=publicLockBonus(g,'ai',rt,x.expired);
  if(combined!==((x.opp.hand?.length||x.expired())?0:120-expected))throw Error(name+' combined bonus '+combined);
  return {name,actual,combined,pass:true};
 });
}
function publicBypassCost(g,actor,rt,expired=()=>false){
 // Enabled means not suppressed by public continuous effects; it does not
 // establish next-turn activation legality or hidden search targets.
 // Only discount extra lock credit for recognized public resources.
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return 0;
 const opp=g.players.find(p=>p.id!==actor);
 if(!opp?.active||!Array.isArray(opp.bench)||opp.bench.length>8||typeof rt?.publicResearch?.enabledAbilities!=='function')return 0;
 // Count only distinct living holders; cap the impact of repeatable draw.
 const information=new Set(),acceleration=new Set();
 const basicTypes=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
 const publicDiscardEnergy=Array.isArray(opp.discard)&&opp.discard.some(c=>c?.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&typeof c.name==='string'&&c.name.startsWith('基本')&&basicTypes.has(c.energyType));
 try{
  for(const c of [opp.active,...opp.bench]){
   if(expired())return 0;
   const id=c?.id??c?.cardId;
   if(!id||!Number.isFinite(c.hp)||!Number.isFinite(c.damage)||c.hp<=c.damage)continue;
   const abilities=rt.publicResearch.enabledAbilities(g,c);
   if(!Array.isArray(abilities)||abilities.length>12)return 0;
   for(const a of abilities){
    if(expired())return 0;
    const p=a?.plan;
    if(!p||p.selfKnockout||p.costOverride)continue;
    const n=p.mechanic==='RECON'?2:p.amount;
    if(roleInformation({abilities:[a]})&&Number.isInteger(n)&&n>0&&Number.isInteger(opp.deckCount)&&opp.deckCount>=n+2){
     if(p.mechanic!=='HAND_LIMIT_DRAW_ABILITY'||(Number.isInteger(opp.handCount)&&opp.handCount<n))information.add(id);
    }
    // Energy attachment commands can be conditional or use a different
    // source. Public discard energy is evidence of a possible resource,
    // not proof that this ability can take it. Small capped discount only.
    if(publicDiscardEnergy&&Array.isArray(p.commands)&&p.commands.length===1&&p.commands[0]==='ATTACH_ENERGY')acceleration.add(id);
   }
  }
 }catch{return 0;}
 return expired()?0:Math.min(75,25*Math.min(2,information.size)+25*Math.min(1,acceleration.size));
}
function runBypassTests(){
 const cases=[
 ['no public development ability',0,x=>{}],
 ['one enabled recon',25,x=>x.enemy.abilities=[x.recon]],
 ['two enabled draw sources',50,x=>{x.enemy.abilities=[x.recon];x.reserve.abilities=[x.draw];x.opp.bench=[x.reserve];}],
 ['one holder multiple abilities capped',25,x=>x.enemy.abilities=[x.recon,x.draw]],
 ['duplicate holder id not doubled',25,x=>{x.enemy.abilities=[x.recon];x.reserve.id=x.enemy.id;x.reserve.abilities=[x.draw];x.opp.bench=[x.reserve];}],
 ['suppressed ability not credited',0,x=>{x.enemy.abilities=[x.recon];x.rt.publicResearch.enabledAbilities=()=>[];}],
 ['unknown ability not credited',0,x=>x.enemy.abilities=[{plan:{mechanic:'UNKNOWN',commands:['DRAW'],amount:2}}]],
 ['deck too low for draw',0,x=>{x.enemy.abilities=[x.draw];x.opp.deckCount=3;}],
 ['hand limit already met',0,x=>x.enemy.abilities=[x.limit]],
 ['hand limit room exists',25,x=>{x.enemy.abilities=[x.limit];x.opp.handCount=4;}],
 ['knocked out holder ignored',0,x=>{x.reserve.abilities=[x.recon];x.reserve.damage=x.reserve.hp;x.opp.bench=[x.reserve];}],
 ['attachment without visible energy resource',0,x=>x.enemy.abilities=[x.accel]],
 ['attachment with visible basic energy resource',25,x=>{x.enemy.abilities=[x.accel];x.opp.discard=[x.energy];}],
 ['special energy not counted as basic',0,x=>{x.enemy.abilities=[x.accel];x.opp.discard=[{...x.energy,isSpecial:true}];}],
 ['self sacrifice ability not credited',0,x=>{x.enemy.abilities=[{plan:{...x.accel.plan,selfKnockout:true}}];x.opp.discard=[x.energy];}],
 ['hidden search and attachment not assumed',0,x=>{x.enemy.abilities=[{plan:{mechanic:'UNKNOWN',commands:['SEARCH_DECK','ATTACH_ENERGY']}}];x.opp.discard=[x.energy];}],
 ['combined draw and attachment',50,x=>{x.enemy.abilities=[x.recon,x.accel];x.opp.discard=[x.energy];}],
 ['hidden hand rejected',0,x=>{x.enemy.abilities=[x.recon];x.opp.hand=[{id:'private'}];}],
 ['hidden deck rejected',0,x=>{x.enemy.abilities=[x.recon];x.opp.deck=[{id:'private'}];}],
 ['deadline no credit',0,x=>{x.enemy.abilities=[x.recon];x.expired=()=>true;}],
 ['missing ability API no credit',0,x=>{x.enemy.abilities=[x.recon];delete x.rt.publicResearch.enabledAbilities;}],
 ['supporter in discard not assumed playable',0,x=>x.opp.discard=[{kind:'trainer',cardType:'SUPPORTER',name:'サポート'}]]
 ];
 return cases.map(([name,expected,edit])=>{
  const mk=id=>({id,hp:300,damage:0,abilities:[],energyCards:[],attacks:[{damage:10,cost:[],plan:{mechanic:'VANILLA_DAMAGE'}}]});
  const enemy=mk('enemy'),reserve=mk('reserve'),own={id:'ai',active:{id:'lock',hp:30,damage:0},bench:[],prizes:4},opp={id:'opp',active:enemy,bench:[],handCount:6,deckCount:30,discard:[],prizes:4};
  const g={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]};
  const rt={record:c=>({attacks:c.attacks,abilities:c.abilities}),energyUnits:c=>c.energyCards,publicResearch:{cost:(g,c,w)=>w.cost,enabledAbilities:(g,c)=>c.abilities}};
  const recon={plan:{mechanic:'RECON',commands:['SEARCH_DECK','ADD_TO_HAND','RETURN_TO_DECK']}},draw={plan:{mechanic:'ABILITY_DRAW_CARDS',commands:['DRAW'],amount:2}},limit={plan:{mechanic:'HAND_LIMIT_DRAW_ABILITY',commands:['DRAW'],amount:5}},accel={plan:{mechanic:'UNKNOWN',commands:['ATTACH_ENERGY']}},energy={kind:'energy',name:'基本超エネルギー',energyType:'超'};
  const x={g,own,opp,enemy,reserve,rt,recon,draw,limit,accel,energy,expired:()=>false};edit(x);
  const before=JSON.stringify(g),actual=publicBypassCost(g,'ai',rt,x.expired);
  if(actual!==expected||JSON.stringify(g)!==before)throw Error(name+': '+actual+' != '+expected);
  const combined=publicLockBonus(g,'ai',rt,x.expired);
  const expectedCombined=x.opp.hand?.length||x.opp.deck?.length||x.expired()?0:120-expected;
  if(combined!==expectedCombined)throw Error(name+' combined '+combined+' != '+expectedCombined);
  return {name,actual,combined,pass:true};
 });
}
function publicLockBonus(g,actor,rt,expired=()=>false){
 // Extra margin only; never predict a private draw or promise a knockout.
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return 0;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||!Array.isArray(opp.bench)||opp.bench.length>8||!Number.isInteger(opp.handCount)||opp.handCount<4||typeof rt?.publicResearch?.cost!=='function'||typeof rt.energyUnits!=='function')return 0;
 const hp=own.active.hp,damage=own.active.damage;
 const remaining=Number.isFinite(hp)&&Number.isFinite(damage)&&hp>damage?hp-damage:null;
 let near=false,risk=0;
 try{
  for(const c of [opp.active,...opp.bench]){
   if(expired())return 0;
   const attacks=rt.record(c)?.attacks;
   if(!Array.isArray(attacks)||!attacks.length||attacks.length>8)return 0;
   const units=rt.energyUnits(c);
   for(const w of attacks){
    if(expired())return 0;
    if(!/^\d+$/.test(String(w.damage))||!['VANILLA_DAMAGE','PHANTOM','ITEM_LOCK'].includes(w.plan?.mechanic))return 0;
    const pay=rolePayment(rt.publicResearch.cost(g,c,w),units);
    if(!pay)return 0;
    const printed=Number(w.damage);
    if(printed>=70){
     if(pay.total===0)return 0;
     if(pay.total===1)near=true;
    }
    // A manual attachment is not an Item. Estimate how soon the visible
    // attack could threaten the current lock holder even with Items blocked.
    // Printed damage ignores weakness/resistance and prevention. This is
    // only a reason to remove extra lock credit, not an exact KO or legality.
    // A bench attacker would also need a way to reach the active position.
    if(remaining!==null&&printed>=remaining){
     if(c===opp.active&&pay.total<=1)return 0;
     if(c===opp.active&&pay.total===2)risk=Math.max(risk,30);
     if(c!==opp.active&&pay.total===0)risk=Math.max(risk,60);
     if(c!==opp.active&&pay.total===1)risk=Math.max(risk,30);
     if(c!==opp.active&&pay.total===2)risk=Math.max(risk,15);
    }
   }
  }
 }catch{return 0;}
 const bonus=Math.min(120,35+10*Math.min(opp.handCount,7)+15*Math.max(0,3-opp.bench.length)-(near?45:0));
 const delay=ownDelayCost(g,actor,rt,expired);
 const bypass=publicBypassCost(g,actor,rt,expired);
 return expired()?0:Math.max(0,bonus-risk-delay-bypass);
}
function runLockHorizonTests(){
 const cases=[
 ['active one attachment can threaten lock holder',0,x=>{}],
 ['active already funded low damage threat',0,x=>x.enemy.energyCards=[['超']]],
 ['active two attachments away',90,x=>x.enemy.w.cost=['超','超']],
 ['active three attachments away',120,x=>x.enemy.w.cost=['超','超','超']],
 ['active attack below remaining HP',120,x=>x.enemy.w.damage=20],
 ['damage already on lock holder matters',0,x=>{x.own.active.damage=20;x.enemy.w.damage=10;}],
 ['bench one attachment threat discounted',90,x=>{x.opp.active=x.weak;x.opp.bench=[x.enemy];}],
 ['bench funded threat discounted',60,x=>{x.opp.active=x.weak;x.opp.bench=[x.enemy];x.enemy.energyCards=[['超']];}],
 ['bench two attachment threat discounted',105,x=>{x.opp.active=x.weak;x.opp.bench=[x.enemy];x.enemy.w.cost=['超','超'];}],
 ['known major funded attack still zero',0,x=>{x.enemy.w.damage=100;x.enemy.energyCards=[['超']];}],
 ['unknown attack not guessed',0,x=>x.enemy.w.damage='30+'],
 ['unknown cost not guessed',0,x=>x.enemy.w.cost=null],
 ['hidden hand rejected',0,x=>x.opp.hand=[{id:'secret'}]],
 ['deadline zero credit',0,x=>x.expired=()=>true],
 ['pending prize not evaluated',0,x=>x.g.pendingPrizeSelection={}],
 ['missing own HP preserves old margin',120,x=>delete x.own.active.hp],
 ['low public hand count preserves old behavior',0,x=>x.opp.handCount=2],
 ['hidden prize order rejected',0,x=>x.opp.prizeCards=[{id:'secret'}]]
 ];
 return cases.map(([name,expected,edit])=>{
  const enemy={w:{damage:30,cost:['超'],plan:{mechanic:'VANILLA_DAMAGE'}},energyCards:[]};
  const weak={w:{damage:10,cost:[],plan:{mechanic:'VANILLA_DAMAGE'}},energyCards:[]};
  const own={id:'ai',active:{hp:30,damage:0}},opp={id:'opp',active:enemy,bench:[],handCount:6};
  const g={referenceEffectValidation:true,status:'active',players:[own,opp]};
  const rt={record:c=>({attacks:[c.w]}),energyUnits:c=>c.energyCards,publicResearch:{cost:(g,c,w)=>w.cost}};
  const x={g,own,opp,enemy,weak,rt,expired:()=>false};edit(x);
  const before=JSON.stringify(g),actual=publicLockBonus(g,'ai',rt,x.expired);
  if(actual!==expected||before!==JSON.stringify(g))throw Error(name+': '+actual+' expected '+expected);
  return {name,actual,pass:true};
 });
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
if(require.main===module)console.log(JSON.stringify({scope:'mock runtime',results:[...runTests(),...runLockValueTests(),...runLockHorizonTests(),...runOwnDelayTests(),...runBypassTests()]}));
