'use strict';
// Offline structural prize routes. Counts DISTINCT currently live Pokemon.
// Does not infer prizes from card names, simulate attacks or award prizes.
// Future benching, prize modifiers, prevention and effect KOs require engine search.
function inspectPrizeRoute(attacker,defender){
 const unknown={complete:false,minKnockouts:null,value:null,availablePrizes:null};
 const goal=attacker?.prizes;
 if(!Number.isInteger(goal)||goal<1||goal>6||!Array.isArray(defender?.bench)||!defender.active)return unknown;
 const field=[defender.active,...defender.bench];
 if(field.length>9||field.some(c=>!c||!Number.isFinite(c.hp)||c.hp<=0||!Number.isFinite(c.damage)||c.damage<0))return unknown;
 const live=field.filter(c=>c.damage<c.hp);
 if(live.some(c=>!Number.isInteger(c.prizeCount)||c.prizeCount<1||c.prizeCount>3))return unknown;
 // At most one use per current field position; no fabricated future targets.
 const dp=Array(goal+1).fill(Infinity);dp[0]=0;
 for(const c of live){const next=dp.slice();for(let n=0;n<=goal;n++){
  const k=Math.min(goal,n+c.prizeCount);next[k]=Math.min(next[k],dp[n]+1);
 }for(let n=0;n<=goal;n++)dp[n]=next[n];}
 const minKnockouts=Number.isFinite(dp[goal])?dp[goal]:null;
 return {complete:true,minKnockouts,value:minKnockouts===null?0:1/minKnockouts,availablePrizes:live.reduce((sum,c)=>sum+c.prizeCount,0),scope:'current_field_printed_prize_proxy_not_legal_win_route',annotationApproved:false,adoptionApproved:false};
}
module.exports={inspectPrizeRoute};
