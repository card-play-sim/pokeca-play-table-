'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {gzipSync}=require('node:zlib');
const assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {evaluatePublicBoardB,evaluatePublicBoardC}=require('./teacher-public-board-b.cjs');
// Default A is unchanged; B is opt-in and writes separate artifacts.
const boardMode=process.argv.includes('--board-e')?'E':process.argv.includes('--board-d')?'D':process.argv.includes('--board-c')?'C':process.argv.includes('--board-b')?'B':'A';
const branchStats={decisionsWithBranches:0,distinctFirstActions:0,legalCandidates:0,byType:{},bestRejected:0};
const selectionStats={decisions:0,treeProposals:0,treeRetained:0,treeOverridden:0,changedFromStrategy:0,reasons:{}};
const evaluationStats={calls:0,errors:0,nonzero:0,stages:{},firstError:null};
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
// Prespecified holdout sources from ai/tournament-benchmark-fixtures-20261207.
const holdoutSources=[
 {id:'XRSpyM-EaOki6-XRypyR',name:'シロナのガブリアスex',sourceRef:'https://hashimu.com/official-events/2927'},
 {id:'FVFVFv-5ipW9F-bdkvfk',name:'メガドリュウズex／メガエアームドex',sourceRef:'https://hashimu.com/official-events/2910'}
];
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const context={window:{},performance,setTimeout};
let experimentalBundle=bundle;
if(boardMode==='E'){
 const old='if(pro)bestScore=Math.max(bestScore,root.score+12);';
 assert.equal(bundle.split(old).length,2,'expected exactly one tree threshold');
 experimentalBundle=bundle.replace(old,'if(pro)bestScore=Math.max(baseline+18,root.score+3);');
}
vm.runInNewContext(experimentalBundle,context);
const E=context.window.Pokeca;
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const actorOf=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const evaluate=(state,id,stage)=>{evaluationStats.calls++;try{const r=((boardMode==='C'||['D','E'].includes(boardMode))?evaluatePublicBoardC(state,id,{stage}):boardMode==='B'?evaluatePublicBoardB(state,id):evaluateTeacherBoard(state,id));if(r.value!==0)evaluationStats.nonzero++;if(r.stage)evaluationStats.stages[r.stage]=(evaluationStats.stages[r.stage]||0)+1;return r.value*(boardMode==='D'?2:1);}catch(e){evaluationStats.errors++;evaluationStats.firstError??=String(e);return 0;}};
const evaluatorFor=q=>{if(!['D','E'].includes(boardMode))return evaluate;let stage;try{stage=evaluatePublicBoardC(q.observation,q.observation.turnPlayer).stage;}catch{}return (state,id)=>evaluate(state,id,stage);};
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
 const fullPro=q=>E.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:evaluatorFor(q),onProgress:()=>{}});
 return {gameSeed,step,observation:same(base.observation,changed.observation),
  menu:same(input.legalActions,changed.legalActions),
  standard:same(E.chooseTacticalCandidate(base),E.chooseTacticalCandidate(changed)),
  pro:same(fullPro(base),fullPro(changed))};
}
async function play({decks,seed,firstPlayer,proSeat,audit}){
 const start=E.createReferenceValidationMatch({decks},{rng:rng(seed),firstPlayer,firstDeck:0});
 assert(start.ok,'Tournament setup failed: '+start.stage);
 let game=start.game;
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
   const start=performance.now(),allowance=Math.min(950,Math.max(0,10000-turn.ms-input.menuMs));
   let action,receipt={reason:'standard_tactical'},evaluated=[],treeProposal=null,strategyProposal=null;
   const branches=new Map();
   if(pro){
    action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];
    receipt={reason:'safe_legal_action'};
    if(allowance>0&&candidates.length>1){
     action=E.chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=allowance,evaluate:evaluatorFor(q),onProgress:(candidate,why)=>{
      evaluated.push({candidate, ...why});receipt=why;if(why.reason==='teacher_tree')treeProposal=candidate;if(why.reason==='public_strategy')strategyProposal=candidate;
     },onEvaluate:(candidate,score,state,depth)=>{
      const key=JSON.stringify(candidate);
      if(!branches.has(key)||branches.get(key).score<score)branches.set(key,{score,state,depth});
     }});
    }
   if(pro){branchStats.legalCandidates+=candidates.length;if(branches.size){branchStats.decisionsWithBranches++;branchStats.distinctFirstActions+=branches.size;const best=[...branches.entries()].sort((a,b)=>b[1].score-a[1].score)[0];if(best[0]!==JSON.stringify(action))branchStats.bestRejected++;for(const k of branches.keys()){const type=JSON.parse(k).type;branchStats.byType[type]=(branchStats.byType[type]||0)+1;}}selectionStats.decisions++;if(treeProposal){selectionStats.treeProposals++;if(same(treeProposal,action))selectionStats.treeRetained++;else selectionStats.treeOverridden++;}if(strategyProposal&&!same(strategyProposal,action))selectionStats.changedFromStrategy++;selectionStats.reasons[receipt.reason]=(selectionStats.reasons[receipt.reason]||0)+1;}
   }else action=E.chooseTacticalCandidate(q);
   const thinkMs=input.menuMs+performance.now()-start;
   turn.ms+=thinkMs;turn.actions++;turns.set(turnKey,turn);
   row={step,turnNumber:input.observation.turnNumber,actor,pro,observation:input.observation,
    candidates,action,receipt,evaluated,thinkMs,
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
   turnNumber:latest.turnNumber,players:latest.observation.players.map(p=>({
    id:p.id,active:p.active?.id,bench:p.bench.length,prizes:p.prizes
   }))
  }:null;
  next.set(row.actor,row);
 }
 return {winner:game.winner??null,finished:game.status==='finished'&&!failure,failure,privacy,turns:[...turns.values()],log};
}
async function main(){
 const args=process.argv.slice(2);
 const holdout=args.includes('--holdout');
 const [count='4',start='0']=args.filter(a=>a!=='--holdout'&&a!=='--board-b'&&a!=='--board-c'&&a!=='--board-d'&&a!=='--board-e');
 const requested=Number(count),offset=Number(start);
 assert(Number.isSafeInteger(requested)&&requested>0&&requested%4===0);
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset%4===0);
 const decks=await loadTournamentDecks(holdout?holdoutSources:undefined);
 const out='artifacts/teacher-public'+(holdout?'-holdout':'')+(boardMode==='A'?'':'-board-'+boardMode.toLowerCase());
 fs.mkdirSync(out,{recursive:true});
 const matches=[];
 for(let i=offset;i<offset+requested;i++){
  const seed=Math.imul((holdout?1337021:730011)+Math.floor(i/4),2654435761)>>>0;
  const firstPlayer=i%4<2?'you':'ai',proSeat=i%2?'ai':'you';
  const {log,...match}=await play({decks,seed,firstPlayer,proSeat,audit:i<offset+4});
  fs.writeFileSync(out+'/'+i+'.json.gz',gzipSync(JSON.stringify({seed,firstPlayer,proSeat,...match,log})));
  matches.push({i,seed,firstPlayer,proSeat,...match});
  console.log(JSON.stringify({i,seed,firstPlayer,proSeat,winner:match.winner,finished:match.finished,failure:match.failure,actions:log.length}));
  if(!match.finished||match.privacy.some(p=>!p.observation||!p.menu||!p.standard||!p.pro))break;
 }
 const tally=rows=>({
  wins:rows.filter(m=>m.finished&&m.winner===m.proSeat).length,
  losses:rows.filter(m=>m.finished&&m.winner!==null&&m.winner!==m.proSeat).length,
  draws:rows.filter(m=>m.finished&&m.winner===null).length,
  unfinished:rows.filter(m=>!m.finished).length
 });
 const allTurns=matches.flatMap(m=>m.turns);
 const report={boardMode,branchStats,experimentalBundleSha256:crypto.createHash('sha256').update(experimentalBundle).digest('hex'),evaluationStats,selectionStats,bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex'),
  decks:decks.map(({id,name,sourceRef,htmlSha256})=>({id,name,sourceRef,htmlSha256})),offset,requested,attempted:matches.length,
  result:tally(matches),deckResults:decks.map((d,i)=>({id:d.id,...tally(matches.filter(m=>m.proSeat===['you','ai'][i]))})),
  timing:{pro:stats(allTurns.filter(t=>t.pro).map(t=>t.ms)),standard:stats(allTurns.filter(t=>!t.pro).map(t=>t.ms))},
  privacy:matches.flatMap(m=>m.privacy),matches:matches.map(({turns,privacy,...m})=>m)};
 fs.writeFileSync(out+'/summary-'+offset+'-'+requested+'.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,matches:undefined,privacy:report.privacy.length}));
 assert.equal(report.result.unfinished,0,'unfinished games');
 assert.equal(report.attempted,report.requested,'comparison stage did not complete');
 assert(report.privacy.every(p=>p.observation&&p.menu&&p.standard&&p.pro),'privacy variance');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
