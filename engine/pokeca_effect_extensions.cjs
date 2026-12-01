'use strict';
// Generated, provenance-gated records only. No runtime registration of self-certified JSON.
const data=require('./pokeca_effect_extension_data');
function catalog(base){
 const used=new Set(base.records.map(r=>r.officialCardId));
 const tera=new Set(data.officialTeraPrints||[]);
 const extensions=data.records.map(r=>{
  if(used.has(r.officialCardId)||r.deckPrintAdopted!==false||
     !(r.category==='pokemon'?r.attacks.length&&[...r.attacks,...r.abilities].every(e=>e.plan):r.mainPlan))
   throw Error('INVALID_EFFECT_EXTENSION');
  used.add(r.officialCardId);
  if(!tera.delete(r.officialCardId))return r;
  if(r.category!=='pokemon')throw Error('INVALID_OFFICIAL_TERA_PRINT');
  return {...r,facts:{...r.facts,teraBenchProtection:true}};
 });
 if(tera.size)throw Error('UNKNOWN_OFFICIAL_TERA_PRINT');
 return {...base,records:[...base.records,...extensions],extensionScope:data.scope,blockedExtensions:data.blocked};
}
module.exports={catalog};
