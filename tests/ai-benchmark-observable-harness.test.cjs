'use strict';
const assert=require('node:assert/strict');
const {runStrengthBenchmark}=require('./ai-benchmark-observable-harness.cjs');
const makeEngine=(finish=52,fail=false)=>({createReferenceValidationMatch:()=>({ok:true,game:{status:'active',turnNumber:1,turnPlayer:'you',privateSecret:'not-for-logs'}}),createUIPort:({getGame,setGame})=>({loadGame:()=>({ok:true}),getSnapshot:getGame,setGame}),chooseBaseline:()=>({type:'end_turn',privateSecret:'not-for-logs'}),chooseAndDispatch:async(port,actor,policy)=>{const g=port.getSnapshot();policy({legalActions:[{type:'end_turn',privateSecret:'not-for-logs'}],observation:{turnNumber:g.turnNumber,players:[]}});if(fail)return {ok:false};port.setGame(g.turnNumber>=finish?{...g,status:'finished',winner:'you'}:{...g,turnNumber:g.turnNumber+1});return {ok:true,aiDiagnostic:{decisionMs:1}};}});
const args=(engine,seeds=[123])=>({engine,decks:[{},{},{},{}],seeds,candidate:engine.chooseBaseline,control:engine.chooseBaseline});
async function check(){
 const games=[],steps=[];const a=await runStrengthBenchmark({...args(makeEngine()),onGame:x=>games.push(x),onStep:x=>steps.push(x)});
 assert.equal(a.attempted,4);assert.equal(a.wins,2);assert.equal(a.losses,2);assert.equal(games.length,4);assert.equal(steps.length,20);
 assert(games.every(x=>x.steps===52&&!x.errors.length));assert(!JSON.stringify({games,steps}).includes('not-for-logs'));
 const boundary=await runStrengthBenchmark(args(makeEngine(400)));assert.equal(boundary.unfinished,0);assert.equal(boundary.attempted,4);
 const timeout=[];const capped=await runStrengthBenchmark({...args(makeEngine(401)),onGame:x=>timeout.push(x)});
 assert.equal(capped.unfinished,4);assert.equal(capped.wins+capped.losses,0);assert(timeout.every(x=>x.steps===400&&x.errors[0].message==='手数上限'&&x.errors[0].tail.length===16&&x.errors[0].tail[15].step===399));
 const failures=[];const bad=await runStrengthBenchmark({...args(makeEngine(52,true),[1,2,3]),onGame:x=>failures.push(x)});
 assert.equal(bad.unfinished,12);assert.equal(bad.errors.length,10);assert.equal(failures.length,12);assert(failures.every(x=>x.errors.length===1&&x.errors[0].seed===x.seed&&x.errors[0].trial===x.trial));assert(!JSON.stringify(failures).includes('not-for-logs'));
 await assert.rejects(()=>runStrengthBenchmark({...args(makeEngine()),cancelled:()=>true}),/AI_BENCHMARK_CANCELLED/);
 console.log('OBSERVABLE_BENCHMARK_REGRESSION_PASS');
}
check().catch(e=>{console.error(e);process.exitCode=1;});
