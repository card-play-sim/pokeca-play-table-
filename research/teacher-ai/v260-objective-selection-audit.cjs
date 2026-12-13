'use strict';
// Diagnostic only: distinguish no-attack development and survival from
// attack-turn exchange. Never relax the public terminal safety gate.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const dir='reports/v260-human-strategy-20261213/prize-plan-ten-archive';
const previous=JSON.parse(fs.readFileSync(path.join(dir,'tree-selection-analysis.json')));
const cases=new Set(previous.rows.filter(r=>r.modern.bestEligible!==null&&r.modern.bestEligible<=r.modern.threshold).map(r=>r.match+':'+r.step));
assert.equal(cases.size,142);
const read=n=>fs.readFileSync('research/teacher-ai/'+n,'utf8');
const helpers=[
 read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};',''),
 read('v260-prize-plan.cjs').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describePrizePlans};',''),
 read('v260-prize-route.cjs').replace('module.exports={rankPrizeRoutes};','')
].join('\n');
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helpers+`
globalThis.__objective=(g,menu,chosen)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),actor=g.turnPlayer,own=g.players.find(p=>p.id===actor);
 const available=menu.filter(a=>a.type==='attack_turn');
 const before=describePrizePlans(g,actor,runtime);
 if(!before)return null;
 const score=p=>({primary:p.primary?.score||0,reserve:p.reserve?.score||0,objective:rankPrizeRoutes(p)?.primary?.score||0,field:p.fieldCount});
 const root=score(before);
 const eligible=menu.filter(a=>['bench_basic','attach_energy','evolve'].includes(a.type)&&!a.referenceTrainerCoinStart);
 const key=a=>a.type==='attach_energy'?JSON.stringify([a.type,a.target,own.hand[a.cardIndex]?.energyType]):JSON.stringify(a);
 const unique=[...new Map(eligible.map(a=>[key(a),a])).values()];
 const cap=24,chosenKey=key(chosen);
 if(eligible.some(a=>JSON.stringify(a)===JSON.stringify(chosen))){const i=unique.findIndex(a=>key(a)===chosenKey);if(i>=0)unique[i]=chosen;}
 const selected=unique.slice(0,cap);
 if(unique.length>cap&&!selected.some(a=>a===chosen)&&unique.includes(chosen))selected[cap-1]=chosen;
 const probes=[];
 for(const a of selected){
  const s=runtime.previewAITransition(g,actor,a,{tactical:true});if(!s)continue;
  const p=describePrizePlans(s,actor,runtime);if(!p)continue;
  const v=score(p);
  const hit=runtime.previewAIOptions(s,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.map(x=>({hit:runtime.previewAIAttack(s,actor,x,{evaluateKnockout:true,publicEnergyMove:true}),proof:runtime.previewAITerminal(s,actor,x)}));
  const proved=hit.filter(x=>x.proof&&x.proof.outcome!=='loss');
  probes.push({action:a,score:v,delta:{primary:v.primary-root.primary,reserve:v.reserve-root.reserve,objective:v.objective-root.objective,field:v.field-root.field},exactWin:proved.some(x=>x.proof.outcome==='win'),exactPrizes:Math.max(0,...proved.map(x=>x.proof.taken)),exactDamage:Math.max(0,...proved.filter(x=>x.hit.exact).map(x=>x.hit.damage||0)),primary:p.primary?.attacker??null,reserve:p.reserve?.attacker??null});
 }
 const normal=chosen.type==='end_turn'?{score:root,exactWin:false,exactPrizes:0,exactDamage:0}:probes.find(x=>JSON.stringify(x.action)===JSON.stringify(chosen));
 const alternatives=!available.length&&normal&&!normal.exactWin?probes.filter(x=>{
  if(JSON.stringify(x.action)===JSON.stringify(chosen)||x.exactPrizes<normal.exactPrizes||x.exactDamage<normal.exactDamage)return false;
  // Strong component-wise gains, not a lowered global attack threshold.
  const s=x.score,b=normal.score;
  return s.primary>=b.primary-1e-9&&s.reserve>=b.reserve-1e-9&&s.objective>=b.objective-1e-9&&s.field>=b.field&&
    (s.primary>b.primary+12||s.reserve>b.reserve+12||s.objective>b.objective+.12||s.field>b.field&&b.field===1);
 }):[];
 return {attackCount:available.length,root,ownBench:own.bench.length,menuCount:menu.length,eligible:eligible.length,unique:unique.length,probes:probes.length,limited:unique.length>cap,normal:normal??null,alternatives:alternatives.slice(0,6)};
};
`+'\n})();\n'+needle),ctx);
const json=JSON.stringify,rows=[],benchLoss=[];
let checks=0,all=0;
for(const archive of [dir,'reports/v260-human-strategy-20261213/pre-attack-ten-archive']){
 for(const f of fs.readdirSync(archive).filter(n=>/^v260-(prize-plan|pre-attack)-paired-\d+\.json\.br$/.test(n))){
  const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,f))));
  for(const row of r.rows){
   if(archive===dir)all++;
   if(row.actor!==r.spec.candidateSeat)continue;
   const g=row.observation,p=g.players.find(x=>x.id===row.actor);
   assert(!Object.hasOwn(g,'referenceRngState'));assert(g.players.every(x=>!x.deck?.length&&!x.prizeCards?.length&&(x.id===row.actor||!x.hand?.length&&!x.strategyDeckProfile)));
   if(archive===dir&&cases.has(r.spec.index+':'+row.step)){
    const input={g,menu:row.legalActions,chosen:row.chosen},before=json(input),v=ctx.__objective(g,row.legalActions,row.chosen);
    assert(v);assert.equal(json(input),before);checks++;
    assert(v.alternatives.every(a=>row.legalActions.some(x=>json(x)===json(a.action))));checks++;
    rows.push({match:r.spec.index,step:row.step,turn:row.turn,chosen:row.chosen.type,active:p.active?.name,...v});
   }
   // Separate observed all-Pokemon loss: inspect the actual known hand
   // and legal menus, not speculative successful deck searches.
   if(archive!==dir&&r.spec.index===8&&r.outcome==='loss'){
    const hand=p.hand.filter(c=>c.kind==='pokemon'&&c.basic===true).map(c=>c.name);
    const bench=row.legalActions.filter(a=>a.type==='bench_basic');
    const trainers=row.legalActions.filter(a=>['play_item','play_supporter'].includes(a.type)).map(a=>p.hand.find(c=>c.id===a.cardId)?.name).filter(Boolean);
    benchLoss.push({step:row.step,turn:row.turn,active:p.active?.name,bench:p.bench.length,handBasics:hand,legalBench:bench.length,legalTrainers:[...new Set(trainers)],chosen:row.chosen.type});
   }
  }
 }
}
assert.equal(all,577);assert.equal(rows.length,142);assert(benchLoss.length>0);
const noAttack=rows.filter(r=>!r.attackCount);
const report={sourceRun:49117060124,scope:'objective-specific deterministic preparation diagnosis, no policy change; nominal plan gains are not win proof',all,eligible:rows.length,checks,noAttack:noAttack.length,attackAvailable:rows.length-noAttack.length,comparable:noAttack.filter(r=>r.normal).length,alternativePositions:noAttack.filter(r=>r.alternatives.length).length,limited:rows.filter(r=>r.limited).length,benchLoss:{positions:benchLoss.length,knownBasicPositions:benchLoss.filter(r=>r.handBasics.length).length,legalBenchPositions:benchLoss.filter(r=>r.legalBench).length,rows:benchLoss},rows};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-objective-selection-audit.json',JSON.stringify(report,null,2));
console.log(json({...report,rows:rows.filter(r=>r.alternatives.length).slice(0,8),benchLoss:{...report.benchLoss,rows:benchLoss.filter(r=>r.legalBench||r.handBasics.length).slice(0,10)}}));
