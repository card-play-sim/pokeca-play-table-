'use strict';
// Replay a recorded loss with the original policy, then substitute only the
// first differing action. Both continuations use the same candidate policy.
const assert=require('node:assert/strict');
const CONTROL='0ee3c1cb949d2f0001038b52f027ef2c911a3266';
const CANDIDATE='4f284eb18f0b8b45e1ea3118603174471858c064';
function selectSample(report,index=0,decision=0){
  const samples=report.result?.lossSamples||report.lossSamples;
  assert(Array.isArray(samples)&&samples[index],'Missing loss sample');
  const sample=samples[index],match=/^(diverse-)?([0-3])-([0-3])$/.exec(sample.pair);
  assert(match&&match[2]!==match[3],'Invalid deck pair');
  assert(['you','ai'].includes(sample.firstPlayer)&&['you','ai'].includes(sample.trial));
  assert(Number.isInteger(sample.seed)&&sample.seed>=0&&sample.seed<=0xffffffff);
  const target=sample.decisions[decision];
  assert(target&&Number.isInteger(target.step)&&target.step>=0&&target.step<400);
  return {sample,target,alternate:!!match[1],indices:[Number(match[2]),Number(match[3])]};
}
async function replay({engine,control,candidate,decks,alternateDecks,sample,target,alternate,indices,inspectDecision}){
  const actorOf=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function restore(saved){
    let game=JSON.parse(saved);
    const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
    assert(port.loadGame(game).ok);
    const snapshot=port.getSnapshot();
    assert.equal(snapshot.referenceRngState,JSON.parse(saved).referenceRngState,'RNG changed during restoration');
    const expected=JSON.parse(saved);
    // The canonical loader initializes a missing effect-state list. Accept
    // only this empty default; all existing fields and effects must match.
    if(!Object.hasOwn(expected,'effectStates'))expected.effectStates=[];
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot)),expected,'snapshot changed during restoration');
    return port;
  }
  async function play(port,step,substitute=false,inspect=false){
    const actor=actorOf(port.getSnapshot());
    let row;
    const result=await engine.chooseAndDispatch(port,actor,input=>{
      const q={...input,legalActions:input.legalActions.filter(a=>a.type!=='draw')};
      const base=control(q),chosen=actor===sample.trial?candidate(q):base;
      assert(q.legalActions.includes(chosen)&&q.legalActions.includes(base),'illegal decision');
      assert(!Object.hasOwn(q.observation,'referenceRngState'));
      const rival=q.observation.players.find(p=>p.id!==actor);
      assert(!rival.hand?.length&&!rival.deck?.length&&!rival.prizeCards?.length);
      if(inspect){
        assert.equal(actor,sample.trial);
        assert.equal(q.observation.turnNumber,target.turn);
        assert.equal(base.type,target.baseline);
        assert.equal(chosen.type,target.candidate);
        assert(!equal(base,chosen),'recorded difference not reproduced');
        row={step,turn:q.observation.turnNumber,base,chosen};
        if(inspectDecision)row.diagnostic=inspectDecision(q,base,chosen);
      }
      return substitute&&actor===sample.trial?base:chosen;
    });
    assert(result.ok&&!result.aiDiagnostic?.truncated,'dispatch failed at '+step);
    return row;
  }
  let seed=sample.seed;
  const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const cards=alternate?alternateDecks:decks;
  const built=engine.createReferenceValidationMatch({decks:indices.map(i=>cards[i])},{rng,firstPlayer:sample.firstPlayer,firstDeck:0});
  assert(built.ok);
  const start=restore(JSON.stringify(built.game));
  for(let step=0;step<target.step;step++){assert.notEqual(start.getSnapshot().status,'finished');await play(start,step);}
  const saved=JSON.stringify(start.getSnapshot());
  async function finish(substitute){
    const port=restore(saved);
    const decision=await play(port,target.step,substitute,true);
    for(let step=target.step+1;step<=400;step++){
      const s=port.getSnapshot();
      if(s.status==='finished'){
        assert(['you','ai'].includes(s.winner));
        return {winner:s.winner,steps:step,decision};
      }
      assert(step<400,'unfinished counterfactual');
      await play(port,step);
    }
  }
  const original=await finish(false);
  assert.notEqual(original.winner,sample.trial,'original loss did not reproduce; verify candidate revision');
  const alternative=await finish(true);
  return {seed:sample.seed,pair:sample.pair,firstPlayer:sample.firstPlayer,trial:sample.trial,
    step:target.step,original,alternative,reversed:alternative.winner===sample.trial};
}
module.exports={selectSample,replay};
if(require.main===module)(async()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const {execFileSync}=require('node:child_process');
  const {decks,alternateDecks}=require('./ai-next-champion-benchmark.cjs');
  const report=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
  assert.equal(require('node:crypto').createHash('sha256').update(bundle).digest('hex'),'d4028ea362b569e5788ae75bec28ceffb9b581f372c1ed80c20c2da10f9e0ec8','Candidate differs from original qualification bundle');
  function load(code){const scope={window:{},performance,console,setTimeout};vm.runInNewContext(code,scope);return scope.window.Pokeca;}
  const engine=load(bundle),control=load(execFileSync('git',['show',CONTROL+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:64*1024*1024})).chooseTacticalCandidate;
  const selected=selectSample(report,Number(process.argv[3]||0),Number(process.argv[4]||0));
  const improved=load(fs.readFileSync(process.env.PROMOTION_NEW_BUNDLE,'utf8')).chooseTacticalCandidate;
  const inspectDecision=(q,base,chosen)=>{
    const fixed=improved(q);
    assert(q.legalActions.includes(fixed),'fixed policy selected illegal action');
    assert.equal(JSON.stringify(fixed),JSON.stringify(base),'fixed policy did not restore original winning promotion');

    const p=q.observation.players.find(p=>p.id===selected.sample.trial);
    const info=c=>({name:c.name,id:c.id||c.cardId,hp:c.hp,damage:c.damage||0,prizeCount:c.prizeCount,energy:(c.energyCards||[]).map(e=>e.energyType),attacks:c.attacks?.map(a=>({name:a.name,cost:a.cost,damage:a.damage}))});
    return {fixed,hand:p.hand.map(c=>({name:c.name,kind:c.kind,energyType:c.energyType})),bench:p.bench.map(info),opponent:info(q.observation.players.find(x=>x.id!==p.id).active),prizes:q.observation.players.map(x=>x.prizes)};
  };
  const result=await replay({engine,control,candidate:engine.chooseTacticalCandidate,decks,alternateDecks,inspectDecision,...selected});
  console.log(JSON.stringify(result,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
