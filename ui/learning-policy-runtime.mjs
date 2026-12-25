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
 return (compatibility.teacher===true?validProModel:validModel)(model,compatibility)?Object.freeze({model,policyVersion:manifest.policyVersion,evidenceSha:manifest.evidenceSha}):null;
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
export function validProModel(m,c){
 return exactKeys(m,['schema','regulation','engineVersion','basePolicy','rules','approved'])&&m.schema===4&&m.approved===false&&
  validSha(m.engineVersion)&&validSha(m.basePolicy)&&m.regulation===c.regulation&&m.engineVersion===c.engineVersion&&m.basePolicy===c.basePolicy&&
  Array.isArray(m.rules)&&m.rules.length>0&&m.rules.length<=16&&m.rules.every(r=>
   exactKeys(r,['race','space','from','to'])&&['ahead','behind','even'].includes(r.race)&&['open','crowded'].includes(r.space)&&
   prep.has(r.from)&&prep.has(r.to)&&r.from!==r.to);
}
export function proBoard(own,other,bench){
 return {race:own===other?'even':own<other?'ahead':'behind',space:bench<3?'open':'crowded'};
}
export function proChoice(input,base,receipt,model){
 const {observation:o,legalActions:menu}=input;
 if(model?.schema!==4||!prep.has(base?.type)||!menu.includes(base)||!safeObservation(o,o.turnPlayer)||
    receipt?.privateEvaluated||receipt?.interruptedBy||receipt?.fallbackReason||
    ['public_terminal_win','public_next_turn_loss_avoidance','safe_legal_action'].includes(receipt?.reason))return base;
 const me=o.players.find(p=>p.id===o.turnPlayer),opp=o.players.find(p=>p.id!==o.turnPlayer);
 if(me.prizes<=2||opp.prizes<=2||!(me.deckCount>5)||menu.some(a=>a.type==='attack_turn'))return base;
 const {race,space}=proBoard(me.prizes,opp.prizes,me.bench.length);
 // Preserve entry abilities, attack completion and unambiguous costs.
 if(base.type==='use_ability'||['complete_attack','enable_retreat','activate_ability'].includes(receipt?.strategy?.attachment?.reason))return base;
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
