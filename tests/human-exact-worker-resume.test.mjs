// Actual module worker, not a fabricated review response. Node worker_threads
// only supplies the browser messaging/file transport. Each request starts a
// fresh worker; checkpoints cross a JSON serialization boundary.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {STRATEGIC_LEARNING_VERSION} from '../ui/learning-policy-runtime.mjs';
import {packHumanResearch,extractHumanPublic} from '../ui/learning-client.mjs';
const path=new URL('../ui/',import.meta.url);
const bundle=fs.readFileSync(new URL('engine.bundle.js',path));
const hash=x=>createHash('sha256').update(x).digest('hex');
const engineVersion=hash('pro-cycle-v1:'+hash(bundle)+':'+hash(fs.readFileSync(new URL('teacher-pro-worker.js',path))));
const E=Function('window',bundle.toString()+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks;
let seed=101,g=E.createReferenceValidationMatch({decks},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
const id=c=>c.id??c.cardId;
for(const p of g.players){
 p.deck.push(...p.hand,...[p.active,...p.bench].filter(Boolean));p.hand=[];p.bench=[];p.active=null;
 const take=test=>{let j=p.deck.findIndex(test);if(j>=0)return p.deck.splice(j,1)[0];j=p.prizeCards.findIndex(test);assert(j>=0);const old=p.prizeCards[j],replacement=p.deck.pop();p.prizeCards[j]=replacement;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(x=>x===id(old)?id(replacement):x);return old;};
 const c=take(c=>c.name===(p.id==='you'?'スボミー':'ラティアスex'));c.energyCards=[];c.energies=[];c.enteredTurn=0;c.damage=c.hp-10;p.active=c;
 for(const t of c.attacks[0].cost)c.energyCards.push(take(e=>e.kind==='energy'&&!e.isSpecial&&(t==='無色'||e.energyType===t)));
 if(p.id==='you')for(let i=0;i<2;i++)p.hand.push(take(e=>e.kind==='energy'&&!e.isSpecial));
 const energy=p.deck.findIndex(e=>e.kind==='energy'&&!e.isSpecial);if(energy>=0)p.deck.unshift(p.deck.splice(energy,1)[0]);
}
g.turnNumber=5;g.turnPlayer='you';g.pendingPrizeSelection=null;g.pendingReferenceChoice=null;g.manualPrizeSelection=false;
const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
const menu=E.getLegalActions(g,'you').actions;
assert(menu.length>=4,'at least three alternatives for real checkpoint');
const selected=menu.find(a=>a.type==='attack_turn');assert(selected);assert(port.dispatch('you',selected).ok);
assert.equal(g.winner,'you');
const research=packHumanResearch(port.getResearchLog());assert.equal(research.missing,null);
const matchId='actual-module-worker-resume',key=hash('learning:'+matchId+':'+engineVersion);
const record={codec:1,header:{schema:1,matchId,engineVersion,regulation:'H/I/J',aiVersion:'pro:'+engineVersion,finished:true,finishedAt:1,winner:'you',humanResearch:research,humanPublic:extractHumanPublic(port.getResearchLog())},steps:[]};
const blob=await new Response(new Blob([JSON.stringify(record)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const adapter=`
 import {parentPort} from 'node:worker_threads';
 import fs from 'node:fs/promises';
 globalThis.self={postMessage:x=>parentPort.postMessage(x)};
 globalThis.fetch=async url=>new Response(await fs.readFile(new URL(url,${JSON.stringify(path.href)})));
 await import(${JSON.stringify(new URL('pro-continuation-worker.mjs',path).href)});
 parentPort.on('message',data=>self.onmessage({data}));
`;
async function request(previous=null,mode='review',archive=blob,archiveKey=key,prior=[]){
 const w=new Worker(new URL('data:text/javascript,'+encodeURIComponent(adapter)));
 try{return await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('actual module worker timeout')),90000);
  w.once('error',e=>{clearTimeout(t);reject(e);});
  w.once('message',x=>{clearTimeout(t);resolve(x);});
  w.postMessage({mode,id:archiveKey,build:'test',blob:archive,prior,previous,revision:previous?.revision??0});
 });}finally{await w.terminate();}
}
const upload=(await request(null,'prepare'))?.payload;assert.equal(upload?.matchId,key);assert(!Object.hasOwn(upload,'humanResearch'));assert(!Object.hasOwn(upload,'localReview'));assert(Buffer.byteLength(JSON.stringify(upload))<=32768);
const first=(await request())?.localReview;assert(first);assert.equal(first.revision,1);assert.equal(first.complete,false);assert.equal(first.positions[0].status,'pending');assert.equal(first.positions[0].compared,2);
let r=JSON.parse(JSON.stringify(first));
while(!r.complete){const next=(await request(r))?.localReview;assert(next);assert.equal(next.revision,r.revision+1);assert(next.positions[0].compared>r.positions[0].compared);r=JSON.parse(JSON.stringify(next));assert(r.revision<20);}
assert.equal(r.positions[0].compared,r.positions[0].alternativeCount);
assert.equal(r.positions[0].status,'good');
let again=(await request())?.localReview;assert.deepEqual(again,first,'same archived root and worker build replay identically');
while(!again.complete)again=(await request(JSON.parse(JSON.stringify(again))))?.localReview;
assert.deepEqual(again,r,'completed replay must also be reproducible');
console.log(JSON.stringify({actualWorker:true,uploadBytes:Buffer.byteLength(JSON.stringify(upload)),revisions:r.revision,alternatives:r.positions[0].compared,status:r.positions[0].status,repeatIdentical:true}));

// Actual replayed AI decision, not a generated replacement for its choice.
// Reuse the legal tournament fixture with the AI taking the attack.
let aiGame=structuredClone(research.initial);aiGame.turnPlayer='ai';aiGame.pendingPrizeSelection=null;aiGame.pendingReferenceChoice=null;
const aiPort=E.createUIPort({getGame:()=>aiGame,setGame:x=>aiGame=x});assert(aiPort.loadGame(aiGame).ok);
let actualDecision;
const dispatched=await E.chooseAndDispatch(aiPort,'ai',input=>{
 const pick=input.legalActions.find(x=>x.type==='attack_turn');assert(pick);
 actualDecision={actor:'ai',full:input.observation,legal:input.legalActions,selected:pick,policyReceipt:{reason:'public_terminal_win',privateEvaluated:false},reason:{basis:'win_now',reason:'close_win'}};
 return pick;
});
assert(dispatched.ok);assert.equal(aiGame.winner,'ai');actualDecision.after={players:aiGame.players.map(p=>({id:p.id,prizes:p.prizes,bench:p.bench.length}))};
const aiResearch=packHumanResearch(aiPort.getResearchLog());assert.equal(aiResearch.missing,null);
const aiId='actual-ai-review-test',aiKey=hash('learning:'+aiId+':'+engineVersion);
const aiRecord={codec:1,header:{...record.header,matchId:aiId,winner:'ai',humanResearch:aiResearch,humanPublic:extractHumanPublic(aiPort.getResearchLog())},steps:[actualDecision]};
const aiBlob=await new Response(new Blob([JSON.stringify(aiRecord)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
let aiReport=null;
do{aiReport=(await request(aiReport,'review',aiBlob,aiKey))?.localReview;assert(aiReport);assert(aiReport.revision<20);}while(!aiReport.complete);
assert(aiReport.positions.some(p=>p.actor==='ai'&&p.baseComplete));
assert.equal(aiReport.purposeValidation,null,'no previous independent training: never approve');
const aiUpload=(await request(null,'prepare',aiBlob,aiKey))?.payload;
assert(aiUpload&&!Object.hasOwn(aiUpload,'humanResearch')&&!JSON.stringify(aiUpload).includes('policyReceipt'));
console.log(JSON.stringify({actualAIWorkerReview:true,positions:aiReport.positions.length,revisions:aiReport.revision,sharedPayloadBytes:Buffer.byteLength(JSON.stringify(aiUpload))}));

// Controlled prior observation only, not adoption proof: ensure the real
// module Worker reaches the held-out validation lane on an actual AI move.
const priorRule={from:['end_turn','pass',0,'none','ready','none'],to:['attack_turn','attack',1,'active','ready','damage'],context:['even',0,1]};
const prior=[{matchId:hash('control training'),finishedAt:0,engineVersion,aiReviewVersion:1,strategyVersion:STRATEGIC_LEARNING_VERSION,deckKey:hash('other deck'),deckKeys:[hash('other deck'),hash('other opponent')],complete:true,missing:null,positions:[{complete:true,status:'bad',purposePairs:[priorRule]}]}];
let trialReport=null;
do{trialReport=(await request(trialReport,'review',aiBlob,aiKey,prior))?.localReview;assert(trialReport);assert(trialReport.revision<20);}while(!trialReport.complete);
assert(trialReport.purposeValidation?.complete);assert.equal(trialReport.purposeValidation.changed,0);assert.equal(trialReport.purposeValidation.unmatched,0);
assert(trialReport.positions.some(p=>p.actor==='ai'&&p.actualPurposeTrial?.status==='unchanged'));
console.log('Actual AI archive -> earlier rule -> independent trial lane; guaranteed win preserved.');
