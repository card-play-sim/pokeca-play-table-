// Human observations are not labels. Compare coarse common public context
// only, then generate independent same-state replay experiments.
import {validate} from './validate-summary.mjs';
import {schema2Human} from './human-public-analysis.mjs';
const allowed=new Set(['attach_energy','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','attack_turn']);
const actionType=t=>['attack','effect_attack'].includes(t)?'attack_turn':t;
const context=(a,b)=>[a[0],b[0],a.length-2,b.length-2];
const add=(map,key,choice,position,matchId,win)=>{
 const id=JSON.stringify([key,choice,position]),entry=map.get(id)||{context:key,choice,position,matches:new Map(),occurrences:0};
 entry.occurrences++;if(entry.matches.has(matchId)&&entry.matches.get(matchId)!==win)entry.matches.set(matchId,null);else if(!entry.matches.has(matchId))entry.matches.set(matchId,win);map.set(id,entry);
};
const stats=r=>({matches:[...r.matches.values()].filter(v=>typeof v==='boolean').length,wins:[...r.matches.values()].filter(Boolean).length,occurrences:r.occurrences});
export function humanExperiencePriorities(payloads,{regulation,engineVersion,aiVersion,minMatches=3}){
 const seen=new Set(),human=new Map(),ai=new Map();let humanMatches=0,aiMatches=0,concessions=0,invalid=0;
 for(const raw of payloads){
  let p;try{p=typeof raw==='string'?JSON.parse(raw):raw;}catch{invalid++;continue;}
  if(!validate(p)||p.regulation!==regulation||seen.has(p.matchId)){invalid++;continue;}
  seen.add(p.matchId);
  if(p.schema===3){
   if(p.ending==='concession'){concessions++;continue;} // Results cannot demonstrate strength.
   if(p.winner==='draw')continue;humanMatches++;
   for(const d of p.decisions){
    const type=actionType(d.chosenType),seat=d.actor==='host'?0:1;if(!allowed.has(type))continue;
    const t=d.selection[1],position=type==='attach_energy'&&t?.[0]===seat?(t[1]===0?'active':'bench'):null;
    add(human,context(d.before[seat],d.before[1-seat]),type,position,p.matchId,p.winner===d.actor);
   }
  }else {
   if(p.schema===2&&p.humanPublic&&['win','loss'].includes(p.ending)){
    humanMatches++;
    for(const {facts,context} of schema2Human(p)){
     if(context&&allowed.has(facts.action))add(human,context,facts.action,facts.targetPosition,p.matchId,p.ending==='loss');
    }
   }
   if(p.engineVersion!==engineVersion||p.aiVersion!==aiVersion||!['win','loss'].includes(p.ending))continue;
   aiMatches++;
   for(const d of p.decisions){
    if(!allowed.has(d.chosenType))continue;
    add(ai,[d.ownPrizes,d.opponentPrizes,d.ownBench,d.opponentBench],d.chosenType,d.attachment?.chosen?.position??null,p.matchId,p.ending==='win');
   }
  }
 }
 const queue=[];
 for(const h of human.values()){
  if(h.matches.size<minMatches)continue;
  for(const a of ai.values()){
   if(a.matches.size<minMatches||JSON.stringify(a.context)!==JSON.stringify(h.context))continue;
   if(a.choice===h.choice&&(a.choice!=='attach_energy'||!a.position||!h.position||a.position===h.position))continue;
   const H=stats(h),A=stats(a);
   if(H.matches<minMatches||A.matches<minMatches||H.wins/H.matches<=A.wins/A.matches)continue;
   queue.push({publicContext:h.context,baselineType:a.choice,humanType:h.choice,baselinePosition:a.position,humanPosition:h.position,human:H,ai:A,
    status:'hypothesis_only',priority:H.wins/H.matches-A.wins/A.matches,
    supportedForLearning:a.choice==='attach_energy'&&h.choice==='attach_energy'&&!!a.position&&!!h.position});
  }
 }
 queue.sort((a,b)=>b.priority-a.priority||b.human.matches-a.human.matches);
 return {humanMatches,aiMatches,concessions,invalid,queue:queue.slice(0,100),rule:'Public-context correlation only; no inferred human motive or direct policy update. Replay independently on legal tournament deck positions.'};
}
