'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
function patch(path,edits){let src=fs.readFileSync(path,'utf8');for(const [from,to] of edits){assert.equal(src.split(from).length,2,'ANCHOR:'+path+':'+from);src=src.replace(from,to);}new vm.Script(src);fs.writeFileSync(path,src);}
patch('engine/reference-effect-plans.cjs',[
[" if(kind==='ABILITY'&&generic==='このポケモンが、相手の「ポケモンex」からワザのダメージを受けてきぜつしても、相手はサイドをとれない。')",
" if(kind==='ABILITY'&&generic==='自分の手札が5枚なら、このポケモンがきぜつしても、相手はサイドをとれない。')\n  return {mechanic:'PASSIVE_ATTACK_PRIZE_REDUCTION',commands:['ADD_STATE'],self:true,denyAll:true,requiredHandCount:5,sharedWording:true};\n if(kind==='ABILITY'&&generic==='このポケモンが、相手の「ポケモンex」からワザのダメージを受けてきぜつしても、相手はサイドをとれない。')"]
]);
patch('engine/pokeca_reference_effect_runtime.cjs',[
["function activeKnockoutPrizeBonus(g,defender,recipient,knockedOut){",
"function handCountPrizeDenial(g,defender,mon){\n return enabledAbilities(g,mon).find(a=>a.plan.mechanic==='PASSIVE_ATTACK_PRIZE_REDUCTION'&&a.plan.denyAll&&Number.isInteger(a.plan.requiredHandCount)&&defender.hand.length===a.plan.requiredHandCount);\n}\nfunction activeKnockoutPrizeBonus(g,defender,recipient,knockedOut){\n const denial=handCountPrizeDenial(g,defender,knockedOut);\n if(denial){\n  const amount=knockedOut.prizeCount??1;\n  event(g,defender.id,'ADD_STATE',{mechanic:denial.plan.mechanic,targetInstanceId:id(knockedOut),sourceOfficialCardId:record(knockedOut).officialCardId,amount});\n  return -amount;\n }"],
[" if(!target||target.damage<target.hp)return;\n const trainerAmount=",
" if(!target||target.damage<target.hp||handCountPrizeDenial(g,opponent(g,actor),target))return;\n const trainerAmount="],
["if(plan.mechanic!=='PASSIVE_ATTACK_PRIZE_REDUCTION'||plan.self&&holder!==mon",
"if(plan.mechanic!=='PASSIVE_ATTACK_PRIZE_REDUCTION'||plan.requiredHandCount!==undefined||plan.self&&holder!==mon"]
]);
patch('scripts/lib/shared-effect-engine-worker.cjs',[
["  if(plan.denyAll){\n    const alt=reserve",
"  if(plan.denyAll&&plan.requiredHandCount===undefined){\n    const alt=reserve"],
["    for(const enabled of [true,false]){\n      const start=structuredClone(state),[side,opponent]=start.players;\n      if(plan.denyAll&&!enabled){",
"    for(const handCount of (plan.requiredHandCount===undefined?[null,null]:[plan.requiredHandCount,plan.requiredHandCount-1,plan.requiredHandCount+1]).entries()){\n      const enabled=plan.requiredHandCount===undefined?handCount[0]===0:handCount[1]===plan.requiredHandCount;\n      const start=structuredClone(state),[side,opponent]=start.players;\n      if(plan.requiredHandCount!==undefined){\n        const count=handCount[1];\n        if(side.hand.length>count)side.deck.push(...side.hand.splice(count));\n        else side.hand.push(...side.deck.splice(0,count-side.hand.length));\n        assert.equal(side.hand.length,count);\n      }\n      if(plan.denyAll&&plan.requiredHandCount===undefined&&!enabled){"]
]);
console.log('HAND_COUNT_PRIZE_DENIAL_CANDIDATE_INSTALLED');
