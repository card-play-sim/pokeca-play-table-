'use strict';
// Isolated actual source functions, mocked canonical dependencies; not integration evidence.
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const extract=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
const fsrc=extract('function previewAIReplyThreatWithAbilities(','function previewAITerminal(');
const clone=x=>JSON.parse(JSON.stringify(x)),player=(g,a)=>g.players.find(p=>p.id===a),opponent=(g,a)=>g.players.find(p=>p.id!==a),field=p=>[p.active,...p.bench].filter(Boolean),id=c=>c?.id||c?.cardId;
const plan={mechanic:'MASS_PLACE_COUNTERS',selfKnockout:true,commands:['ADD_STATE','PLACE_DAMAGE_COUNTERS'],target:'choice'};
function run(opts={}){
 const g={referenceEffectValidation:true,turnPlayer:'ai',status:'active',players:[{id:'ai',active:{id:'a'},bench:[{id:'bomb'}],handCount:2},{id:'you',active:{id:'b'},bench:[{id:'c'}],handCount:2}]};
 if(opts.private)g.players[1].hand=[{id:'secret'}];
 const initial=JSON.stringify(g),calls=[];let stopped=false;
 const direct=(s,a,{budget})=>{calls.push(s===g?'direct':'follow');if(opts.exhaust)budget.remaining=0;if(s===g)return opts.direct||'no_direct_win_found';return opts.follow||'win'};
 const abilities=(s,c)=>c.id==='bomb'?[{effectId:'bomb-effect',plan:{...plan,...opts.plan}}]:[];
 const req=(s,a,c,e)=>[{key:'target',kind:'CARD',min:1,max:1,candidates:opts.target?[{id:'secret'}]:[s.players[1].active]}];
 const pre=(s,a,act)=>{calls.push('preflight');assert.deepEqual(act.selections,{target:['b']});if(opts.stop==='preflight')stopped=true;return {handled:true,errors:opts.illegal?['blocked']:[]}};
 const terminal=(s,a,act,o)=>{calls.push('terminal');assert.equal(o.includeContinuation,true);if(opts.stop==='terminal')stopped=true;if(opts.outcome)return {outcome:opts.outcome};if(opts.noProjection)return {};return {continuation:{projected:true}}};
 const f=new Function('previewAIReplyThreat','copy','player','opponent','field','enabledAbilities','requests','id','preflight','previewAITerminal',fsrc+'\nreturn previewAIReplyThreatWithAbilities;')(direct,clone,player,opponent,field,abilities,req,id,pre,terminal);
 const outcome=f(g,'ai',{expired:()=>stopped,limit:24});assert.equal(JSON.stringify(g),initial);
 return {outcome,calls};
}
const rows=[];
for(const [label,opts,expected,calls] of [
 ['direct win preserved',{direct:'win'},'win','direct'],
 ['ability then attack',{},'win','direct,preflight,terminal,follow'],
 ['ability itself wins',{outcome:'win'},'win','direct,preflight,terminal'],
 ['self KO loses',{outcome:'loss'},'no_direct_win_found','direct,preflight,terminal'],
 ['simultaneous draw',{outcome:'draw'},'no_direct_win_found','direct,preflight,terminal'],
 ['illegal ability',{illegal:true},'no_direct_win_found','direct,preflight'],
 ['unknown followup',{noProjection:true},'unknown','direct,preflight,terminal'],
 ['nonwinning followup',{follow:'no_direct_win_found'},'unknown','direct,preflight,terminal,follow'],
 ['private input refused',{private:true},'unknown','direct'],
 ['nonpublic target refused',{target:true},'unknown','direct'],
 ['nonmatching effect excluded',{plan:{selfKnockout:false}},'no_direct_win_found','direct'],
 ['budget exhausted',{exhaust:true},'unknown','direct'],
 ['deadline after preflight',{stop:'preflight'},'unknown','direct,preflight'],
 ['deadline after ability',{stop:'terminal'},'unknown','direct,preflight,terminal']
]){const a=run(opts);assert.equal(a.outcome,expected,label);assert.equal(a.calls.join(','),calls,label);rows.push({label,...a});}
console.log(JSON.stringify(rows));
