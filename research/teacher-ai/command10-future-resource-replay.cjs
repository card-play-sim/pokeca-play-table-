'use strict';
// Isolated menu expansion audit, not a production engine modification.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const [root,reviewDir]=process.argv.slice(2);assert(root&&reviewDir);
const review=JSON.parse(fs.readFileSync(path.join(reviewDir,'summary.json'),'utf8'));
assert.equal(review.schema,'command10-resource-cost-review-v1');
const roots=review.cases.filter(c=>c.review.discard);assert.equal(roots.length,14);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const base={window:{},performance,setTimeout};vm.runInNewContext(bundle,base);const E=base.window.Pokeca;
const anchor='const [request]=option.requests||[];';assert.equal(bundle.split(anchor).length,2);
let code=bundle.replace(anchor,()=>String.raw`
   // Expand only independently fixed, fully visible hand costs. All hidden
   // request keys retain their original gateway redaction. Do not expand
   // if another request depends on the discard or has coupled constraints.
   if(game.referenceEffectValidation&&option.ok&&['play_item','play_supporter'].includes(action.type)&&!action.referenceTrainerCoinStart){
    const reqs=option.requests||[],cost=reqs.find(r=>r.key==='discard');
    const old=action.selections?.discard,handIds=new Set(p.hand.map(idOf));
    if(cost&&cost.kind==='CARD'&&!cost.hiddenUntilActivation&&!cost.dependencies?.length&&!cost.constraints?.length&&
       Number.isInteger(cost.min)&&cost.min===cost.max&&cost.min>=1&&cost.min<=2&&
       Array.isArray(old)&&old.length===cost.min&&new Set(old).size===old.length&&
       cost.candidates.every(c=>handIds.has(idOf(c))&&idOf(c)!==action.cardId)&&
       old.every(id=>cost.candidates.some(c=>idOf(c)===id))&&
       reqs.every(r=>r===cost||!r.dependencies?.length&&!r.constraints?.length)){
     const pool=cost.candidates.map(idOf).filter(id=>!old.includes(id));
     // Deterministic, bounded one-card substitutions; never inspect deck
     // identities/order for ranking. Adapter.accepts remains the gate.
     let expanded=0;
     for(const replacement of pool){
      for(let i=0;i<old.length&&!truncated&&expanded<8;i++){
       const discard=old.map((id,j)=>i===j?replacement:id);
       add({...action,selections:{...action.selections,discard}},reqs);
       expanded++;
      }
      if(truncated||expanded>=8)break;
     }
    }
   }
`+'\n'+anchor);
const runtimeAnchor='function previewAIOptions(';assert.equal(code.split(runtimeAnchor).length,2);
code=code.replace(runtimeAnchor,()=> 'globalThis.__resourceRuntime=()=>({record,basic:basicEnergy});\n'+runtimeAnchor);
const strategyAnchor='function chooseTeacherProCandidate(';assert.equal(code.split(strategyAnchor).length,2);
code=code.replace(strategyAnchor,()=>String.raw`
globalThis.__futureResourcePower=c=>{
 const runtime=require('./pokeca_reference_effect_runtime');
 return attackPotential(c,[],{},runtime.energyUnits(c));
};
globalThis.__resourceAttachmentGain=(own,a)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),target=a.target==='active'?own.active:own.bench[a.target],e=own.hand[a.cardIndex];
 if(!target||!e)return 0;
 const power=c=>attackPotential(c,[],{},runtime.energyUnits(c));
 return Math.max(power({...target,energyCards:[...(target.energyCards||[]),e]})-power(target),knownEvolutionAttachmentGain(own,target,e,power));
};
`+'\n'+strategyAnchor);

const candidate={window:{},performance,setTimeout};new vm.Script(code).runInNewContext(candidate);const C=candidate.window.Pokeca;
const services={...candidate.__resourceRuntime(),attachmentGain:candidate.__resourceAttachmentGain};
const {knownRoutes}=require('./command10-future-resource-routes.cjs');
services.power=candidate.__futureResourcePower;

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const group=a=>canonical({...a,selections:{...a.selections,discard:undefined}});
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=new Map(walk(root).filter(x=>x.endsWith('.json.gz')).map(f=>[path.basename(f),f]));assert.equal(files.size,12);
function menu(q){const a=q.legalActions.filter(x=>x.type!=='draw');return a.length?a:q.legalActions;}
function hiddenSafe(q,g,actor){
 const forbidden=new Set(g.players.flatMap(p=>[...p.deck,...p.prizeCards,...(p.id===actor?[]:p.hand)].map(id)));
 const leaks=x=>typeof x==='string'?forbidden.has(x):x&&typeof x==='object'?Object.entries(x).some(([k,v])=>forbidden.has(k)||leaks(v)):false;
 assert(!Object.hasOwn(q.observation,'referenceRngState')&&q.observation.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));
 // This audit is restricted to non-choice main roots without revealed prizes.
 assert(!q.legalActions.some(leaks),'concealed identity in menu');
}

function snapshot(g,actor){
 const p=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 const roster=side=>[side.active,...side.bench].filter(Boolean).map(c=>({id:id(c),hp:c.hp,damage:c.damage,energy:(c.energyCards||[]).map(id),tools:(c.tools||[]).map(id)}));
 return {hand:p.hand,field:[roster(p),roster(opp)],prizes:[p.prizes,opp.prizes],deck:p.deckCount,turn:g.turnNumber,status:g.status,pending:!!(g.pendingReferenceChoice||g.pendingPrizeSelection)};
}
function opportunities(q,actor){
 const p=q.observation.players.find(p=>p.id===actor),set=new Set();
 for(const a of q.legalActions){
  if(a.type==='evolve')set.add('evolve:'+a.cardId+':'+a.targetInstanceId);
  if(a.type==='bench_basic')set.add('bench:'+a.cardId);
  if(a.type==='attach_energy'&&services.basic(p.hand[a.cardIndex])&&services.attachmentGain(p,a)>0){
   const target=a.target==='active'?p.active:p.bench[a.target];
   if(target)set.add('energy:'+id(p.hand[a.cardIndex])+':'+id(target));
  }
 }
 return set;
}
async function apply(game,actor,action){
 let state=clone(game);const cp=C.createUIPort({getGame:()=>state,setGame:g=>{state=g;}});assert(cp.loadGame(state).ok);
 const r=await C.chooseAndDispatch(cp,actor,()=>action);
 assert(r.ok&&!r.aiDiagnostic?.truncated,'canonical action rejected');
 return {view:cp.getView(actor),state};
}

async function main(){
 const decks=await loadTournamentDecks();
 const report={schema:'command10-future-resource-replay-v1',sourceRun:48930802879,adoptionApproved:false,counts:{roots:roots.length,distinctSeeds:new Set(roots.map(c=>c.seed)).size,exactPrefix:0,expandedRoots:0,compared:0,comparable:0,sameAcquisition:0,fieldPreserved:0,additionalRoutesOnly:0,lostRoutesOnly:0,tradeoffs:0,sameRoutes:0,unknown:0,rootsWithAdditionalRoutes:0},cases:[]};
 for(const c of roots){
  const m=JSON.parse(gunzipSync(fs.readFileSync(files.get(c.file)))),target=m.log.find(r=>r.step===c.step);
  assert(target&&target.actor===c.actor&&m.seed===c.seed);
  const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});assert(built.ok);
  let game=built.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});assert(port.loadGame(game).ok);
  for(const row of m.log.slice(0,target.step)){
   const q=E.getAIPolicyOptions(game,row.actor);
   assert(same(q.observation,row.observation)&&same(menu(q),row.candidates),'prefix mismatch');
   const r=await E.chooseAndDispatch(port,row.actor,()=>row.action);assert(r.ok&&!r.aiDiagnostic?.truncated);
  }
  const old=E.getAIPolicyOptions(game,c.actor),next=C.getAIPolicyOptions(game,c.actor);
  assert(same(old.observation,target.observation)&&same(menu(old),target.candidates),'root mismatch');
  assert(same(old.observation,next.observation)&&!next.truncated);
  hiddenSafe(next,game,c.actor);report.counts.exactPrefix++;
  const oldKeys=new Set(menu(old).map(canonical));
  const added=menu(next).filter(a=>!oldKeys.has(canonical(a))&&group(a)===group(target.action));
  const entry={file:c.file,seed:c.seed,step:c.step,actor:c.actor,comparisons:[]};report.cases.push(entry);
  if(!added.length)continue;
  report.counts.expandedRoots++;
  const original=old.observation.players.find(p=>p.id===c.actor);
  const initialIds=new Set(original.hand.map(id));
  const gained=s=>s.hand.filter(x=>!initialIds.has(id(x))).map(id).sort();
  const baseline=await apply(game,c.actor,target.action),base=snapshot(baseline.view,c.actor);
  const baseRoutes=knownRoutes(baseline.view.players.find(p=>p.id===c.actor),services);
  let positive=false;
  for(const a of added){
   const result=await apply(game,c.actor,a),alt=snapshot(result.view,c.actor);
   report.counts.compared++;
   const sameAcquisition=same(gained(base),gained(alt));
   const fieldPreserved=same(base.field,alt.field)&&same(base.prizes,alt.prizes)&&base.deck===alt.deck&&base.turn===alt.turn&&base.status===alt.status;
   report.counts.sameAcquisition+=Number(sameAcquisition);report.counts.fieldPreserved+=Number(fieldPreserved);
   const row={action:a,sameAcquisition,fieldPreserved};entry.comparisons.push(row);
   if(!sameAcquisition||!fieldPreserved||base.pending||alt.pending||base.status!=='active'){report.counts.unknown++;continue;}
   const routes=knownRoutes(result.view.players.find(p=>p.id===c.actor),services);
   if(baseRoutes.unknown.length||routes.unknown.length){row.reason='unsupported_route';report.counts.unknown++;continue;}
   report.counts.comparable++;
   row.additional=routes.routes.filter(x=>!baseRoutes.routes.includes(x));row.lost=baseRoutes.routes.filter(x=>!routes.routes.includes(x));
   if(row.additional.length&&row.lost.length)report.counts.tradeoffs++;
   else if(row.additional.length){report.counts.additionalRoutesOnly++;positive=true;}
   else if(row.lost.length)report.counts.lostRoutesOnly++;
   else report.counts.sameRoutes++;
  }
  report.counts.rootsWithAdditionalRoutes+=Number(positive);
 }
 fs.mkdirSync('artifacts/command10-future-resource-replay',{recursive:true});
 fs.writeFileSync('artifacts/command10-future-resource-replay/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert.equal(report.counts.exactPrefix,14);assert.equal(report.counts.compared,36);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
