'use strict';
// Diagnose the card-access bottleneck before changing policy. The archive
// contains only the acting player's known hand and public observation.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const dir='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const src=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(src.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(src.replace(needle,`
globalThis.__access=(g,actions)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),actor=g.turnPlayer,p=g.players.find(x=>x.id===actor),o=g.players.find(x=>x.id!==actor);
 if(!p?.active||!o?.active||g.pendingReferenceChoice||g.pendingPrizeSelection)return null;
 const strategy=strategyFor(g,p,o),context=developmentContext(g,p,o,strategy,actions,runtime);
 const rows=actions.map(a=>{
  const plan=effectPlan(p,a,runtime);
  const source=a.type==='use_ability'?field(p).find(c=>id(c)===a.sourceInstanceId):p.hand.find(c=>id(c)===a.cardId);
  const rank=preparationRank(g,p,o,a,strategy,runtime),bonus=developmentBonus(a,context,runtime);
  return {action:a,source:source?.name??null,mechanic:plan?.mechanic??null,commands:plan?.commands||[],plan:plan??null,rank,bonus};
 });
 // Visible response threat only; no assumed opponent draw or energy attachment.
 const next=futureTurn(g,o.id,1),hits=runtime.previewAIOptions(next,o.id,{attacks:8,preparations:0}).moves.map(a=>runtime.previewAIAttack(next,o.id,a,{evaluateKnockout:true}));
 return {stalled:context.stalled,exposed:context.exposed,knownReplyKO:hits.some(h=>h.exact&&h.damage>=hp(p.active)),rows};
};
`+needle),ctx);
const json=JSON.stringify;
let all=0,checks=0;const losses=[],access=[];
for(const f of fs.readdirSync(dir).filter(n=>/^v260-pre-attack-paired-\d+\.json\.br$/.test(n))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
 if(r.outcome!=='loss')continue;
 const who=r.spec.candidateSeat;
 for(const row of r.rows){
  if(row.actor!==who)continue;
  const g=row.observation,p=g.players.find(x=>x.id===who);all++;
  assert(!Object.hasOwn(g,'referenceRngState'));assert(g.players.every(x=>!x.deck?.length&&!x.prizeCards?.length&&(x.id===who||!x.hand?.length&&!x.strategyDeckProfile)));
  const before=json(g),v=ctx.__access(g,row.legalActions);assert.equal(json(g),before);checks++;
  if(!v)continue;
  const known=v.rows.find(x=>json(x.action)===json(row.chosen));assert(known);checks++;
  const relevant=v.rows.filter(x=>x.commands.some(c=>['SEARCH_DECK','DRAW','ADD_TO_HAND','SEARCH_DISCARD'].includes(c))&&['use_ability','use_stadium','play_item','play_supporter'].includes(x.action.type));
  const unique=[...new Map(relevant.map(x=>[json([x.source,x.mechanic]),x])).values()];
  const report={match:r.spec.index,step:row.step,turn:row.turn,active:p.active?.name,bench:p.bench.length,hand:p.hand.map(c=>c.name),deckCount:p.deckCount,stalled:v.stalled,exposed:v.exposed,knownReplyKO:v.knownReplyKO,chosen:{type:known.action.type,source:known.source,mechanic:known.mechanic,rank:known.rank,bonus:known.bonus},access:unique.map(x=>({type:x.action.type,source:x.source,mechanic:x.mechanic,commands:x.commands,plan:x.plan,rank:x.rank,bonus:x.bonus}))};
  if(r.spec.index===8)losses.push(report);
  if(!p.bench.length&&unique.length)access.push(report);
 }
}
assert(losses.length>0);
const summary={sourceRun:49114941310,scope:'descriptive public access opportunities and visible reply threats; legal search is not proof of finding a card',all,checks,lastPokemonLossPositions:losses.length,accessPositions:losses.filter(r=>r.access.length).length,knownThreatPositions:losses.filter(r=>r.knownReplyKO).length,accessWithKnownThreat:losses.filter(r=>r.knownReplyKO&&r.access.length).length,otherNoBenchAccessPositions:access.length,losses,access};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-card-access-audit.json',json(summary,null,2));
console.log(json({...summary,access:access.slice(0,4)}));
