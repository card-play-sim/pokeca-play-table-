'use strict';
// Isolated source-function tests. Canonical engine and both AI entry paths
// still require separate integration verification.
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const start=src.indexOf('function previewAICombinedReplyThreat('),end=src.indexOf('// Conditional public gust:',start);
assert(start>=0&&end>start);
const copy=x=>JSON.parse(JSON.stringify(x)),field=p=>[p.active,...p.bench].filter(Boolean),player=(g,id)=>g.players.find(p=>p.id===id),opponent=(g,id)=>g.players.find(p=>p.id!==id),id=c=>c.id;
function fixture(n=2){
 return {referenceEffectValidation:true,status:'active',turnPlayer:'r',players:[
 {id:'r',handCount:0,active:{id:'a',hp:200,damage:60},bench:Array.from({length:n},(_,i)=>({id:'m'+i,hp:100,damage:0,ability:true}))},
 {id:'ai',handCount:0,active:{id:'b',hp:200,damage:0},bench:[{id:'t',hp:60,damage:0}]}]};
}
function run(g,{checkup=false,expired=()=>false,limit=32,maxDepth=3,blocked=false}={}){
 const ability={effectId:'move',plan:{mechanic:'ADRENA_BRAIN',commands:['MOVE_DAMAGE_COUNTERS']}};
 const enabledAbilities=(g,c)=>c.ability&&!c.used?[ability]:c.checkup?[{plan:{mechanic:'PASSIVE_CHECKUP_COUNTERS'}}]:[];
 const preflight=(g,actor,a)=>({handled:true,errors:blocked?['blocked']:[]});
 const previewAITerminal=(g,actor,a)=>{
  if(a.type==='end_turn')return checkup?{outcome:'win'}:{reply:{}};
  const next=copy(g),own=player(next,actor),other=opponent(next,actor);
  const holder=field(own).find(c=>c.id===a.sourceInstanceId),source=field(own).find(c=>c.id===a.selections.source[0]),target=field(other).find(c=>c.id===a.selections.target[0]);
  holder.used=true;source.damage-=a.selections.count*10;target.damage+=a.selections.count*10;
  if(target.damage>=target.hp)return {outcome:'win'};
  own.hand=[];return {continuation:next};
 };
 const fn=new Function('previewAIReplyThreatWithAbilities','previewAIReplyThreat','copy','player','opponent','field','id','enabledAbilities','used','preflight','previewAITerminal',src.slice(start,end)+'\nreturn previewAICombinedReplyThreat;')(()=> 'no_direct_win_found',()=> 'no_direct_win_found',copy,player,opponent,field,id,enabledAbilities,(_p,c)=>!!c.used,preflight,previewAITerminal);
 return fn(g,'r',{expired,limit,maxDepth});
}
const g=fixture(),before=JSON.stringify(g);
assert.equal(run(g),'win','two independent counter transfers');
assert.equal(JSON.stringify(g),before,'input preserved');
assert.equal(run(fixture(1)),'no_direct_win_found','one holder cannot use twice');
assert.equal(run(g,{blocked:true}),'no_direct_win_found','illegal ability rejected');
assert.equal(run(g,{maxDepth:0}),'unknown','depth exhaustion not safe');
assert.equal(run(g,{expired:()=>true}),'unknown','deadline not safe');
const check=fixture(0);check.players[0].active.checkup=true;
assert.equal(run(check,{checkup:true}),'win','checkup-only terminal');
assert.equal(run({...g,referenceRngState:123}),'unknown','private state rejected');
console.log('END-MXO7-001 isolated counter/checkup assertions PASS');
