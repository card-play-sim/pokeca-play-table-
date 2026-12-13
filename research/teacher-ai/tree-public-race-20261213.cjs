'use strict';
// Research-only bounded evaluation; not a legal action or win probability.
function publicRace(state,actor,runtime){
 const fail={available:false,score:0};
 if(!state||state.status!=='active'||state.pendingPrizeSelection||state.pendingReferenceChoice||state.turnPlayer!==actor||Object.hasOwn(state,'referenceRngState')||!Array.isArray(state.players)||state.players.length!==2||typeof runtime?.record!=='function'||typeof runtime?.energyUnits!=='function')return fail;
 const own=state.players.find(p=>p.id===actor),opp=state.players.find(p=>p.id!==actor);
 if(!own||!opp||!Array.isArray(own.hand)||!Array.isArray(opp.hand)||opp.hand.length||opp.strategyDeckProfile||state.players.some(p=>p.deck?.length||p.prizeCards?.length||!Array.isArray(p.bench)||!Number.isInteger(p.deckCount)||p.deckCount<0||!Number.isInteger(p.prizes)||p.prizes<1||p.prizes>6))return fail;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const live=c=>c&&Number.isFinite(c.hp)&&Number.isFinite(c.damage)&&c.hp>c.damage;
 const roster=p=>[p.active,...p.bench].filter(live);
 function pays(cost,units){
  if(!Array.isArray(cost)||!Array.isArray(units)||cost.length>units.length||!units.every(Array.isArray))return false;
  const typed=cost.filter(t=>!['無色','C','colorless'].includes(t)),used=Array(units.length).fill(-1);
  function place(i,seen){return units.some((u,j)=>{if(seen.has(j)||!u.includes(typed[i]))return false;seen.add(j);if(used[j]>=0&&!place(used[j],seen))return false;used[j]=i;return true;});}
  return typed.every((_,i)=>place(i,new Set()));
 }
 function estimate(p,q,first){
  const targets=roster(q),mons=roster(p),runway=p.deckCount+(first?1:0);
  const basics=first?p.hand.filter(c=>c.kind==='energy'&&!c.isSpecial&&!c.special&&c.energyType&&runtime.record(c)?.mainPlan?.mechanic==='BASIC_ENERGY'):[];
  const plans=[];
  for(const mon of mons){
   const units=runtime.energyUnits(mon);
   for(const attack of runtime.record(mon)?.attacks||[]){
    if(!/^\d+$/.test(String(attack.damage))||Number(attack.damage)<=0||attack.plan?.commands?.join(',')!=='DAMAGE'||!Array.isArray(attack.cost))continue;
    let setup=mon===p.active?0:1;
    if(!pays(attack.cost,units)){
     if(!basics.some(e=>pays(attack.cost,runtime.energyUnits({...mon,energyCards:[...(mon.energyCards||[]),e]}))))continue;
     setup=Math.max(setup,1);
    }
    // Printed damage only. No bonus, weakness, resistance, effects, unknown draw,
    // guaranteed promotion, or guaranteed repeat attack is inferred.
    if(!live(q.active)||targets.some(t=>!Number.isInteger(t.prizeCount)||t.prizeCount<1||t.prizeCount>3))continue;
    const damage=Number(attack.damage);
    const totalHP=targets.reduce((s,t)=>s+Math.max(0,t.hp-t.damage),0);
    const totalPrizes=targets.reduce((s,t)=>s+t.prizeCount,0);
    const totalHits=targets.reduce((s,t)=>s+Math.ceil((t.hp-t.damage)/damage),0);
    const firstHits=Math.ceil((q.active.hp-q.active.damage)/damage);
    if(!totalHits||!totalHP||totalPrizes<p.prizes)continue;
    // Rate is an illustrative visible-board average, not a calibrated expectation.
    const rate=totalPrizes/totalHits;
    const turns=setup+firstHits+Math.ceil(Math.max(0,p.prizes-q.active.prizeCount)/rate);
    plans.push({turns,setup,rate,damage,reserve:mon!==p.active});
   }
  }
  plans.sort((a,b)=>a.turns-b.turns||a.setup-b.setup||b.rate-a.rate);
  const best=plans[0]||null;
  return {runway,turns:best?.turns??null,rate:best?.rate??null,setup:best?.setup??null,reserve:best?.reserve??null,slack:best?runway-best.turns:null,modeledPlans:plans.length};
 }
 try{
  const a=estimate(own,opp,true),b=estimate(opp,own,false);
  const both=a.turns!==null&&b.turns!==null;
  // Difference in half-turns; moving first wins a modeled tie.
  const margin=both?2*b.turns-(2*a.turns-1):null;
  const pressure=x=>x.slack===null?0:clamp(-x.slack/4,0,1);
  const race=both?0.07*clamp(margin/8,-1,1):0;
  const deck=0.05*(pressure(b)-pressure(a));
  return {available:a.turns!==null||b.turns!==null,score:race+deck,own:a,opponent:b,margin,race,deck,heuristicOnly:true};
 }catch{return fail;}
}

function wrapRaceEvaluator(base,runtime,expired=()=>false){
 return (state,actor)=>{
  const v=base(state,actor);
  if(!Number.isFinite(v)||expired())return v;
  const x=publicRace(state,actor,runtime);
  return expired()?v:Math.max(-.95,Math.min(.95,v+x.score));
 };
}

function verifyRace(){
 const energy=t=>({kind:'energy',energyType:t});
 const mon=(hp,prizeCount,damage,cost,attached,commands=['DAMAGE'])=>({hp,damage:0,prizeCount,energyCards:attached.map(energy),attacks:[{damage,cost,plan:{commands}}]});
 const rt={record:c=>c.kind==='energy'?{mainPlan:{mechanic:'BASIC_ENERGY'}}:{attacks:c.attacks},energyUnits:c=>c.energyCards.map(e=>[e.energyType])};
 const fixture=()=>({status:'active',turnPlayer:'you',players:[{id:'you',prizes:2,deckCount:5,hand:[energy('超')],active:mon(200,2,100,['炎'],['炎']),bench:[mon(200,2,200,['炎','超'],['炎'])]},{id:'ai',prizes:2,deckCount:5,hand:[],active:mon(200,2,100,['炎'],['炎']),bench:[]}]});
 const checks=[];const check=(name,fn)=>{if(!fn())throw Error(name);checks.push({name,ok:true});};
 const run=g=>publicRace(g,'you',rt);
 check('current attacker and next known attachment modeled',()=>{const x=run(fixture());return x.own.turns===2&&x.own.modeledPlans===2&&x.opponent.turns===2&&x.margin===1;});
 check('zero deck still permits current turn, not opponent next turn',()=>{const g=fixture();g.players.forEach(p=>p.deckCount=0);const x=run(g);return x.own.runway===1&&x.opponent.runway===0;});
 check('deck risk rises without assuming immediate defeat',()=>{const g=fixture(),x=run(g);g.players[0].deckCount=0;const y=run(g);return y.deck<x.deck&&y.own.slack===-1;});
 check('one turn winning route has no deck deficit at zero',()=>{const g=fixture();g.players[0].deckCount=0;g.players[0].active.attacks[0].damage=200;return run(g).own.slack===0;});
 check('correct typed energy required',()=>{const g=fixture();g.players[0].hand=[energy('炎')];return run(g).own.modeledPlans===1;});
 check('no hidden hand inference',()=>{const g=fixture();g.players[1].active.energyCards=[];return run(g).opponent.turns===null&&run(g).margin===null;});
 check('mixed attack not treated as fixed repeatable damage',()=>{const g=fixture();g.players[0].active.attacks[0].plan.commands=['DAMAGE','DISCARD'];g.players[0].bench=[];return run(g).own.turns===null;});
 check('variable damage stays unknown',()=>{const g=fixture();g.players[0].active.attacks[0].damage='100+';g.players[0].bench=[];return run(g).own.turns===null;});
 check('insufficient visible prizes is unknown, not forced loss',()=>{const g=fixture();g.players[0].prizes=6;return run(g).own.turns===null;});
 check('private hand rejected',()=>{const g=fixture();g.players[1].hand=[energy('炎')];return !run(g).available;});
 check('private deck rejected',()=>{const g=fixture();g.players[0].deck=[energy('炎')];return !run(g).available;});
 check('private prize rejected',()=>{const g=fixture();g.players[0].prizeCards=[{}];return !run(g).available;});
 check('private RNG rejected',()=>{const g=fixture();g.referenceRngState=1;return !run(g).available;});
 check('pending choice rejected',()=>{const g=fixture();g.pendingReferenceChoice={};return !run(g).available;});
 check('input preserved',()=>{const g=fixture(),s=JSON.stringify(g);run(g);return s===JSON.stringify(g);});
 check('deadline preserves base evaluator',()=>wrapRaceEvaluator(()=>.3,rt,()=>true)(fixture(),'you')===.3);
 check('bounded adjustment',()=>{const g=fixture();return Math.abs(run(g).score)<=.12&&wrapRaceEvaluator(()=>.95,rt)(g,'you')<=.95;});
 check('faster known attack improves race estimate',()=>{const g=fixture(),x=run(g);g.players[0].active.attacks[0].damage=200;return run(g).score>x.score;});
 check('reserve can become better route',()=>{const g=fixture();g.players[0].active.attacks[0].damage=30;return run(g).own.reserve===true&&run(g).own.setup===1;});
 return checks;
}
if(require.main===module)console.log(JSON.stringify(verifyRace(),null,2));
module.exports={publicRace,wrapRaceEvaluator,verifyRace};
