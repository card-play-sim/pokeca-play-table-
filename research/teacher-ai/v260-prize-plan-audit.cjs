'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const dir='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const roles=fs.readFileSync('research/teacher-ai/v260-dynamic-roles.cjs','utf8').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const plan=fs.readFileSync('research/teacher-ai/v260-prize-plan.cjs','utf8').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describePrizePlans};','');
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+roles+'\n'+plan+"\nglobalThis.__plan=(g,actor)=>describePrizePlans(g,actor,require('./pokeca_reference_effect_runtime'));\n})();\n"+needle),ctx);
const json=JSON.stringify;
let all=0,eligible=0,oldDisabled=0,newPrimary=0,newReserve=0,twoStage=0,unknown=0,checks=0;
const lossExamples=[];
for(const f of fs.readdirSync(dir).filter(p=>/^v260-pre-attack-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
 for(const row of r.rows){
  all++;const g=row.observation,who=row.actor;
  if(g.turnPlayer!==who||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active))continue;
  const before=json(g),p=ctx.__plan(g,who);assert(p);eligible++;
  assert.equal(json(g),before);checks++;
  const old=evaluateTeacherBoard(g,who);
  if(!old.readinessComplete)oldDisabled++;
  if(p.primary)newPrimary++;
  if(p.reserve)newReserve++;
  if(p.unknown.length)unknown++;
  if(p.lines.some(x=>x.depth===2))twoStage++;
  assert(p.lines.every(x=>x.energyMissing>=x.missingAfterKnownHand&&x.energyMissing>=x.coloredMissing&&x.prepLowerBound>=x.depth&&x.targets.every(t=>t.prizeCredit<=p.remainingPrizes)));checks++;
  if(p.reserve)assert.notEqual(p.primary.holder,p.reserve.holder);
  if(eligible%17===0){
   const clone=JSON.parse(before);clone.referenceRngState=1;assert.equal(ctx.__plan(clone,who),null);delete clone.referenceRngState;
   clone.players.find(x=>x.id!==who).hand=[{id:'private'}];assert.equal(ctx.__plan(clone,who),null);checks+=2;
  }
  if(r.outcome==='loss'&&row.actor===r.spec.candidateSeat&&p.lines.some(x=>x.depth===2)&&lossExamples.length<8)lossExamples.push({match:r.spec.index,step:row.step,turn:row.turn,primary:p.primary,reserve:p.reserve,knownTwoStage:p.lines.filter(x=>x.depth===2).slice(0,3)});
 }
}
assert.equal(all,934);assert(eligible>0);
const report={sourceRun:49114941310,scope:'offline nominal planning descriptors; no action changes; no actual future draws, damage or turn-count proof',all,eligible,oldDisabled,newPrimary,newReserve,twoStage,unknown,checks,lossExamples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-prize-plan-audit.json',JSON.stringify(report,null,2));console.log(json(report));
