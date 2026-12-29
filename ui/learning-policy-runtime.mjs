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
  choose(session,input,base,receipt){
   if(session!==match||!pinned)return base;
   if(compatibility.teacher===true)return proChoice(input,base,receipt,pinned.model);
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
const changeable=a=>prep.has(a?.type);
function featureChoice(input,base,receipt,model,engine){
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
  if(score>max){best=a;max=score;tie=false;}
  else if(score===max)tie=true;
 }
 return tie?base:best;
}
export function validProModel(m,c){
 return exactKeys(m,['schema','regulation','engineVersion','basePolicy','rules','approved'])&&[4,5].includes(m.schema)&&m.approved===false&&
  validSha(m.engineVersion)&&validSha(m.basePolicy)&&m.regulation===c.regulation&&m.engineVersion===c.engineVersion&&m.basePolicy===c.basePolicy&&
  Array.isArray(m.rules)&&m.rules.length>0&&m.rules.length<=16&&m.rules.every(r=>m.schema===5?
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
export function proChoice(input,base,receipt,model,engine=globalThis.Pokeca){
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
  if(alternatives.length===1)return alternatives[0];
 }
 return base;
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
