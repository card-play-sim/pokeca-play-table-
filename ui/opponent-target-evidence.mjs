// Research adapter for the existing shared learner. The two gust actions
// may have the same operation and effect but very different target roles.
// Export only bounded public features, never private zones/card identifiers.
import {safeObservation} from './learning-policy-runtime.mjs';
import {compactComparison} from './tactical-comparison-metrics.mjs';
// #576's public role evaluator, used strictly inside the research clone.
// No tactical scoring change is installed in the production engine.
const roleEvaluatorSource = String.raw`
function rolePublicSide(side,active=side.active,bench=side.bench||[]){
  return {id:side.id,active,bench,discard:side.discard||[],prizes:side.prizes,
    handCount:Number.isInteger(side.handCount)?side.handCount:undefined,
    deckCount:Number.isInteger(side.deckCount)?side.deckCount:undefined};
}
function opponentRoles(side,runtime,g,own){
  const publicOwn=rolePublicSide(own);
  const rows=field(side).map(card=>{
    const units=resolvedUnits(card,runtime);
    const projected=rolePublicSide(side,card,field(side).filter(c=>c!==card));
    const ready=payableDamageAgainst(g,projected,publicOwn,own.active,runtime);
    let next=ready;
    for(const a of cardAttacks(card,runtime)){
      if(Array.isArray(a.cost)&&attackMissing(a.cost,units)===1)
        next=Math.max(next,estimateDamageAgainst(g,card,own.active,a,boardDamageEstimate(projected,publicOwn,card,a,runtime).damage||0,runtime));
    }
    // A once-on-entry/evolution/hand ability is not a continuing role.
    // Its use window has already closed for a Pokémon on the field.
    const abilities=cardAbilities(card,runtime).filter(a=>a.plan&&!entryAbility(a)&&
      !['entry','evolve','hand'].includes(a.plan.origin)&&!a.plan.fromHand);
    const plans=abilities.map(a=>a.plan);
    const draw=side.deckCount!==0&&plans.some(p=>p.commands?.includes('DRAW')&&
      (!p.activeOnly||card===side.active));
    const counterPlans=plans.filter(p=>(p.commands?.includes('MOVE_DAMAGE_COUNTERS')&&!p.ownRocket)||
      (p.commands?.includes('PLACE_DAMAGE_COUNTERS')&&!p.target?.startsWith?.('own')));
    // Known required energy and a movable damage counter are public
    // prerequisites for this verified counter-transfer mechanic. A
    // dormant ability is a future threat, not an immediate reply threat.
    const powered=p=>p.mechanic!=='ADRENA_BRAIN'||(units.some(u=>u.includes('悪'))&&field(side).some(c=>(c.damage||0)>=10));
    const counter=counterPlans.some(powered),latentCounter=!counter&&counterPlans.length>0;
    return {card,ready,next,draw,counter,latentCounter,lock:disruptionBase(card,runtime)>0,
      power:Math.max(ready,next*0.55)};
  }).sort((a,b)=>b.power-a.power);
  for(const r of rows){
    r.primary=r.power>0&&r.power===rows[0].power;
    r.backup=!r.primary&&r.power>0;
    const rest=rows.filter(x=>x!==r);
    const unique=k=>r[k]&&!rest.some(x=>x[k]);
    const lethal=r.ready>=hp(own.active)&&!rest.some(x=>x.ready>=hp(own.active));
    r.lethal=lethal;
    r.denial=(lethal?76:0)+Math.min(18,Math.max(0,r.power-(rest[0]?.power||0))*0.15)
      +(unique('draw')?12:0)+(unique('lock')?16:0)+(unique('counter')?24:0)
      +(unique('latentCounter')&&!rest.some(x=>x.counter)?5:0);
  }
  return rows;
}
`;
export function buildRoleReader(bundle){
 const marker='function gustTargetProfile(';
 if(!bundle.includes('function opponentRoles(')){
  if(!bundle.includes(marker))throw Error('role evaluator incompatible with engine');
  bundle=bundle.replace(marker,roleEvaluatorSource+'\n'+marker);
 }
 const instrumented=bundle.replace('function opponentRoles(', 'window.opponentRoles=opponentRoles;function opponentRoles(')
  .replace('function payableDamageAgainst(', 'window.payableDamageAgainst=payableDamageAgainst;function payableDamageAgainst(')
  .replace('window.Pokeca={',"window.runtime=req('pokeca_reference_effect_runtime');window.Pokeca={");
 const w=Function('window',instrumented+';return window;')({});
 if(typeof w.opponentRoles!=='function'||typeof w.payableDamageAgainst!=='function'||!w.runtime)throw Error('role reader incompatible with engine');
 return {engine:w.Pokeca,roles:w.opponentRoles,payable:w.payableDamageAgainst,runtime:w.runtime};
}
const pid=c=>c?.id??c?.cardId;
const cap=(n,max)=>Math.max(0,Math.min(max,Math.round(Number(n)||0)));
const remaining=c=>Math.max(0,(c.hp||0)-(c.damage||0));
const publicDamage=n=>cap(n,400);
export function gustTargetEvidence(reader,q,move){
 const o=q.observation;if(!safeObservation(o,o?.turnPlayer))return null;
 const me=o.players.find(p=>p.id===o.turnPlayer),other=o.players.find(p=>p.id!==o.turnPlayer);
 const source=me?.hand?.find(c=>pid(c)===move?.cardId);
 if(!source||!reader.runtime.record(source)?.mainPlan?.commands?.includes('FORCE_SWITCH'))return null;
 const target=other?.bench?.find(c=>pid(c)===move?.selections?.bench?.[0]);if(!target||!me?.active)return null;
 const roles=reader.roles(other,reader.runtime,o,me),row=roles.find(r=>r.card===target);if(!row)return null;
 const rest=roles.filter(r=>r!==row),count=k=>cap(rest.filter(x=>x[k]).length,8);
 const replyDamage=role=>publicDamage(role.ready);
 const ownDamage=reader.payable(o,me,other,target,reader.runtime);
 return {operation:move.type,effect:'gust',target:{
  remainingHP:publicDamage(remaining(target)),prizes:cap(target.prizeCount??1,3),knockoutAvailable:ownDamage>=remaining(target),
  energy:cap(target.energyCards?.length,8),primary:!!row.primary,backup:!!row.backup,
  readyDamage:replyDamage(row),nextDamage:publicDamage(row.next),soleLethal:!!row.lethal,
  draw:!!row.draw,drawReplacements:count('draw'),counter:!!row.counter,counterReplacements:count('counter'),
  latentCounter:!!row.latentCounter,lock:!!row.lock,lockReplacements:count('lock')},
 context:{ownActiveRemaining:publicDamage(remaining(me.active)),ownPrizes:cap(me.prizes,6),opponentPrizes:cap(other.prizes,6),
  alternativeLethal:rest.some(x=>x.ready>=remaining(me.active))}};
}
export function relativeGustEvidence(reader,q,before,after,comparison){
 if(!['improved','regressed'].includes(comparison.status)||!Array.isArray(comparison.outcomes)||comparison.outcomes.length!==2||
  !comparison.outcomes.every(x=>x&&!x.error&&x.direction===(comparison.status==='improved'?1:-1)))return null;
 const a=gustTargetEvidence(reader,q,before),b=gustTargetEvidence(reader,q,after);
 if(!a||!b||JSON.stringify(a)===JSON.stringify(b))return null;
 const [preferred,rejected]=comparison.status==='improved'?[b,a]:[a,b];
 return {kind:'relative_gust_target',preferred,rejected,
  directions:comparison.outcomes?.map(x=>x.direction??null)??[],
  evaluation:compactComparison(comparison.outcomes,comparison.status==='improved'?1:-1),approved:false};
}
