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
function validateV1(o,allowEmpty=false){
 if(!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions'])||
    o.schema!==1||o.consent!==true||o.completed!==true||!id.test(o.matchId)||!/^([A-Z]\/){1,5}[A-Z]$/.test(o.regulation)||
    !hex.test(o.engineVersion)||!hex.test(o.aiVersion)||!ENDINGS.has(o.ending)||!Array.isArray(o.decisions)||(!allowEmpty&&!o.decisions.length)||o.decisions.length>300)return false;
 return o.decisions.every(d=>keys(d,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow'])&&
   PHASES.has(d.phase)&&int(d.turn,500)&&int(d.ownPrizes,6)&&int(d.opponentPrizes,6)&&int(d.ownBench,8)&&int(d.opponentBench,8)&&
   Array.isArray(d.legalTypes)&&d.legalTypes.length>=1&&d.legalTypes.length<=17&&d.legalTypes.every(t=>ACTIONS.has(t))&&new Set(d.legalTypes).size===d.legalTypes.length&&
   ACTIONS.has(d.chosenType)&&d.legalTypes.includes(d.chosenType)&&int(d.nextOwnPrizes,6)&&int(d.nextOpponentPrizes,6)&&WINDOWS.has(d.resultWindow));
}
// Caller has already checked the existing gate cookie and same-origin POST.
// Anonymous per-installation random ID is not an authentication credential.
// Schema 2 adds only whitelisted reason and generalized target features.
const reasons=new Set(['search_resources','draw_resources','avoid_next_loss','close_win','disrupt','prepare_attack','draw_before_evolution','develop_board','prepare_energy','gather_information','develop_backup','develop_or_restore','attack_and_develop','only_legal_action','teacher_choice','unknown','activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect','maintain_item_lock','compare_retreat_exchange','develop_energy_route','develop_evolution_route','evaluate_public_plan','validated_experience','verified_experience','private_disrupt','private_gust','private_keep_hand','private_draw_evolution','private_prize_choice']);
const feature=f=>keys(f,['role','position','energyCount'])&&['primary','secondary','other'].includes(f.role)&&['active','bench'].includes(f.position)&&int(f.energyCount,3);
const ONLINE_ACTIONS=new Set(['attach_energy','attach_tool','attack_turn','attack','effect_attack','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw','promote','switch_active','concede','other']);
const onlinePrint=n=>int(n,9999999);
const onlinePokemon=p=>p===null||Array.isArray(p)&&p.length>=3&&p.length<=63&&onlinePrint(p[0])&&int(p[1],9999)&&int(p[2],9999)&&p.slice(3).every(onlinePrint);
const onlineBoard=b=>Array.isArray(b)&&b.length===2&&b.every(s=>Array.isArray(s)&&s.length>=2&&s.length<=10&&int(s[0],6)&&onlinePokemon(s[1])&&s.slice(2).every(p=>p!==null&&onlinePokemon(p)));
function validateOnline(o){
 if(!keys(o,['schema','source','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','winner','totalActions','decisions'])||
 o.schema!==3||o.source!=='human_online'||o.consent!==true||o.completed!==true||!hex.test(o.matchId)||!/^([A-Z]\/){1,5}[A-Z]$/.test(o.regulation)||!hex.test(o.engineVersion)||!hex.test(o.aiVersion)||
 !['win','loss','draw','concession'].includes(o.ending)||!['host','guest','draw'].includes(o.winner)||!int(o.totalActions,200000)||!Array.isArray(o.decisions)||!o.decisions.length||o.decisions.length>300||o.decisions.length>o.totalActions)return false;
 if(o.ending==='win'&&o.winner!=='host'||o.ending==='loss'&&o.winner!=='guest'||o.ending==='draw'&&o.winner!=='draw'||o.ending==='concession'&&o.winner==='draw')return false;
 let seq=0;
 return o.decisions.every(d=>{
  if(!keys(d,['seq','actor','turn','chosenType','selection','before','after'])||!int(d.seq,o.totalActions)||d.seq<=seq||!['host','guest'].includes(d.actor)||!int(d.turn,500)||!ONLINE_ACTIONS.has(d.chosenType)||!onlineBoard(d.before)||!onlineBoard(d.after))return false;
  const s=d.selection;if(!Array.isArray(s)||s.length!==2||!onlinePrint(s[0])||!(s[1]===null||Array.isArray(s[1])&&s[1].length===2&&int(s[1][0],1)&&int(s[1][1],8)))return false;
  seq=d.seq;return true;
 });
}
function validHumanPublic(h){
 if(!keys(h,['totalActions','actions'])||!int(h.totalActions,200000)||!Array.isArray(h.actions)||h.actions.length>300||h.actions.length>h.totalActions)return false;
 const types=new Set([...ONLINE_ACTIONS,'play_active_basic','switch','force_switch']);
 const effects=new Set(['DAMAGE','HEAL','PLACE_DAMAGE_COUNTERS','MOVE_DAMAGE_COUNTERS','ATTACH_ENERGY','attach_energy','MOVE_ENERGY','SWITCH','FORCE_SWITCH','knockout','attach_tool','evolve','PREVENT_DAMAGE']);
 const position=p=>Array.isArray(p)&&p.length===3&&int(p[0],1)&&int(p[1],8)&&onlinePrint(p[2]);
 let seq=0;
 return h.actions.every(a=>{
  if(!keys(a,['seq','turn','type','card','move','targets','effectCount','effects'])||!int(a.seq,200000)||a.seq<=seq||!int(a.turn,500)||!types.has(a.type)||!onlinePrint(a.card)||
   !(a.move===null||int(a.move,63)&&a.card>0&&['attack','attack_turn','effect_attack','use_ability'].includes(a.type))||
   !Array.isArray(a.targets)||a.targets.length>18||!a.targets.every(position)||
   !int(a.effectCount,200000)||!Array.isArray(a.effects)||a.effects.length>64||a.effects.length>a.effectCount||
   !a.effects.every(e=>Array.isArray(e)&&e.length===5&&effects.has(e[0])&&(e[1]===null||position(e[1]))&&(e[2]===null||position(e[2]))&&(e[1]!==null||e[2]!==null)&&int(e[3],9999)&&onlinePrint(e[4])))return false;
  seq=a.seq;return true;
 });
}
function validPriority(p,legal){
 return Array.isArray(p)&&p.length===4&&(p[3]===null||Array.isArray(p[3])&&p[3].length===3&&
   Array.isArray(legal)&&legal.includes(p[3][0])&&legal.includes(p[3][1])&&[0,1].includes(p[3][2]))&&['avoid_reply','win_now','approved_order','forced','public_rank','override','unknown'].includes(p[0])&&
  Array.isArray(legal)&&(p[1]===null||legal.includes(p[1]))&&(p[2]===null||Array.isArray(p[2])&&p[2].length===2&&p[2].every(n=>int(n,60)));
}
function validLine(v){
 return Array.isArray(v)&&v.length===9&&v.every(Number.isInteger)&&Math.abs(v[0])<=40&&Math.abs(v[1])<=12&&
  v[2]>=-2&&v[2]<=3&&Math.abs(v[3])<=60&&Math.abs(v[4])<=60&&[-1,0,1,2].includes(v[5])&&
  int(v[6],4)&&int(v[7],4)&&v[8]>0&&int(v[8],16)&&(v[5]!==0||v[6]&&v[7]&&v[8]>=3);
}
function validComparison(c,legal){
 const scores=v=>Array.isArray(v)&&v.length===5&&v.every(Number.isInteger)&&
  v[0]>=0&&v[0]<=40&&Math.abs(v[1])<=6&&v[2]>=0&&v[2]<=2&&v[3]>=0&&v[3]<=60&&v[4]>=0&&v[4]<=9;
 const paths=Object.hasOwn(c||{},'paths'),profiles=Object.hasOwn(c||{},'profiles');
 const limits=[10,4,15,3,5,2,3,3,1,1,2,1];
 if(profiles&&(!paths||!Array.isArray(c.profiles)||c.profiles.length!==c.alternatives?.length+1||
    !c.profiles.every(v=>Array.isArray(v)&&v.length===limits.length&&v.every((n,i)=>int(n,limits[i])))))return false;
 return keys(c,['chosen','alternatives',...(profiles?['profiles']:[]),...(paths?['paths']:[])])&&scores(c.chosen)&&Array.isArray(legal)&&
  Array.isArray(c.alternatives)&&c.alternatives.length>0&&c.alternatives.length<=8&&
  (!paths||Array.isArray(c.paths)&&c.paths.length===c.alternatives.length+1&&c.paths[0]!==null&&
    c.paths.every(pair=>pair===null||Array.isArray(pair)&&pair.length===2&&pair.every(validLine)))&&
  c.alternatives.every(a=>Array.isArray(a)&&legal.includes(a[0])&&[0,1].includes(a[1])&&scores(a.slice(2)));
}
// Full-information blocks (2026-12-28 policy): opening carries both deck
// lists, both prize sets, starting hands and the prebattle analysis; ids
// identifies the card and target of every kept decision plus its
// full-information flag; trace carries turn-boundary board snapshots.
// Unknown keys stay rejected; these keys are shape-checked when present.
const printValue=n=>int(n,9999999);
const CLASS_CODES=new Set(['basic_pattern','composite_pattern','board_condition','unparsed_text','unconnected','unknown_pattern','unknown_composite','unregistered']);
function validOpeningAnalysis(s){
 if(s===null)return true;
 if(!keys(s,['axes','noAttack','effects','routes']))return false;
 if(!Array.isArray(s.axes)||s.axes.length!==2||!s.axes.every(printValue))return false;
 if(!Array.isArray(s.noAttack)||s.noAttack.length>60||!s.noAttack.every(n=>printValue(n)&&n>0))return false;
 if(s.effects!==null){
  if(!Array.isArray(s.effects)||s.effects.length>80)return false;
  for(const e of s.effects){
   if(!Array.isArray(e)||e.length!==4||!printValue(e[0])||e[0]<=0||!int(e[1],2))return false;
   if(!Array.isArray(e[2])||e[2].length>4||!e[2].every(c=>CLASS_CODES.has(c)))return false;
   if(!Array.isArray(e[3])||e[3].length>8||!e[3].every(c=>typeof c==='string'&&c.length>=1&&c.length<=40))return false;
  }
 }
 if(!Array.isArray(s.routes)||s.routes.length>24)return false;
 for(const r of s.routes){
  if(!Array.isArray(r)||r.length!==5||!printValue(r[0])||r[0]<=0||!int(r[1],7)||
     !Array.isArray(r[2])||r[2].length>5||!r[2].every(t=>typeof t==='string'&&t.length>=1&&t.length<=8)||
     !int(r[3],9999)||!int(r[4],5))return false;
 }
 return true;
}
function validOpening(o){
 if(!keys(o,['decks','prizes','analysis',...(Object.hasOwn(o,'hands')?['hands']:[])]))return false;
 const deckPairs=d=>Array.isArray(d)&&d.length>=1&&d.length<=60&&d.every(p=>Array.isArray(p)&&p.length===2&&printValue(p[0])&&p[0]>0&&int(p[1],60)&&p[1]>=1)&&d.reduce((n,p)=>n+p[1],0)===60&&new Set(d.map(p=>p[0])).size===d.length;
 if(!Array.isArray(o.decks)||o.decks.length!==2||!o.decks.every(deckPairs))return false;
 if(!Array.isArray(o.prizes)||o.prizes.length!==2||!o.prizes.every(s=>Array.isArray(s)&&s.length===6&&s.every(n=>printValue(n)&&n>0)))return false;
 if(Object.hasOwn(o,'hands')&&(!Array.isArray(o.hands)||o.hands.length!==2||!o.hands.every(s=>Array.isArray(s)&&s.length<=30&&s.every(n=>printValue(n)&&n>0))))return false;
 if(!Array.isArray(o.analysis)||o.analysis.length!==2||!o.analysis.every(validOpeningAnalysis))return false;
 return true;
}
function validIds(ids,count){
 if(!keys(ids,['card','target','priv']))return false;
 if(!Array.isArray(ids.card)||!Array.isArray(ids.target)||!Array.isArray(ids.priv))return false;
 if(ids.card.length!==count||ids.target.length!==count||ids.priv.length!==count)return false;
 const target=t=>t===null||Array.isArray(t)&&t.length===3&&int(t[0],1)&&int(t[1],8)&&printValue(t[2]);
 return ids.card.every(printValue)&&ids.target.every(target)&&ids.priv.every(n=>int(n,2));
}
function validTrace(t){
 if(!Array.isArray(t)||!t.length||t.length>100)return false;
 const mon=m=>m===null||Array.isArray(m)&&m.length===4&&printValue(m[0])&&m[0]>0&&int(m[1],99)&&int(m[2],999)&&printValue(m[3]);
 const side=s=>Array.isArray(s)&&s.length>=2&&s.length<=10&&int(s[0],6)&&s.slice(1).every(mon);
 return t.every(s=>Array.isArray(s)&&s.length===4&&int(s[0],500)&&int(s[1],1)&&side(s[2])&&side(s[3]));
}
function validExactProfile(v){const limits=[10,4,15,3,5,2,3,3,1,1,2,1];return Array.isArray(v)&&v.length===limits.length&&v.every((n,i)=>int(n,limits[i]));}
function validExactPair(pair){
 if(!Array.isArray(pair)||pair.length!==3)return false;
 const [from,to,proof]=pair;
 if(!validExactProfile(from)||!validExactProfile(to))return false;
 if(from[0]<1||from[0]>8||from[0]===4||to[0]<1||to[0]>8||JSON.stringify(from)===JSON.stringify(to))return false;
 if(!Array.isArray(proof)||proof.length!==2)return false;
 return proof.every(s=>Array.isArray(s)&&s.length===2&&[1,2].includes(s[0])&&Array.isArray(s[1])&&s[1].length<=6&&
  s[1].every(m=>Array.isArray(m)&&m.length===3&&int(m[0],10)&&int(m[1],1)&&Number.isSafeInteger(m[2])&&m[2]!==0&&Math.abs(m[2])<=10000)&&
  (s[0]!==2||s[1].some(m=>m[2]>0)));
}
// Bundled exact-evidence block (design-567 port): same-board comparison
// pairs measured on the terminal from earlier matches, carried inside an
// ordinary schema-2 record. No dedicated route or table. The numeric
// caps are provisional (design §7.1): 32 pairs and 4096 serialized bytes
// per block, the values verified in PR #582.
function validExact(x){
 if(!keys(x,['v','groups'])||x.v!==1||!Array.isArray(x.groups)||!x.groups.length||x.groups.length>8)return false;
 let pairs=0;
 for(const g of x.groups){
  if(!keys(g,['src','eng','base','decks','pairs','bad'])||!hex.test(g.src)||!hex.test(g.eng)||!hex.test(g.base))return false;
  if(!Array.isArray(g.decks)||g.decks.length!==2||!g.decks.every(d=>hex.test(d)))return false;
  if(!Array.isArray(g.pairs)||!g.pairs.length||!g.pairs.every(validExactPair))return false;
  if(!Array.isArray(g.bad)||new Set(g.bad).size!==g.bad.length||!g.bad.every(i=>int(i,g.pairs.length-1)))return false;
  pairs+=g.pairs.length;if(pairs>32)return false;
 }
 return JSON.stringify(x).length<=4096;
}
export function validateExactSupplement(o){
 return !!keys(o,['kind','v','consent','chunk','group'])&&o.kind==='exact_supplement'&&o.v===1&&o.consent===true&&int(o.chunk,31)&&validExact({v:1,groups:[o.group]});
}
export function validate(o){
 if(o?.schema===3)return validateOnline(o);
 if(o?.schema===1)return validateV1(o);
 const human=Object.hasOwn(o||{},'humanPublic');
 const extra=['opening','ids','trace','exact'].filter(k=>Object.hasOwn(o||{},k));
 if(o?.schema!==2||!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions',...(human?['humanPublic']:[]),...extra])||!Array.isArray(o.decisions)||o.decisions.length>300||human&&!validHumanPublic(o.humanPublic))return false;
 if(extra.includes('opening')&&!validOpening(o.opening))return false;
 if(extra.includes('ids')&&!validIds(o.ids,o.decisions.length))return false;
 if(extra.includes('trace')&&!validTrace(o.trace))return false;
 if(extra.includes('exact')&&!validExact(o.exact))return false;
 const base=[];
 for(const x of o.decisions){
  if(!keys(x,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow','reasonCode','attachment',...(Object.hasOwn(x||{},'priority')?['priority']:[]),...(Object.hasOwn(x||{},'comparison')?['comparison']:[])])||!reasons.has(x.reasonCode))return false;
  if(Object.hasOwn(x,'priority')&&!validPriority(x.priority,x.legalTypes))return false;
  if(Object.hasOwn(x,'comparison')&&!validComparison(x.comparison,x.legalTypes))return false;
  if(x.attachment!==null){
   if(x.chosenType!=='attach_energy'||!keys(x.attachment,['chosen','alternatives'])||!feature(x.attachment.chosen)||!Array.isArray(x.attachment.alternatives)||x.attachment.alternatives.length>8||!x.attachment.alternatives.every(feature))return false;
  }
  const {reasonCode,attachment,comparison,priority,...d}=x;base.push(d);
 }
 const {humanPublic,opening,ids,trace,exact,...legacy}=o;
 return validateV1({...legacy,schema:1,decisions:base},!!humanPublic?.actions.length);
}
