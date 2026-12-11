'use strict';
// Isolated experiment; never loaded by the public Worker.
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {routeRankBonus}=require('./command10-route-rank.cjs');
const {evaluatePartial}=require('./command10-partial-board.cjs');
const {planRoleContext,disruptionValue,choosePurposefulAttack}=require('./command10-purpose.cjs');
const {visibleCompoundRisk}=require('./command10-compound-risk.cjs');
const configs=Object.freeze({
 baseline:{weights:{},tree:{}},
 A:{weights:{active:.9,reserves:1.5,evolution:1.5,survival:1.2},tree:{}},
 B:{weights:{prize:1.3,survival:1.4,hp:1.3,reserves:.9},tree:{}},
 C:{weights:{},tree:{iterations:48,nodeBudget:72,maxDepth:4}},
 E:{weights:{},tree:{rankMode:true}},
 F:{weights:{},tree:{}},
 G:{weights:{},tree:{purposeMode:true}},
 M:{weights:{},tree:{purposeMode:true,horizonMode:true}},
 J:{weights:{},tree:{purposeMode:true,horizonMode:true,deeperMode:true}},
 L:{weights:{},tree:{purposeMode:true,horizonMode:true,compoundMode:true}},
 D:{weights:{prize:1.3,survival:1.4,hp:1.3,active:.9,reserves:1.5,evolution:1.5},tree:{iterations:48,nodeBudget:72,maxDepth:4}}
});
function config(name){if(!Object.hasOwn(configs,name))throw Error('unknown variant');return configs[name];}
function evaluateVariant(state,id,name){
 if(name==='F')return evaluatePartial(state,id).value;
 const b=evaluateTeacherBoard(state,id);
 if(name==='baseline'||name==='C'||name==='E'||name==='G'||name==='J')return b.value;
 const w=config(name).weights;
 return Math.max(-.95,Math.min(.95,Object.entries(b.terms).reduce((sum,[k,v])=>sum+v*(w[k]??1),0)));
}
// Instrument only the in-memory research bundle; the v259 file is untouched.
function instrumentBundle(source){
 const projection=require('node:fs').readFileSync(require('node:path').join(__dirname,'command10-horizon.insert.cjs'),'utf8');
 const changes=[
 ["function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate})","function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate,treeOptions={}})"],
 ["return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});","const plan=treeOptions.horizonMode===true?command10Plan(input,normal,runtime,evaluate,expired,undefined,null,planRoleContext,treeOptions.compoundMode===true?visibleCompoundRisk:null,treeOptions.deeperMode===true):null;\n  if(plan&&!expired()){onProgress(plan.action,{reason:'purpose_horizon',goal:plan.goal,roles:plan.roles,depth:plan.depth,transitions:plan.transitions,compared:plan.compared});return plan.action;}\n  const purposeful=treeOptions.purposeMode===true?choosePurposefulAttack(input,normal,runtime,expired,publicExchange,onProgress,planRoleContext,disruptionValue):normal;\n  return chooseTreeCandidate(input,purposeful,runtime,{...treeOptions,expired,evaluate,onProgress,onEvaluate});"],
 ["function chooseStrategicCandidate(input, tactical = false) {",[routeRankBonus,planRoleContext,disruptionValue,choosePurposefulAttack,visibleCompoundRisk].map(f=>f.toString()).join("\n")+"\nfunction chooseStrategicCandidate(input, tactical = false, rankMode=false) {"],
 ["const normal=chooseStrategicCandidate(input,true);","const normal=chooseStrategicCandidate(input,true,treeOptions.rankMode===true);"],
 ["(context && state === g ? developmentBonus(action, context, runtime) : 0);","(context && state === g ? developmentBonus(action, context, runtime) : 0)+(rankMode?routeRankBonus(state,side,rival,action):0);"],
 ["score: preparationRank(state, current, rival, action, strategy, runtime)","score: preparationRank(state, current, rival, action, strategy, runtime)+(rankMode?routeRankBonus(state,current,rival,action):0)"],
 ["iterations=32,nodeBudget=48,maxDepth=3,expired=()=>false,evaluate=null,onProgress=()=>{},onEvaluate=null","iterations=32,nodeBudget=48,maxDepth=3,expired=()=>false,evaluate=null,onProgress=()=>{},onEvaluate=null,rankMode=false"],
 ["score:preparationRank(state,side,rival,action,strategy,runtime)","score:preparationRank(state,side,rival,action,strategy,runtime)+(rankMode?routeRankBonus(state,side,rival,action):0)"],
 ["const estimate={damage:value,exact,...(exact&&energyAfterAttack?{energyAfterAttack}:{})};","const estimate={damage:value,exact,strategicMechanic:m,...(exact&&energyAfterAttack?{energyAfterAttack}:{})};"]
 ];
 for(const [old,next] of changes){
  if(source.split(old).length!==2)throw Error('unexpected baseline bundle boundary: '+old);
  source=source.replace(old,next);
 }
 const anchor='function chooseTeacherProCandidate(';
 if(source.split(anchor).length!==2)throw Error('unexpected policy insertion boundary');
 return source.replace(anchor,()=>projection+'\n'+anchor);
}
function roleDiagnostics(state,id){
 const p=state.players.find(p=>p.id===id);if(!p)return [];
 const roster=[p.active,...(p.bench||[])].filter(c=>c&&c.damage<c.hp);
 const basic=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
 const readiness=c=>{
  const e=c.energyCards;if(!Array.isArray(e)||e.some(x=>x.isSpecial||x.special||x.cardType==='SPECIAL_ENERGY'||!basic.has(x.energyType)))return null;
  const scores=(c.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.every(t=>basic.has(t)||t==='無色'||t==='C')&&/^\d+$/.test(String(a.damage))).map(a=>{
   const pool=e.map(x=>x.energyType);let missing=0;
   for(const t of a.cost.filter(t=>basic.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
   missing+=Math.max(0,a.cost.filter(t=>t==='無色'||t==='C').length-pool.length);
   return Number(a.damage)/(1+missing)**2;
  });
  return scores.length?Math.max(...scores):null;
 };
 const rank=roster.map(c=>({c,power:readiness(c)})).filter(x=>x.power!==null&&x.power>0).sort((a,b)=>b.power-a.power);
 return roster.map(c=>{
  const roles=[],power=readiness(c),evolution=(p.hand||[]).some(x=>x.evolvesFrom&&(x.evolvesFrom===(c.species||c.name)));
  if(rank[0]?.c===c)roles.push('primary_candidate');
  else if(power>0)roles.push('reserve_candidate');
  if(evolution)roles.push('visible_evolution_candidate');
  if(c===p.active&&rank[0]?.c!==c&&rank[0])roles.push('wall_candidate');
  if(c.abilities?.length)roles.push('support_possible');
  if(!roles.length)roles.push('unclassified_preserve');
  return {id:c.id,roles,power,evolution};
 });
}
module.exports={config,evaluateVariant,instrumentBundle,roleDiagnostics};
