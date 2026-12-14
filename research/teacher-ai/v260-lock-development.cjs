'use strict';
// Research-only. A non-prize item lock buys a development turn. Never
// end the turn early, invent legality, or resolve a private search.
const {rolePayment,roleInformation}=require('./v260-dynamic-roles.cjs');
const id=c=>c?.id??c?.cardId;
const field=p=>[p.active,...p.bench].filter(Boolean);
const printedBasicEnergy=c=>c?.kind==='energy'&&!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&c.name?.startsWith('基本');
function chooseLockDevelopment(input,normal,rt,{expired=()=>false,score=0}={}){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||score>=9000||normal?.type!=='attack_turn'||!menu?.includes(normal)||normal.toolAttackId||normal.evolutionAttackId||
 !g?.referenceEffectValidation||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||
 Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||own.prizes<=1||opp.prizes<=1||!Array.isArray(own.hand)||!Array.isArray(own.bench))return normal;
 const rec=c=>rt.record(c);
 if(rec(own.active)?.attacks?.[normal.attackIndex]?.plan?.mechanic!=='ITEM_LOCK')return normal;
 const opts={evaluateKnockout:true,publicEnergyMove:true};
 const hit=rt.previewAIAttack(g,actor,normal,opts);
 if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<=0)return normal;
 const direct=menu.filter(a=>a.type==='attack_turn');
 if(direct.length>8)return normal;
 for(const a of direct){if(expired())return normal;const proof=rt.previewAITerminal(g,actor,a);if(!proof||proof.outcome||proof.taken!==0)return normal;}
 // Never outrank an existing proven prize-taking retreat. Compare public
 // previews only; an unresolved retreat is left to the normal policy.
 const retreats=menu.filter(a=>a.type==='retreat');
 if(retreats.length>8)return normal;
 for(const a of retreats){
  if(expired())return normal;
  const next=rt.previewAITransition(g,actor,a,{tactical:true});
  if(!next)return normal;
  const moves=rt.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
  if(!Array.isArray(moves)||moves.length>=8)return normal;
  for(const m of moves){if(expired())return normal;const proof=rt.previewAITerminal(next,actor,m);if(!proof||proof.outcome||proof.taken>0)return normal;}
 }
 // Only repeatable, recognized information abilities on the bench.
 // Their legal opaque request is dispatched by the trusted gateway.
 for(const a of menu){
  if(expired())return normal;
  if(a.type!=='use_ability')continue;
  const c=own.bench.find(c=>id(c)===a.sourceInstanceId);
  const ability=c&&rec(c)?.abilities?.find(b=>b.effectId===a.abilityId);
  if(!ability||!roleInformation({abilities:[ability]}))continue;
  const n=ability.plan.mechanic==='RECON'?2:ability.plan.amount;
  if(Number.isInteger(n)&&n>0&&own.deckCount>=n+2)return a;
 }
 const enabled=(s,c)=>rt.publicResearch?.enabledAbilities?roleInformation({abilities:rt.publicResearch.enabledAbilities(s,c)}):false;
 const route=(c,hand)=>{
  const chain=[{c,used:[]}],attached=c.energyCards??[];let value=0;
  for(let j=0;j<chain.length;j++){
   if(expired()||chain.length>24)return null;
   const row=chain[j];
   const units=rt.energyUnits(row.c);
   for(const a of rec(row.c)?.attacks??[]){
    if(!/^\d+$/.test(String(a.damage))||Number(a.damage)<90||!['VANILLA_DAMAGE','PHANTOM'].includes(a.plan?.mechanic)||a.plan?.costOverride)continue;
    const pay=rolePayment(a.cost,units);
    if(pay)value=Math.max(value,Number(a.damage)/(1+row.used.length+pay.total));
   }
   if(row.used.length>=2||attached.some(x=>!printedBasicEnergy(x)))continue;
   const print=row.c.evolutionCards?.at(-1)??row.c;
   const name=print.species||rec(row.c)?.name||print.name;
   for(let k=0;k<hand.length;k++){
    if(expired())return null;
    const h=hand[k];
    if(h.kind==='pokemon'&&h.evolvesFrom===name&&!row.used.includes(k)&&h.hp>(c.damage??0)){
     chain.push({c:{...h,energyCards:attached,damage:c.damage??0},used:[...row.used,k]});
    }
   }
  }
  return value;
 };
 // Do not spend the once-per-turn attachment ahead of an unresolved
 // information/search option. Let the regular strategy sequence those.
 const infoFirst=menu.some(a=>['play_item','play_supporter','use_stadium','use_ability'].includes(a.type));
 let best=normal,bestValue=0;
 const candidates=menu.filter(a=>a.type==='evolve'||a.type==='attach_energy'||a.type==='bench_basic');
 if(candidates.length>32)return normal;
 for(const a of candidates){
  if(expired())return normal;
  let holder=null;
  if(a.type==='evolve')holder=own.bench.find(c=>id(c)===a.targetInstanceId);
  if(a.type==='attach_energy'){
   if(infoFirst||a.target==='active'||!printedBasicEnergy(own.hand[a.cardIndex]))continue;
   holder=own.bench[a.target];
  }
  if(a.type==='bench_basic'){
   if(own.bench.length>=2||infoFirst)continue;
   const card=own.hand.find(c=>id(c)===a.cardId);
   if(!card||field(own).some(c=>rec(c)?.name===rec(card)?.name))continue;
  }else if(!holder)continue;
  const next=rt.previewAITransition(g,actor,a,{tactical:true});
  if(!next||expired())continue;
  const n=next.players.find(p=>p.id===actor),rival=next.players.find(p=>p.id!==actor);
  if(!n?.active||id(n.active)!==id(own.active)||n.active.hp!==own.active.hp||n.active.damage!==own.active.damage||
   n.prizes!==own.prizes||rival?.prizes!==opp.prizes||n.bench.length!==own.bench.length+(a.type==='bench_basic'?1:0))continue;
  const target=n.bench.find(c=>id(c)===(holder?id(holder):a.cardId));
  if(!target)continue;
  if(holder&&enabled(g,holder)&&!enabled(next,target))continue; // retain information engine
  const before=holder?route(holder,own.hand):0,after=route(target,n.hand);
  if(before===null||after===null||expired())return normal;
  const gainInfo=Boolean(!holder||!enabled(g,holder))&&enabled(next,target)&&own.deckCount>=4;
  let value=after-before+(gainInfo?65:0);
  if(a.type==='bench_basic'){
   if(!gainInfo&&after<45)continue;
   value=Math.min(35,value); // no indiscriminate bench filling
  }
  if(a.type==='attach_energy'&&value<=0)continue;
  if(a.type==='evolve'&&value<=0)continue;
  if(value<=bestValue)continue;
  const moves=rt.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true})?.moves;
  const lock=moves?.find(m=>!m.toolAttackId&&!m.evolutionAttackId&&rec(n.active)?.attacks?.[m.attackIndex]?.plan?.mechanic==='ITEM_LOCK');
  if(!lock)continue;
  const proof=rt.previewAITerminal(next,actor,lock),h=rt.previewAIAttack(next,actor,lock,opts);
  if(!proof||proof.outcome==='loss'||!h?.exact||h.damage<hit.damage)continue;
  best=a;bestValue=value;
 }
 return expired()?normal:best;
}
module.exports={chooseLockDevelopment};
