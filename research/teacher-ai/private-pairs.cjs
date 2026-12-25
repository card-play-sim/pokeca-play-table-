'use strict';
// node research/teacher-ai/private-pairs.cjs [first pair] [stride] [pair count]
const fs=require('node:fs'),assert=require('node:assert/strict');
const decks=require('../../tests/fixtures/pro-private-tournament-decks.json');
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const choose=Function('self',fs.readFileSync('ui/teacher-pro-worker.js','utf8')+';return proPrivateChoice;')({});
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
function evaluate(g,id){try{return evaluateTeacherBoard(g,id).value;}catch{return 0;}}
async function play(pair,seat){
 let n=730011+pair;
 const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 let game=E.createReferenceValidationMatch({decks},{rng,firstPlayer:pair%2?'you':'ai',firstDeck:0}).game;
 game.manualPrizeSelection=false;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 const rows=[],spent=new Map(),plans=new Map();
 while(game.status==='active'){
  assert(rows.length<600);
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const full=actor===seat,key=game.turnNumber+actor;
  const r=await E.chooseAndDispatch(port,actor,async input=>{
   let menu=input.legalActions.filter(a=>a.type!=='draw');
   if(!menu.length)menu=input.legalActions;
   const t=performance.now(),prior=spent.get(key)||0;
   const budget=Math.min(950,Math.max(0,10000-prior-input.menuMs));
   const fallback=menu.find(a=>a.type==='attack_turn')||menu.find(a=>a.type==='end_turn')||menu[0];
   let destination,base=fallback,reason,change=null,latest=fallback;
   if(menu.length>1&&budget>0){
    base=E.chooseTeacherProCandidate({...input,priorStrategy:plans.get(actor),legalActions:menu},{
     expired:()=>performance.now()-t>=budget-Math.min(500,budget*.55),evaluate,
     onProgress:(a,d)=>{if(performance.now()-t<budget){latest=a;reason=d.reason;destination=d.strategy?.plan?.primary?.destination;}}
    });
    if(!menu.includes(base))base=latest;
    if(full&&!['public_terminal_win','public_next_turn_loss_avoidance'].includes(reason)){
     const root=port.getSnapshot();delete root.referenceRngState;
     change=await choose(root,menu,base,t+budget,rows.length+1,E,seat);
    }
   }
   const elapsed=performance.now()-t,timeout=menu.length>1&&elapsed>=budget;
   const action=timeout?latest:change?.action||base;
   if(action===base&&typeof destination==='string'&&destination.length<=100)plans.set(actor,{destination});
   else plans.delete(actor);
   spent.set(key,prior+input.menuMs+elapsed);
   rows.push([Number(full),+(elapsed+input.menuMs).toFixed(2),Number(timeout),!timeout&&action!==base?change.reason:null,+elapsed.toFixed(2),+input.menuMs.toFixed(2)]);
   return action;
  });
  assert(r.ok,JSON.stringify(r.errors));
 }
 console.log(JSON.stringify({pair,seat,winner:game.winner,rows}));
}
(async()=>{
 const [start=0,stride=1,count=24]=process.argv.slice(2).map(Number);
 for(let i=start;i<count;i+=stride)for(const seat of ['ai','you'])await play(i,seat);
})().catch(e=>{console.error(e);process.exitCode=1;});
