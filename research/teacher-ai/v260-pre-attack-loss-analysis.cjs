'use strict';
// Analyze recorded public positions; do not rerun or change a match.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const directory=process.argv[2],output=process.argv[3];
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(bundle.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(bundle.replace(needle,`
globalThis.__lossProbe=(input,normal)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),g=input.observation,actor=g.turnPlayer;
 const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);
 if(g.pendingReferenceChoice||g.pendingPrizeSelection||!own?.active||!enemy?.active)return null;
 const hit=(s,a)=>{
  const t=runtime.previewAITerminal(s,actor,a);
  const v=runtime.previewAIAttack(s,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
  return {win:t?.outcome==='win',loss:t?.outcome==='loss',exact:v?.exact===true,damage:Number.isFinite(v?.damage)?v.damage:null,taken:Number.isFinite(t?.taken)?t.taken:null};
 };
 const base=normal.type==='attack_turn'?hit(g,normal):{win:false,loss:false,exact:true,damage:0,taken:0};
 const compare=(v)=>{
  if(v.loss||base.win)return false;
  if(v.win)return true;
  // Only compare known exact results, not optimistic damage estimates.
  return v.exact&&base.exact&&((v.taken!==null&&base.taken!==null&&v.taken>base.taken)||
   (v.damage!==null&&base.damage!==null&&v.damage>=base.damage+40));
 };
 const safe=a=>['attach_energy','evolve','retreat','play_item','play_supporter','use_ability','bench_basic'].includes(a.type);
 const roots=input.legalActions.filter(safe).slice(0,24);
 let attempts=0,success=0,secondAttempts=0,secondSuccess=0,found=[],bounded=false;
 const inspect=(s,route)=>{
  for(const a of runtime.previewAIOptions(s,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
   const v=hit(s,a);
   if(compare(v))found.push({route:route.map(x=>x.type),attackIndex:a.attackIndex,...v});
  }
 };
 for(const a of roots){
  attempts++;
  const first=runtime.previewAITransition(g,actor,a,{tactical:true});if(!first)continue;
  success++;inspect(first,[a]);
  if(secondAttempts>=72){bounded=true;continue;}
  const next=runtime.previewAIOptions(first,actor,{attacks:0,preparations:6,includeEffects:true,tactical:true,publicEnergyMove:true,diverse:true}).next.filter(safe);
  for(const b of next){
   if(secondAttempts>=72){bounded=true;break;}
   secondAttempts++;
   const second=runtime.previewAITransition(first,actor,b,{tactical:true});if(!second)continue;
   secondSuccess++;inspect(second,[a,b]);
  }
 }
 const useful=found.sort((a,b)=>Number(b.win)-Number(a.win)||(b.taken??-1)-(a.taken??-1)||(b.damage??0)-(a.damage??0));
 return {base,attempts,success,secondAttempts,secondSuccess,limited:bounded||input.legalActions.filter(safe).length>roots.length,
  alternativeCount:found.length,alternativeWin:found.some(x=>x.win),alternatives:useful.slice(0,4)};
};
`+needle),ctx);
const files=fs.readdirSync(directory,{recursive:true}).filter(p=>/^v260-pre-attack-paired-\d+\.json$/.test(path.basename(p))).sort();
assert.equal(files.length,10);fs.mkdirSync(output,{recursive:true});
const all=[],probes=[];let actions=0;
const id=c=>c?.id||c?.cardId;
for(const file of files){
 const raw=fs.readFileSync(path.join(directory,file)),r=JSON.parse(raw);
 assert.equal(r.baseline,data.baseline);assert.equal(r.status,'finished');assert(!r.failure);
 assert.equal(path.basename(file),'v260-pre-attack-paired-'+r.spec.index+'.json');
 actions+=r.rows.length;
 const seats={};
 for(const who of ['you','ai']){
  const index=who==='you'?0:1,deck=data.decks.find(x=>x.id===r.spec.decks[index]);
  const rows=r.rows.filter(x=>x.actor===who),turns=new Map(),counts={};
  let firstAttack=null,firstPrize=null,missedAttacks=0,finishTurns=0;
  for(const row of rows){
   const g=row.observation,own=g.players.find(p=>p.id===who),enemy=g.players.find(p=>p.id!==who);
   assert(!Object.hasOwn(g,'referenceRngState'));
   assert(g.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===who||!p.hand?.length&&!p.strategyDeckProfile)));
   const type=row.chosen.type;counts[type]=(counts[type]||0)+1;
   if(!turns.has(row.turn))turns.set(row.turn,{turn:row.turn,attacks:0,attach:0,evolve:0,ability:0,end:0,ownPrizes:own.prizes,oppPrizes:enemy.prizes,active:own.active?.name,bench:own.bench.length});
   const t=turns.get(row.turn);
   if(type==='attack_turn'){t.attacks++;firstAttack??=row.turn;}
   if(type==='attach_energy')t.attach++;
   if(type==='evolve')t.evolve++;
   if(type==='use_ability')t.ability++;
   if(type==='end_turn'){t.end++;finishTurns++;missedAttacks+=Number(row.legalActions.some(a=>a.type==='attack_turn'));}
   const remaining=row.after.find(p=>p.id===who).prizes;
   if(remaining<6)firstPrize??=row.turn;
   if(r.outcome==='loss'&&who===r.spec.candidateSeat&&['attack_turn','end_turn'].includes(type)){
    const input={observation:g,legalActions:row.legalActions};
    const normal=input.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(row.chosen));assert(normal);
    const before=JSON.stringify(input),result=ctx.__lossProbe(input,normal);assert.equal(JSON.stringify(input),before);
    if(result)probes.push({match:r.spec.index,step:row.step,turn:row.turn,type,active:own.active?.name,ownPrizes:own.prizes,oppPrizes:enemy.prizes,...result});
   }
  }
  const final=r.finalBoard.find(p=>p.id===who);
  seats[who]={deck:deck.name,actions:rows.length,counts,firstAttack,firstPrize,finishTurns,missedAttacks,prizesTaken:6-final.prizes,deckRemaining:final.deck,handRemaining:final.hand,finalActive:final.active,finalBench:final.bench.length,turns:[...turns.values()]};
 }
 all.push({spec:r.spec,outcome:r.outcome,preAttackChanges:r.preAttackChanges,turnCount:r.rows.at(-1)?.turn,finishedWith:r.rows.at(-1)?.chosen.type,winner:r.winner,seats});
 fs.writeFileSync(path.join(output,path.basename(file)+'.br'),zlib.brotliCompressSync(raw));
}
assert.equal(actions,934);assert.equal(new Set(all.map(x=>x.spec.index)).size,10);
const losses=all.filter(x=>x.outcome==='loss'),wins=all.filter(x=>x.outcome==='win');assert.equal(losses.length,5);assert.equal(wins.length,5);
const summary={sourceRun:49114941310,scope:'recorded public information, descriptive loss analysis, bounded two-preparation previews; not proof of optimality or win-rate improvement',actions,wins:wins.length,losses:losses.length,probedPositions:probes.length,positionsWithAlternatives:probes.filter(x=>x.alternativeCount>0).length,positionsWithWinningAlternatives:probes.filter(x=>x.alternativeWin).length,previewAttempts:probes.reduce((n,x)=>n+x.attempts+x.secondAttempts,0),previewSuccess:probes.reduce((n,x)=>n+x.success+x.secondSuccess,0),limitedPositions:probes.filter(x=>x.limited).length};
const report={...summary,games:all,probes};
fs.writeFileSync(path.join(output,'loss-analysis.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...summary,lossesDetail:losses.map(x=>({index:x.spec.index,turnCount:x.turnCount,finishedWith:x.finishedWith,candidate:x.seats[x.spec.candidateSeat],winner:x.seats[x.winner]})),opportunities:probes.filter(x=>x.alternativeCount>0)}));
