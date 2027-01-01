import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {validate,validateExactSupplement} from './validate-summary.mjs';
import {detectRecord} from './pro-detector.mjs';
import {readMatch} from './pro-matchread.mjs';
import {diffRecord,humanDiffEnabled,HUMAN_DIFF_WEIGHT,HUMAN_DIFF_CAP,HUMAN_DIFF_MIN_MATCHES} from './pro-humandiff.mjs';
import {proBoard,validProModel} from '../../ui/learning-policy-runtime.mjs';
import {LEARNING_RULES} from './learning-rules.mjs';
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const sha=x=>createHash('sha256').update(x).digest('hex');

// Human highlight material: human-highlights-*.json files kept next to
// the Muse-side learning runner (the runner points POKECA_HIGHLIGHTS_DIR
// at its own directory; the default is that same directory). Each file
// singles out the plays that decided one real match the human won, with
// a notability rank (1 = most decisive). The user approved the first
// file as learning material on 2026-12-28. A highlighted action that can
// be matched to a recorded humanPublic action of the same match (same
// seq, turn and type) receives extra support-map votes — still votes,
// never ground truth: the verification gate is unchanged and no vote
// can adopt anything by itself. The votes count toward the human
// support map, which ranks board rules and can propose a board rule
// from support alone (see the support-derived rules below); adoption
// still happens only through the verification gate in pro-cycle (the
// 10-game quick gate by default since 2026-12-28; the staged gate
// remains available via POKECA_GATE_MODE=staged).
// Files or actions that cannot be matched are reported in
// audit.highlights instead of being forced in.
// Plays the user personally designated as the noteworthy viewpoints
// (userDesignated: true — e.g. P9 energy distribution and P10 weakness
// targeting, added later with running ranks 9 and 10) outweigh every
// ordinary highlight regardless of their running rank: their
// viewpointRank, when present, is their priority, and otherwise they
// count as rank 1. Without this, the running-rank formula would give
// the user's own picks the lightest votes — the opposite of the intent.
const HIGHLIGHTS_DIR=process.env.POKECA_HIGHLIGHTS_DIR||'/home/hatch/workspace/goals/pokeca-play-table-ai/hidden_files';
let highlightIndex=null;
function loadHighlights(){
 if(highlightIndex)return highlightIndex;
 const byMatch=new Map(),notes=[];let files=0;
 try{
  for(const name of readdirSync(HIGHLIGHTS_DIR)){
   if(!/^human-highlights-.*\.json$/.test(name))continue;
   let data;try{data=JSON.parse(readFileSync(join(HIGHLIGHTS_DIR,name),'utf8'));}catch{notes.push(name+':unreadable');continue;}
   if(!Array.isArray(data?.highlights)){notes.push(name+':no-highlights');continue;}
   files++;
   const ids=[data.d1Record?.matchIdDigest,data.source?.matchId].filter(x=>typeof x==='string'&&x);
   if(!ids.length){notes.push(name+':no-match-id');continue;}
   const actions=new Map();
   for(const play of data.highlights)for(const a of play.actions||[])
    actions.set(a.seq+'|'+a.turn+'|'+a.type,{rank:play.rank,playId:play.playId,title:play.title,seq:a.seq,turn:a.turn,type:a.type,card:a.card,
     userDesignated:play.userDesignated===true,viewpointRank:typeof play.viewpointRank==='number'?play.viewpointRank:null});
   for(const id of ids)byMatch.set(id,{file:name,actions});
  }
 }catch{notes.push('directory-unreadable');}
 highlightIndex={byMatch,files,notes};
 return highlightIndex;
}
// The rank a highlight action is weighted by. Ordinary plays use their
// running rank; a user-designated play uses its viewpointRank when one
// is recorded and rank 1 otherwise, so the user's own viewpoints always
// weigh as the heaviest (rank-1) votes.
function effectiveRank(info){
 if(info.userDesignated)return Math.max(1,info.viewpointRank??1);
 return info.rank||8;
}

// Aggregate per match. Human intent is a hypothesis, never a legal menu.
const purpose=t=>({bench_basic:'develop_board',evolve:'advance_line',attach_energy:'fund_action',attack_turn:'attack',
 retreat:'switch',use_ability:'ability',play_supporter:'support',play_item:'item',play_stadium:'stadium',attach_tool:'tool'}[t]||'unknown');
const bump=(m,k)=>m[k]=(m[k]||0)+1;
// Absolute score is not an adoption decision. Neither a prize deficit nor
// greater exposure to a reply can be offset by extra setup points.
export function quality([ready,margin,risk,spent,next]){
 return 2*ready+12*margin-6*risk-spent+3*next;
}
// A vote needs two genuinely distinct continuations. A match result
// labels the audit only, never the direction of the preference.
export function lineScore([ready,margin,danger,resources,damage,end]){
 if(end)return end===2?0:end*1000;
 return 2*ready+12*margin-8*danger+resources+damage;
}
export function verdict(chosen,other){
 if(!chosen||!other)return 0;
 const different=pair=>JSON.stringify(pair[0])!==JSON.stringify(pair[1]);
 if(!different(chosen)&&!different(other))return 0;
 const better=(x,y)=>x.every((v,i)=>lineScore(v)-lineScore(y[i])>=3&&
   (v[5]===1||v[5]!==-1&&v[1]>=y[i][1]&&v[2]<=y[i][2]));
 return better(chosen,other)?1:better(other,chosen)?-1:0;
}
// Contrast preferred and rejected features in the same public context.
// Count each match once per contrast; an inverse observation vetoes it.
function contrast(votes,source,target,id){
 if(!source[0]||!target[0]||source[0]===4||target[0]===10||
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
function preferences(votes){
 const result=[];
 for(const {rule,matches} of votes.values()){
  if(matches.size<2||votes.has(JSON.stringify({...rule,from:rule.to,to:rule.from})))continue;
  result.push({...rule,weight:Math.min(48,matches.size)});
 }
 return result.sort((a,b)=>b.weight-a.weight||a.axis-b.axis||JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function analyze(rows,compat,activeVersion,previous=null,history=new Map(),supplements=[]){
 // Require the same generation-bound identity for summaries, carriers and evidence.
 const proIdentity=(eng,version)=>version===sha('pro:'+eng)||
  (eng===compat.engineVersion&&version===activeVersion)||history.get(eng)===version;
 const votesByFeature=new Map();
 const seen=new Set(),pairs=new Map(),human=new Map(),cooccur=new Map();
 const breakdown=new Map();
 function record(source,action,goal,basis,won,id,prizes,available){
  const key=JSON.stringify([source,action,goal,basis]);
  const x=breakdown.get(key)||{source,action,goal,basis,occurrences:0,prizes:0,alternatives:source==='pro'?{}:null,outcomes:new Map()};
  x.occurrences++;x.prizes+=prizes;
  for(const type of available)if(type!==action)bump(x.alternatives,type);
  x.outcomes.set(id,x.outcomes.has(id)&&x.outcomes.get(id)!==won?null:won);
  breakdown.set(key,x);
 }
 const audit={judgments:{win:{good:0,bad:0,unclear:0},loss:{good:0,bad:0,unclear:0}},compared:0,betterAlternatives:0,qualityDelta:0,pro:0,human:0,ignored:0,excluded:{},generations:{},humanPublic:{matches:0,wonMatches:0,actions:0,actionsInWonMatches:0,knockoutActionsInWonMatches:0,supportEntries:0,contextSource:{trace:0,approx:0,none:0}},highlights:{files:0,loadNotes:[],matchedMatches:0,weightedActions:0,extraVotes:0,applied:[],unmatched:[]},reported:{},inferred:{},immediatePrizeGains:0,legalAlternatives:0,humanResults:{prizes:0,benchGrowth:0,energyGrowth:0,damageIncrease:0},humanMenus:'unobserved',detector:null};
 const excluded=reason=>{audit.ignored++;bump(audit.excluded,reason);};
 // Misplay detector (design-log-driven-learning-20261228.md §5):
 // runs over every accepted pro record carrying the PR #547
 // full-information blocks and turns its flags into deduction votes
 // on the support map's own board-context keys. The guardrails are
 // the design's, mirroring the support side's own corroboration
 // rule: a flag alone changes nothing (the same context must be
 // flagged in two or more distinct matches), the deduction per
 // match and context is capped at one unit, flags from matches the
 // AI won count half, and deductions only ever subtract — they
 // never propose what should have been played instead.
 const det={eligible:0,withBlocks:0,partialBlocks:0,undetectable:0,flagsByMatch:new Map(),patternCounts:{},reviewCounts:{},
  byGeneration:{},byMechanism:new Map(),deductions:new Map(),
  privateUsage:{decisions:0,evaluated:0,changed:0},unclassifiable:{c:0},skipped:{b:0,d:0,dNoAnalysis:0}};
 // Per-match reader aggregation (pro-matchread.mjs): the system's
 // own finished judgments per match — AI bad plays, AI good plays,
 // noteworthy human plays, each carrying a reason, a confidence and
 // a self-verification against the same match's later play. They are
 // complete as system judgments: no user confirmation is awaited
 // anywhere in this path. The bad-play side reuses the detector, so
 // these counts and the deduction votes above can never disagree
 // about the four patterns. The good-play side feeds the AI
 // good-play vote channel below; the one reader-only pattern stays
 // audit material (its own reason text says why).
 const mr={records:0,errors:0,aiBad:0,aiGood:0,aiReview:0,humanNotable:0,byKind:{},
  verification:{confirmed:0,supported:0,weakened:0,unverifiable:0},perRecord:[]};
 // AI good-play votes: the channel that lets the reader's verified
 // good plays enter learning as votes on the support map's own
 // board-context keys (the same {race, space, to} shape the human
 // support map and the detector deductions use), kept in a separate
 // map so the provenance of every vote stays visible in the audit.
 // Design (fix-goodmove-channel-report.md):
 //  - Outcome-anchored, not self-anchored: a judgment votes only
 //    when the record itself verifies the play worked — 'confirmed'
 //    (the outcome is proven in the record, e.g. prizes actually
 //    moved) at full strength 1, 'supported' (execution proven, the
 //    sequel consistent) at half strength. 'weakened' and
 //    'unverifiable' judgments never vote. Merely repeating a habit
 //    earns nothing: frequency without a verified outcome is not a
 //    vote, which is what keeps the channel from becoming the AI
 //    applauding its own current policy.
 //  - Half the weight of a human vote (AI_GOOD_WEIGHT): a human
 //    vote is external evidence about what to do; an AI good-play
 //    vote is the system endorsing its own choice, so it counts
 //    less, and its per-key net is capped (AI_GOOD_CAP) so it can
 //    tip a close ranking but never dominate a key or substitute
 //    for human corroboration.
 //  - Corroboration: a key's AI contribution is exactly 0 until
 //    the same context+type is verified good in two or more
 //    distinct matches — the same guardrail the deduction side
 //    applies to flags (AI_GOOD_MIN_MATCHES).
 //  - Signed by the match outcome, like every other vote here: a
 //    verified good play inside a match the AI still lost counts
 //    negative, so a locally-working habit inside losing games is
 //    not blindly reinforced.
 //  - An evolve-and-attack judgment also votes for the evolve
 //    decision that enabled it (same turn, same print — the exact
 //    constituent the reader itself verified), because 'evolve' is
 //    a preparation type the rule machinery can consume, while the
 //    attack itself mostly lands on the attack key. Gust setups
 //    are not attributed: identifying the gust decision needs the
 //    opening label lookup and is left as a recorded design fork.
 //  - Votes only rank and propose, exactly like human votes: the
 //    adoption gate in pro-cycle is unchanged, so no vote — human
 //    or AI — installs anything by itself.
 // POKECA_AI_GOOD_VOTES=off disables the channel (A/B evidence and
 // an operator escape hatch); it is read per analyze() call.
 const AI_GOOD_WEIGHT=0.5,AI_GOOD_CAP=2,AI_GOOD_MIN_MATCHES=2;
 const aiGoodMap=new Map();
 // Human-difference votes (pro-humandiff.mjs): a SEPARATE map with
 // provenance flag humanDiff, under exactly the AI good-play
 // channel's discipline — only record-verified work votes
 // (verified_better at strength 1, signed by whether the human won
 // the match), weight HUMAN_DIFF_WEIGHT (<= a human support vote),
 // per-key cap, and inert below HUMAN_DIFF_MIN_MATCHES distinct
 // matches, so rule derivation needs multi-match corroboration just
 // like every other channel. POKECA_HUMAN_DIFF=off disables the
 // whole channel and restores the previous behaviour exactly.
 const humanDiffMap=new Map();
 const hd={records:0,ineligible:0,errors:0,differences:0,byVerdict:{verified_better:0,verified_worse:0,held:0},
  heldReasons:{},replayHeld:0,voting:0,perRecord:[]};
 const ag={byVerification:{confirmed:0,supported:0,weakened:0,unverifiable:0},voting:0,enabling:0};
 const matchedHighlightFiles=new Set();
 const model={schema:4,regulation:compat.regulation,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,rules:[]};
 for(const row of rows){
  let p=row.payload??row;
  try{if(typeof p==='string')p=JSON.parse(p);}catch{excluded('parse');continue;}
  if(!validate(p)){excluded('invalid');continue;}
  if(p.regulation!==compat.regulation){excluded('regulation');continue;}
  if(seen.has(p.matchId)){excluded('duplicate');continue;}
  if(!['win','loss'].includes(p.ending)){excluded('ending:'+p.ending);continue;}
  if(p.schema===3){
   seen.add(p.matchId);audit.human++;
   for(const d of p.decisions){
    const i=d.actor==='host'?0:1;
    const t=['attack','effect_attack'].includes(d.chosenType)?'attack_turn':d.chosenType;
    bump(audit.inferred,purpose(t));
    const before=d.before[i],after=d.after[i],field=side=>side.slice(1).filter(Boolean);
    const energy=side=>field(side).reduce((n,c)=>n+c.length-3,0);
    const damage=side=>field(side).reduce((n,c)=>n+c[1],0);
    record('human',t,purpose(t),'inferred',d.actor===p.winner,p.matchId,Math.max(0,before[0]-after[0]),[]);
    audit.humanResults.prizes+=Math.max(0,before[0]-after[0]);
    audit.humanResults.benchGrowth+=Math.max(0,after.length-before.length);
    audit.humanResults.energyGrowth+=Math.max(0,energy(after)-energy(before));
    audit.humanResults.damageIncrease+=Math.max(0,damage(d.after[1-i])-damage(d.before[1-i]));
    const k=JSON.stringify({...proBoard(d.before[i][0],d.before[1-i][0],d.before[i].length-2),to:t});
    const stat=human.get(k)||new Map(),win=d.actor===p.winner;
    stat.set(p.matchId,stat.has(p.matchId)&&stat.get(p.matchId)!==win?null:win);
    human.set(k,stat);
   }
   continue;
  }
  if(p.schema!==2){excluded('schema');continue;}
  // Accept pro records from any engine generation, not only the runner's
  // own. The old equality check orphaned every record each time the app
  // shipped an engine change, freezing the input. Two safeguards remain:
  // the current validator has already verified the payload structure
  // (including the cross-generation comparison/profile format), and the
  // record must be pro lineage: either the base-policy identity of its
  // own generation (aiVersion = sha('pro:'+engineVersion), which the
  // client only produces for Pro records) or a verified approval for that exact
  // generation. Staged profiles do not establish lineage.
  if(!proIdentity(p.engineVersion,p.aiVersion)){excluded('lineage');continue;}
  seen.add(p.matchId);audit.pro++;
  bump(audit.generations,p.engineVersion.slice(0,8)+'/'+p.aiVersion.slice(0,8));
  // Detector pass over this record (see the det state above). Old
  // records without the full-information blocks are counted as
  // undetectable, never silently skipped: the audit says how many
  // records the detector could not see, so the blind spot has a size.
  det.eligible++;
  {
   const found=detectRecord(p);
   if(!found)det.undetectable++;
   else{
    if(found.format==='full')det.withBlocks++;else det.partialBlocks++;
    const gk=p.engineVersion.slice(0,8)+'/'+p.aiVersion.slice(0,8);
    for(const f of found.reviewFlags||[])bump(det.reviewCounts,f.pattern);
    for(const f of found.flags){
     bump(det.patternCounts,f.pattern);
     const g=det.byGeneration[gk]||(det.byGeneration[gk]={});bump(g,f.pattern);
     const fm=det.flagsByMatch.get(p.matchId)||new Set();fm.add(f.pattern);det.flagsByMatch.set(p.matchId,fm);
     for(const c of f.commands||[]){
      const mk=f.pattern+'|'+c,entry=det.byMechanism.get(mk)||{pattern:f.pattern,mechanism:c,matches:new Set()};
      entry.matches.add(p.matchId);det.byMechanism.set(mk,entry);
     }
     if(f.contextIdx>=0&&p.decisions[f.contextIdx]){
      const d0=p.decisions[f.contextIdx];
      const key=JSON.stringify({...proBoard(d0.ownPrizes,d0.opponentPrizes,d0.ownBench),to:f.contextType});
      const dm=det.deductions.get(key)||new Map();
      const cur=dm.get(p.matchId)||{count:0,won:p.ending==='win'};
      cur.count++;dm.set(p.matchId,cur);det.deductions.set(key,dm);
     }
    }
    det.privateUsage.decisions+=found.privateUsage.decisions;
    det.privateUsage.evaluated+=found.privateUsage.evaluated;
    det.privateUsage.changed+=found.privateUsage.changed;
    det.unclassifiable.c+=found.unclassifiable.c;
    if(found.skipped.d===-1)det.skipped.dNoAnalysis++;
    else{det.skipped.b+=found.skipped.b;det.skipped.d+=found.skipped.d;}
   }
  }
  // Per-match reading of this record (see the mr state above). A
  // reader failure is counted in the audit, never allowed to kill
  // the analysis of the remaining records.
  try{
   const rm=readMatch(p);
   if(rm?.eligible){
    mr.records++;
    mr.aiBad+=rm.counts.aiBad;mr.aiGood+=rm.counts.aiGood;mr.aiReview+=rm.counts.aiReview||0;mr.humanNotable+=rm.counts.humanNotable;
    const kinds=[];
    for(const j of [...rm.aiBad,...rm.aiGood,...rm.humanNotable]){
     kinds.push(j.kind);
     mr.byKind[j.kind]=(mr.byKind[j.kind]||0)+1;
     mr.verification[j.verification.status]++;
    }
    mr.perRecord.push({matchId:p.matchId,ending:p.ending,...rm.counts,kinds});
    // AI good-play votes (see the channel design above). One entry
    // per (key, match) at the match's best strength, mirroring the
    // human map's per-match semantics.
    if(process.env.POKECA_AI_GOOD_VOTES!=='off'){
     const castVote=(d,to,strength)=>{
      const key=JSON.stringify({...proBoard(d.ownPrizes,d.opponentPrizes,d.ownBench),to});
      const m=aiGoodMap.get(key)||new Map();
      const cur=m.get(p.matchId);
      if(!cur||strength>cur.strength)m.set(p.matchId,{strength,won:p.ending==='win'});
      aiGoodMap.set(key,m);
     };
     for(const j of rm.aiGood){
      ag.byVerification[j.verification.status]=(ag.byVerification[j.verification.status]||0)+1;
      const strength=j.verification.status==='confirmed'?1:j.verification.status==='supported'?0.5:0;
      if(!strength)continue;
      const d=p.decisions[j.idx];
      if(!d)continue;
      castVote(d,['attack','effect_attack'].includes(d.chosenType)?'attack_turn':d.chosenType,strength);
      ag.voting++;
      if(typeof j.kind==='string'&&j.kind.startsWith('evolve_')){
       let eIdx=-1;
       for(let i=j.idx-1;i>=0;i--){
        const dd=p.decisions[i];
        if(dd.turn!==j.turn)break;
        if(dd.chosenType==='evolve'&&(p.ids?.card?.[i]||0)===j.print){eIdx=i;break;}
       }
       if(eIdx>=0){castVote(p.decisions[eIdx],'evolve',strength);ag.enabling++;}
      }
     }
    }
   }
  }catch{mr.errors++;}
  // Human-difference channel: per record (the per-game intake unit),
  // never batched. A failure here is counted, never fatal.
  if(humanDiffEnabled()){
   try{
    const dr=diffRecord(p);
    if(dr){
     if(!dr.eligible){hd.ineligible++;}
     else{
      hd.records++;hd.differences+=dr.summary.differences;hd.replayHeld+=dr.summary.replayHeld;
      for(const v of Object.keys(hd.byVerdict))hd.byVerdict[v]+=dr.summary.byVerdict[v]||0;
      for(const [r,n] of Object.entries(dr.summary.heldReasons))hd.heldReasons[r]=(hd.heldReasons[r]||0)+n;
      hd.perRecord.push({matchId:p.matchId,ending:p.ending,...dr.summary});
      for(const diff of dr.differences){
       if(diff.verdict!=='verified_better')continue;
       const key=JSON.stringify(diff.contextKey);
       const m=humanDiffMap.get(key)||new Map();
       const strength=diff.confidence==='high'?1:0.5;
       const cur=m.get(p.matchId);
       if(!cur||strength>cur.strength)m.set(p.matchId,{strength,won:diff.humanWon});
       humanDiffMap.set(key,m);hd.voting++;
      }
     }
    }
   }catch{hd.errors++;}
  }
  for(const d of p.decisions){
   const known=d.reasonCode!=='unknown';
   record('pro',d.chosenType,known?d.reasonCode:purpose(d.chosenType),known?'reported':'inferred',p.ending==='win',p.matchId,
    Math.max(0,d.ownPrizes-d.nextOwnPrizes),d.legalTypes);
   if(d.reasonCode==='unknown')bump(audit.inferred,purpose(d.chosenType));else bump(audit.reported,d.reasonCode);
   audit.immediatePrizeGains+=Math.max(0,d.ownPrizes-d.nextOwnPrizes);
   audit.legalAlternatives+=d.legalTypes.length-1;
   // Co-occurrence of the chosen type with each legal alternative in the
   // same board context, under the same context gates the pair path
   // uses. This is what lets the human support map propose a board rule
   // on its own: the support key says which action type the human
   // reached for in this board state, and the modal chosen type here
   // says what the pro did instead when that type was available.
   if(d.ownPrizes>2&&d.opponentPrizes>2&&d.chosenType!=='use_ability'&&!d.legalTypes.includes('attack_turn')){
    const board=proBoard(d.ownPrizes,d.opponentPrizes,d.ownBench);
    for(const alt of d.legalTypes){
     if(alt===d.chosenType)continue;
     const ck=JSON.stringify({race:board.race,space:board.space,from:d.chosenType,to:alt});
     cooccur.set(ck,(cooccur.get(ck)||0)+1);
    }
   }
   const judgments=audit.judgments[p.ending];
   const paths=d.comparison?.paths;
   if(!paths){judgments.unclear++;continue;}
   const decisions=paths.slice(1).map(pair=>verdict(paths[0],pair));
   // Ties with equivalent moves must not erase a verified advantage.
   // Missing branches, mixed losses or worse risk still block a positive label.
   const bad=decisions.includes(-1),good=decisions.includes(1)&&paths.slice(1).every(pair=>
    pair&&pair.every((v,j)=>lineScore(paths[0][j])>=lineScore(v)&&
     (paths[0][j][5]===1||paths[0][j][1]>=v[1]&&paths[0][j][2]<=v[2])));
   judgments[bad?'bad':good?'good':'unclear']++;
   for(const [i,[alt,unique]] of d.comparison.alternatives.entries()){
    if(!paths[i+1])continue;
    audit.compared++;
    audit.qualityDelta+=paths[i+1].reduce((sum,line,j)=>sum+lineScore(line)-lineScore(paths[0][j]),0)/2;
    const direction=decisions[i];
    if(direction<0)audit.betterAlternatives++;
    if(!direction||d.ownPrizes<=2||d.opponentPrizes<=2||d.legalTypes.includes('attack_turn'))continue;
    const preferred=direction===1;
    if(preferred&&!good)continue;
    const profiles=d.comparison.profiles;
    if(profiles){
     const [x,y]=[profiles[0],profiles[i+1]];
     if(!['complete_attack','enable_retreat','activate_ability','teacher_choice','avoid_next_loss','close_win'].includes(d.reasonCode))
      contrast(votesByFeature,preferred?y:x,preferred?x:y,p.matchId);
     continue;
    }
    if(!unique)continue;
    const board=proBoard(d.ownPrizes,d.opponentPrizes,d.ownBench);
    const from=preferred?alt:d.chosenType,to=preferred?d.chosenType:alt;
    const rule={...board,from,to};
    if(from==='use_ability'||!validProModel({...model,rules:[rule]},compat))continue;
    const key=JSON.stringify(rule),s=pairs.get(key)||{rule,wins:new Set(),losses:new Set()};
    (p.ending==='win'?s.wins:s.losses).add(p.matchId);pairs.set(key,s);
   }
  }
  // Human public actions (schema 2 humanPublic, added by PR #540) are
  // candidate material, not ground truth: they feed the same human support
  // map the online records use, so a move the human actually won with can
  // support — never dictate — a rule. The board context is restored
  // from the trace snapshot taken at the start of that human turn
  // (U3 fix, 2026-12-29): trace snapshots are [turn, turnSide, youSide,
  // aiSide] with side = [prizes, active, ...bench], and the human is
  // side 0, so the snapshot keyed turn+':0' is the human's own board
  // as their turn began. When the trace is missing or was thinned so
  // that snapshot is gone, the previous approximation is kept as a
  // fallback: the AI's last decision of its previous turn. Which
  // source each vote used is counted in
  // audit.humanPublic.contextSource, never hidden.
  if(p.humanPublic?.actions?.length){
   const humanWon=p.ending==='loss'; // schema 2 endings are AI-perspective
   audit.humanPublic.matches++;
   if(humanWon)audit.humanPublic.wonMatches++;
   const hlEntry=loadHighlights().byMatch.get(p.matchId)||null;
   const hlSeen=new Set();
   if(hlEntry){audit.highlights.matchedMatches++;matchedHighlightFiles.add(hlEntry.file);}
   const lastByTurn=new Map();
   for(const d of p.decisions)lastByTurn.set(d.turn,d);
   const aiTurns=[...lastByTurn.keys()].sort((a,b)=>a-b);
   const traceStart=new Map();
   if(Array.isArray(p.trace))for(const snap of p.trace){
    if(!Array.isArray(snap)||snap[1]!==0)continue;
    const key=String(snap[0]);
    if(!traceStart.has(key))traceStart.set(key,snap);
   }
   const supportTypes=new Set(['attach_energy','attach_tool','attack_turn','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat']);
   for(const a of p.humanPublic.actions){
    audit.humanPublic.actions++;
    if(humanWon)audit.humanPublic.actionsInWonMatches++;
    const t=['attack','effect_attack'].includes(a.type)?'attack_turn':a.type;
    const knockouts=(a.effects||[]).filter(e=>e[0]==='knockout').length;
    if(humanWon&&knockouts)audit.humanPublic.knockoutActionsInWonMatches++;
    record('human',t,purpose(t),'humanPublic',humanWon,p.matchId,knockouts,[]);
    const hlAction=hlEntry?(hlEntry.actions.get(a.seq+'|'+a.turn+'|'+a.type)||hlEntry.actions.get(a.seq+'|'+a.turn+'|'+t)):null;
    if(hlAction)hlSeen.add(hlAction);
    if(!supportTypes.has(t)){if(hlAction)audit.highlights.unmatched.push({file:hlEntry.file,playId:hlAction.playId,rank:hlAction.rank,seq:a.seq,turn:a.turn,type:a.type,reason:'not-a-support-type'});continue;}
    let board=null,source='none';
    const snap=traceStart.get(String(a.turn));
    if(snap&&Array.isArray(snap[2])&&Array.isArray(snap[3])&&
       Number.isFinite(snap[2][0])&&Number.isFinite(snap[3][0])){
     board=proBoard(snap[2][0],snap[3][0],Math.max(0,snap[2].length-2));
     source='trace';
    }else{
     let ctx=null;
     for(const turn of aiTurns){if(turn<a.turn)ctx=lastByTurn.get(turn);else break;}
     if(ctx){board=proBoard(ctx.opponentPrizes,ctx.ownPrizes,ctx.opponentBench);source='approx';}
    }
    if(!board){audit.humanPublic.contextSource.none++;
     if(hlAction)audit.highlights.unmatched.push({file:hlEntry.file,playId:hlAction.playId,rank:hlAction.rank,seq:a.seq,turn:a.turn,type:a.type,reason:'no-board-context'});continue;}
    audit.humanPublic.contextSource[source]++;
    const k=JSON.stringify({...board,to:t});
    const stat=human.get(k)||new Map();
    stat.set(p.matchId,stat.has(p.matchId)&&stat.get(p.matchId)!==humanWon?null:humanWon);
    human.set(k,stat);
    audit.humanPublic.supportEntries++;
    if(hlAction){
     // Heavier vote for a user-approved highlight: on top of the normal
     // vote above, add (9 - effective rank) extra votes under synthetic
     // per-action ids, so a rank-1 play weighs 9 votes in total and a
     // rank-8 play 2. A user-designated play (userDesignated) always
     // weighs as rank 1 — see effectiveRank — even when its running
     // rank is 9 or 10. The votes carry the match outcome like any
     // human vote and count in the support map like any other vote, so
     // they move the ranking of board rules and of support-derived
     // rules below.
     const effRank=effectiveRank(hlAction);
     const extra=Math.max(1,9-effRank);
     for(let i=0;i<extra;i++)stat.set(p.matchId+'#highlight:'+hlAction.playId+':'+a.seq+':'+i,humanWon);
     audit.highlights.weightedActions++;
     audit.highlights.extraVotes+=extra;
     audit.highlights.applied.push({file:hlEntry.file,playId:hlAction.playId,rank:hlAction.rank,effectiveRank:effRank,userDesignated:hlAction.userDesignated===true,title:hlAction.title,seq:a.seq,turn:a.turn,type:t,card:a.card??hlAction.card,extraVotes:extra,totalVotes:extra+1});
    }
   }
   if(hlEntry)for(const info of hlEntry.actions.values())
    if(!hlSeen.has(info))audit.highlights.unmatched.push({file:hlEntry.file,playId:info.playId,rank:info.rank,seq:info.seq,turn:info.turn,type:info.type,reason:'no-matching-record-action'});
  }
 }
 // Exact same-board evidence (design-567-port §2.2/§2.3; parts ported
 // from PR #582, transport redesigned to the bundled record block).
 // Pairs measured on the terminal from earlier matches ride inside
 // ordinary records as payload.exact. Intake is a separate pre-pass:
 // a group must not depend on the carrying record's own result, and
 // qualification is cross-match, so it is settled here — after every
 // record was read, before any support or preference is computed.
 // Provenance stays separate until the merge points below: feature
 // votes join votesByFeature through the same contrast() as detector
 // pairs, and board support joins supportStats as exactSupport.
 // Nothing here changes the pro adoption gate, and exact votes are
 // never signed by a match outcome: the pair itself is the verified
 // improvement (class fullGood when a proof scenario is a terminal
 // outcome, relativeGood when it is metric dominance in both).
 const exactOps=['bench_basic','attach_energy','evolve','use_ability','play_item','play_supporter','play_stadium','attach_tool','retreat','end_turn'];
 const exactSupportMap=new Map();
 const ex={enabled:process.env[LEARNING_RULES.exact.killSwitchEnv]!=='off',groups:0,pairs:0,qualifiedRules:0,votesCast:0,
  disqualified:{reverse:0,staleBase:0,deckMismatch:0,insufficient:0},qualified:[]};
 if(ex.enabled){
  const byId=new Map(),carried=[];
  for(const row of rows){
   let p=row.payload??row;
   try{if(typeof p==='string')p=JSON.parse(p);}catch{continue;}
   if(!validate(p)||p.schema!==2||p.regulation!==compat.regulation)continue;
   if(!proIdentity(p.engineVersion,p.aiVersion))continue;
   if(byId.has(p.matchId))continue;
   byId.set(p.matchId,p);
   if(p.exact)for(const g of p.exact.groups)carried.push(g);
  }
  ex.supplements=0;ex.rejectedSupplements=0;
  for(const row of supplements){
   try{
    const o=JSON.parse(row.payload),p=JSON.parse(row.source_payload),g=o.group;
    if(!validateExactSupplement(o)||sha(JSON.stringify(stable(o)))!==row.digest||!validate(p)||p.schema!==2||p.regulation!==compat.regulation||p.matchId!==g.src||p.engineVersion!==g.eng||p.aiVersion!==g.base||!proIdentity(g.eng,g.base)||!p.opening?.decks||
       JSON.stringify(p.opening.decks.map(d=>sha(JSON.stringify(d))).sort())!==JSON.stringify([...g.decks].sort())){ex.rejectedSupplements++;continue;}
    byId.set(p.matchId,p);carried.push(g);ex.supplements++;
   }catch{ex.rejectedSupplements++;}
  }
  // Rows arrive newest-first; read the carried groups oldest-first so
  // the first match that measured a rule is its learning source and
  // later matches are its confirmations.
  const obs=new Map(),seenGroup=new Set();
  for(const g of [...carried].reverse()){
   const gk=g.src+'|'+g.base+'|'+JSON.stringify(g.pairs);
   if(seenGroup.has(gk))continue;seenGroup.add(gk);
   // Never mix policy generations (§5.3): the measured decisions must
   // belong to the incumbent identity of their own generation or to
   // the currently active policy.
   if(!proIdentity(g.eng,g.base)){ex.disqualified.staleBase++;continue;}
   // Deck fingerprints are recomputed from the source record's opening
   // block when that record is part of this input (§7.2); a mismatch
   // voids the group instead of trusting the carried values.
   const srcRec=byId.get(g.src);
   if(srcRec&&(srcRec.engineVersion!==g.eng||srcRec.aiVersion!==g.base)){ex.disqualified.staleBase++;continue;}
   if(srcRec?.opening?.decks){
    const recomputed=srcRec.opening.decks.map(d=>sha(JSON.stringify(d)));
    if(JSON.stringify([...recomputed].sort())!==JSON.stringify([...g.decks].sort())){ex.disqualified.deckMismatch++;continue;}
   }
   ex.groups++;ex.pairs+=g.pairs.length;
   g.pairs.forEach((pair,i)=>{
    const [from,to,proof]=pair;
    const cls=proof.some(s=>s[0]===1)?'fullGood':'relativeGood';
    const changed=g.bad.includes(i);
    const key=JSON.stringify([from,to]);
    let o=obs.get(key);
    if(!o){o={from,to,sourceSrc:g.src,sourceDecks:new Set(g.decks),conf:new Map()};obs.set(key,o);return;}
    if(g.src===o.sourceSrc||[...g.decks].some(d=>o.sourceDecks.has(d)))return;
    const c=o.conf.get(g.src)||{decks:new Set(),changed:false,classes:new Set()};
    for(const d of g.decks)c.decks.add(d);
    if(changed)c.changed=true;
    c.classes.add(cls);o.conf.set(g.src,c);
   });
  }
  const q=LEARNING_RULES.exact.qualification;
  for(const [key,o] of obs){
   if(obs.has(JSON.stringify([o.to,o.from]))){ex.disqualified.reverse++;continue;}
   const conf=[...o.conf.entries()].filter(([,c])=>c.changed);
   const decks=new Set();for(const [,c] of conf)for(const d of c.decks)decks.add(d);
   if(conf.length<q.minConfirmationMatches||decks.size<q.minConfirmationDecks){ex.disqualified.insufficient++;continue;}
   ex.qualifiedRules++;ex.votesCast+=conf.length;
   ex.qualified.push({rule:key,matches:conf.length,decks:decks.size,
    classes:[...new Set(conf.flatMap(([,c])=>[...c.classes]))].sort()});
   const type=exactOps[o.to[0]-1];
   const boardKey=type&&type!=='end_turn'?JSON.stringify({race:['even','ahead','behind'][o.to[10]],space:o.to[9]?'crowded':'open',to:type}):null;
   for(const [src] of conf){
    contrast(votesByFeature,o.from,o.to,src);
    if(boardKey){const s=exactSupportMap.get(boardKey)||new Set();s.add(src);exactSupportMap.set(boardKey,s);}
   }
  }
 }
 audit.exact=ex;
 const hlAll=loadHighlights();
 audit.highlights.files=hlAll.files;
 audit.highlights.loadNotes=hlAll.notes;
 for(const entry of new Set(hlAll.byMatch.values()))
  if(!matchedHighlightFiles.has(entry.file))audit.highlights.unmatched.push({file:entry.file,reason:'match-not-in-input'});
 // Human support for one board context and destination type, counted —
 // not just flagged. Weighted votes include the highlight extras (they
 // carry their match's outcome like any vote); eligibility breadth is
 // counted in distinct real matches, synthetic ids stripped, so one
 // highlighted match cannot fake corroboration by several matches.
 // Deduction side of one support key: detector flags aggregated
 // under the same key shape. Below two distinct flagged matches the
 // deduction is inert; above it, each flagged match subtracts its
 // capped unit (half when the AI won that match despite the flag).
 const deductionFor=key=>{
  const dm=det.deductions.get(key);
  if(!dm||dm.size<2)return {matches:dm?dm.size:0,weight:0};
  let weight=0;
  for(const e of dm.values())weight+=Math.min(1,e.count)*(e.won?0.5:1);
  return {matches:dm.size,weight};
 };
 // AI good-play side of one support key: inert below the
 // corroboration floor (AI_GOOD_MIN_MATCHES distinct matches),
 // half-weighted and capped above it (see the channel design).
 const aiNetFor=key=>{
  const m=aiGoodMap.get(key);
  if(!m||m.size<AI_GOOD_MIN_MATCHES)return {matches:m?m.size:0,net:0};
  let s=0;
  for(const e of m.values())s+=e.strength*(e.won?1:-1);
  return {matches:m.size,net:Math.max(-AI_GOOD_CAP,Math.min(AI_GOOD_CAP,AI_GOOD_WEIGHT*s))};
 };
 // Human-difference side of one support key: same discipline as
 // the AI good-play side (inert below the corroboration floor,
 // half-weighted, capped), kept as its own provenance fields.
 const hdNetFor=key=>{
  const m=humanDiffMap.get(key);
  if(!m||m.size<HUMAN_DIFF_MIN_MATCHES)return {matches:m?m.size:0,net:0};
  let s=0;
  for(const e of m.values())s+=e.strength*(e.won?1:-1);
  return {matches:m.size,net:Math.max(-HUMAN_DIFF_CAP,Math.min(HUMAN_DIFF_CAP,HUMAN_DIFF_WEIGHT*s))};
 };
 // Exact-evidence side of one support key: one unit per qualified
 // confirmation match, deliberately unsigned — the pair is the
 // verified improvement, so the carrying matches' outcomes do not
 // sign it (unlike the win/loss-signed channels above).
 const exactFor=key=>{const m=exactSupportMap.get(key);return {matches:m?m.size:0,net:m?m.size:0};};
 const supportStats=key=>{
  const stat=human.get(key);
  const ded=deductionFor(key);
  const ai=aiNetFor(key);
  const hdiff=hdNetFor(key);
  const exa=exactFor(key);
  if(!stat)return (ded.weight||ai.net||hdiff.net||exa.net||aiGoodMap.has(key)||humanDiffMap.has(key))?
   {W:0,L:0,matches:Math.max(ai.matches,hdiff.matches,exa.matches),net:ai.net+hdiff.net-ded.weight+exa.net,deductionMatches:ded.matches,deductionWeight:ded.weight,
    aiMatches:ai.matches,aiNet:ai.net,humanMatches:0,humanNet:-ded.weight,hdMatches:hdiff.matches,hdNet:hdiff.net,exactMatches:exa.matches,exactNet:exa.net}:null;
  let W=0,L=0;const real=new Set();
  for(const [id,v] of stat){if(v===null)continue;real.add(String(id).split('#')[0]);if(v)W++;else L++;}
  const all=new Set([...real,...(aiGoodMap.get(key)?.keys()||[]),...(humanDiffMap.get(key)?.keys()||[]),...(exactSupportMap.get(key)||[])]);
  return {W,L,matches:all.size,net:W-L-ded.weight+ai.net+hdiff.net+exa.net,deductionMatches:ded.matches,deductionWeight:ded.weight,
   aiMatches:ai.matches,aiNet:ai.net,humanMatches:real.size,humanNet:W-L-ded.weight,hdMatches:hdiff.matches,hdNet:hdiff.net,exactMatches:exa.matches,exactNet:exa.net};
 };
 const prepTypes=new Set(['attach_energy','evolve','bench_basic','use_ability','play_item','play_supporter','play_stadium','attach_tool']);
 const ranked=[];
 for(const {rule,wins,losses} of pairs.values()){
  const {race,space,from,to}=rule;
  const reverse=pairs.get(JSON.stringify({race,space,from:to,to:from}));
  const st=supportStats(JSON.stringify({race,space,to}));
  const support=!!st&&st.matches>=2&&st.net>0;
  // Provenance stays split: humanSupport means the human votes alone
  // qualify the key (the pre-channel meaning of the flag), while
  // aiGoodSupport marks a key that qualifies only with the AI
  // good-play votes counted in — so a self-endorsed rule is never
  // dressed up as human-backed in the evidence.
  const humanSupport=!!st&&st.humanMatches>=2&&st.humanNet>0;
  const aiGoodSupport=support&&!humanSupport;
  // An observed alternative is a reason to experiment, never to adopt.
  // Human support now moves the score by its counted margin instead of
  // a flat +1, so heavier (highlight-weighted) support ranks higher.
  const score=losses.size+wins.size+(st?st.net:0)-(reverse?.wins.size||0)-(reverse?.losses.size||0);
  if(score>0&&!reverse&&new Set([...wins,...losses]).size>=2)ranked.push({rule,score,losses:losses.size,wins:wins.size,humanSupport,aiGoodSupport,aiGoodNet:st?st.aiNet:0,humanDiffSupport:!!st&&(st.hdNet||0)>0,humanDiffNet:st?st.hdNet||0:0,exactSupport:!!st&&(st.exactNet||0)>0,exactNet:st?st.exactNet||0:0});
 }
 // Board rules derived from the support map alone. The pair path above
 // is empty whenever recorded comparisons carry feature profiles —
 // which the current recording format always does — so without this,
 // human support (and the highlight weights inside it) had no ranked
 // list to act on at all. A support key becomes a rule when at least
 // two distinct real matches back it with a winning margin and the
 // pro's own decisions supply a displaced type: the modal type the pro
 // chose in the same board context while this type was legal, seen at
 // least twice. General form only — no match or card is named.
 const derived=[];
 for(const k of new Set([...human.keys(),...aiGoodMap.keys(),...humanDiffMap.keys()])){
  let ctxKey;try{ctxKey=JSON.parse(k);}catch{continue;}
  const {race,space,to}=ctxKey;
  if(!prepTypes.has(to))continue;
  const st=supportStats(k);
  if(!st||st.matches<2||st.net<=0)continue;
  let from=null,best=0;
  for(const [ck,n] of cooccur){
   if(n<=best)continue;
   const c=JSON.parse(ck);
   if(c.race===race&&c.space===space&&c.to===to&&c.from!=='use_ability'){best=n;from=c.from;}
  }
  if(!from||best<2)continue;
  const rule={race,space,from,to};
  if(!validProModel({...model,rules:[rule]},compat))continue;
  const humanBacked=st.humanMatches>=2&&st.humanNet>0;
  derived.push({rule,score:st.net+st.matches,losses:0,wins:0,humanSupport:humanBacked,
   aiGoodSupport:!humanBacked&&(st.aiNet||0)>0,aiGoodNet:st.aiNet||0,aiGoodOnly:st.humanMatches===0&&st.aiNet>0,
   humanDiffSupport:(st.hdNet||0)>0,humanDiffNet:st.hdNet||0,humanDiffMatches:st.hdMatches||0,
   exactSupport:(st.exactNet||0)>0,exactNet:st.exactNet||0,
   supportDerived:true,supportMatches:st.matches,supportNet:st.net});
 }
 // Merge: a derived rule that duplicates a pair rule adds its support
 // margin to that rule's score; of two mutually reverse rules only the
 // higher-scored direction survives.
 const byRule=new Map(ranked.map(e=>[JSON.stringify(e.rule),e]));
 for(const d of derived){
  const key=JSON.stringify(d.rule),rev=JSON.stringify({race:d.rule.race,space:d.rule.space,from:d.rule.to,to:d.rule.from});
  const existing=byRule.get(key);
  if(existing){existing.score+=d.score;existing.humanSupport=existing.humanSupport||d.humanSupport;
   if(d.aiGoodSupport)existing.aiGoodSupport=true;
   if(d.humanDiffSupport)existing.humanDiffSupport=true;
   if(d.exactSupport)existing.exactSupport=true;
   existing.exactNet=Math.max(existing.exactNet||0,d.exactNet||0);
   existing.supportDerived=true;existing.supportMatches=d.supportMatches;existing.supportNet=d.supportNet;continue;}
  const reverse=byRule.get(rev);
  if(reverse&&reverse.score>=d.score)continue;
  if(reverse)byRule.delete(rev);
  byRule.set(key,d);
 }
 const merged=[...byRule.values()];
 merged.sort((a,b)=>b.score-a.score||JSON.stringify(a.rule).localeCompare(JSON.stringify(b.rule)));
 const supportBackedKeys=new Set(merged.filter(e=>e.humanSupport||e.aiGoodSupport||e.supportDerived||e.exactSupport).map(e=>JSON.stringify(e.rule)));
 const key=r=>[r.race,r.space,r.from].join('/');
 const old=previous?.rules||[];
 const selectedSupport=[];
 for(const {rule} of merged){
  if(model.rules.length>=4)break;
  if(model.rules.some(r=>key(r)===key(rule))||old.some(r=>key(r)===key(rule)&&r.to===rule.to))continue;
  model.rules.push(rule);
  if(supportBackedKeys.has(JSON.stringify(rule)))selectedSupport.push(rule);
 }
 // AI good-play vote summary for the evidence: how many judgments
 // voted, on how many keys, and which keys the votes actually move
 // (net nonzero after corroboration, weighting and the cap), so a
 // self-reinforcement loop would be visible here rather than silent.
 const aiApplied=[...aiGoodMap.keys()].map(k=>({key:k,...aiNetFor(k)})).filter(x=>x.net!==0);
 audit.aiGoodVotes={enabled:process.env.POKECA_AI_GOOD_VOTES!=='off',
  byVerification:ag.byVerification,voting:ag.voting,enabling:ag.enabling,
  keys:aiGoodMap.size,appliedKeys:aiApplied,
  totalWeight:aiApplied.reduce((s,x)=>s+x.net,0)};
 audit.support={keys:human.size,derived:derived.length,backed:selectedSupport.length};
 // Human-difference summary: differences, verdict split, held
 // reasons and the vote keys that actually move (net nonzero after
 // corroboration, weighting and cap) — a silent channel would be
 // invisible here, which is the point of recording it.
 const hdApplied=[...humanDiffMap.keys()].map(k=>({key:k,...hdNetFor(k)})).filter(x=>x.net!==0);
 audit.humandiff={enabled:humanDiffEnabled(),records:hd.records,ineligible:hd.ineligible,errors:hd.errors,
  differences:hd.differences,byVerdict:hd.byVerdict,heldReasons:hd.heldReasons,
  replay:{held:hd.replayHeld},voting:hd.voting,keys:humanDiffMap.size,appliedKeys:hdApplied,
  totalWeight:hdApplied.reduce((s,x)=>s+x.net,0),perRecord:hd.perRecord};
 // Detector summary for the audit (and, through it, the evidence
 // file and the self-check's flag intake). flags is the per-match
 // pattern summary learning-selfcheck.mjs anomaly 4 consumes;
 // byPatternMechanism is the phase-2 material of §5.3 — aggregation
 // only, deliberately not converted into candidate rules, because
 // the current rule format has no "avoid" form (see the report).
 audit.matchread=mr;
 audit.detector={
  eligible:det.eligible,withBlocks:det.withBlocks,partialBlocks:det.partialBlocks,undetectable:det.undetectable,
  flagsByPattern:det.patternCounts,reviewByPattern:det.reviewCounts,
  flags:[...det.flagsByMatch].map(([matchId,patterns])=>({matchId,patterns:[...patterns].sort()})),
  byGeneration:det.byGeneration,
  byPatternMechanism:[...det.byMechanism.values()].map(e=>({pattern:e.pattern,mechanism:e.mechanism,matches:e.matches.size}))
   .sort((a,b)=>b.matches-a.matches||(a.pattern+'|'+a.mechanism).localeCompare(b.pattern+'|'+b.mechanism)),
  deductions:{keys:det.deductions.size,
   appliedKeys:[...det.deductions.values()].filter(m=>m.size>=2).length,
   totalWeight:[...det.deductions.values()].filter(m=>m.size>=2)
    .reduce((s,m)=>s+[...m.values()].reduce((x,e)=>x+Math.min(1,e.count)*(e.won?0.5:1),0),0)},
  privateUsage:det.privateUsage,unclassifiable:det.unclassifiable,skipped:det.skipped,
 };
 const learned=preferences(votesByFeature);
 audit.contrasts=votesByFeature.size;
 audit.repeated=learned.length;
 const featureRules=learned.slice(0,16);
 let candidate=null;
 // A support-backed board rule is the one place human evidence —
 // including the user-approved highlight weights — is meant to steer
 // generation, so when the selection above produced one, the board
 // model is the candidate. (The two rule families cannot be mixed in
 // one model; validProModel keeps them in separate schemas.) Without
 // support backing, generation is exactly as before: feature rules
 // first, board rules as the fallback.
 const boardMerged=previous?.schema===4?[...model.rules,...old.filter(r=>!model.rules.some(x=>key(x)===key(r)))].slice(0,16):model.rules;
 if(audit.pro>=3&&selectedSupport.length&&!(previous?.schema===4&&JSON.stringify(previous.rules)===JSON.stringify(boardMerged))){
  candidate={...model,rules:boardMerged};
 }else if(audit.pro>=3&&featureRules.length){
  if(previous?.schema!==5||JSON.stringify(previous.rules)!==JSON.stringify(featureRules))
   candidate={...model,schema:5,rules:featureRules};
 }else if(audit.pro>=3&&previous?.schema!==5&&model.rules.length){
  candidate={...model,rules:[...model.rules,...old.filter(r=>!model.rules.some(x=>key(x)===key(r)))].slice(0,16)};
 }
 audit.byPurpose=[...breakdown.values()].map(({outcomes,...entry})=>{
  const votes=[...outcomes.values()];
  return {...entry,winningMatches:votes.filter(x=>x===true).length,losingMatches:votes.filter(x=>x===false).length,
   bothSeats:votes.filter(x=>x===null).length};
 });
 return {audit,ranked:merged.slice(0,16),candidate};
}
