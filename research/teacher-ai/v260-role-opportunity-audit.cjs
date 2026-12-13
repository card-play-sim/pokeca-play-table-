'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const directory=process.argv[2],output=process.argv[3];
const read=p=>fs.readFileSync('research/teacher-ai/'+p,'utf8');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const roles=read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const info=read('v260-evolution-information.cjs').replace('module.exports={preserveEvolutionInformation};','');
const evo=read('v260-role-evolution.cjs').replace("const {describeRoles,roleInformation,rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={chooseRoleEvolution};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(bundle.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(bundle.replace(needle,roles+'\n'+info+'\n'+evo+`
globalThis.__audit=(i,n)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),g=i.observation;
 const target=chooseRoleEvolution(i,n,runtime);
 const information=preserveEvolutionInformation(i,target,runtime);
 return {target:target!==n,information:information!==target,chosen:information};
};
`+needle),ctx);
const id=c=>c?.id||c?.cardId, json=JSON.stringify;
const files=fs.readdirSync(directory,{recursive:true}).filter(p=>/^v260-paired-\d+\.json$/.test(path.basename(p))).sort();
assert.equal(files.length,10);
const totals={rows:0,candidateRows:0,normalEvolution:0,candidateNormalEvolution:0,candidatePublicStrategyEvolution:0,evolutionMenu:0,candidateEvolutionMenu:0,candidateEvolutionNotSelected:0,candidateBenchEvolutionMenu:0,candidateSelectedBenchEvolution:0,candidateSelectedActiveEvolution:0,candidateSelectedBenchWithOtherTarget:0,candidateSelectedBenchWithAbility:0,candidateSelectedOfflineChanged:0,candidateAlternativeEvolutionOpportunity:0,candidateFinalPrizeExcluded:0};
const decisions={},games=[],examples=[];
fs.mkdirSync(output,{recursive:true});
for(const f of files){
 const raw=fs.readFileSync(path.join(directory,f)),r=JSON.parse(raw);
 assert.equal(r.baseline,'741b99f1edf0b020369222fbfd9736a0a33e0d41');
 assert.equal(r.status,'finished');assert(!r.failure);
 assert.equal(path.basename(f),'v260-paired-'+r.spec.index+'.json');
 const game={index:r.spec.index,rows:r.rows.length,candidateRows:0,candidateEvolutionMenu:0,candidateNormalEvolution:0,candidateChangedOffline:0};
 for(const row of r.rows){
  totals.rows++;
  const g=row.observation,actor=row.actor,own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
  assert(!Object.hasOwn(g,'referenceRngState'));
  assert(g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
  assert(row.legalActions.some(a=>json(a)===json(row.normal)));
  const evolution=row.legalActions.filter(a=>a.type==='evolve');
  const bench=evolution.filter(a=>own.bench.some(c=>id(c)===a.targetInstanceId));
  totals.normalEvolution+=Number(row.normal.type==='evolve');totals.evolutionMenu+=Number(evolution.length>0);
  if(actor!==r.spec.candidateSeat)continue;
  totals.candidateRows++;game.candidateRows++;
  decisions[row.normal.type]=(decisions[row.normal.type]||0)+1;
  if(!evolution.length)continue;
  totals.candidateEvolutionMenu++;game.candidateEvolutionMenu++;
  totals.candidateBenchEvolutionMenu+=Number(bench.length>0);
  if(row.normal.type!=='evolve')totals.candidateEvolutionNotSelected++;
  else{
   totals.candidateNormalEvolution++;game.candidateNormalEvolution++;
   totals.candidatePublicStrategyEvolution+=Number(row.reason==='public_strategy');
   const selectedBench=bench.some(a=>json(a)===json(row.normal));
   totals.candidateSelectedBenchEvolution+=Number(selectedBench);
   totals.candidateSelectedActiveEvolution+=Number(!selectedBench);
   if(selectedBench){
    totals.candidateSelectedBenchWithOtherTarget+=Number(bench.some(a=>a.cardId===row.normal.cardId&&a.targetInstanceId!==row.normal.targetInstanceId));
    totals.candidateSelectedBenchWithAbility+=Number(row.legalActions.some(a=>a.type==='use_ability'&&a.sourceInstanceId===row.normal.targetInstanceId));
   }
  }
  if(own.prizes<=1||enemy.prizes<=1)totals.candidateFinalPrizeExcluded++;
  const input={observation:g,legalActions:row.legalActions},before=json(input);
  const normal=input.legalActions.find(a=>json(a)===json(row.normal));
  if(normal.type==='evolve'){
   const v=ctx.__audit(input,normal);
   if(v.target||v.information){totals.candidateSelectedOfflineChanged++;game.candidateChangedOffline++;}
  }
  const opportunities=[];
  // Diagnostic counterfactual only: conditional on choosing an evolution.
  // This does not prove the evolution itself is superior to the actual action.
  for(const a of bench){
   const v=ctx.__audit(input,a);
   if(v.target||v.information)opportunities.push({target:v.target,information:v.information,from:a.type,to:v.chosen.type});
  }
  if(opportunities.length)totals.candidateAlternativeEvolutionOpportunity++;
  assert.equal(json(input),before,'diagnostic mutated observation');
  examples.push({match:r.spec.index,step:row.step,turn:row.turn,normal:row.normal.type,reason:row.reason,evolutions:evolution.length,benchEvolutions:bench.length,ownPrizes:own.prizes,opportunities});
 }
 games.push(game);
 // Preserve the original synthetic match receipts without rerunning matches.
 fs.writeFileSync(path.join(output,path.basename(f)+'.br'),zlib.brotliCompressSync(raw));
}
assert.equal(totals.rows,376);
assert.equal(new Set(games.map(g=>g.index)).size,10);
const report={baseline:'741b99f1edf0b020369222fbfd9736a0a33e0d41',sourceRun:49113744452,scope:'offline recorded public observations only; no match replay, no timing or policy-quality claims',totals,decisions,games,examples};
fs.writeFileSync(path.join(output,'opportunity-audit.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
