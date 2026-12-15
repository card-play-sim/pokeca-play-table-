'use strict';
// Isolated source functions, mocked canonical dependencies.
const fs=require('node:fs'),assert=require('node:assert/strict');
const rt=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'),st=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const extract=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const copy=x=>JSON.parse(JSON.stringify(x)),id=x=>x?.id,player=(g,a)=>g.players.find(p=>p.id===a),opponent=(g,a)=>g.players.find(p=>p.id!==a),field=p=>[p.active,...p.bench].filter(Boolean);
function risk(opts={}){
 const g={referenceEffectValidation:true,status:'active',phase:'main',turnPlayer:'ai',turnNumber:8,history:[],players:[{id:'ai',active:{id:'a'},bench:[],handCount:opts.empty?0:2,turnLimits:{supporterUsed:!!opts.used}},{id:'you',active:{id:'b'},bench:[{id:'c'}]}]};
 if(opts.private)g.players[0].hand=[{id:'secret'}];if(opts.lock)g.referenceSupporterLock=[{playerId:'ai',turnNumber:8}];
 if(opts.noBench)g.players[1].bench=[];
 const before=JSON.stringify(g);let stopped=false,calls=0;
 const f=new Function('player','opponent','trainerCoinActive','trainerEffectBlocked','copy','chooseBenchSwitch','id','field','enabledAbilities','privateAIPreviewCommands','previewAIReplyThreat',extract(rt,'function previewAIConditionalGustThreat(','function previewAITerminal(')+'\nreturn previewAIConditionalGustThreat;')(
 player,opponent,()=>!!opts.coin,()=>!!opts.immune,copy,(s,a,p,t)=>{const i=p.bench.findIndex(x=>x.id===t);[p.active,p.bench[i]]=[p.bench[i],p.active];},id,field,()=>[],new Set(),(s,a)=>{calls++;assert.equal(player(s,a).handCount,1);assert.equal(player(s,a).turnLimits.supporterUsed,true);assert.equal(opponent(s,a).active.id,'c');if(opts.deadline)stopped=true;return opts.reply||'win';});
 const outcome=f(g,'ai',{expired:()=>stopped,limit:opts.budget??24});assert.equal(JSON.stringify(g),before);return {outcome,calls};
}
const rows=[];
for(const [label,opts,expected,calls] of [
 ['conditional only',{},'conditional_win',1],['no hand',{empty:true},'not_applicable',0],
 ['supporter used',{used:true},'not_applicable',0],['supporter locked',{lock:true},'not_applicable',0],
 ['immune target',{immune:true},'no_gust_win_found',0],['coin gate',{coin:true},'unknown',0],
 ['no bench',{noBench:true},'not_applicable',0],['private state',{private:true},'unknown',0],
 ['attack not winning',{reply:'no_direct_win_found'},'no_gust_win_found',1],
 ['attack unresolved',{reply:'unknown'},'unknown',1],['budget exhausted',{budget:0},'unknown',0],
 ['deadline after attack',{deadline:true},'unknown',1]
]){const a=risk(opts);assert.equal(a.outcome,expected,label);assert.equal(a.calls,calls,label);rows.push({label,...a});}
const choose=new Function(extract(st,'function chooseConditionalGustAlternative(','function chooseTeacherProCandidate(')+'\nreturn chooseConditionalGustAlternative;')();
function select(opts={}){
 const normal={type:'attack_turn',attackIndex:0},alt={type:opts.pass?'end_turn':'attack_turn',attackIndex:1};
 const input={observation:{turnPlayer:'you',players:[{id:'you'},{id:'ai'}]},legalActions:[normal,alt]};
 let stopped=false;
 const runtime={previewAITerminal(g,actor,a){return a===normal?{taken:2,reply:{normal:true},outcome:opts.ownWin?'win':null}:{taken:opts.fewer?1:2,reply:{alt:true},outcome:opts.altWin?'win':null}},previewAIReplyThreat(){return opts.publicRisk?'win':'no_direct_win_found'},previewAIConditionalGustThreat(g){if(g.normal)return 'conditional_win';if(opts.deadline)stopped=true;return opts.unknown?'unknown':'no_gust_win_found'}};
 return choose(input,normal,runtime,()=>stopped,opts.baseline||'no_direct_win_found')===alt;
}
for(const [label,opts,want] of [
 ['equal prize attack avoids risk',{},true],['fewer prizes preserved',{fewer:true},false],
 ['never pass',{pass:true},false],['own win preserved',{ownWin:true},false],
 ['alternative immediate win',{altWin:true},true],['public threat not accepted',{publicRisk:true},false],
 ['unknown alternative not accepted',{unknown:true},false],['deadline fallback',{deadline:true},false],
 ['unknown baseline unchanged',{baseline:'unknown'},false]
]){assert.equal(select(opts),want,label);rows.push({label,changed:want});}
console.log(JSON.stringify(rows));
