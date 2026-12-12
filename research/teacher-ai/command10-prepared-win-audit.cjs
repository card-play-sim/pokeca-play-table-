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
const report={schema:'command10-prepared-win-audit-v1',sourceRun:48914745690,adoptionApproved:false,counts:{decisions:0,eligible:0,direct:0,prepared:0,deadline:0,transitions:0,probes:0,selectedReplay:0,prefixExact:0,prefixMismatch:0,firstAccepted:0,secondLegal:0,secondAccepted:0,settledWin:0,mismatch:0},cases:[]};
const menu=q=>{const a=q.legalActions.filter(x=>x.type!=='draw');return a.length?a:q.legalActions;};
async function main(){
 const replay=[];
 for(const f of files){
  const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
  for(const r of m.log){
   report.counts.decisions++;
   if(r.observation.phase!=='main'||r.observation.turnPlayer!==r.actor||r.observation.pendingPrizeSelection||r.observation.pendingReferenceChoice||!r.candidates.some(a=>a.type==='retreat'||a.type==='attach_energy'||a.type==='attack_turn'&&a.selections?.allocation))continue;
   report.counts.eligible++;
   const q={observation:r.observation,legalActions:r.candidates},before=JSON.stringify(q),start=performance.now();
   const v=findPreparedWin(q,services,()=>performance.now()-start>=950);
   assert.equal(JSON.stringify(q),before,'mutated original observation');
   report.counts.transitions+=v.transitions;report.counts.probes+=v.probes;
   if(v.reason==='deadline')report.counts.deadline++;
   if(!v.known)continue;
   assert(r.candidates.some(a=>same(a,v.first)));
   if(v.direct)report.counts.direct++;
   else{report.counts.prepared++;replay.push({file:f,m,r,v});}
  }
 }
 // Replay only new preparation paths, capped at four source decisions
 // for lightweight independent evidence. Never force an unavailable attack.
 const decks=await loadTournamentDecks();
 for(const {file,m,r,v} of replay.slice(0,4)){
  report.counts.selectedReplay++;
  const row={file:path.basename(file),seed:m.seed,step:r.step,actor:r.actor,route:v};report.cases.push(row);
  const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});assert(built.ok);
  let game=built.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});assert(port.loadGame(game).ok);
  let mismatch=false;
  for(const old of m.log.slice(0,r.step)){
   const q=E.getAIPolicyOptions(game,old.actor);
   if(!same(q.observation,old.observation)||!same(menu(q),old.candidates)){mismatch=true;break;}
   const applied=await E.chooseAndDispatch(port,old.actor,()=>old.action);
   if(!applied.ok||applied.aiDiagnostic?.truncated){mismatch=true;break;}
  }
  const q=E.getAIPolicyOptions(game,r.actor);
  if(mismatch||!same(q.observation,r.observation)||!same(menu(q),r.candidates)){report.counts.prefixMismatch++;row.reason='prefix_mismatch';continue;}
  report.counts.prefixExact++;
  const first=await E.chooseAndDispatch(port,r.actor,()=>v.first);
  if(!first.ok){report.counts.mismatch++;row.reason='first_rejected';continue;}report.counts.firstAccepted++;
  const next=E.getAIPolicyOptions(game,r.actor);
  // Canonical action object key order may differ; match structural fields.
  const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
  const attack=next.legalActions.find(a=>canonical(a)===canonical(v.attack));
  if(!attack){report.counts.mismatch++;row.reason='attack_not_in_actual_menu';continue;}report.counts.secondLegal++;
  const applied=await E.chooseAndDispatch(port,r.actor,()=>attack);
  if(!applied.ok){report.counts.mismatch++;row.reason='attack_rejected';continue;}report.counts.secondAccepted++;
  for(let i=0;i<16&&game.status==='active'&&game.pendingPrizeSelection;i++){
   const actor=game.pendingPrizeSelection.playerId,choice=E.getAIPolicyOptions(game,actor).legalActions.find(a=>a.type==='take_prizes');
   if(!choice)break;
   const done=await E.chooseAndDispatch(port,actor,()=>choice);if(!done.ok)break;
  }
  row.actualWinner=game.winner??null;row.actualStatus=game.status;
  if(game.status==='finished'&&game.winner===r.actor&&!game.pendingPrizeSelection&&!game.pendingReferenceChoice)report.counts.settledWin++;
  else{report.counts.mismatch++;row.reason='not_settled_win';}
 }
 fs.mkdirSync('artifacts/command10-prepared-win',{recursive:true});
 fs.writeFileSync('artifacts/command10-prepared-win/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert.equal(report.counts.prefixMismatch,0);
 assert.equal(report.counts.mismatch,0);
 assert.equal(report.counts.settledWin,report.counts.selectedReplay);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
