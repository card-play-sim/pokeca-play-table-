'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {instrumentBundle}=require('./command10-variants.cjs');
const {findPreparedWin}=require('./command10-prepared-win.cjs');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const live={window:{},performance,setTimeout};vm.runInNewContext(bundle,live);const E=live.window.Pokeca;
let code=instrumentBundle(bundle),anchor='function previewAIOptions(';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>fs.readFileSync(path.join(__dirname,'command10-ordinary-prize-preview.insert.cjs'),'utf8')+'\n'+anchor);
code=code.replace(anchor,()=> 'globalThis.__preparedWinTransition=()=>previewAITransition;\n'+anchor);
const ctx={window:{},performance,setTimeout};vm.runInNewContext(code,ctx);
const services={transition:(g,id,a)=>ctx.__preparedWinTransition()(g,id,a,{tactical:true}),options:ctx.__allocationAudit().auditAllocationOptions,project:ctx.__ordinaryPrizeAudit()};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);

const report={schema:'command10-prepared-win-fixtures-v1',sourceRun:48914745690,adoptionApproved:false,counts:{sourceRoots:0,prefixExact:0,attempts:0,loaded:0,alreadyDirect:0,unknown:0,foundAttach:0,foundRetreat:0,settledAttach:0,settledRetreat:0,mismatch:0},cases:[]};
const menu=q=>{const a=q.legalActions.filter(x=>x.type!=='draw');return a.length?a:q.legalActions;};
const clone=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
function portFor(h){return E.createUIPort({getGame:()=>h.game,setGame:g=>{h.game=g;}});}
function fixtureVariants(original,actor){
 const p=original.players.find(p=>p.id===actor),out=[];
 for(const [i,e] of (p.active.energyCards||[]).entries()){
  if(e.kind!=='energy'||e.isSpecial||!e.energyType)continue;
  const g=clone(original),a=g.players.find(p=>p.id===actor);
  const [moved]=a.active.energyCards.splice(i,1);a.hand.push(moved);
  // Recompute simple basic energy display; canonical load refreshes all
  // continuous effects. The original physical card remains in this side.
  a.active.energies=a.active.energyCards.map(c=>c.energyType);
  a.normalEnergyAttached=false;
  out.push({kind:'attach_energy',game:g,changed:{energyType:e.energyType}});
 }
 for(const [i,c] of p.bench.entries()){
  const g=clone(original),a=g.players.find(p=>p.id===actor);
  [a.active,a.bench[i]]=[a.bench[i],a.active];g.retreatUsed=false;
  out.push({kind:'retreat',game:g,changed:{temporaryActive:c.name}});
  // For otherwise unaffordable retreat, move existing physical basic
  // energy from own discard to the temporary active in a separate
  // explicit synthetic fixture. Never use opponent hidden information.
  const needed=Math.max(0,(a.active.retreatCost||0)-(a.active.energyCards||[]).length);
  if(needed>0&&needed<=3&&a.discard.filter(e=>e.kind==='energy'&&!e.isSpecial).length>=needed){
   const h=clone(g),s=h.players.find(p=>p.id===actor);
   for(let k=0;k<needed;k++){const j=s.discard.findIndex(e=>e.kind==='energy'&&!e.isSpecial);s.active.energyCards.push(s.discard.splice(j,1)[0]);}
   s.active.energies=s.active.energyCards.map(c=>c.energyType);
   out.push({kind:'retreat',game:h,changed:{temporaryActive:c.name,syntheticRetreatEnergy:needed}});
  }
 }
 return out;
}
async function main(){
 const decks=await loadTournamentDecks();
 for(const f of files){
  const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
  const r=m.log.find(x=>x.guard?.verifiedWin&&x.guard.reason==='verified_multi_win_override');
  if(!r)continue;
  report.counts.sourceRoots++;
  const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});assert(built.ok);
  const original={game:built.game},port=portFor(original);assert(port.loadGame(original.game).ok);
  for(const old of m.log.slice(0,r.step)){
   const q=E.getAIPolicyOptions(original.game,old.actor);
   assert(same(q.observation,old.observation)&&same(menu(q),old.candidates),'prefix differs');
   const x=await E.chooseAndDispatch(port,old.actor,()=>old.action);assert(x.ok&&!x.aiDiagnostic?.truncated);
  }
  const q=E.getAIPolicyOptions(original.game,r.actor);
  assert(same(q.observation,r.observation)&&same(menu(q),r.candidates),'root differs');
  report.counts.prefixExact++;
  for(const fix of fixtureVariants(original.game,r.actor)){
   report.counts.attempts++;
   const entry={source:{file:path.basename(f),seed:m.seed,step:r.step,actor:r.actor},synthetic:true,kind:fix.kind,changed:fix.changed};report.cases.push(entry);
   const h={game:fix.game},p=portFor(h);
   if(!p.loadGame(h.game).ok){entry.reason='fixture_load_rejected';report.counts.unknown++;continue;}
   report.counts.loaded++;
   const input=E.getAIPolicyOptions(h.game,r.actor),start=performance.now();
   const v=findPreparedWin(input,services,()=>performance.now()-start>=950);
   entry.route=v;
   if(!v.known){report.counts.unknown++;continue;}
   if(v.direct){report.counts.alreadyDirect++;continue;}
   if(v.first.type!==fix.kind){entry.reason='different_preparation';report.counts.unknown++;continue;}
   const key=fix.kind==='retreat'?'Retreat':'Attach';
   report.counts['found'+key]++;
   const first=await E.chooseAndDispatch(p,r.actor,()=>v.first);
   if(!first.ok){entry.reason='first_rejected';report.counts.mismatch++;continue;}
   const next=E.getAIPolicyOptions(h.game,r.actor),attack=next.legalActions.find(a=>canonical(a)===canonical(v.attack));
   if(!attack){entry.reason='second_not_in_legal_menu';report.counts.mismatch++;continue;}
   const result=await E.chooseAndDispatch(p,r.actor,()=>attack);
   if(!result.ok){entry.reason='second_rejected';report.counts.mismatch++;continue;}
   for(let i=0;i<16&&h.game.status==='active'&&h.game.pendingPrizeSelection;i++){
    const a=h.game.pendingPrizeSelection.playerId,choice=E.getAIPolicyOptions(h.game,a).legalActions.find(x=>x.type==='take_prizes');
    if(!choice)break;const x=await E.chooseAndDispatch(p,a,()=>choice);if(!x.ok)break;
   }
   entry.actualStatus=h.game.status;entry.actualWinner=h.game.winner??null;
   if(h.game.status==='finished'&&h.game.winner===r.actor&&!h.game.pendingPrizeSelection&&!h.game.pendingReferenceChoice)report.counts['settled'+key]++;
   else{entry.reason='not_settled_win';report.counts.mismatch++;}
  }
 }
 fs.mkdirSync('artifacts/command10-prepared-win-fixtures',{recursive:true});
 fs.writeFileSync('artifacts/command10-prepared-win-fixtures/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert.equal(report.counts.sourceRoots,1);
 assert.equal(report.counts.prefixExact,1);
 assert.equal(report.counts.mismatch,0);
 assert(report.counts.settledAttach>0,'no canonical attachment win established');
 assert(report.counts.settledRetreat>0,'no canonical retreat win established');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
