'use strict';
// Offline only: use arbitrary registered 60-card decks, never update the live policy.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const copy=x=>JSON.parse(JSON.stringify(x)),key=x=>JSON.stringify(x);
const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function rngOf(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function journalAPI(mobile,ctx){
 const start=mobile.indexOf('// STANDARD_DECISION_LOG_BEGIN'),end=mobile.indexOf('// STANDARD_DECISION_LOG_END');
 assert(start>=0&&end>start,'journal boundaries missing');
 vm.runInNewContext(mobile.slice(start,end)+'\nthis.journalAPI={recordStandardDecision,recordStandardOutcome,resumeWithDecisionJournal,buildStandardLearningExport};',ctx);
 return ctx.journalAPI;
}
async function collect({decks,seed,firstPlayer,bundle,mobile,maxActions=400}){
 assert(decks.length===2&&decks.every(d=>d.cards.reduce((n,c)=>n+c.count,0)===60),'two complete decks required');
 assert(['you','ai'].includes(firstPlayer)&&Number.isInteger(seed),'invalid match parameters');
 const rng=rngOf(seed),math=Object.create(Math);math.random=rng;
 const ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(bundle,ctx);
 const engine=ctx.window.Pokeca;
 const built=engine.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0});
 assert(built.ok,'deck validation rejected: '+JSON.stringify(built.errors));
 let game=built.game;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok,'checkpoint invalid');
 const matchId=port.getSessionId(),build=hash(bundle);
 const context={window:{PokecaMobileBuild:build},Pokeca:engine,game,port,clone:copy,saveSafely:()=>{}};
 const journal=journalAPI(mobile,context);
 let failure=null,actions=0;
 for(;actions<maxActions&&game.status==='active';actions++){
  const a=actor(game);
  context.game=game;
  let selected=null;
  const result=await engine.chooseAndDispatch(port,a,input=>{
   const g=input.observation;
   assert(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==a&&p.hand?.length),'private observation');
   math.random=()=>{throw Error('policy consumed execution randomness');};
   try{
    selected=a==='ai'?journal.recordStandardDecision(input,matchId):engine.chooseTacticalCandidate(input);
    assert(input.legalActions.some(x=>key(x)===key(selected)),'invalid policy action');
    return selected;
   }finally{math.random=rng;}
  });
  context.game=game;
  if(a==='ai')journal.recordStandardOutcome(matchId,result);
  if(!result.ok||result.aiDiagnostic?.truncated){failure={stage:result.stage||'truncated',action:selected?.type,turn:game.turnNumber};break;}
 }
 const summary={seed,firstPlayer,deckIds:decks.map(d=>d.id),status:game.status,winner:game.winner??null,actions,turn:game.turnNumber,failure};
 if(game.status!=='finished'||failure)return {summary:{...summary,failure:failure||{stage:'action limit'}},log:null};
 const research=port.getResearchLog(),snap=journal.resumeWithDecisionJournal();
 const learning=journal.buildStandardLearningExport(game,research,snap.standardDecisionJournal);
 assert(learning&&learning.records.length,'no standard AI decisions captured');
 // Stable run identity prevents counting the same deterministic game twice.
 const stable=hash(key({build,seed,firstPlayer,decks}));
 learning.matchId=stable;
 for(const [i,r] of learning.records.entries()){r.matchId=stable;r.decisionId=stable+':'+(i+1);}
 return {summary:{...summary,coverage:learning.coverage},log:{schemaVersion:4,matchId:stable,source:'offline-standard-self-play',seed,firstPlayer,policyBundleSha256:build,learning}};
}
async function run(manifest,bundle,mobile,out){
 assert(Array.isArray(manifest.decks)&&manifest.decks.length>=2,'at least two decks required');
 assert(new Set(manifest.decks.map(d=>d.id)).size===manifest.decks.length,'duplicate deck IDs');
 assert(Array.isArray(manifest.matches)&&manifest.matches.length,'explicit match list required');
 fs.mkdirSync(out,{recursive:true});
 const byId=new Map(manifest.decks.map(d=>[d.id,d])),seen=new Set(),summary=[];
 for(const m of manifest.matches){
  const decks=m.deckIds.map(id=>{assert(byId.has(id),'unknown deck '+id);return byId.get(id);});
  const id=key([m.deckIds,m.seed,m.firstPlayer]);assert(!seen.has(id),'duplicate match specification');seen.add(id);
  try{
   const result=await collect({decks,seed:m.seed,firstPlayer:m.firstPlayer,bundle,mobile,maxActions:manifest.maxActions??400});
   summary.push(result.summary);
   if(result.log){const file=path.join(out,result.log.matchId+'.json');fs.writeFileSync(file,JSON.stringify(result.log),{mode:0o600,flag:'wx'});}
  }catch(e){summary.push({seed:m.seed,firstPlayer:m.firstPlayer,deckIds:m.deckIds,status:'error',failure:{stage:String(e.message)}});}
 }
 const result={attempted:summary.length,finished:summary.filter(x=>x.status==='finished'&&!x.failure).length,decisions:summary.reduce((n,s)=>n+(s.coverage?.total||0),0),linked:summary.reduce((n,s)=>n+(s.coverage?.linked||0),0),reasons:summary.reduce((n,s)=>n+(s.coverage?.reasons||0),0),summary};
 fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2));return result;
}
async function selfTest(bundle,mobile){
 // Test-only registered 60-card decks, not a strength benchmark or a training set.
 const records=new Map(JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=records.get(id);assert(r);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const decks=[{id:'test-psychic',name:'test-psychic',cards:[entry('45202',4),entry('46559',4),entry('49463',52)]},{id:'test-fire',name:'test-fire',cards:[entry('45202',4),entry('46559',4),entry('49460',52)]}];
 const result=await collect({decks,seed:123,firstPlayer:'ai',bundle,mobile,maxActions:400});
 assert(result.log,JSON.stringify(result.summary));
 const d=result.log.learning;
 assert.equal(d.status,'finished');assert(d.records.length>0);assert.equal(d.coverage.linked,d.coverage.total);
 assert(d.records.every(r=>r.annotation.status==='unreviewed'&&r.annotation.preferredAction===null));
 const {reconstruct}=require('./verify-standard-counterfactual.cjs');
 const first=d.records[0];assert.equal(actor(reconstruct(result.log,first.decisionId).checkpoint),'ai');
 console.log('STANDARD_SELFPLAY_LEARNING_PASS '+JSON.stringify(result.summary));
}
if(require.main===module){
 (async()=>{const [,,manifest,out,bundlePath='ui/engine.bundle.js']=process.argv;
 const bundle=fs.readFileSync(bundlePath,'utf8'),mobile=fs.readFileSync('ui/mobile.js','utf8');
 if(manifest==='--self-test')return selfTest(bundle,mobile);
 assert(manifest&&out,'Usage: node scripts/collect-standard-learning.cjs deck-match-manifest.json output-directory [bundle]');
 const result=await run(JSON.parse(fs.readFileSync(manifest,'utf8')),bundle,mobile,out);
 console.log(JSON.stringify(result,null,2));if(result.finished!==result.attempted||result.linked!==result.decisions)process.exitCode=1;
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={collect,run};
