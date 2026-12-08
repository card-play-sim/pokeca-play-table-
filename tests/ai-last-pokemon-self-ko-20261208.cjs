'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../engine/pokeca_ai_port.cjs'),'utf8');
const mod={exports:{}};
vm.runInNewContext(source,{module:mod,exports:mod.exports,require:name=>{
 if(name==='./pokeca_mobile_adapter')return {};
 throw Error('Unexpected dependency '+name);
}});
const filter=mod.exports.avoidLastPokemonSelfKO;
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const bombRecords=records.filter(r=>r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout===true));
assert(bombRecords.some(r=>r.name==='サマヨール'));
assert(bombRecords.some(r=>r.name==='ヨノワール'));
const record=c=>records.find(r=>String(r.officialCardId)===String(c?.referenceOfficialCardId));
const runtime={record};
const end={type:'end_turn'},other={type:'bench_basic',cardId:'new-basic'};
for(const print of bombRecords){
 const ability=print.abilities.find(a=>a.name==='カースドボム');
 const active={id:'root',referenceOfficialCardId:print.officialCardId,hp:90,damage:0};
 const target={id:'enemy',hp:200,damage:0};
 const bench={id:'reserve',hp:70,damage:0};
 const bomb={type:'use_ability',sourceInstanceId:'root',abilityId:ability.effectId,selections:{target:['enemy']}};
 const make=(a=active,b=[])=>({referenceEffectValidation:true,turnPlayer:'ai',players:[{id:'ai',active:a,bench:b},{id:'you',active:target,bench:[]}]});
 const run=(g,actions=[bomb,end,other])=>Array.from(filter(g,'ai',actions,runtime));
 const single=make(),pristine=JSON.stringify(single);
 assert.deepEqual(run(single),[end,other],'last Pokemon cannot self-KO');
 assert.equal(JSON.stringify(single),pristine);
 assert.deepEqual(run(make(active,[bench])),[bomb,end,other],'retain legal sacrifice with healthy reserve');
 assert.deepEqual(run(make(active,[{...bench,damage:70}])),[end,other],'already knocked out reserve does not count');
 assert.deepEqual(run(make(bench,[active])),[bomb,end,other],'bench bomb leaves active');
 assert.deepEqual(run({...single,pendingPrizeSelection:{playerId:'ai'}}),[bomb,end,other]);
 assert.deepEqual(run({...single,turnPlayer:'you'}),[bomb,end,other]);
 assert.deepEqual(run(single,[{...bomb,abilityId:'different'},end]),[{...bomb,abilityId:'different'},end],'do not suppress unrelated abilities');
 assert.deepEqual(run(single,[end]),[end]);
}
console.log('LAST_POKEMON_SELF_KO_GUARD_PASS '+bombRecords.length+' official bomb prints');
