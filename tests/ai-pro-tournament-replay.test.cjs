'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {evaluateTeacherBoard}=require('../research/teacher-ai/teacher-board-value.cjs');
const {observation,legalActions,oldAction}=require('./fixtures/ai-pro-tournament-opening-attachment.json');
const context={window:{},performance,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),context);
const E=context.window.Pokeca;
const input={observation,legalActions};
const choose=options=>E.chooseTeacherProCandidate(options,{
 expired:()=>false,evaluate:(state,actor)=>evaluateTeacherBoard(state,actor).value,onProgress:()=>{}
});
assert.equal(E.chooseStrategicCandidate(input,true).type,oldAction.type);
const ability=legalActions.find(a=>a.type==='use_ability');
assert.equal(choose(input),ability,'take the free information action before committing the attachment');
assert.notEqual(choose({...input,legalActions:legalActions.filter(a=>a!==ability)}),ability);
const [useful,unproductive]=require('./fixtures/ai-pro-tournament-search-bench.json');
assert.deepEqual(choose(useful),useful.oldAction,'keep a usable bench search in an earlier position');
// The standard AI now also weighs benching instead of defaulting to it:
// with two cards left in deck and a copy already benched, the entry search
// no longer repays exposing another two-prize Pokemon.
assert.notDeepEqual(E.chooseStrategicCandidate(unproductive,true),unproductive.oldAction,'standard AI also saves the slot on the logged deck-out position');
assert.notEqual(choose(unproductive),unproductive.legalActions[0],'save the slot on the logged deck-out position');
