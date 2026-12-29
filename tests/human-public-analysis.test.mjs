import assert from 'node:assert/strict';
import fs from 'node:fs';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {findHumanAction,compareHumanPosition,replayHuman} from '../research/shared-learning/human-public-replay.mjs';
import {boardSide,decisionIds} from '../ui/learning-client.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {compat} from '../research/shared-learning/pro-match.mjs';
const meta={schema:2,consent:true,completed:true,matchId:'human-difference-1',regulation:'H/I/J',engineVersion:compat.engineVersion,aiVersion:compat.basePolicy,ending:'loss'};
const mon=[12345,0,0,0],side=[6,mon,...Array(8).fill(mon)];
const action={seq:1,turn:1,type:'attach_energy',card:45678,move:null,targets:[[0,8,12345]],effectCount:0,effects:[]};
const decision={phase:'setup',turn:2,ownPrizes:6,opponentPrizes:6,ownBench:8,opponentBench:8,legalTypes:['attach_energy','end_turn'],chosenType:'attach_energy',nextOwnPrizes:6,nextOpponentPrizes:6,resultWindow:'immediate',reasonCode:'develop_attack',attachment:null};
const record={...meta,decisions:[decision],ids:{card:[45678],target:[[1,8,12345]],priv:[0]},trace:[[1,0,side,side]],humanPublic:{totalActions:1,actions:[action]}};
assert(validate(record));assert.equal(boardSide({prizes:6,active:{officialCardId:12345},bench:Array.from({length:8},()=>({officialCardId:12345}))}).length,10);
const invalid=structuredClone(record);invalid.trace[0][2].push(mon);assert(!validate(invalid));
const a=analyze([record],compat,compat.basePolicy),changed=structuredClone(record);changed.humanPublic.actions[0].targets[0][1]=0;
const b=analyze([changed],compat,compat.basePolicy);
assert.equal(a.audit.humanPublic.actions,1);assert.equal(a.audit.humanPublic.observations[0].facts.targetPosition,'bench');
assert.equal(b.audit.humanPublic.observations[0].facts.targetPosition,'active');
assert.deepEqual(a.audit.judgments,b.audit.judgments);assert.equal(a.candidate,null);assert.equal(b.candidate,null);
assert.equal(a.audit.humanPublic.observations[0].aiCandidates.length,1);
const old={...record,engineVersion:'a'.repeat(64),aiVersion:'b'.repeat(64)};
assert.equal(analyze([old,old],compat,compat.basePolicy).audit.humanPublic.matches,1);
assert.equal(analyze([old],compat,compat.basePolicy).audit.historical,1);
const partial=structuredClone(record);partial.humanPublic.totalActions=2;
assert.equal(analyze([partial],compat,compat.basePolicy).audit.humanPublic.observations[0].facts.checkpoint,null);
const legacy=structuredClone(record);delete legacy.trace;delete legacy.ids;delete legacy.humanPublic;assert(validate(legacy));
assert.equal((await replayHuman(a.audit.humanPublic.observations,compat)).candidate,null);
// Exercise identification against actual legal actions of a real tournament
// game. The simulated record is not counted as a real human observation.
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'));
let seed=730011;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const game=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'ai',firstDeck:0}).game;
const q=E.getAIPolicyOptions(game,'ai');
const me=q.observation.players.find(p=>p.id==='ai'),op=q.observation.players.find(p=>p.id==='you');
const context=[me.prizes,op.prizes,me.bench.length,op.bench.length];
let matched=0;
for(const move of q.legalActions.filter(a=>['attach_energy','bench_basic','evolve','play_item','play_supporter','play_stadium','attach_tool'].includes(a.type))){
 const [card,target]=decisionIds(q.observation,'ai',move,{});if(!card)continue;
 const item={facts:{checkpoint:[boardSide(me),boardSide(op)],card,action:move.type,targets:target?[[1-target[0],...target.slice(1)]]:[]},context,missing:[]};
 if(findHumanAction(q,item)!==move)continue;
 matched++;
 assert.equal(findHumanAction(q,{...item,facts:{...item.facts,card:9999999}}),null);
 assert.equal(findHumanAction({...q,legalActions:[...q.legalActions,move]},item),null);
 const result=compareHumanPosition(E,q,item);assert(['held','compared'].includes(result.status));
}
assert(matched>0,'expected legal tournament action match');
console.log('PASS schema2 human difference, old record, partial hold, 8 bench slots and real legal identification',JSON.stringify({matched}));

// Independent current-engine branches: force both candidate actions on the
// same public observation, then exercise reply and own-next-turn. These
// simulated positions are not actual human data or adoption evidence.
let g=game;g.manualPrizeSelection=false;
const port=E.createUIPort({getGame:()=>g,setGame:x=>{g=x;}});assert(port.loadGame(g).ok);
let examined=0,completed=0;
for(let i=0;i<80&&g.status==='active'&&completed<3;i++){
 const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
 const result=await E.chooseAndDispatch(port,actor,input=>{
  const base=E.chooseTacticalCandidate(input);
  if(actor!=='ai'||g.pendingPrizeSelection||g.pendingReferenceChoice)return base;
  const me=input.observation.players.find(p=>p.id==='ai'),op=input.observation.players.find(p=>p.id==='you');
  for(const move of input.legalActions.filter(a=>a!==base&&a.type==='attach_energy').slice(0,3)){
   const [card,target]=decisionIds(input.observation,'ai',move,{});if(!card||!target)continue;
   const item={facts:{checkpoint:[boardSide(me),boardSide(op)],card,action:move.type,targets:[[1-target[0],...target.slice(1)]]},context:[me.prizes,op.prizes,me.bench.length,op.bench.length],missing:[]};
   if(!findHumanAction(input,item))continue;examined++;
   const comparison=compareHumanPosition(E,input,item);
   if(comparison.paths){
    assert.equal(comparison.paths.length,2);assert(comparison.paths.flat().every(line=>line[6]>0&&line[7]>0||line[5]!==0));
    completed++;
   }
   if(completed>=3)break;
  }
  return base;
 });
 assert(result.ok);
}
assert.equal(completed,3);
console.log('PASS actual-engine paired continuations',JSON.stringify({examined,completed}));
