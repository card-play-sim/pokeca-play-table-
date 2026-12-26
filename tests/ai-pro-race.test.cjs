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
