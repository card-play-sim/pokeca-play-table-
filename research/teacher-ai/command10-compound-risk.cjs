'use strict';

function visibleCompoundRisk(state,actor,runtime,expired=()=>false){
 const {players}=state;
 if(state.turnPlayer!==actor||state.pendingReferenceChoice||state.pendingPrizeSelection||
    Object.hasOwn(state,'referenceRngState')||players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&p.hand?.length))return [];
 const side=players.find(p=>p.id===actor),enemy=players.find(p=>p.id!==actor);
 if(!side?.active||!enemy?.active)return [];
 const id=c=>c.id||c.cardId, hp=c=>c.hp-(c.damage||0);
 const results=[];
 for(const option of runtime.pokemonActions(state,actor,id(side.active)).filter(o=>o.kind==='attack').slice(0,8)){
  if(expired())break;
  const target=option.requests.find(r=>r.kind==='COUNTERS'&&r.key==='allocation');
  const plan=option.referenceEffect?.plan;
  if(!target||!plan?.commands?.includes('PLACE_DAMAGE_COUNTERS')||target.max>20)continue;
  const candidates=target.candidates.map(({id:targetId})=>enemy.bench.find(c=>id(c)===targetId)).filter(Boolean).slice(0,8);
  if(!candidates.length)continue;
  // Exact attack preflight validates the distribution. Damage-counter
  // prevention and simultaneous adjudication still require canonical replay.
  const subsets=[];
  for(let mask=1;mask<2**candidates.length&&!expired();mask++){
   const cards=candidates.filter((_,i)=>mask&(1<<i));
   const cost=cards.reduce((total,card)=>total+Math.ceil(hp(card)/10),0);
   if(cost<=target.max)subsets.push({cards,cost});
  }
  subsets.sort((a,b)=>b.cards.length-a.cards.length||a.cost-b.cost);
  for(const {cards,cost} of subsets.slice(0,4)){
   if(expired())break;
   const allocation=Object.fromEntries(cards.map(card=>[id(card),Math.ceil(hp(card)/10)]));
   allocation[id(cards[0])]+=target.max-cost;
   const action={...option.action,selections:{allocation}};
   const checked=runtime.preflight(state,actor,action);
   if(!checked.handled||checked.errors.length)continue;
   const hit=runtime.previewAIAttack(state,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
   if(!hit.exact)continue;
   const active=hit.damage>=hp(enemy.active);
   if(cards.length+Number(active)>=2)results.push({action,activeKnockoutPreview:active,
    benchAtRisk:cards.map(id),kind:'visible_counter_distribution_risk'});
   break;
  }
 }
 return results;
}
module.exports={visibleCompoundRisk};
