// The search operates on already filtered observations. A missing projection
// leaves the fallback intact, including actions that draw from an unknown zone.
const command10DefaultWeights = Object.freeze({
  immediate: 1, counter: 0.85, continuation: 0.65, survival: 0.65, resources: 0.7, position: 0.8, disruption: 1, secondOwn: 0.22
});

function command10VisibleTurn(state, side, offset, owner) {
  const future = futureTurn(state, side, offset);
  return {...future, players: future.players.map(player => ({
    ...player,
    hand: side === owner && player.id === owner ? state.players.find(p => p.id === owner).hand : [],
    strategyDeckProfile: player.id === side && side === owner ? player.strategyDeckProfile : undefined
  }))};
}

function command10PublicAttack(state, actor, runtime, expired, max = 3) {
  if (expired()) return [];
  const options = runtime.previewAIOptions(state,actor,{attacks:max,preparations:0,publicEnergyMove:true});
  const results=[];
  for (const action of options.moves) {
    if (expired()) break;
    const hit=runtime.previewAIAttack(state,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
    if (hit.exact && Number.isFinite(hit.damage) && hit.damage>0) results.push(hit);
  }
  return results;
}

function command10Promotions(side, hit) {
  if (hit.damage<hp(side.active)) return [null];
  return side.bench.slice().sort((a,b)=>attackPotential(b)-attackPotential(a)).slice(0,2);
}

// Carry only a plain, public damage transition into the second own turn.
function command10SecondOwnTurn(state, actor, runtime, expired) {
  const enemy=state.players.find(p=>p.id!==actor);
  const attacks=command10PublicAttack(state,actor,runtime,expired,2);
  const plain=attacks.filter(hit=>hit.strategicMechanic==='VANILLA_DAMAGE'&&hit.damage<hp(enemy.active));
  let best=0;
  for(const hit of plain){
    if(expired())break;
    const next=afterDamage(state,actor,hit,null);
    const reply=command10VisibleTurn(next,enemy.id,1,actor);
    const ours=reply.players.find(p=>p.id===actor);
    const replies=command10PublicAttack(reply,enemy.id,runtime,expired,2);
    if(replies.some(move=>move.strategicMechanic!=='VANILLA_DAMAGE'||move.damage>=hp(ours.active)))continue;
    const hardest=replies.sort((a,b)=>b.damage-a.damage)[0]??{damage:0,exact:true};
    let floorAcrossReplies=Infinity;
    for(const counter of [hardest,{damage:0,exact:true}]){
      if(expired())return best;
      const changed=afterDamage(reply,enemy.id,counter,null);
      const players=changed.players.map(p=>p.id===actor?{...p,hand:state.players.find(q=>q.id===actor).hand}:p);
      const following=command10VisibleTurn({...changed,players},actor,1,actor);
      const attainable=command10PublicAttack(following,actor,runtime,expired,2);
      const target=following.players.find(p=>p.id===enemy.id).active;
      const floor=Math.max(0,...attainable.map(move=>attackReward({...move,win:false},target,ours.prizes)));
      floorAcrossReplies=Math.min(floorAcrossReplies,floor);
    }
    best=Math.max(best,floorAcrossReplies);
  }
  return best;
}

// Worst visible reply after a pass or attack. The rival's hidden hand is
// empty throughout the projection. Unknown opponent options remain unscored.
function command10Forecast(state, actor, hit, runtime, expired, compoundRisk, deeper) {
  const other=state.players.find(side=>side.id!==actor);
  const promotions=command10Promotions(other,hit);
  let worst=null;
  for(const promote of promotions){
    if(expired())return null;
    const post=afterDamage(state,actor,hit,promote);
    const next=command10VisibleTurn(post,other.id,1,actor);
    const reply=hit.strategicMechanic==='ITEM_LOCK' ?
      {...next,referenceItemLock:[...(next.referenceItemLock||[]),{playerId:other.id,turnNumber:next.turnNumber}]} : next;
    const own=reply.players.find(side=>side.id===actor);
    const rival=reply.players.find(side=>side.id===other.id);
    const replies=command10PublicAttack(reply,other.id,runtime,expired);
    const visibleRisks=compoundRisk?compoundRisk(reply,other.id,runtime,expired):[];
    const extraBenchRisk=Math.max(0,...visibleRisks.map(risk=>risk.benchAtRisk.length));
    const strongest=replies.reduce((best,next)=>
      attackReward({...next,win:false},own.active,rival.prizes)>
        attackReward({...best,win:false},own.active,rival.prizes)?next:best,{damage:0,exact:true});
    const threats=strongest.damage>0?[strongest,{damage:0,exact:true}]:[strongest];
    for(const threat of threats){
    const retakes=command10Promotions(own,threat);
    const counter=attackReward({...threat,win:false},own.active,rival.prizes);
    let continuation=0,converted=0,secondOwn=0;
    for(const reserve of retakes){
      if(expired())return null;
      const changed=afterDamage(reply,other.id,threat,reserve);
      const withHand={...changed,players:changed.players.map(side=>side.id===actor?
        {...side,hand:post.players.find(p=>p.id===actor).hand}:side)};
      const following=command10VisibleTurn(withHand,actor,1,actor);
      if(deeper)secondOwn=Math.max(secondOwn,command10SecondOwnTurn(following,actor,runtime,expired));
      const enemy=following.players.find(side=>side.id===other.id);
      const attacks=command10PublicAttack(following,actor,runtime,expired,2);
      const futureReward=move=>attackReward({...move,win:false},enemy.active,own.prizes);
      for(const move of attacks) continuation=Math.max(continuation,futureReward(move));
      const baseline=Math.max(0,...attacks.filter(move=>move.strategicMechanic!=='ITEM_LOCK').map(futureReward));
      if(!attacks.length||hit.strategicMechanic==='ITEM_LOCK'){
        const options={attacks:0,preparations:4,includeEffects:true,tactical:true,diverse:true};
        const next=runtime.previewAIOptions(following,actor,options).next
          .filter(action=>['evolve','attach_energy','use_ability','play_supporter','retreat'].includes(action.type));
        for(const preparation of next){
          if(expired())return null;
          const prepared=runtime.previewAITransition(following,actor,preparation,{tactical:true});
          if(!prepared)continue;
          for(const result of command10PublicAttack(prepared,actor,runtime,expired,2)){
            const value=futureReward(result);
            continuation=Math.max(continuation,0.8*value);
            if(result.strategicMechanic!=='ITEM_LOCK')converted=Math.max(converted,value-baseline);
          }
        }
      }
    }
    const survival=retakes.length ? -35*Math.min(1,threat.damage/Math.max(1,hp(own.active))) : -260;
    const metrics={counter:-Math.min(330,counter+28*extraBenchRisk),continuation:Math.min(220,continuation),survival,secondOwn:Math.min(160,secondOwn),
      disruption:hit.strategicMechanic==='ITEM_LOCK'&&converted>0?
        Math.min(disruptionValue(planRoleContext(state,actor,runtime)),converted*.3):0};
    if(!worst || metrics.counter+metrics.continuation+metrics.survival+metrics.disruption+.22*metrics.secondOwn <
      worst.counter+worst.continuation+worst.survival+worst.disruption+.22*worst.secondOwn)worst=metrics;
    }
  }
  return worst || {counter:0,continuation:0,survival:0,disruption:0};
}

function command10Plan(input, normal, runtime, evaluate, expired, weights=command10DefaultWeights, onPublicPlan, rolesFor, compoundRisk, deeper, tracePreparations=false) {
  const {observation,legalActions}=input;
  const actor=observation.turnPlayer;
  if(expired() || !observation.referenceEffectValidation || observation.phase!=='main' ||
    observation.pendingReferenceChoice || observation.pendingPrizeSelection ||
    Object.hasOwn(observation,'referenceRngState') || observation.players.some(p=>p.deck?.length ||
      p.prizeCards?.length || p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)) ||
    !legalActions.some(a=>a.type==='end_turn')) return null;
  const context=rolesFor(observation,actor,runtime);
  if(!tracePreparations&&!compoundRisk&&!deeper&&!context.profiles.some(profile=>profile.roles.includes('disruption')))return null;
  const own=observation.players.find(side=>side.id===actor);
  const other=observation.players.find(side=>side.id!==actor);
  if(!own?.active || !other?.active) return null;
  const choices=new Set(['attach_energy','bench_basic','evolve','retreat','play_item','play_supporter','use_ability']);
  const pass={type:'end_turn'};
  const closing=legalActions.find(a=>a.type===pass.type);
  const initial=evaluate(observation,actor);
  const strategy=strategyFor(observation,own,other);
  const score=features=>Object.entries(features).reduce((sum,[key,value])=>sum+(weights[key]??0)*value,0);
  const quiet={damage:0,exact:true};
  function measure(state, hit) {
    const next=command10Forecast(state,actor,hit,runtime,expired,compoundRisk,deeper);
    if(!next||expired())return null;
    const side=state.players.find(player=>player.id===actor);
    const rival=state.players.find(player=>player.id!==actor);
    const resources=6*(side.hand.length-own.hand.length) -
      8*(hit.energyAfterAttack?.field ? hit.energyAfterAttack.energyIds?.length||0 : 0);
    return {...next,resources,
      immediate:attackReward({...hit,win:false},rival.active,side.prizes),
      position:180*(evaluate(state,actor)-initial)};
  }
  function leaf(state,menu) {
    // Ending the turn is a real alternative at every node.
    let features=measure(state,quiet);
    if(!features)return null;
    let value=score(features);
    const attacks=menu.filter(a=>a.type==='attack_turn').slice(0,4);
    for(const action of attacks){
      if(expired())return null;
      const hit=runtime.previewAIAttack(state,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
      if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;
      if(hit.win)return {value:10000, action, features};
      const metrics=measure(state,hit);
      if(!metrics)return null;
      const scored=score(metrics);
      if(scored>value){value=scored;features=metrics;}
    }
    return {value,features};
  }
  function advance(state, action) {
    const after=runtime.previewAITransition(state,actor,action,{tactical:true});
    if(after)transitions++;
    return after;
  }
  function shortlist(state,menu,limit) {
    const side=state.players.find(p=>p.id===actor);
    const rival=state.players.find(p=>p.id===other.id);
    const roles=new Map(rolesFor(state,actor,runtime).profiles.map(entry=>[entry.id,entry.roles]));
    function priority(action, base) {
      const attached=action.target==='active'?side.active:side.bench[action.target];
      const target=action.type==='attach_energy'?id(attached||{}):
        action.targetInstanceId||action.benchInstanceId||action.sourceInstanceId;
      const assigned=roles.get(target)||[];
      if(action.type==='attach_energy'&&base>0&&assigned.includes('reserve_candidate'))return 12;
      if(action.type==='evolve'&&assigned.includes('evolution_route'))return 15;
      if(action.type==='use_ability'&&assigned.some(role=>['hand_support','energy_support','counter_control'].includes(role)))return 8;
      if(action.type==='retreat'&&assigned.includes('primary_candidate'))return 12;
      return 0;
    }
    return menu.filter(a=>choices.has(a.type)&&!a.referenceTrainerCoinStart)
      .map((action,index)=>{
        const base=preparationRank(state,side,rival,action,strategy,runtime);
        return {action,index,value:base+priority(action,base)};
      })
      .sort((a,b)=>b.value-a.value||a.index-b.index).slice(0,limit).map(row=>row.action);
  }
  const options={attacks:4,preparations:8,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true};
  const rootPass=measure(observation,quiet);
  if(!rootPass)return null;
  let best={action:closing,value:score(rootPass),depth:0,features:rootPass};
  let baseline=normal===closing?best.value:null;
  const examined=[best];
  let transitions=0;
  if(normal.type!=='attack_turn'&&normal!==closing&&!choices.has(normal.type))return null;
  const direct=[normal,...legalActions.filter(a=>a.type==='attack_turn').slice(0,4)];
  for(const action of new Set(direct)){
    if(expired())return null;
    if(action.type!=='attack_turn')continue;
    const hit=runtime.previewAIAttack(observation,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
    if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0){
      if(action===normal)return null;
      continue;
    }
    if(hit.win)return null;
    const features=measure(observation,hit);
    if(!features)return null;
    const value=score(features);
    const option={action,value,depth:0,features};
    examined.push(option);
    if(action===normal)baseline=value;
    if(value>best.value)best=option;
  }
  const rootCandidates=[normal,...shortlist(observation,legalActions,tracePreparations?2:4)];
  for(const action of new Set(rootCandidates)){
    if(expired())return null;
    if(!choices.has(action.type))continue;
    const first=advance(observation,action);
    if(!first){if(action===normal)return null;continue;}
    const {moves,next}=runtime.previewAIOptions(first,actor,options);
    const initial=leaf(first,moves);
    if(!initial)return null;
    const cost=action.type==='retreat'?10+4*(action.energyIds?.length||0):5;
    let route={...initial,action,value:initial.value-cost,depth:1};
    for(const preparation of shortlist(first,next,2)){
      if(expired())return null;
      const second=advance(first,preparation);
      if(!second)continue;
      const follow=leaf(second,runtime.previewAIOptions(second,actor,{...options,preparations:0}).moves);
      if(!follow)return null;
      const value=follow.value-cost-5;
      if(value>route.value)route={...route,value,depth:2,features:follow.features};
    }
    examined.push(route);
    if(action===normal)baseline=route.value;
    if(route.value>best.value)best=route;
  }
  if(onPublicPlan&&!expired())onPublicPlan(examined);
  return baseline!==null && best.action!==normal && best.value>baseline+12 && !expired() ? {...best,goal:context.goal,roles:context.profiles,transitions,compared:examined} : null;
}
