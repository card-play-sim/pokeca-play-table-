'use strict';
// Research-only final action guard. Use the actual public policy menu, not
// newly generated actions that the dispatch gateway may not accept.
function chooseVerifiedAllocationWin(input,incumbent,project,expired=()=>false){
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const fallback=(reason,examined=0)=>({action:incumbent,reason,examined,verifiedWin:false});
 if(!g||!Array.isArray(menu)||!menu.some(a=>same(a,incumbent)))return fallback('invalid_input');
 if(g.status!=='active'||g.phase!=='main'||!g.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||
    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||(p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))))return fallback('nonpublic_or_pending');
 const allocation=a=>a.type==='attack_turn'&&a.selections?.allocation&&typeof a.selections.allocation==='object';
 const choices=menu.filter(allocation).slice(0,24);
 if(allocation(incumbent)&&!choices.some(a=>same(a,incumbent)))choices.unshift(incumbent);
 // Preserve incumbent first when it is itself a verified winning allocation.
 choices.sort((a,b)=>Number(same(b,incumbent))-Number(same(a,incumbent)));
 let examined=0;
 for(const action of choices){
  if(expired())return fallback('deadline',examined);
  let result;
  try{result=project(g,actor,action);}catch{return fallback('projection_error',examined);}
  examined++;
  if(expired())return fallback('deadline',examined);
  if(result?.known===true&&result.win===true&&Array.isArray(result.targets)&&result.targets.length>=2){
   return {action,reason:same(action,incumbent)?'incumbent_verified_multi_win':'verified_multi_win_override',examined,verifiedWin:true,prediction:result};
  }
 }
 return fallback(choices.length?'no_verified_multi_win':'no_allocation_in_menu',examined);
}
module.exports={chooseVerifiedAllocationWin};
