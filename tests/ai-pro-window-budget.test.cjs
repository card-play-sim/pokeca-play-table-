'use strict';
// Scene tests for the Pro comparison-window redesign (2026-12-27):
//  A. The window is deferred past preparatory actions and spent on the
//     turn's consequential decision (attach / evolve / attack / end turn),
//     with the outcome recorded on the receipt (change 1 + 4).
//  B. compareLines returns a partial verdict aligned at the deepest shared
//     phase, with the higher margin 96 for partial overturns (change 3).
//  C. With a window, the Worker reserves at least 55% of the budget for
//     the race instead of letting the public search eat it (change 2).
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const clone=x=>JSON.parse(JSON.stringify(x));
const bundleSource=fs.readFileSync('ui/engine.bundle.js','utf8');
function loadBundle(){
  const context={window:{},performance,console,setTimeout};
  vm.runInNewContext(bundleSource,context);
  return context.window.Pokeca;
}
const E=loadBundle();

/* ---------------- Part B: partial line comparison ---------------- */
function partB(){
  const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
  let seed=730011;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const {game}=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});
  delete game.referenceRngState;
  const q=E.getAIPolicyOptions(game,'ai');
  const pass=q.legalActions.find(a=>a.type==='end_turn');
  const compare=E.chooseTeacherProCandidate.compareLines;
  assert.equal(compare(game,q,pass,()=>true),undefined,'immediate expiry stays undecided');
  const full=compare(game,q,pass,()=>false);
  assert(full,'complete comparison returns a verdict');
  assert.equal(full.partial,false,'complete comparison is not partial');
  assert.equal(full.phase,4,'complete comparison is taken at the final level');
  // Expire after the first line completes but while the second line is
  // still in its opening phase: the old code discarded the whole race,
  // the new code compares both lines at the deepest shared level (1).
  let calls=0;
  const partial=compare(game,q,pass,()=>++calls>PARTIAL_LIMIT);
  assert(partial,'partial comparison still returns a verdict');
  assert.equal(partial.partial,true,'verdict is marked partial');
  assert.equal(partial.phase,1,'both lines are compared after the first action');
  assert(partial.margin>=96,'partial overturns require the raised margin');
  assert(partial.action===pass||partial.gain>=partial.margin,'an overturn respects the margin');
  if(partial.gain>=0&&partial.gain<96)
    assert.equal(partial.action,pass,'a sub-96 partial gain never overturns the public choice');
  console.log('PASS B partial line comparison',{gain:partial.gain,margin:partial.margin,route:partial.route});
}
// Calibrated against compareLines' expired() polling: limits 35-39 all
// yield a phase-1 partial verdict (the first line completes, the second
// line has resolved its first action but nothing deeper). 37 sits in
// the middle of that stable window. (Recalibrated for H12: repricing
// the two hand-reset supporters in this fixture's opening hand — the
// own-hand reset no longer collects a disruption bonus and the
// both-player reset is priced from the redraw — widened the line
// exploration before the second line resolves, moving the window from
// 26-33 to 35-39. The verdict itself is unchanged: phase 1, partial,
// same gain.)
const PARTIAL_LIMIT=37;

/* ---------------- Part A: window deferral in chooseProAction ---------------- */
async function partA(){
  const source=fs.readFileSync('ui/mobile.js','utf8');
  const start=source.indexOf('  let proConfig='),end=source.indexOf('  let store=',start);
  assert(start>=0&&end>start);
  let now=0,posted=[],plan=()=>null,terminated=0;
  class Worker{
    postMessage(data){
      posted.push(data);
      const response=plan(data);
      if(response)this.onmessage({data:{requestId:data.requestId,...response}});
    }
    terminate(){terminated++;}
  }
  let root;
  const context=vm.createContext({onlineSession:null,clone,performance:{now:()=>now},Worker,
    window:{PokecaMobileBuild:'258'},game:{status:'active'},
    port:{getSessionId:()=>1,getSnapshot:()=>root},
    setTimeout(fn,budget){const timer={cancelled:false};
      queueMicrotask(()=>{if(!timer.cancelled){now+=budget;fn();}});
      return timer;},
    clearTimeout(timer){if(timer)timer.cancelled=true;}});
  context.Pokeca=E;
  vm.runInContext(source.slice(start,end)+'\nproConfig={version:proVersion,turnNumber:7,thinkMs:0};proSession=1;',context);
  const view={status:'active',turnPlayer:'ai',turnNumber:7,referenceEffectValidation:true,
    players:[{id:'ai',hand:[],deck:[],prizeCards:[]},{id:'you',hand:[],deck:[],prizeCards:[]}]};
  const last=()=>vm.runInContext('proReceipts.at(-1)',context);
  const choice=(menu,ms)=>{root=clone(view);root.referenceRngState=123;return context.chooseProAction(view,menu,1,ms);};
  const ability={type:'use_ability',abilityId:'public'},attack={type:'attack_turn',attackIndex:0},
    attach={type:'attach_energy',target:'active',cardIndex:0},endTurn={type:'end_turn'};
  const pub=a=>({action:a,receipt:{reason:'public_strategy',transitions:0,depth:0},done:true});
  const byType=(data,type)=>data.legalActions.find(a=>a.type===type);

  // A1: an ability-first decision probes at the normal budget and keeps
  // the window, because an attack is still available later this turn.
  plan=data=>pub(byType(data,'use_ability'));
  let before=posted.length;
  assert.equal(await choice([ability,attack,endTurn],100),ability);
  assert.equal(posted.length-before,1,'deferral sends only the probe request');
  assert.equal(posted.at(-1).compare,undefined,'probe carries no comparison window');
  assert.equal(posted.at(-1).budgetMs,950,'probe uses the normal budget');
  assert.equal(last().window,'deferred','deferral is recorded on the receipt');
  assert.notEqual(last().comparisonTurn,7,'a deferred window is not consumed');

  // A2: later in the same turn, an attachment decision spends the window.
  plan=data=>data.compare
    ?{action:byType(data,'attach_energy'),receipt:{reason:'teacher_race',transitions:0,depth:1,partial:false,phase:4,gain:120,margin:64},done:true}
    :pub(byType(data,'attach_energy'));
  before=posted.length;
  assert.equal(await choice([ability,attach,attack,endTurn],100),attach);
  assert.equal(posted.length-before,2,'a consequential decision probes, then opens the window');
  assert.equal(posted.at(-1).compare,true,'window request asks for the race');
  assert.equal(posted.at(-1).budgetMs,14000,'window request receives the full window cap');
  assert.equal(last().window,'complete','a full race verdict is recorded');
  assert.equal(last().comparisonTurn,7,'the spent window is marked for this turn');

  // A3: a partial race verdict is recorded as partial.
  view.turnNumber=9;
  plan=data=>data.compare
    ?{action:byType(data,'attack_turn'),receipt:{reason:'teacher_race',transitions:0,depth:1,partial:true,phase:1,gain:130,margin:96},done:true}
    :pub(byType(data,'attack_turn'));
  assert.equal(await choice([ability,attack,endTurn],100),attack);
  assert.equal(last().window,'partial','a partial race verdict is recorded');

  // A4: when the public choice is to end the turn, the window is spent
  // there instead of being wasted.
  view.turnNumber=11;
  plan=data=>data.compare
    ?{action:byType(data,'end_turn'),receipt:{reason:'teacher_race',transitions:0,depth:1,partial:false,phase:4,gain:0,margin:64},done:true}
    :pub(byType(data,'end_turn'));
  before=posted.length;
  assert.equal(await choice([ability,attack,endTurn],100),endTurn);
  assert.equal(posted.length-before,2,'an end-turn decision opens the window');
  assert.equal(posted.at(-1).compare,true);
  assert.equal(last().window,'complete');

  // A5: a window request that times out keeps the probe choice and is
  // recorded as a timeout, so the discarded race stays countable.
  view.turnNumber=13;
  plan=data=>data.compare?null:pub(byType(data,'attack_turn'));
  assert.equal(await choice([ability,attack,endTurn],100),attack,'the probe choice survives a window timeout');
  assert.equal(last().window,'timeout','a discarded window is recorded as a timeout');
  assert.equal(last().interruptedBy,'worker_timeout');
  console.log('PASS A window deferral, spending and outcome recording');
}

/* ---------------- Part C: Worker budget guarantee for the race ---------------- */
async function partC(){
  const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
  let seed=730011;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});
  const root=clone(created.game);delete root.referenceRngState;
  assert(root.referenceEffectValidation,'fixture root carries the reference validation flag');
  const q=E.getAIPolicyOptions(created.game,'ai');
  const workerSource=fs.readFileSync('ui/teacher-pro-worker.js','utf8');
  let now=1000,publicStop=-1,raceStart=-1,raceEnd=-1;
  const stubChoose=(input,options)=>{
    let guard=0;
    while(!options.expired()&&guard++<1000){
      now+=50;
      options.onProgress(input.legalActions[0],{reason:'public_strategy',transitions:0,depth:0});
    }
    publicStop=now;
    return input.legalActions[0];
  };
  stubChoose.compareLines=(raceRoot,input,incumbent)=>{
    raceStart=now;
    return {action:incumbent,reason:'teacher_race',privateEvaluated:true,partial:false,phase:4};
  };
  const output=[];
  const self={postMessage:x=>output.push(x),Math:Object.create(Math),performance:{now:()=>now},console,setTimeout,
    importScripts:()=>{self.window.Pokeca={chooseTeacherProCandidate:stubChoose};}};
  self.self=self;self.window=self;
  const sub=vm.createContext(self);
  vm.runInContext(workerSource,sub);
  // Window request: budget 3300. The public search must stop at 40% of
  // the budget so the race keeps at least 55%.
  await self.onmessage({data:{requestId:1,observation:q.observation,privateRoot:root,
    legalActions:q.legalActions,compare:true,build:'263',budgetMs:3300}});
  assert(publicStop>0,'public search ran');
  assert(publicStop-1000<=3300*.40+50,'public search is capped at 40% of a window budget, stopped at '+(publicStop-1000));
  assert(raceStart>0,'the race was invoked');
  raceEnd=1000+3300-100;
  assert(raceEnd-raceStart>=3300*.55,'the race keeps at least 55% of the budget, got '+(raceEnd-raceStart));
  assert(output.some(x=>x.done&&x.receipt?.reason==='teacher_race'),'the race verdict is delivered');
  // No window: the public search keeps its previous, larger share.
  now=1000;publicStop=-1;raceStart=-1;output.length=0;
  await self.onmessage({data:{requestId:2,observation:q.observation,privateRoot:root,
    legalActions:q.legalActions,build:'263',budgetMs:950}});
  assert(publicStop>0,'public search ran without a window');
  assert(publicStop-1000>950*.40,'without a window the public search is not capped at 40%, stopped at '+(publicStop-1000));
  assert.equal(raceStart,-1,'no race without a window');
  console.log('PASS C worker budget guarantee',{windowPublicMs:publicStop});
}

(async()=>{
  partB();
  await partA();
  await partC();
  console.log('PASS ai-pro-window-budget');
})().catch(error=>{console.error(error);process.exitCode=1;});
