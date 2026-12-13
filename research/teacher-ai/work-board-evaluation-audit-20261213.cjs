'use strict';

const fs=require('node:fs');
const assert=require('node:assert/strict');
const z=require('node:zlib');
const {performance}=require('node:perf_hooks');
const {makeEngine}=require('./work-public-race-match-20261213.cjs');
const {choose, publicObservation}=require('./work-public-race-policy-20261213.cjs');
const {evaluateTeacherBoard, createPublicBoardEvaluator, unpaidUnits}=require('./teacher-board-value.cjs');
const {makePartialEvaluator}=require('./partial-readiness-evaluator-20261213.cjs');
const key=JSON.stringify;
const old='reports/v259-work-public-race-20261213';
const read=(index)=>JSON.parse(z.brotliDecompressSync(fs.readFileSync(old+'/hundred-'+index+'.json.br')));

function audit() {
 const checks=[];
 function verify(name,fn){fn();checks.push(name);}
 const engine=makeEngine(1,true,true);
 const oldEngine=makeEngine(1,true);
 const {runtime}=engine;
 const oldSource=fs.readFileSync(require.resolve('./teacher-board-value.cjs'),'utf8').split('// Public per-card readiness')[0];
 const partial=new Function('require','module',makePartialEvaluator(oldSource)+'\nreturn module.exports.evaluateTeacherBoard;')(require,{exports:{}});
 const source=read(1).log[91],state=source.observation,actor=source.actor;
 const model=createPublicBoardEvaluator(runtime);
 const own=state.players.find(side=>side.id===actor);
 const evaluated=model.evaluate(state,actor);
 const outputs=runtime.publicReadiness(state,actor,own.active,true);
 const dynamic=outputs.find(row=>row.hit?.prizes===2);
 verify('engine variable damage and exact paid KO',()=>{
  assert(dynamic?.paid&&dynamic.hit.exact&&dynamic.hit.damage>20);
  assert(dynamic.cost.includes('闘')&&dynamic.cost.includes('雷'));
 });
 verify('partly unknown board preserves nonzero readiness',()=>{
  assert.equal(evaluateTeacherBoard(state,actor).readinessComplete,false);
  assert(Math.abs(evaluated.terms.active)+Math.abs(evaluated.terms.reserves)>0);
 });
 verify('missing typed and colorless require distinct units',()=>{
  assert.deepEqual(unpaidUnits(['闘','雷','無色'],[['闘','雷'],['闘']]),{typed:0,colorless:1});
  assert.deepEqual(unpaidUnits(['闘','雷'],[['闘'],['草']]),{typed:1,colorless:0});
 });
 const special=Object.values(runtime.fullCatalog.records || []).find(r=>r.mainPlan?.mechanic==='COLORLESS_MULTI_ENERGY');
 verify('canonical energy can supply multiple colorless units',()=>{
  assert(special);
  const energy={id:'audit-energy',name:special.deckName,kind:'energy',isSpecial:true,validationReference:{
   officialCardId:special.officialCardId,officialName:special.name,set:special.set,cardNumber:special.cardNumber,
   sourceSha256:special.source.sha256,imageSourceUrl:special.imageSourceUrl,adopted:false}};
  const holder={...own.active,energyCards:[energy]};
  assert(runtime.energyUnits(holder).length>=2);
  const rows=runtime.publicReadiness(state,actor,holder);
  assert(rows.length&&rows.some(row=>row.cost.includes('闘')&&!row.paid));
 });
 verify('unknown damage remains explicit and retains paid readiness',()=>{
  const mock={energyUnits:()=>[['闘']],publicReadiness:()=>[{cost:['闘'],paid:true,amount:null}]};
  const result=createPublicBoardEvaluator(mock).cardValue(state,actor,own.active);
  assert.equal(result.damage,null);
  assert(result.score>0);
 });
 verify('legacy partial evaluator treats an unknown attacker as zero',()=>{
  const unknown={...own.active,attacks:[{cost:['闘'],damage:'∞'}]};
  const copy={...state,players:state.players.map(p=>p===own?{...p,active:unknown}:p)};
  const unknownBoth={...copy,players:copy.players.map(p=>({...p,active:{...unknown,id:p.id+'-unknown'}}))};
  assert.equal(partial(unknownBoth,actor).terms.active,0);
  const value=createPublicBoardEvaluator({energyUnits:()=>[],publicReadiness:()=>[{cost:['闘'],paid:false,amount:null}]}).cardValue(copy,actor,unknown);
  assert(value.score>0&&value.damage===null);
 });
 verify('private information rejected',()=>{
  const forbidden={...state,referenceRngState:99};
  assert.deepEqual(runtime.publicReadiness(forbidden,actor,own.active,true),[]);
 });
 verify('decision-local cache reuses state and separates changed state',()=>{
  engine.withEvaluation((memo,stats)=>{
   assert.equal(memo.publicReadiness(state,actor,own.active),memo.publicReadiness(state,actor,own.active));
   memo.publicReadiness({...state},actor,own.active);
   assert.equal(stats.hits,1);assert.equal(stats.misses,2);
  });
 });

 const targetDeck='YD4JG8-MvnmEi-x8xccx';
 const indexes=require('../../reports/v259-work-public-race-20261213/hundred-summary.json').games
  .filter(g=>g.outcome==='loss'&&g.spec.decks[g.spec.candidateSeat==='you'?0:1]===targetDeck).map(g=>g.index);
 const lossEvidence=[];
 for(const index of indexes){
  const game=read(index);
  const rows=game.log.filter(r=>r.actor===game.spec.candidateSeat&&r.legalActions.length>1&&
     !r.observation.pendingPrizeSelection&&!r.observation.pendingReferenceChoice);
  const selected=[...new Set([rows[0],rows.find(r=>r.chosen.action.type==='end_turn'),
   rows.find(r=>r.chosen.action.type==='attack_turn'),rows.at(-1)].filter(Boolean))];
  for(const row of selected){
   const input={observation:row.observation,legalActions:row.legalActions};
   const before=key(input);
   assert(publicObservation(row.observation,row.actor));
   const variants={};
   for(const variant of ['revised','evaluation','evaluation-tempo']){
    const start=performance.now(),diagnostics={search:[],evaluated:{}};
    const out=choose(variant==='revised'?oldEngine:engine,input,
     {actor:row.actor,variant,diagnostics,expired:()=>performance.now()-start>=950});
    assert(row.legalActions.includes(out.action));
    assert.equal(key(input),before);
    assert(!diagnostics.terminal.some(([action,val])=>action===out.action&&val.outcome==='loss'&&
      diagnostics.terminal.filter(([,v])=>v.outcome==='loss').length<row.legalActions.length));
    variants[variant]={...out,ms:performance.now()-start,memo:diagnostics.memo};
   }
   lossEvidence.push({index,step:row.step,actor:row.actor,variants});
  }
 }
 const digest={checks,priorLosses:indexes.length,positions:lossEvidence.length,
  newEvaluatorChanges:lossEvidence.filter(r=>key(r.variants.revised.action)!==key(r.variants.evaluation.action)).length,
  tempoOnlyChanges:lossEvidence.filter(r=>key(r.variants.evaluation.action)!==key(r.variants['evaluation-tempo'].action)).length,
  legacyTerms:evaluateTeacherBoard(state,actor).terms,terms:evaluated.terms,exactVariable:dynamic,lossEvidence};
 return digest;
}

if(require.main===module) {
 const result=audit();
 fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
 const {lossEvidence,...brief}=result;
 console.log(key(brief));
}
