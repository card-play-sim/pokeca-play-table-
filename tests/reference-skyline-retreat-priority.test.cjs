'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const start=src.indexOf('function refresh(g){'),end=src.indexOf('\nfunction reduced(',start);
assert(start>=0&&end>start);
const field=p=>[p.active,...p.bench].filter(Boolean);
const record=c=>c?.rec;
const enabledAbilities=(g,c)=>(c.rec.abilities||[]).filter(()=>!c.suppressed);
const ctx={field,record,enabledAbilities,inPlay:g=>g.players.flatMap(p=>field(p).map(card=>({card}))),stadium:()=>null,
assert,maxHpBonus:()=>0,effectiveTypes:()=>['無色'],fossilInPlay:()=>false,energyUnits:()=>[],
conditionalRetreat:(g,p,c)=>c.retreatCost,opponentRetreatIncrease:(g,p)=>field(g.players.find(x=>x!==p)).flatMap(c=>enabledAbilities(g,c)).filter(a=>a.plan.mechanic==='PASSIVE_OPPONENT_RETREAT_INCREASE').reduce((n,a)=>n+a.plan.amount,0),
toolEnabled:()=>true,matchesNamedType:()=>true,typedEnergyEffects:()=>[],statusGuard:()=>false};
const refresh=vm.runInNewContext('('+src.slice(start,end)+')',ctx);
const aura=mechanic=>({plan:{mechanic,amount:1}});
const mon=(basic,abilities=[])=>({rec:{facts:{basic,hp:350,prizeCount:2,retreatCost:2},abilities},energyCards:[],tools:[]});
const active=mon(true),skyline=mon(true,[aura('SKYLINE')]),evolved=mon(false),op=mon(false,[aura('PASSIVE_OPPONENT_RETREAT_INCREASE')]);
const own={active,bench:[skyline,evolved]},other={active:op,bench:[]};
const g={referenceEffectValidation:true,players:[own,other],turnNumber:5};
refresh(g);assert.equal(active.retreatCost,0);assert.equal(skyline.retreatCost,0);assert.equal(evolved.retreatCost,2);assert.equal(op.retreatCost,2);
other.bench.push(mon(false,[aura('PASSIVE_OPPONENT_RETREAT_INCREASE')]));
op.tools.push({rec:{mainPlan:{mechanic:'TOOL_BOTH_ACTIVE_RETREAT_INCREASE',amount:1}}});
active.referenceNextCostIncrease={turn:5,amount:2};
g.stadium={rec:{mainPlan:{mechanic:'STADIUM_FILTERED_RETREAT',amount:-1}}};
refresh(g);assert.equal(active.retreatCost,0);assert.equal(skyline.retreatCost,0);assert.equal(130+50*active.retreatCost,130);
skyline.suppressed=true;refresh(g);assert.equal(active.retreatCost,8);
skyline.suppressed=false;refresh(g);assert.equal(active.retreatCost,0);
own.bench.splice(0,1);refresh(g);assert.equal(active.retreatCost,8);
own.bench.push(skyline);own.active=evolved;own.bench=[active,skyline];refresh(g);assert.equal(evolved.retreatCost,6);assert.equal(active.retreatCost,0);
own.active=skyline;own.bench=[active,evolved];refresh(g);assert.equal(skyline.retreatCost,0);
console.log('SKYLINE_RETREAT_PRIORITY: source refresh regression PASS');
