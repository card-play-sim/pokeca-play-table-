'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
async function runLossReplay({engine,decks,seed,shard}){
 const pairs=[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]],pair=pairs[shard].map(i=>decks[i]);
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const rng=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
 const policy=q=>engine.chooseTacticalCandidate(q);
 // The simulator owns hidden cards and random state. Neither policy nor
 // alternative selection reads them. Replay starts from the identical seed.
 async function play(firstPlayer,trial,{trace=false,override=null,expected=[],target=null}={}){
  const built=engine.createReferenceValidationMatch({decks:pair},{rng:rng(seed),firstPlayer,firstDeck:0});
  assert(built.ok);
  let game=built.game;
  const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
  assert(port.loadGame(game).ok);
  const history=[],alternatives=[];
  let applied=false,evidence=null;
  for(let step=0;step<=400;step++){
   const state=port.getSnapshot();
   if(state.status==='finished'){
    assert(['you','ai'].includes(state.winner));
    if(override)assert(applied,'Replay never reached override');
    return {winner:state.winner,steps:step,history,alternatives};
   }
   if(step===400)throw Error('REPLAY_STEP_LIMIT');
   const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
   const dispatched=await engine.chooseAndDispatch(port,actor,input=>{
    const legalActions=input.legalActions.filter(x=>x.type!=='draw'),q={...input,legalActions};
    assert(legalActions.length);
    const normal=policy(q);
    assert(legalActions.some(a=>same(a,normal)));
    const entry={actor,turn:q.observation.turnNumber,action:normal,publicHash:crypto.createHash('sha256').update(JSON.stringify(q)).digest('hex')};
    if(override&&step<=override.step)assert(same(entry,expected[step]),'REPLAY_PREFIX_MISMATCH:'+step);
    if(override&&step===override.step){
     const action=legalActions.find(a=>same(a,override.action));
     assert(action,'REPLAY_ALTERNATIVE_NOT_LEGAL');applied=true;return action;
    }
    if(target&&step===target.step){
     assert.equal(normal.type,target.type);
     const g=q.observation;
     const own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
     assert(!Object.hasOwn(g,'referenceRngState')&&!own.deck?.length&&!other.deck?.length&&!other.hand?.length&&!own.prizeCards?.length&&!other.prizeCards?.length);
     const card=x=>x&&({id:x.id||x.cardId,name:x.name,kind:x.kind,hp:x.hp,damage:x.damage,stage:x.stage,evolvesFrom:x.evolvesFrom,prizeCount:x.prizeCount,energyType:x.energyType,energyCards:x.energyCards?.map(e=>({name:e.name,energyType:e.energyType})),attacks:x.attacks?.map(a=>({name:a.name,cost:a.cost,damage:a.damage})),abilities:x.abilities?.map(a=>({name:a.name,effectId:a.effectId,plan:a.plan}))});
     evidence={...target,actor,turn:g.turnNumber,normal,publicHash:entry.publicHash,own:{active:card(own.active),bench:own.bench.map(card),hand:own.hand.map(card),prizes:own.prizes,deckCount:own.deckCount,normalEnergyAttached:own.normalEnergyAttached},opponent:{active:card(other.active),bench:other.bench.map(card),prizes:other.prizes,deckCount:other.deckCount,handCount:other.handCount},legalActions};
    }
    if(trace){
     history.push(entry);
     const g=q.observation;
     if(actor===trial&&!g.pendingReferenceChoice&&!g.pendingPrizeSelection){
      const own=g.players.find(p=>p.id===actor),other=g.players.find(p=>p.id!==actor);
      const candidates=[engine.chooseStrategicCandidate(q,true),engine.choosePreparationCandidate(q),engine.chooseBaseline(q)];
      // Also sample a different legal attack or retreat. Deduplicate the
      // alternatives and keep the recorded public observation only.
      for(const type of ['attack_turn','attach_energy','retreat','end_turn']){
       const a=legalActions.find(a=>a.type===type&&!same(a,normal));
       if(a)candidates.push(a);
      }
      const unique=[];
      for(const a of candidates){
       if(!a||same(a,normal)||!legalActions.some(x=>same(x,a))||unique.some(x=>same(x,a)))continue;
       unique.push(a);
      }
      if(unique.length)alternatives.push({step,turn:g.turnNumber,normal,choices:unique.slice(0,3),
        active:own.active?.name,opponent:other.active?.name,prizes:[own.prizes,other.prizes]});
     }
    }
    return normal;
   });
   assert(dispatched.ok&&!dispatched.aiDiagnostic?.truncated,'REPLAY_DISPATCH_FAILED:'+step);
   if(evidence)return {evidence};
  }
 }
 const cases=[
  {shard:0,firstPlayer:'ai',step:0,type:'retreat'},
  {shard:1,firstPlayer:'you',step:4,type:'bench_basic'},
  {shard:1,firstPlayer:'ai',step:1,type:'attach_energy'},
  {shard:2,firstPlayer:'you',step:2,type:'bench_basic'},
  {shard:5,firstPlayer:'ai',step:3,type:'attach_energy'},
  {shard:5,firstPlayer:'ai',step:42,type:'play_supporter'}
 ].filter(c=>c.shard===shard);
 const results=[];
 for(const c of cases){
   const result=await play(c.firstPlayer,'ai',{target:c});
   assert(result.evidence);
   results.push(result.evidence);
 }
 return {seed,shard,results};
}
module.exports={runLossReplay};
