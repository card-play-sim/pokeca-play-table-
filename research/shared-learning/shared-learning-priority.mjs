// Read sanitized match summaries offline (or from D1 in a private admin job).
// These observations select replay experiments; they are NOT training labels.
import {validate} from './validate-summary.mjs';
const allowed=new Set(['attach_energy','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','attack_turn']);
export function priorities(payloads,{regulation,engineVersion,aiVersion}){
 const stats=new Map(),seen=new Set();let discarded=0,accepted=0;
 for(const raw of payloads){
  let p;try{p=typeof raw==='string'?JSON.parse(raw):raw;}catch{discarded++;continue;}
  if(!validate(p)||p.schema===3||p.regulation!==regulation||p.engineVersion!==engineVersion||p.aiVersion!==aiVersion||
   !['win','loss'].includes(p.ending)||seen.has(p.matchId)){discarded++;continue;}
  seen.add(p.matchId);accepted++;
  const inMatch=new Map();
  for(const d of p.decisions){
   if(!allowed.has(d.chosenType)||d.phase==='unknown')continue;
   const others=d.legalTypes.filter(t=>allowed.has(t)&&t!==d.chosenType);
   // Attachment targets can differ even when the action category is the same.
   if(d.chosenType==='attach_energy'&&(p.schema===1||d.attachment?.alternatives?.length))others.push('attach_energy');
   for(const alt of others){
    const detail=d.chosenType==='attach_energy'&&alt==='attach_energy'&&p.schema===2?d.attachment:null;
    const reasonCode=p.schema===2?d.reasonCode:'unknown';
    const id=JSON.stringify([d.phase,d.chosenType,alt,reasonCode,detail]);
    const a=inMatch.get(id)||{phase:d.phase,chosenType:d.chosenType,alternativeType:alt,reasonCode,detail,occurrences:0,visiblePrizeLoss:0,visiblePrizeGain:0};
    a.occurrences++;
    if(d.resultWindow==='immediate'){
     a.visiblePrizeLoss+=Math.max(0,d.opponentPrizes-d.nextOpponentPrizes);
     a.visiblePrizeGain+=Math.max(0,d.ownPrizes-d.nextOwnPrizes);
    }
    inMatch.set(id,a);
   }
  }
  for(const [id,a] of inMatch){
   const s=stats.get(id)||{phase:a.phase,chosenType:a.chosenType,alternativeType:a.alternativeType,reasonCode:a.reasonCode,detail:a.detail,lossMatches:0,winMatches:0,occurrences:0,visiblePrizeLoss:0,visiblePrizeGain:0};
   s[p.ending==='loss'?'lossMatches':'winMatches']++;
   s.occurrences+=a.occurrences;s.visiblePrizeLoss+=a.visiblePrizeLoss;s.visiblePrizeGain+=a.visiblePrizeGain;stats.set(id,s);
  }
 }
 const queue=[...stats.values()].filter(a=>a.lossMatches>0).sort((a,b)=>
   (b.lossMatches/(b.lossMatches+b.winMatches+2))-(a.lossMatches/(a.lossMatches+a.winMatches+2))||b.lossMatches-a.lossMatches||a.chosenType.localeCompare(b.chosenType));
 return {accepted,discarded,queue,rule:'Correlation only. Re-run eligible legal choices from independent public replay before learning; do not directly penalize an action.'};
}
// At most one bounded read per private research batch; no client-visible API,
// no writes, no private card data, no scan during gameplay.
export async function readRecentSummaries(db,{regulation,engineVersion,aiVersion,limit=200}){
 if(!/^([A-Z]\/){1,5}[A-Z]$/.test(regulation)||![engineVersion,aiVersion].every(x=>/^[a-f0-9]{64}$/.test(x)))throw Error('invalid version');
 if(!Number.isInteger(limit)||limit<1||limit>1000)throw Error('invalid batch limit');
 const reply=await db.prepare('SELECT payload FROM learning_matches WHERE regulation=? AND engine_version=? AND ai_version=? ORDER BY created_day DESC, match_id DESC LIMIT ?').bind(regulation,engineVersion,aiVersion,limit).all();
 return priorities((reply.results||[]).map(x=>x.payload),{regulation,engineVersion,aiVersion});
}
