'use strict';
const assert=require('node:assert/strict');
const {actor}=require('./policy.cjs');
const {inspectDecision,classifyWinConversion,privacyAudit,auditHistoricalIdentifiers}=require('./audit.cjs');
const random=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const seats=['you','ai'];
function observationForPolicy(observation,who=actor(observation)){
 const leaks=auditHistoricalIdentifiers(observation,who);
 if(!leaks.length)return {observation,leaks};
 const copy=structuredClone(observation);
 for(const event of copy.history){
  if(event.type==='knockout'&&event.details?.playerId!==who&&event.details){
   delete event.details.prizeCardId;
   delete event.details.prizeCardIds;
  }
 }
 return {observation:copy,leaks};
}

async function play({engine,runtime,deckRoster,control,candidate,spec,privacyEnabled}){
 const start=performance.now(),decks=spec.pair.map(i=>deckRoster[i]);
 const built=engine.createReferenceValidationMatch({decks},{rng:random(spec.seed),firstPlayer:spec.firstPlayer,firstDeck:0});
 assert(built.ok,'Canonical deck validation failed: '+JSON.stringify(built.errors||built.stage));
 let game=built.game;
 for(const [i,p] of game.players.entries()){
  const all=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean);
  const actual={};
  for(const c of all){const id=c.validationReference?.officialCardId;actual[id]=(actual[id]||0)+1;}
  const expected=Object.fromEntries(decks[i].cards.map(c=>[c.referenceOfficialCardId,c.count]));
  assert.equal(p.id,seats[i]);
  assert.equal(all.length,60);
  assert.deepEqual(actual,expected,'Exact starting deck/seat mismatch');
 }
 const port=engine.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
 assert(port.loadGame(game).ok,'Canonical match snapshot rejected');
 const turns=new Map(),log=[],privacy=[];
 const exposed=new Set();
 let failure=null;
 for(let step=0;game.status==='active';step++){
  if(step>=600){failure='match_action_limit';break;}
  const who=actor(game),role=who===spec.candidateSeat?'candidate':'control';
  const policy=role==='candidate'?candidate:control;
  const turnKey=who+':'+game.turnNumber;
  const turn=turns.get(turnKey)||{role,turn:game.turnNumber,ms:0,actions:0};
  const auditHere=privacyEnabled&&step%9===0&&privacy.length<24&&
   !game.pendingPrizeSelection&&!game.pendingReferenceChoice&&!auditHistoricalIdentifiers(port.getView(who)).length;
  if(auditHere)privacy.push(...privacyAudit(game,who,engine,[control,candidate],spec.seed^step).map(x=>({step,...x})));
  let row;
  try{
   const dispatched=await engine.chooseAndDispatch(port,who,input=>{
    const started=performance.now();
    const {observation,leaks}=observationForPolicy(input.observation);
    const filtered=input.legalActions.filter(a=>a.type!=='draw');
    const candidates=policy.mode==='standard'||filtered.length?filtered:input.legalActions;
    assert(candidates.length,'No observable policy action');
    for(const leak of leaks)exposed.add(leak.recipient+':'+leak.turn+':'+leak.path);
    const budgetMs=Math.min(950,Math.max(0,10000-turn.ms-input.menuMs));
    const choice=policy.choose({observation,legalActions:candidates},{budgetMs,decisionSeed:spec.seed^step});
    const thinkMs=input.menuMs+performance.now()-started;
    turn.ms+=thinkMs;turn.actions++;turns.set(turnKey,turn);
    row={step,turn:game.turnNumber,actor:who,role,observation,candidates,action:choice.action,
     reason:choice.reason,score:choice.score??null,alternatives:choice.alternatives,thinkMs,budgetMs,
     candidateEvaluations:candidates.map(action=>{
      const scored=choice.alternatives.find(x=>same(x.candidate,action));
      return {action,score:scored?.score??null,reason:same(action,choice.action)?choice.reason:
       scored?'did_not_displace_incumbent':'no_complete_comparable_score'};
     })};
    return choice.action;
   });
   if(row){
    row.result={ok:dispatched.ok,stage:dispatched.stage,errors:dispatched.errors,diagnostic:dispatched.aiDiagnostic};
    row.after=observationForPolicy(port.getView(who),who).observation;
    row.findings=inspectDecision(row,runtime);
    log.push(row);
   }
   if(!dispatched.ok||dispatched.aiDiagnostic?.truncated){
    failure=dispatched.aiDiagnostic?.truncated?'legal_candidate_limit':dispatched.stage||'dispatch';
    break;
   }
  }catch(error){failure='verification_error:'+error.message;break;}
 }
 const next=new Map();
 for(const row of [...log].reverse()){
  const later=next.get(row.actor);
  row.nextTurn=later?.turn===row.turn?later.nextTurn:later?{
   turn:later.turn,players:later.observation.players.map(p=>({
    id:p.id,active:p.active?.id,bench:p.bench.length,prizes:p.prizes
   }))
  }:null;
  next.set(row.actor,row);
 }
 const finished=game.status==='finished'&&!failure;
 classifyWinConversion(log,finished);
 return {spec,deckIds:decks.map(d=>d.id),winner:game.winner??null,finished,
  failure,elapsedMs:performance.now()-start,turns:[...turns.values()],privacy,
  exposedPrizeIdentifiers:[...exposed],log};
}
module.exports={play,observationForPolicy};
