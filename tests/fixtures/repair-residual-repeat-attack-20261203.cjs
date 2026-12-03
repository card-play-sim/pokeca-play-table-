'use strict';
// Extend the existing repeat attack gateway without changing festival stadium behavior.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
function once(s,a,b){assert.equal(s.split(a).length,2,'REPEAT_ANCHOR:'+a.slice(0,100));return s.replace(a,b);}
const files=['engine/reference-effect-plans.cjs','engine/pokeca_reference_effect_runtime.cjs','scripts/lib/shared-effect-engine-worker.cjs','tests/test_control_013_browser.py'];
let [p,r,w,b]=files.map(f=>fs.readFileSync(f,'utf8'));
const anchor=" if(kind==='ABILITY'&&generic==='場に「お祭り会場」が出ているなら";
assert.equal(p.split(anchor).length,2);
p=p.replace(anchor," if(kind==='ABILITY'&&generic==='このポケモンは、ワザを2回連続で使える。(1回目のワザで相手のバトルポケモンがきぜつしたなら、次のバトルポケモンが出たあと、2回目のワザを使う。)')\n  return {mechanic:'PASSIVE_STADIUM_REPEAT_ATTACK',commands:['ADD_STATE'],unconditional:true,sharedWording:true};\n"+anchor);
r=once(r,"a.plan?.mechanic==='PASSIVE_STADIUM_REPEAT_ATTACK'&&record(g.stadium)?.name===a.plan.stadiumName","a.plan?.mechanic==='PASSIVE_STADIUM_REPEAT_ATTACK'&&(a.plan.unconditional===true||record(g.stadium)?.name===a.plan.stadiumName)");
const start="    const removeStadium=structuredClone(start);\n";
const end="    assert(!baseline.getSnapshot().referenceRepeatAttack);\n";
assert.equal(w.split(start).length,2);assert.equal(w.split(end).length,2);
w=w.replace(start,"    if(!e.plan.unconditional){\n"+start).replace(end,end+"    }else assert(!e.plan.stadiumName,'UNCONDITIONAL_REPEAT_STADIUM_DEPENDENCY');\n");
const after="    assert(!result.referenceRepeatAttack);\n    assert.equal(result.history.filter(h=>h.type==='attack'&&h.turnNumber===start.turnNumber&&h.details?.attackerInstanceId===owner.active.id).length,2);";
w=once(w,after,after+"\n    if(e.plan.unconditional){\n      assert(!t.port.canDispatch('you',second.action),'REPEAT_THIRD_ATTACK_LEGAL');\n      const frozen=JSON.stringify(result);assert(!t.port.dispatch('you',second.action).ok);assert.equal(JSON.stringify(t.port.getSnapshot()),frozen);\n    }");
const ko="    assert(ko.restoreSession(ko.getResumeSnapshot()).ok);\n    assert(ko.dispatch('you',{type:'end_turn'}).ok);\n    assert(!ko.getSnapshot().referenceRepeatAttack);";
w=once(w,ko,"    assert(ko.restoreSession(ko.getResumeSnapshot()).ok);\n    if(e.plan.unconditional){\n      const option=ko.getPokemonActions('you',koState.players[0].active.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action.attackIndex===firstAction.attackIndex);\n      assert(option,'NO_REPEAT_ATTACK_AFTER_PROMOTION');\n      assert(E.getLegalActions(koState,'you').actions.some(a=>a.type==='attack_turn'&&a.attackIndex===option.action.attackIndex));\n      assert(ko.dispatch('you',option.action).ok);\n      const done=ko.getSnapshot();assert(!done.referenceRepeatAttack);\n      assert.equal(done.history.filter(h=>h.type==='attack'&&h.turnNumber===firstKo.turnNumber&&h.details?.attackerInstanceId===owner.active.id).length,2);\n      assert.deepEqual(Array.from(S.identities(firstKo)),Array.from(S.identities(done)));\n      assert(!ko.canDispatch('you',option.action));assert(ko.restoreSession(ko.getResumeSnapshot()).ok);\n    }else{\n      assert(ko.dispatch('you',{type:'end_turn'}).ok);\n      assert(!ko.getSnapshot().referenceRepeatAttack);\n    }");
b=once(b,"      assert attack_print==r['officialCardId'] and before['stadium']['name']==f['e']['plan']['stadiumName']","      assert attack_print==r['officialCardId']\n      if not f['e']['plan'].get('unconditional'):assert before['stadium']['name']==f['e']['plan']['stadiumName']");
const browser="      if counter_attack:verify_repeat_counters(after['history'][second_start:],second['action'])";
b=once(b,browser,browser+"\n      if f['e']['plan'].get('unconditional'):\n       assert not await page.evaluate(\"a=>PokecaMobile.port.canDispatch('you',a)\",second['action'])");
[p,r,w].forEach(s=>new vm.Script(s));[p,r,w,b].forEach((s,i)=>fs.writeFileSync(files[i],s));console.log('UNCONDITIONAL_REPEAT_ATTACK_CANDIDATE_INSTALLED');
