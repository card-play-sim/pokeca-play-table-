// Pure bounded decision wrapper for the approved data-only profile.
const validSha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ROLES=new Set(['primary','secondary','other']);
const POS=new Set(['active','bench']);
const PHASE=new Set(['setup','exchange','closeout','unknown']);
const PURPOSE=new Set(['activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect']);
const purpose=receipt=>PURPOSE.has(receipt?.attachment?.reason)?receipt.attachment.reason:null;
const exactKeys=(o,ks)=>o&&typeof o==='object'&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const featureOK=f=>exactKeys(f,['role','position','energyCount'])&&ROLES.has(f.role)&&POS.has(f.position)&&Number.isInteger(f.energyCount)&&f.energyCount>=0&&f.energyCount<=3;
export function safeObservation(o,actor){
 return o?.referenceEffectValidation&&o.status==='active'&&o.turnPlayer===actor&&!o.pendingPrizeSelection&&!o.pendingReferenceChoice&&Array.isArray(o.players)&&o.players.length===2&&!Object.hasOwn(o,'referenceRngState')&&
 o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||(!p.hand?.length&&!p.strategyDeckProfile)));
}
export function feature(o,actor,a,receipt){
 if(a?.type!=='attach_energy'||!safeObservation(o,actor))return null;
 const own=o.players.find(p=>p.id===actor),c=a.target==='active'?own.active:own.bench?.[a.target],e=own.hand?.[a.cardIndex];
 if(!c||e?.kind!=='energy'||e.isSpecial)return null; // first supported class only
 const species=c.species||c.name;
 const primary=receipt?.plan?.primary?.species||receipt?.line?.main;
 const secondary=receipt?.plan?.backup?.species||receipt?.line?.backup;
 const role=species&&primary===species?'primary':species&&secondary===species?'secondary':'other';
 return {role,position:a.target==='active'?'active':'bench',energyCount:Math.min(3,c.energyCards?.length||c.energies?.length||0)};
}
export function context(o,actor,receipt){
 if(!safeObservation(o,actor))return null;
 const self=o.players.find(p=>p.id===actor),opp=o.players.find(p=>p.id!==actor);
 // No turn-number phase shortcuts; exclude urgent prize and resource races.
 if(self.prizes<=2||opp.prizes<=2||self.deckCount<=4||!self.bench?.length)return null;
 return PHASE.has(receipt?.phase)?receipt.phase:'unknown';
}
export function candidateChoice(input,base,receipt,model,gate,compatibility){
 const {observation:o,legalActions:actions}=input;
 const defaultChoice=base;
 if(!model||model.schema!==1||!Array.isArray(model.rules)||!compatibility||
    model.engineVersion!==compatibility.engineVersion||model.regulation!==compatibility.regulation||model.basePolicy!==compatibility.basePolicy||
    base?.type!=='attach_energy'||!actions.includes(base))return defaultChoice;
 const actor=o?.turnPlayer,phase=context(o,actor,receipt),why=purpose(receipt),from=feature(o,actor,base,receipt);
 if(!phase||!why||!from||!model.rules.length)return defaultChoice;
 const r=model.rules.filter(x=>PHASE.has(x.phase)&&x.purpose===why&&featureOK(x.from)&&featureOK(x.to)&&x.phase===phase&&JSON.stringify(x.from)===JSON.stringify(from));
 if(!r.length)return defaultChoice;
 const safety=gate(o,actor,actions);
 if(!safety||safety.win||!Array.isArray(safety.actions)||!safety.actions.includes(base))return defaultChoice;
 const candidates=safety.actions.filter(a=>a!==base&&actions.includes(a)&&a.type==='attach_energy'&&a.cardIndex===base.cardIndex&&
   r.some(x=>JSON.stringify(x.to)===JSON.stringify(feature(o,actor,a,receipt))));
 // Ambiguous matching board features are not enough to choose an individual target.
 return candidates.length===1?candidates[0]:defaultChoice;
}
export function validModel(model,compatibility){
 return exactKeys(model,['schema','regulation','engineVersion','basePolicy','rules','approved'])&&model.schema===1&&model.approved===false&&
  model.regulation===compatibility.regulation&&model.engineVersion===compatibility.engineVersion&&model.basePolicy===compatibility.basePolicy&&
  validSha(model.engineVersion)&&validSha(model.basePolicy)&&Array.isArray(model.rules)&&model.rules.length<=32&&
  model.rules.every(r=>exactKeys(r,['phase','purpose','from','to'])&&PHASE.has(r.phase)&&PURPOSE.has(r.purpose)&&featureOK(r.from)&&featureOK(r.to)&&JSON.stringify(r.from)!==JSON.stringify(r.to));
}
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
export async function verifyApprovedProfile(manifest,compatibility){
 if(!exactKeys(manifest,['approved','regulation','engineVersion','policyVersion','evidenceSha','modelJSON'])||
    manifest.approved!==true||manifest.regulation!==compatibility.regulation||manifest.engineVersion!==compatibility.engineVersion||
    !validSha(manifest.policyVersion)||!validSha(manifest.evidenceSha)||typeof manifest.modelJSON!=='string'||new TextEncoder().encode(manifest.modelJSON).length>32768||
    await sha(manifest.modelJSON)!==manifest.policyVersion)return null;
 let model;try{model=JSON.parse(manifest.modelJSON);}catch{return null;}
 return (compatibility.teacher===true?validProModel:validModel)(model,compatibility)?Object.freeze({model,modelJSON:manifest.modelJSON,policyVersion:manifest.policyVersion,evidenceSha:manifest.evidenceSha}):null;
}
// Fetch only when not in an active match. Pin an immutable version at match
// start. Unavailable, incompatible, or unapproved data => existing AI.
export function createApprovedRuntime({compatibility,loadManifest,idle,gate}){
 let available=null,pinned=null,match=null,refreshing=false;
 return Object.freeze({
  async refresh(){
   if(!idle()||refreshing)return {status:'paused'};
   refreshing=true;available=null;
   try{
    const response=await loadManifest(compatibility);
    const verified=response?.status===200?await verifyApprovedProfile(await response.json(),compatibility):null;
    if(!idle())return {status:'paused'};
    available=verified;
    return {status:verified?'approved':'base',policyVersion:verified?.policyVersion??compatibility.basePolicy};
   }catch{if(idle())available=null;return {status:'base'};}finally{refreshing=false;}
  },
  clearAvailable(){available=null;},
  begin(session){if(!session||session===match)return false;match=session;pinned=refreshing?null:available;return true;},
  checkpoint(session){
   if(match!==session)return null;
   const {engineVersion,regulation,basePolicy}=compatibility;
   return {engineVersion,version:pinned?.policyVersion??basePolicy,manifest:pinned?{
    approved:true,regulation,engineVersion,modelJSON:pinned.modelJSON,
    policyVersion:pinned.policyVersion,evidenceSha:pinned.evidenceSha}:null};
  },
  async restore(session,pin){
   if(!session||pin?.engineVersion!==compatibility.engineVersion)return false;
   const saved=pin.manifest===null?null:await verifyApprovedProfile(pin.manifest,compatibility);
   if((pin.manifest!==null&&!saved)||pin.version!==(saved?.policyVersion??compatibility.basePolicy))return false;
   match=session;pinned=saved;return true;
  },
  finish(session){if(session===match){pinned=null;match=null;}},
  choose(session,input,base,receipt,trace={},deadline=Infinity){
   Object.assign(trace,{policy:session===match?pinned?.policyVersion??null:null,rules:session===match?pinned?.model.rules.length??0:0,candidates:0,reason:'not_loaded'});
   if(session!==match||!pinned)return base;
   if(compatibility.teacher===true)return proChoice(input,base,receipt,pinned.model,globalThis.Pokeca,trace,deadline);
   return candidateChoice(input,base,receipt,pinned.model,gate,compatibility);
  },
  version(session){return session===match&&pinned?pinned.policyVersion:compatibility.basePolicy;}
 });
}
export function approvedProfileLoader(location,fetcher=fetch){
 return ({regulation,engineVersion,basePolicy})=>{
  const u=new URL('/api/learning/policy',location.origin);
  u.searchParams.set('regulation',regulation);u.searchParams.set('engineVersion',engineVersion);u.searchParams.set('basePolicy',basePolicy);
  return fetcher(u,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}});
 };
}

// Distinct version space for the teacher. Neither privateRoot nor a human
// replay package is input to the data-only ordering rule.
const prep=new Set(['attach_energy','evolve','bench_basic','use_ability','play_item','play_supporter','play_stadium','attach_tool']);
// Public, bounded descriptions only. No identity, printed text or deck hash.
const operations=['bench_basic','attach_energy','evolve','use_ability','play_item','play_supporter','play_stadium','attach_tool','retreat','end_turn'];
const cardId=c=>c?.id??c?.cardId;
export function describeMove(o,a,plan,engine=globalThis.Pokeca){
 const p=o.players.find(x=>x.id===o.turnPlayer),enemy=o.players.find(x=>x!==p);
 const hand=p.hand||[],field=[p.active,...p.bench].filter(Boolean);
 const card=a.cardId?hand.find(c=>cardId(c)===a.cardId):hand[a.cardIndex];
 const ref=a.benchInstanceId??a.targetInstanceId??a.sourceInstanceId??a.selections?.target?.[0];
 const target=a.type==='bench_basic'?card:a.target==='active'?p.active:
  Number.isInteger(a.target)?p.bench[a.target]:ref?field.find(c=>cardId(c)===ref):null;
 const mon=a.type==='evolve'?card:target;
 const species=target?.species||target?.name;
 const route=species&&species===plan?.primary?.species?1:species&&species===plan?.backup?.species?2:0;
 const energies=(target?.energyCards||[]).slice();
 const attached=a.type==='attach_energy'&&card;
 if(attached)energies.push(card);
 let need=5,power=0;
 for(const hit of mon?.attacks||[]){
  if(!Array.isArray(hit.cost))continue;
  const pool=energies.filter(e=>!e.isSpecial).map(e=>e.energyType);
  let typed=0,neutral=0;
  for(const type of hit.cost){
   if(['無','無色','C'].includes(type)){neutral++;continue;}
   const i=pool.indexOf(type);
   if(i===-1)typed++;else pool.splice(i,1);
  }
  need=Math.min(need,typed+Math.max(0,neutral-pool.length));
  power=Math.max(power,parseInt(hit.damage,10)||0);
 }
 const role=!mon?0:power>=100?1:mon.abilities?.length?2:mon.basic?3:4;
 let effect=operations.indexOf(a.type)+1;
 if(['play_item','play_supporter','use_ability','play_stadium','attach_tool'].includes(a.type)){
  let rec;
  try{if(card||target)rec=engine?.getReferenceEffectRecord?.(card||target);}catch{}
  const plan=a.type==='use_ability'?rec?.abilities?.find(x=>x.effectId===a.abilityId)?.plan:rec?.mainPlan;
  const commands=plan?.commands||[];
  if(commands.includes('ATTACH_ENERGY'))effect=11;
  else if(commands.includes('SEARCH_DECK'))effect=12;
  else if(commands.includes('DRAW'))effect=13;
  else if(/LOCK|DISRUPT|DENY/.test(plan?.mechanic||''))effect=14;
  else if(commands.includes('SWITCH'))effect=15;
 }
 const cost=a.type==='retreat'?a.energyIds?.length||0:card?1:0;
 const remaining=mon?Math.max(0,(mon.hp||0)-(target?.damage||0)):0;
 const threatened=enemy.active?.attacks?.some(h=>parseInt(h.damage,10)>=(p.active?.hp||0)-(p.active?.damage||0));
 return [operations.indexOf(a.type)+1,role,effect,Math.min(3,cost),need,route,
  !target?0:target===p.active?1:a.type==='bench_basic'?2:3,
  Math.min(3,Math.floor(remaining/100)),Number(!!threatened),Number(p.bench.length>=3),
  Number(p.prizes<enemy.prizes)+2*Number(p.prizes>enemy.prizes),Number((p.active?.energyCards?.length||0)>0)];
}
// The schema-5 feature voting contract is shared by the #569 DB analyzer
// and device-only exact replay. Accept bounded numeric features only.
export const validMoveProfile=v=>Array.isArray(v)&&v.length===12&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=[10,4,15,3,5,2,3,3,1,1,2,1][i]);
// Contrast preferred and rejected features in the same public context.
// Count each match once per contrast; an inverse observation vetoes it.
export function contrastFeatureVotes(votes,source,target,id){
 if(!validMoveProfile(source)||!validMoveProfile(target)||!source[0]||!target[0]||source[0]===4||target[0]===10||
    source[0]===9&&source[3]||target[0]===9&&target[3])return;
 for(let axis=0;axis<8;axis++){
  const from=source[axis],to=target[axis];
  if(from===to||([0,2].includes(axis)&&[from,to].some(v=>v===9||v===10)))continue;
  for(let context=8;context<=11;context++){
   const rule={axis,from,to,context,when:source[context]};
   const key=JSON.stringify(rule);
   if(!votes.has(key))votes.set(key,{rule,matches:new Set()});
   votes.get(key).matches.add(id);
  }
 }
}
export function featurePreferences(votes){
 const result=[];
 for(const {rule,matches} of votes.values()){
  if(matches.size<2||votes.has(JSON.stringify({...rule,from:rule.to,to:rule.from})))continue;
  result.push({...rule,weight:Math.min(48,matches.size)});
 }
 return result.sort((a,b)=>b.weight-a.weight||a.axis-b.axis||JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Exact-review profile (PR #582 parts port): describeMove with the
// target-role axis taken from the prebattle deck profile when the
// observation carries one, so terminal same-board comparisons describe
// both sides in the same 12-axis space as the recorded votes. Purely
// additive: no existing describer or rule application changes.
export function describeExactMove(o,a,engine){
 const p=o.players.find(x=>x.id===o.turnPlayer),pre=p?.strategyDeckProfile?.prebattle;
 const profile=describeMove(o,a,null,engine);
 const target=pre?publicLearningIntent({observation:o,legalActions:[a]},a,null,engine):null;
 if(pre&&target)profile[5]=target.role==='primary'?1:target.role==='backup'?2:0;
 return profile;
}
const changeable=a=>prep.has(a?.type);
function featureChoice(input,base,receipt,model,engine,trace){
 const o=input.observation,menu=input.legalActions;
 if(!changeable(base)||menu.length>128)return base;
 const profile=a=>describeMove(o,a,receipt?.strategy?.plan,engine);
 const source=profile(base);
 const applicable=model.rules.filter(r=>source[r.axis]===r.from&&source[r.context]===r.when);
 if(!applicable.length)return base;
 let best=base,max=0,tie=false;
 for(const a of menu){
  if(a===base||!changeable(a))continue;
  const v=profile(a);
  let score=0;
  for(const r of applicable)if(v[r.axis]===r.to)score+=r.weight;
  if(score>0)trace.candidates++;
  if(score>max){best=a;max=score;tie=false;}
  else if(score===max)tie=true;
 }
 return tie?base:best;
}
// Paired learning: retain the relationship between every abstract feature
// of the rejected and preferred action, instead of pooling independent axes.
// Context signature: operation, target role, effect, target position,
// public threat. These must travel together; do not vote for an isolated
// preference such as putting a card on the bench regardless of its effect.
const pairedSignature=v=>[0,1,2,6,8].map(i=>v[i]);
const validPairedProfile=v=>Array.isArray(v)&&v.length===5&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=[8,4,15,3,1][i])&&v[0]>0;
export const validPairedRule=r=>exactKeys(r,['from','to','weight'])&&validPairedProfile(r.from)&&validPairedProfile(r.to)&&r.from[0]!==4&&
 JSON.stringify(r.from)!==JSON.stringify(r.to)&&r.from[4]===r.to[4]&&Number.isInteger(r.weight)&&r.weight>=2&&r.weight<=48;
export function pairedFeatureVotes(votes,from,to,id){
 if(!validMoveProfile(from)||!validMoveProfile(to))return;
 const rule={from:pairedSignature(from),to:pairedSignature(to)};if(!validPairedRule({...rule,weight:2}))return;
 const k=JSON.stringify(rule);if(!votes.has(k))votes.set(k,{rule,matches:new Set()});votes.get(k).matches.add(id);
}
export function pairedFeaturePreferences(votes){
 return [...votes.values()].filter(({rule,matches})=>matches.size>=2&&!votes.has(JSON.stringify({from:rule.to,to:rule.from})))
  .map(({rule,matches})=>({...rule,weight:Math.min(48,matches.size)})).sort((a,b)=>b.weight-a.weight||JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function pairedFeatureChoice(input,base,receipt,model,engine,trace){
 const o=input.observation;const profile=a=>pairedSignature(describeMove(o,a,receipt?.strategy?.plan,engine));
 const source=JSON.stringify(profile(base));const rules=model.rules.filter(r=>JSON.stringify(r.from)===source);
 if(!rules.length)return base;
 const candidates=input.legalActions.filter(a=>a!==base&&changeable(a)&&rules.some(r=>JSON.stringify(r.to)===JSON.stringify(profile(a))));
 trace.candidates=candidates.length;return candidates.length===1?candidates[0]:base;
}
// Target-aware paired rules, independent of card/instance IDs. Older
// schema 4/5/6 rules keep their original interpretation. Only simple,
// explicitly targeted switch effects are learned by this version.
const TARGET_EFFECTS=['SWITCH','FORCE_SWITCH'];
const TARGET_ROLES=['DRAW','SEARCH_DECK','ATTACH_ENERGY','MOVE_DAMAGE_COUNTERS','PLACE_DAMAGE_COUNTERS','SWITCH','FORCE_SWITCH','HEAL'];
const targetPlan=(card,a,E)=>{try{const r=E?.getReferenceEffectRecord?.(card);return a.type==='use_ability'?r?.abilities?.find(x=>x.effectId===a.abilityId)?.plan:r?.mainPlan;}catch{return null;}};
function switchTarget(o,a,E){
 if(!['play_item','play_supporter','use_ability','play_stadium'].includes(a?.type))return null;
 const own=o.players.find(p=>p.id===o.turnPlayer),opp=o.players.find(p=>p.id!==o.turnPlayer);
 if(!own||!opp||!Array.isArray(a.selections?.bench)||a.selections.bench.length!==1)return null;
 const card=a.type==='use_ability'?[own.active,...own.bench].find(c=>cardId(c)===a.sourceInstanceId):own.hand?.find(c=>cardId(c)===a.cardId)??own.hand?.[a.cardIndex];
 const plan=targetPlan(card,a,E),commands=plan?.commands;
 if(!Array.isArray(commands)||commands.length!==1||!TARGET_EFFECTS.includes(commands[0]))return null;
 const side=commands[0]==='FORCE_SWITCH'?opp:own;
 const target=side.bench?.find(c=>cardId(c)===a.selections.bench[0]);
 if(!target||!Number.isFinite(target.hp))return null;
 return {own,opp,target,effect:TARGET_EFFECTS.indexOf(commands[0])+1};
}
// Manual attachment context: evaluate the deck's intended attack/evolution
// route, not the cheapest printed utility attack. No energy or card-name
// identifiers are recorded, and unknown special-energy progress stays unknown.
function energyRouteProfile(o,a,E){
 const me=o.players.find(p=>p.id===o.turnPlayer),opp=o.players.find(p=>p.id!==o.turnPlayer);if(!me||!opp)return null;
 const energy=me.hand?.[a.cardIndex],target=learningTarget(me,a);
 if(energy?.kind!=='energy'||!target)return null;
 const i=publicLearningIntent({observation:o,legalActions:[a]},a,null,E);if(!i?.route||!i.prize)return null;
 const r=i.route,role=roleRank[i.role]??0,progress=r.typedProgress==null?0:r.typedProgress>0?2:1;
 const gap=r.gap==null?8:Math.min(7,Math.max(0,r.gap));
 const hits=['fixed','null-fixed'].includes(i.prize.estimate)?Math.min(3,i.prize.activeHits):0;
 const danger=Number(!!i.reply?.promotedExposed);
 return [2,3,role,progress,gap,hits,Math.min(4,r.evolutionSteps??0),Number(me.prizes<opp.prizes)+2*Number(me.prizes>opp.prizes),danger,i.position==='active'?1:2];
}
function sameEnergyAction(o,a,b){
 if(a?.type!=='attach_energy'||b?.type!=='attach_energy'||a===b)return false;
 const me=o.players.find(p=>p.id===o.turnPlayer),x=me?.hand?.[a.cardIndex],y=me?.hand?.[b.cardIndex];
 if(x?.kind!=='energy'||y?.kind!=='energy'||(!knownBasic(x)&&!knownBasic(y)))return false;
 const from=learningTarget(me,a),to=learningTarget(me,b);if(!from||!to)return false;
 return (from===to&&a.cardIndex!==b.cardIndex)||(from!==to&&a.cardIndex===b.cardIndex);
}
export function describeTargetMove(o,a,E){
 if(!safeObservation(o,o?.turnPlayer))return null;
 if(a?.type==='attach_energy')return energyRouteProfile(o,a,E);
 const x=switchTarget(o,a,E);if(!x)return null;
 const {own,opp,target,effect}=x;let rec;try{rec=E?.getReferenceEffectRecord?.(target);}catch{}
 const commands=new Set([...(rec?.abilities||[]),...(target.abilities||[])].flatMap(h=>h.plan?.commands||[]));
 const role=TARGET_ROLES.reduce((n,c,i)=>n+(commands.has(c)?1<<i:0),0);
 const energies=target.energyCards||[],gaps=(target.attacks||[]).map(h=>publicCostGap(h.cost,energies));
 const readiness=gaps.some(g=>g?.total===0)?2:gaps.some(g=>g?.total===1)?1:gaps.some(g=>g===null)?3:0;
 const remaining=Math.max(0,target.hp-(target.damage||0));
 const danger=opp.active?.attacks?.some(h=>Number.parseInt(h.damage,10)>=(own.active?.hp||0)-(own.active?.damage||0));
 // A variable attack is never promoted by a guessed mean. Record a
 // fixed-damage knockout only when its printed cost is currently payable.
 let known=0,uncertain=false;
 const attacker=effect===2?own.active:target,defender=effect===2?target:opp.active;
 for(const h of attacker?.attacks||[]){const g=publicCostGap(h.cost,attacker.energyCards||[]);if(g===null){uncertain=true;continue;}if(g.total>0)continue;
  const d=E?.printedDamageEstimate?.(h);if(d?.kind==='fixed'&&Number.isFinite(d.damage))known=Math.max(known,d.damage);else uncertain=true;
 }
 const hp=Math.max(0,(defender?.hp||0)-(defender?.damage||0));
 return [operations.indexOf(a.type)+1,effect,role,readiness,Math.min(8,Math.floor(remaining/50)),Math.min(3,target.prizeCount??1),Math.min(4,energies.length),Number(own.prizes<opp.prizes)+2*Number(own.prizes>opp.prizes),Number(!!danger),known>=hp&&hp>0?2:uncertain?3:known>0?1:0];
}
const targetOperation=new Set([4,5,6,7]);
export const validTargetProfile=v=>Array.isArray(v)&&v.length===10&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=[7,3,255,3,8,3,4,2,1,3][i])&&((v[0]===2&&v[1]===3&&v[2]<=3&&v[3]<=2&&v[9]>=1&&v[9]<=2)||(targetOperation.has(v[0])&&v[1]>=1&&v[1]<=2));
export const validTargetRule=r=>exactKeys(r,['from','to','weight'])&&validTargetProfile(r.from)&&validTargetProfile(r.to)&&
 r.from[0]===r.to[0]&&r.from[1]===r.to[1]&&r.from[7]===r.to[7]&&(r.from[0]===2||r.from[8]===r.to[8])&&JSON.stringify(r.from)!==JSON.stringify(r.to)&&Number.isInteger(r.weight)&&r.weight>=2&&r.weight<=48;
function withoutTarget(a){const {selections,...rest}=a;const {bench,...other}=selections||{};return {...rest,selections:other};}
export function sameSwitchAction(o,a,b,E){
 const x=switchTarget(o,a,E),y=switchTarget(o,b,E);return !!x&&!!y&&x.effect===y.effect&&x.target!==y.target&&JSON.stringify(withoutTarget(a))===JSON.stringify(withoutTarget(b));
}
export function sameTargetAction(o,a,b,E){return sameEnergyAction(o,a,b)||sameSwitchAction(o,a,b,E);}
export function targetFeatureVotes(votes,from,to,id){
 const rule={from,to};if(!validTargetRule({...rule,weight:2}))return;
 const k=JSON.stringify(rule);if(!votes.has(k))votes.set(k,{rule,matches:new Set()});votes.get(k).matches.add(id);
}
export function targetFeaturePreferences(votes){return [...votes.values()].filter(({rule,matches})=>matches.size>=2&&!votes.has(JSON.stringify({from:rule.to,to:rule.from}))).map(({rule,matches})=>({...rule,weight:Math.min(48,matches.size)})).sort((a,b)=>b.weight-a.weight||JSON.stringify(a).localeCompare(JSON.stringify(b)));}
export function targetFeatureChoice(input,base,model,E,trace){
 const o=input.observation,source=describeTargetMove(o,base,E);if(!source)return base;
 const sourceKey=JSON.stringify(source),rules=model.rules.filter(r=>JSON.stringify(r.from)===sourceKey);
 if(!rules.length)return base;
 const choices=input.legalActions.filter(a=>a!==base&&sameTargetAction(o,base,a,E)&&rules.some(r=>JSON.stringify(r.to)===JSON.stringify(describeTargetMove(o,a,E))));
 trace.candidates=choices.length;
 if(choices.length===1)return choices[0];
 // Multiple copies of the same basic energy on the same recipient are one
 // meaningful action, not competing target decisions. Never collapse
 // differing recipients, energy types or special energy effects.
 if(choices.length>1&&choices.every(a=>a.type==='attach_energy')){
  const me=o.players.find(p=>p.id===o.turnPlayer),first=choices[0],energy=me.hand?.[first.cardIndex],recipient=learningTarget(me,first);
  if(knownBasic(energy)&&choices.every(a=>{const e=me.hand?.[a.cardIndex];return knownBasic(e)&&e.energyType===energy.energyType&&learningTarget(me,a)===recipient;}))return choices.slice().sort((a,b)=>a.cardIndex-b.cardIndex)[0];
 }
 return base;
}
export function validProModel(m,c){
 return exactKeys(m,m?.schema===7?['schema','regulation','engineVersion','basePolicy','rules','approved','fallback']:['schema','regulation','engineVersion','basePolicy','rules','approved'])&&[4,5,6,7].includes(m.schema)&&m.approved===false&&
  (m.schema!==7||m.fallback===null||([4,5,6].includes(m.fallback?.schema)&&validProModel(m.fallback,c)))&&
  validSha(m.engineVersion)&&validSha(m.basePolicy)&&m.regulation===c.regulation&&m.engineVersion===c.engineVersion&&m.basePolicy===c.basePolicy&&
  Array.isArray(m.rules)&&m.rules.length>0&&m.rules.length<=16&&m.rules.every(r=>m.schema===7?validTargetRule(r):m.schema===6?validPairedRule(r):m.schema===5?
   exactKeys(r,['axis','from','to','context','when','weight'])&&
   [r.axis,r.from,r.to,r.context,r.when,r.weight].every(Number.isInteger)&&r.axis>=0&&r.axis<=7&&
   r.from!==r.to&&[r.from,r.to].every(n=>n>=0&&n<=[10,4,15,3,5,2,3,3][r.axis])&&
   r.context>=8&&r.context<=11&&r.when>=0&&r.when<=(r.context===10?2:1)&&r.weight>=2&&r.weight<=48:
   exactKeys(r,['race','space','from','to'])&&['ahead','behind','even'].includes(r.race)&&['open','crowded'].includes(r.space)&&
   prep.has(r.from)&&prep.has(r.to)&&r.from!==r.to);
}
export function proBoard(own,other,bench){
 return {race:own===other?'even':own<other?'ahead':'behind',space:bench<3?'open':'crowded'};
}
// Local research-only purpose profiles. Not a server schema or approved
// policy: no IDs, names, hidden selections, raw root or match identifiers.
const localOps=new Set([...prep,'attack_turn','end_turn']);
const effectPurpose=plan=>{
 const c=plan?.commands||[];
 if(c.includes('PLACE_DAMAGE_COUNTERS')||c.includes('MOVE_DAMAGE_COUNTERS'))return 'counters';
 if(c.includes('ATTACH_ENERGY'))return 'acceleration';
 if(c.includes('SEARCH_DECK'))return 'search';
 if(c.includes('DRAW'))return 'draw';
 if(/LOCK|DISRUPT|DENY/.test(plan?.mechanic||''))return 'disrupt';
 if(c.includes('SWITCH'))return 'switch';
 return 'other';
};
export function describeExperience(o,a,engine=globalThis.Pokeca){
 if(!localOps.has(a?.type)||!safeObservation(o,o?.turnPlayer))return null;
 const p=o.players.find(x=>x.id===o.turnPlayer),enemy=o.players.find(x=>x!==p);
 const own=[p.active,...p.bench].filter(Boolean),foes=[enemy.active,...enemy.bench].filter(Boolean);
 const card=p.hand?.find(c=>cardId(c)===a.cardId)??p.hand?.[a.cardIndex];
 const target=a.type==='attack_turn'?p.active:a.type==='bench_basic'?card:a.target==='active'?p.active:
  Number.isInteger(a.target)?p.bench[a.target]:own.find(c=>cardId(c)===(a.targetInstanceId??a.sourceInstanceId??a.benchInstanceId??a.selections?.attachTo?.[0]));
 const mon=a.type==='evolve'?card:target;
 const profile=describeMove(o,a,null,engine);
 let rec;try{rec=engine?.getReferenceEffectRecord?.(a.type==='use_ability'||a.type==='attack_turn'?target:card??target);}catch{}
 const plan=a.type==='attack_turn'?rec?.attacks?.[a.attackIndex??0]?.plan:a.type==='use_ability'?rec?.abilities?.find(x=>x.effectId===a.abilityId)?.plan:rec?.mainPlan;
 const goal=a.type==='attach_energy'?'energy':a.type==='evolve'?'evolution':a.type==='bench_basic'?'board':a.type==='end_turn'?'pass':a.type==='attack_turn'?(effectPurpose(plan)==='other'?'attack':effectPurpose(plan)):effectPurpose(plan);
 // Allocation targets are already public and legal. Distinguish counters
 // that take prizes, threaten the next knockout, or get wasted on overkill.
 // Do not guess printed damage for effects that cannot be evaluated.
 let impact='none';
 const sel=a.selections;
 const moveTarget=goal==='counters'&&Array.isArray(sel?.target)&&sel.target.length===1&&Number.isInteger(sel.count)?sel.target[0]:null;
 const allocation=sel?.allocation??(moveTarget&&foes.some(c=>cardId(c)===moveTarget)?{[moveTarget]:sel.count}:null);
 if(allocation&&typeof allocation==='object'){
  let prizes=0,near=0,waste=0;
  for(const [id,n] of Object.entries(allocation)){
   const c=foes.find(x=>cardId(x)===id);
   if(!c||!Number.isInteger(n)||n<0||n>30||!Number.isFinite(c.hp))return null;
   const remain=c.hp-(c.damage||0),damage=10*n;
   if(damage>=remain){prizes+=c.prizeCount??1;waste+=damage-remain;}
   else if(remain-damage<=60&&n>0)near++;
  }
  impact=prizes?'ko'+Math.min(6,prizes)+(waste>=20?'w':''):near?'pressure':'spread';
 }else if(a.type==='attack_turn'){
  const hit=rec?.attacks?.[a.attackIndex??0],d=engine?.printedDamageEstimate?.(hit);
  impact=d?.kind==='fixed'&&Number.isFinite(d.damage)?d.damage>=(enemy.active?.hp??Infinity)-(enemy.active?.damage||0)?'printed_ko':d.damage>0?'damage':'utility':'unknown';
 }
 const power=Math.max(0,...(mon?.attacks||[]).map(h=>parseInt(h.damage,10)||0));
 const role=a.type==='attack_turn'?power>=100?1:mon?.abilities?.length?2:mon?.basic?3:4:profile[1],position=target===p.active?'active':target?'bench':'none';
 const need=a.type==='attack_turn'?'ready':profile[4]===0?'ready':profile[4]===1?'one':'more';
 // Context is deliberately not whole-vector equality: preserve the tactical
 // race/threat and role/position/energy goal; omit absolute HP/bench count.
 const race=p.prizes<enemy.prizes?'ahead':p.prizes>enemy.prizes?'behind':'even';
 const threat=!!profile[8],energies=p.active?.energyCards||[];
 const attackReady=energies.some(e=>e.isSpecial||!e.energyType)?2:Number((p.active?.attacks||[]).some(h=>{if(!Array.isArray(h.cost))return false;const pool=energies.map(e=>e.energyType);let neutral=0;for(const type of h.cost){if(['無','無色','C'].includes(type)){neutral++;continue;}const i=pool.indexOf(type);if(i<0)return false;pool.splice(i,1);}return pool.length>=neutral;}));
 return {move:[a.type,goal,role,position,need,impact],context:[race,Number(threat),attackReady]};
}
export function experiencePair(o,from,to,engine){
 const a=describeExperience(o,from,engine),b=describeExperience(o,to,engine);
 if(!a||!b)return null;
 // Capture the underlying route, not just the cheapest printed attack of
 // the current pre-evolution. A proven change from an unmeasured/wasted
 // attachment to a typed main-line attachment can transfer to a different
 // evolution line with the same purpose. Never redirect to another slot.
 const input={observation:o,legalActions:[from,to]};
 const x=from.type==='attach_energy'&&to.type==='attach_energy'&&from.target===to.target?publicLearningIntent(input,from,null,engine):null;
 const y=x?publicLearningIntent(input,to,null,engine):null;
 const generalize=x?.role==='primary'&&y?.role==='primary'&&x.route&&y.route&&
  !(x.route.typedProgress>0)&&y.route.typedProgress>0&&y.route.progress===1?'typed_main_route':null;
 return JSON.stringify(a.move)!==JSON.stringify(b.move)||generalize?{from:a.move,to:b.move,context:a.context,...(generalize?{generalize}:{})}:null;
}
const samePurpose=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Goal equivalence instead of pinning all descriptive attributes. Retain
// attack impact/target readiness and explicit board context. Ignore source
// role for effects with no Pokémon target; do not equate different goals.
const purposes=new Set(['energy','evolution','board','pass','attack','counters','acceleration','search','draw','disrupt','switch','other']);
const validExperienceMove=m=>Array.isArray(m)&&m.length===6&&localOps.has(m[0])&&purposes.has(m[1])&&
 Number.isInteger(m[2])&&m[2]>=0&&m[2]<=4&&['active','bench','none'].includes(m[3])&&['ready','one','more'].includes(m[4])&&
 typeof m[5]==='string'&&/^(none|pressure|spread|ko[0-6]w?|printed_ko|damage|utility|unknown)$/.test(m[5]);
export const validPurposePair=p=>p&&validExperienceMove(p.from)&&validExperienceMove(p.to)&&Array.isArray(p.context)&&p.context.length===3&&
 ['ahead','behind','even'].includes(p.context[0])&&[0,1].includes(p.context[1])&&[0,1,2].includes(p.context[2]);
export function purposeKey(move){
 const [type,goal,role,position,need,impact]=move;
 if(type==='attack_turn'||goal==='counters')return [type,goal,impact];
 if(['search','draw','disrupt','switch','acceleration'].includes(goal))return [type,goal,position];
 return [type,goal,role,position,need,impact];
}
const matchesPurpose=(a,b)=>samePurpose(purposeKey(a),purposeKey(b));
// The deck plan, not the shortest printed attack, is the objective. This
// adapter consumes only the normal public AI observation (own deck analysis
// is already permitted); it never requests the opponent's concealed state.
// Values below are estimates, not guaranteed damage or prize outcomes.
// Exact engine replay remains required for a learned rule to be qualified.
export const STRATEGIC_LEARNING_VERSION='public-plan-v5';
const neutralCost=t=>['無','無色','C'].includes(t);
const knownBasic=e=>e?.kind==='energy'&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&!!e.energyType;
function publicCostGap(cost,cards){
 if(!Array.isArray(cost)||cards.some(e=>!knownBasic(e)))return null;
 const pool=cards.map(e=>e.energyType);let typed=0,neutral=0;
 for(const t of cost){if(neutralCost(t)){neutral++;continue;}const i=pool.indexOf(t);if(i<0)typed++;else pool.splice(i,1);}
 return {typed,total:typed+Math.max(0,neutral-pool.length)};
}
const holderName=c=>c?.species||c?.name;
function deckRolePath(profile,name){
 if(!name)return new Map();
 const known=new Map([[name,0]]),routes=profile?.planningRoutes||[];
 for(let n=0;n<3;n++)for(const r of routes)if(known.has(r.name)&&r.from&&!known.has(r.from))known.set(r.from,known.get(r.name)+1);
 return known;
}
const roleRank={primary:3,backup:2,auxiliary:1,unknown:0};
const learningTarget=(p,a)=>a.type==='attack_turn'?p.active:a.type==='bench_basic'?p.hand?.find(c=>cardId(c)===a.cardId):
 a.target==='active'?p.active:Number.isInteger(a.target)?p.bench[a.target]:
 [p.active,...p.bench].find(c=>cardId(c)===(a.targetInstanceId??a.sourceInstanceId??a.benchInstanceId));
function printRoutes(c,E){
 let attacks;try{attacks=E?.getReferenceEffectRecord?.(c)?.attacks;}catch{}
 return (attacks?.length?attacks:c?.attacks||[]).map((h,index)=>{
  let estimate;try{estimate=E?.printedDamageEstimate?.(h);}catch{}
  return {index,cost:h.cost,damage:estimate?.damage??(Number(h.damage)||0),kind:estimate?.kind??'unknown',plan:h.plan};
 }).filter(h=>Array.isArray(h.cost)&&Number.isFinite(h.damage));
}
// A public threat forecast is intentionally limited: a ready printed attack
// and known bench-pressure mechanics are evidence, not a hidden-hand guess.
function publicReply(enemy,E){
 const cards=enemy.active?.energyCards||[],ready=printRoutes(enemy.active,E).filter(h=>publicCostGap(h.cost,cards)?.total===0);
 const unknown=cards.some(e=>!knownBasic(e))||ready.some(h=>!['fixed','null-fixed'].includes(h.kind));
 const damage=Math.max(0,...ready.map(h=>h.damage));
 const benchPressure=ready.some(h=>h.plan?.commands?.some(x=>x==='PLACE_DAMAGE_COUNTERS'||x==='MOVE_DAMAGE_COUNTERS')||
  /SPLASH|BENCH|ANY_DAMAGE/.test(h.plan?.mechanic||''));
 return {damage,benchPressure,unknown};
}
export function publicLearningIntent(input,action,receipt,E=globalThis.Pokeca){
 const o=input.observation;if(!safeObservation(o,o?.turnPlayer)||!input.legalActions.includes(action))return null;
 const p=o.players.find(x=>x.id===o.turnPlayer),enemy=o.players.find(x=>x!==p),target=learningTarget(p,action);
 const profile=p.strategyDeckProfile,pre=profile?.prebattle,plan=receipt?.strategy?.plan;
 const evolution=action.type==='evolve'?p.hand?.find(c=>cardId(c)===action.cardId)??p.hand?.[action.cardIndex]:null;
 const mon=evolution||target,name=holderName(mon),original=holderName(target);
 if(!mon)return {role:'unknown',position:'none',route:null,prize:null,reply:null};
 const primary=deckRolePath(profile,pre?.primary),backup=deckRolePath(profile,pre?.second);
 const matches=path=>path.has(name)||(!evolution&&path.has(original));
 // Only a still-present deck axis is the primary/secondary; a dynamic
 // plan's "backup" may itself be an ability/support card. Don't mistake
 // the ranker's shortest available route for a declared deck axis.
 let role=matches(primary)?'primary':matches(backup)?'backup':pre?'auxiliary':'unknown';
 if(!pre&&plan?.primary?.species===original)role='primary';
 else if(!pre&&plan?.backup?.species===original)role='backup';
 const destination=role==='primary'?pre?.primary:role==='backup'?pre?.second:null;
 const evolutionSteps=role==='primary'?(primary.get(name)??primary.get(original)??0):role==='backup'?(backup.get(name)??backup.get(original)??0):0;
 const declared=(profile?.planningRoutes||[]).filter(r=>r.name===destination).flatMap(r=>r.attacks||[]).map(h=>({...h,kind:h.damageKind??'unknown'}));
 const attacks=action.type==='attack_turn'?printRoutes(target,E).filter(h=>h.index===(action.attackIndex??0)):
  declared.length?declared:printRoutes(mon,E);
 const current=target?.energyCards||[],energy=action.type==='attach_energy'?p.hand?.[action.cardIndex]:null;
 const paid=energy?[...current,energy]:current;
 // Compare the intended attacking route first, then its typed gap. A cheap
 // utility attack cannot hide a main route's unfilled coloured requirement.
 const rows=attacks.filter(h=>h.damage>0).map(h=>({damage:h.damage,kind:h.kind,plan:h.plan,
  before:publicCostGap(h.cost,current),after:publicCostGap(h.cost,paid)}))
  .sort((a,b)=>b.damage-a.damage||(a.after?.total??99)-(b.after?.total??99));
 const best=rows[0]??null,remain=Math.max(1,(enemy.active?.hp||0)-(enemy.active?.damage||0));
 const threats=publicReply(enemy,E),hp=Math.max(0,(mon.hp||0)-(target?.damage||0));
 const projectedPosition=target===p.active?'active':'bench';
 const foes=[enemy.active,...enemy.bench].filter(Boolean);
 const explicitTargets=action.type==='attack_turn'&&Array.isArray(action.targetIds)?action.targetIds:null;
 const scope=explicitTargets?.length?foes.filter(c=>explicitTargets.includes(cardId(c))):best?.plan?.mechanic==='ANY_DAMAGE'?foes:[enemy.active].filter(Boolean);
 const prize=best?{activeHits:Math.ceil(remain/best.damage),potential:Math.max(0,...scope.filter(c=>best.damage>=(c.hp||0)-(c.damage||0)).map(c=>c.prizeCount??1)),
  ready:best.after?.total===0&&evolutionSteps===0,estimate:best.kind}:null;
 return {role,position:projectedPosition,route:best?{damage:best.damage,gap:best.after?.total??null,typedGap:best.after?.typed??null,evolutionSteps,
  progress:best.before&&best.after?best.before.total-best.after.total:null,typedProgress:best.before&&best.after?best.before.typed-best.after.typed:null}:null,
  prize,reply:{remainingHP:hp,promotedExposed:threats.damage>=hp,benchPressure:threats.benchPressure,unknown:threats.unknown,
   prizeAtRisk:(threats.damage>=hp)?(mon.prizeCount??1):0}};
}
export function strategicLearningGuard(input,base,alternative,receipt,E=globalThis.Pokeca){
 const result=(allow,reason,from=null,to=null)=>({allow,reason,from,to});
 if(base===alternative)return result(true,'unchanged');
 if(!['attach_energy','evolve','attack_turn'].includes(base?.type)&&!['attach_energy','evolve','attack_turn'].includes(alternative?.type))return result(true,'other_purpose');
 const a=publicLearningIntent(input,base,receipt,E),b=publicLearningIntent(input,alternative,receipt,E);
 if(!a||!b)return result(false,'strategic_evidence_unavailable',a,b);
 const p=input.observation.players.find(x=>x.id===input.observation.turnPlayer);
 const same=learningTarget(p,base)&&learningTarget(p,base)===learningTarget(p,alternative);
 const stop=why=>result(false,why,a,b);
 if((!same||base.type==='evolve'||alternative.type==='evolve')&&roleRank[a.role]>=2&&roleRank[b.role]<roleRank[a.role])return stop('strategic_route_displaced');
 if(base.type==='attack_turn'&&alternative.type!=='attack_turn'){
  const attackGoal=describeExperience(input.observation,base,E)?.move[1];
  const advancesAxis=roleRank[b.role]>=2&&((alternative.type==='attach_energy'&&b.route?.progress===1)||alternative.type==='evolve'||alternative.type==='bench_basic');
  if(!advancesAxis||!a.prize||a.prize.potential>0||['disrupt','counters'].includes(attackGoal))return stop('attack_order_unproven');
 }
 if(alternative.type==='attack_turn'&&['evolve','attach_energy'].includes(base.type)&&roleRank[a.role]>=2&&
    (!b.prize||b.prize.potential===0||b.prize.potential<=(a.prize?.potential??0)))return stop('preparation_before_attack_unproven');
 if(base.type==='evolve'&&alternative.type!=='evolve'&&roleRank[a.role]>=2&&!same)return stop('evolution_route_displaced');
 // A non-attachment decision (especially search) may establish the
 // missing main line. A learned redirect to a supporting attacker with
 // unresolved typed costs must not spend the only attachment just to
 // reduce a colourless gap. This applies to any source action/card.
 if(base.type!=='attach_energy'&&alternative.type==='attach_energy'){
  if(!b.route||b.route.progress!==1)return stop('typed_route_progress_unproven');
  if(roleRank[b.role]<2&&!b.prize?.ready&&b.route.typedGap>0&&!(b.route.typedProgress>0))
   return stop('auxiliary_incomplete_typed_route');
 }
 if(base.type==='attach_energy'&&alternative.type==='attach_energy'){
  if(!b.route||b.route.progress!==1)return stop('typed_route_progress_unproven');
  if(same){
   // Known typed progress on a retained deck axis may challenge a special
   // Energy in a research trial, but not manufacture a win claim.
   if(a.route?.typedProgress!=null&&b.route.typedProgress<a.route.typedProgress)return stop('typed_route_regression');
   if(a.route?.gap==null&&roleRank[b.role]<2)return stop('unsupported_energy_tradeoff');
  }else{
   // The incumbent may itself be a supporting attacker. Redirecting its
   // resource to another support just because a cheaper attack gets closer
   // cannot be proof of a better prize plan.
   if(!a.route||!a.prize||!b.prize)return stop('prize_route_unmeasured');
   if(roleRank[b.role]<=roleRank[a.role]&&(b.route.damage<a.route.damage||b.prize.activeHits>a.prize.activeHits))return stop('prize_route_weakened');
   if(roleRank[b.role]<2&&roleRank[a.role]<2&&b.route.damage<=a.route.damage)return stop('auxiliary_route_tradeoff');
  }
 }
 if(!same&&a.reply&&b.reply&&(b.reply.prizeAtRisk>a.reply.prizeAtRisk||
  b.reply.benchPressure&&b.reply.remainingHP<a.reply.remainingHP&&roleRank[b.role]<=roleRank[a.role]))return stop('reply_exposure_increased');
 if(base.type==='attack_turn'&&alternative.type==='attack_turn'&&(!a.prize||!b.prize||
  b.prize.potential<a.prize.potential||b.prize.activeHits>a.prize.activeHits))return stop('attack_prize_route_weakened');
 return result(true,'strategic_screen_passed',a,b);
}
export function screenLocalExperience(input,base,receipt,model,E=globalThis.Pokeca){
 const budgetEnd=performance.now()+(model?.schema==='device-purpose-v1'?60:1000);
 const result=(after,reason)=>{
  if(after!==base){if(receipt?.reason==='free_acceleration_before_closing'&&['attack_turn','end_turn'].includes(after.type))return {after:base,reason:'preserve_free_acceleration'};if(performance.now()>=budgetEnd)return {after:base,reason:'learning_budget'};const guard=strategicLearningGuard(input,base,after,receipt,E);if(!guard.allow)return {after:base,reason:guard.reason,strategic:guard,blockedProposal:after};return {after,reason,strategic:guard};}
  return {after,reason};
 };
 const {observation:o,legalActions:menu}=input;
 if(!safeObservation(o,o?.turnPlayer)||!menu.includes(base)||menu.length>128||!Array.isArray(model.rules)||model.rules.length>32||
  receipt?.privateEvaluated||receipt?.interruptedBy||receipt?.fallbackReason||
  ['public_terminal_win','public_next_turn_loss_avoidance','safe_legal_action'].includes(receipt?.reason))return result(base,'receipt_or_observation_guard');
 const p=o.players.find(x=>x.id===o.turnPlayer),opp=o.players.find(x=>x!==p);
 if(p.prizes<=2||opp.prizes<=2||p.deckCount<=5)return result(base,'prize_or_resource_guard');
 const source=describeExperience(o,base,E);if(!source)return result(base,'unsupported_source');
 // A measured *hypothesis* about shorter energy routes may be tested
 // across Pokémon roles while both players still have >2 prizes. Preserve
 // threat and active readiness, and require true typed cost progress below.
 // It is never eligible for shared approval without held-out evidence.
 const deficitRule=r=>r.generalize==='energy_deficit'&&r.from[0]==='attach_energy'&&r.to[0]==='attach_energy'&&r.from[4]==='more'&&['one','ready'].includes(r.to[4]);
 const energyMatch=(m,expected)=>m[0]==='attach_energy'&&m[1]==='energy'&&m[3]===expected[3]&&m[4]===expected[4];
 const typedRule=r=>r.generalize==='typed_main_route'&&r.from[0]==='attach_energy'&&r.to[0]==='attach_energy';
 const srcIntent=base.type==='attach_energy'&&model.rules.some(typedRule)?publicLearningIntent(input,base,receipt,E):null;
 const matches=model.rules.filter(r=>validPurposePair(r)&&(
  typedRule(r)?srcIntent?.role==='primary'&&srcIntent.route&&!(srcIntent.route.typedProgress>0)&&samePurpose(source.context.slice(1),r.context.slice(1)):
  deficitRule(r)?energyMatch(source.move,r.from)&&samePurpose(source.context.slice(1),r.context.slice(1)):
  matchesPurpose(source.move,r.from)&&samePurpose(source.context,r.context)));
 if(!matches.length)return result(base,'no_contextual_rule');
 let expired=false;const cutoff=budgetEnd;
 const gate=E.publicTerminalSafety(o,o.turnPlayer,menu,{expired:()=>expired=performance.now()>=cutoff});
 if(expired||performance.now()>=cutoff||gate.win||!gate.actions.includes(base))return result(base,'terminal_guard');
 const options=gate.actions.filter(a=>a!==base).map(a=>({a,p:describeExperience(o,a,E)})).filter(x=>x.p&&matches.some(r=>{
  if(typedRule(r)){
   if(x.a.type!=='attach_energy'||x.a.target!==base.target)return false;
   const route=publicLearningIntent(input,x.a,receipt,E);
   return route?.role==='primary'&&route.route?.typedProgress>0&&route.route.progress===1;
  }
  return deficitRule(r)?energyMatch(x.p.move,r.to)&&describeMove(o,{...x.a,type:'noop'},null,E)[4]>describeMove(o,x.a,null,E)[4]:matchesPurpose(x.p.move,r.to);
 }));
 // Do not use a learned tie breaker to select a hidden target or ambiguous
 // public allocation. Only a unique actionable destination is considered.
 if(options.length===1)return result(options[0].a,'unique_purpose_match');
 // A rejected first-ranked destination is not the end of the search.
 // Screen every matching destination before ranking so the learned intent
 // can find another legal target without overriding the strategic guard.
 const screened=options.filter(x=>strategicLearningGuard(input,base,x.a,receipt,E).allow);
 if(screened.length===1)return result(screened[0].a,'only_strategically_safe_destination');
 if(screened.length>0&&screened.length<options.length)options.splice(0,options.length,...screened);
 // Multiple identical basic energy copies on the same visible destination
 // are interchangeable; no arbitrary target or effect tie breaking.
 if(options.length>1&&options.every(x=>x.a.type==='attach_energy')){
  const first=options[0].a,energy=p.hand?.[first.cardIndex];
  if(energy?.kind==='energy'&&!energy.isSpecial&&options.every(x=>x.a.target===first.target&&p.hand?.[x.a.cardIndex]?.kind==='energy'&&!p.hand[x.a.cardIndex].isSpecial&&p.hand[x.a.cardIndex].energyType===energy.energyType))return result(first,'equivalent_basic_energy');
  // When public destinations are not equivalent, do not substitute an
  // arbitrary target. In the unapproved trial, let the existing common
  // ranker order only basic-energy actions that reduce typed cost. The
  // chosen hand must still pass held-out branch validation before adoption.
  const progress=options.filter(x=>{
   const e=p.hand?.[x.a.cardIndex];
   return e?.kind==='energy'&&!e.isSpecial&&describeMove(o,{...x.a,type:'noop'},null,E)[4]>describeMove(o,x.a,null,E)[4];
  }).map(x=>x.a);
  if(progress.length&&performance.now()<budgetEnd){
   const ranked=E.chooseStrategicCandidate({observation:o,legalActions:progress},false);
   if(progress.includes(ranked))return result(ranked,'ranked_typed_energy_destination');
  }

 }
 return result(base,options.length?'ambiguous_destination':'no_legal_destination');
}
export function proChoice(input,base,receipt,model,engine=globalThis.Pokeca,trace={},deadline=Infinity){
 const {observation:o,legalActions:menu}=input;
 const stop=reason=>{trace.reason=reason;return base;};
 const expired=()=>performance.now()>=deadline;
 trace.candidates=0;
 if(!model)return stop('not_loaded');
 if(model.schema===7&&model.fallback){const oldTrace={};const old=proChoice(input,base,receipt,model.fallback,engine,oldTrace,deadline);const targetTrace={};const next=proChoice(input,old,receipt,{...model,fallback:null},engine,targetTrace,deadline);Object.assign(trace,next!==old?targetTrace:oldTrace);return next;}
 if(expired()||receipt?.interruptedBy||receipt?.fallbackReason)return stop('interrupted_or_timeout');
 if(!menu.includes(base)||!safeObservation(o,o?.turnPlayer))return stop('unsafe');
 if(receipt?.privateEvaluated)return stop('private_evaluation');
 if(['public_terminal_win','public_next_turn_loss_avoidance','safe_legal_action'].includes(receipt?.reason)||
    ['complete_attack','enable_retreat','activate_ability'].includes(receipt?.strategy?.attachment?.reason))return stop('protected');
 if(!changeable(base)||menu.length>128)return stop('no_match');
 const me=o.players.find(p=>p.id===o.turnPlayer),opp=o.players.find(p=>p.id!==o.turnPlayer);
 if(!(me.deckCount>5))return stop('deck_risk');
 let proposal=base;
 if(model.schema===7)proposal=targetFeatureChoice(input,base,model,engine,trace);
 else if(model.schema===6)proposal=pairedFeatureChoice(input,base,receipt,model,engine,trace);
 else if(model.schema===5)proposal=featureChoice(input,base,receipt,model,engine,trace);
 else if(model.schema===4){
  const {race,space}=proBoard(me.prizes,opp.prizes,me.bench.length);
  const options=menu.filter(a=>model.rules.some(r=>r.from===base.type&&r.race===race&&r.space===space&&r.to===a.type));
  trace.candidates=options.length;
  if(options.length===1)proposal=options[0];
 }
 if(proposal===base)return stop(trace.candidates?'ambiguous':'no_match');
 if(receipt?.reason==='free_acceleration_before_closing'&&['attack_turn','end_turn'].includes(proposal.type))return stop('preserve_free_acceleration');
 if(!engine?.chooseStrategicCandidate){
  // Legacy standalone feature analysis has no engine. Keep its conservative scope.
  if(engine||me.prizes<=2||opp.prizes<=2||base.type==='use_ability'||menu.some(a=>a.type==='attack_turn'))return stop('unavailable');
 }else{
  if(expired())return stop('timeout');
  const guard=strategicLearningGuard(input,base,proposal,receipt,engine);
  if(!guard.allow){
   // A future evolution may already have its energy while the current
   // active still needs this basic energy to attack. Check printed costs
   // on the actual board and require the same plan and energy card.
   const held=me.active?.energyCards||[],card=me.hand?.[proposal.cardIndex];
   const completes=guard.reason==='typed_route_progress_unproven'&&
    base.type==='attach_energy'&&proposal.type==='attach_energy'&&
    base.cardIndex===proposal.cardIndex&&base.target!=='active'&&proposal.target==='active'&&
    guard.from?.role===guard.to?.role&&guard.to?.route?.evolutionSteps>0&&
    printRoutes(me.active,engine).some(h=>publicCostGap(h.cost,held)?.total===1&&
     publicCostGap(h.cost,[...held,card])?.total===0);
   if(!completes)return stop('unsafe');
  }
  // Require agreement in both menu orders so first-action ties cannot displace a move.
  // Target-only models have already passed independent measured quality at approval.
  // The same effect/card/other costs and public targets must match exactly.
  // Avoid asking the old target ranker to veto its own verified error.
  if(model.schema===7){
    if(!sameTargetAction(o,base,proposal,engine)||!engine.publicTerminalSafety)return stop('unsafe');
    if(proposal.type==='attach_energy'){const e=me.hand?.[proposal.cardIndex],intent=publicLearningIntent(input,proposal,receipt,engine);if(!knownBasic(e)||intent?.route?.progress!==1)return stop('unsafe');}
    const safety=engine.publicTerminalSafety(o,o.turnPlayer,menu,{expired});
    if(expired()||!safety||safety.win||!safety.actions?.includes(proposal))return stop('unsafe');
  }
  for(const legalActions of model.schema===7?[]:[[base,proposal],[proposal,base]]){
   if(expired())return stop('timeout');
   const best=engine.chooseStrategicCandidate({...input,legalActions},false,expired);
   if(expired())return stop('timeout');
   if(best!==proposal)return stop('baseline_or_equal');
  }
 }
 trace.reason='applied';
 return proposal;
}
export async function proCompatibility(engine,worker){
 if(!validSha(engine)||!validSha(worker))return null;
 const engineVersion=await sha('pro-cycle-v1:'+engine+':'+worker);
 return {regulation:'H/I/J',engineVersion,basePolicy:await sha('pro:'+engineVersion),teacher:true};
}

// Use the selected action's receipt only. Never copy the Worker envelope.
const publicGoals={
 public_next_turn_loss_avoidance:'avoid_next_loss',public_terminal_win:'close_win',
 public_control_route:'disrupt',public_item_lock_preservation:'maintain_item_lock',
 public_counter_before_attack:'prepare_attack',public_counter_engine:'prepare_attack',
 expiring_evolution_acceleration:'develop_evolution',draw_before_evolution:'draw_before_evolution',
 free_acceleration_before_closing:'develop_energy_route',typed_main_attack_development:'develop_attack',free_stadium_development:'develop_board',
 public_mid_retreat:'compare_retreat_exchange',protection_role_retreat:'enable_retreat',
 early_recon_before_attachment:'prepare_energy',free_information_before_spending:'gather_information',
 free_recon_before_closing:'gather_information',validated_experience:'validated_experience'
};
function selectedEffect(input,a,engine,s){
 if(!s||!engine)return null;
 const own=input.observation.players.find(p=>p.id==='ai');
 const card=own.hand?.find(c=>c.id===a.cardId);
 if(a.type==='bench_basic'&&card){
  const species=card.species||card.name;
  if(species&&species===s.plan?.backup?.species)return 'develop_backup';
  if(species&&species===s.plan?.primary?.species)return 'develop_attack';
 }
 const source=a.type==='attack_turn'?own.active:a.type==='use_ability'?
  [own.active,...own.bench].find(c=>c?.id===a.sourceInstanceId):card;
 if(!source)return null;
 const record=engine.getReferenceEffectRecord(source);
 const plan=a.type==='attack_turn'?record?.attacks?.[a.attackIndex]?.plan:a.type==='use_ability'?
  record?.abilities?.find(x=>x.effectId===a.abilityId)?.plan:record?.mainPlan;
 if(/LOCK|DISRUPT|DENY/u.test(plan?.mechanic||''))return 'disrupt';
 const commands=plan?.commands||[];
 if(commands.includes('ATTACH_ENERGY'))return 'develop_energy_route';
 if(commands.includes('SEARCH_DECK'))return 'search_resources';
 if(commands.includes('DRAW'))return 'draw_resources';
 return null;
}
export function proLearningReason(input,action,receipt,engine=globalThis.Pokeca){
 const s=receipt.strategy?.action===action.type?receipt.strategy:null;
 const branch=receipt.reason||s?.reason;
 const reason=Object.hasOwn(publicGoals,branch)?publicGoals[branch]:
  branch?.startsWith('private_')?'teacher_choice':
  s?.attachment?.reason||(
   s&&action.type==='evolve'?'develop_evolution_route':
   selectedEffect(input,action,engine,s)||
   s?.purpose||(input.legalActions.length===1?'only_legal_action':'unknown'));
 // Only an actual override can name the displaced action. Keep the
 // decision-time basis separate from the subsequent rollout verdict.
 const basis=branch==='teacher_tree'&&receipt.search?.escape?'avoid_reply':
  branch==='public_terminal_win'?'win_now':branch==='public_next_turn_loss_avoidance'?'avoid_reply':
  branch==='validated_experience'?'approved_order':input.legalActions.length===1?'forced':
  branch==='public_strategy'?'public_rank':Object.hasOwn(publicGoals,branch)?'override':'unknown';
 const a=s?.attachment;
 const gap=a&&Number.isInteger(a.missingBefore)&&Number.isInteger(a.missingAfter)?
  [a.missingBefore,a.missingAfter]:null;
 return {phase:s?.phase,plan:s?.plan,line:s?.line,reason,basis,gap,
  displaced:basis==='unknown'?null:receipt.displaced??null,
  // Full-information usage of this decision, for the record's ids block:
  // 0 = not evaluated, 1 = evaluated but the move stood, 2 = the private
  // evaluation displaced the public incumbent.
  priv:receipt.privateEvaluated?(receipt.displaced?2:1):0};
}
