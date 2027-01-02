import {continuations} from './pro-continuation.mjs';
// Automatic private-group recording; data-only learning; no external endpoints.
import {feature as attachFeature,safeObservation,describeMove} from './learning-policy-runtime.mjs';
import {onlineLearningId} from './learning-online.mjs';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safe=k=>!['__proto__','constructor','prototype'].includes(String(k));
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function diff(a,b,path=[],out=[]){
 if(same(a,b))return out;
 // History is append-only in the common path. Do not repeat the whole log.
 if(Array.isArray(a)&&Array.isArray(b)&&b.length>a.length&&a.every((x,i)=>same(x,b[i]))){out.push(['a',path,b.slice(a.length)]);return out;}
 if(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&(!Array.isArray(a)||a.length===b.length)){
  for(const k of Object.keys(a))if(!own(b,k)){if(!safe(k))throw Error('unsafe key');out.push(['-', [...path,k]]);}
  for(const k of Object.keys(b)){if(!safe(k))throw Error('unsafe key');if(!own(a,k))out.push(['+', [...path,k],b[k]]);else diff(a[k],b[k],[...path,k],out);}
 }else out.push(['+',path,b]);
 return out;
}
function apply(base,ops){
 let v=clone(base);
 for(const [op,path,value] of ops){
  if(!Array.isArray(path)||!path.every(safe)||!['+','-','a'].includes(op))throw Error('invalid delta');
  if(!path.length){if(op==='a'&&Array.isArray(v)&&Array.isArray(value)){v.push(...clone(value));continue;}if(op!=='+'||value===undefined)throw Error('invalid root');v=clone(value);continue;}
  let parent=v;for(const k of path.slice(0,-1)){if(!parent||!own(parent,k))throw Error('missing path');parent=parent[k];}
  const k=path.at(-1);
  if(op==='a'){if(!own(parent,k)||!Array.isArray(parent[k])||!Array.isArray(value))throw Error('invalid append');parent[k].push(...clone(value));}
  else if(op==='-'){if(!own(parent,k)||Array.isArray(parent))throw Error('invalid remove');delete parent[k];}
  else parent[k]=clone(value);
 }
 return v;
}
function pack(record,offset=0,last=new Map()){
 if(record.schema!==1||!record.regulation||!record.engineVersion||!record.aiVersion||!Array.isArray(record.decisions)||!record.finished)throw Error('missing metadata');
 const {decisions,...header}=record;
 return {codec:1,header,steps:decisions.slice(offset).map(({observation,...rest})=>{
  const actor=rest.actor;if(!['you','ai'].includes(actor))throw Error('invalid actor');
  const previous=last.get(actor),delta=previous?diff(previous,observation):null;
  last.set(actor,clone(observation));
  // Keep full snapshots if a delta would be larger; each actor owns its chain.
  return {...rest,...(previous&&JSON.stringify(delta).length<JSON.stringify(observation).length?{delta}:{full:observation})};
 })};
}
function unpack(o){
 if(o.codec!==1)throw Error('unsupported codec');
 const last=new Map();
 return {...o.header,decisions:o.steps.map(({full,delta,...rest})=>{
  if(full===undefined&&!last.has(rest.actor))throw Error('missing checkpoint');
  const observation=full!==undefined?clone(full):apply(last.get(rest.actor),delta);
  last.set(rest.actor,observation);return {...rest,observation};
 })};
}


const CAP=40_000_000,PENDING_CAP=8_000_000,MAX_RAW=32_000_000,MAX_RECORD=4_000_000;
const enc=new TextEncoder();
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const kinds=new Set(['attach_energy','attach_tool','attack_turn','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw']);
const phases=new Set(['setup','exchange','closeout']);
const reasons=new Set(['search_resources','draw_resources','avoid_next_loss','close_win','disrupt','prepare_attack','draw_before_evolution','develop_board','prepare_energy','gather_information','develop_backup','develop_or_restore','attack_and_develop','only_legal_action','teacher_choice','activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect','maintain_item_lock','compare_retreat_exchange','develop_energy_route','develop_evolution_route','evaluate_public_plan','validated_experience','verified_experience','private_disrupt','private_gust','private_keep_hand','private_draw_evolution','private_prize_choice']);
const kind=a=>kinds.has(a?.type)?a.type:'other';
const int=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
function projectAfter(state){return {players:state.players.map(p=>({id:p.id,prizes:p.prizes??p.prizeCount,bench:p.bench?.length||0}))};}
export async function readProArchive(blob){
 const stream=blob.stream().pipeThrough(new DecompressionStream('gzip'));
 const record=unpack(await new Response(stream).json());
 if(!record.finished||!record.aiVersion.startsWith('pro:'))throw Error('not a finished Pro archive');
 return record;
}
const bases=new Set(['avoid_reply','win_now','approved_order','forced','public_rank','override','unknown']);
// Re-run the public ranker, then remove the winning move and disable
// tactical lookahead separately. Never present a failed replay as a motive.
function rankEvidence(d,engine,order){
 if(!engine?.chooseStrategicCandidate||d.reason?.basis!=='public_rank'||d.legal.length<2||
    !safeObservation(d.observation,d.actor))return null;
 try{
  const input={observation:clone(d.observation),legalActions:clone(d.legal)};
  const rank=(q,tactical)=>engine.chooseStrategicCandidate(q,tactical);
  const top=rank(input,true);
  if(!same(top,d.selected))return null;
  const rest=input.legalActions.filter(a=>!same(top,a));
  if(!rest.length)return null;
  const second=rank({...input,legalActions:rest},true),simple=rank(input,false);
  if(!rest.includes(second)||!input.legalActions.includes(simple))return null;
  order.second=second;
  return [kind(second),kind(simple),Number(!same(top,simple))];
 }catch{return null;}
}
function priority(d,legalTypes,engine,order){
 const r=d.reason;
 if(!bases.has(r?.basis))return null;
 const gap=r.gap?.length===2&&r.gap.every(n=>int(n,60))?r.gap:null;
 return [r.basis,legalTypes.includes(r.displaced)?r.displaced:null,gap,rankEvidence(d,engine,order)];
}
// Only completed, canonical research steps are used. Never serialize a raw
// action, instance ID, observation, free-text label or private-zone snapshot.
const humanKinds=new Set([...kinds,'attack','effect_attack','promote','switch_active','concede','play_active_basic','switch','force_switch']);
const humanEffects=new Set(['DAMAGE','HEAL','PLACE_DAMAGE_COUNTERS','MOVE_DAMAGE_COUNTERS','ATTACH_ENERGY','attach_energy','MOVE_ENERGY','SWITCH','FORCE_SWITCH','knockout','attach_tool','evolve','PREVENT_DAMAGE']);
const printId=c=>{const n=Number(c?.evolutionCards?.at(-1)?.validationReference?.officialCardId??c?.validationReference?.officialCardId??c?.officialCardId);return int(n,9999999)&&n>0?n:0;};
const cardId=c=>c?.id??c?.cardId;
function publicIndex(state){
 const cards=new Map(),field=new Map();
 const add=c=>{if(!c||!cardId(c))return;cards.set(cardId(c),c);for(const k of ['energyCards','tools','evolutionCards'])for(const child of c[k]||[])add(child);};
 for(const [side,id] of ['you','ai'].entries()){
  const p=state.players?.find(p=>p.id===id);if(!p)continue;
  for(const c of p.discard||[])add(c);
  for(const [pos,c] of [p.active,...(p.bench||[])].entries())if(c&&pos<=8){add(c);field.set(cardId(c),[side,pos,printId(c)]);}
 }
 add(state.stadium?.card??state.stadium);add(state.referenceStadiumPair);
 return {cards,field};
}
export function extractHumanPublic(log){
 if(!Array.isArray(log?.steps))return null;
 const actions=[];let totalActions=0;
 for(const step of log.steps){
  if(step.playerId!=='you'||step.result?.ok!==true||step.legality!=='LEGAL')continue;
  totalActions++;
  if(!int(step.sequence,200000)||!step.sequence||!int(step.turnNumber,500)||!step.beforeState||!step.afterState)continue;
  const a=step.action||{},type=humanKinds.has(a.type)?a.type:'other',before=publicIndex(step.beforeState),after=publicIndex(step.afterState);
  const own=step.beforeState.players?.find(p=>p.id==='you');
  const publicCard=id=>before.cards.get(id)||after.cards.get(id);
  const pos=id=>before.field.get(id)||after.field.get(id)||null;
  const isAttack=['attack','attack_turn','effect_attack'].includes(type);
  const sourceId=a.cardId??a.sourceInstanceId??step.usedCard?.instanceId??(isAttack||type==='retreat'?cardId(own?.active):null);
  // A private hand selection is never exported unless its instance is
  // independently present in a public zone. Evolution uses its public stack.
  const source=type==='use_stadium'?publicCard(sourceId)||step.beforeState.stadium?.card||step.beforeState.stadium:publicCard(sourceId);
  const card=source&&type!=='other'?printId(source):0;
  let move=null;
  if(card&&isAttack){
   const attackEvent=step.events?.find(e=>e.player==='you'&&e.type==='attack'&&!e.details?.privateTo&&!e.details?.redacted);
   const index=(source.attacks||[]).findIndex(x=>(x.effectId??x.id)===attackEvent?.details?.effectId&&attackEvent?.details?.effectId!=null);
   if(int(index,63))move=index;else if(int(a.attackIndex,63))move=a.attackIndex;
  }
  if(card&&type==='use_ability'){
   const index=(source.abilities||[]).findIndex(x=>(x.effectId??x.id)===a.abilityId);
   if(int(index,63))move=index;
  }
  const targets=[],addTarget=id=>{const t=pos(id);if(t&&!targets.some(x=>same(x,t)))targets.push(t);};
  if(type!=='other'){
   for(const id of [a.targetInstanceId,a.benchInstanceId,a.targetId,a.target,...(Array.isArray(a.targetIds)?a.targetIds:[])])addTarget(id);
   if(type==='attach_energy')addTarget(cardId(a.target==='active'?own?.active:own?.bench?.[a.target]));
   // Read only known public positioning selectors, never hidden search arrays.
   for(const k of ['source','target','attachTo','bench','switchTo'])for(const id of Array.isArray(a.selections?.[k])?a.selections[k]:[])addTarget(id);
   if(isAttack)addTarget(cardId(step.beforeState.players?.find(p=>p.id==='ai')?.active));
  }
  const effects=[];let effectCount=0;
  for(const e of step.events||[]){
   const d=e.details||{},kind=d.command||e.type;
   if(e.player!=='you'||!humanEffects.has(kind)||d.privateTo||d.redacted||d.reference===true)continue;
   const from=pos(d.sourceInstanceId),to=pos(d.targetInstanceId??d.activeInstanceId??(kind==='knockout'?d.cardId:null));
   if(!from&&!to)continue;
   const amount=d.prevented?0:d.counterCount??d.amount??0;
   if(!int(amount,9999))continue;
   const energy=kind==='ATTACH_ENERGY'||kind==='attach_energy'||kind==='MOVE_ENERGY'||kind==='attach_tool'?printId(publicCard(d.energyId??d.cardId)):0;
   effectCount++;
   if(effects.length<64)effects.push([kind,from,to,amount,energy]);
  }
  actions.push({seq:step.sequence,turn:step.turnNumber,type,card,move,targets:targets.slice(0,18),effectCount,effects});
 }
 return {totalActions,actions};
}
const bytes=o=>enc.encode(JSON.stringify(o)).length;
// Remove the aligned identity rows at the same instant as their decision.
// Never retain just the opening turns of a long match to meet the cap.
function thinDecision(payload){
 const rows=payload.decisions;if(rows.length<=1)return false;
 const counts=new Map();for(const d of rows)counts.set(d.turn,(counts.get(d.turn)||0)+1);
 const repeated=rows.some(d=>counts.get(d.turn)>1);
 const learned=d=>d.reasonCode==='validated_experience'||d.reasonCode==='verified_experience'||d.priority?.[0]==='approved_order';
 const priority=d=>(learned(d)?30:0)+(d.comparison?.paths?4:0)+(['attack_turn','attach_energy','evolve'].includes(d.chosenType)?3:0)+(d.chosenType==='end_turn'?1:0);
 let pick=-1,best=Infinity;
 for(let i=0;i<rows.length;i++){
  if(repeated&&counts.get(rows[i].turn)<=1)continue;
  if(!repeated&&rows.length>2&&(i===0||i===rows.length-1))continue;
  // Keep at least one choice per turn before losing a whole turn.
  // Spread a hard-cap fallback across the match; prefer keeping real
  // attack/attachment/evolution and measured comparisons.
  const gap=Math.min(i,rows.length-1-i);
  const score=priority(rows[i])*100-counts.get(rows[i].turn)*20+gap/rows.length;
  if(score<best){pick=i;best=score;}
 }
 if(pick<0)pick=rows.length-1;
 rows.splice(pick,1);
 if(payload.ids)for(const k of ['card','target','priv'])payload.ids[k].splice(pick,1);
 return true;
}
// A comparison with no genuinely distinct continuation cannot drive the
// pro verdict. Its source archive still contains every legal action.
// Prefer dropping that optional detail before dropping any actual decision.
function compactComparisons(payload,limit){
 const distinct=p=>Array.isArray(p)&&p.some(pair=>pair&&JSON.stringify(pair[0])!==JSON.stringify(pair[1]));
 for(const d of payload.decisions){
  if(bytes(payload)<=limit)return;
  if(d.comparison&&!distinct(d.comparison.paths))delete d.comparison;
 }
}
function fitHuman(payload,full){
 const human={totalActions:full.totalActions,actions:[]};payload.humanPublic=human;
 const available=full.actions;
 const indices=Array.from({length:Math.min(300,available.length)},(_,i)=>i%2===0?Math.floor(i/2):available.length-1-Math.floor(i/2));
 if(available.length<=300){
  human.actions=available;
  if(bytes(payload)<=32768)return;
  human.actions=[];
 }
 // Budget the actual public action identities, rather than forcing the
 // entire AI record below 16KiB even for a short human record. Preserve both
 // ends of the match. Fill the remaining envelope with effects afterward.
 const chosen=[],identityBudget=payload.decisions.length?16384:26000;
 for(const i of indices){
  human.actions.push({...available[i],effects:[]});
  if(bytes(human)>identityBudget&&human.actions.length>1){human.actions.pop();break;}
  chosen.push(i);
 }
 compactComparisons(payload,32768);
 while(bytes(payload)>32768&&thinDecision(payload)){}
 // In pathological matches the opening blocks alone can take most of
 // the envelope. Keep the same balanced ordering for any identity trim.
 while(bytes(payload)>32768&&human.actions.length>1){human.actions.pop();chosen.pop();}
 for(let j=0;j<human.actions.length;j++){
  const entry=human.actions[j];
  for(const effect of available[chosen[j]].effects){
   entry.effects.push(effect);
   if(bytes(payload)>32768){entry.effects.pop();break;}
  }
 }
 human.actions.sort((a,b)=>a.seq-b.seq);
}
// Full-information record blocks (opening / ids / trace). Policy set by the
// user on 2026-12-28: a learning record is only useful if every card is
// visible in it, so the record keeps the start-of-match picture the AI
// itself saw and computed (both decks, both prize sets, the prebattle
// analysis) plus per-decision card identity and turn-boundary board
// snapshots. Detectors run from records alone; nothing here is guessed or
// reconstructed from names. Decision rows themselves stay sanitized.
const SIDE_IDS=['you','ai'];
const CLASS_CAT={parsed:0,conditional:1,unknown:2};
const CLASS_CODES=new Set(['basic_pattern','composite_pattern','board_condition','unparsed_text','unconnected','unknown_pattern','unknown_composite','unregistered']);
const DAMAGE_KIND={fixed:0,plus:1,minus:2,times:3,none:4,'null-fixed':5};
// Resolve one kept decision to [chosen print, target [side,pos,print]|null,
// full-information flag]. Instance IDs never leave; only print IDs do.
function decisionIds(o,actor,a,reason){
 const priv=[0,1,2].includes(reason?.priv)?reason.priv:0;
 try{
  const own=o.players.find(p=>p.id===actor),opp=o.players.find(p=>p.id!==actor);
  if(!own||!opp||!a||typeof a!=='object')return [0,null,priv];
  const field=new Map(),hand=new Map();
  for(const p of o.players){
   const side=SIDE_IDS.indexOf(p.id);if(side<0)continue;
   const reg=(c,pos)=>{const id=c?.id??c?.cardId;if(id!=null&&!field.has(id))field.set(id,[side,pos,printId(c)]);};
   if(p.active)reg(p.active,0);
   (p.bench||[]).forEach((c,i)=>{if(c)reg(c,i+1);});
  }
  for(const c of own.hand||[]){const id=c?.id??c?.cardId;if(id!=null&&!hand.has(id))hand.set(id,c);}
  const printOf=id=>{const c=hand.get(id);if(c)return printId(c);const f=field.get(id);return f?f[2]:0;};
  let card=0;
  if(Number.isInteger(a.cardIndex)&&own.hand?.[a.cardIndex])card=printId(own.hand[a.cardIndex]);
  else if(a.cardId!=null)card=printOf(a.cardId);
  else if(a.sourceInstanceId!=null)card=printOf(a.sourceInstanceId);
  else if(a.type==='attack_turn'||a.type==='retreat')card=own.active?printId(own.active):0;
  let target=null;
  if(a.type==='attach_energy'){
   if(a.target==='active'&&own.active)target=[SIDE_IDS.indexOf(own.id),0,printId(own.active)];
   else if(Number.isInteger(a.target)&&own.bench?.[a.target])target=[SIDE_IDS.indexOf(own.id),a.target+1,printId(own.bench[a.target])];
  }
  else if(a.type==='attack_turn'){if(opp.active)target=[SIDE_IDS.indexOf(opp.id),0,printId(opp.active)];}
  else if(a.type==='retreat')target=field.get(a.benchInstanceId)||null;
  else if(a.targetInstanceId!=null)target=field.get(a.targetInstanceId)||null;
  else if(Array.isArray(a.selections?.target)&&a.selections.target.length)target=field.get(a.selections.target[0])||null;
  else if(a.targetId!=null)target=field.get(a.targetId)||null;
  return [card,target,priv];
 }catch{return [0,null,priv];}
}
function collectDeck(p){
 const cards=[];
 const add=c=>{if(!c||typeof c!=='object')return;cards.push(c);for(const k of ['energyCards','tools','evolutionCards'])for(const ch of c[k]||[])add(ch);};
 for(const c of p.deck||[])cards.push(c);
 for(const c of p.hand||[])cards.push(c);
 for(const c of p.prizeCards||[])cards.push(c);
 for(const c of p.discard||[])cards.push(c);
 add(p.active);for(const c of p.bench||[])add(c);
 return cards;
}
// The prebattle analysis for one deck, from the engine's own diagnostics
// (previewDeck runs analyzeDeck over the catalog records for exactly these
// prints). Effect classifications arrive name-labelled; they are zipped to
// prints by replaying the analyzer's own row order and verifying every
// label, and dropped entirely if the zip does not line up exactly.
function openingAnalysis(cards,profile,engine){
 if(!engine?.previewDeck||!engine?.getReferenceEffectRecord||!engine?.printedDamageEstimate)return null;
 const groups=new Map();
 for(const c of cards){const id=printId(c);const g=groups.get(id)||{rep:c,count:0};g.count++;groups.set(id,g);}
 const entries=[];
 for(const [id,g] of groups){
  let rec=null;try{rec=engine.getReferenceEffectRecord(g.rep);}catch{rec=null;}
  if(!rec?.deckName||!rec?.category)return null;
  entries.push({name:rec.deckName,category:rec.category,count:g.count,referenceOfficialCardId:String(id)});
 }
 let a=null;try{a=engine.previewDeck(entries);}catch{a=null;}
 if(!a||!Array.isArray(a.effectAnalysis)||!Array.isArray(a.roles)||!Array.isArray(a.routes))return null;
 const axes=[Number(a.primary?.print)||0,Number(a.second?.print)||0];
 const routes=[];
 for(const r of a.routes.slice(0,24)){
  const g=groups.get(Number(r.print));if(!g)continue;
  const mi=(g.rep.attacks||[]).findIndex(x=>x.name===r.move);
  const est=mi>=0?engine.printedDamageEstimate(g.rep.attacks[mi]):null;
  routes.push([Number(r.print),Math.max(0,mi),[...(r.cost||[])].slice(0,5).map(x=>String(x)),int(r.damage,9999)?r.damage:0,est&&Object.hasOwn(DAMAGE_KIND,est.kind)?DAMAGE_KIND[est.kind]:4]);
 }
 let effects=null;
 const sorted=[...groups.entries()].sort((x,y)=>String(x[0]).localeCompare(String(y[0])));
 if(sorted.length===a.roles.length){
  let at=0,ok=true;const out=[];
  for(let i=0;i<sorted.length&&ok;i++){
   const [id,g]=sorted[i],name=g.rep.species||g.rep.name;
   if(a.roles[i].name!==name){ok=false;break;}
   const n=g.rep.kind==='pokemon'?(g.rep.abilities?.length||0)+(g.rep.attacks?.length||0):1;
   let cat=0;const codes=[],labels=[];
   for(let j=0;j<n;j++){
    const e=a.effectAnalysis[at++];
    if(!e||!(e.label===name||String(e.label).startsWith(name+'・'))){ok=false;break;}
    cat=Math.max(cat,CLASS_CAT[e.category]??2);
    if(CLASS_CODES.has(e.code)&&!codes.includes(e.code)&&codes.length<4)codes.push(e.code);
    for(const c of e.commands||[])if(typeof c==='string'&&c.length<=40&&!labels.includes(c)&&labels.length<8)labels.push(c);
   }
   if(ok)out.push([id,cat,codes,labels]);
  }
  if(ok&&at===a.effectAnalysis.length)effects=out;
 }
 const noAttack=Array.isArray(profile?.prebattle?.noAttack)?[...new Set(profile.prebattle.noAttack.map(Number).filter(n=>int(n,9999999)&&n>0))].slice(0,60):[];
 return {axes,noAttack,effects,routes};
}
function buildOpening(log,engine){
 const s0=log?.steps?.[0]?.beforeState;
 if(!s0||!Array.isArray(s0.players))return null;
 const players=SIDE_IDS.map(id=>s0.players.find(p=>p.id===id));
 if(players.some(p=>!p))return null;
 const decks=[],prizes=[],hands=[],analysis=[];
 for(const p of players){
  const cards=collectDeck(p);
  if(cards.length!==60||cards.some(c=>!printId(c)))return null;
  const counts=new Map();
  for(const c of cards)counts.set(printId(c),(counts.get(printId(c))||0)+1);
  decks.push([...counts.entries()].sort((a,b)=>a[0]-b[0]));
  if(!Array.isArray(p.prizeCards)||p.prizeCards.length!==6||p.prizeCards.some(c=>!printId(c)))return null;
  // Build these arrays element by element: a .map() over a game-state
  // array would hand back an array from the state's own realm, which the
  // record tooling does not treat as identical to a plain array.
  const pz=[],hn=[];
  for(const c of p.prizeCards)pz.push(printId(c));
  for(const c of p.hand||[])hn.push(printId(c));
  prizes.push(pz);
  hands.push(hn);
  analysis.push(openingAnalysis(cards,p.strategyDeckProfile,engine));
 }
 return {decks,prizes,hands,analysis};
}
function boardSide(p){
 const mon=c=>c?[printId(c),Math.min(99,(c.energyCards||[]).length),Math.min(999,Math.max(0,Math.round((c.damage||0)/10))),(c.tools||[]).length?printId(c.tools[0]):0]:null;
 const prizes=p.prizeCount??p.prizes;
 // Bench can hold up to 8 under the Zero Area stadium (engine benchLimit):
 // the trace must keep all of them, matching ui/learning-online.mjs.
 return [int(prizes,6)?prizes:0,mon(p.active),...(p.bench||[]).slice(0,8).map(mon)];
}
function boardSnapshot(state,turn,turnSide){
 if(!state||!Array.isArray(state.players))return null;
 const players=SIDE_IDS.map(id=>state.players.find(p=>p.id===id));
 if(players.some(p=>!p))return null;
 return [turn,turnSide,boardSide(players[0]),boardSide(players[1])];
}
function buildTrace(log){
 const steps=Array.isArray(log?.steps)?log.steps:[];
 const out=[];let key=null;
 for(const s of steps){
  const k=s.turnNumber+':'+s.playerId;
  if(k!==key){key=k;const snap=boardSnapshot(s.beforeState,s.turnNumber,SIDE_IDS.indexOf(s.playerId));if(snap)out.push(snap);}
 }
 const last=steps.at(-1);
 if(last){const snap=boardSnapshot(last.afterState,last.turnNumber,SIDE_IDS.indexOf(last.playerId));if(snap&&JSON.stringify(snap)!==JSON.stringify(out.at(-1)))out.push(snap);}
 if(out.length>96)return out.filter((_,i)=>i%2===0||i===out.length-1).slice(0,96);
 return out.length?out:null;
}
// Built once at finish() from the research log and attached to the raw
// record, so the archive and the continuation worker reproduce the same
// payload. Any failure leaves the record in its previous shape.
// Compact copy of the existing device-only canonical research chain. The
// shared summarize() allowlist never reads it. Keep explicit gap diagnostics.
export function packHumanResearch(log){
 if(!log?.initialState||!Array.isArray(log.steps))return {version:1,missing:'no_research_chain',steps:[]};
 const initial=clone(log.initialState),steps=[];let last=initial,total=bytes(initial);
 for(const s of log.steps){
  if(!same(last,s.beforeState))return {version:1,missing:'broken_research_chain',initial,steps};
  const row={sequence:s.sequence,playerId:s.playerId,action:s.action,result:s.result,legality:s.legality,
   plannedEffectCommands:s.plannedEffectCommands||[],effectCommands:s.effectCommands||[],delta:diff(last,s.afterState)};
  total+=bytes(row);if(total>8_000_000)return {version:1,missing:'local_replay_capacity',initial,steps};
  steps.push(row);last=s.afterState;
 }
 return {version:1,initial,steps,missing:null};
}
export function* humanResearchSteps(packed,includeAI=false){
 if(packed?.version!==1||!packed.initial)return;
 let before=clone(packed.initial),seq=0;
 for(const {delta,...row} of packed.steps){
  if(row.sequence!==++seq)throw Error('research sequence mismatch');
  const after=apply(before,delta);
  if((row.playerId==='you'||includeAI&&row.playerId==='ai')&&row.result?.ok&&row.legality==='LEGAL')yield {...row,beforeState:before,afterState:after};
  before=after;
 }
}
export function buildFullInfo(log,engine){
 try{
  const opening=buildOpening(log,engine),trace=buildTrace(log);
  if(!opening&&!trace)return null;
  return {opening,trace};
 }catch{return null;}
}
export async function summarize(record,engine=globalThis.Pokeca){
 const decisions=[],idRows=[];
 // The shared envelope accepts at most 300 rows. Sample the full match
 // before costly post-action comparisons rather than stopping at the
 // first 300 moves. Recent and early turns are represented; exact
 // local archives remain unchanged.
 let selectedDecisions=record.decisions;
 if(selectedDecisions.length>300){
  const marked=selectedDecisions.map((d,i)=>({d,i})),turns=new Map();
  const learned=d=>d.reason?.reason==='validated_experience'||d.reason?.reason==='verified_experience'||d.reason?.basis==='approved_order';
  const score=d=>(learned(d)?30:0)+(['attack_turn','attach_energy','evolve'].includes(d.selected?.type)?3:0)+(d.selected?.type==='end_turn'?1:0);
  for(const x of marked){const t=x.d.observation?.turnNumber;if(!turns.has(t)||score(x.d)>score(turns.get(t).d))turns.set(t,x);}
  const chosen=new Set();
  const add=x=>{if(chosen.size<300)chosen.add(x.i);};
  const representatives=[...turns.values()];
  // Spread if more turns than the hard row cap (normally far fewer).
  for(let i=0;i<representatives.length;i++)add(representatives[i%2===0?i/2:representatives.length-1-Math.floor(i/2)]);
  for(const x of marked)if(learned(x.d))add(x);
  for(const x of marked.sort((a,b)=>score(b.d)-score(a.d)||a.i-b.i))add(x);
  selectedDecisions=[...chosen].sort((a,b)=>a-b).map(i=>record.decisions[i]);
 }
 for(const d of selectedDecisions){
  const o=d.observation,actor=d.actor,own=o.players.find(p=>p.id===actor),other=o.players.find(p=>p.id!==actor);
  // Decision rows use sanitized observations only, in both modes; neither
  // opponent hand/deck/prizes nor RNG may leave through a decision row.
  // The separate opening/trace blocks carry the full start-of-match
  // picture under the 2026-12-28 policy (see buildFullInfo).
  if(!own||!other||other.hand?.length||other.deck?.length||other.prizeCards?.length||other.strategyDeckProfile||Object.hasOwn(o,'referenceRngState'))continue;
  const legalTypes=[...new Set(d.legal.map(kind))].sort(),chosenType=kind(d.selected),after=d.after?.players;
  if(!legalTypes.includes(chosenType)||!after)continue;
  const a=after.find(p=>p.id===actor),b=after.find(p=>p.id!==actor);
  const phase=phases.has(d.reason?.phase)?d.reason.phase:'unknown';
  const receiptReason=d.reason?.reason;
  // Preserve an actual approved override even when an attachment also
  // has a useful strategic purpose. The attachment block retains the
  // latter independently; neither a loaded profile nor an idle guess
  // is treated as a changed selection.
  const reason=receiptReason==='validated_experience'||receiptReason==='verified_experience'||d.reason?.basis==='approved_order'?'validated_experience':d.reason?.attachment?.reason||receiptReason;
  const base={phase,turn:o.turnNumber,ownPrizes:own.prizes,opponentPrizes:other.prizes,ownBench:own.bench?.length||0,opponentBench:other.bench?.length||0,legalTypes,chosenType,nextOwnPrizes:a?.prizes,nextOpponentPrizes:b?.prizes,resultWindow:'immediate'};
  if(!int(base.turn,500)||!['ownPrizes','opponentPrizes','nextOwnPrizes','nextOpponentPrizes'].every(k=>int(base[k],6))||!int(base.ownBench,8)||!int(base.opponentBench,8))continue;
  const selected=chosenType==='attach_energy'?attachFeature(o,actor,d.selected,d.reason):null;
  const alternatives=selected?[...new Map(d.legal.filter(x=>x!==d.selected&&x.type==='attach_energy'&&x.cardIndex===d.selected.cardIndex).map(x=>attachFeature(o,actor,x,d.reason)).filter(x=>x&&JSON.stringify(x)!==JSON.stringify(selected)).map(x=>[JSON.stringify(x),x])).values()].slice(0,8):[];
  const order={},pro=record.aiVersion.startsWith('pro:');
  const basis=pro?priority(d,legalTypes,engine,order):null;
  const comparison=pro?comparePublicMoves(d,engine,order.second):null;
  decisions.push({...base,...(basis?{priority:basis}:{}),...(comparison?{comparison}:{}),reasonCode:reasons.has(reason)?reason:'unknown',attachment:selected?{chosen:selected,alternatives}:null});
  idRows.push(decisionIds(o,actor,d.selected,d.reason));
  if(decisions.length>=300)break;
 }
 const payload={schema:2,consent:true,completed:true,matchId:await sha('learning:'+record.matchId+':'+record.engineVersion),regulation:record.regulation,engineVersion:record.engineVersion,aiVersion:await sha(record.aiVersion),ending:record.ending==='concede'?'concession':record.winner==='ai'?'win':record.winner==='you'?'loss':record.winner==null?'draw':'unknown',decisions};
 if(decisions.length)payload.ids={card:idRows.map(r=>r[0]),target:idRows.map(r=>r[1]),priv:idRows.map(r=>r[2])};
 if(record.fullInfo?.opening)payload.opening=record.fullInfo.opening;
 if(record.fullInfo?.trace)payload.trace=record.fullInfo.trace;
 // Exact same-board evidence measured on THIS terminal from earlier
 // matches rides inside this ordinary record (design-567 port: bundled
 // block, no dedicated route). It is evidence about other matches, so it
 // is attached last and dropped first when the record is oversize.
 if(record.exact)payload.exact=record.exact;
 // Oversize reduction order: the exact block first (it must never eat the
 // body of the record carrying it), then comparison detail (detectors
 // never use it), then balanced trace thinning (each side's turn-start
 // snapshots), then the opening hands. The rest of opening and all
 // of ids are never dropped: they are the highest detection value per
 // byte. Remove non-decisive comparison details first; preserve turns
 // across the whole match and keep decision/identity arrays aligned.
 if(bytes(payload)>32768&&payload.exact)delete payload.exact;
 if(bytes(payload)>32768){
  for(const d of decisions){
   const c=d.comparison;
   if(c?.paths){c.alternatives.splice(2);c.paths.splice(3);c.profiles?.splice(3);}
  }
 }
 compactComparisons(payload,32768);
 if(bytes(payload)>32768&&payload.trace){
  // Keep both sides' turn-start contexts; taking every other snapshot
  // from an alternating sequence systematically erases one player's turns.
  const halve=trace=>{
   const sideSeen=[0,0],last=[trace.findLastIndex(s=>s[1]===0),trace.findLastIndex(s=>s[1]===1)];
   return trace.filter((s,i)=>sideSeen[s[1]]++%2===0||i===last[s[1]]);
  };
  for(let i=0;i<2&&bytes(payload)>32768&&payload.trace.length>4;i++)payload.trace=halve(payload.trace);
 }
 if(bytes(payload)>32768&&payload.opening?.hands)delete payload.opening.hands;
 while(bytes(payload)>32768&&thinDecision(payload)){}
 if(record.humanPublic)fitHuman(payload,record.humanPublic);
 while(bytes(payload)>32768&&thinDecision(payload)){}
 if(payload.ids){
  if(!decisions.length)delete payload.ids;
  else for(const k of ['card','target','priv'])payload.ids[k].length=decisions.length;
 }
 if(!decisions.length&&!payload.humanPublic?.actions.length)throw Error('共有できる判断記録がありません');
 return payload;
}
// Pack complete source groups, deferring a group that does not fit.
// Only split a group if it cannot fit into an otherwise empty block.
// Chunk boundaries are stable, so a duplicate receipt cannot advance the
// acknowledgment past evidence it actually carried.
export const EXACT_MAX_PAIRS=32,EXACT_MAX_BYTES=4096;
const exactBlock=groups=>({v:1,groups});
function exactChunks(group){
 if(!group||!Array.isArray(group.pairs)||!group.pairs.length)return [];
 const chunks=[];
 for(let at=0;at<group.pairs.length;){
  let end=Math.min(group.pairs.length,at+EXACT_MAX_PAIRS),chunk;
  while(end>at){
   const g={...group,pairs:group.pairs.slice(at,end),bad:(group.bad||[]).filter(i=>i>=at&&i<end).map(i=>i-at)};
   if(bytes(exactBlock([g]))<=EXACT_MAX_BYTES){chunk=g;break;}
   end--;
  }
  // Generation limits individual pairs well below the cap; leave a
  // malformed oversized pair pending rather than pretending it was sent.
  if(!chunk)return [];
  chunks.push(chunk);at=end;
 }
 return chunks;
}
// A comparison checkpoint can already prove a bad move while later
// positions are still being reviewed. Freeze only newly proven bad pairs
// during the review; when it finishes, freeze the remaining confirmations.
// The chunk indices and bytes never change after a receipt or lost reply.
export function advanceExactOutbox(previous,group,finished=false){
 const out=previous?clone(previous):[];
 if(!group||!Array.isArray(group.pairs)||!group.pairs.length)return out;
 if(out.length&&!['src','eng','base','decks'].every(k=>same(out[0][k],group[k])))return out;
 const key=p=>JSON.stringify(p.slice(0,2)),seen=new Set(out.flatMap(g=>g.pairs.map(key)));
 const badSet=new Set(group.bad||[]),pairs=[],bad=[];
 let remaining=EXACT_MAX_PAIRS-out.reduce((n,g)=>n+g.pairs.length,0);
 for(const [i,p] of group.pairs.entries()){
  if(remaining<=0||seen.has(key(p))||!finished&&!badSet.has(i))continue;
  if(badSet.has(i))bad.push(pairs.length);
  pairs.push(p);seen.add(key(p));remaining--;
 }
 if(!pairs.length)return out;
 return [...out,...exactChunks({...group,pairs,bad})];
}
const supplementChunks=v=>v?.exactOutbox?.length?v.exactOutbox:exactChunks(v?.exact);
export function fitExactGroups(entries,reserved=[]){
 const groups=[],ids=[];let pairs=0;
 for(const {id,group,sent=[]} of entries){
  for(const [index,g] of exactChunks(group).entries()){
   if(sent.includes(index)||reserved.some(r=>same(r,g)))continue;
   if(groups.length>=8||pairs+g.pairs.length>EXACT_MAX_PAIRS||bytes(exactBlock([...groups,g]))>EXACT_MAX_BYTES)continue;
   groups.push(g);ids.push(id);pairs+=g.pairs.length;
  }
 }
 return groups.length?{block:exactBlock(groups),ids}:null;
}
export function openLearningStore(indexedDB){
 const opening=new Promise((resolve,reject)=>{const r=indexedDB.open('pokeca-private-learning-v1',1);r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('records',{keyPath:'id'});db.createObjectStore('meta',{keyPath:'id'}).put({id:'total',archiveBytes:0,reserveBytes:0,pendingBytes:0,count:0,pending:0});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別のタブを閉じてください'));});
 async function tx(mode,fn){const db=await opening;return new Promise((resolve,reject)=>{const t=db.transaction(['records','meta'],mode);let v;fn(t,x=>v=x);t.oncomplete=()=>resolve(v);t.onabort=()=>reject(t.error||Error('保存停止'));t.onerror=()=>reject(t.error);});}
 return {
  save:(row,limits={archive:CAP,pending:PENDING_CAP})=>tx('readwrite',(t,done)=>{
   const r=t.objectStore('records'),m=t.objectStore('meta'),existing=r.get(row.id),totals=m.get('total');
   totals.onsuccess=()=>{if(existing.result){done('duplicate');return;}const x=totals.result;
    const tacticalBytes=row.tactical?enc.encode(JSON.stringify(row.tactical)).length:0,localSize=row.blob.size+tacticalBytes;
    const overflow=(x.reserveBytes||0)>0||x.archiveBytes+localSize>limits.archive;
    if(x.pendingBytes+row.bytes>limits.pending||overflow&&(x.reserveBytes||0)+localSize>(limits.reserve??PENDING_CAP)){done('full');return;}
    r.add({...row,tacticalBytes,reserve:overflow});if(overflow)x.reserveBytes=(x.reserveBytes||0)+localSize;else x.archiveBytes+=localSize;x.pendingBytes+=row.bytes;x.count++;x.pending++;m.put(x);done('queued');};
  }),
  pending:(limit=10)=>tx('readonly',(t,done)=>{const rows=[],r=t.objectStore('records').openCursor();r.onsuccess=()=>{const c=r.result;if(!c||rows.length>=limit){done(rows);return;}if(c.value.payload)rows.push({id:c.value.id,payload:c.value.payload,review:c.value.review});c.continue();};}),
  // Freeze the final reviewed payload before its first network attempt.
  // A lost response/restart must retry the identical digest, not another
  // worker's recomputed summary. The review row already reserves 32 KiB.
  freezeReview:(id,payload)=>tx('readwrite',(t,done)=>{
   const r=t.objectStore('records'),q=r.get(id);q.onsuccess=()=>{
    const row=q.result;if(!row?.payload){done(null);return;}
    if(row.review&&payload.matchId===id&&bytes(payload)<=32768){row.payload=payload;row.review=false;r.put(row);}
    done(row.review?null:row.payload);
   };
  }),
  // The gate's stored and duplicate replies both prove the exact posted
  // payload digest. Commit source evidence receipts in the same IDB
  // transaction as clearing the acknowledged carrier.
  ack:(id,exact)=>tx('readwrite',(t,done)=>{
   const r=t.objectStore('records'),m=t.objectStore('meta'),q=r.get(id),s=m.get('total');
   s.onsuccess=()=>{
    if(!q.result?.payload){done(true);return;}
    const row=q.result,x=s.result;
    if(!same(row.payload.exact,exact)){done(false);return;}
    const groups=exact?.groups||[];
    for(const src of new Set(groups.map(g=>g.src))){
     const source=r.get(src);source.onsuccess=()=>{
      const v=source.result;if(!v?.tactical?.exact||v.tactical.exactShared)return;
      const chunks=exactChunks(v.tactical.exact);
      const matches=chunks.map((chunk,i)=>groups.some(g=>same(chunk,g))?i:-1).filter(i=>i>=0);
      if(!matches.length)return;
      v.exactSent=[...new Set([...(v.exactSent||[]),...matches])];r.put(v);
     };
    }
    x.pendingBytes-=row.bytes;x.pending--;row.payload=null;row.bytes=0;r.put(row);m.put(x);done(true);
   };
  }),
  stats:()=>tx('readonly',(t,done)=>{const r=t.objectStore('meta').get('total');r.onsuccess=()=>done(r.result);}),
  archive:id=>tx('readonly',(t,done)=>{const q=t.objectStore('records').get(id);q.onsuccess=()=>done(q.result?.blob??null);}),
  tacticalPending:(exactEnabled=false)=>tx('readonly',(t,done)=>{let legacy=null;const q=t.objectStore('records').openCursor();q.onsuccess=()=>{const c=q.result;
   if(!c){done(legacy);return;}const row=c.value;
   if(row.blob&&row.tactical?.status==='pending'){done({id:row.id,blob:row.blob,tactical:row.tactical});return;}
   if(row.blob&&(!row.tactical||exactEnabled&&row.tactical.status==='done'&&!row.tactical.exactEnabled)&&!legacy)legacy={id:row.id,blob:row.blob,tactical:row.tactical??null};c.continue();};}),
  exactPending:()=>tx('readonly',(t,done)=>{const entries=[],reserved=[],q=t.objectStore('records').openCursor();q.onsuccess=()=>{const c=q.result;
   if(!c){done(fitExactGroups(entries,reserved));return;}const row=c.value,v=row.tactical;
   if(row.payload?.exact)reserved.push(...row.payload.exact.groups);
   if(['done','held'].includes(v?.status)&&v.exact&&!v.exactShared&&!v.exactOutbox?.length)entries.push({id:row.id,group:v.exact,sent:row.exactSent||[]});c.continue();};}),
  supplementPending:(excluded=[])=>tx('readonly',(t,done)=>{const entries=[],reserved=[],q=t.objectStore('records').openCursor();q.onsuccess=()=>{const c=q.result;
   if(!c){for(const row of entries)for(const [chunk,group] of supplementChunks(row.tactical).entries()){
    if(!(row.exactSent||[]).includes(chunk)&&!reserved.some(g=>same(g,group))){done({id:row.id,chunk,group});return;}
   }done(null);return;}
   const row=c.value,v=row.tactical;
   if(row.payload?.exact)reserved.push(...row.payload.exact.groups);
   if(!excluded.includes(row.id)&&!row.payload&&!v?.exactShared&&(v?.exactOutbox?.length||['done','held'].includes(v?.status)&&v.exact))entries.push(row);c.continue();};}),
  ackSupplement:(id,chunk,group)=>tx('readwrite',(t,done)=>{const r=t.objectStore('records'),q=r.get(id);q.onsuccess=()=>{
   const row=q.result;if(!row||row.payload||!same(supplementChunks(row.tactical)[chunk],group)){done(false);return;}
   row.exactSent=[...new Set([...(row.exactSent||[]),chunk])];r.put(row);done(true);
  };}),
  tacticalCommit:(id,expected,next)=>tx('readwrite',(t,done)=>{
   const r=t.objectStore('records'),m=t.objectStore('meta'),q=r.get(id),totals=m.get('total');
   totals.onsuccess=()=>{const row=q.result,x=totals.result;if(!row||!same(row.tactical??null,expected??null)){done(false);return;}
    let value={...next};const prior=row.tactical?.exactOutbox;
    // Old complete/bundled evidence retains its original chunk numbering.
    // A partially shared new stream keeps its immutable chunks on every
    // checkpoint, even when the engine is subsequently replaced.
    if(prior?.length||value.exactDelivery&&value.status==='pending'&&!row.exactSent?.length){
     const out=advanceExactOutbox(prior,value.exact??value.exactPartial,['done','held'].includes(value.status));
     if(out.length)value.exactOutbox=out;
    }
    delete value.exactDelivery;
    let size=enc.encode(JSON.stringify(value)).length;const old=row.tacticalBytes||0;
    // The same existing archive/reserve budget includes compact evidence.
    // Never evict old records, create a new DB, or increase the shared cap.
    const field=row.reserve?'reserveBytes':'archiveBytes',cap=row.reserve?PENDING_CAP:CAP;
    if(size>65536||(x[field]||0)-old+size>cap){value={...(row.tactical||{}),status:'held',reason:'local_evidence_capacity'};if(value.exactPartial&&!value.exact){value.exact=value.exactPartial;delete value.exactPartial;}size=enc.encode(JSON.stringify(value)).length;if(size>65536){done(false);return;}}
    if((x[field]||0)-old+size>cap){done(false);return;}
    x[field]=(x[field]||0)-old+size;if(!value.exactOutbox?.length&&!same(row.tactical?.exact,value.exact))delete row.exactSent;row.tactical=value;row.tacticalBytes=size;r.put(row);m.put(x);done(true);
   };
  }),
  tacticalStats:()=>tx('readonly',(t,done)=>{const counts={pending:0,done:0,held:0,materials:0},q=t.objectStore('records').openCursor();q.onsuccess=()=>{const c=q.result;if(!c){done(counts);return;}
   const v=c.value.tactical;counts[v?.status==='done'?'done':v?.status==='held'?'held':'pending']++;
   if(v?.status==='done')counts.materials+=v.evidence?.length||0;c.continue();};
  })
 };
}
function deviceId(storage){
 let id=storage.getItem('pokeca-learning-device-v1');if(!/^[a-f0-9]{64}$/.test(id||'')){id=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');storage.setItem('pokeca-learning-device-v1',id);}return id;
}
export function createLearningClient({store,storage,origin,fetcher=fetch,idle,now=Date.now,tacticalCompatibility=null,tacticalWorkerFactory=(url,options)=>new Worker(url,options),continuationWorkerFactory=(url,options)=>new Worker(url,options)}){
 let onlinePending=null,onlineUnsaved=null;
 let supportsExactSupplement=false,everExactSupport=storage.getItem('pokeca-learning-exact-supplement')==='yes',allowed=false,localAllowed=storage.getItem('pokeca-learning-group-enabled')==='yes',current=null,unsaved=null,finishing=false,flushing=false,tentative=null,controller=null,nextTry=0,last='準備中';
 const paused=()=>storage.getItem('pokeca-learning-paused')==='yes';
 async function request(path,options={}){
  const u=new URL('/api/learning/'+path,origin);
  return fetcher(u,{credentials:'same-origin',cache:'no-store',redirect:'error',...options});
 }
 async function authorize(timeout=1500){
  if(!idle()||paused()){allowed=false;return false;}
  try{const r=await request('status',{method:'GET',signal:AbortSignal.timeout(timeout)});const body=r.status===200?await r.json():null;allowed=idle()&&r.status===200&&body?.enabled===true&&body?.schema===2;supportsExactSupplement=allowed&&body?.exactSupplement===1;if(supportsExactSupplement){everExactSupport=true;storage.setItem('pokeca-learning-exact-supplement','yes');}if(allowed){localAllowed=true;storage.setItem('pokeca-learning-group-enabled','yes');}else if([200,401,403,503].includes(r.status)){localAllowed=false;storage.removeItem('pokeca-learning-group-enabled');last='共有停止';}return allowed;}
  catch{supportsExactSupplement=false;allowed=false;last='接続待ち';return false;}
 }
 let stopReview=null,stopTactical=null,tacticalBusy=false,tacticalTimer=null,supplementTimer=null;
 const tacticalIdle=()=>idle()&&!paused()&&localAllowed&&(!globalThis.document||document.visibilityState==='visible');
 function stopSupplementTimer(){clearTimeout(supplementTimer);supplementTimer=null;}
 // The ordinary match queue and supplements share one bounded retry timer.
 // A finish can commit while a previous flush is already reading an empty
 // queue. Never rely on another render or the next match to wake that queue.
 let deliveryDue=0,authorizationFailures=0,transportFailures=0;
 // Sending a 32 KiB record on a mobile link can take longer than 2.5s.
 // Keep the same immutable payload and retry boundedly, without starting
 // another match, increasing quota, or re-running an optional review.
 const deliveryTimeout=15000;
 function transportRetry(message='通信待ち・端末保持'){
  nextTry=now()+Math.min(300000,45000*2**Math.min(3,transportFailures++));
  last=message;retryDelivery(Math.max(1000,nextTry-now()));
 }
 function retryDelivery(delay=300000){
  if(!tacticalIdle())return;
  const wait=Math.max(delay,nextTry-now()),due=Date.now()+wait;
  if(supplementTimer&&deliveryDue<=due)return;
  stopSupplementTimer();deliveryDue=due;
  supplementTimer=setTimeout(()=>{supplementTimer=null;deliveryDue=0;void flush().catch(()=>{});},wait);
  supplementTimer?.unref?.();
 }
 function stopTacticalWork(){clearTimeout(tacticalTimer);tacticalTimer=null;stopTactical?.();}
 function scheduleTactical(delay=5000){
  if(!tacticalCompatibility||!store.tacticalPending||!store.tacticalCommit||!tacticalIdle()||tacticalBusy||tacticalTimer)return;
  tacticalTimer=setTimeout(()=>{tacticalTimer=null;void tacticalTick().catch(()=>{});},delay);
 }
 async function tacticalTick(){
  if(!tacticalCompatibility||!store.tacticalPending||!store.tacticalCommit||!tacticalIdle()||tacticalBusy||flushing)return {status:'paused'};
  clearTimeout(tacticalTimer);tacticalTimer=null;
  tacticalBusy=true;let more=false,deliver=false,fast=false;
  try{
   const compat=await tacticalCompatibility();
   if(!compat?.engineVersion||!compat?.build)return {status:'unavailable'};
   if(!tacticalIdle()||flushing){more=tacticalIdle();return {status:'interrupted'};}
   // Exact pair generation is part of the terminal shadow review itself
   // (always on locally, like the rest of the tactical review). The only
   // switch is server-side: POKECA_EXACT_VOTES=off stops the research
   // side from merging the votes; nothing here approves anything.
   const exactEnabled=true;
   const row=await store.tacticalPending(exactEnabled);
   if(!tacticalIdle()||flushing){more=tacticalIdle();return {status:'interrupted'};}
   if(!row)return {status:'empty'};
   const result=await new Promise(resolve=>{
    let worker;
    try{worker=tacticalWorkerFactory(new URL('./tactical-review-worker.mjs?build='+compat.build,import.meta.url),{type:'module'});}catch{resolve({status:'error'});return;}
    let ended=false;
    const finish=value=>{if(ended)return;ended=true;clearInterval(check);clearTimeout(deadline);worker.terminate();stopTactical=null;resolve(value);};
    stopTactical=()=>finish(null);
    const check=setInterval(()=>{if(!tacticalIdle()||flushing)finish(null);},100);
    const deadline=setTimeout(()=>finish({status:'error'}),180000);
    worker.onerror=()=>finish({status:'error'});
    worker.onmessage=({data})=>finish(data?.id===row.id?data:{status:'error'});
    worker.postMessage({...compat,id:row.id,blob:row.blob,exactEnabled,checkpoint:row.tactical?.exactEnabled===exactEnabled?row.tactical?.checkpoint??null:null});
   });
   if(!result||!tacticalIdle()){more=tacticalIdle();return {status:'interrupted'};}
   let next;
   const recovered=Array.isArray(result.exactPairs)&&result.exactPairs.length&&Array.isArray(result.exactDecks)&&/^[a-f0-9]{64}$/.test(result.exactBase||'')&&/^[a-f0-9]{64}$/.test(result.exactEng||'')?
    {src:row.id,decks:result.exactDecks,base:result.exactBase,eng:result.exactEng,pairs:result.exactPairs,bad:result.exactBad??[]}:null;
   // A previously completed review is never downgraded by an exact
   // re-run: if the re-run cannot complete, keep the stored evidence and
   // only mark that exact generation was attempted for this archive.
   if(result.status==='held')next=row.tactical?.status==='done'?{...row.tactical,exactEnabled}:
    {...(row.tactical??{}),status:'held',reason:String(result.reason||'missing_archive').slice(0,80),...(recovered||row.tactical?.exactPartial?{exact:recovered||row.tactical.exactPartial}:{})};
   else if(result.status==='shadow_only'&&result.approved===false&&Array.isArray(result.evidence)&&result.checkpoint){
    // Evidence retained locally; not the payload, not an approved rule.
    const exact=exactEnabled&&Array.isArray(result.exactPairs)&&result.exactPairs.length&&
     Array.isArray(result.exactDecks)&&/^[a-f0-9]{64}$/.test(result.exactBase||'')&&/^[a-f0-9]{64}$/.test(result.exactEng||'')?
     {exact:{src:row.id,decks:result.exactDecks,base:result.exactBase,eng:result.exactEng,pairs:result.exactPairs,bad:result.exactBad??[]}}:{};
    next=result.complete?{status:'done',evidence:result.evidence,processed:result.processed,selected:result.selected,counts:result.counts,reasons:result.reasons,...(exactEnabled?{exactEnabled}:{}),...exact}:
      {status:'pending',checkpoint:result.checkpoint,processed:result.processed,selected:result.selected,...(exactEnabled?{exactEnabled}:{}),...(exact.exact||row.tactical?.exactPartial?{exactPartial:exact.exact||row.tactical.exactPartial}:{})};
   }else if(row.tactical?.status==='done'){next={...row.tactical,exactEnabled};}
   else{
    const failures=(row.tactical?.failures||0)+1;
    next=failures>=3?{...(row.tactical??{}),status:'held',reason:'analysis_failed',...(row.tactical?.exactPartial?{exact:row.tactical.exactPartial}:{})}:{...(row.tactical??{}),status:'pending',failures};
   }
   const freshBad=everExactSupport&&next.status==='pending'&&next.exactPartial?.bad?.some(i=>{
    const p=next.exactPartial.pairs[i],old=row.tactical?.exactPartial;
    return p&&(!row.tactical?.exactOutbox?.length||!old?.bad?.some(j=>same(old.pairs[j]?.slice(0,2),p.slice(0,2))));
   });
   if(freshBad||row.tactical?.exactOutbox?.length)next.exactDelivery=true;
   const committed=await store.tacticalCommit(row.id,row.tactical,next);
   more=!!committed;fast=!!committed&&result.status==='shadow_only';deliver=committed&&(freshBad||['done','held'].includes(next.status)&&!!next.exact);return {status:committed?next.status:'retained'};
  }finally{tacticalBusy=false;if(more)scheduleTactical(fast?250:5000);if(deliver&&store.supplementPending&&tacticalIdle())void flush().catch(()=>{});}
 }
 function begin(session,engineVersion,aiVersion){
  stopReview?.();stopTacticalWork();stopSupplementTimer();
  controller?.abort();tentative=null;
  if(!localAllowed||paused()||unsaved||finishing||!session||!/^[a-f0-9]{64}$/.test(engineVersion||'')){current=null;return false;}
  current={schema:1,finished:false,matchId:session,engineVersion,aiVersion,regulation:'H/I/J',decisions:[],rawBytes:0};return true;
 }
 // Append only confirmed steps. A queued IndexedDB write owns its array.
 const checkpoints=new WeakMap();
 function checkpoint(session){
  if(!current||current.matchId!==session||paused())return null;
  const cache=checkpoints.get(current)||{steps:[],last:new Map()};
  const packed=pack({...current,finished:true},cache.steps.length,cache.last);
  cache.steps.push(...packed.steps);
  checkpoints.set(current,cache);
  return {codec:1,header:{...packed.header,finished:false},steps:cache.steps.slice()};
 }
 function restore(session,engineVersion,aiVersion,packed){
  const h=packed?.header;
  if(!localAllowed||paused()||finishing||unsaved||!h||h.schema!==1||h.finished!==false||
     h.regulation!=='H/I/J'||h.matchId!==session||h.engineVersion!==engineVersion||
     h.aiVersion!==aiVersion||!int(h.rawBytes,MAX_RAW))return false;
  const record=unpack(packed);
  if(!record.decisions.every(d=>d.actor==='ai'&&safeObservation(d.observation,d.actor)&&d.after))return false;
  tentative=null;current=record;return true;
 }
 function capture(session,input,selected,reason,priorStrategy){
  if(!current||current.matchId!==session||paused())return;
  const o=input.observation,actor=o?.turnPlayer;
  if(actor!=='ai'||!safeObservation(o,actor))return; // pending selections deliberately excluded
  const entry=clone({actor,observation:o,legal:input.legalActions,selected,reason:reason??null,priorStrategy:priorStrategy??null});
  const bytes=enc.encode(JSON.stringify(entry)).length;if(current.rawBytes+bytes>MAX_RAW){current.partial=true;return;}
  tentative={entry,bytes,session};
 }
 function confirmed(session,action,result,state){
  const t=tentative;tentative=null;
  if(!t||!current||t.session!==session||current.matchId!==session||!result?.ok||action?.type!==t.entry.selected.type)return;
  t.entry.after=projectAfter(state);current.decisions.push(t.entry);current.rawBytes+=t.bytes;
 }
 async function finish(session,state,readResearch){
  if(!current||current.matchId!==session||state.status!=='finished'||finishing)return;
  const record=current;current=null;tentative=null;record.finished=true;record.winner=state.winner??null;
  record.ending=state.history?.some(x=>x.type==='concede')?'concede':'finished';finishing=true;unsaved=record;
  try{
   if(typeof readResearch==='function'){const log=readResearch();if(log?.matchId!==session)throw Error('対戦ログ不一致');record.humanPublic=extractHumanPublic(log);record.fullInfo=buildFullInfo(log,globalThis.Pokeca);record.humanResearch=packHumanResearch(log);}
   // Commit before analysis. The archive remains queued on closure or
   // interruption, and a new game does not wait for a rollout.
   const review=record.aiVersion.startsWith('pro:')&&record.ending!=='concede'&&
    typeof Worker!=='undefined'&&!!store.archive&&record.decisions.some(d=>d.legal.length>1);
   // Bundle exact evidence from earlier reviewed matches into this
   // record. A queued carrier reserves its complete chunks; only a
   // successful upload of the final worker payload acknowledges them.
   let exactBundle=null;
   if(!everExactSupport&&record.aiVersion.startsWith('pro:')&&store.exactPending){try{exactBundle=await store.exactPending();}catch{exactBundle=null;}
    if(exactBundle)record.exact=exactBundle.block;}
   const payload=await summarize(record,typeof Worker==='undefined'?globalThis.Pokeca:null);
   const zip=()=>new Response(new Blob([JSON.stringify(pack(record))]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
   let blob=await zip();
   if(blob.size>MAX_RECORD&&record.humanResearch){record.humanResearch={version:1,missing:'local_archive_capacity',steps:[]};blob=await zip();}
   if(blob.size>MAX_RECORD)throw Error('1戦の端末保存上限');
   const tactical=store.tacticalCommit?(record.humanResearch&&!record.humanResearch.missing?{status:'pending'}:{status:'held',reason:record.humanResearch?.missing||'missing_archive'}):undefined;
   const result=await store.save({id:payload.matchId,blob,payload,review,bytes:review?32768:enc.encode(JSON.stringify(payload)).length,...(tactical?{tactical}:{})});
   if(result==='full'){last='端末容量上限・未保存記録あり';return;}
   unsaved=null;last='端末保存済み';retryDelivery(1000);
  }catch(e){last='保存停止：'+String(e?.message||e);}
  finally{finishing=false;}
 }
 // Called only from verified finished online sessions. Worker performs replay
 // away from the game UI; both peers generate the same payload.
 async function finishOnline(pkg,build,workerFactory=(url,options)=>new Worker(url,options)){
  if(!localAllowed||paused()||pkg?.stage!=='finished'||!idle())return false;
  if(onlinePending)return onlinePending;
  if(unsaved||finishing)return false;
  onlinePending=(async()=>{
   try{
    const id=await onlineLearningId(pkg);
    if(await store.archive(id))return true;
    if(onlineUnsaved&&onlineUnsaved.payload.matchId!==id){last='未保存の通信対戦あり';return false;}
    if(!onlineUnsaved){
     const result=await new Promise((resolve,reject)=>{
      const worker=workerFactory(new URL('./learning-online-worker.mjs?build='+build,import.meta.url),{type:'module'});
      const timer=setTimeout(()=>{worker.terminate();reject(Error('通信対戦記録の照合待ち'));},180000);
      const finish=(fn,value)=>{clearTimeout(timer);worker.terminate();fn(value);};
      worker.onmessage=({data})=>data?.ok?finish(resolve,data):finish(reject,Error(data?.error||'通信対戦記録失敗'));
      worker.onerror=()=>finish(reject,Error('通信対戦記録読み込み失敗'));
      worker.postMessage({pkg,build});
     });
     if(paused())return false;
     onlineUnsaved={payload:result.payload,archive:result.archive};
    }
    const {payload,archive}=onlineUnsaved;
    const blob=await new Response(new Blob([JSON.stringify(archive)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    if(blob.size>MAX_RECORD)throw Error('1戦の端末保存上限');
    const status=await store.save({id:payload.matchId,blob,payload,bytes:enc.encode(JSON.stringify(payload)).length,...(store.tacticalCommit?{tactical:{status:'held',reason:'online_canonical_archive_not_available'}}:{})});
    if(status==='full'){last='端末容量上限・未保存の通信対戦あり';return false;}
    onlineUnsaved=null;last='通信対戦の端末保存済み';retryDelivery(1000);return true;
   }catch(e){last='通信対戦記録停止：'+String(e?.message||e);return false;}
   finally{onlinePending=null;}
  })();
  return onlinePending;
 }
 async function reviewRow(row){
  const blob=await store.archive(row.id);
  if(!idle()||paused())return {status:'interrupted'};
  if(!blob)return {status:'unavailable'};
  const build=globalThis.PokecaMobileBuild;
  return new Promise(resolve=>{
   let worker;
   try{worker=continuationWorkerFactory(new URL('./pro-continuation-worker.mjs?build='+build,import.meta.url),{type:'module'});}
   catch{return resolve({status:'unavailable'});}
   let ended=false;
   const finish=value=>{if(ended)return;ended=true;clearInterval(check);clearTimeout(deadline);worker.terminate();stopReview=null;resolve(value);};
   stopReview=()=>finish({status:'interrupted'});
   const check=setInterval(()=>{if(!idle()||paused())stopReview?.();},100);
   const deadline=setTimeout(()=>finish({status:'unavailable'}),180000);
   worker.onerror=()=>finish({status:'unavailable'});
   worker.onmessage=({data})=>finish(data?.matchId===row.id&&data.engineVersion===row.payload.engineVersion&&
     data.aiVersion===row.payload.aiVersion&&bytes(data)<=32768?{status:'reviewed',payload:data}:{status:'unavailable'});
   try{worker.postMessage({build,blob});}catch{finish({status:'unavailable'});}
  });
 }
 async function flush(){
  if(!idle()||paused())return {sent:0,status:'paused'};
  if(flushing||finishing||now()<nextTry){retryDelivery(Math.max(1000,nextTry-now()));return {sent:0,status:'paused'};}
  stopSupplementTimer();stopTacticalWork();flushing=true;let sent=0;
  try{
   const pending=await store.pending();const extra=store.supplementPending?await store.supplementPending():null;if(!pending.length&&!extra)return {sent,status:'empty'};
   if(!await authorize(deliveryTimeout)){retryDelivery(Math.min(300000,5000*2**Math.min(6,authorizationFailures++)));return {sent,status:'not-authorized'};}
   authorizationFailures=0;
   for(const row of pending){
    if(!idle()||paused()||!allowed)return {sent,status:'paused'};
    if(row.review){
     const result=await reviewRow(row);
     if(result.status==='interrupted'||!idle()||paused()){retryDelivery();return {sent,status:'retained'};}
     // Optional public continuation failure is not a reason to withhold
     // the already validated ordinary record. Preserve the compressed
     // archive and its independent tactical/exact checkpoint unchanged.
     const payload=result.status==='reviewed'?result.payload:row.payload;
     row.payload=store.freezeReview?await store.freezeReview(row.id,payload):payload;
     if(!row.payload||!idle()||paused()){retryDelivery();return {sent,status:'retained'};}
    }
    controller=new AbortController();
    let r;
    try{r=await request('records',{method:'POST',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':deviceId(storage)},body:JSON.stringify(row.payload),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(deliveryTimeout)])});}
    catch{if(idle()&&!paused())transportRetry();return {sent,status:'retained'};}
    finally{controller=null;}
    if((r.status===200||r.status===201)){
     let body;try{body=await r.json();}catch{transportRetry();return {sent,status:'retained'};}
     if(!['duplicate','stored'].includes(body?.status)){retryDelivery();return {sent,status:'retained'};}
     const acknowledged=await store.ack(row.id,row.payload.exact);if(acknowledged===false){retryDelivery();return {sent,status:'retained'};}sent++;transportFailures=0;last='DB保存済み';continue;
    }
    if(r.status===429||r.status===507){nextTry=now()+3600000;last='DB上限・端末保持';}
    else if(r.status===401||r.status===403){allowed=false;localAllowed=false;storage.removeItem('pokeca-learning-group-enabled');last='認証待ち・端末保持';}
    else{nextTry=now()+300000;last='DB接続待ち・端末保持';}
    retryDelivery();return {sent,status:'retained'};
   }
   let supplementSent=0;
   if(supportsExactSupplement&&store.supplementPending&&store.ackSupplement){
    const blocked=[];
    for(let i=0;i<8;i++){
     if(!tacticalIdle()||!allowed)break;
     const x=await store.supplementPending(blocked);if(!x)break;
     const payload={kind:'exact_supplement',v:1,consent:true,chunk:x.chunk,group:x.group};
     const digest=await sha(JSON.stringify(stable(payload)));
     if(!tacticalIdle()||!allowed)break;
     let r;controller=new AbortController();
     try{r=await request('records',{method:'POST',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':deviceId(storage)},body:JSON.stringify(payload),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(deliveryTimeout)])});}
     catch{if(idle()&&!paused())transportRetry('追加証拠・通信待ち・端末保持');return {sent,supplementSent,status:'retained'};}
     finally{controller=null;}
     let body;try{body=await r.json();}catch{}
     if([200,201].includes(r.status)&&body?.kind===payload.kind&&['stored','duplicate'].includes(body.status)&&body.digest===digest&&await store.ackSupplement(x.id,x.chunk,x.group)){supplementSent++;transportFailures=0;last='追加証拠保存済み';continue;}
     if(r.status===409){blocked.push(x.id);last='追加証拠・元対戦照合待ち';continue;}
     nextTry=now()+([429,507].includes(r.status)?3600000:300000);
     if([401,403].includes(r.status))allowed=false;
     last='追加証拠・端末保持';retryDelivery();return {sent,supplementSent,status:'retained'};
    }
    if(await store.supplementPending(blocked))retryDelivery(5000);
    if(blocked.length)return {sent,supplementSent,status:'retained'};
   }
   if(everExactSupport&&!supportsExactSupplement&&extra)return {sent,status:'retained'};
   if((await store.pending(1)).length)retryDelivery(1000);
   return {sent,status:pending.length||supplementSent?'ok':'empty',...(supplementSent?{supplementSent}:{})};
  }catch(error){retryDelivery();throw error;}finally{flushing=false;scheduleTactical();}
 }
 return Object.freeze({authorize,begin,checkpoint,restore,capture,confirmed,finish,finishOnline,flush,tacticalTick,stats:async()=>({...await store.stats(),...(store.tacticalStats?{tactical:await store.tacticalStats()}:{}),last,unsaved:!!unsaved||!!onlineUnsaved}),exportUnsaved:()=>unsaved?new Blob([JSON.stringify(pack(unsaved))],{type:'application/json'}):onlineUnsaved?new Blob([JSON.stringify(onlineUnsaved.archive)],{type:'application/json'}):null,pause(on){storage.setItem('pokeca-learning-paused',on?'yes':'no');if(on){allowed=false;controller?.abort();stopReview?.();stopTacticalWork();stopSupplementTimer();current=null;tentative=null;}else scheduleTactical();}});
}

// Finished Pro matches only. Every branch is rebuilt from the same observation.
// Never replay with real hidden zones, live coins, or a shared mutable game.
function publicBranch(engine,d,action){
 const g=clone(d.observation);
 for(const p of g.players){
  for(const [zone,n] of [['deck',p.deckCount],['prizeCards',p.prizes],['hand',p.handCount]]){
   if(zone==='hand'&&p.id===d.actor)continue;
   if(!int(n,60))return null;
   p[zone]=Array.from({length:n},(_,i)=>({id:'opaque:'+p.id+zone+i,kind:'unknown'}));
  }
  let index=0;
  if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(slot=>slot?p.prizeCards[index++].id:null);
 }
 g.referenceRngState=173;
 const port=engine.createUIPort({getGame:()=>g});
 const r=port.dispatch(d.actor,clone(action));
 if(!r.ok||g.referenceRngState!==173||
    (g.pendingReferenceChoice&&g.pendingReferenceChoice.kind!=='PROMOTE'))return null;
 const own=g.players.find(p=>p.id===d.actor),enemy=g.players.find(p=>p!==own);
 if(own.hand.some(c=>c.kind==='unknown')&&g.status!=='finished')return null;
 const measure=state=>boardValues(state,d);
 return {values:measure(g),lines:continuations(engine,d.observation,g,measure)};
}
function boardValues(g,d){
 const own=g.players.find(p=>p.id===d.actor),enemy=g.players.find(p=>p!==own);
 const before=d.observation.players.find(p=>p.id===d.actor);
 // Estimate a single ordinary attachment per side, never assume a hidden
 // evolution or a particular topdeck. Special energy is not proof of payment.
 function routes(mon){
  const cards=mon.energyCards||[];
  if(cards.some(e=>e.isSpecial))throw Error('unsupported energy');
  return (mon.attacks||[]).filter(a=>Array.isArray(a.cost)).map(a=>{
   const pool=cards.map(e=>e.energyType);
   let missing=0,neutral=0;
   for(const t of a.cost){
    if(['無','無色','C'].includes(t)){neutral++;continue;}
    const i=pool.indexOf(t);
    if(i<0)missing++;else pool.splice(i,1);
   }
   return {need:missing+Math.max(0,neutral-pool.length),damage:parseInt(a.damage,10)||0};
  });
 }
 const field=p=>[p.active,...p.bench].filter(Boolean);
 const ready=field(own).map(m=>Math.min(4,...routes(m).map(a=>a.need)));
 const preparation=ready.reduce((s,n,i)=>s+(4-n)*(i?1:2),0);
 const prizes=enemy.prizes-own.prizes+(g.pendingPrizeSelection?(g.pendingPrizeSelection.playerId===d.actor?1:-1)*g.pendingPrizeSelection.count:0);
 const damage=Math.max(0,...field(enemy).flatMap(routes).filter(a=>a.need<=1).map(a=>a.damage));
 const risk=g.status==='finished'?(g.winner==='you'?2:0):!own.active||damage>=own.active.hp-(own.active.damage||0)?2:damage>0?1:0;
 const spent=Math.max(0,before.hand.length-own.hand.length)+Math.max(0,own.discard.length-before.discard.length-
  Math.max(0,before.hand.length-own.hand.length));
 const next=ready.filter((n,i)=>n<=1&&(i||risk<2)).length;
 return [preparation,prizes,risk,spent,next].map(n=>Math.min(60,Math.max(-60,n)));
}
export function comparePublicMoves(d,engine,second){
 if(!engine||d.actor!=='ai'||!safeObservation(d.observation,d.actor)||!d.legal.some(a=>same(a,d.selected)))return null;
 const project=a=>{try{return publicBranch(engine,d,a);}catch{return null;}};
 if(d.legal.length<2)return null;
 const result=project(d.selected);
 if(!result)return null;
 const feature=a=>describeMove(d.observation,a,d.reason?.plan,engine);
 const profiles=[feature(d.selected)];
 const chosen=result.values,alternatives=[],paths=[result.lines];
 const others=d.legal.filter(a=>!same(a,d.selected)&&kinds.has(a.type));
 // Prioritize unique action types, the only alternatives the model can apply.
 const counts=new Map();
 for(const a of others)counts.set(a.type,(counts.get(a.type)||0)+1);
 others.sort((a,b)=>counts.get(a.type)-counts.get(b.type));
 if(second){
  const i=others.findIndex(a=>same(a,second));
  if(i>0)others.unshift(...others.splice(i,1));
 }
 for(const a of others.slice(0,8)){
  const trial=project(a);
  if(!trial)continue;
  paths.push(trial.lines);profiles.push(feature(a));
  alternatives.push([a.type,counts.get(a.type)===1&&a.type!==d.selected.type?1:0,...trial.values]);
  if(alternatives.length===4)break;
 }
 return alternatives.length?{chosen,alternatives,...(result.lines&&paths.slice(1).some(Boolean)?{paths,profiles}:{})}:null;
}
