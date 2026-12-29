// Independent same-root audit, using genuine tournament deck lists.
// Baseline match runs normally. On actual legal gust positions, compare
// candidate on the identical root, then run the common exact reviewer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import board from './teacher-ai/teacher-board-value.cjs';
import {buildRoleReader,relativeGustEvidence} from './opponent-target-evidence.mjs';
const read=p=>fs.readFileSync(p,'utf8'),load=s=>Function('window',s+';return window.Pokeca;')({});
const control=load(read(process.argv[2])),candidate=load(read('ui/engine.bundle.js'));
const privateChoice=Function('self',read('ui/teacher-pro-worker.js')+';return proPrivateChoice;')({});
const roleReader=buildRoleReader(read('ui/engine.bundle.js'));
const reviewer=process.argv[3];assert(reviewer,'existing exact reviewer path required');
const {validateTrial}=await import(pathToFileURL(path.resolve(reviewer)).href);
const pairs=[JSON.parse(read('research/prebattle-input.json')).decks,JSON.parse(read('tests/fixtures/pro-private-tournament-decks.json'))];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const evaluate=(g,id)=>{try{return board.evaluateTeacherBoard(g,id).value;}catch{return 0;}};
const actorOf=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
function gust(E,q,a){
 if(!['play_item','play_supporter','play_stadium','attach_tool'].includes(a?.type)||!a.selections?.bench?.length)return false;
 const p=q.observation.players.find(p=>p.id===q.observation.turnPlayer),card=p.hand?.find(c=>c.id===a.cardId);
 return E.getReferenceEffectRecord(card)?.mainPlan?.commands?.includes('FORCE_SWITCH')??false;
}
async function pick(E,input,root,id,mode,priorStrategy,budget=950,seq=1){
 const started=performance.now(),o=input.observation;
 assert(!Object.hasOwn(o,'referenceRngState')&&o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===id||(!p.hand?.length&&!p.strategyDeckProfile))));
 let menu=input.legalActions.filter(a=>a.type!=='draw');if(!menu.length)menu=input.legalActions;
 const safe=E.publicTerminalSafety(o,id,menu,{expired:()=>performance.now()-started>=120});menu=safe.actions;
 const q={observation:o,legalActions:menu,priorStrategy},t=performance.now();
 let action=menu.find(a=>a.type==='attack_turn')||menu.find(a=>a.type==='end_turn')||menu[0],receipt={},latest=action,timedOut=false;
 if(mode==='standard'){action=safe.win||E.chooseTacticalCandidate(q);receipt.strategy=E.getStrategicDecisionReceipt(action);}
 else if(menu.length>1&&budget>0){
  const base=E.chooseTeacherProCandidate(q,{expired:()=>performance.now()-t>=budget-Math.min(500,budget*.55),evaluate,
   onProgress:(a,d)=>{if(performance.now()-t<budget&&menu.includes(a)){latest=a;receipt=d;}}});
  action=menu.includes(base)?base:latest;
  if(!['public_terminal_win','public_next_turn_loss_avoidance'].includes(receipt.reason)){
   const r=structuredClone(root);delete r.referenceRngState;
   const alt=await privateChoice(r,menu,action,t+budget,seq,E,id);
   if(alt){receipt={...alt,strategy:action===alt.action?receipt.strategy:undefined};action=alt.action;}
  }
  timedOut=performance.now()-t>=budget;if(timedOut)action=latest;
 }else if(mode==='pro'&&menu.length>1)timedOut=true;
 assert(menu.includes(action));return {action,receipt,timedOut,ms:performance.now()-t,total:performance.now()-started+(input.menuMs||0),menu};
}
// Controlled replay of previously discovered natural changed roots.
// Never assert it reproduces the old timed path when the prior plan was
// not archived. A different baseline choice is explicitly reported.
if(process.env.REPLAY_ROOTS){
 for(const row of read(process.env.REPLAY_ROOTS).trim().split('\n').filter(Boolean).map(JSON.parse)){
  const {root,actor,result}=row,q=control.getAIPolicyOptions(root,actor),mode=result.mode;
  const old=await pick(control,q,root,actor,mode,row.prior,950,1),nu=await pick(candidate,q,root,actor,mode,row.prior,950,1);
  const matchesRecorded=same(old.action,row.before),unchanged=same(old.action,nu.action);
  const verdict=!matchesRecorded||old.timedOut||nu.timedOut?'unresolved':unchanged?'unchanged':
   (await validateTrial(control,{beforeState:root,playerId:actor,liveCoins:true},{changed:true,before:old.action,after:nu.action},{maxSteps:36})).status;
  const target=a=>q.observation.players.find(p=>p.id!==actor).bench.find(c=>c.id===a.selections?.bench?.[0])?.name??null;
  console.log(JSON.stringify({seed:result.seed,turn:result.turn,mode,matchesRecorded,old:old.action.type,new:nu.action.type,oldTarget:target(old.action),newTarget:target(nu.action),verdict}));
 }
 process.exit(0);
}
const stats=()=>({matches:0,completed:0,actions:0,qualifying:0,changed:0,improved:0,regressed:0,equal:0,unknown:0,unstable:0,illegal:0,timeouts:0,comparisonTimeout:0,oldMs:[],newMs:[],gustChoices:0,changedGust:0});
const modes=(process.env.MODES??'standard,pro').split(',');
const fixSeeds=(process.env.SEEDS??'98500,98501,98502,98503').split(',').map(Number);
const maxActions=Number(process.env.MAX_ACTIONS??600);assert(maxActions>=30&&maxActions<=600);
for(const mode of modes){
 const tally=stats();
 for(const [i,seed] of fixSeeds.entries()){
  const pair=pairs[i%4<2?0:1],seat=i%2?'ai':'you';
  let n=seed;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
  const made=control.createReferenceValidationMatch({decks:pair},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(i>>1)&1});assert(made.ok);
  let g=made.game;g.manualPrizeSelection=false;
  const port=control.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});assert(port.loadGame(g).ok);
  const plans=new Map(),spent=new Map(),rows=[];let steps=0,eligible=0,changed=0,timeout=0,discovered=0;
  while(g.status==='active'&&steps<maxActions){
   steps++;const actor=actorOf(g),key=g.turnNumber+actor,root=port.getSnapshot(),prior=plans.get(actor);
   let trial=null;
   const dispatch=await control.chooseAndDispatch(port,actor,async q=>{
    const budget=Math.min(950,Math.max(0,10000-(spent.get(key)||0)-(q.menuMs||0)));
    const old=await pick(control,q,root,actor,mode,prior,budget,steps);
    spent.set(key,(spent.get(key)||0)+old.total);
    const dest=old.receipt?.strategy?.plan?.primary?.destination;
    if(dest)plans.set(actor,{destination:dest});else plans.delete(actor);
    tally.timeouts+=Number(old.timedOut);
    if(actor===seat&&q.legalActions.some(a=>gust(control,q,a))){
     eligible++;tally.qualifying++;
     if(gust(control,q,old.action))tally.gustChoices++;
     trial={q,old,budget,prior};
    }
    return old.action;
   });
   assert(dispatch.ok,JSON.stringify(dispatch.errors));
   if(!trial)continue;
   const {q,old,budget}=trial;
   const nu=await pick(candidate,q,root,actor,mode,prior,budget,steps);
   if(Number(process.env.DISCOVER_LIMIT??0)>discovered&&gust(control,q,old.action)){
    const alternatives=old.menu.filter(a=>a!==old.action&&gust(control,q,a));
    if(alternatives.length){
     discovered++;
     const proposal=candidate.chooseTacticalCandidate({...q,legalActions:alternatives});
     const alternative=alternatives.find(a=>same(a,proposal));
     if(alternative){const review=await validateTrial(control,{beforeState:root,playerId:actor,liveCoins:true},{changed:true,before:old.action,after:alternative},{maxSteps:36});
      const evidence=relativeGustEvidence(roleReader,q,old.action,alternative,review);
      const row={seed,mode,turn:root.turnNumber,status:review.status,evidence,outcomes:review.outcomes};
      console.log('TARGET_DISCOVERY',JSON.stringify(row));
      if(process.env.ARCHIVE_DIR){fs.mkdirSync(process.env.ARCHIVE_DIR,{recursive:true,mode:0o700});fs.appendFileSync(path.join(process.env.ARCHIVE_DIR,'target-discoveries.jsonl'),JSON.stringify(row)+'\n');}
     }
    }
   }
   tally.oldMs.push(old.ms);tally.newMs.push(nu.ms);
   if(old.timedOut||nu.timedOut){timeout++;tally.comparisonTimeout++;continue;}
   if(same(old.action,nu.action))continue;
   // Recheck both choices under the same budget; do not attribute timing
   // variation in Pro search to the new strategy scoring.
   const old2=await pick(control,q,root,actor,mode,prior,budget,steps);
   const nu2=await pick(candidate,q,root,actor,mode,prior,budget,steps);
   if(old2.timedOut||nu2.timedOut||!same(old.action,old2.action)||!same(nu.action,nu2.action)){
    tally.unstable++;continue;
   }
   const v=await validateTrial(control,{beforeState:root,playerId:actor,liveCoins:true},{changed:true,before:old.action,after:nu.action},{maxSteps:36});
   changed++;tally.changed++;if(Object.hasOwn(tally,v.status))tally[v.status]++;
   if(gust(control,q,old.action)||gust(candidate,q,nu.action))tally.changedGust++;
   const target=a=>q.observation.players.find(p=>p.id!==actor).bench.find(c=>c.id===a.selections?.bench?.[0])?.name??null;
   const result={seed,mode,turn:root.turnNumber,actor,before:old.action.type,after:nu.action.type,oldTarget:target(old.action),newTarget:target(nu.action),abstractEvidence:relativeGustEvidence(roleReader,q,old.action,nu.action,v),
    status:v.status,outcomes:v.outcomes,ms:[old.ms,nu.ms]};
   rows.push(result);console.log('CHANGE',JSON.stringify(result));
   if(process.env.ARCHIVE_DIR){fs.mkdirSync(process.env.ARCHIVE_DIR,{recursive:true,mode:0o700});fs.appendFileSync(path.join(process.env.ARCHIVE_DIR,'changed-roots.jsonl'),JSON.stringify({result,root,actor,prior,before:old.action,after:nu.action})+'\n');}
  }
  tally.matches++;tally.actions+=steps;tally.completed+=Number(g.status==='finished');
  console.log('MATCH',JSON.stringify({seed,mode,seat,steps,eligible,changed,timeout,result:g.status==='finished'?(g.winner===seat?'W':'L'):'partial',rows:rows.length}));
 }
 const p95=a=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1]:null;
 const {oldMs,newMs,...counts}=tally;
 console.log('SUMMARY',JSON.stringify({mode,...counts,oldP95:p95(oldMs),newP95:p95(newMs),approved:false}));
}
