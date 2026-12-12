'use strict';
// Broad but conservative direct attack audit. Only damage-only effects
// without uncertain reactions or prize modifiers can be candidates.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {loadTournamentDecks}=require('./teacher-real-match-smoke.cjs');
const root=process.argv[2];assert(root);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const sha=crypto.createHash('sha256').update(bundle).digest('hex');assert.equal(sha,'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const live={window:{},performance,setTimeout};vm.runInNewContext(bundle,live);const E=live.window.Pokeca;
const anchor='function previewAIOptions(';assert.equal(bundle.split(anchor).length,2);
const insert=String.raw`
function auditOrdinaryDirectWin(g,actor,a){
 const unknown=reason=>({known:false,reason});
 if(!g?.referenceEffectValidation||g.turnPlayer!==actor||g.phase!=='main'||g.status!=='active'||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||
 g.players.some(p=>p.deck?.length||p.prizeCards?.length||(p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))))return unknown('nonpublic_or_pending');
 try{
  const own=player(g,actor),other=opponent(g,actor),effect=attackForAction(g,own.active,a),plan=effect?.plan;
  if(!plan||!Array.isArray(plan.commands)||!plan.commands.length||plan.commands.some(c=>c!=='DAMAGE')||
   !['VANILLA_DAMAGE','SELF_COUNTER_DAMAGE','BENCH_COUNT_DAMAGE','MOON_RONDO','EX_COUNT_DAMAGE','ATTACK_TAKEN_PRIZES_DAMAGE','SCALED_ATTACK_DAMAGE','IGNORE_DEFENDER_EFFECTS','ATTACK_IGNORE_DAMAGE_RULES'].includes(plan.mechanic))return unknown('unsupported_attack');
  if(!Number.isInteger(own.prizes)||own.prizes<1||own.prizes>6)return unknown('invalid_prizes');
  const pre=preflight(g,actor,a);if(!pre?.handled||pre.errors.length)return unknown('illegal');
  // No self-damage, post-damage effects, or uncertain prize/KO handling.
  const relevant=p=>/PRIZE|KNOCKOUT|(?:^|_)KO(?:_|$)|(?:^|_)HP(?:_|$)/.test(p?.mechanic||'')||p?.selfKnockout===true;
  if(g.referenceReactions?.length||g.referencePrizeBonusCandidate||g.referenceAttackPrizeReductions?.length||
     g.players.some(p=>p.referenceAttackPrizeBonus||p.referenceLegacyPrizeReductionUsed))return unknown('special_prize_state');
  if(g.players.some(p=>field(p).some(c=>c.referenceDelayedPrizeBonus||enabledAbilities(g,c).some(x=>relevant(x.plan))||
    [...(c.energyCards||[]),...(c.tools||[])].some(t=>relevant(record(t)?.mainPlan)))))return unknown('special_field_effect');
  if(relevant(record(g.stadium)?.mainPlan))return unknown('special_stadium');
  const target=other.active;if(!target||!Number.isInteger(target.prizeCount)||target.prizeCount!==record(target)?.facts?.prizeCount)return unknown('unconfirmed_prize');
  const hit=previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});
  if(!hit.exact||!Number.isFinite(hit.damage))return unknown('uncertain_damage');
  const ko=(target.damage||0)+hit.damage>=target.hp;
  const win=ko&&(!other.bench.length||target.prizeCount>=own.prizes);
  if(win&&hit.win!==true)return unknown('preview_disagreement');
  return {known:true,win,ko,damage:hit.damage,mechanic:plan.mechanic,prizes:ko?Math.min(target.prizeCount,own.prizes):0};
 }catch(e){return unknown('preview_rejected');}
}
globalThis.__ordinaryDirectWin=()=>auditOrdinaryDirectWin;
`;
const ctx={window:{},performance,setTimeout};vm.runInNewContext(bundle.replace(anchor,()=>insert+'\n'+anchor),ctx);
const project=ctx.__ordinaryDirectWin();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const menu=q=>{const a=q.legalActions.filter(x=>x.type!=='draw');return a.length?a:q.legalActions;};
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
const files=walk(root).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);
const report={schema:'command10-broad-direct-win-audit-v1',sourceRun:48920534728,adoptionApproved:false,bundleSha256:sha,counts:{decisions:0,rootsWithAttack:0,attackCandidates:0,known:0,unknown:0,winningRoots:0,incumbentAlreadyWin:0,missedImmediateWinRoots:0,distinctMissedSeeds:0,replayed:0,exactPrefix:0,settledWin:0,mismatch:0},unknownReasons:{},cases:[]};
async function main(){
 const missed=[];
 for(const f of files){
  const m=JSON.parse(gunzipSync(fs.readFileSync(f)));
  for(const row of m.log){
   report.counts.decisions++;
   const attacks=row.candidates.filter(a=>a.type==='attack_turn');
   if(!attacks.length)continue;
   report.counts.rootsWithAttack++;
   const before=JSON.stringify(row.observation);
   const wins=[];
   for(const a of attacks){
    report.counts.attackCandidates++;
    const p=project(row.observation,row.actor,a);
    if(p.known)report.counts.known++;
    else{report.counts.unknown++;report.unknownReasons[p.reason]=(report.unknownReasons[p.reason]||0)+1;}
    if(p.known&&p.win)wins.push({a,p});
   }
   assert.equal(JSON.stringify(row.observation),before,'projection mutated source');
   if(!wins.length)continue;
   report.counts.winningRoots++;
   // If a different kind of attack is already chosen, do not call it a
   // missed win without understanding that attack's full effect.
   if(row.action.type==='attack_turn'){report.counts.incumbentAlreadyWin+=Number(wins.some(w=>same(w.a,row.action)));continue;}
   report.counts.missedImmediateWinRoots++;
   missed.push({f,m,row,win:wins[0]});
  }
 }
 report.counts.distinctMissedSeeds=new Set(missed.map(x=>x.m.seed)).size;
 const decks=await loadTournamentDecks();
 for(const x of missed.slice(0,6)){
  const {f,m,row,win}=x;report.counts.replayed++;
  const entry={file:path.basename(f),seed:m.seed,step:row.step,actor:row.actor,incumbent:row.action,action:win.a,prediction:win.p};report.cases.push(entry);
  const built=E.createReferenceValidationMatch({decks},{rng:rng(m.seed),firstPlayer:m.firstPlayer,firstDeck:0});assert(built.ok);
  let game=built.game;const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});assert(port.loadGame(game).ok);
  let mismatch=false;
  for(const old of m.log.slice(0,row.step)){
   const q=E.getAIPolicyOptions(game,old.actor);
   if(!same(q.observation,old.observation)||!same(menu(q),old.candidates)){mismatch=true;break;}
   const r=await E.chooseAndDispatch(port,old.actor,()=>old.action);if(!r.ok||r.aiDiagnostic?.truncated){mismatch=true;break;}
  }
  const q=E.getAIPolicyOptions(game,row.actor);
  if(mismatch||!same(q.observation,row.observation)||!same(menu(q),row.candidates)){entry.reason='prefix_mismatch';report.counts.mismatch++;continue;}
  report.counts.exactPrefix++;
  const r=await E.chooseAndDispatch(port,row.actor,()=>win.a);
  if(!r.ok){entry.reason='attack_rejected';report.counts.mismatch++;continue;}
  for(let i=0;i<16&&game.status==='active'&&game.pendingPrizeSelection;i++){
   const actor=game.pendingPrizeSelection.playerId,choice=E.getAIPolicyOptions(game,actor).legalActions.find(a=>a.type==='take_prizes');
   if(!choice)break;const x=await E.chooseAndDispatch(port,actor,()=>choice);if(!x.ok)break;
  }
  entry.status=game.status;entry.winner=game.winner??null;
  if(game.status==='finished'&&game.winner===row.actor&&!game.pendingPrizeSelection&&!game.pendingReferenceChoice)report.counts.settledWin++;
  else{entry.reason='not_terminal';report.counts.mismatch++;}
 }
 fs.mkdirSync('artifacts/command10-broad-direct-win',{recursive:true});
 fs.writeFileSync('artifacts/command10-broad-direct-win/summary.json',JSON.stringify(report));
 console.log(JSON.stringify({...report,cases:report.cases.length}));
 assert.equal(report.counts.mismatch,0);
 assert.equal(report.counts.replayed,report.counts.settledWin);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
