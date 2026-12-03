'use strict';
// 50691: exact official wording, no changes to previously compiled plans.
// Counter movement is intentionally not healing; only the shared heal gateway changes.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const mechanic='PASSIVE_OPPONENT_ACTIVE_HEAL_LOCK';
const text='このポケモンがいるかぎり、相手のバトルポケモンのHPは、回復しない。';
function once(s,a,b){assert.equal(s.split(a).length,2,'HEAL_LOCK_ANCHOR:'+a.slice(0,80));return s.replace(a,b);}
function plans(s){
 const anchor=" const generic=text.normalize('NFKC');";
 return once(s,anchor,anchor+"\n if(kind==='ABILITY'&&generic==="+JSON.stringify(text)+")return {mechanic:'"+mechanic+"',commands:['ADD_STATE'],sharedWording:true};");
}
function runtime(s){
 s=once(s,"const passive=new Set([","const passive=new Set(['"+mechanic+"',");
 const before="function heal(g,actor,mon,requested){assert(mon&&find(g,id(mon))?.player.id===actor&&Number.isSafeInteger(requested)&&requested>0,'INVALID_HEAL_TARGET');const amount=";
 const after="function heal(g,actor,mon,requested){assert(mon&&find(g,id(mon))?.player.id===actor&&Number.isSafeInteger(requested)&&requested>0,'INVALID_HEAL_TARGET');if(player(g,actor).active===mon&&field(opponent(g,actor)).some(holder=>enabledAbilities(g,holder).some(a=>a.plan.mechanic==='"+mechanic+"'))){event(g,actor,'HEAL',{targetInstanceId:id(mon),amount:0,prevented:true,mechanic:'"+mechanic+"'});return 0;}const amount=";
 // Resolve owner from the existing find gateway, avoiding an unverified player helper.
 return once(s,before,after.replace('player(g,actor).active','find(g,id(mon)).player.active'));
}
module.exports={plans,runtime,mechanic,text};
if(require.main===module){
 const p='engine/reference-effect-plans.cjs',r='engine/pokeca_reference_effect_runtime.cjs';
 const checkpoint=JSON.parse(fs.readFileSync('data/official-effect-intake/checkpoint.json','utf8'));
 const source=checkpoint.records.filter(c=>String(c.officialCardId)==='50691');
 assert.equal(source.length,1);assert.equal(source[0].abilities[0].text,text);
 const next=plans(fs.readFileSync(p,'utf8')),engine=runtime(fs.readFileSync(r,'utf8'));
 new vm.Script(next,{filename:p});new vm.Script(engine,{filename:r});
 fs.writeFileSync(p,next);fs.writeFileSync(r,engine);
 console.log('HEAL_LOCK_RUNTIME_CANDIDATE_INSTALLED');
}
