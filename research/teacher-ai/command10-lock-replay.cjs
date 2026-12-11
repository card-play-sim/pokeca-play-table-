'use strict';
// Independent read-only replay of previously saved public decision roots.
// Not a counterfactual full match, not an independent win-rate holdout.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {instrumentBundle,config,evaluateVariant}=require('./command10-variants.cjs');
const root=process.argv[2];assert(root);
const source=JSON.parse(fs.readFileSync(path.join(root,'lock-opportunities.json'),'utf8'));
assert.equal(source.schema,'command10-purpose-coverage-v1');
assert.equal(source.sourceRun,48894043818);
assert.equal(source.cases.length,51);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),source.bundleSha256);
let code=instrumentBundle(bundle);
function inject(a,b){assert.equal(code.split(a).length,2,'changed source boundary '+a);code=code.replace(a,()=>b);}
inject('return chooseTreeCandidate(input,purposeful,runtime,{...treeOptions,expired,evaluate,onProgress,onEvaluate});',
 'globalThis.__evidenceTrace({stage:"before_tree",normal,purposeful});\n  const evidenceChosen=chooseTreeCandidate(input,purposeful,runtime,{...treeOptions,expired,evaluate,onProgress,onEvaluate});\n  globalThis.__evidenceTrace({stage:"after_tree",chosen:evidenceChosen});return evidenceChosen;');
inject('if(pro)bestScore=Math.max(bestScore,root.score+12);','if(pro){bestScore=Math.max(bestScore,root.score+12);globalThis.__evidenceTrace({stage:"tree_threshold",baseline,rootScore:root.score,threshold:bestScore});}');
inject('if(pro)return choice;','if(pro){globalThis.__evidenceTrace({stage:"tree_final",best:root.best,threshold:bestScore,transitions:used,choice,expired:expired()});return choice;}');
const ctx={window:{},performance,setTimeout,__evidenceTrace:()=>{}};
vm.runInNewContext(code,ctx);
const engine=ctx.window.Pokeca;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const empty=()=>({cases:0,selectedLockRoute:0,selectedExactWin:0,purposeCompared:0,purposeChanged:0,purposeChangedToLock:0,treeOverrodePurpose:0,treeOverrodeLockPurpose:0,treeThresholdRecorded:0,treeFinalRecorded:0,treeBestBelowInitialThreshold:0,treeNoBest:0,freeInformationSelected:0,deadlineReached:0,overBudget:0,actualActionAgreement:0});
function replay(c,name,budget){
 const q={observation:structuredClone(c.observation),legalActions:structuredClone(c.legalActions)};
 const g=q.observation,actor=c.source.actor;
 assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
 const before=JSON.stringify(q);
 const trace=[],receipts=[],evaluations=[];
 ctx.__evidenceTrace=r=>trace.push(JSON.parse(JSON.stringify(r)));
 let deadlineReached=false;
 const start=performance.now(),expired=()=>{const yes=performance.now()-start>=budget;if(yes)deadlineReached=true;return yes;};
 const action=engine.chooseTeacherProCandidate(q,{expired,evaluate:(state,id)=>{try{return evaluateVariant(state,id,name);}catch{return 0;}},treeOptions:config(name).tree,
  onProgress:(a,r)=>receipts.push(JSON.parse(JSON.stringify({action:a,...r}))),
  onEvaluate:(a,score,_state,depth)=>evaluations.push({action:a,score,depth})});
 const elapsed=performance.now()-start;
 assert(q.legalActions.some(a=>same(a,action)),'illegal selected action');
 assert.equal(JSON.stringify(q),before,'policy mutated public root');
 const lockActions=[...c.direct.filter(r=>r.exact&&r.mechanic==='ITEM_LOCK').map(r=>r.action),...c.retreatLockRoutes.map(r=>r.first)];
 const isLock=a=>a&&lockActions.some(b=>same(a,b));
 const pre=trace.find(r=>r.stage==='before_tree'),post=trace.find(r=>r.stage==='after_tree');
 const threshold=trace.find(r=>r.stage==='tree_threshold'),final=trace.find(r=>r.stage==='tree_final');
 return {action,elapsed,deadlineReached,lockRoute:isLock(action)===true,exactWin:c.direct.some(r=>r.win&&r.exact&&same(r.action,action)),
  purposeCompared:receipts.some(r=>r.reason==='purpose_attack_comparison'||r.reason==='purpose_exact_win'),
  purposeChanged:!!pre&&!same(pre.normal,pre.purposeful),
  purposeChangedToLock:!!pre&&!same(pre.normal,pre.purposeful)&&isLock(pre.purposeful)===true,
  treeOverrodePurpose:!!pre&&!!post&&!same(pre.normal,pre.purposeful)&&!same(pre.purposeful,post.chosen),
  treeOverrodeLockPurpose:!!pre&&!!post&&!same(pre.normal,pre.purposeful)&&isLock(pre.purposeful)===true&&!isLock(post.chosen),
  treeThresholdRecorded:!!threshold,treeFinalRecorded:!!final,
  treeBestBelowInitialThreshold:!!threshold&&!!final&&!!final.best&&final.best.score<=threshold.threshold,
  treeNoBest:!!final&&!final.best,freeInformationSelected:receipts.some(r=>r.reason==='free_information_before_spending'),
  actualActionAgreement:same(c.chosen,action),overBudget:elapsed>budget,trace,receipts,evaluations};
}
const output={schema:'command10-lock-replay-v1',sourceRun:48897251889,sourceCases:51,budgetMs:950,adoptionApproved:false,byPolicy:{baseline:empty(),G:empty()},comparison:{same:0,different:0,baselineLockOnly:0,gLockOnly:0},cases:[]};
for(const c of source.cases){
 const a=replay(c,'baseline',950),b=replay(c,'G',950);
 for(const [name,r] of [['baseline',a],['G',b]]){
  const s=output.byPolicy[name];s.cases++;
  for(const k of Object.keys(s)){
   if(k==='cases')continue;
   if(k==='selectedLockRoute'){if(r.lockRoute)s[k]++;continue;}
   if(k==='selectedExactWin'){if(r.exactWin)s[k]++;continue;}
   if(r[k]===true)s[k]++;
  }
 }
 output.comparison[same(a.action,b.action)?'same':'different']++;
 if(a.lockRoute&&!b.lockRoute)output.comparison.baselineLockOnly++;
 if(b.lockRoute&&!a.lockRoute)output.comparison.gLockOnly++;
 output.cases.push({source:c.source,actualChosen:c.chosen,baseline:a,G:b,qualification:'same public position; no causal match outcome'});
}
fs.mkdirSync('artifacts/command10-lock-replay',{recursive:true});
fs.writeFileSync('artifacts/command10-lock-replay/summary.json',JSON.stringify(output));
console.log(JSON.stringify({...output,cases:output.cases.length}));
