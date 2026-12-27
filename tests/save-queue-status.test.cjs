'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/mobile.js','utf8'),start=source.indexOf('  function saveSession('),end=source.indexOf('  function downloadJSON(',start);
const idleStart=source.indexOf('  let idlePracticeSessionId=');
assert(idleStart>=0&&idleStart<start,'idle practice guard must precede saveSession');
const node={textContent:'',title:'',classList:{add(){},remove(){}}};
let counter=0;const pending=[],written=[];
let session='match-1',resumeSnapshot=null;
const context={persistenceReady:true,storageUnavailable:false,saveQueue:Promise.resolve(),saveSequence:0,$:()=>node,port:{getSessionId:()=>session,getResumeSnapshot:()=>resumeSnapshot?{...resumeSnapshot,sequence:++counter}:{sequence:++counter}},store:{save:snapshot=>new Promise((resolve,reject)=>pending.push({snapshot,resolve:()=>{written.push(snapshot.sequence);resolve();},reject}))}};
const helperStart=source.indexOf('  function proResumeSnapshot(){'),helperEnd=source.indexOf('  function validProConfig(',helperStart);
assert(helperStart>=0&&helperEnd>helperStart);
Object.assign(context,{teacherRuntime:null,learningRuntime:null,learningClient:null,onlineSession:null,standardReceiptSession:null,standardReceipts:[],isProMatch:()=>false,clone:x=>JSON.parse(JSON.stringify(x)),proConfig:{version:'teacher-pro-public-v2'},proReceipts:[]});
vm.createContext(context);vm.runInContext(source.slice(helperStart,helperEnd)+source.slice(idleStart,end),context);
const setIdlePracticeSessionId=value=>vm.runInContext(`idlePracticeSessionId=${JSON.stringify(value)}`,context);
const setEmptyBoard=value=>vm.runInContext(`emptyBoard=${JSON.stringify(value)}`,context);
(async()=>{
 // A live battle board is on screen: saves must go through the queue.
 setEmptyBoard(false);
 const first=context.saveSession(),last=context.saveSession();
 await new Promise(setImmediate);assert.equal(pending.length,1);assert.equal(pending[0].snapshot.uiAIStrategy,undefined);pending[0].resolve();await first;await new Promise(setImmediate);
 assert.equal(node.textContent,'保存中','earlier write must never signal that the latest AI state was saved');
 assert.equal(pending.length,2);pending[1].resolve();await last;assert.equal(node.textContent,'自動保存済');assert.deepEqual(written,[1,2]);
 const rejected=context.saveSession();rejected.catch(()=>{});const recovery=context.saveSession();await new Promise(setImmediate);
 pending[2].reject(Error('disk'));await assert.rejects(rejected,/disk/);await new Promise(setImmediate);
 assert.equal(node.textContent,'保存中');pending[3].resolve();await recovery;assert.equal(node.textContent,'自動保存済');assert.equal(context.storageUnavailable,false);
 const failure=context.saveSession();failure.catch(()=>{});await new Promise(setImmediate);pending[4].reject(Error('last disk failure'));await assert.rejects(failure,/last disk/);assert.equal(node.textContent,'端末保存不可・JSON書出し');assert.equal(context.storageUnavailable,true);
 context.standardReceiptSession=session;
 context.standardReceipts=[{schema:2,action:'bench_basic'}];
 context.isProMatch=()=>true;context.proReceipts=[{policy:'teacher-pro-public-v2',actionType:'end_turn'}];
 const pro=context.saveSession(true);await new Promise(setImmediate);
 assert.equal(pending[5].snapshot.uiAIStrategy,undefined);
 assert.equal(pending[5].snapshot.uiAIPro.version,context.proConfig.version);assert.equal(pending[5].snapshot.uiAIPro.receipts[0].actionType,'end_turn');pending[5].resolve();await pro;
 context.isProMatch=()=>false;resumeSnapshot={matchId:session};context.learningRuntime={checkpoint:id=>({engineVersion:'fixture',version:id})};context.learningClient={checkpoint:id=>({header:{matchId:id},steps:[]})};const standard=context.saveSession(true);await new Promise(setImmediate);assert.equal(pending[6].snapshot.uiAIPro,undefined);
 const saved=pending[6].snapshot.uiAIStrategy.receipts;
 assert.deepEqual(saved,context.standardReceipts);
 assert.equal(pending[6].snapshot.localLearning.pin.version,session);assert.equal(pending[6].snapshot.localLearning.record.header.matchId,session);
 context.learningRuntime=null;context.learningClient=null;resumeSnapshot=null;
 assert.notEqual(saved[0],context.standardReceipts[0]);
 pending[6].resolve();await standard;
 session='match-2';
 assert.equal(context.proResumeSnapshot().uiAIStrategy,undefined,'never carry receipts across sessions');
 // An untouched practice board is recreated identically at boot, so saving
 // it would only leave a stale resume save behind (e.g. resurrecting a
 // cleared battle). It must be skipped until the player acts on it.
 session='idle-1';setIdlePracticeSessionId('idle-1');
 resumeSnapshot={matchId:'idle-1',game:{mode:'practice'}};
 const beforeIdle=pending.length,sequenceBeforeIdle=context.saveSequence;
 const idleSave=context.saveSession();
 await new Promise(setImmediate);await new Promise(setImmediate);
 assert.equal(pending.length,beforeIdle,'idle practice board must not be persisted');
 await idleSave;
 assert.equal(context.saveSequence,sequenceBeforeIdle,'idle skip must not consume a save sequence');
 assert.equal(node.textContent,'自動保存済');
 // Validation practice boards are real work in progress: always save.
 resumeSnapshot={matchId:'idle-1',game:{mode:'practice',referenceEffectValidation:true}};
 const validation=context.saveSession();await new Promise(setImmediate);
 assert.equal(pending.length,beforeIdle+1,'validation practice board must be saved');
 pending.at(-1).resolve();await validation;
 // Once the player acts, the idle marker clears and saving resumes.
 setIdlePracticeSessionId(null);
 resumeSnapshot={matchId:'idle-1',game:{mode:'practice'}};
 const acted=context.saveSession();await new Promise(setImmediate);
 assert.equal(pending.length,beforeIdle+2,'acted practice board must be saved');
 pending.at(-1).resolve();await acted;
 // A different session is never the idle board, even in practice mode.
 setIdlePracticeSessionId('idle-1');
 resumeSnapshot={matchId:'other-1',game:{mode:'practice'}};
 const other=context.saveSession();await new Promise(setImmediate);
 assert.equal(pending.length,beforeIdle+3,'another session must be saved');
 pending.at(-1).resolve();await other;
 // Non-practice matches always save, idle marker or not.
 resumeSnapshot={matchId:'idle-1',game:{mode:'standard'}};
 const standardMatch=context.saveSession();await new Promise(setImmediate);
 assert.equal(pending.length,beforeIdle+4,'non-practice match must be saved');
 pending.at(-1).resolve();await standardMatch;
 // An empty board (battle data cleared) has nothing to resume: saving it
 // would resurrect a stale board on reload, so it must be skipped entirely.
 setEmptyBoard(true);
 resumeSnapshot={matchId:'idle-1',game:{mode:'standard'}};
 const beforeEmpty=pending.length,sequenceBeforeEmpty=context.saveSequence;
 const emptySave=context.saveSession();
 await new Promise(setImmediate);await new Promise(setImmediate);
 assert.equal(pending.length,beforeEmpty,'empty board must not be persisted');
 await emptySave;
 assert.equal(context.saveSequence,sequenceBeforeEmpty,'empty-board skip must not consume a save sequence');
 assert.equal(node.textContent,'自動保存済');
 // Even a forced save must not persist the empty board.
 const emptyForced=context.saveSession(true);
 await new Promise(setImmediate);await new Promise(setImmediate);
 assert.equal(pending.length,beforeEmpty,'forced save must not persist the empty board');
 await emptyForced;
 assert.equal(context.saveSequence,sequenceBeforeEmpty,'forced empty-board skip must not consume a save sequence');
 // Once a battle board is back on screen, saving resumes.
 setEmptyBoard(false);
 const resumed=context.saveSession();await new Promise(setImmediate);
 assert.equal(pending.length,beforeEmpty+1,'battle board after empty board must be saved');
 pending.at(-1).resolve();await resumed;
 resumeSnapshot=null;setIdlePracticeSessionId(null);
 console.log('PASS real save queue: latest-state status, ordered writes, recovery, final failure reporting, isolated Pro metadata, idle practice board not persisted until acted on and empty board never persisted');
})().catch(e=>{console.error(e);process.exitCode=1;});
