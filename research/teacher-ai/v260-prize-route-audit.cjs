'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {rankPrizeRoutes}=require('./v260-prize-route.cjs');
const dir='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const read=n=>fs.readFileSync('research/teacher-ai/'+n,'utf8');
const roles=read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const plan=read('v260-prize-plan.cjs').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describePrizePlans};','');
const route=read('v260-prize-route.cjs').replace('module.exports={rankPrizeRoutes};','');
const evalCode=read('v260-prize-plan-evaluator.cjs').replace("const {describePrizePlans}=require('./v260-prize-plan.cjs');",'').replace("const {rankPrizeRoutes}=require('./v260-prize-route.cjs');",'').replace('module.exports={createPrizePlanEvaluator};','');
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+[roles,plan,route,evalCode].join('\n')+"\nglobalThis.__plan=(g,actor)=>describePrizePlans(g,actor,require('./pokeca_reference_effect_runtime'));\nglobalThis.__newEval=(legacy,options)=>createPrizePlanEvaluator(require('./pokeca_reference_effect_runtime'),legacy,options);\n})();\n"+needle),ctx);
let checks=0;
const target=(target,prizeCredit,nominalHits,requiresAccess=false)=>({target,prizeCredit,nominalHits,requiresAccess});
const line=(holder,targets,prepLowerBound=0,missingAfterKnownHand=0)=>({holder,attacker:holder,attack:'fixture',targets,prepLowerBound,missingAfterKnownHand});
const test=(remainingPrizes,lines)=>rankPrizeRoutes({remainingPrizes,lines});
let v=test(2,[line('a',[target('ex',2,1),target('b',1,1,true)])]);assert.equal(v.primary.credit,2);assert.equal(v.primary.targets.length,1);assert.equal(v.primary.effort,1);checks+=3;
v=test(6,[line('a',[target('ex',2,1),target('ex',2,1),target('b',1,1,true)])]);assert.equal(v.primary.credit,3);assert.equal(v.primary.complete,false);checks+=2;
v=test(3,[line('a',[target('mega',3,3)]),line('b',[target('ex',2,1),target('one',1,1)],1)]);assert.equal(v.primary.effort,3);assert.equal(v.primary.credit,3);assert.notEqual(v.primary.holder,v.reserve.holder);checks+=3;
v=test(1,[line('a',[target('mega',3,1,true)])]);assert.equal(v.primary.credit,1);assert.equal(v.primary.effort,2.5);checks+=2;
assert.equal(test(0,[]),null);checks++;
// Independent exhaustive subset oracle for each recorded line.
function exhaustive(line,remaining){
 const seen=new Set(),a=line.targets.filter(t=>{if(!t.target||seen.has(t.target)||!Number.isInteger(t.prizeCredit)||t.prizeCredit<1||!Number.isFinite(t.nominalHits)||t.nominalHits<1)return false;seen.add(t.target);return true;});
 assert(a.length<=9,'unexpected expanded field');
 let best={credit:0,effort:Infinity};
 for(let mask=0;mask<(1<<a.length);mask++){
  let credit=0,effort=0;
  for(let i=0;i<a.length;i++)if(mask&(1<<i)){credit+=a[i].prizeCredit;effort+=a[i].nominalHits+(a[i].requiresAccess?1.5:0);}
  credit=Math.min(remaining,credit);effort+=line.prepLowerBound+.65*line.missingAfterKnownHand;
  if(credit>best.credit||credit===best.credit&&effort<best.effort)best={credit,effort};
 }
 return best;
}
const json=JSON.stringify;let all=0,eligible=0,knownPrimary=0,completeRoutes=0,partialRoutes=0,lines=0,changedValues=0;
let maxEvalMs=0,totalEvalMs=0,examples=[];
for(const f of fs.readdirSync(dir).filter(p=>/^v260-pre-attack-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
 for(const row of r.rows){
  all++;const g=row.observation,actor=row.actor;
  if(g.turnPlayer!==actor||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active))continue;
  const before=json(g),old=evaluateTeacherBoard(g,actor),fn=ctx.__newEval(evaluateTeacherBoard,{}),start=performance.now(),n=fn(g,actor),ms=performance.now()-start;
  totalEvalMs+=ms;maxEvalMs=Math.max(maxEvalMs,ms);eligible++;
  assert.equal(json(g),before);assert(Number.isFinite(n.value)&&Math.abs(n.value)<=.95);assert.equal(n.terms.prize,old.terms.prize);assert.equal(n.terms.survival,old.terms.survival);assert.equal(n.terms.hp,old.terms.hp);
  assert.equal(fn(g,actor),n);assert.equal(ctx.__newEval(evaluateTeacherBoard,{expired:()=>true})(g,actor).value,old.value);checks+=7;
  if(n.value!==old.value)changedValues++;
  if(n.knownPrimary)knownPrimary++;
  if(n.route?.primary?.complete)completeRoutes++;
  else if(n.route?.primary)partialRoutes++;
  if(eligible%17===0){
   const v=JSON.parse(before);v.referenceRngState=1;assert.equal(ctx.__newEval(evaluateTeacherBoard,{})(v,actor).nominalOnly,undefined);
   delete v.referenceRngState;v.players.find(p=>p.id!==actor).hand=[{id:'private'}];assert.equal(ctx.__newEval(evaluateTeacherBoard,{})(v,actor).nominalOnly,undefined);checks+=2;
  }
  const plan=ctx.__plan(g,actor);
  for(const l of plan.lines){
   const oracle=exhaustive(l,plan.remainingPrizes),route=rankPrizeRoutes({remainingPrizes:plan.remainingPrizes,lines:[l]}).primary;
   if(!oracle.credit){assert.equal(route,null);checks++;continue;}
   assert.equal(route.credit,oracle.credit);assert(Math.abs(route.effort-oracle.effort)<1e-9);assert.equal(new Set(route.targets.map(t=>t.target)).size,route.targets.length);checks+=3;lines++;
  }
  if(r.outcome==='loss'&&row.actor===r.spec.candidateSeat&&n.route?.primary&&examples.length<6&&row.chosen.type==='attach_energy')examples.push({match:r.spec.index,step:row.step,turn:row.turn,route:n.route.primary});
 }
}
assert.equal(all,934);assert.equal(eligible,828);
const report={sourceRun:49114941310,scope:'offline route arithmetic and scoring; static hypothetical targets, no future win proof or actual action selection',all,eligible,knownPrimary,completeRoutes,partialRoutes,lines,changedValues,checks,maxEvalMs,totalEvalMs,examples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-prize-route-audit.json',JSON.stringify(report,null,2));console.log(json(report));
