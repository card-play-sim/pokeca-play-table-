'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const start=source.indexOf('const publicWeightedBoard=(()=>{'),end=source.indexOf('function weightedEvaluator',start);
const estStart=source.indexOf('// damage-estimate-block:start'),estEnd=source.indexOf('// damage-estimate-block:end');
const evaluate=vm.runInNewContext(source.slice(estStart,estEnd)+'\n'+source.slice(start,end)+'\npublicWeightedBoard');
const card=(extra={})=>({hp:200,damage:0,energyCards:[{energyType:'悪'}],attacks:[{cost:['悪'],damage:100}],...extra});
const state={status:'active',players:[{id:'a',prizes:2,active:card(),bench:[],hand:[]},{id:'b',prizes:2,active:card(),bench:[],hand:[]}]};
for(const stage of ['early','middle','late']){
 const result=evaluate(state,'a',{stage});assert.equal(result.unimplementedWeight,0);assert.equal(result.terms.control,0);assert.equal(result.terms.futureWin,0);
}
state.players[0].bench.push(card({damage:30,abilities:[{plan:{mechanic:'ADRENA_BRAIN'}}]}));
assert(evaluate(state,'a',{stage:'middle'}).terms.control>0);
state.players[1].active.damage=100;
assert(evaluate(state,'a',{stage:'late'}).terms.futureWin>0);
state.players[1].hand.push(card());
assert.throws(()=>evaluate(state,'a'));
console.log('Complete board weights: stage, control, prize route and privacy checks passed');
