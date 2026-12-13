'use strict';
// Research-only, conservative free-stadium selection. The legal menu may
// supply an authorized search action; no deck identities are read here.
const stadiumId=c=>c?.id||c?.cardId;
function stadiumSearchOptions(input,runtime,{expired=()=>false}={}){
 const g=input?.observation,actions=input?.legalActions,actor=g?.turnPlayer;
 if(!g?.referenceEffectValidation||g.status!=='active'||!Array.isArray(actions)||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))||expired())return [];
 const p=g.players.find(p=>p.id===actor),o=g.players.find(p=>p.id!==actor),plan=runtime.record(g.stadium)?.mainPlan;
 if(!p?.active||!o?.active||!plan||plan.mechanic!=='STADIUM_ACTIVE'||plan.endTurn)return [];
 if(!['marnieSearch','greatTree','basicBench'].includes(plan.mode))return [];
 const options=[];
 for(const a of actions){
  if(expired())return [];
  if(a.type!=='use_stadium'||a.sourceInstanceId!==stadiumId(g.stadium))continue;
  const sel=a.selections||{};
  let units=0,target=null;
  if(plan.mode==='greatTree'){
   target=[p.active,...p.bench].find(c=>stadiumId(c)===sel.treeTarget?.[0]);
   if(!target)continue;
   units=Object.entries(sel).filter(([k,v])=>/^tree(First|Second)\d+(?:_\d+)?$/.test(k)&&Array.isArray(v)&&v.length===1).length;
   if(units>2)continue;
   // Private evolution identities are deliberately stripped by policyCandidates.
   // A public target is sufficient to request the canonical opaque search.
   // Zero visible units means unknown, not zero actual evolutions.
   if(!units&&(target.basic!==true||target.enteredTurn>=g.turnNumber||target.evolvedTurn===g.turnNumber))continue;
  }else{
   units=Array.isArray(sel.cards)?sel.cards.length:0;
   if(!units)continue;
   if(plan.mode==='basicBench'&&p.bench.length>=2)continue;
  }
  options.push({action:a,mode:plan.mode,units:units||null,target:target?.name??null,opaque:units===0});
 }
 return options.sort((a,b)=>(b.units??0)-(a.units??0));
}
function chooseUsefulStadiumBeforeEnd(input,normal,runtime,{expired=()=>false}={}){
 // First narrow candidate: never replace attack, exact terminal choice,
 // paid preparation, or a last-prize line. Only test before passing.
 if(normal?.type!=='end_turn'||expired())return normal;
 const g=input.observation,p=g.players.find(p=>p.id===g.turnPlayer),o=g.players.find(p=>p.id!==g.turnPlayer);
 if(!p||!o||p.prizes<=1||o.prizes<=1||input.legalActions.some(a=>a.type==='attack_turn'))return normal;
 const options=stadiumSearchOptions(input,runtime,{expired});
 // An opaque Great Tree declaration may fail to find a card. Never treat
 // it as proof of evolution; use only once, before a pass, with a public target.
 return expired()?normal:options[0]?.action??normal;
}
module.exports={stadiumSearchOptions,chooseUsefulStadiumBeforeEnd};
