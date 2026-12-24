// Same bounded allowlist as the deployed learning record route.
const ACTIONS=new Set(['attach_energy','attach_tool','attack_turn','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw','other']);
const PHASES=new Set(['setup','exchange','closeout','unknown']);
const WINDOWS=new Set(['immediate','between_decisions','unknown']);
const ENDINGS=new Set(['win','loss','draw','concession','unknown']);
const hex=/^[a-f0-9]{64}$/;
const id=/^[A-Za-z0-9_-]{12,80}$/;
const int=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const keys=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k));
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
function validateV1(o){
 if(!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions'])||
    o.schema!==1||o.consent!==true||o.completed!==true||!id.test(o.matchId)||!/^([A-Z]\/){1,5}[A-Z]$/.test(o.regulation)||
    !hex.test(o.engineVersion)||!hex.test(o.aiVersion)||!ENDINGS.has(o.ending)||!Array.isArray(o.decisions)||!o.decisions.length||o.decisions.length>300)return false;
 return o.decisions.every(d=>keys(d,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow'])&&
   PHASES.has(d.phase)&&int(d.turn,500)&&int(d.ownPrizes,6)&&int(d.opponentPrizes,6)&&int(d.ownBench,8)&&int(d.opponentBench,8)&&
   Array.isArray(d.legalTypes)&&d.legalTypes.length>=1&&d.legalTypes.length<=17&&d.legalTypes.every(t=>ACTIONS.has(t))&&new Set(d.legalTypes).size===d.legalTypes.length&&
   ACTIONS.has(d.chosenType)&&d.legalTypes.includes(d.chosenType)&&int(d.nextOwnPrizes,6)&&int(d.nextOpponentPrizes,6)&&WINDOWS.has(d.resultWindow));
}
// Caller has already checked the existing gate cookie and same-origin POST.
// Anonymous per-installation random ID is not an authentication credential.
// Schema 2 adds only whitelisted reason and generalized target features.
const reasons=new Set(['unknown','activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect','maintain_item_lock','compare_retreat_exchange','develop_energy_route','develop_evolution_route','evaluate_public_plan','validated_experience','verified_experience']);
const feature=f=>keys(f,['role','position','energyCount'])&&['primary','secondary','other'].includes(f.role)&&['active','bench'].includes(f.position)&&int(f.energyCount,3);
export function validate(o){
 if(o?.schema===1)return validateV1(o);
 if(o?.schema!==2||!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions'])||!Array.isArray(o.decisions)||o.decisions.length>300)return false;
 const base=[];
 for(const x of o.decisions){
  if(!keys(x,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow','reasonCode','attachment'])||!reasons.has(x.reasonCode))return false;
  if(x.attachment!==null){
   if(x.chosenType!=='attach_energy'||!keys(x.attachment,['chosen','alternatives'])||!feature(x.attachment.chosen)||!Array.isArray(x.attachment.alternatives)||x.attachment.alternatives.length>8||!x.attachment.alternatives.every(feature))return false;
  }
  const {reasonCode,attachment,...d}=x;base.push(d);
 }
 return validateV1({...o,schema:1,decisions:base});
}
