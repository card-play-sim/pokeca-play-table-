'use strict';
// Opt-in research. Canonical public previews only; never replace a choice
// whose outcome cannot be compared. Existing live policy is the incumbent.
const end={type:'end_turn'};
const ending=a=>a.type==='attack_turn'||a.type==='end_turn';
const key=a=>JSON.stringify(a);
const publicState=(g,actor)=>typeof actor==='string'&&g?.referenceEffectValidation&&g.status==='active'&&g.turnPlayer===actor&&!g.pendingPrizeSelection&&!g.pendingReferenceChoice&&!Object.hasOwn(g,'referenceRngState')&&Array.isArray(g.players)&&g.players.length===2&&g.players.filter(p=>p.id===actor).length===1&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile));
const costs=a=>a.type==='play_supporter'?0.06:a.type==='play_item'?0.035:a.type==='retreat'?0.025+0.035*(a.energyIds?.length||0):a.type==='attach_energy'?0.015:0;
const safeNumber=x=>Number.isFinite(x);
function comparePublicActions(input,incumbent,{runtime,evaluate,expired=()=>false,maxCandidates=12,maxClosings=8}){
 const g=input?.observation,actor=g?.turnPlayer,menu=input?.legalActions;
 const result=(action,reason,rows=[])=>({action,reason,rows});
 if(!publicState(g,actor)||!Array.isArray(menu)||!menu.includes(incumbent)||expired())return result(incumbent,'not_comparable');
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active)return result(incumbent,'not_comparable');
 const rows=[];
 const terminal=(state,a,spent=0,prior=0)=>{
  if(expired())return null;
  const h=runtime.previewAITerminal(state,actor,a,{strictPublic:true,includeReply:true,includePromotionReplies:true});
  if(!h||expired()||!safeNumber(h.taken))return null;
  if(h.outcome==='win')return {category:3,utility:prior+h.taken,taken:prior+h.taken,proof:'win'};
  if(h.outcome==='loss')return {category:0,utility:-100,taken:prior+h.taken,proof:'loss'};
  if(h.outcome==='draw')return {category:1,utility:0,taken:prior+h.taken,proof:'draw'};
  const replies=h.reply?[h.reply]:h.promotionReplies;
  if(!Array.isArray(replies)||!replies.length)return null;
  let utility=Infinity,risk=false;
  for(const reply of replies){
   if(expired())return null;
   const threat=runtime.previewAIReplyThreat(reply,opp.id,{expired});
   if(expired()||!['win','no_direct_win_found'].includes(threat))return null;
   risk||=threat==='win';
   // Compare the same public horizon, after the closing action. The
   // evaluator is a heuristic, not a win probability or proof.
   const ev=evaluate(reply,actor);
   if(!safeNumber(ev))return null;
   utility=Math.min(utility,ev);
  }
  return {category:risk?0:2,utility:utility-spent,taken:prior+h.taken,proof:risk?'public_reply_win':'no_direct_win_found'};
 };
 const better=(a,b)=>a.category!==b.category?a.category>b.category:
  a.category===0?false:a.category===3?a.utility>b.utility:
  a.category===1?false:a.utility>b.utility+1e-10;
 const route=a=>{
  if(ending(a))return terminal(g,a);
  if(expired()||a.referenceTrainerCoinStart)return null;
  // Terminal-effect abilities may leave a same-turn continuation.
  const h=runtime.previewAITerminal(g,actor,a,{strictPublic:true,includeContinuation:true});
  if(expired())return null;
  if(h?.outcome==='win')return {category:3,utility:h.taken||0,taken:h.taken||0,proof:'win'};
  if(h?.outcome==='loss')return {category:0,utility:-100,taken:0,proof:'loss'};
  const projected=h?.continuation||runtime.previewAITransition(g,actor,a,{tactical:true});
  if(!publicState(projected,actor)||expired())return null;
  const prior=own.prizes-projected.players.find(p=>p.id===actor).prizes;
  if(!Number.isSafeInteger(prior)||prior<0)return null;
  const moves=runtime.previewAIOptions(projected,actor,{attacks:maxClosings+1,preparations:0,publicEnergyMove:true})?.moves;
  if(!Array.isArray(moves)||moves.length>maxClosings)return null;
  let best=null;
  // No unsupported closing may silently be assigned zero value.
  for(const close of [...moves,end]){
   const row=terminal(projected,close,costs(a),prior);
   if(!row)return null;
   if(!best||better(row,best))best=row;
  }
  return best;
 };
 try{
  const baseline=route(incumbent);
  if(!baseline||expired())return result(incumbent,'incumbent_unknown');
  rows.push({type:incumbent.type,...baseline});
  if(baseline.category===3)return result(incumbent,'incumbent_win',rows);
  // Direct endings first, then one representative of every preparation type,
  // then remaining candidates. No card-name rules.
  const rest=menu.filter(a=>a!==incumbent),seen=new Set(),ordered=[];
  for(const a of rest.filter(ending)){ordered.push(a);seen.add(key(a));}
  const types=new Set();
  for(const a of rest.filter(a=>!ending(a))){if(types.has(a.type))continue;types.add(a.type);ordered.push(a);seen.add(key(a));}
  for(const a of rest)if(!seen.has(key(a))){ordered.push(a);seen.add(key(a));}
  let best=baseline,choice=incumbent;
  for(const a of ordered.slice(0,maxCandidates)){
   if(expired())return result(incumbent,'deadline',rows);
   const row=route(a);
   if(!row){rows.push({type:a.type,proof:'unknown'});continue;}
   rows.push({type:a.type,...row});
   // Never exchange a known nonloss route for an uncertain or losing one.
   // A small change in an approximate board value does not justify override.
   if(better(row,best)&&(row.category>best.category||row.utility>best.utility+0.05)){
    best=row;choice=a;
   }
   if(best.category===3)break;
  }
  return expired()?result(incumbent,'deadline',rows):result(choice,choice===incumbent?'retain':'compared_improvement',rows);
 }catch{return result(incumbent,'preview_failed',rows);}
}
module.exports={comparePublicActions};
