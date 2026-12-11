'use strict';
// Targeted canonical dispatch tests based on recorded tournament positions.
// Original prefix replay is a provenance check; damage edits are explicitly
// synthetic test conditions, never learned real outcomes or holdout results.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');
assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const live={window:{},performance,setTimeout};vm.runInNewContext(bundle,live);const E=live.window.Pokeca;
let code=instrumentBundle(bundle),anchor='function previewAIOptions(';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>fs.readFileSync(path.join(__dirname,'command10-ordinary-prize-preview.insert.cjs'),'utf8')+'\n'+anchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const {auditAllocationOptions:options,auditAllocationProjection:project}=ctx.__allocationAudit();
const prizeProject=ctx.__ordinaryPrizeAudit();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const id=c=>c?.id||c?.cardId;
const clone=x=>JSON.parse(JSON.stringify(x));
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);
const report={schema:'command10-multiko-prize-regression-v1',sourceRun:48894043818,bundleSha256:sha,adoptionApproved:false,counts:{sourceMatches:12,selectedRoots:0,exactPrefix:0,prefixMismatch:0,syntheticAttempts:0,knownMultiLethal:0,canonicalDispatchAccepted:0,exactKnockoutSet:0,knockoutSetMismatch:0,actualTripleOrMore:0,unknown:0,prizeKnown:0,prizeUnknown:0,prizeExact:0,prizeMismatch:0,winExact:0,winMismatch:0,actualWin:0,unresolved:0},cases:[]};
const expectedIDs=p=>[...(p.active.damage>=p.active.hp?[p.active.id]:[]),...p.bench.filter(c=>c.lethal).map(c=>c.id)].sort();
function portFor(holder){return E.createUIPort({getGame:()=>holder.game,setGame:g=>{holder.game=g;}});}
function viewSafe(g,actor){assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));}
async function main(){
 const decks=await loadTournamentDecks();
 for(const f of files){
  if(report.counts.selectedRoots>=6)break;
  const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
  const target=match.log.find(r=>r.action.type==='attack_turn'&&r.action.selections?.allocation&&r.observation.players.find(p=>p.id!==r.actor)?.bench.length>=2);
  if(!target)continue;
  report.counts.selectedRoots++;
  const row={source:{file:path.basename(f),seed:match.seed,step:target.step,actor:target.actor},prefixExact:false,tests:[]};
  report.cases.push(row);
  const built=E.createReferenceValidationMatch({decks},{rng:rng(match.seed),firstPlayer:match.firstPlayer,firstDeck:0});
  if(!built.ok){row.reason='setup_failed';report.counts.prefixMismatch++;continue;}
  const h={game:built.game},port=portFor(h);assert(port.loadGame(h.game).ok);
  let mismatch=false;
  for(const original of match.log.slice(0,target.step)){
   const actual=E.getAIPolicyOptions(h.game,original.actor);
   const menu=actual.legalActions.filter(a=>a.type!=='draw');
   if(!same(actual.observation,original.observation)||!same(menu.length?menu:actual.legalActions,original.candidates)){mismatch=true;row.reason='prefix_observation_or_menu_mismatch';row.mismatchStep=original.step;break;}
   const r=await E.chooseAndDispatch(port,original.actor,()=>original.action);
   if(!r.ok){mismatch=true;row.reason='prefix_dispatch_rejected';row.mismatchStep=original.step;break;}
  }
  const liveInput=E.getAIPolicyOptions(h.game,target.actor);
  if(mismatch||!same(liveInput.observation,target.observation)){
   report.counts.prefixMismatch++;row.reason??='target_observation_mismatch';continue;
  }
  row.prefixExact=true;report.counts.exactPrefix++;
  const original=clone(h.game);
  for(const count of [1,2,3]){
   report.counts.syntheticAttempts++;
   const fixture=clone(original),enemy=fixture.players.find(p=>p.id!==target.actor);
   // Legal field damage values below HP; deliberately create a controlled
   // lethal threshold on active + one or two bench Pokemon.
   enemy.active.damage=enemy.active.hp-10;
   const acting=fixture.players.find(p=>p.id===target.actor);
   // Third fixture models a late-game prize threshold without revealing IDs.
   if(count===3&&acting.prizes>1){const moved=acting.prizeCards.splice(1);acting.prizes=acting.prizeCards.length;acting.discard.push(...moved);if(acting.prizeSlots)acting.prizeSlots=acting.prizeSlots.map(x=>acting.prizeCards.some(c=>id(c)===x)?x:null);}
   for(const c of enemy.bench.slice(0,count))c.damage=c.hp-10;
   const modified={game:fixture},modifiedPort=portFor(modified);
   const entry={synthetic:true,changed:[id(enemy.active),...enemy.bench.slice(0,count).map(id)],requestedBenchThresholds:count};
   row.tests.push(entry);
   const loaded=modifiedPort.loadGame(modified.game);
   if(!loaded.ok){entry.reason='synthetic_state_not_accepted';report.counts.unknown++;continue;}
   const q=E.getAIPolicyOptions(modified.game,target.actor);viewSafe(q.observation,target.actor);
   const ranked=options(q.observation,target.actor).map(action=>({action,p:project(q.observation,target.actor,action)}))
    .filter(x=>x.p.known).map(x=>({...x,expected:expectedIDs(x.p)}))
    .sort((a,b)=>b.expected.length-a.expected.length);
   const best=ranked[0];
   if(!best||best.expected.length<2){entry.reason='no_known_multi_lethal_route';report.counts.unknown++;continue;}
   report.counts.knownMultiLethal++;
   entry.expectedLethal=best.expected;entry.action=best.action;
   const prediction=prizeProject(q.observation,target.actor,best.action);entry.prizePrediction=prediction;
   if(prediction.known)report.counts.prizeKnown++;else report.counts.prizeUnknown++;
   const beforePrizes=modified.game.players.find(p=>p.id===target.actor).prizes;
   // Canonical AI port may use a different allocation menu subset. Dispatch
   // the preflighted explicit legal action as a human/fixture gateway action.
   const before=modified.game.history.length;
   const actual=modifiedPort.dispatch(target.actor,best.action);
   if(!actual.ok){entry.reason='canonical_gateway_rejected';entry.errors=actual.errors?.map(String);report.counts.unknown++;continue;}
   report.counts.canonicalDispatchAccepted++;
   const ev=modified.game.history.slice(before).filter(e=>e.type==='knockout'&&e.details?.targetPlayerId===enemy.id);
   const knocked=ev.map(e=>e.details?.referenceKnockoutInstanceId).filter(Boolean).sort();
   entry.actualKnockouts=knocked;entry.pending=!!modified.game.pendingPrizeSelection||!!modified.game.pendingReferenceChoice;
   const actualSide=modified.game.players.find(p=>p.id===target.actor);
   const pendingPrize=modified.game.pendingPrizeSelection;
   const pendingCount=pendingPrize?.playerId===target.actor?pendingPrize.count||0:0;
   const actualPrizes=beforePrizes-actualSide.prizes+pendingCount;
   entry.actualPrizeCount=actualPrizes;entry.actualStatus=modified.game.status;entry.actualWinner=modified.game.winner??null;
   if(entry.actualWinner===target.actor)report.counts.actualWin++;
   if(prediction.known){
    if(prediction.prizes===actualPrizes)report.counts.prizeExact++;else report.counts.prizeMismatch++;
    if(pendingCount||modified.game.pendingReferenceChoice&&modified.game.pendingReferenceChoice.kind!=='PROMOTE')report.counts.unresolved++;
    else if(prediction.win===(modified.game.status==='finished'&&modified.game.winner===target.actor))report.counts.winExact++;
    else report.counts.winMismatch++;
   }
   // No hidden card identities or future RNG are exported.
   if(knocked.length>=3)report.counts.actualTripleOrMore++;
   if(same(knocked,best.expected))report.counts.exactKnockoutSet++;
   else{report.counts.knockoutSetMismatch++;entry.reason='knockout_set_disagreement';}
  }
 }
 fs.mkdirSync('artifacts/command10-multiko-prize-regression',{recursive:true});
 fs.writeFileSync('artifacts/command10-multiko-prize-regression/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert(report.counts.exactPrefix>0,'no reproduced source root');
 assert(report.counts.exactKnockoutSet>0,'no canonical multi knockout match');
 assert.equal(report.counts.knockoutSetMismatch,0,'known lethal projection differs from canonical knockout result');
 assert(report.counts.prizeKnown>0,'no ordinary prize cases');
 assert.equal(report.counts.prizeMismatch,0,'ordinary prize prediction disagreement');
 assert.equal(report.counts.winMismatch,0,'ordinary terminal prediction disagreement');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
