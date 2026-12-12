'use strict';
// Targeted canonical dispatch tests based on recorded tournament positions.
// Original prefix replay is a provenance check; damage edits are explicitly
// synthetic test conditions, never learned real outcomes or holdout results.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const {chooseVerifiedAllocationWin}=require('./command10-exact-win-guard.cjs');
const [root,priorDir]=process.argv.slice(2);assert(root&&priorDir);
const prior=JSON.parse(fs.readFileSync(path.join(priorDir,'summary.json'),'utf8'));
assert.equal(prior.schema,'command10-multiko-prize-regression-v1');
assert.equal(prior.counts.prizeKnown,6);
const priorRoots=new Map(prior.cases.filter(c=>c.tests.some(t=>t.prizePrediction?.known)).map(c=>[c.source.file,c]));
const unknownReasons={};
for(const c of prior.cases)for(const t of c.tests)if(t.prizePrediction&&!t.prizePrediction.known)unknownReasons[t.prizePrediction.reason]=(unknownReasons[t.prizePrediction.reason]||0)+1;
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
const report={schema:'command10-nonterminal-settlement-v1',sourceRun:48902141683,unknownReasons,bundleSha256:sha,adoptionApproved:false,counts:{sourceMatches:12,selectedRoots:0,exactPrefix:0,prefixMismatch:0,syntheticAttempts:0,knownMultiLethal:0,canonicalDispatchAccepted:0,exactKnockoutSet:0,knockoutSetMismatch:0,actualTripleOrMore:0,unknown:0,prizeKnown:0,prizeUnknown:0,prizeExact:0,prizeMismatch:0,winExact:0,winMismatch:0,actualWin:0,unresolved:0,settled:0,prizeSelections:0,promotions:0,unexpectedChoice:0,terminalExpected:0,nonterminalExpected:0,terminalMatched:0,nonterminalMatched:0,nonterminalMulti:0,guardChecked:0,guardFalseOverride:0,guardSkippedMixedMenu:0},cases:[]};
const expectedIDs=p=>[...(p.active.damage>=p.active.hp?[p.active.id]:[]),...p.bench.filter(c=>c.lethal).map(c=>c.id)].sort();
function portFor(holder){return E.createUIPort({getGame:()=>holder.game,setGame:g=>{holder.game=g;}});}
function viewSafe(g,actor){assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));}
async function main(){
 const decks=await loadTournamentDecks();
 for(const f of files){
  const previous=priorRoots.get(path.basename(f));if(!previous)continue;
  const match=JSON.parse(gunzipSync(fs.readFileSync(f)));
  const target=match.log.find(r=>r.action.type==='attack_turn'&&r.action.selections?.allocation&&r.observation.players.find(p=>p.id!==r.actor)?.bench.length>=2);
  if(!target||target.step!==previous.source.step)throw Error('prior root changed');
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
  for(const count of [0,1]){
   report.counts.syntheticAttempts++;
   const fixture=clone(original),enemy=fixture.players.find(p=>p.id!==target.actor);
   // Legal field damage values below HP; deliberately create a controlled
   // lethal threshold on active + one or two bench Pokemon.
   enemy.active.damage=enemy.active.hp-10;
   const acting=fixture.players.find(p=>p.id===target.actor);
   // Synthetic contrast only: restore six remaining prize cards by moving
   // physical cards offline. No card identities influence the tested policy.
   const needed=6-acting.prizeCards.length;
   if(needed<0||acting.deck.length<=needed||enemy.deck.length<2){report.counts.unknown++;continue;}
   acting.prizeCards.push(...acting.deck.splice(0,needed));acting.prizes=6;
   if(acting.prizeSlots)acting.prizeSlots=acting.prizeCards.map(id);
   for(const c of enemy.bench)c.damage=0;
   for(const c of enemy.bench.slice(0,count))c.damage=c.hp-10;
   const modified={game:fixture},modifiedPort=portFor(modified);
   const entry={synthetic:true,changed:[id(enemy.active),...enemy.bench.slice(0,count).map(id)],requestedBenchThresholds:count};
   row.tests.push(entry);
   const loaded=modifiedPort.loadGame(modified.game);
   if(!loaded.ok){entry.reason='synthetic_state_not_accepted';report.counts.unknown++;continue;}
   const q=E.getAIPolicyOptions(modified.game,target.actor);viewSafe(q.observation,target.actor);
   const ranked=q.legalActions.filter(a=>a.type==='attack_turn'&&a.selections?.allocation).map(action=>({action,p:project(q.observation,target.actor,action),prediction:prizeProject(q.observation,target.actor,action)}))
    .filter(x=>x.p.known&&x.prediction.known&&x.prediction.win===false).map(x=>({...x,expected:expectedIDs(x.p)}))
    .filter(x=>x.expected.length>0)
    .sort((a,b)=>b.expected.length-a.expected.length);
   const best=ranked[0];
   if(!best){entry.reason='no_known_nonterminal_route';report.counts.unknown++;continue;}
   if(best.expected.length>=2)report.counts.knownMultiLethal++;
   // In a menu with no known winning allocations, the guard must not
   // fabricate a win or override the actual legal incumbent.
   const winning=q.legalActions.filter(a=>a.type==='attack_turn'&&a.selections?.allocation).some(a=>{const p=prizeProject(q.observation,target.actor,a);return p.known&&p.win&&p.targets.length>=2;});
   if(winning)report.counts.guardSkippedMixedMenu++;
   else{
    report.counts.guardChecked++;
    const verdict=chooseVerifiedAllocationWin(q,best.action,prizeProject);
    if(verdict.verifiedWin||!same(verdict.action,best.action))report.counts.guardFalseOverride++;
   }
   entry.expectedLethal=best.expected;entry.action=best.action;
   const prediction=prizeProject(q.observation,target.actor,best.action);entry.prizePrediction=prediction;
   assert(prediction.known&&!prediction.win,'nonterminal fixture selection error');
   if(prediction.known)report.counts.prizeKnown++;else report.counts.prizeUnknown++;
   const beforePrizes=modified.game.players.find(p=>p.id===target.actor).prizes;
   // Canonical AI port may use a different allocation menu subset. Dispatch
   // the preflighted explicit legal action as a human/fixture gateway action.
   const before=modified.game.history.length;
   const actual=await E.chooseAndDispatch(modifiedPort,target.actor,()=>best.action);
   if(!actual.ok){entry.reason='canonical_gateway_rejected';entry.errors=actual.errors?.map(String);report.counts.unknown++;continue;}
   report.counts.canonicalDispatchAccepted++;
   const ev=modified.game.history.slice(before).filter(e=>e.type==='knockout'&&e.details?.targetPlayerId===enemy.id);
   const knocked=ev.map(e=>e.details?.referenceKnockoutInstanceId).filter(Boolean).sort();
   entry.actualKnockouts=knocked;entry.pending=!!modified.game.pendingPrizeSelection||!!modified.game.pendingReferenceChoice;
   // Resolve only mandatory public-slot prize selection and promotion.
   // Never choose a card using its face-down identity, and never execute
   // another normal turn action. Stop on any other effect/reaction.
   const settlements=[];
   for(let n=0;n<16&&modified.game.status==='active';n++){
    const prize=modified.game.pendingPrizeSelection,choice=modified.game.pendingReferenceChoice;
    if(!prize&&!choice)break;
    if(!prize&&choice.kind!=='PROMOTE'){
     report.counts.unexpectedChoice++;entry.settlementBlocker=choice.kind;break;
    }
    const actor=prize?.playerId||choice.playerId;
    const q=E.getAIPolicyOptions(modified.game,actor);
    viewSafe(q.observation,actor);
    const action=q.legalActions.find(a=>prize?a.type==='take_prizes':a.type==='resolve_reference_choice'||a.type==='promote');
    if(!action){entry.settlementBlocker='no_legal_mandatory_action';break;}
    const applied=await E.chooseAndDispatch(modifiedPort,actor,()=>action);
    if(!applied.ok){entry.settlementBlocker='mandatory_dispatch_rejected';break;}
    settlements.push({kind:prize?'prizes':'promotion',actor});
    if(prize)report.counts.prizeSelections++;else report.counts.promotions++;
   }
   entry.settlements=settlements;
   const finalPending=!!modified.game.pendingPrizeSelection||!!modified.game.pendingReferenceChoice;
   const actualSide=modified.game.players.find(p=>p.id===target.actor);
   const pendingPrize=modified.game.pendingPrizeSelection;
   const pendingCount=pendingPrize?.playerId===target.actor?pendingPrize.count||0:0;
   const actualPrizes=beforePrizes-actualSide.prizes+pendingCount;
   entry.actualPrizeCount=actualPrizes;entry.actualStatus=modified.game.status;entry.actualWinner=modified.game.winner??null;
   if(entry.actualWinner===target.actor)report.counts.actualWin++;
   if(prediction.known){
    if(prediction.win)report.counts.terminalExpected++;else report.counts.nonterminalExpected++;
    if(finalPending||entry.settlementBlocker){report.counts.unresolved++;continue;}
    report.counts.settled++;
    if(prediction.prizes===actualPrizes)report.counts.prizeExact++;else report.counts.prizeMismatch++;
    const actualWin=modified.game.status==='finished'&&modified.game.winner===target.actor;
    const actualNonterminal=modified.game.status==='active';
    const match=prediction.win?actualWin:actualNonterminal;
    if(match){
     report.counts.winExact++;
     if(prediction.win)report.counts.terminalMatched++;else {report.counts.nonterminalMatched++;if(knocked.length>=2)report.counts.nonterminalMulti++;}
    }else report.counts.winMismatch++;
   }
   // No hidden card identities or future RNG are exported.
   if(knocked.length>=3)report.counts.actualTripleOrMore++;
   if(same(knocked,best.expected))report.counts.exactKnockoutSet++;
   else{report.counts.knockoutSetMismatch++;entry.reason='knockout_set_disagreement';}
  }
 }
 fs.mkdirSync('artifacts/command10-nonterminal-settlement',{recursive:true});
 fs.writeFileSync('artifacts/command10-nonterminal-settlement/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert(report.counts.exactPrefix>0,'no reproduced source root');
 assert(report.counts.exactKnockoutSet>0,'no canonical multi knockout match');
 assert.equal(report.counts.knockoutSetMismatch,0,'known lethal projection differs from canonical knockout result');
 assert.equal(report.counts.syntheticAttempts,4,'source contrast fixture count changed');
 assert(report.counts.prizeKnown>0,'no supported nonterminal scenario');
 assert.equal(report.counts.settled,report.counts.prizeKnown,'mandatory settlement incomplete');
 assert.equal(report.counts.nonterminalMatched,report.counts.prizeKnown,'nonterminal agreement incomplete');
 assert(report.counts.nonterminalMulti>0,'no nonterminal multi knockout verified');
 assert(report.counts.guardChecked>0,'no non-winning menu checked');
 assert.equal(report.counts.guardFalseOverride,0,'false winning override');
 assert.equal(report.counts.prizeMismatch,0,'ordinary prize prediction disagreement');
 assert.equal(report.counts.winMismatch,0,'ordinary terminal prediction disagreement');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
