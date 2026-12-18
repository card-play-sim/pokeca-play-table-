'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const ev=new Function('player','field',source.slice(source.indexOf('function publicExpectation'),source.indexOf('function publicAIPreparation'))+';return publicExpectation')((g,id)=>g.players.find(p=>p.id===id),p=>[p.active,...p.bench]);
const own={id:'a',active:{officialCardId:'2'},hand:[{officialCardId:'1'}],bench:[],discard:[],deckCount:2,
 strategyDeckProfile:{inventory:[{print:'1',kind:'pokemon',name:'lead',basic:true,power:160,count:2},{print:'2',kind:'trainer',count:4}]}};
const g={referenceEffectValidation:true,turnPlayer:'a',players:[own,{id:'b'}]};
const run=(commands,count=2)=>ev(g,'a',{commands,count});
const before=JSON.stringify(g);
assert.equal(run(['DRAW']).score,34);
assert.equal(run(['DRAW'],1).score,17);
assert.equal(run(['SEARCH_DECK']).score,34);
assert.equal(JSON.stringify(g),before);
for(const [p,k,v] of [[g,'referenceRngState',0],[own,'deck',[{}]],[own,'prizeCards',[{}]],[g.players[1],'hand',[{}]],[g.players[1],'strategyDeckProfile',{}]]){
 p[k]=v;assert.equal(run(['DRAW']),null);assert.equal(run(['SEARCH_DECK']),null);delete p[k];
}
own.discard.push({officialCardId:'1'});
assert.equal(run(['DRAW']).score,0);
console.log('Public expectation and privacy checks passed');

const strategy=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const lines=new Function(strategy.slice(strategy.indexOf('function openingTerminals'),strategy.indexOf('function chooseStrategicCandidate('))+';return openingTerminals')();
own.discard=[];
own.strategyDeckProfile.planningRoutes=[{name:'lead',attacks:[{damage:150,cost:['炎']}]}];
own.hand.push({kind:'energy',energyType:'炎'});
const route=lines(own,run(['SEARCH_DECK']))[0];
assert.deepEqual(route.actions,['SEARCH_DECK','bench_basic','attach_energy']);
assert.equal(route.terminal.ready,true);
assert.equal(route.probability,.5);
own.normalEnergyAttached=true;
assert.equal(lines(own,run(['SEARCH_DECK']))[0].actions.length,2);
console.log('Conditional terminal route passed');
