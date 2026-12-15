'use strict';
// Isolated source-function regression; mocked dependencies, not canonical engine or Worker.
const fs=require('node:fs'),assert=require('node:assert/strict');
const rt=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'),st=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const extract=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)};
const fsrc=extract(rt,'function previewAIReplyThreat(','function previewAITerminal(');
const ssrc=extract(st,'function choosePublicNextTurnSafety(','function chooseTeacherProCandidate(');
function run(config){
 const counters={pre:0,terminal:0,ticks:0},expired=()=>++counters.ticks>config.deadline;
 const g={referenceEffectValidation:true,turnPlayer:'you',status:'active',players:[{id:'you',active:{id:'a'},handCount:0},{id:'ai',active:{id:'b'},bench:Array.from({length:8},(_,i)=>({id:'b'+i,hp:60,damage:0}))}]};
 const f=new Function('copy','player','opponent','usableAttacks','requests','preflight','previewAITerminal','id',fsrc+'\nreturn previewAIReplyThreat;')(
 x=>JSON.parse(JSON.stringify(x)),(g,a)=>g.players.find(p=>p.id===a),(g,a)=>g.players.find(p=>p.id!==a),()=>[{plan:{mechanic:'PHANTOM'}}],
 ()=>config.phantom?[{kind:'COUNTERS',key:'allocation',min:6,max:6,candidates:g.players[1].bench}]:[],
 ()=>{counters.pre++;return {handled:true,errors:[]}},()=>{counters.terminal++;return {outcome:config.win?'win':null}},x=>x.id);
 return {outcome:f(g,'you',{expired,limit:config.limit??24}),...counters};
}
const rows=[];
for(const [label,config,want] of [
 ['direct win',{deadline:100,win:true},'win'],
 ['direct no win',{deadline:100,win:false},'no_direct_win_found'],
 ['expires after preflight',{deadline:2,win:true},'unknown'],
 ['expires after terminal',{deadline:3,win:true},'unknown'],
 ['allocation walk expires',{deadline:10,phantom:true,win:true},'unknown'],
 ['bounded allocation win',{deadline:50000,phantom:true,win:true},'win'],
 ['allocation proof limit',{deadline:50000,phantom:true,win:false,limit:2},'unknown']
]){
 const actual=run(config);assert.equal(actual.outcome,want,label);
 if(label==='allocation walk expires')assert.equal(actual.pre,0);
 rows.push({label,...actual});
}
const strat=new Function(ssrc+'\nreturn choosePublicNextTurnSafety;')();
for(const stage of ['terminal','reply','transition','options']){
 let stopped=false,calls=[];const normal={type:'end_turn'},prep={type:'play_item'};
 const input={observation:{referenceEffectValidation:true,turnPlayer:'ai',players:[{id:'ai'},{id:'you',active:{},prizes:2}]},legalActions:[normal,prep]};
 const runtime={previewAITerminal(){calls.push('terminal');if(stage==='terminal')stopped=true;return {reply:{}}},previewAIReplyThreat(){calls.push('reply');if(stage==='reply')stopped=true;return 'win'},previewAITransition(){calls.push('transition');if(stage==='transition')stopped=true;return {}},previewAIOptions(){calls.push('options');if(stage==='options')stopped=true;return {moves:[]}}};
 assert.equal(strat(input,normal,runtime,()=>stopped),normal);assert.equal(calls.at(-1),stage);rows.push({label:'strategy deadline after '+stage,calls});
}
console.log(JSON.stringify(rows));
