'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createEngineBridge,analyzeEngineTeacher}=require('./teacher-engine-bridge.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// Contract fixture, NOT the real Pokeca engine or a strength benchmark.
const bundle=`window.Pokeca={
 createUIPort({getGame,setGame}){return {loadGame(g){setGame(g);return {ok:true}},getSnapshot(){return getGame()},setGame}},
 getAIPolicyOptions(s,who){const g=JSON.parse(JSON.stringify(s));delete g.referenceRngState;for(const p of g.players){p.deck=[];p.prizeCards=[];if(p.id!==who)p.hand=[]}return {observation:g,legalActions:s.moves||[],truncated:!!s.truncated}},
 async chooseAndDispatch(port,who,policy){let s=port.getSnapshot(),q=this.getAIPolicyOptions(s,who),a=policy(q);if(s.reject)return {ok:false};const next=JSON.parse(JSON.stringify(s));if(a.type==='coin'){next.status='finished';next.winner=Math.random()<.5?'ai':'you'}else if(a.type==='win'||a.type==='loss'){next.status='finished';next.winner=a.type==='win'?'ai':'you'}else if(a.type==='pass'){next.turnPlayer='you';next.moves=[{type:'loss'},{type:'win'}]}else if(a.type==='pending'){next.pendingReferenceChoice={playerId:'you'};next.moves=[{type:'loss'}]}else{next.players[0].prizes=5;next.moves=[{type:'win'}]}port.setGame(next);return {ok:true}}
}`;
const m={kind:'pokemon',name:'fixture',hp:100,damage:0,energyCards:[],attacks:[{cost:[],damage:'20'}]};
const e={kind:'energy',energyType:'超'};const entries=[{card:m,count:4},{card:e,count:56}];
const decks=['ai','you'].map(id=>({id,entries}));
const p=id=>({id,active:m,bench:[],hand:[{kind:'trainer',name:'secret'}],deck:[e],prizeCards:[e],prizes:6,deckCount:30});
const root=(moves)=>({status:'active',turnPlayer:'ai',players:[p('ai'),p('you')],moves:moves.map(type=>({type})),referenceEffectValidation:true,referenceRngState:42});
const make=()=>createEngineBridge(bundle,{expectedSha256:hash(bundle)});
const run=(moves,options={})=>analyzeEngineTeacher({bridge:make(),root:root(moves),decks,resolveRecord:()=>null,...options});
test('pinned bundle rejects mismatch',()=>assert.throws(()=>createEngineBridge(bundle,{expectedSha256:'0'.repeat(64)}),/SHA/));
test('engine interface validates',()=>assert.throws(()=>createEngineBridge('window.Pokeca={}',{expectedSha256:hash('window.Pokeca={}') }),/method/));
test('legal menu from canonical API',()=>assert.deepEqual(make().actions(root(['win','pass'])),[{type:'win'},{type:'pass'}]));
test('truncated menu rejected',()=>assert.throws(()=>make().actions({...root(['win']),truncated:true}),/incomplete/));
test('illegal action rejected',async()=>assert.rejects(make().transition(root(['win']),{type:'loss'},1),/illegal/));
test('failed dispatch rejected',async()=>assert.rejects(make().transition({...root(['win']),reject:true},{type:'win'},1),/rejected/));
test('root immutable and successor preserves private research state',async()=>{const r=root(['win']),s=JSON.stringify(r),n=await make().transition(r,{type:'win'},1);assert.equal(JSON.stringify(r),s);assert.equal(n.winner,'ai');assert.equal(n.players[1].hand[0].name,'secret');});
test('sampled chance reproducible',async()=>{const b=make(),s=root(['coin']);assert.deepEqual(await b.transition(s,{type:'coin'},17),await b.transition(s,{type:'coin'},17));});
test('exact-looking win remains exploratory',async()=>{const r=await run(['loss','win']);assert.equal(r.exploratoryIndex,1);assert.equal(r.preferredIndex,null);assert.equal(r.annotationApproved,false);assert.equal(r.exact,false);});
test('opponent chooses adverse reply',async()=>{const r=await run(['pass','win']);assert.equal(r.results[0].value,-1);assert.equal(r.exploratoryIndex,1);});
test('pending choice belongs to opponent',async()=>{const r=await run(['pending','win']);assert.equal(r.results[0].value,-1);});
test('budget exhaustion has no choice',async()=>{const r=await run(['win','loss'],{maxNodes:3});assert.equal(r.status,'budget_exhausted');assert.equal(r.exploratoryIndex,null);});
test('depth cutoff invokes board evaluation',async()=>{const r=await run(['develop','loss'],{depth:1});assert(r.results[0].value>0);assert.equal(r.cutoffs,4);});
test('output does not carry hidden cards',async()=>{const r=await run(['win','loss']);assert(!JSON.stringify(r).includes('secret'));});
test('duplicate seed rejected',async()=>assert.rejects(run(['win'],{seeds:[1,1]}),/seeds/));
