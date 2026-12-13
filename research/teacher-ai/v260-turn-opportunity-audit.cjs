'use strict';
// Offline audit of turn-ending decisions. This is a measurement, not a policy.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const archive='reports/v260-human-strategy-20261213/paired-ten-archive';
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,`
globalThis.__turnAudit=(input,normal)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),g=input.observation,who=g.turnPlayer;
 const own=g.players.find(p=>p.id===who),enemy=g.players.find(p=>p.id!==who),actions=input.legalActions;
 if(g.pendingReferenceChoice||g.pendingPrizeSelection||!own?.active||!enemy?.active)return null;
 const freeInfo=actions.filter(a=>{
  if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)return false;
  const p=effectPlan(own,a,runtime);
  if(!p||p.selfKnockout)return false;
  const hand=own.hand.length,commands=p.commands?.join(',');
  const n=p.mechanic==='RECON'&&commands==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK'?1:
    commands==='DRAW'?(p.mechanic==='DASH'?2:p.mechanic==='ABILITY_DRAW_CARDS'?p.amount:p.mechanic==='HAND_LIMIT_DRAW_ABILITY'?p.limit-hand:0):0;
  return Number.isInteger(n)&&n>0&&own.deckCount-n>=3&&hand+n<=9;
 }).map(a=>({type:a.type,source:field(own).find(c=>id(c)===a.sourceInstanceId)?.name,mechanic:effectPlan(own,a,runtime)?.mechanic}));
 const attackMetric=(s,a)=>{
  const hit=runtime.previewAIAttack(s,who,a,{evaluateKnockout:true,publicEnergyMove:true});
  const proof=runtime.previewAITerminal(s,who,a);
  const target=s.players.find(p=>p.id!==who).active;
  return {exact:hit?.exact===true,damage:Number.isFinite(hit?.damage)?hit.damage:null,win:proof?.outcome==='win',loss:proof?.outcome==='loss',
   taken:Number.isFinite(proof?.taken)?proof.taken:null,ko:hit?.exact===true&&Number.isFinite(hit.damage)&&hit.damage>=target.hp-target.damage};
 };
 const direct=actions.filter(a=>a.type==='attack_turn').map(a=>({action:a,...attackMetric(g,a)}));
 const chosen=normal.type==='attack_turn'?attackMetric(g,normal):{exact:true,damage:0,win:false,loss:false,taken:0,ko:false};
 const compared=[];
 // One deterministic preparation only; never infer hidden draws or coin outcomes.
 const prep=actions.filter(a=>['attach_energy','evolve','retreat','play_item','play_supporter','use_ability'].includes(a.type));
 const seen=new Set();
 for(const a of prep){
  if(seen.size>=48)break;
  const key=JSON.stringify(a);if(seen.has(key))continue;seen.add(key);
  const after=runtime.previewAITransition(g,who,a,{tactical:true});
  if(!after)continue;
  for(const move of runtime.previewAIOptions(after,who,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
   const hit=attackMetric(after,move);
   if(hit.loss)continue;
   const improves=hit.win&&!chosen.win||!chosen.win&&hit.exact&&chosen.exact&&
     ((hit.taken??0)>(chosen.taken??0)||hit.ko&&!chosen.ko||hit.damage>=(chosen.damage??0)+40);
   if(improves)compared.push({preparation:a.type,attack:move.attackIndex,...hit});
  }
 }
 return {freeInfo,directCount:direct.length,directWins:direct.filter(a=>a.win).length,chosen,
   prepMenu:prep.length,prepExamined:seen.size,improvements:compared.slice(0,5),improvementCount:compared.length,
   ownActive:own.active.name,ownPrizes:own.prizes,oppPrizes:enemy.prizes};
};
`+needle),ctx);
let all=0,candidate=0,terminalChoices=0,freeInfo=0,improvement=0,directAttackBeforeEnd=0;
const rows=[];
for(const name of fs.readdirSync(archive).filter(p=>/^v260-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,name))));
 for(const row of r.rows){
  all++;
  if(row.actor!==r.spec.candidateSeat)continue;
  candidate++;
  if(!['attack_turn','end_turn'].includes(row.normal.type))continue;
  const i={observation:row.observation,legalActions:row.legalActions};
  const a=i.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(row.normal));assert(a);
  assert(!Object.hasOwn(i.observation,'referenceRngState'));
  assert(i.observation.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===row.actor||!p.hand?.length&&!p.strategyDeckProfile)));
  const before=JSON.stringify(i),result=ctx.__turnAudit(i,a);
  assert.equal(JSON.stringify(i),before);
  if(!result)continue;
  terminalChoices++;
  freeInfo+=Number(result.freeInfo.length>0);
  improvement+=Number(result.improvementCount>0);
  directAttackBeforeEnd+=Number(a.type==='end_turn'&&result.directCount>0);
  rows.push({match:r.spec.index,step:row.step,turn:row.turn,normal:a.type,reason:row.reason,...result});
 }
}
assert.equal(all,376);assert.equal(candidate,188);
const report={sourceRun:49113744452,scope:'offline opportunity audit; printed damage and canonical previews, not proof of improved win rate; free information may be strategically unnecessary',all,candidate,terminalChoices,freeInfo,improvement,directAttackBeforeEnd,rows};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-turn-opportunity.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
