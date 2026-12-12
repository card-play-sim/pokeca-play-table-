'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {fitContextGate}=require('./learning-context-gate.cjs');
const {fitPriorityRules}=require(path.resolve(process.env.WORK_CHECKPOINT,'research/teacher-ai/command10-learn-priority.cjs'));
const receipt=pairs=>({trainingSource:'development only',pairs});
const ctx=(route='protect_primary')=>({verified:true,phase:'development',goal:'sustain_attack',route,retaliation:'visible',certainty:'exact'});
const side=(type,outcome,extra={})=>({action:{type},features:{counter:1,continuation:1,survival:1,resources:1,immediate:1},completed:true,outcome,safety:{verified:true,immediateLoss:false,missedExactWin:false,concededPrizes:0},...extra});
const pair=(seed,route='protect_primary',source='terminal',a='retreat',b='attack_turn')=>({seed,context:ctx(route),original:side(a,0),alternate:side(b,1),label:{target:1,source},baseline:{ourRemaining:4,theirRemaining:4,attack:20,bench:1,hp:30},revised:{ourRemaining:3,theirRemaining:4,attack:30,bench:1,hp:40}});
test('existing type-level fitter merges three unrelated contexts; gate does not',()=>{
 const rows=[pair(1,'preserve_energy'),pair(2,'finish_game'),pair(3,'protect_primary')];
 assert.equal(fitPriorityRules(receipt(rows)).rules.length,1);
 assert.equal(fitContextGate(receipt(rows)).rules.length,0);
});
test('existing fitter counts duplicate rows as additional margin; gate uses unique seeds',()=>{
 const rows=[...Array(10).fill(pair(1)),pair(2),pair(3),pair(4,'protect_primary','terminal','attack_turn','retreat'),pair(5,'protect_primary','terminal','attack_turn','retreat')];
 assert.equal(fitPriorityRules(receipt(rows)).rules.length,1);
 const result=fitContextGate(receipt(rows));assert.equal(result.rules.length,0);
 assert(result.rejected.some(r=>r.supportingSeeds===3&&r.opposingSeeds===2));
});
test('intermediate improvement alone does not approve rule',()=>{
 const rows=[1,2,3].map(n=>pair(n,'protect_primary','intermediate'));
 assert.equal(fitPriorityRules(receipt(rows)).rules.length,1);
 assert.equal(fitContextGate(receipt(rows)).rules.length,0);
});
test('contradictory safety result vetoes otherwise supported priority',()=>{
 const rows=[1,2,3].map(n=>pair(n));
 const harm=pair(4,'protect_primary','intermediate');
 harm.alternate.safety.concededPrizes=1;rows.push(harm);
 const result=fitContextGate(receipt(rows));assert.equal(result.rules.length,0);
 assert.equal(result.counts.harm,1);assert(result.rejected.some(r=>r.safetyVeto));
});
test('missing semantic context and unknown safety are not silently learned',()=>{
 const a=pair(1);delete a.context;
 const b=pair(2);delete b.alternate.safety;
 const r=fitContextGate(receipt([a,b]));
 assert.equal(r.rules.length,0);assert.equal(r.counts.unknownContext,1);assert.equal(r.counts.unknownSafetyOrOutcome,1);
});
test('consistent terminal evidence produces only a non-adopted research candidate',()=>{
 const rows=[1,2,3].map(n=>pair(n));
 const result=fitContextGate(receipt(rows));assert.equal(result.rules.length,1);
 assert.equal(result.rules[0].supportingSeeds,3);assert.equal(result.adoptionApproved,false);
 assert.equal(result.rules[0].adoptionApproved,false);
});
test('holdout must not be used in training',()=>{
 assert.throws(()=>fitContextGate({trainingSource:'holdout',pairs:[]}));
});
