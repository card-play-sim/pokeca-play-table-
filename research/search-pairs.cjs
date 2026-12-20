'use strict';
// git show main:ui/engine.bundle.js > /tmp/main.js
// node research/search-pairs.cjs /tmp/main.js [start inclusive] [end exclusive] [deck JSON]
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function engine(file){
 const ctx={window:{},Math:Object.create(Math),performance,console,setTimeout};
 // Both seats are bots. Enable the same AI-only completion guard on either seat.
 const code=fs.readFileSync(file,'utf8').replaceAll("actor==='ai'&&!g.onlineSeatSymmetric","!g.onlineSeatSymmetric");
 vm.runInNewContext(code,ctx);
 return {e:ctx.window.Pokeca,math:ctx.Math};
}
(async()=>{
 const decks=process.argv[5]?JSON.parse(fs.readFileSync(process.argv[5])):await require('./teacher-ai/teacher-real-match-smoke.cjs').loadTournamentDecks();
 const versions=[engine(process.argv[2]),engine('ui/engine.bundle.js')],seats=['ai','you'];
 const draws=new Set(versions[0].e.getReferenceEffectCatalog({includeExtensions:true}).records
  .filter(r=>r.category==='supporter'&&r.mainPlan?.commands?.includes('DRAW')).map(r=>String(r.officialCardId)));
 for(let i=Number(process.argv[3]||0);i<Number(process.argv[4]||24);i++)for(const seat of seats){
  const opening=[[],[]],firstAttack=[null,null];
  const seed=730011+i*7919,times=[[],[]],total=[[],[]];
  let x=seed;
  const rng=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
  for(const v of versions)v.math.random=rng;
  const built=versions[0].e.createReferenceValidationMatch({decks},{rng,firstPlayer:seats[i%2],firstDeck:0});
  assert(built.ok);
  let game=built.game;
  const ports=versions.map(({e})=>e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}}));
  for(const p of ports)assert(p.loadGame(game).ok);
  for(let j=0;j<600&&game.status==='active';j++){
   const id=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
   const n=Number(id===seat),e=versions[n].e,t=performance.now();
   const turn=Math.ceil(game.turnNumber/2);
   const regular=id===game.turnPlayer&&!game.pendingReferenceChoice&&!game.pendingPrizeSelection;
   const side=()=>game.players.find(p=>p.id===id);
   let row;
   if(regular&&turn<=4){
    row=opening[n][turn-1]??={actions:[],deck:id==='you'?0:1};
   }
   const result=await e.chooseAndDispatch(ports[n],id,q=>{
    const start=performance.now(),action=e.chooseTacticalCandidate(q);
    times[n].push(performance.now()-start);
    if(regular&&action.type==='attack_turn')firstAttack[n]??=turn;
    if(row){
     row.actions.push(action.type);
     row.drawLeft=q.legalActions.some(a=>a.type==='play_supporter'&&draws.has(String(side().hand.find(c=>c.id===a.cardId)?.validationReference?.officialCardId)));
    }
    return action;
   });
   total[n].push(performance.now()-t);
   if(row){
    const p=side(),field=[p.active,...p.bench].filter(Boolean);
    row.bench=p.bench.length;
    row.energy=field.reduce((s,c)=>s+(c.energyCards?.length||0),0);
    row.evolved=field.some(c=>c.evolutionCards?.length||c.stage>0);
    row.hand=p.hand.length;
    if(row.actions.at(-1)==='play_supporter')row.drawLeft=false;
   }
   assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));
  }
  assert.equal(game.status,'finished');
  console.log(JSON.stringify({seed,seat,opening,firstAttack,result:game.winner==null?'D':game.winner===seat?'W':'L',times,total}));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
