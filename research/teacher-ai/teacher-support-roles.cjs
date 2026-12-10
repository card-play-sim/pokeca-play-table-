'use strict';
// Offline diagnostics only. Compiled command presence indicates a potential role,
// NOT legal activation, effect success, or a proved strategic benefit.
const assert=require('node:assert/strict');
const TYPES=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const C=new Set(['無色','C']);
const id=c=>c?.id||c?.cardId;
const field=p=>[p.active,...p.bench].filter(Boolean);
function gap(c){
 if(!Array.isArray(c.attacks)||!c.attacks.length||!Array.isArray(c.energyCards)||c.energyCards.some(e=>!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'||!TYPES.has(e.energyType)))return null;
 let best=Infinity;
 for(const a of c.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>TYPES.has(t)||C.has(t))||!/^\d+$/.test(String(a.damage)))return null;
  if(Number(a.damage)<=0)continue;
  const pool=c.energyCards.map(e=>e.energyType);let missing=0;
  for(const t of a.cost.filter(t=>!C.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(t=>C.has(t)).length-pool.length);
  best=Math.min(best,missing);
 }
 return Number.isFinite(best)?best:null;
}
function inspectTeacherSupport(state,actor,resolveRecord){
 assert(state?.status==='active'&&Array.isArray(state.players)&&state.players.length===2,'active two-player state required');
 assert(typeof resolveRecord==='function','compiled record resolver required');
 const p=state.players.find(x=>x.id===actor);assert(p&&Array.isArray(p.bench)&&Array.isArray(p.hand),'player missing');
 const roster=field(p),live=roster.filter(c=>Number.isFinite(c.hp)&&Number.isFinite(c.damage)&&c.hp>c.damage);
 const reserve=live.filter(c=>c!==p.active),readiness=reserve.map(c=>({instanceId:id(c),missingBasicEnergy:gap(c)}));
 const hand=p.hand.length,deck=Number.isInteger(p.deckCount)&&p.deckCount>=0?p.deckCount:null;
 const demand={handCount:hand,deckCount:deck,draw:deck===null?'unknown':deck<=1?'deckout_risk':hand<=2?'high':'normal',search:deck===null?'unknown':deck===0?'empty_deck':hand<=2?'high':'normal',energyAcceleration:readiness.some(r=>r.missingBasicEnergy>0)?'reserve_needs_energy':readiness.some(r=>r.missingBasicEnergy===null)?'unknown':'no_known_reserve_gap'};
 const candidates=live.map(c=>{
  const record=resolveRecord(c);const roles=new Set(),effects=[];
  if(record){
   for(const [source,list] of [['ability',record.abilities],['attack',record.attacks]])for(const e of list||[]){
    const commands=e.plan?.commands;if(!Array.isArray(commands)||!commands.every(x=>typeof x==='string'))continue;
    const found=[];for(const [command,role] of [['DRAW','draw'],['SEARCH_DECK','search'],['ATTACH_ENERGY','energy_acceleration']])if(commands.includes(command)){roles.add(role);found.push(role);}
    if(found.length)effects.push({source,effectId:e.effectId??null,roles:found,activation:'unverified'});
   }
  }
  return {instanceId:id(c),location:c===p.active?'active':'bench',roles:[...roles],effects,recordResolved:!!record,remainingHp:c.hp-c.damage,prizeCount:Number.isInteger(c.prizeCount)?c.prizeCount:null};
 });
 return {scope:'offline_support_diagnostics',demand,reserveReadiness:readiness,candidates,annotationApproved:false,adoptionApproved:false};
}
// A wall is only a candidate when a trusted engine adapter has compared a
// complete opponent reply set and a legal return route. No HP-only shortcut.
// This validates the shape and consequences of receipts, not their provenance.
function assessWall(receipt){
 if(!receipt||receipt.replyCoverageComplete!==true||receipt.switchLegal!==true||receipt.returnLegal!==true||receipt.returnAttackReady!==true||receipt.mainSurvivesAllReplies!==true||receipt.selfLoss!==false||!Array.isArray(receipt.replies)||!receipt.replies.length)return {status:'unresolved',adoptionApproved:false};
 if(!Number.isInteger(receipt.returnEnergyCost)||receipt.returnEnergyCost<0||!Number.isInteger(receipt.availableReturnEnergy)||receipt.availableReturnEnergy<receipt.returnEnergyCost||!Number.isInteger(receipt.opponentPrizes)||receipt.opponentPrizes<1||receipt.opponentPrizes>6)return {status:'unresolved',adoptionApproved:false};
 if(receipt.replies.some(r=>r.exact!==true||typeof r.wallSurvives!=='boolean'||!Number.isInteger(r.prizesLost)||r.prizesLost<0||typeof r.opponentWins!=='boolean'))return {status:'unresolved',adoptionApproved:false};
 if(receipt.replies.some(r=>r.opponentWins||r.prizesLost>=receipt.opponentPrizes||!r.wallSurvives))return {status:'unsafe_return_route',adoptionApproved:false};
 return {status:'candidate_only',worstPrizesLost:Math.max(...receipt.replies.map(r=>r.prizesLost)),returnEnergyCost:receipt.returnEnergyCost,annotationApproved:false,adoptionApproved:false};
}
module.exports={inspectTeacherSupport,assessWall};
