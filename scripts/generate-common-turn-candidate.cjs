'use strict';
// Generate an experimental policy from development evidence only.
// No exact card/deck/decision IDs are part of the runtime rule.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const key=JSON.stringify,hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const DIMENSIONS=['terminal_win','avoid_terminal_loss','net_prize_exchange','prizes_preserved','energy_preserved','development_preserved','next_attack_ready','next_attack_damage','future_development','immediate_damage','resource_cost'];
const ACTIONS=new Set(['bench_basic','attach_energy','evolve','retreat','play_item','play_supporter','use_ability','play_stadium','attach_tool','attack_turn','end_turn']);
function derive(d){
 assert.equal(d.split,'development');assert.equal(d.adoptionApproved,false);assert.equal(d.publicationApproved,false);
 assert.equal(d.sourceRun,48189794119);assert.equal(d.positions,104);assert.equal(d.rows.length,104);
 const groups=new Map(),ids=new Set();
 for(const r of d.rows){
  const id=key([r.matchId,r.decisionId]);assert(!ids.has(id),'duplicate decision');ids.add(id);
  assert(['candidate_for_independent_validation','regression_or_tradeoff','incomplete','insufficient_advantage'].includes(r.outcome));
  if(!ACTIONS.has(r.old?.type)||!ACTIONS.has(r.next?.type)||!DIMENSIONS.includes(r.dimension)||r.dimension==='terminal_win')continue;
  const rule=[r.old.type,r.next.type,r.dimension],k=key(rule);
  const g=groups.get(k)||{rule,rows:[]};g.rows.push(r);groups.set(k,g);
 }
 const assessments=[...groups.values()].map(({rule,rows})=>{
  const positives=rows.filter(r=>r.outcome==='candidate_for_independent_validation'&&r.better>=4&&r.worse===0);
  // Require support across different games and deck groupings; one game
  // producing repeated positions is not sufficient evidence.
  const matches=new Set(positives.map(r=>r.matchId)),decks=new Set(positives.map(r=>r.deckGroup).filter(Boolean));
  const blocked=rows.some(r=>r.outcome==='regression_or_tradeoff'||r.outcome==='incomplete'||r.worse!==0);
  return {rule,positions:rows.length,positivePositions:positives.length,matches:matches.size,deckGroups:decks.size,accepted:!blocked&&matches.size>=4&&decks.size>=2,blocked,evidence:rows.map(r=>({matchId:r.matchId,decisionId:r.decisionId,outcome:r.outcome}))};
 });
 return {version:1,sourceRun:d.sourceRun,sourceDiagnosisSha256:hash(key(d)),split:'development',rules:assessments.filter(a=>a.accepted).map(a=>a.rule),assessments,adoptionApproved:false,publicationApproved:false};
}
// Serialized into the generated engine. Only public search vectors and
// action families are used at runtime, not historical outcomes or identities.
function gateReport(report,normal,rules){
 const selected=report.choice;
 if(!selected||JSON.stringify(selected)===JSON.stringify(normal))return normal;
 if(report.reason==='proven immediate win'||report.reason==='proven winning route')return selected;
 const best=a=>report.plans.filter(p=>JSON.stringify(p.first)===JSON.stringify(a)&&Array.isArray(p.vector)&&p.vector.length===11&&p.vector.every(Number.isFinite)).sort((x,y)=>{for(let i=0;i<x.vector.length;i++)if(x.vector[i]!==y.vector[i])return y.vector[i]-x.vector[i];return 0;})[0];
 const old=best(normal),next=best(selected);
 if(!old||!next)return normal;
 const i=next.vector.findIndex((v,j)=>v!==old.vector[j]);
 if(i<0||next.vector[i]<=old.vector[i])return normal;
 const dims=['terminal_win','avoid_terminal_loss','net_prize_exchange','prizes_preserved','energy_preserved','development_preserved','next_attack_ready','next_attack_damage','future_development','immediate_damage','resource_cost'];
 return rules.some(r=>r[0]===normal.type&&r[1]===selected.type&&r[2]===dims[i])?selected:normal;
}
function generate(source,model){
 assert(model.adoptionApproved===false&&model.publicationApproved===false&&model.rules.length>0,'no candidate evidence');
 const marker=" try{return analyzeCommonTurnPlans(input,normal,require('./pokeca_reference_effect_runtime')).choice;}";
 assert.equal(source.split(marker).length,2,'candidate source changed');
 const replacement=" try{const report=analyzeCommonTurnPlans(input,normal,require('./pokeca_reference_effect_runtime'));const selected=("+gateReport.toString()+")(report,normal,"+key(model.rules)+");if(selected!==normal)input.decisionTrace?.({stage:'tactical_final',reason:'experimental_development_supported_turn_plan',action:selected});return selected;}";
 return source.replace(marker,()=>replacement);
}
function selfTest(){
 const old={type:'bench_basic'},next={type:'end_turn'},v=Array(11).fill(0),w=v.slice();w[10]=1;
 const d={split:'development',sourceRun:48189794119,positions:104,adoptionApproved:false,publicationApproved:false,rows:Array.from({length:104},(_,i)=>({matchId:'m'+i,decisionId:'d'+i,deckGroup:i%2?'a':'b',old,next,dimension:i<4?'resource_cost':'unresolved_search_evidence',outcome:'candidate_for_independent_validation',better:4,worse:0}))};
 const model=derive(d);assert.equal(model.rules.length,1);
 const r={choice:next,reason:'better public reply / continuation / resource route',plans:[{first:old,vector:v},{first:next,vector:w}]};
 assert.equal(gateReport(r,old,model.rules),next);assert.equal(gateReport(r,old,[]),old);
 assert.equal(gateReport({...r,reason:'proven immediate win'},old,[]),next);
 assert.equal(gateReport({...r,plans:[]},old,model.rules),old);
 const bad=JSON.parse(key(d));bad.rows[0].outcome='regression_or_tradeoff';bad.rows[0].worse=1;assert.equal(derive(bad).rules.length,0);
 const repeated=JSON.parse(key(d));for(let i=0;i<4;i++)repeated.rows[i].matchId='same';assert.equal(derive(repeated).rules.length,0);
 const holdout={...d,split:'holdout'};assert.throws(()=>derive(holdout));
 const source="function chooseTacticalCandidate(input){const normal={type:'end_turn'};\n try{return analyzeCommonTurnPlans(input,normal,require('./pokeca_reference_effect_runtime')).choice;}catch(_){return normal;}}";
 const generated=generate(source,model);assert(generated.includes('experimental_development_supported_turn_plan'));assert.throws(()=>generate(source,{...model,rules:[]}));
 console.log('COMMON_TURN_CANDIDATE_GENERATOR_PASS');
}
if(require.main===module){
 const [,,diagnosis,source,out]=process.argv;
 if(diagnosis==='--self-test')selfTest();
 else{
  assert(diagnosis&&source&&out);
  const model=derive(JSON.parse(fs.readFileSync(diagnosis,'utf8')));
  fs.mkdirSync(out,{recursive:true});
  const s=fs.readFileSync(source,'utf8');
  model.sourceSha256=hash(s);
  if(model.rules.length){const candidate=generate(s,model);model.candidateSourceSha256=hash(candidate);fs.writeFileSync(out+'/candidate-strategy.cjs',candidate,{flag:'wx'});}
  model.nextStage=model.rules.length?'development_replay_and_independent_validation':'revise_common_policy';
  fs.writeFileSync(out+'/candidate-model.json',JSON.stringify(model,null,2),{flag:'wx'});
  console.log('COMMON_TURN_CANDIDATE_GENERATION '+key({rules:model.rules.length,nextStage:model.nextStage,adoptionApproved:false}));
 }
}
module.exports={derive,gateReport,generate};
