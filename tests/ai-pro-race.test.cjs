'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function engine(path){
  const context={window:{},performance,console,setTimeout};
  vm.runInNewContext(fs.readFileSync(path,'utf8'),context);
  return context.window.Pokeca;
}
const E=engine('ui/engine.bundle.js'),base=process.argv[2]?engine(process.argv[2]):null;
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
let seed=730011;
const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const {game}=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0});
delete game.referenceRngState;
const before=JSON.stringify(game),q=E.getAIPolicyOptions(game,'ai');
const standard=JSON.stringify(E.chooseTacticalCandidate(q));
if(base){
  const original=base.getAIPolicyOptions(game,'ai');
  assert.equal(JSON.stringify(original),JSON.stringify(q));
  assert.equal(JSON.stringify(base.chooseTacticalCandidate(original)),standard);
}
const pass=q.legalActions.find(a=>a.type==='end_turn');
const compare=E.chooseTeacherProCandidate.compareLines;
assert.equal(compare(game,q,pass,()=>true),undefined);
const result=compare(game,q,pass,()=>false);
assert(result&&q.legalActions.includes(result.action));
assert(result.opponentPlayed&&result.steps.every(s=>s.length));
assert(result.rejected[0].reason&&result.rejected[0].steps[1].length);
assert.equal(JSON.stringify(game),before);
assert.equal(JSON.stringify(E.chooseTacticalCandidate(q)),standard);
console.log('PASS teacher race',result.route,result.steps,result.rejected);

const {windowFor,remember}=E.chooseTeacherProCandidate;
const g=q.observation,actions=[{type:'attach_energy',target:'active'},pass];
const first=windowFor(g,actions,400,400);
assert(first.compare&&first.ms+400<=14800);
assert(!windowFor(g,actions,400,400,g.turnNumber).compare);
assert(!windowFor(g,actions,13400,100).compare);
assert.equal(windowFor(g,actions,12500,300).ms,2500);
assert.equal(windowFor(g,actions,19800,300).ms,200);
assert(!windowFor(g,[pass],10,10).compare);
const receipt={route:'backup',strategy:{plan:{primary:{destination:'A'},backup:{destination:'B'}}}};
const initial=remember(g,actions[0],receipt);
assert(initial.investment&&initial.intent.destination==='B');
const follow=remember(g,pass,{},initial.intent);
assert.equal(follow.intent.route,'backup');
const next={...g,turnNumber:g.turnNumber+2};
const repeated=remember(next,actions[0],{},follow.intent);
assert(repeated.reinvested&&repeated.intent.target===initial.investment);
const lost={...next,players:next.players.map(p=>p.id===next.turnPlayer?
  {...p,active:{...p.active,id:'replacement'}}:p)};
const rebuilt=remember(lost,actions[0],{},follow.intent);
assert(!rebuilt.reinvested&&!rebuilt.intent.route&&!rebuilt.intent.target);
assert(result.margin>=32);
if(result.action!==pass)assert(result.gain>=result.margin);
if(base){
  // Alternate order to limit warm-up and scheduling bias. Runtime samples
  // are diagnostic only, while every paired output is a strict assertion.
  const samples=[[],[]],engines=[base,E];
  for(let i=0;i<40;i++)for(const k of [i%2,1-i%2]){
    const start=performance.now();
    const action=engines[k].chooseTacticalCandidate(q);
    samples[k].push(performance.now()-start);
    assert.equal(JSON.stringify(action),standard);
  }
  console.log('Standard policy ms (main, checkout)',samples.map(times=>{
    times.sort((a,b)=>a-b);
    return {median:times[19],p95:times[37]};
  }));
}
