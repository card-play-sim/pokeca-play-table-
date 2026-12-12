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
const code=bundle.replace(anchor,()=>String.raw`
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
const candidate={window:{},performance,setTimeout};vm.runInNewContext(code,candidate);const C=candidate.window.Pokeca;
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
async function main(){
 const decks=await loadTournamentDecks();
 const report={schema:'command10-discard-menu-expansion-v1',sourceRun:48930007757,adoptionApproved:false,counts:{roots:roots.length,distinctSeeds:new Set(roots.map(c=>c.seed)).size,exactPrefix:0,expandedRoots:0,newAlternatives:0,baseMenuPreserved:0,privacyPass:0,privacySkipped:0,dispatchChecked:0,dispatchAccepted:0,truncated:0},cases:[]};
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
  assert(same(old.observation,next.observation),'menu expansion changed observation');report.counts.exactPrefix++;
  const a=menu(old),b=menu(next),oldKeys=new Set(a.map(canonical)),newKeys=new Set(b.map(canonical));
  assert(a.every(x=>newKeys.has(canonical(x))),'lost incumbent legal action');report.counts.baseMenuPreserved++;
  if(next.truncated)report.counts.truncated++;
  const added=b.filter(x=>!oldKeys.has(canonical(x))&&group(x)===group(target.action));
  report.counts.expandedRoots+=Number(added.length>0);report.counts.newAlternatives+=added.length;
  const entry={file:c.file,seed:c.seed,step:c.step,actor:c.actor,oldCount:a.length,newCount:b.length,added:added.length,dispatchAccepted:0};report.cases.push(entry);
  if(!game.players.some(p=>Object.keys(p.referenceFaceUpPrizes||{}).length)&&!game.pendingReferenceChoice&&!game.referenceLateCopyWindow){
   hiddenSafe(next,game,c.actor);
   const hidden=clone(game),own=hidden.players.find(p=>p.id===c.actor),enemy=hidden.players.find(p=>p.id!==c.actor);
   own.deck.reverse();enemy.deck.reverse();
   if(enemy.hand.length&&enemy.deck.length)[enemy.hand[0],enemy.deck[0]]=[enemy.deck[0],enemy.hand[0]];
   for(const p of hidden.players){p.prizeCards.reverse();if(p.prizeSlots){const keys=p.prizeSlots.filter(Boolean).reverse();p.prizeSlots=p.prizeSlots.map(x=>x?keys.shift():null);}}
   hidden.referenceRngState=((hidden.referenceRngState||0)^0x5a5a5a5a)>>>0;
   const changed=C.getAIPolicyOptions(hidden,c.actor);hiddenSafe(changed,hidden,c.actor);
   assert(same(next.observation,changed.observation)&&same(next.legalActions,changed.legalActions),'concealed-state-dependent expanded menu');report.counts.privacyPass++;
  }else report.counts.privacySkipped++;
  for(const action of added.slice(0,3)){
   let state=clone(game);const cp=C.createUIPort({getGame:()=>state,setGame:g=>{state=g;}});assert(cp.loadGame(state).ok);
   report.counts.dispatchChecked++;
   const applied=await C.chooseAndDispatch(cp,c.actor,()=>action);
   assert(applied.ok&&!applied.aiDiagnostic?.truncated,'expanded menu action rejected');
   report.counts.dispatchAccepted++;entry.dispatchAccepted++;
  }
 }
 fs.mkdirSync('artifacts/command10-discard-menu-expansion',{recursive:true});
 fs.writeFileSync('artifacts/command10-discard-menu-expansion/summary.json',JSON.stringify(report));
 console.log(JSON.stringify(report));
 assert.equal(report.counts.exactPrefix,14);assert.equal(report.counts.truncated,0);
 assert.equal(report.counts.dispatchChecked,report.counts.dispatchAccepted);
 assert(report.counts.expandedRoots>0,'no expanded actual roots');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
