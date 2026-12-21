'use strict';
// Prevent generated bundle fixes being erased by a future source rebuild.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const start=bundle.indexOf('"pokeca_reference_effect_runtime":function(require,module,exports){');
assert(start>=0,'reference runtime bundle module missing');
const end=bundle.indexOf('},"pokeca_reference_validation_adapter":function',start);
assert(end>start,'reference runtime module boundary missing');
const embedded=bundle.slice(start,end);
const contract=[
 "case 'HAND_LIMIT_DRAW_ATTACK':",
 "case 'HAND_LIMIT_DRAW_ABILITY':",
 "case 'COIN_FAILURE_DAMAGE':",
 "if(bench&&benchDamagePrevention(g,actor,mon))return 0;",
 "if(opponentBenchAttackProtected(g,actor,mon)||enabledAbilities(g,mon).some(a=>a.plan.mechanic==='BENCH_DAMAGE_PROTECTION'&&!a.plan.opponentAttackEffects))return 'BENCH_DAMAGE_PROTECTION';",
 "if(record(mon).facts.teraBenchProtection)return 'TERA_BENCH_PROTECTION';",
 "return Boolean(owner&&owner.id!==actor&&owner.bench.includes(mon)&&enabledAbilities(g,mon).some(a=>a.plan.mechanic==='BENCH_DAMAGE_PROTECTION'&&a.plan.opponentAttackEffects));",
 "if(attack&&(opponentBenchAttackProtected(g,actor,mon)||teamAttackProtected(g,actor,mon)))return true;",
 "if(m==='COLORLESS_MULTI_ENERGY')for(let i=0;i<r.mainPlan.units;i++)",
 "const passive=new Set([",
 "'SKYLINE','FAIRY_ZONE','BENCH_NON_RULE_PROTECTION','BENCH_DAMAGE_PROTECTION',",
 "'PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION'",

 "if(!record(mon).facts.rulePokemon&&field(other).some",
 "if(m==='SWITCH_SELF_ATTACK'||m==='ATTACK_MULTI_STATUS'&&effect.plan.switchSelf){",
 "const bench=p.bench.filter(c=>!effect.plan.type||effectiveTypes(g,c).includes(effect.plan.type));",
 "add('targetIds','POKEMON',bench.map(c=>({instanceId:id(c),name:c.name})),effect.plan.optional?0:Math.min(1,bench.length),Math.min(1,bench.length));",
 "if(['ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPLASH_DAMAGE'].includes(m))add('targetIds'",
 "if(m==='ATTACK_DAMAGE_MOVE_ENERGY'&&p.bench.length)",
 "if(m==='DECK_ENERGY_TO_GRASS_BENCH'){",
 "case 'SWITCH_SELF_ATTACK':",
 "case 'ACTIVE_AND_BENCH_DAMAGE':",
 "case 'ATTACK_SPLASH_DAMAGE':",
 "case 'DISCARD_TO_SEARCH_DISTINCT_CATEGORIES':",
 "case 'ATTACK_DAMAGE_MOVE_ENERGY':",
 "case 'DECK_ENERGY_TO_GRASS_BENCH':",
 "assert(x===undefined||Array.isArray(x),'INVALID_REFERENCE_SELECTION_TYPE:'+key);"
];
for(const token of contract){
 assert(source.includes(token),'canonical source lacks '+token);
 assert(embedded.includes(token),'generated bundle lacks '+token);
}
console.log('PASS canonical runtime and generated bundle share all new effect mechanics');
