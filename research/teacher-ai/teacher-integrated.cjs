'use strict';
// Offline research only. The adapter must implement canonical legal transitions
// and chance outcomes. No live policy, repository, workflow or deployment writes.
const assert=require('node:assert/strict');
const {searchTeacher}=require('./teacher-search.cjs');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const {profileTeacherDeck,planDevelopment}=require('./teacher-deck-profile.cjs');
const {inspectTeacherSupport}=require('./teacher-support-roles.cjs');
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
function createTeacherResearch({teacherId,decks,adapter,resolveRecord}){
 assert(typeof teacherId==='string'&&teacherId,'teacher ID required');
 for(const k of ['terminal','actor','actions','outcomes'])assert(typeof adapter?.[k]==='function','adapter missing '+k);
 assert(typeof resolveRecord==='function','record resolver required');
 assert(Array.isArray(decks)&&decks.length===2&&new Set(decks.map(d=>d.id)).size===2&&decks.some(d=>d.id===teacherId),'two deck compositions required');
 const profiles=new Map(decks.map(d=>[d.id,profileTeacherDeck(d.entries)]));
 // The development term credits a structural route supported by the full
 // deck composition, remaining live field and hand. It is NOT a legality proof.
 function development(p){
  const rows=planDevelopment(p,profiles.get(p.id));
  const vals=rows.map((r,i)=>{
   const mon=[p.active,...p.bench].filter(Boolean)[i];
   if(!mon||mon.damage>=mon.hp||r.currentAttacks===null||r.unknownCurrentAttacks)return 0;
   return Math.max(0,...r.routes.filter(x=>x.remainingEvolutionStages>0&&x.visibleStages===x.remainingEvolutionStages).map(x=>Math.min(1,x.printedDamage/300)/(1+x.remainingEvolutionStages)));
  }).sort((a,b)=>b-a);
  return Math.min(1,(vals[0]||0)+.25*(vals[1]||0));
 }
 function diagnostics(s){
  assert(s?.players?.length===2&&s.players.every(p=>profiles.has(p.id))&&new Set(s.players.map(p=>p.id)).size===2,'snapshot deck identity mismatch');
  const board=evaluateTeacherBoard(s,teacherId);
  const own=s.players.find(p=>p.id===teacherId),opp=s.players.find(p=>p.id!==teacherId);
  // Unsupported attack readiness is omitted symmetrically. Support-role command
  // presence is diagnostic only: it does not prove the ability is usable.
  const routeTerm=board.readinessComplete?.06*(development(own)-development(opp)):0;
  return {value:clamp(board.value+routeTerm,-.95,.95),routeTerm,board,
   support:[own,opp].map(p=>inspectTeacherSupport(s,p.id,resolveRecord))};
 }
 function evaluate(s){
  // At pending decisions, avoid guessing value. This is a neutral heuristic,
  // never a terminal result or a verified training label.
  if(s.pendingPrizeSelection||s.pendingReferenceChoice)return 0;
  return diagnostics(s).value;
 }
 const wrapped={terminal:s=>adapter.terminal(s),actor:s=>{const a=adapter.actor(s);assert(profiles.has(a),'unknown actor');return a===teacherId?'teacher':'opponent';},actions:s=>adapter.actions(s),outcomes:(s,a)=>adapter.outcomes(s,a),evaluate};
 function analyze(root,options){
  const result=searchTeacher(wrapped,root,options);
  // Keep only action indexes and bounded scores. Full-information diagnostics
  // are research-only and must never be passed to the public player policy.
  return {...result,scope:'offline_teacher_experiment',engineVerified:false,annotationApproved:false,adoptionApproved:false};
 }
 return {analyze,diagnostics};
}
module.exports={createTeacherResearch};
