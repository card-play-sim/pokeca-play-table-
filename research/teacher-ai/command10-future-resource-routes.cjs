'use strict';
// Public-board resource hypotheses for the next one or two own turns.
// No assumption that a Pokemon survives, an evolution is legal today,
// a hidden card is drawn, or an attack succeeds.
const id=c=>c?.id||c?.cardId;
function knownRoutes(own,services){
 const routes=new Set(),unknown=[];
 const hand=own.hand||[],field=[own.active,...own.bench].filter(Boolean);
 const energy=[...new Set(hand.filter(c=>services.basic(c)).map(c=>c.energyType))];
 const species=c=>c.species||c.name;
 const printed=c=>String(services.record(c)?.officialCardId||'');
 function walk(root,card,path,used){
  const key=id(root)+':'+path.join('>');
  if(path.length)routes.add('evolution:'+key);
  const hypothetical={...card,energyCards:root.energyCards||[]};
  for(const type of energy){
   // A typed or colorless requirement must become easier to pay.
   // The runtime's attack potential is a heuristic, not a legal attack proof.
   const e=hand.find(x=>services.basic(x)&&x.energyType===type);
   try{
    const gain=services.power({...hypothetical,energyCards:[...hypothetical.energyCards,e]})-services.power(hypothetical);
    if(Number.isFinite(gain)&&gain>0.001)routes.add('energy:'+key+':'+type);
   }catch{unknown.push(key+':'+type);}
  }
  if(path.length>=2)return;
  for(const next of hand){
   if(next.kind!=='pokemon'||!next.evolvesFrom||next.evolvesFrom!==species(card)||used.has(id(next)))continue;
   const p=printed(next);
   if(!p){unknown.push(key+':unidentified_print');continue;}
   walk(root,next,[...path,p],new Set([...used,id(next)]));
  }
 }
 for(const root of field)walk(root,root,[],new Set());
 return {routes:[...routes].sort(),unknown:[...new Set(unknown)].sort()};
}
module.exports={knownRoutes};
