'use strict';
// Review same-effect costs only. No hidden search result is evaluated.
const id=c=>c?.id||c?.cardId;
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
function reviewResources(q,chosen,services){
 const g=q?.observation,actor=g?.turnPlayer,legal=q?.legalActions;
 const out={known:false,reason:'nonpublic_or_pending',discard:null,supportSearch:null};
 if(!g?.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||g.pendingReferenceChoice||g.pendingPrizeSelection||!Array.isArray(legal)||
 Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return out;
 const own=g.players.find(p=>p.id===actor);
 if(!own?.active||!legal.some(a=>canonical(a)===canonical(chosen)))return out;
 out.known=true;out.reason='review_only';
 const source=a=>own.hand.find(c=>id(c)===a.cardId);
 const plan=a=>a.type==='use_ability'? [own.active,...own.bench].flatMap(c=>id(c)===a.sourceInstanceId?services.record(c)?.abilities||[]:[]).find(x=>x.effectId===a.abilityId)?.plan:services.record(source(a))?.mainPlan;
 const p=plan(chosen);
 if(!p)return out;
 if(chosen.type==='use_ability'&&p.commands?.includes('SEARCH_DECK')&&p.commands.includes('ADD_TO_HAND')){
  // A private search choice must be evaluated only when actually revealed
  // to its acting player. Never resolve opaque deck IDs against hidden cards.
  out.supportSearch={mechanic:p.mechanic,selectionCount:chosen.selections?.cards?.length||0,
   supporterSearch:p.mechanic==='MEOWTH_ENTRY',reason:'acquisition_purpose_not_proven_from_public_root'};
 }
 if(!['play_item','play_supporter'].includes(chosen.type)||!Array.isArray(chosen.selections?.discard)||!chosen.selections.discard.length||
 !p.commands?.includes('DISCARD')||p.discardAll)return out;
 const group=a=>canonical({...a,selections:{...a.selections,discard:undefined}});
 const key=group(chosen),alts=legal.filter(a=>a.type===chosen.type&&group(a)===key&&Array.isArray(a.selections?.discard)&&a.selections.discard.length===chosen.selections.discard.length);
 // The consumed trainer is excluded from all retained hand resource counts.
 const hand=own.hand.filter(c=>id(c)!==chosen.cardId);
 const ids=new Set(hand.map(id));
 function cost(a){
  const discard=a.selections.discard;
  if(new Set(discard).size!==discard.length||discard.some(x=>!ids.has(x)))return null;
  const spent=new Set(discard),left=hand.filter(c=>!spent.has(id(c)));
  const evolution=new Set(),energy=new Set(),reserve=new Set();
  for(const move of legal){
   if(move.type==='evolve'){
    const c=hand.find(c=>id(c)===move.cardId);
    if(c)evolution.add(id(c));
   }else if(move.type==='attach_energy'){
    const c=own.hand[move.cardIndex];
    if(c&&ids.has(id(c))&&services.basic(c)&&services.attachmentGain(own,move)>0)energy.add(id(c));
   }else if(move.type==='bench_basic'&&ids.has(move.cardId))reserve.add(move.cardId);
  }
  // Count a lost role only when every known equivalent in that role
  // is discarded. Equivalence uses printed species or basic energy type,
  // never a card-name-specific rule. Same species is not necessarily
  // identical mechanics: classify as a review hypothesis, not a safe move.
  const lost=(set,kind)=>{
   const groups=new Map();
   for(const c of hand.filter(c=>set.has(id(c)))){
    const k=kind==='energy'?c.energyType:c.species||c.name;
    if(!k)continue;
    const group=groups.get(k)||[];group.push(c);groups.set(k,group);
   }
   return [...groups.entries()].filter(([,cs])=>cs.every(c=>spent.has(id(c)))).map(([key])=>key);
  };
  const recovery=left.filter(c=>{const q=services.record(c)?.mainPlan;return q?.mechanic==='STRETCHER'||q?.zone==='discard'&&q.commands?.includes('ADD_TO_HAND');}).length;
  return {action:a,lostEvolution:lost(evolution,'pokemon'),lostEnergy:lost(energy,'energy'),lostReserve:lost(reserve,'pokemon'),visibleRecoveryCards:recovery};
 }
 const current=cost(chosen);if(!current)return out;
 const rows=alts.slice(0,128).map(cost).filter(Boolean);
 const dominates=x=>['lostEvolution','lostEnergy','lostReserve'].every(k=>x[k].length<=current[k].length)&&
 ['lostEvolution','lostEnergy','lostReserve'].some(k=>x[k].length<current[k].length)&&x.visibleRecoveryCards>=current.visibleRecoveryCards;
 out.discard={current,alternatives:rows.length,reviewCandidates:rows.filter(dominates),truncated:alts.length>128,
 qualification:'same action and search selections; known legal resource opportunities only; recovery is not verified, no causal advantage claim'};
 return out;
}
module.exports={reviewResources};
