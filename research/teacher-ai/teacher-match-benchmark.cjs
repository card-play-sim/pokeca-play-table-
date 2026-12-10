'use strict';
// Offline, isolated teacher-vs-baseline experiment. No GitHub/CI/publication actions.
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createEngineBridge,analyzeEngineTeacher}=require('./teacher-engine-bridge.cjs');
const copy=x=>JSON.parse(JSON.stringify(x));
const key=JSON.stringify;
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const actor=s=>s.pendingPrizeSelection?.playerId||s.pendingReferenceChoice?.playerId||s.turnPlayer;
function rngOf(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function sampleSeeds(analysisSeed,step,count){return Array.from({length:count},(_,i)=>crypto.createHash('sha256').update(`teacher-sample-v1:${analysisSeed}:${step}:${i}`).digest().readUInt32LE(0));}
function validateDeck(d){
 assert(d&&typeof d.id==='string'&&d.id&&['tournament','user_saved'].includes(d.source),'real deck source required');
 assert(typeof d.sourceRef==='string'&&d.sourceRef,'deck provenance reference required');
 assert(Array.isArray(d.cards)&&d.cards.length&&d.cards.every(c=>typeof c.referenceOfficialCardId==='string'&&/^\d+$/.test(c.referenceOfficialCardId)&&Number.isSafeInteger(c.count)&&c.count>0),'exact card IDs required');
 assert.equal(d.cards.reduce((s,c)=>s+c.count,0),60,'60 cards required');
 assert.equal(new Set(d.cards.map(c=>c.referenceOfficialCardId)).size,d.cards.length,'duplicate print rows');
 assert(Array.isArray(d.entries)&&d.entries.every(e=>Number.isSafeInteger(e.count)&&e.count>0&&e.card&&typeof e.card.kind==='string'&&typeof e.referenceOfficialCardId==='string'),'resolved profile entries required');
 const profile=new Map();for(const e of d.entries){assert(!profile.has(e.referenceOfficialCardId),'duplicate profile print');profile.set(e.referenceOfficialCardId,e.count);}
 assert(profile.size===d.cards.length&&d.cards.every(c=>profile.get(c.referenceOfficialCardId)===c.count),'profile does not match deck prints/counts');
}
function validateOptions(o){
 assert(Number.isInteger(o.seed)&&o.seed>=0&&o.seed<=0xffffffff,'invalid match seed');
 assert(Number.isInteger(o.analysisSeed)&&o.analysisSeed>=0&&o.analysisSeed<=0xffffffff&&o.analysisSeed!==o.seed,'independent analysis seed required');
 assert(['ai','you'].includes(o.firstPlayer),'invalid first player');
 assert(Number.isInteger(o.maxActions)&&o.maxActions>=1&&o.maxActions<=500,'invalid maxActions');
 assert(Number.isInteger(o.depth)&&o.depth>=1&&o.depth<=8&&Number.isInteger(o.maxNodes)&&o.maxNodes>=1&&o.maxNodes<=10000,'invalid search budget');
 assert(Number.isInteger(o.sampleCount)&&o.sampleCount>=2&&o.sampleCount<=16,'invalid sample count');
}
function publicMenu(q,who){assert(q?.observation?.players?.length===2&&Array.isArray(q.legalActions)&&q.legalActions.length&&!q.truncated,'invalid public action menu');const g=q.observation;assert(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==who&&p.hand?.length),'private observation');}
async function runMatch({bundle,expectedSha256,decks,teacherId,seed,analysisSeed,firstPlayer,maxActions=400,depth=1,maxNodes=128,sampleCount=4}){
 assert(sha(bundle)===expectedSha256,'bundle SHA mismatch');assert(['ai','you'].includes(teacherId),'invalid teacher seat');
 assert(Array.isArray(decks)&&decks.length===2&&decks[0].id!==decks[1].id,'two distinct decks required');decks.forEach(validateDeck);validateOptions({seed,analysisSeed,firstPlayer,maxActions,depth,maxNodes,sampleCount});
 const bridge=createEngineBridge(bundle,{expectedSha256,teacherId});
 const executionRng=rngOf(seed);let random=executionRng;
 const math=Object.create(Math);math.random=()=>random();const ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(bundle,ctx,{timeout:15000});const e=ctx.window.Pokeca;
 assert(typeof e.createReferenceValidationMatch==='function'&&typeof e.chooseTacticalCandidate==='function','canonical match/baseline unavailable');
 const actualDecks=decks.map(({id,name,cards})=>({id,name,cards:copy(cards)}));
 const built=e.createReferenceValidationMatch({decks:actualDecks},{rng:executionRng,firstPlayer,firstDeck:0});
 assert(built.ok,'deck validation rejected: '+JSON.stringify(built));let game=built.game;
 const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});assert(port.loadGame(game).ok,'initial game rejected');
 // Canonical reference adapter maps deck[0] to you, deck[1] to ai for firstDeck=0.
 // Verify the exact physical composition on every match, not just the smoke preflight.
 for(const [i,d] of decks.entries()){
  const p=game.players.find(p=>p.id===(i===0?'you':'ai'));assert(p,'seat missing');
  const counts=new Map();for(const c of [p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean)){const id=String(c.validationReference?.officialCardId??'');counts.set(id,(counts.get(id)||0)+1);}
  assert(counts.size===d.cards.length&&d.cards.every(c=>counts.get(c.referenceOfficialCardId)===c.count),'actual seat print mismatch');
 }
 const profiles=decks.map((d,i)=>({id:i===0?'you':'ai',entries:copy(d.entries.map(({card,count})=>({card,count})))}));
 const profileById=new Map(decks.flatMap(d=>d.entries.map(x=>[x.referenceOfficialCardId,x.record||null])));
 const resolveRecord=c=>profileById.get(String(c.validationReference?.officialCardId??c.referenceOfficialCardId??c.officialCardId??''))||null;
 let actions=0,teacherTurns=0,changed=0,explored=0,budgetFallback=0,tieFallback=0,searchNodes=0;const decisions=[];
 let failure=null;
 while(game.status==='active'&&actions<maxActions){
  const who=actor(game);assert(['ai','you'].includes(who),'unknown actor');const snapshot=copy(port.getSnapshot());
  try{
   const publicInput=e.getAIPolicyOptions(copy(snapshot),who);publicMenu(publicInput,who);
   random=()=>{throw Error('policy consumed execution randomness');};
   let baseline;try{baseline=copy(e.chooseTacticalCandidate(publicInput));}finally{random=executionRng;}
   assert(publicInput.legalActions.some(a=>key(a)===key(baseline)),'baseline selected illegal action');
   let choice=baseline;
   if(who===teacherId){
    teacherTurns++;
    if(publicInput.legalActions.length>1){
     const result=await analyzeEngineTeacher({bridge,root:snapshot,decks:profiles,resolveRecord,depth,maxNodes,seeds:sampleSeeds(analysisSeed,actions,sampleCount)});
     searchNodes+=result.nodes;
     if(result.status==='budget_exhausted')budgetFallback++;
     else if(result.exploratoryIndex===null)tieFallback++;
     else{assert(result.status==='sampled_complete','unknown analysis status');const menu=bridge.actions(snapshot);assert.equal(key(menu),key(publicInput.legalActions),'research/live legal menu mismatch');choice=menu[result.exploratoryIndex];explored++;}
     if(key(choice)!==key(baseline))changed++;
     decisions.push({step:actions,baselineType:baseline.type,chosenType:choice.type,status:result.status,nodes:result.nodes,changed:key(choice)!==key(baseline)});
    }
   }
   const result=await e.chooseAndDispatch(port,who,q=>{publicMenu(q,who);const found=q.legalActions.find(a=>key(a)===key(choice));assert(found,'chosen action no longer legal');return found;});
   if(!result.ok||result.aiDiagnostic?.truncated){failure='dispatch rejected or truncated';break;}
   actions++;
  }catch(err){failure=String(err.message).slice(0,300);break;}
 }
 if(!failure&&game.status!=='finished')failure='action limit';
 if(!failure&&!['ai','you',null].includes(game.winner??null))failure='unknown winner';
 const outcome=failure?'unfinished':game.winner===teacherId?'win':game.winner==null?'draw':'loss';
 return {teacherId,firstPlayer,seed,analysisSeed,deckIds:decks.map(d=>d.id),outcome,actions,teacherTurns,explored,changed,budgetFallback,tieFallback,searchNodes,failure,decisions};
}
async function runPaired(config,runner=runMatch){
 assert(config.seatMappingVerified===true,'verify firstDeck/seat mapping against pinned engine before measurement');
 assert(Array.isArray(config.seeds)&&config.seeds.length&&new Set(config.seeds).size===config.seeds.length,'unique match seeds required');
 assert(Number.isInteger(config.analysisSeed),'analysis seed required');
 assert(!config.seeds.includes(config.analysisSeed),'analysis seed must not equal a match seed');
 assert(config.decks?.length===2,'two decks required');config.decks.forEach(validateDeck);
 const games=[];for(const seed of config.seeds)for(const firstPlayer of ['ai','you'])for(const teacherId of ['ai','you'])games.push(await runner({...config,seed,firstPlayer,teacherId}));
 const count=outcome=>games.filter(g=>g.outcome===outcome).length;
 const wins=count('win'),losses=count('loss'),draws=count('draw'),unfinished=count('unfinished');assert.equal(wins+losses+draws+unfinished,games.length,'invalid outcome');
 return {scope:'offline_development_experiment',bundleSha256:config.expectedSha256,planned:config.seeds.length*4,finished:wins+losses+draws,wins,losses,draws,unfinished,winRate:unfinished?null:wins/games.length,changed:games.reduce((n,g)=>n+g.changed,0),explored:games.reduce((n,g)=>n+g.explored,0),budgetFallback:games.reduce((n,g)=>n+g.budgetFallback,0),tieFallback:games.reduce((n,g)=>n+g.tieFallback,0),sourceProvenanceIndependentlyVerified:false,annotationApproved:false,adoptionApproved:false,games};
}
if(require.main===module){(async()=>{const [,,manifest,bundlePath,output]=process.argv;assert(manifest&&bundlePath&&output,'Usage: node teacher-match-benchmark.cjs manifest.json engine.bundle.js report.json');const cfg=JSON.parse(fs.readFileSync(manifest,'utf8'));const report=await runPaired({...cfg,bundle:fs.readFileSync(bundlePath,'utf8')});fs.writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify({...report,games:undefined}));if(report.unfinished)process.exitCode=1;})().catch(e=>{console.error(e.message);process.exitCode=1;});}
module.exports={runMatch,runPaired,sampleSeeds,validateDeck};
