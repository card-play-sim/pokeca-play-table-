'use strict';
// Observed baseline behavior, NOT acceptance criteria or canonical-engine regression.
// Run: node research/teacher-ai/v260-stadium-policy-audit.cjs
const {stadiumSearchOptions,chooseUsefulStadiumBeforeEnd}=require('./v260-stadium-purpose.cjs');
const runtime={record:s=>({mainPlan:{mechanic:'STADIUM_ACTIVE',mode:s.mode}})};
const build=()=>({observation:{referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:5,stadium:{id:'st',mode:'greatTree'},players:[{id:'ai',active:{id:'a',name:'ドラメシヤ',basic:true,enteredTurn:1},bench:[{id:'b',name:'別のたね',basic:true,enteredTurn:1}],prizes:3},{id:'you',active:{id:'o'},bench:[],prizes:3}]},legalActions:[{type:'use_stadium',sourceInstanceId:'st',selections:{treeTarget:['a']}},{type:'end_turn'}]});
const cases=[
 ['pass with basic','use_stadium',x=>{},false,'a'],
 ['attack available: deferred','end_turn',x=>x.legalActions.push({type:'attack_turn'})],
 ['own last prize: deferred','end_turn',x=>x.observation.players[0].prizes=1],
 ['opponent last prize: deferred','end_turn',x=>x.observation.players[1].prizes=1],
 ['same turn basic: rejected','end_turn',x=>x.observation.players[0].active.enteredTurn=5],
 ['stage one: rejected by research filter; canonical legality not tested','end_turn',x=>{x.observation.players[0].active.basic=false;x.observation.players[0].active.name='ドロンチ'}],
 ['opponent private hand: rejected','end_turn',x=>x.observation.players[1].hand=[{id:'secret'}]],
 ['own hidden deck: rejected','end_turn',x=>x.observation.players[0].deck=[{id:'secret'}]],
 ['deadline: fallback','end_turn',x=>{},true],
 ['two opaque targets: input-order tie','use_stadium',x=>x.legalActions.unshift({type:'use_stadium',sourceInstanceId:'st',selections:{treeTarget:['b']}}),false,'b'],
 ['synthetic gym action without card IDs: ignored','end_turn',x=>{x.observation.stadium.mode='marnieSearch';x.legalActions[0].selections={cards:[]}}]
];
const results=cases.map(([name,expected,mutate,expire,target])=>{
 const x=build();mutate(x);
 const result=chooseUsefulStadiumBeforeEnd(x,{type:'end_turn'},runtime,{expired:()=>!!expire});
 const actualTarget=result.selections?.treeTarget?.[0]??null;
 return {name,expected,actual:result.type,target:actualTarget,baselineMatch:result.type===expected&&(target==null||target===actualTarget),options:stadiumSearchOptions(x,runtime).map(y=>({target:y.target,units:y.units}))};
});
const report={scope:'synthetic policy observations, not canonical gameplay or win-rate test',baselineCommit:'9c78587a08a6caec00c97b53d2937ee722dfc928',canonicalPriorRun:49127514923,results,baselineMatches:results.filter(x=>x.baselineMatch).length,remaining:['Exercise real policy selection via gateway with both player roles and multiple targets','Verify Great Tree rule eligibility for all evolution stages before changing stage filter','Rank opaque targets using public attack readiness and follow-up value without inspecting hidden deck','Compare use_stadium then attack against direct attack without overriding terminal priority','Verify real Marnie gym opaque menu before changing search handling','Compare goods-lock continuation and bench development on saved tournament decks']};
console.log(JSON.stringify(report,null,2));
if(report.baselineMatches!==results.length)throw new Error('Baseline changed; review, do not treat old behavior as required');
