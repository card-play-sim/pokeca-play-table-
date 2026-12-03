'use strict';
// One-time integration transplant for 05. Baseline 0c1f89c91d80011b6c68c96d7aae3d56a83967e4.
// Applies only to the existing source files; never writes generated artifacts or deploys.
function transplant(compiler,runtime){
 const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error("anchor "+a.slice(0,120));return s.replace(a,b);};
 const grammar=String.raw` if(kind==='ABILITY'&&generic==="このポケモンは、場にいるかぎりもとのタイプに加え、自分のベンチポケモン全員と同じタイプも持つ。(2種類以上のタイプのポケモンがいるなら、それぞれのタイプも持つ。)")return {mechanic:'PASSIVE_SYNC_TYPES',commands:['ADD_STATE'],sharedWording:true};
 const fieldDualType=kind==='ABILITY'&&generic.match(/^このポケモンは、場にいるかぎり\[(草|炎|水|雷|超|闘|悪|鋼|竜|無色)\]と\[(草|炎|水|雷|超|闘|悪|鋼|竜|無色)\]の2つのタイプになる。$/);
 if(fieldDualType&&fieldDualType[1]!==fieldDualType[2])return {mechanic:'PASSIVE_FIELD_DUAL_TYPE',commands:['ADD_STATE'],types:[fieldDualType[1],fieldDualType[2]],sharedWording:true};
 if(kind==='ABILITY'&&generic==="このポケモンに「ブーストエナジー未来」がついているかぎり、このポケモンは[闘]と[鋼]の2つのタイプになる。")return {mechanic:'PASSIVE_FIELD_DUAL_TYPE',commands:['ADD_STATE'],types:["闘","鋼"],requiresTool:'ブーストエナジー未来',sharedWording:true};`;
 compiler=once(compiler," const generic=text.normalize('NFKC');"," const generic=text.normalize('NFKC');\n"+grammar);
 runtime=once(runtime,"const passive=new Set([","const passive=new Set(['PASSIVE_FIELD_DUAL_TYPE','PASSIVE_SYNC_TYPES',");
 const fn="function enabledAbilities(g,card){return record(card)?.abilities.filter(a=>connected(a.plan)&&abilityEnabled(g,card,a))||[];}";
 runtime=once(runtime,fn,fn+`
 // A continuous type ability is field-only. All callers use the current state,
 // not a cached card.types value that can survive movement or suppression.
 function effectiveTypes(g,card){
  const printed=record(card)?.facts.types||[],owner=inPlay(g).find(x=>x.card===card)?.player;
  if(!card||!owner)return printed;
  const intrinsic=c=>{
   const base=record(c)?.facts.types||[];
   const plan=enabledAbilities(g,c).map(a=>a.plan).find(p=>p.mechanic==='PASSIVE_FIELD_DUAL_TYPE'&&(!p.requiresTool||(c.tools||[]).some(t=>String(record(t)?.name||'').normalize('NFKC').replace(/\\s+/g,'')===p.requiresTool.normalize('NFKC').replace(/\\s+/g,''))));
   return plan?[...plan.types]:[...base];
  };
  const own=intrinsic(card);
  if(!enabledAbilities(g,card).some(a=>a.plan.mechanic==='PASSIVE_SYNC_TYPES'))return own;
  return [...new Set([...own,...owner.bench.flatMap(intrinsic)])];
 }`);
 const needsG=['matchesNamedType','typedEnergyEffects','massRouteHolderEligible','massRouteTargets','scopeHealTargets','trainerConfusionTargets','massHealTargets','stackReturnTargets','darkChainTargets','stadiumPsychicCount','attackMetric','massContext','handAttachBenchTriggered','selfAttackRecycleCandidates'];
 for(const n of needsG)runtime=runtime.replace(new RegExp('\\b'+n+'\\(','g'),n+'(g,');
 const fieldFns=new Set(['matchesNamedType','typedEnergyEffects','conditionalDamageBonus','energyTeamReduction','energyAttackEffectGuard','damages','typesConflictForIgnore','hitRetaliations','noteAttackPrizeReduction','damage','retrySpec','retryContext','massRouteHolderEligible','scopeHealTargets','trainerConfusionTargets','massHealTargets','boardBonusApplies','massContext','handAttachBenchTriggered','stackReturnTargets','darkChainTargets','trainerStageTargets','fieldEvolutionTargets','requests','abilityCheck','forestEvolutionAllowed','stadiumPsychicCount','stadiumCanUse','stadiumActiveRequests','onBench','attackMetric','applyPlan','completeReferenceTurn']);
 let current='';
 runtime=runtime.split('\n').map(line=>{
  const m=line.match(/^function (\w+)\(/);if(m)current=m[1];
  if(!fieldFns.has(current)||!line.includes('facts.types')&&!line.includes('facts.types'))return line;
  if(current==='attackMetric'&&line.includes('ownDiscardTypedPokemon'))return line;
  if(current==='forestEvolutionAllowed')return line.replace("record(source)?.facts.types","effectiveTypes(g,source)");
  if(current==='matchesNamedType')return line.replace('r.facts.types','effectiveTypes(g,card)');
  if(current==='massRouteHolderEligible')return line.replaceAll('r.facts.types','effectiveTypes(g,c)');
  if(current==='trainerStageTargets')return line.replace('r.facts.types','effectiveTypes(g,mon)');
  if(current==='boardBonusApplies'&&line.includes("case 'opponentType'"))return line.replace('facts.types','effectiveTypes(g,o.active)');
  if(current==='damages')line=line.replace('attacker.facts.types','effectiveTypes(g,source)');
  return line.replace(/record\(([\w.]+)\)(?:\?\.|\.)facts\.types(?:\|\|\[\])?/g,(_,c)=>'effectiveTypes(g,'+c+')').replace(/effectiveTypes\(g,([\w.]+)\)\?\.includes/g,'effectiveTypes(g,$1).includes');
 }).join('\n');
 runtime=once(runtime,"  card.hp=r.facts.hp+maxHpBonus(g,card);card.prizeCount=r.facts.prizeCount;","  card.hp=r.facts.hp+maxHpBonus(g,card);card.prizeCount=r.facts.prizeCount;\n  card.types=[...effectiveTypes(g,card)];");
 runtime=once(runtime,"'validationBase'])delete out[k];return out;}","'validationBase'])delete out[k];const print=record(out);if(print?.category==='pokemon')out.types=[...print.facts.types];return out;}");
 runtime=once(runtime,"module.exports={markLiveCoinGame,","module.exports={effectiveTypes,markLiveCoinGame,");
 return {compiler,runtime};
}
module.exports={transplant};
if(require.main===module){const fs=require('node:fs');const paths=['engine/reference-effect-plans.cjs','engine/pokeca_reference_effect_runtime.cjs'];const result=transplant(...paths.map(p=>fs.readFileSync(p,'utf8')));for(const [i,p] of paths.entries())fs.writeFileSync(p,i?result.runtime:result.compiler);}
