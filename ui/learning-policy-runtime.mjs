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
export function createApprovedRuntime({compatibility,loadManifest,idle,gate,loadLocalReviews}){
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
    if(response?.status===204&&!available&&compatibility.teacher===true&&typeof loadLocalReviews==='function'){
     const model=qualifyDevicePurpose(await loadLocalReviews(compatibility.engineVersion),compatibility);
     if(!idle())return {status:'paused'};
     if(model){const modelJSON=JSON.stringify(model),policyVersion=await sha(modelJSON);if(!idle())return {status:'paused'};available={model,modelJSON,policyVersion,local:true};}
    }
    return {status:available?(available.local?'device_approved':'approved'):'base',policyVersion:available?.policyVersion??compatibility.basePolicy};
   }catch{if(idle())available=null;return {status:'base'};}finally{refreshing=false;}
  },
  clearAvailable(){available=null;},
  begin(session){if(!session||session===match)return false;match=session;pinned=refreshing?null:available;return true;},
  checkpoint(session){
   if(match!==session)return null;
   const {engineVersion,regulation,basePolicy}=compatibility;
   return {engineVersion,version:pinned?.policyVersion??basePolicy,manifest:pinned&&!pinned.local?{
    approved:true,regulation,engineVersion,modelJSON:pinned.modelJSON,
    policyVersion:pinned.policyVersion,evidenceSha:pinned.evidenceSha}:null,...(pinned?.local?{deviceModel:pinned.model}: {})};
  },
  async restore(session,pin){
   if(!session||pin?.engineVersion!==compatibility.engineVersion)return false;
   let saved=pin.manifest===null?null:await verifyApprovedProfile(pin.manifest,compatibility);
   if(pin.deviceModel){
    if(pin.manifest!==null||compatibility.teacher!==true||!validDevicePurpose(pin.deviceModel,compatibility))return false;
    const modelJSON=JSON.stringify(pin.deviceModel),policyVersion=await sha(modelJSON);
    saved={model:pin.deviceModel,modelJSON,policyVersion,local:true};
   }
   if((pin.manifest!==null&&!saved)||pin.version!==(saved?.policyVersion??compatibility.basePolicy))return false;
   match=session;pinned=saved;return true;
  },
  finish(session){if(session===match){pinned=null;match=null;}},
  choose(session,input,base,receipt){
   if(session!==match||!pinned)return base;
   if(compatibility.teacher===true)return proChoice(input,base,receipt,pinned.model);
   return candidateChoice(input,base,receipt,pinned.model,gate,compatibility);
  },
  hasDevicePolicy(session){return session===match&&pinned?.local===true;},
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
const changeable=a=>prep.has(a?.type);
function featureChoice(input,base,receipt,model,engine){
 const o=input.observation,menu=input.legalActions;
 if(!changeable(base)||menu.length>128)return base;
 const profile=a=>describeMove(o,a,receipt?.strategy?.plan,engine);
 const source=profile(base);
 const applicable=model.rules.filter(r=>source[r.axis]===r.from&&source[r.context]===r.when);
 if(!applicable.length)return base;
 let best=base,max=0,ties=[];
 const deadline=performance.now()+60;
 for(const a of menu){
  if(performance.now()>=deadline)return base;
  if(a===base||!changeable(a))continue;
  const v=profile(a);
  // A role, attack-cost, or destination vote only ranks choices within the
  // same operation. Changing the operation itself requires direct evidence
  // for that from->to operation, not a coincidental similar feature.
  if(a.type!==base.type&&!applicable.some(r=>r.axis===0&&v[0]===r.to))continue;
  let score=0;
  for(const r of applicable)if(v[r.axis]===r.to)score+=r.weight;
  if(score<=0)continue;
  // The DB profile is only a preference. Use the same strategic route
  // protection as device learning before ranking competing destinations.
  // Earlier schema-5 profiles were blind to the main line's typed route.
  if(o.players.find(p=>p.id===o.turnPlayer)?.strategyDeckProfile&&
    !strategicLearningGuard(input,base,a,receipt,engine).allow)continue;
  if(score>max){best=a;max=score;ties=[a];}
  else if(score===max)ties.push(a);
 }
 if(performance.now()>=deadline)return base;
 if(ties.length<=1)return best;
 // Explicit operation evidence says which kind of action to prefer;
 // the existing common strategic ranker can resolve a small destination
 // tie within that operation. A generic feature tie alone still abstains.
 if(ties.length<=8&&ties.every(a=>a.type===ties[0].type&&a.type!==base.type)&&
   applicable.some(r=>r.axis===0&&profile(ties[0])[0]===r.to)&&typeof engine?.chooseStrategicCandidate==='function'){
  const pick=engine.chooseStrategicCandidate({...input,legalActions:ties},false);
  if(ties.includes(pick)&&performance.now()<deadline)return pick;
 }
 return base;
}
export function validProModel(m,c){
 return exactKeys(m,['schema','regulation','engineVersion','basePolicy','rules','approved'])&&[4,5,6].includes(m.schema)&&m.approved===false&&
  validSha(m.engineVersion)&&validSha(m.basePolicy)&&m.regulation===c.regulation&&m.engineVersion===c.engineVersion&&m.basePolicy===c.basePolicy&&
  Array.isArray(m.rules)&&m.rules.length>0&&m.rules.length<=16&&m.rules.every(r=>m.schema===6?boundedRule(r):m.schema===5?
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
// Data-only purpose descriptions used by local research and proof-checked
// shared schema-6 profiles. No IDs, names, hidden selections, raw roots or match identifiers.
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
export const STRATEGIC_LEARNING_VERSION='public-plan-v6';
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
 // The future main route and the current stage's immediate usable
 // attack are distinct. A primary pre-evolution may already fund the
 // ultimate attack yet still require one more Energy to attack right now.
 const immediateAttack=action.type==='attach_energy'&&target===p.active&&o.turnNumber>1&&knownBasic(energy)&&
  printRoutes(target,E).some(h=>h.kind==='fixed'&&h.damage>0&&publicCostGap(h.cost,current)?.total===1&&publicCostGap(h.cost,paid)?.total===0);
 const best=rows[0]??null,remain=Math.max(1,(enemy.active?.hp||0)-(enemy.active?.damage||0));
 const threats=publicReply(enemy,E),hp=Math.max(0,(mon.hp||0)-(target?.damage||0));
 const projectedPosition=target===p.active?'active':'bench';
 const foes=[enemy.active,...enemy.bench].filter(Boolean);
 const explicitTargets=action.type==='attack_turn'&&Array.isArray(action.targetIds)?action.targetIds:null;
 const scope=explicitTargets?.length?foes.filter(c=>explicitTargets.includes(cardId(c))):best?.plan?.mechanic==='ANY_DAMAGE'?foes:[enemy.active].filter(Boolean);
 const prize=best?{activeHits:Math.ceil(remain/best.damage),potential:Math.max(0,...scope.filter(c=>best.damage>=(c.hp||0)-(c.damage||0)).map(c=>c.prizeCount??1)),
  ready:best.after?.total===0&&evolutionSteps===0,estimate:best.kind}:null;
 return {role,position:projectedPosition,immediateAttack,route:best?{damage:best.damage,gap:best.after?.total??null,typedGap:best.after?.typed??null,evolutionSteps,
  progress:best.before&&best.after?best.before.total-best.after.total:null,typedProgress:best.before&&best.after?best.before.typed-best.after.typed:null}:null,
  prize,reply:{remainingHP:hp,promotedExposed:threats.damage>=hp,benchPressure:threats.benchPressure,unknown:threats.unknown,
   prizeAtRisk:(threats.damage>=hp)?(mon.prizeCount??1):0}};
}
export function strategicLearningGuard(input,base,alternative,receipt,E=globalThis.Pokeca){
 const result=(allow,reason,from=null,to=null)=>({allow,reason,from,to});
 if(base===alternative)return result(true,'unchanged');
 // A direct deck-to-bench effect establishes board resources without
 // consuming the hand's Basic or unnecessarily filling a slot first.
 // Protect that order from feature votes which only favour a low-cost
 // Pokémon. A hand-entry trigger is a distinct purpose, so do not veto
 // it merely because both actions would add a Pokémon to the bench.
 if(alternative?.type==='bench_basic'&&['play_item','play_supporter','play_stadium','use_ability'].includes(base?.type)){
  const o=input.observation,p=o?.players?.find(p=>p.id===o.turnPlayer);
  const source=base.type==='use_ability'?[p?.active,...(p?.bench||[])].find(c=>cardId(c)===base.sourceInstanceId):
   p?.hand?.find(c=>cardId(c)===base.cardId)??p?.hand?.[base.cardIndex];
  const entering=p?.hand?.find(c=>cardId(c)===alternative.cardId);
  let src,entry;try{src=E?.getReferenceEffectRecord?.(source);entry=E?.getReferenceEffectRecord?.(entering);}catch{}
  const plan=base.type==='use_ability'?src?.abilities?.find(a=>a.effectId===base.abilityId)?.plan:src?.mainPlan;
  const commands=plan?.commands||[];
  const immediate=(entry?.abilities??entering?.abilities??[]).some(a=>String(a.text||'').replace(/\s+/g,'').includes('このカードを手札からベンチに出したとき')||
   a.plan?.origin==='entry'||a.plan?.fromHand===true||a.plan?.trigger==='PLAY_FROM_HAND'||/^ABILITY_ENTRY|_ENTRY$/.test(a.plan?.mechanic||''));
  if(commands.includes('SEARCH_DECK')&&commands.includes('BENCH_FROM_ZONE')&&!immediate)
   return result(false,'deck_bench_search_order');
 }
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
  // Redirecting from the bench to an equally important active line can
  // unlock an immediate damaging attack even when its future typed route
  // is already funded. Keep all role/prize/reply guards below. This is a
  // public cost estimate only; exact replay still decides improvements.
  const opensCurrentAttack=!same&&a.position==='bench'&&b.position==='active'&&roleRank[b.role]>=2&&roleRank[b.role]>=roleRank[a.role]&&
   b.route?.typedGap===0&&b.immediateAttack===true;
  if(!b.route||b.route.progress!==1&&!opensCurrentAttack)return stop('typed_route_progress_unproven');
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
 const budgetEnd=performance.now()+(['device-purpose-v1',6].includes(model?.schema)?60:1000);
 const result=(after,reason)=>{
  if(after!==base){if(performance.now()>=budgetEnd)return {after:base,reason:'learning_budget'};const guard=strategicLearningGuard(input,base,after,receipt,E);if(!guard.allow)return {after:base,reason:guard.reason,strategic:guard,blockedProposal:after};return {after,reason,strategic:guard};}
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
export function proChoice(input,base,receipt,model,engine=globalThis.Pokeca){
 // Only schema 6 is a server purpose policy. Local research/device models
 // remain deliberately excluded from validProModel/DB registration.
 if(model?.schema==='local-purpose-v1'||model?.schema==='device-purpose-v1'||model?.schema===6)return screenLocalExperience(input,base,receipt,model,engine).after;
 const {observation:o,legalActions:menu}=input;
 if(!model||!(model.schema===5?changeable(base):model.schema===4&&prep.has(base?.type))||!menu.includes(base)||!safeObservation(o,o.turnPlayer)||
    receipt?.privateEvaluated||receipt?.interruptedBy||receipt?.fallbackReason||
    ['public_terminal_win','public_next_turn_loss_avoidance','safe_legal_action'].includes(receipt?.reason))return base;
 const me=o.players.find(p=>p.id===o.turnPlayer),opp=o.players.find(p=>p.id!==o.turnPlayer);
 if(me.prizes<=2||opp.prizes<=2||!(me.deckCount>5)||menu.some(a=>a.type==='attack_turn'))return base;
 const {race,space}=proBoard(me.prizes,opp.prizes,me.bench.length);
 // Preserve entry abilities, attack completion and unambiguous costs.
 if(base.type==='use_ability'||['complete_attack','enable_retreat','activate_ability'].includes(receipt?.strategy?.attachment?.reason))return base;
 if(model.schema===5)return featureChoice(input,base,receipt,model,engine);
 for(const r of model.rules){
  if(r.from!==base.type||r.race!==race||r.space!==space)continue;
  const alternatives=menu.filter(a=>a.type===r.to);
  if(alternatives.length===1&&(!me.strategyDeckProfile||
    strategicLearningGuard(input,base,alternatives[0],receipt,engine).allow))return alternatives[0];
 }
 return base;
}
// A device may reuse a rule only after the same frozen rule corrected actual
// Pro choices on two distinct, non-training deck fingerprints. No D1 writes,
// no synthetic victory labels, no attempt to convert local evidence to shared
// server approval. A pinned profile is immutable for the duration of a match.
export const purposeRuleKey=r=>JSON.stringify([r.from,r.to,r.context,r.generalize??null]);
const boundedRule=r=>validPurposePair(r)&&exactKeys(r,['from','to','context',...(r.generalize?['generalize']:[])])&&
 (!r.generalize||['energy_deficit','typed_main_route'].includes(r.generalize)&&r.from[0]==='attach_energy'&&r.to[0]==='attach_energy')&&
 (r.generalize==='typed_main_route'||!samePurpose(r.from,r.to));
export function validDevicePurpose(m,c){
 return exactKeys(m,['schema','engineVersion','strategyVersion','rules','proof'])&&m.schema==='device-purpose-v1'&&
 m.engineVersion===c.engineVersion&&m.strategyVersion===STRATEGIC_LEARNING_VERSION&&Array.isArray(m.rules)&&m.rules.length===1&&boundedRule(m.rules[0])&&
 exactKeys(m.proof,['matches','decks','changed','fullGood','relativeGood'])&&Number.isInteger(m.proof.matches)&&m.proof.matches>=2&&
 Number.isInteger(m.proof.decks)&&m.proof.decks>=2&&m.proof.matches>=m.proof.decks&&Number.isInteger(m.proof.changed)&&m.proof.changed>=m.proof.matches&&[m.proof.fullGood,m.proof.relativeGood].every(n=>Number.isInteger(n)&&n>=0)&&m.proof.fullGood+m.proof.relativeGood===m.proof.changed;
}
export function qualifyDevicePurpose(reports,c){
 const groups=new Map();
 for(const r of reports??[]){
  if(r?.aiReviewVersion!==1||!r.complete||r.missing||r.engineVersion!==c.engineVersion||
     r.strategyVersion!==STRATEGIC_LEARNING_VERSION||!validSha(r.deckKey)||!validSha(r.matchId))continue;
  const t=r.purposeValidation;
  if(!t||!boundedRule(t.rule)||!Array.isArray(t.trainingDecks)||!t.trainingDecks.length||t.trainingDecks.some(x=>!validSha(x))||
     t.trainingDecks.includes(r.deckKey))continue;
  const key=purposeRuleKey(t.rule),v=groups.get(key)??{rule:t.rule,matches:new Set(),decks:new Set(),changed:0,fullGood:0,relativeGood:0,unsafe:false,trainingDecks:new Set()};
  groups.set(key,v);for(const d of t.trainingDecks)v.trainingDecks.add(d);
  if(!t.complete||t.unmatched!==0||t.unknown!==0||t.regressed!==0||t.equal!==0||t.illegal!==0||![t.changed,t.fullGood,t.relativeGood,t.improved].every(n=>Number.isInteger(n)&&n>=0)||t.changed!==t.fullGood+t.relativeGood||t.changed!==t.improved){v.unsafe=true;continue;}
  if(t.changed>0&&!v.matches.has(r.matchId)){v.matches.add(r.matchId);v.decks.add(r.deckKey);v.changed+=t.changed;v.fullGood+=t.fullGood;v.relativeGood+=t.relativeGood;}
 }
 // Do not count a deck used to build this rule as independent evidence.
 const eligible=[...groups.values()].filter(v=>!v.unsafe&&v.matches.size>=2&&v.decks.size>=2&&[...v.decks].every(d=>!v.trainingDecks.has(d)));
 eligible.sort((a,b)=>b.changed-a.changed||purposeRuleKey(a.rule).localeCompare(purposeRuleKey(b.rule)));
 const v=eligible[0];if(!v)return null;
 const model={schema:'device-purpose-v1',engineVersion:c.engineVersion,strategyVersion:STRATEGIC_LEARNING_VERSION,rules:[v.rule],proof:{matches:v.matches.size,decks:v.decks.size,changed:v.changed,fullGood:v.fullGood,relativeGood:v.relativeGood}};
 return validDevicePurpose(model,c)?model:null;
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
 typed_main_attack_development:'develop_attack',free_stadium_development:'develop_board',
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
