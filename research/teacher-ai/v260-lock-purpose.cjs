'use strict';
// Experimental root menu filter. Terminal gate must run first. Only public observation.
const {rolePayment}=require('./v260-dynamic-roles.cjs');
function filterLockPurpose(input,runtime,{expired=()=>false,exchange,payment}={}){
 const g=input?.observation, menu=input?.legalActions, actor=g?.turnPlayer;
 const untouched=()=>({input,declined:[]});
 if(expired()||!Array.isArray(menu)||!g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return untouched();
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1)return untouched();
 const field=[own.active,...own.bench],rec=c=>runtime.record(c),id=c=>c?.id??c?.cardId;
 const isLock=c=>rec(c)?.attacks?.some(a=>a.plan?.mechanic==='ITEM_LOCK'&&Array.isArray(a.cost)&&a.cost.length===0);
 const target=a=>a.target==='active'?own.active:own.bench[a.target];
 const regular=e=>e?.kind==='energy'&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&e.name?.startsWith('基本');
 const actions=menu.filter(a=>a.type==='attack_turn');
 // Unknown terminal state is never filtered. Preserve direct wins and prize claims.
 for(const a of actions){if(expired())return untouched();const p=runtime.previewAITerminal(g,actor,a);if(!p||p.outcome||p.taken>0)return untouched();}
 const declined=[];
 const reject=(action,reason)=>declined.push({action,reason});
 // Initial narrow protection: zero-cost, free-retreat Budew (not every lock
 // Pokemon), no known energy-dependent utility. Do not suppress special energy.
 // Only defer the attachment when a different legal attachment demonstrably
 // reduces a printed payment deficit. Never inspect hidden cards.
 const visible=[...field,...own.hand??[]];
 const energyUtility=visible.some(c=>{
   const r=rec(c);
   const plans=[r?.mainPlan,...(r?.abilities??[]).map(a=>a.plan),...(r?.attacks??[]).map(a=>a.plan)].filter(Boolean);
   return plans.some(p=>/ENERGY_(MOVE|RETURN|DISCARD)|MOVE_ENERGY|ATTACK_DISCARD_FIELD|ATTACK_SELECTED_ENERGY|ENERGY_COUNT|SCALED_ATTACK_DAMAGE/.test(p.mechanic??'')||p.commands?.some(x=>['MOVE_ENERGY','RETURN_ENERGY','DISCARD_ENERGY'].includes(x)));
 });
 if(typeof payment==='function'&&!energyUtility){
   const gain=a=>{
     if(a.type!=='attach_energy')return 0;
     const c=target(a),e=own.hand?.[a.cardIndex];
     if(!c||!regular(e))return 0;
     const before=runtime.energyUnits(c),after=runtime.energyUnits({...c,energyCards:[...(c.energyCards??[]),e]});
     return Math.max(0,...(rec(c)?.attacks??[]).filter(w=>Number.parseInt(w.damage,10)>=70).map(w=>{
       const b=payment(w.cost,before),n=payment(w.cost,after);return b&&n?b.total-n.total:0;
     }));
   };
   const alternative=menu.some(a=>!expired()&&gain(a)>0);
   if(alternative)for(const a of menu){
     if(expired())return untouched();
     if(a.type!=='attach_energy')continue;
     const c=target(a),r=rec(c);
     if(c?.name==='スボミー'&&isLock(c)&&r.attacks.every(w=>Array.isArray(w.cost)&&w.cost.length===0)&&!(r.abilities??[]).length&&regular(own.hand?.[a.cardIndex]))reject(a,'zero_cost_lock_energy_no_attack_gain');
   }
 }
 // Defer an ordinary retreat to an exact, no-prize, no-benefit vanilla
 // attack. The full preparation menu stays available; selection replans
 // after each action instead of prematurely committing the lock attack.
 const lock=actions.find(a=>!a.toolAttackId&&!a.evolutionAttackId&&rec(own.active)?.attacks?.[a.attackIndex]?.plan?.mechanic==='ITEM_LOCK');
 if(lock&&typeof exchange==='function'){
   const opts={evaluateKnockout:true,publicEnergyMove:true};
   const hit=runtime.previewAIAttack(g,actor,lock,opts);
   if(hit?.exact&&Number.isFinite(hit.damage)&&hit.damage>0){
     const baseline=exchange(g,actor,hit,runtime,{probes:6,terminalThreats:true});
     if(Number.isFinite(baseline)){
       for(const a of menu.filter(a=>a.type==='retreat').slice(0,8)){
         if(expired())return untouched();
         const next=runtime.previewAITransition(g,actor,a,{tactical:true});
         const n=next?.players.find(p=>p.id===actor);
         if(!n?.active||id(n.active)===id(own.active)||(rec(n.active)?.abilities??[]).length)continue;
         const moves=runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
         if(!moves?.length||moves.length>=8)continue;
         // Keep retreats that can lead to a strong same-turn attack via
         // visible evolution or attachment; this is a deliberately narrow guard.
         if((rec(n.active)?.attacks??[]).some(w=>!Array.isArray(w.cost)||!Number.isFinite(Number(w.damage))||Number(w.damage)>hit.damage||w.plan?.mechanic!=='VANILLA_DAMAGE'))continue;
         if(own.hand?.some(c=>c.kind==='pokemon'&&c.evolvesFrom===(n.active.species||n.active.name)))continue;
         let worse=true;
         for(const m of moves){
           if(expired())return untouched();
           const p=runtime.previewAITerminal(next,actor,m),v=runtime.previewAIAttack(next,actor,m,opts);
           if(!p||p.outcome||p.taken!==0||!v?.exact||!Number.isFinite(v.damage)||v.damage>hit.damage||m.toolAttackId||m.evolutionAttackId||rec(n.active)?.attacks?.[m.attackIndex]?.plan?.mechanic!=='VANILLA_DAMAGE'){worse=false;break;}
           const value=exchange(next,actor,v,runtime,{probes:6,terminalThreats:true});
           if(!Number.isFinite(value)||value>baseline){worse=false;break;}
         }
         if(worse)reject(a,'retain_lock_defer_pointless_retreat');
       }
     }
   }
 }
 if(expired()||!declined.length)return untouched();
 const blocked=new Set(declined.map(x=>x.action));
 const legalActions=menu.filter(a=>!blocked.has(a));
 return legalActions.length?{input:{...input,legalActions},declined}:untouched();
}
function runTests(filter){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const w=(mechanic,damage,cost)=>({plan:{mechanic},damage,cost});
 const bud={id:'s',name:'スボミー',kind:'pokemon',hp:30,damage:0,rec:{attacks:[w('ITEM_LOCK',10,[])],abilities:[]}};
 const d={id:'d',name:'ドラメシヤ',kind:'pokemon',hp:70,damage:0,rec:{attacks:[w('VANILLA_DAMAGE',10,['超'])],abilities:[]}};
 const p={id:'p',name:'別の攻撃役',kind:'pokemon',hp:200,damage:0,rec:{attacks:[w('VANILLA_DAMAGE',150,['超'])],abilities:[]}};
 const e={id:'e',name:'基本超エネルギー',kind:'energy',rec:{}};
 const lock={type:'attack_turn',attackIndex:0},ret={type:'retreat',benchInstanceId:'d',energyIds:[]},attachS={type:'attach_energy',target:'active',cardIndex:0},attachP={type:'attach_energy',target:1,cardIndex:0},prep={type:'play_item'},end={type:'end_turn'};
 const own={id:'ai',active:bud,bench:[d,p],hand:[e],prizes:6},opp={id:'you',active:{hp:280,damage:0},prizes:6};
 const state={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]};
 const after={...state,players:[{...own,active:d,bench:[bud,p]},opp]};
 const runtime={record:c=>c?.rec,energyUnits:c=>(c.energyCards??[]).map(()=>['超']),previewAITerminal:()=>({taken:0,outcome:null}),previewAIAttack:()=>({exact:true,damage:10}),previewAITransition:()=>after,previewAIOptions:()=>({moves:[lock]})};
 const opt={exchange:()=>0,payment:(cost,units)=>({total:Math.max(0,cost.length-units.length)})};
 const input={observation:state,legalActions:[lock,ret,attachS,attachP,prep,end]};
 const run=(i=input,r=runtime,o=opt)=>filter(i,r,o);
 let n=0;const check=(name,x)=>{assert(x,name);n++};
 const before=JSON.stringify(input);
 const res=run();
 check('pointless retreat removed',!res.input.legalActions.includes(ret));
 check('energy wasted on zero-cost lock removed',!res.input.legalActions.includes(attachS));
 check('meaningful attachment retained',res.input.legalActions.includes(attachP));
 check('preparation retained',res.input.legalActions.includes(prep));
 check('lock retained',res.input.legalActions.includes(lock));
 check('no input mutation',JSON.stringify(input)===before);
 check('all retained moves legal',res.input.legalActions.every(a=>input.legalActions.includes(a)));
 check('winning direct action preserved',run(input,{...runtime,previewAITerminal:()=>({taken:6,outcome:'win'})}).input===input);
 check('prize-taking direct action preserved',run(input,{...runtime,previewAITerminal:()=>({taken:1,outcome:null})}).input===input);
 check('winning retreat preserved',run(input,{...runtime,previewAITerminal:s=>({taken:s===after?6:0,outcome:s===after?'win':null})}).input.legalActions.includes(ret));
 check('higher exchange retained',run(input,runtime,{...opt,exchange:s=>s===after?10:0}).input.legalActions.includes(ret));
 check('unknown preview retained',run(input,{...runtime,previewAITransition:()=>null}).input.legalActions.includes(ret));
 check('deadline returns original',run(input,runtime,{...opt,expired:()=>true}).input===input);
 check('hidden opponent data rejected',run({...input,observation:{...state,players:[own,{...opp,hand:[{id:'secret'}]}]}}).declined.length===0);
 check('no useful alternative means no energy filter',run({...input,legalActions:[lock,ret,attachS,end]}).input.legalActions.includes(attachS));
 check('energy synergy remains',run(input,{...runtime,record:c=>c===p?{...p.rec,abilities:[{plan:{mechanic:'MOVE_ENERGY'}}]}:c?.rec}).input.legalActions.includes(attachS));
 check('stronger attack route retained',run(input,{...runtime,record:c=>c===d?{...d.rec,attacks:[w('VANILLA_DAMAGE',100,['超'])]}:c?.rec}).input.legalActions.includes(ret));
 check('last opponent prize protected',run({...input,observation:{...state,players:[own,{...opp,prizes:1}]}}).declined.length===0);
 check('special energy attachment preserved',run({...input,observation:{...state,players:[{...own,hand:[{...e,isSpecial:true}]},opp]}}).input.legalActions.includes(attachS));
 return n;
}
module.exports={filterLockPurpose:(input,runtime,options)=>filterLockPurpose(input,runtime,{...options,payment:rolePayment})};
if(require.main===module)console.log(JSON.stringify({checks:runTests(filterLockPurpose),scope:'mocked runtime, not live engine'}));
