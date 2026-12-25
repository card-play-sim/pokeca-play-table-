// Human matches: canonical, verified public actions only. Never serialize the
// synchronized package, private cards, instance IDs, RNG, or deck names.
const enc=new TextEncoder();
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const ACTIONS=new Set(['attach_energy','attach_tool','attack_turn','attack','effect_attack','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw','promote','switch_active','concede']);
const int=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const number=(n,max)=>int(n,max)?n:0;
const print=c=>{const n=Number(c?.validationReference?.officialCardId??c?.officialCardId);return int(n,9999999)&&n>0?n:0;};
const cards=p=>[p.active,...(p.bench||[])].filter(Boolean);
function pokemon(c){
 if(!c)return null;
 return [print(c),number(c.damage,9999),number(c.hp,9999),...(c.energyCards||[]).slice(0,60).map(print)];
}
function board(state){
 return ['you','ai'].map(id=>{
  const p=state.players.find(p=>p.id===id);
  return [number(p.prizes,6),pokemon(p.active),...(p.bench||[]).slice(0,8).map(pokemon)];
 });
}
function publicCards(state){
 return state.players.flatMap(p=>[...cards(p),...(p.discard||[]),...cards(p).flatMap(c=>[...(c.energyCards||[]),...(c.tools||[])])]).filter(Boolean)
   .concat(state.stadium?.card?[state.stadium.card]:state.stadium?[state.stadium]:[]);
}
function actionFacts(entry,before,after){
 const a=entry.action,p=before.players.find(x=>x.id===entry.player);
 const id=a.cardId??a.sourceInstanceId??a.pokemonId??a.sourceId;
 const fromHand=Number.isInteger(a.cardIndex)&&['attach_energy','attach_tool','bench_basic','evolve','play_item','play_supporter','play_stadium'].includes(a.type)?p.hand?.[a.cardIndex]:null;
 // A hand card can be identified only if its exact instance now appears in a public zone.
 const revealed=publicCards(after).find(c=>c.id===(id??fromHand?.id));
 const visible=publicCards(before).find(c=>c.id===id);
 const played=print(revealed||visible);
 const targetId=a.targetInstanceId??a.targetId??(a.target==='active'?p.active?.id:Number.isInteger(a.target)?p.bench?.[a.target]?.id:Number.isInteger(a.benchIndex)?p.bench?.[a.benchIndex]?.id:null);
 let target=null;
 for(let side=0;side<2;side++){
  const x=before.players.find(p=>p.id===(side===0?'you':'ai'));
  const at=[x.active,...x.bench].findIndex(c=>c&&c.id===targetId);
  if(at>=0)target=[side,at];
 }
 return [played,target];
}
export async function onlineLearningId(pkg){
 return sha('human-online-v1:'+pkg.matchId+':'+pkg.initialHash);
}
export async function buildOnlineLearning(pkg,onlineBattle){
 if(pkg?.stage!=='finished'||!Array.isArray(pkg.actions)||!pkg.actions.length)throw Error('通信対戦未終了');
 const decisions=[];
 const replay=onlineBattle.replay(pkg,{capture:()=>true,observe(entry,before,after){
  decisions.push({seq:entry.seq,actor:entry.player==='you'?'host':'guest',turn:number(before.turnNumber,500),
   chosenType:ACTIONS.has(entry.action.type)?entry.action.type:'other',
   selection:actionFacts(entry,before,after),before:board(before),after:board(after)});
 }});
 if(!replay.finished||decisions.length!==pkg.actions.length)throw Error('通信対戦照合失敗');
 const ending=decisions.at(-1).chosenType==='concede'?'concession':replay.winner==='you'?'win':replay.winner==='ai'?'loss':'draw';
 const meta={schema:3,source:'human_online',consent:true,completed:true,matchId:await onlineLearningId(pkg),
  // Online peers share a verified protocol and catalog—not necessarily the
  // exact release bundle. Deterministic version keeps the same match deduped.
  regulation:'H/I/J',engineVersion:await sha('online:'+pkg.engineContract+':'+pkg.catalogDigest),aiVersion:await sha('human-online-v1'),
  ending,winner:replay.winner==='you'?'host':replay.winner==='ai'?'guest':'draw',totalActions:decisions.length};
 const archive={...meta,decisions};
 // Preserve the whole public replay locally. Shared summary is bounded and
 // explicitly reports totalActions. Keep chronological prefix AND final
 // positions; no claim that a truncated sample is the entire game.
 const payload={...meta,decisions:[]};
 const max=Math.min(300,decisions.length);
 for(let i=0;i<max;i++){
  const index=i%2===0?Math.floor(i/2):decisions.length-1-Math.floor(i/2);
  payload.decisions.push(decisions[index]);payload.decisions.sort((a,b)=>a.seq-b.seq);
  if(enc.encode(JSON.stringify(payload)).length>32768){payload.decisions=payload.decisions.filter(d=>d.seq!==decisions[index].seq);break;}
 }
 if(!payload.decisions.length)throw Error('通信対戦共有容量上限');
 return {payload,archive};
}
