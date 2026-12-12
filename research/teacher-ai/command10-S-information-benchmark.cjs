'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),path=require('node:path');
const {chooseVerifiedAllocationWin}=require('./command10-exact-win-guard.cjs');
const {gzipSync}=require('node:zlib');
const assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {config,evaluateVariant,instrumentBundle,roleDiagnostics}=require('./command10-variants.cjs');
const variant='S-information-order';
const {chooseInformationBeforeEvolution}=require('./command10-information-order.cjs');
const {findPreparedWin}=require('./command10-prepared-win.cjs');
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
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const projectionSource=fs.readFileSync(path.join(__dirname,'command10-ordinary-prize-preview.insert.cjs'),'utf8');
let experimental=instrumentBundle(bundle),anchor='function previewAIOptions(';
assert.equal(experimental.split(anchor).length,2);
experimental=experimental.replace(anchor,()=>projectionSource+'\n'+String.raw`
globalThis.__preparedServices=()=>({
 transition:(g,actor,a)=>previewAITransition(g,actor,a,{tactical:true}),
 options:(g,actor,limit)=>{
  try{const p=player(g,actor);if(!usableAttacks(g,p.active).some(a=>a.plan?.mechanic==='PHANTOM'&&pays(p.active,cost(g,p.active,a))))return [];}catch{}
  return auditAllocationOptions(g,actor,limit);
 },
 project:auditOrdinaryPrizeProjection,
 relevant:(g,actor)=>{
  try{return field(player(g,actor)).some(c=>usableAttacks(g,c).some(a=>a.plan?.mechanic==='PHANTOM'));}catch{return true;}
 }
});
`+'\n'+anchor);
experimental=experimental.replace(anchor,()=>"`\nglobalThis.__informationOrderServices=()=>({\n record,\n transition:(g,actor,a)=>previewAITransition(g,actor,a,{tactical:true}),\n attack:(g,actor,a)=>previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true}),\n followups:(g,actor)=>{\n  const p=player(g,actor),moves=[];\n  for(const [attackIndex,effect] of usableAttacks(g,p.active).entries()){\n   if(!pays(p.active,cost(g,p.active,effect)))continue;\n   if(requests(g,actor,p.active,effect).length)return {complete:false,moves};\n   const a={type:'attack_turn',attackIndex,...(effect.toolAttackId?{toolAttackId:effect.toolAttackId}:{}),...(effect.evolutionAttackId?{evolutionAttackId:effect.evolutionAttackId}:{})};\n   const c=preflight(g,actor,a);if(!c?.handled||c.errors.length)return {complete:false,moves};\n   moves.push(a);\n  }\n  return {complete:true,moves};\n }\n});\n"+'\n'+anchor);
const candidateContext={window:{},performance,setTimeout};
vm.runInNewContext(experimental,candidateContext);
const project=candidateContext.__ordinaryPrizeAudit();
const guardSha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'command10-exact-win-guard.cjs'))).digest('hex');
const candidateEvaluate=(state,id)=>{try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}};
const Q={chooseTeacherProCandidate(q,opts){
 const normal=E.chooseTeacherProCandidate(q,opts);
 if(!q.legalActions.some(a=>a.type==='attack_turn'&&a.selections?.allocation))return normal;
 const verdict=chooseVerifiedAllocationWin(q,normal,project,opts.expired);
 if(typeof opts.onGuard==='function')opts.onGuard(verdict);
 if(JSON.stringify(verdict.action)!==JSON.stringify(normal))opts.onProgress(verdict.action,{reason:verdict.reason,verifiedWin:verdict.verifiedWin,examined:verdict.examined,prediction:verdict.prediction,transitions:0,depth:0});
 return verdict.action;
}};
const services=candidateContext.__preparedServices();
const R={chooseTeacherProCandidate(q,opts){
 let direct=false;
 const normal=Q.chooseTeacherProCandidate(q,{...opts,onGuard:v=>{direct=v.verifiedWin;if(typeof opts.onGuard==='function')opts.onGuard(v);}});
 if(direct||opts.expired())return normal;
 const g=q.observation,actor=g?.turnPlayer;
 if(!g||!services.relevant(g,actor)||!q.legalActions.some(a=>a.type==='retreat'||a.type==='attach_energy'))return normal;
 const start=performance.now(),expired=()=>opts.expired()||(!opts.deterministicAudit&&performance.now()-start>=150);
 const result=findPreparedWin(q,services,expired);
 if(typeof opts.onPrepared==='function')opts.onPrepared(result);
 if(!result.known||result.direct||expired()||!q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(result.first)))return normal;
 if(JSON.stringify(result.first)!==JSON.stringify(normal))opts.onProgress(result.first,{reason:'prepared_multi_win_route',prediction:result.prediction,followup:result.attack,transitions:result.transitions,depth:2});
 return result.first;
}};
const informationServices=candidateContext.__informationOrderServices();
const Candidate={chooseTeacherProCandidate(q,opts){
 const normal=R.chooseTeacherProCandidate(q,opts);
 if(normal?.type!=='evolve'||opts.expired())return normal;
 const start=performance.now();
 const expired=()=>opts.expired()||(!opts.deterministicAudit&&performance.now()-start>=150);
 const decision=chooseInformationBeforeEvolution(q,normal,informationServices,expired);
 if(typeof opts.onInformation==='function')opts.onInformation(decision);
 if(!decision.changed||expired())return normal;
 if(!q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(decision.action)))return normal;
 opts.onProgress(decision.action,{reason:decision.reason,followup:decision.followup,transitions:0,depth:0});
 return decision.action;
}};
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
 const fullPro=q=>R.chooseTeacherProCandidate(q,{expired:()=>false,evaluate,deterministicAudit:true,onProgress:()=>{}});
 const fullCandidate=q=>Candidate.chooseTeacherProCandidate(q,{expired:()=>false,evaluate:candidateEvaluate,treeOptions:{},deterministicAudit:true,onProgress:()=>{}});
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
 const guards={checked:0,verified:0,changed:0,deadline:0,unknown:0,preparedChecked:0,preparedFound:0,preparedChanged:0,preparedDeadline:0,informationChecked:0,informationProposed:0,informationChanged:0,informationDeadline:0};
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
   let action,receipt={reason:'standard_tactical'},evaluated=[],guard=null,prepared=null,information=null;
   const branches=new Map();
   {
    action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];
    receipt={reason:'safe_legal_action'};
    if(allowance>0&&candidates.length>1){
     action=(pro?Candidate:R).chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=allowance,evaluate:pro?candidateEvaluate:evaluate,treeOptions:{},onInformation:v=>{information=v;guards.informationChecked++;if(v.changed)guards.informationProposed++;if(v.reason==='deadline')guards.informationDeadline++;},onPrepared:v=>{prepared=v;if(!pro)return;guards.preparedChecked++;if(v.known&&!v.direct)guards.preparedFound++;if(v.reason==='deadline')guards.preparedDeadline++;},onGuard:v=>{guard=v;if(!pro)return;guards.checked++;if(v.verifiedWin)guards.verified++;if(v.reason==='verified_multi_win_override')guards.changed++;if(v.reason==='deadline')guards.deadline++;if(!v.verifiedWin)guards.unknown++;},onProgress:(candidate,why)=>{
      evaluated.push({candidate, ...why});receipt=why;
     },onEvaluate:(candidate,score,state,depth)=>{
      const key=JSON.stringify(candidate);
      if(!branches.has(key)||branches.get(key).score<score)branches.set(key,{score,state,depth});
     }});
    }
   }
   if(pro&&receipt.reason==='information_before_evolution')guards.informationChanged++;
   if(pro&&receipt.reason==='prepared_multi_win_route')guards.preparedChanged++;
   if(evaluated.length&&!same(evaluated[evaluated.length-1].candidate,action))receipt={reason:'final_action_differs_from_last_progress'};
   const thinkMs=input.menuMs+performance.now()-start;
   turn.ms+=thinkMs;turn.actions++;turns.set(turnKey,turn);
   row={step,turnNumber:input.observation.turnNumber,actor,pro,observation:input.observation,
    candidates,action,receipt,evaluated,thinkMs,guard,prepared,information,policy:pro?variant:'R-prepared-win',roleDiagnostics:roleDiagnostics(input.observation,actor),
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
 return {winner:game.winner??null,finished:game.status==='finished'&&!failure,failure,privacy,guards,turns:[...turns.values()],log};
}
async function main(){
 const args=process.argv.slice(2);
 const holdout=args.includes('--holdout');
 const [count='12',start='128']=args.filter(a=>a!=='--holdout');
 const requested=Number(count),offset=Number(start);
 assert(Number.isSafeInteger(requested)&&requested>0&&requested%4===0);
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset%4===0);
 const decks=await loadTournamentDecks(holdout?holdoutSources:undefined);
 const out='artifacts/command10-S-information-comparison/'+variant+(holdout?'-holdout':'-development');
 fs.mkdirSync(out,{recursive:true});
 const matches=[];
 for(let i=offset;i<offset+requested;i++){
  const seed=Math.imul((holdout?281200001:181200001)+Math.floor(i/4),2654435761)>>>0;
  const firstPlayer=i%4<2?'you':'ai',proSeat=i%2?'ai':'you';
  const {log,...match}=await play({decks,seed,firstPlayer,proSeat,audit:i<offset+4});
  fs.writeFileSync(out+'/'+i+'.json.gz',gzipSync(JSON.stringify({seed,firstPlayer,proSeat,...match,log})));
  matches.push({i,seed,firstPlayer,proSeat,...match});
  console.log(JSON.stringify({i,seed,firstPlayer,proSeat,winner:match.winner,finished:match.finished,failure:match.failure,actions:log.length}));
  if(!match.finished||match.privacy.some(p=>!p.observation||!p.menu||!p.standard||!p.pro||!p.candidate))break;
 }
 const tally=rows=>({
  wins:rows.filter(m=>m.finished&&m.winner===m.proSeat).length,
  losses:rows.filter(m=>m.finished&&m.winner!==null&&m.winner!==m.proSeat).length,
  draws:rows.filter(m=>m.finished&&m.winner===null).length,
  unfinished:rows.filter(m=>!m.finished).length
 });
 const allTurns=matches.flatMap(m=>m.turns);
 const report={variant,baseline:'R-prepared-win',split:holdout?'holdout':'development',config:{guard:'R_plus_information_before_evolution',baselinePolicy:'R-prepared-win',afterIncumbent:true,maximumAllocations:24,preparationBudgetMs:150,maximumPreparations:12,informationBudgetMs:150},guardSha256,experimentalSha256:crypto.createHash('sha256').update(experimental).digest('hex'),bundleSha256:crypto.createHash('sha256').update(bundle).digest('hex'),
  decks:decks.map(({id,name,sourceRef,htmlSha256})=>({id,name,sourceRef,htmlSha256})),offset,requested,attempted:matches.length,
  result:tally(matches),deckResults:decks.map((d,i)=>({id:d.id,...tally(matches.filter(m=>m.proSeat===['you','ai'][i]))})),
  timing:{candidate:stats(allTurns.filter(t=>t.pro).map(t=>t.ms)),baselineR:stats(allTurns.filter(t=>!t.pro).map(t=>t.ms))},
  guardTotals:matches.reduce((t,m)=>{for(const [k,v] of Object.entries(m.guards))t[k]=(t[k]||0)+v;return t;},{}),privacy:matches.flatMap(m=>m.privacy),matches:matches.map(({turns,privacy,...m})=>m)};
 fs.writeFileSync(out+'/summary-'+offset+'-'+requested+'.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,matches:undefined,privacy:report.privacy.length}));
 assert.equal(report.result.unfinished,0,'unfinished games');
 assert.equal(report.attempted,report.requested,'comparison stage did not complete');
 assert.equal(allTurns.filter(t=>t.ms>10000).length,0,'turn budget exceeded');
 assert(report.privacy.every(p=>p.observation&&p.menu&&p.standard&&p.pro&&p.candidate),'privacy variance');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
