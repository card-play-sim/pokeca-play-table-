'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {config,evaluateVariant,instrumentBundle,roleDiagnostics}=require('./command10-variants.cjs');
const variant=process.env.COMMAND10_VARIANT||'A';
const reserveClosingTime=process.argv.includes('--closing-reserve');
assert(['A','B','C','D','E','F','G','M','L','J'].includes(variant),'candidate required');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
// Prespecified holdout sources from ai/tournament-benchmark-fixtures-20261207.
const holdoutSources=[
 {id:'XRSpyM-EaOki6-XRypyR',name:'シロナのガブリアスex',sourceRef:'https://hashimu.com/official-events/2927'},
 {id:'FVFVFv-5ipW9F-bdkvfk',name:'メガドリュウズex／メガエアームドex',sourceRef:'https://hashimu.com/official-events/2910'}
];
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const context={window:{},performance,setTimeout};
vm.runInNewContext(bundle,context);
const E=context.window.Pokeca;
const experimental=instrumentBundle(bundle),candidateContext={window:{},performance,setTimeout};
vm.runInNewContext(experimental,candidateContext);
const Candidate=candidateContext.window.Pokeca;
const candidateEvaluate=(state,id)=>{try{return evaluateVariant(state,id,variant);}catch{return 0;}};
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
 const fullCandidate=q=>Candidate.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:candidateEvaluate,treeOptions:config(variant).tree,onProgress:()=>{}});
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
   const branches=new Map();
   {
    action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];
    receipt={reason:'safe_legal_action'};
    if(allowance>0&&candidates.length>1){
     action=(pro?Candidate:E).chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=allowance,evaluate:pro?candidateEvaluate:evaluate,treeOptions:pro?config(variant).tree:{},onProgress:(candidate,why)=>{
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
   const thinkMs=input.menuMs+performance.now()-start;
   turn.ms+=thinkMs;turn.actions++;turns.set(turnKey,turn);
   row={step,turnNumber:input.observation.turnNumber,actor,pro,observation:input.observation,
    candidates,action,receipt,evaluated,thinkMs,policy:pro?variant:'v259',roleDiagnostics:roleDiagnostics(input.observation,actor),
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
async function main(){
 const args=process.argv.slice(2);
 const holdout=args.includes('--holdout');
 const holdoutStandard=args.includes('--holdout-standard');
 assert(!(holdout&&holdoutStandard),'select exactly one independent lane');
 const [count='4',start='0']=args.filter(a=>!['--holdout','--holdout-standard','--closing-reserve'].includes(a));
 const requested=Number(count),offset=Number(start);
 assert(Number.isSafeInteger(requested)&&requested>0&&requested%4===0);
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset%4===0);
 const decks=await loadTournamentDecks(holdout?holdoutSources:undefined);
 const out='artifacts/command10/'+variant+(holdout?'-holdout':holdoutStandard?'-holdout-standard':'-development')+(reserveClosingTime?'-reserve':'');
 fs.mkdirSync(out,{recursive:true});
 const matches=[];
 for(let i=offset;i<offset+requested;i++){
  const seed=Math.imul((holdout?281200001:holdoutStandard?381200001:181200001)+Math.floor(i/4),2654435761)>>>0;
  const firstPlayer=i%4<2?'you':'ai',proSeat=i%2?'ai':'you';
  const output=out+'/'+i+'.json.gz';
  if(process.env.COMMAND10_RESUME==='1'&&fs.existsSync(output)){
   const row=JSON.parse(gunzipSync(fs.readFileSync(output)));
   assert(row.seed===seed&&row.firstPlayer===firstPlayer&&row.proSeat===proSeat&&row.finished);
   assert(row.log.every(d=>d.policy===variant||d.policy==='v259'));
   const {log,...match}=row;
   matches.push({i,...match});
   global.gc?.();
   continue;
  }
  const {log,...match}=await play({decks,seed,firstPlayer,proSeat,audit:i<offset+4});
  fs.writeFileSync(output,gzipSync(JSON.stringify({seed,firstPlayer,proSeat,...match,log})));
  matches.push({i,seed,firstPlayer,proSeat,...match});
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
 const report={variant,baseline:'v259',reserveClosingTime,split:holdout||holdoutStandard?'holdout':'development',lane:holdout?'alternate':holdoutStandard?'standard':'development',config:config(variant),experimentalSha256:crypto.createHash('sha256').update(experimental).digest('hex'),bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex'),
  decks:decks.map(({id,name,sourceRef,htmlSha256})=>({id,name,sourceRef,htmlSha256})),offset,requested,attempted:matches.length,
  result:tally(matches),deckResults:decks.map((d,i)=>({id:d.id,...tally(matches.filter(m=>m.proSeat===['you','ai'][i]))})),
  timing:{candidate:stats(allTurns.filter(t=>t.pro).map(t=>t.ms)),baselineV259:stats(allTurns.filter(t=>!t.pro).map(t=>t.ms))},
  privacy:matches.flatMap(m=>m.privacy),matches:matches.map(({turns,privacy,...m})=>m)};
 fs.writeFileSync(out+'/summary-'+offset+'-'+requested+'.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,matches:undefined,privacy:report.privacy.length}));
 assert.equal(report.result.unfinished,0,'unfinished games');
 assert.equal(report.attempted,report.requested,'comparison stage did not complete');
 assert.equal(allTurns.filter(t=>t.ms>10000).length,0,'turn budget exceeded');
 assert(report.privacy.every(p=>p.observation&&p.menu&&p.standard&&p.pro&&p.candidate),'privacy variance');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
