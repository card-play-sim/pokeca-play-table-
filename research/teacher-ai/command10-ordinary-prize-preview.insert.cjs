
// Research-only helpers inside canonical runtime scope. No live mutation.
// Only the explicit public bench allocation mechanic is supported here.
function auditAllocationPublic(g,actor){
 return !!g?.referenceEffectValidation&&g.turnPlayer===actor&&g.phase==='main'&&
  !g.pendingReferenceChoice&&!g.pendingPrizeSelection&&!Object.hasOwn(g,'referenceRngState')&&
  g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile));
}
function auditAllocationOptions(g,actor,limit=12){
 if(!auditAllocationPublic(g,actor)||limit<=0)return [];
 const p=player(g,actor),out=[];
 for(const [attackIndex,effect] of usableAttacks(g,p.active).entries()){
  if(out.length>=limit)break;
  if(effect.plan?.mechanic!=='PHANTOM')continue;
  const req=requests(g,actor,p.active,effect);
  if(req.length!==1||req[0].kind!=='COUNTERS'||req[0].key!=='allocation'||req[0].hiddenUntilActivation)continue;
  const r=req[0],n=r.min;
  if(!Number.isInteger(n)||n<1||n>30||n!==r.max||!r.candidates.length)continue;
  const base={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};
  const byNeed=r.candidates.slice().sort((a,b)=>Math.ceil((a.hp-a.damage)/10)-Math.ceil((b.hp-b.damage)/10)||String(a.id).localeCompare(String(b.id)));
  const options=[],seen=new Set();
  function add(a){
   const canonical=Object.fromEntries(Object.entries(a).filter(([,v])=>v>0).sort(([a],[b])=>a.localeCompare(b)));
   if(Object.values(canonical).reduce((s,v)=>s+v,0)!==n)return;
   const key=JSON.stringify(canonical);if(seen.has(key))return;seen.add(key);
   options.push({...base,selections:{allocation:canonical}});
  }
  // Knockout-oriented distribution, plus concentrate-on-each-target variants.
  for(const first of byNeed){
   let remaining=n;const a={};
   const order=[first,...byNeed.filter(c=>c!==first)];
   for(const c of order){const used=Math.min(remaining,Math.max(1,Math.ceil((c.hp-c.damage)/10)));a[c.id]=used;remaining-=used;if(!remaining)break;}
   if(remaining)a[first.id]=(a[first.id]||0)+remaining;
   add(a);
  }
  for(const c of byNeed)add({[c.id]:n});
  for(const a of options){
   if(out.length>=limit)break;
   const checked=preflight(g,actor,a);
   if(checked?.handled&&!checked.errors.length)out.push(a);
  }
 }
 return out;
}
function auditAllocationProjection(observation,actor,action){
 if(!auditAllocationPublic(observation,actor))return {known:false,reason:'nonpublic_or_pending'};
 const pristine=JSON.stringify(observation),g=copy(observation),p=player(g,actor),o=opponent(g,actor);
 try{
  const effect=attackForAction(g,p.active,action);
  if(effect?.plan?.mechanic!=='PHANTOM')return {known:false,reason:'unsupported_mechanic'};
  const checked=preflight(g,actor,action);
  if(!checked?.handled||checked.errors.length)return {known:false,reason:'illegal_action'};
  const preview=previewAIAttack(observation,actor,action,{evaluateKnockout:true,publicEnergyMove:true});
  if(!preview.exact||!Number.isFinite(preview.damage))return {known:false,reason:'uncertain_active_hit'};
  // Actual damage then counter effect, in the same order as the canonical
  // effect. No turn ending, prize awarding, promotion, or random outcomes.
  const bench=o.bench.slice(),before=new Map(bench.map(c=>[id(c),c.damage||0]));
  const active=o.active,priorActive=active.damage||0,historySize=g.history.length;
  publicAIPreviewGames.add(g);attackEffectActors.set(g,actor);
  const amount=Number(effect.damage);
  if(!Number.isFinite(amount)||amount<0)return {known:false,reason:'unknown_printed_damage'};
  if(p.active.referenceNextNamedDamageSet?.turn===g.turnNumber)return {known:false,reason:'damage_override'};
  if(enabledAbilities(g,p.active).some(a=>a.plan.mechanic==='PASSIVE_IGNORE_ACTIVE_DEFENSE'))return {known:false,reason:'active_damage_modifier'};
  const dealt=damage(g,actor,active,amount);
  if(dealt!==preview.damage)return {known:false,reason:'active_damage_disagreement'};
  if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.referenceReactions?.length)return {known:false,reason:'active_reaction'};
  for(const [ident,count] of Object.entries(action.selections?.allocation||{})){
   const current=find(g,ident)?.card;
   if(!current||!bench.includes(current)||!Number.isInteger(count)||count<0)return {known:false,reason:'allocation_target_changed'};
   if(count)counters(g,actor,current,count,{attack:true});
   if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.referenceReactions?.length)return {known:false,reason:'counter_reaction'};
  }
  if(g.history.slice(historySize).some(e=>privateAIPreviewCommands.has(e.details?.command)))return {known:false,reason:'private_effect'};
  if(bench.some(c=>!o.bench.includes(c)))return {known:false,reason:'field_changed_before_resolution'};
  return {known:true,active:{id:id(active),before:priorActive,damage:active.damage||0,hp:active.hp},bench:bench.map(c=>({id:id(c),before:before.get(id(c)),damage:c.damage||0,hp:c.hp,lethal:(c.damage||0)>=c.hp})),qualification:'damage and counter effects only; no final knockout, prize or win claim'};
 }catch(e){return {known:false,reason:'canonical_preview_rejected',detail:String(e.message).slice(0,150)};}
 finally{publicAIPreviewGames.delete(g);attackEffectActors.delete(g);if(JSON.stringify(observation)!==pristine)throw Error('mutated observation');}
}
globalThis.__allocationAudit=()=>({auditAllocationOptions,auditAllocationProjection});

// Conservative ordinary prize route. A lethal threshold alone never
// proves prize gain when special modifiers, reactions or self-KO are present.
function auditOrdinaryPrizeProjection(g,actor,action){
 const projected=auditAllocationProjection(g,actor,action);
 if(!projected.known)return {known:false,reason:projected.reason};
 const own=player(g,actor),other=opponent(g,actor);
 if(!Number.isInteger(own.prizes)||own.prizes<1||own.prizes>6)return {known:false,reason:'invalid_prize_count'};
 if(g.referenceReactions?.length||g.referencePrizeBonusCandidate||g.referenceAttackPrizeReductions?.length||
    g.players.some(p=>p.referenceAttackPrizeBonus||p.referenceLegacyPrizeReductionUsed))return {known:false,reason:'prize_or_reaction_state'};
 const relevant=p=>/PRIZE|KNOCKOUT|(?:^|_)KO(?:_|$)|(?:^|_)HP(?:_|$)/.test(p?.mechanic||'')||
   p?.selfKnockout===true;
 for(const side of g.players)for(const c of field(side)){
  if(c.referenceDelayedPrizeBonus||enabledAbilities(g,c).some(a=>relevant(a.plan))||
     [...(c.energyCards||[]),...(c.tools||[])].some(t=>relevant(record(t)?.mainPlan)))return {known:false,reason:'special_field_effect'};
 }
 if(relevant(record(g.stadium)?.mainPlan))return {known:false,reason:'special_stadium'};
 const targetIds=new Set([...(projected.active.damage>=projected.active.hp?[projected.active.id]:[]),
  ...projected.bench.filter(c=>c.lethal).map(c=>c.id)]);
 const targets=field(other).filter(c=>targetIds.has(id(c)));
 if(!targets.length||targets.some(c=>!Number.isInteger(c.prizeCount)||c.prizeCount<1||c.prizeCount>3||c.prizeCount!==record(c)?.facts?.prizeCount))return {known:false,reason:'unconfirmed_print_prizes'};
 const total=targets.reduce((s,c)=>s+c.prizeCount,0),prizes=Math.min(own.prizes,total);
 return {known:true,targets:targets.map(id).sort(),printedTotal:total,prizes,remaining:own.prizes-prizes,
  win:own.prizes<=total||targets.length===field(other).length,qualification:'ordinary printed prizes and no identified modifier; canonical regression required; no claim for unsupported effects'};
}
globalThis.__ordinaryPrizeAudit=()=>auditOrdinaryPrizeProjection;
