'use strict';
// Research-only source transformation, not applied to the public engine.
function patchProjection(runtimeSource,evaluatorSource){
 const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error("source mismatch "+a);return s.replace(a,b);};
 let r=replace(runtimeSource,"function publicReadiness(state, actor, mon, exactProbe = false)","function publicReadiness(state, actor, mon, exactProbe = false, replacesId = undefined)");
 r=replace(r,"const original = field(owner).find(card => id(card) === id(mon));","const original = field(owner).find(card => id(card) === (replacesId ?? id(mon)));\n if (replacesId !== undefined && !original) return empty;");
 let e=replace(evaluatorSource,"function cardValue(state, actor, card, exact = false)","function cardValue(state, actor, card, exact = false, replacesId = undefined)");
 e=replace(e,"card.tools?.map(id),exact]","card.tools?.map(id),exact,replacesId,card.name,card.validationReference?.officialCardId,card.referenceDoubleBasicEnergyTypes]");
 e=replace(e,"runtime.publicReadiness(state,actor,card,exact)","runtime.publicReadiness(state,actor,card,exact,replacesId)");
 e=replace(e,"{...next,energyCards:card.energyCards,damage:card.damage});","{...next,energyCards:card.energyCards,damage:card.damage},false,id(card));");
 return {runtime:r,evaluator:e};
}
module.exports={patchProjection};
