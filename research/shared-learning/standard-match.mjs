// Standard-side check games against the frozen anchor, for the
// standard candidate gate (learning-rules.mjs `standard.candidateGate`).
// Run from the repository root of the synced checkout, like pro-match.
//
// The game itself is created and refereed by the CURRENT build's
// engine (exactly as pro-match does for pro games). The two sides
// differ in who decides:
//   - challenger (the seat under test): the current build's standard
//     AI (chooseTacticalCandidate), with the candidate schema-1 model
//     applied through the app's own runtime wrapper candidateChoice
//     — same receipt (getStrategicDecisionReceipt of the baseline
//     choice) and same terminal-safety gate ui/mobile.js passes.
//   - anchor side: the FROZEN anchor build's standard AI
//     (chooseTacticalCandidate from the anchor's engine.bundle.js),
//     choosing among the current build's legal menu. No profile is
//     applied on the anchor side: the anchor froze before any
//     standard profile existed, and the gate measures the candidate
//     against that frozen saved version.
// Known measurement caveats (also in the dual-delivery report): the
// current build is not the anchor build (engine fixes merged after
// the freeze are in the challenger's engine), so the 10 games judge
// candidate + current build against the frozen build, not the
// candidate in isolation; and the anchor side's plan hints
// (priorStrategy) only update when the current engine holds a
// receipt for its chosen action, which it does not for anchor-chosen
// actions.
import fs from 'node:fs';
import {setImmediate as yieldToEventLoop} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {hash,trainingIds} from './pro-match.mjs';
import {LEARNING_RULES} from './learning-rules.mjs';
import {candidateChoice} from '../../ui/learning-policy-runtime.mjs';
const LEARNING_GAMES=LEARNING_RULES.standard.candidateGate.games;
const read=p=>fs.readFileSync(p,'utf8');
const loadEngine=text=>Function('window',text+';return window.Pokeca;')({});
const E=loadEngine(read('ui/engine.bundle.js'));
const [a,b]=JSON.parse(read('tests/fixtures/pro-private-tournament-decks.json'));
const fingerprint=d=>hash(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()));
export {trainingIds};

async function playStandardGame({seed,seat,matchup,candidate,compat,anchorEngine}){
 let n=seed;
 const decks=matchup?[a,a]:[a,b];
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
 assert(created.ok);
 let game=created.game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const plans=new Map(),ms=[],otherMs=[],totalMs=[],otherTotal=[];
 let steps=0,changes=0;
 while(game.status==='active'){
  // Let the management lease renew outside the measured decision budget.
  await yieldToEventLoop();
  assert(++steps<=600,'turn loop');
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat;
  const r=await E.chooseAndDispatch(port,actor,async input=>{
   const start=performance.now(),o=input.observation;
   assert(!Object.hasOwn(o,'referenceRngState')&&o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||(!p.hand?.length&&!p.strategyDeckProfile))));
   let menu=input.legalActions.filter(x=>x.type!=='draw');
   if(!menu.length)menu=input.legalActions;
   const safe=E.publicTerminalSafety(o,actor,menu,{expired:()=>performance.now()-start>=120});
   menu=safe.actions;
   const q={observation:o,legalActions:menu,priorStrategy:plans.get(actor)};
   const t=performance.now();
   let action;
   if(trial){
    const base=safe.win||E.chooseTacticalCandidate(q);
    const receipt=E.getStrategicDecisionReceipt(base);
    const gate=(observation,who,actions)=>E.publicTerminalSafety(observation,who,actions,{expired:()=>performance.now()-t>=80});
    action=candidate?candidateChoice({observation:o,legalActions:menu},base,receipt,candidate,gate,compat):base;
    if(action!==base)changes++;
   }else{
    action=safe.win||anchorEngine.chooseTacticalCandidate(q);
   }
   const end=performance.now(),total=end-start+input.menuMs;
   (trial?ms:otherMs).push(+(end-t).toFixed(3));
   (trial?totalMs:otherTotal).push(+total.toFixed(3));
   const receipt=trial?E.getStrategicDecisionReceipt(action):null;
   const dest=receipt?.strategy?.plan?.primary?.destination;
   if(dest)plans.set(actor,{destination:dest});else plans.delete(actor);
   assert(menu.includes(action),'illegal action');
   return action;
  });
  assert(r.ok,JSON.stringify(r.errors));
 }
 assert.equal(game.status,'finished');
 return {seed,seat,mode:'standard',decks:decks.map(fingerprint),result:game.winner==null?'D':game.winner===seat?'W':'L',
  steps,changes,timeouts:0,otherTimeouts:0,ms,otherMs,totalMs,otherTotal,illegal:0};
}

// Play the rules' game count of anchor check games (seed pairs x 2
// seats, standard verification matchups). Returns null if a PAUSE
// file appears in `dir`, mirroring pro-cycle.
export async function playStandardCheck({candidate,compat,anchorDir,start,dir}){
 const anchorEngine=loadEngine(read(join(anchorDir,'ui/engine.bundle.js')));
 const games=[];
 const pairs=LEARNING_GAMES/2;
 for(let i=0;i<pairs;i++)for(const seat of ['ai','you']){
  if(dir&&existsSync(join(dir,'PAUSE')))return null;
  games.push(await playStandardGame({seed:start+i,seat,matchup:i%2,candidate,compat,anchorEngine}));
 }
 return games;
}
