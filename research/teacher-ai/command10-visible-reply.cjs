'use strict';
// Research-only: detect a visible winning allocation on the opponent's
// next projected turn. Absence of evidence is not proof of safety.
// No hidden hand identities, deck, face-down prizes, or RNG are used.
function inspectVisibleReply(input,services,expired=()=>false){
 const g=input?.observation,actor=g?.turnPlayer;
 const unknown=(reason)=>({status:'unknown',reason,checked:0});
 if(!g||!g.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||
    g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
    g.players.some(p=>p.deck?.length||p.prizeCards?.length||(p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))))return unknown('nonpublic_or_pending');
 const opponent=g.players.find(p=>p.id!==actor),own=g.players.find(p=>p.id===actor);
 if(!own?.active||!opponent?.active)return unknown('missing_field');
 if(expired())return unknown('deadline');
 // These are hypothetical projected turns, not canonical end-turn
 // transitions. Reject special conditions and known turn-bound reactions.
 if(g.referenceReactions?.length||g.referenceAttackTurnPending||g.referenceSimultaneousKnockout||
    g.players.some(p=>[p.active,...p.bench].some(c=>c&&(c.statusCondition||c.referenceExtraStatuses?.length))))return unknown('checkup_or_reaction');
 let next;
 try{next=services.future(g,opponent.id,1);}catch{return unknown('projection_error');}
 next={...next,players:next.players.map(p=>({...p,hand:[],strategyDeckProfile:undefined}))};
 // No implicit future cards. Only attached energy and field effects.
 const projected=next.players.find(p=>p.id===opponent.id);
 if(!projected?.active)return unknown('missing_projected_attacker');
 let actions;
 try{actions=services.options(next,opponent.id,12);}catch{return unknown('option_error');}
 let checked=0,unsupported=0,knownNonterminal=0;
 for(const a of actions.slice(0,12)){
  if(expired())return {status:'unknown',reason:'deadline',checked};
  let p;
  try{p=services.project(next,opponent.id,a);}catch{unsupported++;continue;}
  checked++;
  if(expired())return {status:'unknown',reason:'deadline',checked};
  if(p?.known===true&&p.win===true&&p.targets?.length>=2)
   return {status:'visible_terminal_hypothesis',checked,unsupported,attacker:opponent.id,action:a,prediction:p,
    qualification:'projected next turn only; checkup, hidden choices and other routes not proven'};
  if(p?.known===true)knownNonterminal++;else unsupported++;
 }
 return {status:'unknown',reason:actions.length?'no_verified_terminal_in_bounded_candidates':'no_visible_allocation_candidate',checked,unsupported,knownNonterminal};
}
// Only compare a legal incumbent end turn against a deterministic legal
// retreat. Never override attacks, exact wins, or unknown baseline threats.
// A different route may still lose, so report a hypothesis for offline
// evaluation rather than automatically adopting it as a policy action.
function compareVisibleRetreatRoutes(input,incumbent,services,expired=()=>false){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const g=input?.observation,menu=input?.legalActions||[];
 if(incumbent?.type!=='end_turn'||!menu.some(a=>same(a,incumbent)))return {status:'not_applicable',alternatives:[]};
 const baseline=inspectVisibleReply(input,services,expired);
 if(baseline.status!=='visible_terminal_hypothesis')return {status:'no_proven_visible_baseline',baseline,alternatives:[]};
 const alternatives=[];
 for(const action of menu.filter(a=>a.type==='retreat').slice(0,6)){
  if(expired())break;
  let state;
  try{state=services.transition(g,g.turnPlayer,action);}catch{continue;}
  if(!state)continue;
  const reply=inspectVisibleReply({observation:state},services,expired);
  alternatives.push({action,reply,removesDetectedHypothesis:reply.status==='unknown'&&reply.checked>0&&reply.unsupported===0&&reply.knownNonterminal===reply.checked,
   qualification:'bounded observed routes only; not a safety guarantee'});
 }
 return {status:'review_only',baseline,alternatives,adoptionApproved:false};
}
module.exports={inspectVisibleReply,compareVisibleRetreatRoutes};
