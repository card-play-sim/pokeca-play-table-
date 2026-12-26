import {continuations} from './pro-continuation.mjs';
// Automatic private-group recording; data-only learning; no external endpoints.
import {feature as attachFeature,safeObservation,describeMove} from './learning-policy-runtime.mjs';
import {onlineLearningId} from './learning-online.mjs';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safe=k=>!['__proto__','constructor','prototype'].includes(String(k));
const clone=x=>JSON.parse(JSON.stringify(x));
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
function fitHuman(payload,full){
 // Reserve up to half of the envelope for human actions when AI comparisons
 // compete for space. Keep both ends of the match, not just opening turns.
 const human={totalActions:full.totalActions,actions:[]};payload.humanPublic=human;
 const available=full.actions;
 const indices=Array.from({length:Math.min(300,available.length)},(_,i)=>i%2===0?Math.floor(i/2):available.length-1-Math.floor(i/2));
 if(available.length<=300){
  human.actions=available;
  if(bytes(payload)<=32768)return;
  human.actions=[];
 }
 while(available.length&&payload.decisions.length>1&&bytes(payload)>16384)payload.decisions.pop();
 // First retain action identity and public targets. Only then fill the
 // remaining bytes with effects, so an unusually complex turn cannot
 // crowd out the other turns. Effect count explicitly marks partial rows.
 for(const i of indices){
  human.actions.push({...available[i],effects:[]});
  if(bytes(payload)>26000&&human.actions.length>1){human.actions.pop();break;}
 }
 for(let j=0;j<human.actions.length;j++){
  const entry=human.actions[j];
  for(const effect of available[indices[j]].effects){
   entry.effects.push(effect);
   if(bytes(payload)>32768){entry.effects.pop();break;}
  }
 }
 human.actions.sort((a,b)=>a.seq-b.seq);
}
export async function summarize(record,engine=globalThis.Pokeca){
 const decisions=[];
 for(const d of record.decisions){
  const o=d.observation,actor=d.actor,own=o.players.find(p=>p.id===actor),other=o.players.find(p=>p.id!==actor);
  // Only sanitized observations, in both modes; neither opponent hand/deck/prizes nor RNG may leave.
  if(!own||!other||other.hand?.length||other.deck?.length||other.prizeCards?.length||other.strategyDeckProfile||Object.hasOwn(o,'referenceRngState'))continue;
  const legalTypes=[...new Set(d.legal.map(kind))].sort(),chosenType=kind(d.selected),after=d.after?.players;
  if(!legalTypes.includes(chosenType)||!after)continue;
  const a=after.find(p=>p.id===actor),b=after.find(p=>p.id!==actor);
  const phase=phases.has(d.reason?.phase)?d.reason.phase:'unknown';
  const reason=d.reason?.attachment?.reason||d.reason?.reason;
  const base={phase,turn:o.turnNumber,ownPrizes:own.prizes,opponentPrizes:other.prizes,ownBench:own.bench?.length||0,opponentBench:other.bench?.length||0,legalTypes,chosenType,nextOwnPrizes:a?.prizes,nextOpponentPrizes:b?.prizes,resultWindow:'immediate'};
  if(!int(base.turn,500)||!['ownPrizes','opponentPrizes','nextOwnPrizes','nextOpponentPrizes'].every(k=>int(base[k],6))||!int(base.ownBench,8)||!int(base.opponentBench,8))continue;
  const selected=chosenType==='attach_energy'?attachFeature(o,actor,d.selected,d.reason):null;
  const alternatives=selected?[...new Map(d.legal.filter(x=>x!==d.selected&&x.type==='attach_energy'&&x.cardIndex===d.selected.cardIndex).map(x=>attachFeature(o,actor,x,d.reason)).filter(x=>x&&JSON.stringify(x)!==JSON.stringify(selected)).map(x=>[JSON.stringify(x),x])).values()].slice(0,8):[];
  const order={},pro=record.aiVersion.startsWith('pro:');
  const basis=pro?priority(d,legalTypes,engine,order):null;
  const comparison=pro?comparePublicMoves(d,engine,order.second):null;
  decisions.push({...base,...(basis?{priority:basis}:{}),...(comparison?{comparison}:{}),reasonCode:reasons.has(reason)?reason:'unknown',attachment:selected?{chosen:selected,alternatives}:null});
  if(decisions.length>=300)break;
 }
 const payload={schema:2,consent:true,completed:true,matchId:await sha('learning:'+record.matchId+':'+record.engineVersion),regulation:record.regulation,engineVersion:record.engineVersion,aiVersion:await sha(record.aiVersion),ending:record.ending==='concede'?'concession':record.winner==='ai'?'win':record.winner==='you'?'loss':record.winner==null?'draw':'unknown',decisions};
 // Preserve late-game decisions ahead of lower-priority branches.
 if(enc.encode(JSON.stringify(payload)).length>32768){
  for(const d of decisions){
   const c=d.comparison;
   if(c?.paths){c.alternatives.splice(2);c.paths.splice(3);c.profiles?.splice(3);}
  }
 }
 while(decisions.length&&bytes(payload)>32768)decisions.pop();
 if(record.humanPublic)fitHuman(payload,record.humanPublic);
 while(decisions.length&&bytes(payload)>32768)decisions.pop();
 if(!decisions.length&&!payload.humanPublic?.actions.length)throw Error('共有できる判断記録がありません');
 return payload;
}
export function openLearningStore(indexedDB){
 const opening=new Promise((resolve,reject)=>{const r=indexedDB.open('pokeca-private-learning-v1',1);r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('records',{keyPath:'id'});db.createObjectStore('meta',{keyPath:'id'}).put({id:'total',archiveBytes:0,reserveBytes:0,pendingBytes:0,count:0,pending:0});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別のタブを閉じてください'));});
 async function tx(mode,fn){const db=await opening;return new Promise((resolve,reject)=>{const t=db.transaction(['records','meta'],mode);let v;fn(t,x=>v=x);t.oncomplete=()=>resolve(v);t.onabort=()=>reject(t.error||Error('保存停止'));t.onerror=()=>reject(t.error);});}
 return {
  save:(row,limits={archive:CAP,pending:PENDING_CAP})=>tx('readwrite',(t,done)=>{
   const r=t.objectStore('records'),m=t.objectStore('meta'),existing=r.get(row.id),totals=m.get('total');
   totals.onsuccess=()=>{if(existing.result){done('duplicate');return;}const x=totals.result;
    const overflow=(x.reserveBytes||0)>0||x.archiveBytes+row.blob.size>limits.archive;
    if(x.pendingBytes+row.bytes>limits.pending||overflow&&(x.reserveBytes||0)+row.blob.size>(limits.reserve??PENDING_CAP)){done('full');return;}
    r.add({...row,reserve:overflow});if(overflow)x.reserveBytes=(x.reserveBytes||0)+row.blob.size;else x.archiveBytes+=row.blob.size;x.pendingBytes+=row.bytes;x.count++;x.pending++;m.put(x);done('queued');};
  }),
  pending:(limit=10)=>tx('readonly',(t,done)=>{const rows=[],r=t.objectStore('records').openCursor();r.onsuccess=()=>{const c=r.result;if(!c||rows.length>=limit){done(rows);return;}if(c.value.payload)rows.push({id:c.value.id,payload:c.value.payload,review:c.value.review});c.continue();};}),
  ack:id=>tx('readwrite',(t,done)=>{const r=t.objectStore('records'),m=t.objectStore('meta'),q=r.get(id),s=m.get('total');s.onsuccess=()=>{if(q.result?.payload){const row=q.result,x=s.result;x.pendingBytes-=row.bytes;x.pending--;row.payload=null;row.bytes=0;r.put(row);m.put(x);}done(true);};}),
  stats:()=>tx('readonly',(t,done)=>{const r=t.objectStore('meta').get('total');r.onsuccess=()=>done(r.result);}),
  archive:id=>tx('readonly',(t,done)=>{const q=t.objectStore('records').get(id);q.onsuccess=()=>done(q.result?.blob??null);})
 };
}
function deviceId(storage){
 let id=storage.getItem('pokeca-learning-device-v1');if(!/^[a-f0-9]{64}$/.test(id||'')){id=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');storage.setItem('pokeca-learning-device-v1',id);}return id;
}
export function createLearningClient({store,storage,origin,fetcher=fetch,idle,now=Date.now}){
 let onlinePending=null,onlineUnsaved=null;
 let allowed=false,localAllowed=storage.getItem('pokeca-learning-group-enabled')==='yes',current=null,unsaved=null,finishing=false,flushing=false,tentative=null,controller=null,nextTry=0,last='準備中';
 const paused=()=>storage.getItem('pokeca-learning-paused')==='yes';
 async function request(path,options={}){
  const u=new URL('/api/learning/'+path,origin);
  return fetcher(u,{credentials:'same-origin',cache:'no-store',redirect:'error',...options});
 }
 async function authorize(){
  if(!idle()||paused()){allowed=false;return false;}
  try{const r=await request('status',{method:'GET',signal:AbortSignal.timeout(1500)});const body=r.status===200?await r.json():null;allowed=idle()&&r.status===200&&body?.enabled===true&&body?.schema===2;if(allowed){localAllowed=true;storage.setItem('pokeca-learning-group-enabled','yes');}else if([200,401,403,503].includes(r.status)){localAllowed=false;storage.removeItem('pokeca-learning-group-enabled');last='共有停止';}return allowed;}
  catch{allowed=false;last='接続待ち';return false;}
 }
 let stopReview=null;
 function begin(session,engineVersion,aiVersion){
  stopReview?.();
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
   if(typeof readResearch==='function'){const log=readResearch();if(log?.matchId!==session)throw Error('対戦ログ不一致');record.humanPublic=extractHumanPublic(log);}
   // Commit before analysis. The archive remains queued on closure or
   // interruption, and a new game does not wait for a rollout.
   const review=record.aiVersion.startsWith('pro:')&&record.ending!=='concede'&&
    typeof Worker!=='undefined'&&!!store.archive&&record.decisions.some(d=>d.legal.length>1);
   const payload=await summarize(record,typeof Worker==='undefined'?globalThis.Pokeca:null),blob=await new Response(new Blob([JSON.stringify(pack(record))]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
   if(blob.size>MAX_RECORD)throw Error('1戦の端末保存上限');
   const result=await store.save({id:payload.matchId,blob,payload,review,bytes:review?32768:enc.encode(JSON.stringify(payload)).length});
   if(result==='full'){last='端末容量上限・未保存記録あり';return;}
   unsaved=null;last='端末保存済み';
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
    const status=await store.save({id:payload.matchId,blob,payload,bytes:enc.encode(JSON.stringify(payload)).length});
    if(status==='full'){last='端末容量上限・未保存の通信対戦あり';return false;}
    onlineUnsaved=null;last='通信対戦の端末保存済み';return true;
   }catch(e){last='通信対戦記録停止：'+String(e?.message||e);return false;}
   finally{onlinePending=null;}
  })();
  return onlinePending;
 }
 async function reviewRow(row){
  const blob=await store.archive(row.id);
  if(!blob||!idle()||paused())return null;
  const build=globalThis.PokecaMobileBuild;
  return new Promise(resolve=>{
   const worker=new Worker(new URL('./pro-continuation-worker.mjs?build='+build,import.meta.url),{type:'module'});
   const finish=value=>{clearInterval(check);clearTimeout(deadline);worker.terminate();stopReview=null;resolve(value);};
   stopReview=()=>finish(null);
   const check=setInterval(()=>{if(!idle()||paused())finish(null);},100);
   const deadline=setTimeout(stopReview,180000);
   worker.onerror=stopReview;
   worker.onmessage=({data})=>finish(data?.matchId===row.id&&data.engineVersion===row.payload.engineVersion&&
     data.aiVersion===row.payload.aiVersion?data:null);
   worker.postMessage({build,blob});
  });
 }
 async function flush(){
  if(!idle()||flushing||paused()||now()<nextTry)return {sent:0,status:'paused'};
  flushing=true;let sent=0;
  try{
   const pending=await store.pending();if(!pending.length)return {sent,status:'empty'};
   if(!await authorize())return {sent,status:'not-authorized'};
   for(const row of pending){
    if(!idle()||paused()||!allowed)return {sent,status:'paused'};
    if(row.review){
     const payload=await reviewRow(row);
     if(!payload||!idle()||paused())return {sent,status:'retained'};
     row.payload=payload;
    }
    controller=new AbortController();
    let r;
    try{r=await request('records',{method:'POST',headers:{'Content-Type':'application/json','X-Pokeca-Learning-Device':deviceId(storage)},body:JSON.stringify(row.payload),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(2500)])});}
    catch{nextTry=now()+300000;last='通信待ち・端末保持';return {sent,status:'retained'};}
    finally{controller=null;}
    if((r.status===200||r.status===201)){
     let body;try{body=await r.json();}catch{return {sent,status:'retained'};}
     if(!['duplicate','stored'].includes(body?.status))return {sent,status:'retained'};
     await store.ack(row.id);sent++;last='DB保存済み';continue;
    }
    if(r.status===429||r.status===507){nextTry=now()+3600000;last='DB上限・端末保持';}
    else if(r.status===401||r.status===403){allowed=false;last='認証待ち・端末保持';}
    else{nextTry=now()+300000;last='DB接続待ち・端末保持';}
    return {sent,status:'retained'};
   }
   return {sent,status:'ok'};
  }finally{flushing=false;}
 }
 return Object.freeze({authorize,begin,checkpoint,restore,capture,confirmed,finish,finishOnline,flush,stats:async()=>({...await store.stats(),last,unsaved:!!unsaved||!!onlineUnsaved}),exportUnsaved:()=>unsaved?new Blob([JSON.stringify(pack(unsaved))],{type:'application/json'}):onlineUnsaved?new Blob([JSON.stringify(onlineUnsaved.archive)],{type:'application/json'}):null,pause(on){storage.setItem('pokeca-learning-paused',on?'yes':'no');if(on){allowed=false;controller?.abort();current=null;tentative=null;}}});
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
