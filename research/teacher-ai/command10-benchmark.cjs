'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {config,evaluateVariant,instrumentBundle,roleDiagnostics}=require('./command10-variants.cjs');
const variant=process.env.COMMAND10_VARIANT||'A';
const command11=['W','X','Y'].includes(variant);
const flags=process.env.COMMAND12_FEATURES;
const enabled=new Set(flags?.split(',')??[]);
const trainingPath=process.env.COMMAND12_MODEL;
assert(flags===undefined||variant==='Y'&&[...enabled].every(flag=>['none','order','develop','learn','combo'].includes(flag))&&
 (!enabled.has('none')||enabled.size===1),'invalid Command 12 feature selection');
assert(!enabled.has('learn')||trainingPath,'learning requires a frozen model');
const modelBytes=enabled.has('learn')?fs.readFileSync(trainingPath):null;
const learning=modelBytes?JSON.parse(modelBytes).hypotheses:null;
assert(!modelBytes||learning&&typeof learning==='object','invalid frozen hypotheses');
const modelSha256=modelBytes?crypto.createHash('sha256').update(modelBytes).digest('hex'):null;
const candidateConfig=command11?{tree:{},order:flags===undefined||enabled.has('order'),
 developmentMargin:flags!==undefined&&!enabled.has('develop')?0:{W:0,X:16,Y:6}[variant],
 ...(flags!==undefined?{combo:enabled.has('combo'),modelSha256}:{} )}:config(variant);
const reserveClosingTime=process.argv.includes('--closing-reserve');
assert(['A','B','C','D','E','F','G','M','L','J','W','X','Y'].includes(variant),'candidate required');

// Prespecified holdout sources from ai/tournament-benchmark-fixtures-20261207.
const holdoutSources=[
 {id:'XRSpyM-EaOki6-XRypyR',name:'シロナのガブリアスex',sourceRef:'https://hashimu.com/official-events/2927'},
 {id:'FVFVFv-5ipW9F-bdkvfk',name:'メガドリュウズex／メガエアームドex',sourceRef:'https://hashimu.com/official-events/2910'}
];
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const context={window:{},performance,setTimeout};
vm.runInNewContext(bundle,context);
const E=context.window.Pokeca;
const {instrumentStrategy}=require('./command11-strategy.cjs');
const measuredBaseline=command11?instrumentStrategy(bundle):null;
const experimental=measuredBaseline??instrumentBundle(bundle),candidateContext={window:{},performance,setTimeout};
vm.runInNewContext(experimental,candidateContext);
const Candidate=candidateContext.window.Pokeca;
const candidateEvaluate=(state,id)=>{try{return evaluateVariant(state,id,command11?'baseline':variant);}catch{return 0;}};
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const actorOf=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const evaluate=(state,id)=>{try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}};
const stats=values=>{
 const times=values.slice().sort((a,b)=>a-b);
 const q=p=>times[Math.ceil(times.length*p)-1]??null;
 return {count:times.length,mean:times.length?times.reduce((a,b)=>a+b,0)/times.length:null,
  median:q(.5),p95:q(.95),max:q(1),over10Sec:times.length?times.filter(x=>x>10000).length/times.length:null};
};
function inspectPrivacy(state,actor,input,gameSeed,step){
 // Vary only inaccessible cards and chance state. Skip explicit reveal/choice
 // windows, where these transformations need not preserve the information set.
 if(state.pendingReferenceChoice||state.pendingPrizeSelection||state.referenceLateCopyWindow||
    state.players.some(p=>Object.keys(p.referenceFaceUpPrizes||{}).length))return null;
 const other=JSON.parse(JSON.stringify(state));
 const own=other.players.find(p=>p.id===actor),opponent=other.players.find(p=>p.id!==actor);
 own.deck.reverse();
 opponent.deck.reverse();
 if(opponent.hand.length&&opponent.deck.length)[opponent.hand[0],opponent.deck[0]]=[opponent.deck[0],opponent.hand[0]];
 for(const p of other.players){
  p.prizeCards.reverse();
  if(p.prizeSlots){
   const rotated=p.prizeSlots.filter(Boolean).reverse();
   p.prizeSlots=p.prizeSlots.map(id=>id?rotated.shift():null);
  }
 }
 other.referenceRngState=((other.referenceRngState||0)^0x5a5a5a5a)>>>0;
 const base=E.getAIPolicyOptions(state,actor),changed=E.getAIPolicyOptions(other,actor);
 const fullPro=q=>E.chooseTeacherProCandidate(q,{expired:()=>false,evaluate,onProgress:()=>{}});
 const fullCandidate=q=>Candidate.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:candidateEvaluate,
  treeOptions:candidateConfig.tree,order:command11&&candidateConfig.order,developmentMargin:candidateConfig.developmentMargin,
  learning,combo:candidateConfig.combo,step,onProgress:()=>{}});
 return {gameSeed,step,observation:same(base.observation,changed.observation),
  menu:same(input.legalActions,changed.legalActions),
  standard:same(E.chooseTacticalCandidate(base),E.chooseTacticalCandidate(changed)),
  pro:same(fullPro(base),fullPro(changed)),candidate:same(fullCandidate(base),fullCandidate(changed))};
}
async function play({decks,seed,firstPlayer,proSeat,audit}){
 const start=E.createReferenceValidationMatch({decks},{rng:rng(seed),firstPlayer,firstDeck:0});
 assert(start.ok,'Tournament setup failed: '+start.stage);
 let game=start.game;
 for(let i=0;i<2;i++){const p=game.players.find(p=>p.id===['you','ai'][i]);const physical=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean);const actual={};for(const c of physical){const k=String(c.validationReference?.officialCardId||'');assert(/^\d+$/.test(k),'missing physical print');actual[k]=(actual[k]||0)+1;}const expected=Object.fromEntries(decks[i].cards.map(c=>[String(c.referenceOfficialCardId),c.count]));assert.equal(physical.length,60);assert.equal(JSON.stringify(Object.entries(actual).sort()),JSON.stringify(Object.entries(expected).sort()),'initial physical prints mismatch');}
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const log=[],privacy=[],turns=new Map();
 let failure=null;
 for(let step=0;game.status==='active';step++){
  if(step>=600){failure='match_action_limit';break;}
  const actor=actorOf(game),pro=actor===proSeat,turnKey=actor+':'+game.turnNumber;
  let row;
  const turn=turns.get(turnKey)||{actor,pro,ms:0,actions:0};
  const result=await E.chooseAndDispatch(port,actor,input=>{
   const withoutDraw=input.legalActions.filter(a=>a.type!=='draw');
   const candidates=withoutDraw.length?withoutDraw:input.legalActions;
   const q={...input,legalActions:candidates};
   const pass=candidates.find(a=>a.type==='end_turn');
   const softCap=reserveClosingTime&&pass?9000:10000;
   const start=performance.now(),allowance=Math.min(950,Math.max(0,softCap-turn.ms-input.menuMs));
   let action,receipt={reason:'standard_tactical'},evaluated=[];
   const search={};
   const branches=new Map();
   {
    action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];
    receipt={reason:'safe_legal_action'};
    if(allowance>0&&candidates.length>1){
     action=(command11||pro?Candidate:E).chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=allowance,evaluate:pro?candidateEvaluate:evaluate,treeOptions:pro?candidateConfig.tree:{},order:command11&&pro&&candidateConfig.order,developmentMargin:pro?candidateConfig.developmentMargin:0,
      learning:pro?learning:null,combo:pro&&candidateConfig.combo,step,
      onSearch:reason=>{search[reason]=(search[reason]||0)+1;},onProgress:(candidate,why)=>{
      evaluated.push({candidate, ...why});receipt=why;
     },onEvaluate:(candidate,score,state,depth)=>{
      const key=JSON.stringify(candidate);
      if(!branches.has(key)||branches.get(key).score<score)branches.set(key,{score,state,depth});
     }});
    }
   }
   if(evaluated.length&&!same(evaluated[evaluated.length-1].candidate,action))receipt={reason:'final_action_differs_from_last_progress'};
   if(reserveClosingTime&&pass&&turn.ms+input.menuMs+performance.now()-start>=9000&&
      (receipt.reason==='safe_legal_action'||!['end_turn','attack_turn'].includes(action.type))){
    const evaluatedClose=evaluated.filter(entry=>['attack_turn','end_turn'].includes(entry.candidate.type)).at(-1);
    action=evaluatedClose?.candidate??pass;
    receipt={reason:'turn_budget_closure',transitions:0,depth:0};
   }
   if(command11&&!Object.keys(search).length&&!evaluated.length){
    search[allowance>0?'single_legal_action':'budget_before_policy']=1;
   }
   const thinkMs=input.menuMs+performance.now()-start;
   turn.ms+=thinkMs;turn.actions++;turns.set(turnKey,turn);
   row={step,turnNumber:input.observation.turnNumber,actor,pro,observation:input.observation,
    candidates,action,receipt,evaluated,thinkMs,...(command11?{search}:{}),policy:pro?variant:'v259',roleDiagnostics:roleDiagnostics(input.observation,actor),
    candidateEvaluations:candidates.map(candidate=>{
     const branch=branches.get(JSON.stringify(candidate));
     return {candidate,score:branch?.score??null,projectedState:branch?.state??null,depth:branch?.depth??null,
      reason:same(candidate,action)?receipt.reason:branch?'did_not_displace_incumbent':'no_complete_tree_evaluation'};
    })};
   if(audit&&step%9===0&&privacy.length<6){
    const check=inspectPrivacy(game,actor,input,seed,step);
    if(check)privacy.push(check);
   }
   return action;
  });
  if(row){
   row.result={ok:result.ok,stage:result.stage,errors:result.errors,diagnostic:result.aiDiagnostic};
   row.after=port.getView(actor);
   log.push(row);
  }
  if(!result.ok||result.aiDiagnostic?.truncated){failure=result.aiDiagnostic?.truncated?'legal_candidate_limit':result.stage;break;}
 }
 const next=new Map();
 for(const row of [...log].reverse()){
  const latest=next.get(row.actor);
  row.nextTurn=latest?.turnNumber===row.turnNumber?latest.nextTurn:latest?{
   step:latest.step,turnNumber:latest.turnNumber,players:latest.observation.players.map(p=>({
    id:p.id,active:p.active?.id,bench:p.bench.length,prizes:p.prizes
   }))
  }:null;
  next.set(row.actor,row);
 }
 return {winner:game.winner??null,finished:game.status==='finished'&&!failure,failure,privacy,turns:[...turns.values()],log};
}
function recoveredTournamentDecks(path,holdout){
 const evidence=JSON.parse(fs.readFileSync(path)).deckEvidence;
 const lane=holdout?'alternate':'standard';
 const recordFiles=['data/effect-extensions/compiled.json','data/reference-effects/plans.json'];
 const records=new Map(recordFiles.flatMap(file=>JSON.parse(fs.readFileSync(file)).records)
  .map(record=>[String(record.officialCardId),record]));
 const sources=holdout?holdoutSources:[
  {id:'FkVVb5-MGYuvf-5bkFFk',name:'ドラパルトex／ヨノワール',sourceRef:'https://hashimu.com/official-events/2927'},
  {id:'YD4JG8-MvnmEi-x8xccx',name:'タケルライコex／ファイアローex',sourceRef:'https://hashimu.com/official-events/2910'}
 ];
 return sources.map((source,index)=>{
  const row=evidence[lane+':'+['you','ai'][index]];
  assert(!row.sourceDeckId||row.sourceDeckId===source.id,'Recovered tournament source mismatch');
  assert.equal(row.observedInstances,60);
  assert.equal(Object.keys(row.conflicts).length,0);
  const cards=[];
  for(let i=index*60;i<(index+1)*60;i++){
   const officialCardId=row.instances['reference-'+index+'-'+i];
   assert.match(officialCardId,/^\d+$/);
   const previous=cards.at(-1);
   if(previous?.referenceOfficialCardId===officialCardId){previous.count++;continue;}
   const record=records.get(officialCardId);
   assert(record,'Missing exact print '+officialCardId);
   cards.push({name:record.deckName,category:record.category,count:1,referenceOfficialCardId:officialCardId});
  }
  assert.equal(cards.length,new Set(cards.map(c=>c.referenceOfficialCardId)).size);
  return {...source,source:'tournament',cards,provenance:'archived_exact_print_instances'};
 });
}

function decisionMetrics(out,matches){
 const summary={};
 for(const match of matches){
  const saved=JSON.parse(gunzipSync(fs.readFileSync(out+'/'+match.i+'.json.gz')));
  for(const row of saved.log){
   const totals=summary[row.policy]??={actions:0,peakActionMs:0,over5:0,evaluatedDecisions:0,adoptedTree:0,predecessorOpportunities:0,predecessorUsed:0,attackerDevelopmentUsed:0,search:{}};
   totals.actions++;
   totals.peakActionMs=Math.max(totals.peakActionMs,row.thinkMs);
   totals.over5+=Number(row.thinkMs>5000);
   totals.evaluatedDecisions+=Number(Boolean(row.search?.route_evaluated));
   totals.adoptedTree+=Number(row.receipt.reason==='teacher_tree');
   const selected=row.action;
   totals.predecessorOpportunities+=Number(selected.type==='evolve'&&row.candidates.some(a=>
    a.type==='use_ability'&&a.sourceInstanceId===selected.targetInstanceId));
   totals.predecessorUsed+=Number(row.receipt.reason==='predecessor_information');
   totals.attackerDevelopmentUsed+=Number(row.receipt.reason==='known_attacker_development');
   for(const [reason,count] of Object.entries(row.search||{}))totals.search[reason]=(totals.search[reason]||0)+count;
  }
 }
 return summary;
}
async function main(){
 const args=process.argv.slice(2);
 const holdout=args.includes('--holdout');
 const holdoutStandard=args.includes('--holdout-standard');
 const cross=args.includes('--cross');
 assert([holdout,holdoutStandard,cross].filter(Boolean).length<=1,'select exactly one independent lane');
 const [count='4',start='0']=args.filter(a=>!['--holdout','--holdout-standard','--closing-reserve','--cross'].includes(a));
 const offlineEvidence=process.env.COMMAND11_EVIDENCE;
 assert(!cross||command11&&offlineEvidence,'cross requires the verified Command 11 tournament evidence');
 const requested=Number(count),offset=Number(start);
 assert(Number.isSafeInteger(requested)&&requested>0&&(requested%4===0||command11&&[1,10].includes(requested)));
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset%4===0);
 const decks=offlineEvidence&&command11
  ? recoveredTournamentDecks(offlineEvidence,holdout)
  : await require('./teacher-real-match-smoke.cjs').loadTournamentDecks(holdout?holdoutSources:undefined);
 const alternate=cross?recoveredTournamentDecks(offlineEvidence,true):null;
 const lane=cross?'cross':holdout?'alternate':holdoutStandard?'standard':'development';
 const allDecks=alternate?[...decks,...alternate]:decks;
 const out=(flags!==undefined?'artifacts/command12/'+[...enabled].sort().join('-')+'/':command11?'artifacts/command11/':'artifacts/command10/')+variant+(cross?'-cross':holdout?'-holdout':holdoutStandard?'-holdout-standard':'-development')+(reserveClosingTime?'-reserve':'');
 const experimentalSha256=crypto.createHash('sha256').update(experimental).digest('hex');
 const configSha256=crypto.createHash('sha256').update(JSON.stringify(candidateConfig)).digest('hex');
 fs.mkdirSync(out,{recursive:true});
 const matches=[];
 for(let i=offset;i<offset+requested;i++){
  const group=Math.floor(i/4);
  const seed=Math.imul((command11?(cross?771123001:holdout?471123001:holdoutStandard?571123001:671123001):(holdout?281200001:holdoutStandard?381200001:181200001))+group,2654435761)>>>0;
  const playingDecks=cross?[decks[group%2],alternate[group%2^(group>>1&1)]]:decks;
  const deckIds=playingDecks.map(d=>d.id);
  // In the two extra matches for a ten-game stage, exchange the
  // candidate's deck and whether the candidate goes first.
  const extra=command11&&requested===10&&i-offset>=8;
  const firstPlayer=extra||i%4<2?'you':'ai';
  const proSeat=i%2?'ai':'you';
  const output=out+'/'+i+'.json.gz';
  if(process.env.COMMAND10_RESUME==='1'&&fs.existsSync(output)){
   const row=JSON.parse(gunzipSync(fs.readFileSync(output)));
   assert(row.seed===seed&&row.firstPlayer===firstPlayer&&row.proSeat===proSeat&&row.finished);
   assert(row.log.every(d=>d.policy===variant||d.policy==='v259'));
   if(command11)assert(row.experimentalSha256===experimentalSha256&&same(row.deckIds,deckIds)&&
     (flags===undefined||row.configSha256===configSha256),'checkpoint strategy/decks differ');
   const {log,...match}=row;
   matches.push({i,...match});
   global.gc?.();
   continue;
  }
  const {log,...match}=await play({decks:playingDecks,seed,firstPlayer,proSeat,audit:i<offset+4});
  const provenance=command11?{deckIds,experimentalSha256,configSha256}:{};
  fs.writeFileSync(output,gzipSync(JSON.stringify({seed,firstPlayer,proSeat,...provenance,...match,log})));
  matches.push({i,seed,firstPlayer,proSeat,...provenance,...match});
  console.log(JSON.stringify({i,seed,firstPlayer,proSeat,winner:match.winner,finished:match.finished,failure:match.failure,actions:log.length}));
  global.gc?.();
  if(!match.finished||match.privacy.some(p=>!p.observation||!p.menu||!p.standard||!p.pro||!p.candidate))break;
 }
 const tally=rows=>({
  wins:rows.filter(m=>m.finished&&m.winner===m.proSeat).length,
  losses:rows.filter(m=>m.finished&&m.winner!==null&&m.winner!==m.proSeat).length,
  draws:rows.filter(m=>m.finished&&m.winner===null).length,
  unfinished:rows.filter(m=>!m.finished).length
 });
 const allTurns=matches.flatMap(m=>m.turns);
 const report={variant,baseline:'v259',reserveClosingTime,split:holdout||holdoutStandard||cross?'holdout':'development',lane,config:candidateConfig,experimentalSha256,bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex'),
  decks:allDecks.map(({id,name,sourceRef,htmlSha256})=>({id,name,sourceRef,htmlSha256})),offset,requested,attempted:matches.length,
  result:tally(matches),deckResults:allDecks.map((d,i)=>({id:d.id,...tally(matches.filter(m=>m.deckIds?
   m.deckIds[m.proSeat==='you'?0:1]===d.id:m.proSeat===['you','ai'][i]))})),
  ...(command11?{seatResults:Object.fromEntries([true,false].map(first=>[first?'first':'second',
   tally(matches.filter(m=>(m.proSeat===m.firstPlayer)===first))]))}:{}),
  timing:{candidate:stats(allTurns.filter(t=>t.pro).map(t=>t.ms)),baselineV259:stats(allTurns.filter(t=>!t.pro).map(t=>t.ms))},
  ...(command11?{decisions:decisionMetrics(out,matches)}:{}),
  privacy:matches.flatMap(m=>m.privacy),matches:matches.map(({turns,privacy,...m})=>m)};
 fs.writeFileSync(out+'/summary-'+offset+'-'+requested+'.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,matches:undefined,privacy:report.privacy.length}));
 assert.equal(report.result.unfinished,0,'unfinished games');
 assert.equal(report.attempted,report.requested,'comparison stage did not complete');
 assert.equal(allTurns.filter(t=>t.ms>10000).length,0,'turn budget exceeded');
 assert(report.privacy.every(p=>p.observation&&p.menu&&p.standard&&p.pro&&p.candidate),'privacy variance');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={E,recoveredTournamentDecks};
