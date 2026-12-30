// Independent oracle: both sole active Pokémon have 10 HP left; a printed,
// fixed damage attack wins immediately and passing hands the rival a legal
// knockout. Assert the actual engine outcomes independently of review metrics.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makePurposeModel} from '../research/shared-learning/human-exact-review.mjs';
import {reviewRecordedDecision,splitPlan,selectTrainingRows} from '../research/shared-learning/human-purpose-auto-cycle.mjs';
import {validProModel} from '../ui/learning-policy-runtime.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const pairs=[JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'))];
const cp=x=>JSON.parse(JSON.stringify(x));
const id=c=>c.id??c.cardId;
function fixture(pair,seed0,index){
 let seed=seed0;let g=E.createReferenceValidationMatch({decks:pair},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
 for(const p of g.players){
  p.deck.push(...p.hand,...[p.active,...p.bench].filter(Boolean));p.hand=[];p.bench=[];p.active=null;
  const who=p.id==='you',name=index===0?(who?'スボミー':'ラティアスex'):(who?'ユキワラシ':'Nのゾロア');
  const take=predicate=>{let j=p.deck.findIndex(predicate);if(j>=0)return p.deck.splice(j,1)[0];
   j=p.prizeCards.findIndex(predicate);assert(j>=0,'fixture card missing');const old=p.prizeCards[j],replacement=p.deck.pop();p.prizeCards[j]=replacement;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(x=>x===id(old)?id(replacement):x);return old;};
  const c=take(c=>c.name===name);c.energyCards=[];c.energies=[];c.enteredTurn=0;c.damage=c.hp-10;p.active=c;
  for(const t of c.attacks[0].cost)c.energyCards.push(take(e=>e.kind==='energy'&&!e.isSpecial&&(t==='無色'||e.energyType===t)));
  // The opponent draws a basic energy, not another action which could
  // obscure the independently specified forced knockout.
  const energy=p.deck.findIndex(e=>e.kind==='energy'&&!e.isSpecial);
  if(energy>=0)p.deck.unshift(p.deck.splice(energy,1)[0]);
 }
 g.turnNumber=5;g.turnPlayer='you';g.pendingPrizeSelection=null;g.pendingReferenceChoice=null;g.manualPrizeSelection=false;
 return g;
}
// Control only: the deliberately passing action is never counted as an AI
// natural error. Test the actual engine, resume, and candidate linkage.
assert.throws(()=>splitPlan(0,[1,2],[2,4],5),/disjoint/);
assert.deepEqual(splitPlan(0,[1,2],[3,4],5).holdout,[3,4]);
assert.deepEqual(selectTrainingRows([{before:{type:'attack_turn'},timedOut:true},{before:{type:'evolve'}},{before:{type:'evolve'}},{before:{type:'attach_energy'}}],2),[1,3]);
const root=fixture(pairs[0],101,0),q=E.getAIPolicyOptions(root,'you');
const before=q.legalActions.find(a=>a.type==='end_turn');
assert(before);
const a={root,actor:'you',before,after:before,receipt:{},timedOut:false};
let saved=null,stopped=false;
try{
 await reviewRecordedDecision(E,a,null,s=>{saved=cp(s);if(!stopped){stopped=true;throw Error('intentional interruption');}},{maxAlternatives:1});
 assert.fail('interruption not exercised');
}catch(e){assert.equal(e.message,'intentional interruption');}
assert(saved);
const resumed=await reviewRecordedDecision(E,a,saved,s=>{saved=cp(s);},{maxAlternatives:1});
const fresh=await reviewRecordedDecision(E,a,null,()=>{},{maxAlternatives:1});
assert.deepEqual(resumed,fresh,'resumed evidence must equal uninterrupted run');
assert.equal(resumed.status,'bad');assert.equal(resumed.reason,'full_good_alternative');
assert(resumed.position?.purposePairs.length===1);
const model=makePurposeModel([{matchId:'control',positions:[resumed.position]}]);
assert(model.rules.length===1&&!validProModel(model,{}));
assert.equal(model.rules[0].from[0],'end_turn');assert.equal(model.rules[0].to[0],'attack_turn');
console.log(JSON.stringify({controlBadToGood:1,candidate:1,resumeIdentical:true,approved:false}));

// Actual untrained tournament scene from the autonomous cycle: the learned
// search->attach rule consumed a basic energy on an unfinished auxiliary
// attacker (no typed progress); the original search was better. Re-evaluate
// the same exact public choices, with no card-name exception.
const {gunzipSync}=await import('node:zlib');
const {screenLocalExperience,strategicLearningGuard}=await import('../ui/learning-policy-runtime.mjs');
const bad=JSON.parse(gunzipSync(fs.readFileSync('tests/fixtures/human-purpose-auxiliary-regression.json.gz')));
assert.equal(bad.source,'synthetic_tournament_replay');
const z=bad.row,h=E.getAIPolicyOptions(z.root,z.actor);
const old=h.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(z.before));
const alternative=h.legalActions.find(x=>JSON.stringify(x)===JSON.stringify(z.after));
assert(old&&alternative);
const veto=strategicLearningGuard(h,old,alternative,z.receipt,E);
assert.equal(veto.reason,'auxiliary_incomplete_typed_route');assert.equal(veto.allow,false);
const screened=screenLocalExperience(h,old,z.receipt,bad.model,E);
assert.equal(screened.after,old);assert.equal(screened.reason,'auxiliary_incomplete_typed_route');
console.log(JSON.stringify({naturalAuxiliaryMisapplicationBlocked:1,reason:veto.reason}));
