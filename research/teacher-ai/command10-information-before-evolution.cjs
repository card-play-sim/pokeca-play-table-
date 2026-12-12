'use strict';
// Replay actual tournament decisions. Compare immediate evolution with
// using an already legal information ability and then the same evolution.
// Offline engine owns the hidden state; export only public counts.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const [receiptDir,reviewDir]=process.argv.slice(2);assert(receiptDir&&reviewDir);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const ctx={window:{},performance,setTimeout};vm.runInNewContext(bundle,ctx);const E=ctx.window.Pokeca;
const reportSource=JSON.parse(fs.readFileSync(path.join(reviewDir,'summary.json'),'utf8'));
assert.equal(reportSource.schema,'command10-strategy-regression-review-v1');
const cases=reportSource.cases.flatMap(c=>c.review.evolution.filter(x=>x.chosen&&x.lostInformation&&x.unusedInformationActions.length).map(x=>({c,x})));
assert.equal(cases.length,8);
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),equal=(a,b)=>canonical(a)===canonical(b),clone=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=new Map(walk(receiptDir).filter(x=>x.endsWith('.json.gz')).map(f=>[path.basename(f),f]));assert.equal(files.size,12);
function portFor(h){return E.createUIPort({getGame:()=>h.game,setGame:g=>{h.game=g;}});}
function menu(q){const a=q.legalActions.filter(x=>x.type!=='draw');return a.length?a:q.legalActions;}
function safe(q,actor){const g=q.observation;assert(!Object.hasOwn(g,'referenceRngState')&&g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile)));}
function metrics(h,actor){
 const q=E.getAIPolicyOptions(h.game,actor);safe(q,actor);
 const g=q.observation,p=g.players.find(p=>p.id===actor),o=g.players.find(p=>p.id!==actor);
 const field=p=>[p.active,...p.bench].filter(Boolean).map(c=>({id:id(c),name:c.name,hp:c.hp,damage:c.damage,energy:c.energyCards?.map(id)}));
 return {turn:g.turnNumber,hand:p.hand.length,deck:p.deckCount,prizes:p.prizes,otherPrizes:o.prizes,ownField:field(p),opposingField:field(o),attackActions:q.legalActions.filter(a=>a.type==='attack_turn').map(canonical).sort(),pending:!!(g.pendingReferenceChoice||g.pendingPrizeSelection),status:g.status};
}
async function dispatch(h,port,actor,action){
 const q=E.getAIPolicyOptions(h.game,actor);safe(q,actor);
 const found=q.legalActions.find(a=>equal(a,action));if(!found)return false;
 const r=await E.chooseAndDispatch(port,actor,()=>found);return r.ok&&!r.aiDiagnostic?.truncated;
}
async function main(){
 const decks=await loadTournamentDecks();
 const report={schema:'command10-information-before-evolution-v1',sourceRun:48922616971,adoptionApproved:false,counts:{roots:cases.length,distinctSeeds:new Set(cases.map(z=>z.c.seed)).size,exactPrefix:0,baselineAccepted:0,abilityAccepted:0,unknownPending:0,evolutionStillLegal:0,evolutionAccepted:0,comparable:0,handGain:0,handNeutral:0,handLoss:0,attackMenuPreserved:0,fieldPreserved:0,deckRiskSkipped:0,mismatch:0},cases:[]};
 for(const {c,x} of cases){
  const m=JSON.parse(gunzipSync(fs.readFileSync(files.get(c.file))));
  const target=m.log.find(r=>r.step===c.step);assert(target&&same(target.action,x.action));
  const row={file:c.file,seed:m.seed,step:c.step,actor:c.actor};report.cases.push(row);
  const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});assert(built.ok);
  const original={game:built.game},p=portFor(original);assert(p.loadGame(original.game).ok);
  for(const r of m.log.slice(0,target.step)){
   const q=E.getAIPolicyOptions(original.game,r.actor);
   assert(same(q.observation,r.observation)&&same(menu(q),r.candidates),'prefix mismatch');
   const applied=await E.chooseAndDispatch(p,r.actor,()=>r.action);assert(applied.ok&&!applied.aiDiagnostic?.truncated);
  }
  const q=E.getAIPolicyOptions(original.game,c.actor);safe(q,c.actor);
  assert(same(q.observation,target.observation)&&same(menu(q),target.candidates),'root mismatch');
  report.counts.exactPrefix++;
  const before=metrics(original,c.actor);row.beforeCounts={hand:before.hand,deck:before.deck};
  // A draw opportunity near deck-out is not automatically beneficial.
  if(!Number.isInteger(before.deck)||before.deck<5){report.counts.deckRiskSkipped++;continue;}
  const a={game:clone(original.game)},b={game:clone(original.game)},pa=portFor(a),pb=portFor(b);
  assert(pa.loadGame(a.game).ok&&pb.loadGame(b.game).ok);
  assert(same(a.game.referenceRngState,b.game.referenceRngState));
  assert(await dispatch(a,pa,c.actor,x.action));report.counts.baselineAccepted++;
  const ability=x.unusedInformationActions.find(z=>!Object.keys(z.selections||{}).length&&!z.referenceTrainerCoinStart);
  if(!ability){row.reason='choice_dependent_ability';report.counts.unknownPending++;continue;}
  if(!await dispatch(b,pb,c.actor,ability)){row.reason='ability_rejected';report.counts.mismatch++;continue;}
  report.counts.abilityAccepted++;
  // Do not invent a choice or use hidden identities in a decision.
  if(b.game.pendingReferenceChoice||b.game.pendingPrizeSelection||b.game.turnPlayer!==c.actor||b.game.status!=='active'){row.reason='pending_or_changed_turn';report.counts.unknownPending++;continue;}
  const next=E.getAIPolicyOptions(b.game,c.actor);safe(next,c.actor);
  if(!next.legalActions.some(z=>equal(z,x.action))){row.reason='evolution_no_longer_legal';report.counts.mismatch++;continue;}
  report.counts.evolutionStillLegal++;
  if(!await dispatch(b,pb,c.actor,x.action)){report.counts.mismatch++;row.reason='evolution_rejected';continue;}
  report.counts.evolutionAccepted++;
  const base=metrics(a,c.actor),alt=metrics(b,c.actor);
  if(base.pending||alt.pending||base.turn!==alt.turn||base.status!==alt.status){report.counts.unknownPending++;row.reason='not_comparable_after_evolution';continue;}
  report.counts.comparable++;
  const handGain=alt.hand-base.hand;
  if(handGain>0)report.counts.handGain++;else if(handGain<0)report.counts.handLoss++;else report.counts.handNeutral++;
  const fieldPreserved=equal(base.ownField,alt.ownField)&&equal(base.opposingField,alt.opposingField)&&base.prizes===alt.prizes&&base.otherPrizes===alt.otherPrizes;
  const attackMenuPreserved=base.attackActions.every(v=>alt.attackActions.includes(v));
  report.counts.fieldPreserved+=Number(fieldPreserved);report.counts.attackMenuPreserved+=Number(attackMenuPreserved);
  Object.assign(row,{handGain,baseHand:base.hand,altHand:alt.hand,baseDeck:base.deck,altDeck:alt.deck,fieldPreserved,attackMenuPreserved,baseAttacks:base.attackActions.length,altAttacks:alt.attackActions.length});
 }
 fs.mkdirSync('artifacts/command10-information-before-evolution',{recursive:true});
 fs.writeFileSync('artifacts/command10-information-before-evolution/summary.json',JSON.stringify(report));
 console.log(JSON.stringify(report));
 assert.equal(report.counts.exactPrefix,8);
 assert.equal(report.counts.mismatch,0);
 assert(report.counts.comparable>0,'no actual comparable route');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
