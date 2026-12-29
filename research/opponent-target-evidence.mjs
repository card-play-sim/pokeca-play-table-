// Research adapter for the existing shared learner. The two gust actions
// may have the same operation and effect but very different target roles.
// Export only bounded public features, never private zones/card identifiers.
export function buildRoleReader(bundle){
 const instrumented=bundle.replace('function opponentRoles(', 'window.opponentRoles=opponentRoles;function opponentRoles(')
  .replace('function payableDamageAgainst(', 'window.payableDamageAgainst=payableDamageAgainst;function payableDamageAgainst(')
  .replace('window.Pokeca={',"window.runtime=req('pokeca_reference_effect_runtime');window.Pokeca={");
 const w=Function('window',instrumented+';return window;')({});
 return {roles:w.opponentRoles,payable:w.payableDamageAgainst,runtime:w.runtime};
}
const pid=c=>c?.id??c?.cardId;
const cap=(n,max)=>Math.max(0,Math.min(max,Math.round(Number(n)||0)));
const remaining=c=>Math.max(0,(c.hp||0)-(c.damage||0));
const publicDamage=n=>cap(n,400);
export function gustTargetEvidence(reader,q,move){
 const o=q.observation,me=o.players.find(p=>p.id===o.turnPlayer),other=o.players.find(p=>p.id!==o.turnPlayer);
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
  directions:comparison.outcomes?.map(x=>x.direction??null)??[],approved:false};
}
