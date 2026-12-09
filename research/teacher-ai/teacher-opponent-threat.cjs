'use strict';
// Offline full-information research. Structural attack/evolution potential,
// not canonical legality, exact damage, draw prediction, or a verified label.
const assert=require('node:assert/strict');
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
const colorless=t=>t==='無色'||t==='C';
const species=c=>c.species||c.name;
const basic=e=>e&&!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&types.has(e.energyType);
function attackValue(card,energies){
 if(!Array.isArray(energies)||!energies.every(basic)||!Array.isArray(card.attacks)||!card.attacks.length)return null;
 let value=0;
 for(const a of card.attacks){
  if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless(t))||!/^\d+$/.test(String(a.damage))||!Number.isSafeInteger(Number(a.damage)))return null;
  const pool=energies.map(e=>e.energyType);let missing=0;
  for(const t of a.cost.filter(t=>!colorless(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
  missing+=Math.max(0,a.cost.filter(colorless).length-pool.length);
  value=Math.max(value,Math.min(1,Number(a.damage)/300)/(1+missing)**2);
 }
 return value;
}
function inspectThreat(player,profile){
 assert(Array.isArray(player?.hand)&&Array.isArray(player.bench)&&Array.isArray(profile?.attackers),'invalid threat input');
 const field=[player.active,...player.bench].filter(Boolean).filter(c=>c.hp>c.damage);
 const rows=field.map(c=>{
  const current=attackValue(c,c.energyCards);let complete=current!==null;
  let potential=0,deckOnly=0;
  // Follow structural evolution paths, counting only exact predecessor
  // relationships and physically present cards. Never use prize cards or
  // discard as immediately accessible. Deck order is deliberately ignored.
  for(const candidate of profile.attackers){for(const route of candidate.routes){
   const pos=route.indexOf(species(c));if(pos<0||pos===route.length-1)continue;
   const stages=route.slice(pos+1);if(stages.length>2)continue;
   function walk(cards,index,used,callback){
    if(index===stages.length){callback(cards[used.at(-1)]);return;}
    for(let i=0;i<cards.length;i++)if(!used.includes(i)&&cards[i].kind==='pokemon'&&species(cards[i])===stages[index]&&cards[i].evolvesFrom===route[pos+index])walk(cards,index+1,[...used,i],callback);
   }
   walk(player.hand,0,[],end=>{const v=attackValue(end,c.energyCards);if(v===null)complete=false;else potential=Math.max(potential,v/(1+stages.length));});
   if(Array.isArray(player.deck))walk([...player.hand,...player.deck],0,[],end=>{const v=attackValue(end,c.energyCards);if(v!==null)deckOnly=Math.max(deckOnly,v/(1+stages.length));});
  }}
  return {current,potential,deckOnly,complete};
 });
 const complete=rows.every(r=>r.complete);
 // A single hand evolution card cannot be credited to multiple bench slots.
 // Use the best potential route only; current attackers are independent.
 const current=rows.map(r=>r.current??0).sort((a,b)=>b-a);
 const bestCurrent=current[0]||0,backup=current[1]||0;
 const bestPotential=Math.max(0,...rows.map(r=>r.potential));
 const value=complete?Math.min(1,Math.max(bestCurrent,bestPotential)+.25*backup):null;
 return {complete,value,bestCurrent,backup,bestPotential,accessibleIncludingDeck:Math.max(0,...rows.map(r=>r.deckOnly)),scope:'offline_structural_threat_proxy',annotationApproved:false,adoptionApproved:false};
}
module.exports={inspectThreat};
