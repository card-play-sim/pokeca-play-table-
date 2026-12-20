'use strict';
const assert=require('node:assert/strict');
const {strategicRoutePlan,avoidRedundantControlAttachment,strategyFor,knownEvolutionAttachmentGain,preserveItemLockAttack,strategicDecisionSummary,bestReplyHit}=require('../engine/pokeca_ai_strategy.cjs');
const e=t=>({kind:'energy',energyType:t});
const card=(name,damage,cost,energyCards=[],mechanic='VANILLA_DAMAGE')=>({id:name,name,species:name,kind:'pokemon',basic:true,hp:250,damage:0,energyCards,attacks:[{damage,cost,plan:{mechanic}}]});
const lock=card('lock',10,[],[],'ITEM_LOCK');
const weak={...card('stage1',40,['超'],[e('超')]),basic:false,evolvesFrom:'basic',abilities:[{plan:{mechanic:'RECON'}}]};
const main={...card('stage2',200,['超','炎'],[e('超'),e('炎')]),basic:false,evolvesFrom:'stage1'};
const profile={size:60,energy:{超:4,炎:4},evolutionLines:{basic:4,stage1:3},evolutions:7,basics:12,fastBasics:0,attackRoutes:[{name:'stage1',from:'basic',attacks:[]},{name:'stage2',from:'stage1',attacks:main.attacks}]};
const own={id:'a',active:lock,bench:[weak],prizes:6,hand:[],discard:[],strategyDeckProfile:profile};
const enemy={id:'b',active:card('enemy',100,['悪']),bench:[],hand:[],discard:[],prizes:6};
const state=(p=own,q=enemy,turnNumber=2)=>({status:'active',turnPlayer:'a',turnNumber,referenceEffectValidation:true,players:[p,q]});
const runtime={energyUnits:c=>c.energyCards.map(e=>[e.energyType]),record:c=>c};
const objective=(p,q,t)=>strategyFor(state(p,q,t),p,q,runtime).objective;
let checks=0;
const start=objective(own,enemy,2);assert(start.priorities.setup>start.priorities.exchange);checks++;
for(const t of [1,2,7,12,40]){assert.deepEqual(objective(own,enemy,t),start);checks++;}
const ready={...own,bench:[main,weak]};
const attack=objective(ready,enemy,2);
assert(attack.priorities.exchange>start.priorities.exchange);checks++;
assert.deepEqual(objective(own,enemy,40),start);checks++;
const late=objective({...own,prizes:1},{...enemy,prizes:1},20);
assert(late.priorities.finish>start.priorities.finish);checks++;
for(const obj of [start,attack,late]){assert(Object.values(obj.priorities).every(v=>v>0));assert(Math.abs(Object.values(obj.priorities).reduce((a,b)=>a+b,0)-1)<1e-10);checks+=2;}
assert.equal(start.drawEngines,1);checks++;
const basic={...weak,name:'basic',species:'basic',energyCards:[]};
const power=c=>Math.max(0,...c.attacks.map(a=>a.cost.every(t=>c.energyCards.some(e=>e.energyType===t))?a.damage:a.damage*c.energyCards.filter(e=>a.cost.includes(e.energyType)).length/a.cost.length/2));
assert(knownEvolutionAttachmentGain(own,basic,e('炎'),power,profile)>0);checks++;
const attackLock={type:'attack_turn',attackIndex:0},retreat={type:'retreat',energyIds:[],benchInstanceId:'stage1'},move={type:'attack_turn',attackIndex:0};
const input={observation:state(),legalActions:[retreat,attackLock]};
let nextDamage=40,nextOutcome='continue',taken=0,requests=[];
const stub={...runtime,previewAITransition:()=>state({...own,active:weak}),pokemonActions:()=>[{kind:'attack',action:move,requests}],preflight:()=>({errors:[]}),previewAIAttack:g=>({exact:true,damage:g===input.observation?10:nextDamage}),previewAITerminal:(g,a,o)=>g===input.observation?{outcome:'continue',taken:0,reply:{turnNumber:3,referenceItemLock:[{playerId:'b',turnNumber:3}]}}:{outcome:nextOutcome,taken},previewAIReplyThreat:()=> 'no_direct_win_found'};
const choose=()=>preserveItemLockAttack(input,retreat,stub,()=>false);
assert.equal(choose(),attackLock);checks++;
nextDamage=200;assert.equal(choose(),retreat);checks++;
nextDamage=40;taken=1;assert.equal(choose(),retreat);checks++;
taken=0;nextOutcome='win';assert.equal(choose(),retreat);checks++;
// A selection attack is compared by its printed damage like any other:
// a weak one does not repay losing the lock, a ready main attack does.
nextOutcome='continue';requests=[{key:'unknown'}];assert.equal(choose(),attackLock);checks++;
const strongStub={...stub,previewAITransition:()=>state({...own,active:main}),previewAIAttack:g=>g===input.observation?{exact:true,damage:10}:{exact:false,damage:0}};
assert.equal(preserveItemLockAttack(input,retreat,strongStub,()=>false),retreat);checks++;
requests=[];
assert.equal(strategicDecisionSummary(input,attackLock,runtime).reason,'maintain_item_lock');checks++;
assert.equal(strategicDecisionSummary({...input,observation:state(own,{...enemy,hand:[weak]})},attackLock,runtime),null);checks++;
// Concrete development routes survive attacks and turn changes; a KO
// removes the committed instance, and the reserve becomes the next route.
const routes=strategicRoutePlan(own,profile,runtime);
assert.equal(routes.primary.destination,'stage2');checks++;
assert.equal(routes.primary.targetId,'stage1');checks++;
assert.equal(routes.primary.missingEnergy,1);checks++;
assert.equal(routes.primary.knownStages,false);checks++;
assert.equal(strategicRoutePlan(own,profile,runtime,{destination:'stage2'}).continuity,'maintained');checks++;
assert.equal(strategicRoutePlan(own,profile,runtime,{destination:'removed-route'}).continuity,'changed');checks++;
assert.equal(strategicRoutePlan({...own,bench:[]},profile,runtime,{destination:'stage2'}).continuity,'unavailable');checks++;
assert.deepEqual(routes.draw,['stage1']);checks++;
const held={...own,hand:[main]};
assert.equal(strategicRoutePlan(held,profile,runtime).primary.knownStages,true);checks++;
const readyRoute=strategicRoutePlan(ready,profile,runtime);
assert.equal(readyRoute.primary.targetId,'stage2');checks++;
assert.equal(readyRoute.backup.targetId,'stage1');checks++;
assert.equal(strategicRoutePlan({...ready,bench:[{...main,damage:main.hp},weak]},profile,runtime).primary.targetId,'stage1');checks++;
assert.equal(strategicDecisionSummary(input,attackLock,runtime).plan.primary.destination,'stage2');checks++;
const attach={type:'attach_energy',target:'active',cardIndex:0};
const conserving={...own,active:{...lock,facts:{retreatCost:0}},hand:[e('超')]};
const cp={observation:state(conserving),legalActions:[attach,attackLock]};
const guardRuntime={...runtime,previewAITerminal:()=>({reply:{turnNumber:3,referenceItemLock:[{playerId:'b',turnNumber:3}]}}),previewAIReplyThreat:()=> 'no_direct_win_found'};
const conserve=(p=cp,r=guardRuntime,expired=()=>false)=>avoidRedundantControlAttachment(p,attach,r,expired);
assert.equal(conserve(),attackLock);checks++;
assert.equal(conserve({...cp,observation:state({...conserving,active:{...conserving.active,facts:{retreatCost:1}}})}),attach);checks++;
assert.equal(conserve({...cp,observation:state({...conserving,strategyDeckProfile:{...profile,evolutionLines:{lock:1}}})}),attach);checks++;
assert.equal(conserve({...cp,observation:state({...conserving,hand:[{...e('超'),isSpecial:true}]})}),attach);checks++;
assert.equal(conserve({...cp,observation:state({...conserving,hand:[e('超'),{kind:'trainer',mainPlan:{commands:['MOVE_ENERGY']}}]})}),attach);checks++;
assert.equal(conserve(cp,{...guardRuntime,previewAIReplyThreat:()=> 'unknown'}),attach);checks++;
assert.equal(conserve(cp,guardRuntime,()=>true),attach);checks++;
// Reply evaluation must not crash when the runtime lacks preview helpers;
// it falls back to a safe zero estimate.
assert.deepEqual(bestReplyHit(state(),'b',lock,runtime),{damage:0,exact:true});checks++;
console.log('Shared strategy objective tests passed:',checks,'assertions');
