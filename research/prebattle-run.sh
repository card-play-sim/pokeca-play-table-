set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
trap 'if [ $? -ne 0 ]; then git add -f research/prebattle-error.txt; git commit -m "Report validation failure"; git push origin HEAD:research/prebattle-plan-20261223; fi' EXIT
exec 2>research/prebattle-error.txt
echo $GITHUB_RUN_ID >&2
cat >/tmp/plan <<'PLAN'
// Work exclusively from registered counts. No physical IDs or zone ordering.
function previewDeck(entries) {
 const runtime=require('./pokeca_reference_effect_runtime');
 const cards=entries.flatMap(e=>{
  const key=String(e.referenceOfficialCardId||runtime.catalog.defaultValidationReferences[e.name]);
  const r=runtime.referenceRecord(key);
  if(!r||r.deckName!==e.name)throw Error('効果未確認 '+e.name);
  return Array(e.count).fill({...r.facts,kind:r.category,name:e.name,validationReference:{officialCardId:key,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false},
   attacks:r.attacks,abilities:r.abilities,energyType:r.facts.basicEnergyType||e.name.match(/^基本(.)エネルギー$/)?.[1],isSpecial:r.category==='energy'&&r.mainPlan?.mechanic!=='BASIC_ENERGY'});
 });
 if(cards.length!==60)throw Error('60枚必要です');
 return analyzeDeck(cards,runtime);
}

function analyzeDeck(cards,runtime){
 const key=c=>String(c.validationReference?.officialCardId??c.officialCardId??c.name);
 const grouped=new Map(),unknown=new Set(),links=new Set(),routes=[],excluded=[];
 for(const c of cards){
  const k=key(c);
  if(!grouped.has(k))grouped.set(k,{card:c,name:c.species||c.name,count:0,roles:new Set()});
  grouped.get(k).count++;
 }
 const rows=[...grouped.values()].sort((a,b)=>key(a.card).localeCompare(key(b.card)));
 const mons=rows.filter(x=>x.card.kind==='pokemon'),energy=cards.filter(c=>c.kind==='energy');
 const flags=[['ドロー',/DRAW/],['検索',/SEARCH_DECK/],['加速',/ATTACH_ENERGY/],['妨害',/LOCK|PREVENT|DISRUPT|OPPONENT|CONFUSION|PARALY|DENY/],['補助',/MOVE_|MODIFY_|BENCH_|COUNTER|SWITCH|EVOLVE|RECOVER/]];
 for(const x of rows){
  const c=x.card,r=runtime.referenceRecord(key(c));
  const effects=c.kind==='pokemon'?[...c.abilities||[],...c.attacks||[]]:[{plan:r?.mainPlan}];
  for(const e of effects){
   const p=e.plan,label=x.name+(e.name?'・'+e.name:'');
   const commands=(p?.commands||[]).join(' ');
   const tags=flags.filter(([,re])=>re.test(commands+' '+(p?.mechanic||''))).map(([role])=>role);
   if(c.abilities?.includes(e)||!['pokemon','energy'].includes(c.kind))tags.push('補助');
   if(/相手.*(?:使えない|トラッシュ|特殊状態)/.test(e.text||''))tags.push('妨害');
   for(const tag of tags)x.roles.add(tag);
   if(!p?.mechanic||(!tags.length&&!['BASIC_ENERGY','VANILLA_DAMAGE'].includes(p.mechanic))||
      (p.mechanic!=='BASIC_ENERGY'&&p.mechanic!=='VANILLA_DAMAGE'&&!/^(DRAW|SEARCH_DECK|ATTACH_ENERGY|DAMAGE)$/.test(commands)))
    unknown.add(label+'（'+(p?.mechanic||'効果なし・未登録')+' の詳細条件）');
  }
 }
 function path(x,seen=[]){
  if(!x||seen.includes(x))return null;
  if(x.card.basic)return [x.name];
  const dive=x.card.abilities?.find(a=>a.plan?.mechanic==='EXCITE_DIVE');
  if(dive&&dive.plan.requiresOpponentStage===undefined){
   const origin=mons.find(y=>y.card.basic&&y.card.prizeCount===3&&y.card.types?.includes('無色'));
   if(origin){links.add(origin.name+' → 特性で'+x.name+'を展開');return [origin.name,x.name];}
  }
  for(const y of mons.filter(y=>y.name===x.card.evolvesFrom)){
   const start=path(y,[...seen,x]);if(start)return [...start,x.name];
  }
  return null;
 }
 const accelerators=mons.filter(x=>path(x)&&x.card.abilities?.some(a=>a.plan?.commands?.includes('ATTACH_ENERGY')&&
  (!a.plan.type||energy.some(e=>e.energyType===a.plan.type))));
 for(const x of mons){
  const c=x.card,line=path(x);
  const units=runtime.energyUnits({...c,energyCards:energy});
  if(line?.length>1&&c.evolvesFrom===line.at(-2))links.add(line.join(' → '));
  for(const a of c.attacks||[]){
   const p=a.plan||{},label=x.name+'・'+a.name;
   if(!line||!Array.isArray(a.cost)||p.costOverride||attackMissing(a.cost,units)){
    excluded.push(label+'（'+(!line?'場に出す経路未確認':p.costOverride?'特殊コスト未確認':'エネ不足 '+(a.cost||[]).join(''))+'）');continue;
   }
   let damage=printedDamageEstimate(a).damage,bonus=0,condition='';
   if(/COPY/.test(p.mechanic)){
    if(p.scope==='ownTopPokemon'){
     const pool=mons.flatMap(y=>(y.card.attacks||[]).filter(b=>b.plan&&!/COPY/.test(b.plan.mechanic)).map(b=>({y,b,d:printedDamageEstimate(b).damage})));
     const best=pool.sort((u,v)=>v.d-u.d)[0];
     if(!best){excluded.push(label+'（コピー先なし）');continue;}
     condition='山札上が'+best.y.name+'なら '+best.b.name;
     damage=pool.reduce((n,v)=>n+v.d*v.y.count,0)/60;
     links.add(label+' → '+condition);
    }else{unknown.add(label+'（コピー先は対戦中に判定）');continue;}
   }
   if(p.mechanic==='ATTACK_DISCARD_FIELD_BASIC'){
    const basics=energy.filter(e=>e.energyType&&!e.isSpecial).length;
    if(!basics){excluded.push(label+'（基本エネなし）');continue;}
    for(const y of accelerators)links.add(y.name+'で加速 → '+label+'のトラッシュに使用');
    bonus+=accelerators.length?95:0;
    condition='場の基本エネを消費';
   }
   if(x.roles.has('加速')&&accelerators.includes(x))bonus+=34;
   if(p.commands?.includes('PLACE_DAMAGE_COUNTERS'))bonus+=40;
   if(p.commands?.includes('SEARCH_DECK'))bonus+=35;
   if(p.mechanic==='NO_NEXT_ATTACK')bonus-=45;
   if(x.roles.has('妨害')&&!damage)bonus+=24;
   const score=Math.round(damage*.62+bonus+Math.min(4,x.count)*17-12*a.cost.length-10*(c.prizeCount||1)-6*(line.length-1));
   routes.push({name:x.name,print:key(c),move:a.name,cost:a.cost,line,damage,condition,score});
  }
 }
 routes.sort((a,b)=>b.score-a.score);
 const axes=routes.filter(r=>r.damage>0).filter((r,i,a)=>a.findIndex(t=>t.line[0]===r.line[0])===i);
 const primary=axes[0],second=axes[1];
 const goals=primary?['展開 '+primary.line.join(' → '),'準備 '+(primary.cost.join('・')||'エネ不要')]:['攻撃経路未確認'];
 const draw=rows.filter(x=>x.roles.has('ドロー')||x.roles.has('検索')).sort((a,b)=>b.count-a.count)[0];
 if(draw)goals.push('手札を整える '+draw.name);
 return {primary,second,goals,alternatives:axes.slice(1,4),routes,excluded,links:[...links],unknown:[...unknown],
  roles:rows.map(x=>({name:x.name,count:x.count,roles:[...x.roles],energy:x.card.kind==='energy'}))};
}

PLAN
cat >/tmp/connect <<'CONNECT'
function planForPlay(input){
 const g=input.observation,own=g?.players?.find(p=>p.id===g.turnPlayer);
 const plan=own?.strategyDeckProfile?.prebattle;
 if(!plan||g.pendingPrizeSelection||g.pendingReferenceChoice)return input;
 const legalActions=input.legalActions.filter(a=>{
  if(a.type!=='attach_energy')return true;
  const target=a.target==='active'?own.active:own.bench[a.target];
  if(!target||target===own.active&&own.bench.length&&target.retreatCost>0)return true;
  return !plan.noAttack.includes(String(target.validationReference?.officialCardId??target.officialCardId));
 });
 return legalActions.length&&legalActions.length!==input.legalActions.length?{...input,legalActions}:input;
}

CONNECT
python3 <<'PY'
from pathlib import Path
p=Path('engine/pokeca_ai_strategy.cjs')
s=p.read_text()
s=s.replace('function deckProfile(cards) {',Path('/tmp/plan').read_text()+Path('/tmp/connect').read_text()+'''
function deckProfile(cards) {
  let analysis;
  if(cards.length===60&&cards.every(c=>c.validationReference?.officialCardId)){
    analysis=analyzeDeck(cards,require('./pokeca_reference_effect_runtime'));
    cards=cards.map(c=>c.kind!=='pokemon'?c:{...c,attacks:(c.attacks||[]).filter(a=>analysis.routes.some(r=>r.print===String(c.validationReference.officialCardId)&&r.move===a.name))});
  }
''')
s=s.replace('  return profile;\n}', '''  if(analysis){
    const noAttack=[],blocked=[];
    for(const c of cards.filter(c=>c.kind==='pokemon')){
      const k=String(c.validationReference.officialCardId);
      if(c.attacks.length||blocked.includes(k))continue;
      blocked.push(k);
      if(!profile.evolutionLines[c.species||c.name]&&!(c.abilities||[]).some(a=>
        /ENERGY|COUNTER|ATTACH|ADRENA/.test(a.plan?.mechanic||'')||/エネルギー/.test(a.text||'')))noAttack.push(k);
    }
    profile.prebattle={primary:analysis.primary?.name,second:analysis.second?.name,noAttack,blocked};
  }
  return profile;
}''',1)
s=s.replace('function chooseTacticalCandidate(input){','function chooseTacticalCandidate(input){\n input=planForPlay(input);').replace('function chooseTeacherProCandidate(input,options){','function chooseTeacherProCandidate(input,options){\n  input=planForPlay(input);')
s=s.replace('const paths=[{name:name(c),attacks:c.attacks||[]','const paths=[{name:name(c),attacks:profile.prebattle?.blocked.includes(String(c.validationReference?.officialCardId))?[]:c.attacks||[]')
s=s.replace('const routes=visible.map(descriptor).concat','const routes=(own.strategyDeckProfile?.prebattle?[]:visible.map(descriptor)).concat')
s=s.replace('const score=axis.damage*','const score=(profile.prebattle?.primary===axis.main?14:profile.prebattle?.second===axis.main?5:0)+axis.damage*')
s=s.replace('module.exports = { rankSearchPool','module.exports = { previewDeck, analyzeDeck, rankSearchPool')
p.write_text(s)
p=Path('scripts/sync-reference-effects.cjs')
s=p.read_text().replace("if(!bundle.slice(bundle.lastIndexOf('window.Pokeca={'))", """if(!bundle.includes('previewDeck:'))bundle=bundle.replace('window.Pokeca={',"window.Pokeca={previewDeck:req('pokeca_ai_strategy').previewDeck,");
if(!bundle.slice(bundle.lastIndexOf('window.Pokeca={'))""")
p.write_text(s)
p=Path('ui/deck-home.js')
s=p.read_text().replace('  function syncOpponentRows() {',"""  function showPlan(){
    $('opponent-plan')?.remove();
    if(blindRandom||!opponentSelect.value||!chosen)return;
    const box=document.createElement('details'),summary=document.createElement('summary');
    box.id='opponent-plan';
    summary.textContent='AIのデッキ解析を見る';
    box.append(summary);
    opponentCurrent.after(box);
    box.addEventListener('toggle',()=>{
      if(!box.open||box.children.length>1)return;
      const row=(title,items)=>{
        const p=document.createElement('p');
        p.textContent=title+'　'+(items.filter(Boolean).join(' ／ ')||'なし');
        box.append(p);
      };
      try{
        const a=window.Pokeca.previewDeck(selectedManifest().decks[1].cards);
        const fmt=r=>r&&r.name+'・'+r.move+'（'+(r.cost.join('')||'エネ不要')+'）'+r.condition;
        row('主力',[fmt(a.primary)]);
        row('第2の軸',[fmt(a.second)]);
        row('序盤',a.goals);
        row('代替候補',a.alternatives.map(fmt));
        row('エネルギー',a.roles.filter(x=>x.energy).map(x=>x.name+'×'+x.count));
        for(const role of ['補助','ドロー','検索','加速','妨害'])row(role,a.roles.filter(x=>x.roles.includes(role)).map(x=>x.name+'×'+x.count));
        row('連携',a.links);
        row('構成上の攻撃候補（場の条件は別途判定）',a.routes.map(fmt));
        row('候補外',a.excluded);
        row('未解析・一部のみ判定',a.unknown);
      }catch(e){row('解析できません',[e.message]);}
    });
  }

  function syncOpponentRows() {""").replace('    opponentList.hidden=blindRandom;', '    showPlan();\n    opponentList.hidden=blindRandom;')
p.write_text(s)

PY
node scripts/sync-reference-effects.cjs
node scripts/build-pwa-release.cjs
cat >research/prebattle-paired.cjs <<'BENCH'
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const loadTournamentDecks=()=>require('./prebattle-input.json').decks;
// Compare the same deck and random stream with policy ownership reversed.
const seats=['ai','you'];

const variant=process.argv[5];
assert(['standard','pro'].includes(variant));
// Use omission modes with the unmodified #500 bundle at ca08f997.
const omission=process.argv[6],profile=process.env.PROFILE_AI==='1';
function engine(dir,contestant=false){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 let code=fs.readFileSync(dir,'utf8');
 // The manual seat normally bypasses automatic search. Enable the same
 // resolver branch for both policies in the comparison VMs only.
 if(contestant){
  const guard="actor==='ai'&&!g.onlineSeatSymmetric";
  assert(code.includes(guard));
  code=code.replaceAll(guard,"(actor==='ai'||actor==='you')&&!g.onlineSeatSymmetric");
 }
 if(omission&&contestant&&dir==='ui/engine.bundle.js')code=require('./search-ablation.cjs')(code,omission);
 if(profile&&contestant){
  ctx.totals={};
  const marker='function chooseTacticalCandidate(input){';
  assert(code.includes(marker));
  const trace=['chooseStrategicCandidate','chooseTreeCandidate','choosePublicNextTurnSafety','chooseMainAttackAttachment','chooseDevelopmentRoute','chooseEarlyPreparationCandidate','chooseRetreatExchange','chooseRepeatedEnergyLookahead','choosePublicCounterBeforeAttack','choosePublicCounterEngine','gustBeforeAttack','prioritizeTargets'];
  code=code.replace(marker,trace.filter(name=>code.includes("function "+name+"(")).map(name=>name+'=profileStep('+name+');').join('')+
   'function profileStep(fn){return function(...args){const t=performance.now();try{return fn(...args)}finally{const d=globalThis.totals;d[fn.name]=(d[fn.name]||0)+performance.now()-t}}}'+marker);
 }
 // Benchmark-only counters. Count eligible trees, not just calls returning
 // immediately. Keep aggregate counts only, including for hidden searches.
 if(contestant&&process.env.COUNT_ROUTES==='1'){
  ctx.routes={tree:0,search:0,reordered:0,gust:0};
  const countAt=(marker,expression)=>{
   if(code.includes(marker))code=code.replace(marker,expression+';'+marker);
  };
  countAt('const urgent=pro&&','globalThis.routes.tree++');
  countAt('const choose=require(\'./pokeca_ai_strategy\').rankSearchPool(candidates','globalThis.routes.search++');
  countAt('return {...input,legalActions:ordered};','if(ordered.some((a,i)=>a!==actions[i]))globalThis.routes.reordered++');
  const gust='if(hit?.exact&&(hit.win||hit.damage>=hp(target)&&hit.prizes>0))return gust;';
  code=code.replace(gust,gust.replace('return gust;', '{globalThis.routes.gust++;return gust;}'));
 }
 vm.runInNewContext(code,ctx);
 return {e:ctx.window.Pokeca,math,ctx};
}
// node research/search-purpose-paired.cjs /path/to/main.bundle.js [shard index] [count] standard|pro
const shard=Number(process.argv[3]||0),count=Number(process.argv[4]||1);
assert(Number.isInteger(shard)&&Number.isInteger(count)&&shard>=0&&shard<count&&count<=24);
const current=engine('ui/engine.bundle.js'),base=engine(process.argv[2],true);
const policyVM=engine('ui/engine.bundle.js',true);

function start(decks,seed,firstPlayer,startingBench={}){
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 current.math.random=rng;
 const e=current.e,b=e.createReferenceValidationMatch({decks},{rng,firstPlayer,startingBench,firstDeck:0});
 assert(b.ok);let game=b.game;
 const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 return {port,state:()=>game,input:id=>e.getAIPolicyOptions(port.getSnapshot(),id)};
}
async function step(m,id,policy,fn){
 // Each contestant uses its own gateway, including search completion.
 const result=await policy.e.chooseAndDispatch(m.port,id,fn);
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));
 return result.aiDiagnostic.decisionMs;
}

(async()=>{
 const decks=await loadTournamentDecks();
 const times=[[],[]],results=[];
 // Keep resolver-inclusive diagnostics separate from policy wall time.
 const counts=[{},{}],gateway=[[],[]],states={};
 for(let i=shard;i<24;i+=count)for(const seat of seats){
  const seed=730011+i*7919;
  const m=start(decks,seed,seats[i%2]);
  const prior=[undefined,undefined];
  const original=base.e.createReferenceValidationMatch({decks,firstPlayer:seats[i%2],firstDeck:0,rng:(x=>()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296))(seed)});
  const profiles=original.game.players.map(p=>p.strategyDeckProfile);
  function resetProfiles(){m.state().players.forEach((p,i)=>{if(p.id!==seat)p.strategyDeckProfile=profiles[i];});}
  resetProfiles();
  for(const vm of [base,policyVM]){
   let x=seed^0x41bc67;
   vm.math.random=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
  }
  for(let j=0;j<600&&m.state().status==='active';j++){
   resetProfiles();const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   const n=Number(id===seat),policy=n?policyVM:base;
   let reason;
   const elapsed=await step(m,id,policy,q=>{
    if(profile)policy.ctx.totals={};
    const cpu=process.cpuUsage();
    const start=performance.now(),choice=variant==='pro'?policy.e.chooseTeacherProCandidate(q,{expired:()=>performance.now()-start>=800,onProgress:(action,detail)=>{reason=detail.reason;}}):policy.e.chooseTacticalCandidate({...q,priorStrategy:prior[n]});
    const receipt=policy.e.getStrategicDecisionReceipt(choice);
    if(receipt){
      const line=receipt.line;
      const destination=line?.main||receipt.plan?.primary?.destination;
      prior[n]=line?{destination,line}:destination?{destination}:undefined;
      if(n&&line)states[line.status]=(states[line.status]||0)+1;
    }
    const ms=performance.now()-start;
    times[n].push(ms);
    if(n&&variant==='pro')states[reason||'unreported']=(states[reason||'unreported']||0)+1;
    if(ms>600||n&&j===76){
     const usage=process.cpuUsage(cpu);
     console.log('SLOW',JSON.stringify({seed,seat,n,j,turn:g.turnNumber,action:choice.type,menu:q.legalActions.length,ms:Math.round(ms),cpu:Math.round((usage.user+usage.system)/1000),stages:Object.fromEntries(Object.entries(policy.ctx.totals||{}).map(([k,v])=>[k,Math.round(v)])),board:q.observation.players.map(p=>[p.active?.name,p.bench.length,p.prizes])}));
    }
    counts[n][choice.type]=(counts[n][choice.type]||0)+1;
    return choice;
   });
   gateway[n].push(elapsed);
  }
  assert.equal(m.state().status,'finished');
  const w=m.state().winner;
  results.push(w==null?'D':w===seat?'W':'L');
  console.log('GAME',shard,seed,seat,results.at(-1));
 }
 // Keep raw samples for pooled percentiles across all workers.
 const stats=times.map(a=>{
  a.sort((x,y)=>x-y);
  return {n:a.length,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};
 });
 if(variant==='standard')assert(Object.keys(states).length);
 console.log('SUMMARY',JSON.stringify({variant,omission,shard,states,routes:policyVM.ctx.routes,counts,results:results.join(''),stats}));
 for(const [metric,groups] of Object.entries({times,gateway}))for(const [seat,a] of groups.entries())
  console.log('SAMPLES',JSON.stringify({metric,seat,ms:a.map(x=>+x.toFixed(3))}));
})().catch(e=>{console.error(e);process.exitCode=1;});

BENCH
cat >tests/prebattle.test.cjs <<'TEST'
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {decks}=require('../research/prebattle-input.json');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca;
const plans=decks.map(d=>E.previewDeck(d.cards));
assert.equal(plans[0].primary.name,'ドラパルトex');
assert.equal(plans[1].primary.name,'タケルライコex');
assert(plans[1].routes.some(r=>r.name==='ラティアスex'));
const noPsi=structuredClone(decks[1]);
const psi=noPsi.cards.find(c=>c.name==='基本超エネルギー');
noPsi.cards.find(c=>c.name==='基本草エネルギー').count+=psi.count;
noPsi.cards=noPsi.cards.filter(c=>c!==psi);
assert(!E.previewDeck(noPsi.cards).routes.some(r=>r.name==='ラティアスex'));
const g=E.createReferenceValidationMatch({decks:[decks[0],noPsi]}).game;
assert(g.players[1].strategyDeckProfile.prebattle.noAttack.includes(noPsi.cards.find(c=>c.name==='ラティアスex').referenceOfficialCardId));
console.log(JSON.stringify(plans));
TEST
node tests/prebattle.test.cjs >research/prebattle-results.json
git rm -f research/inspect.txt research/inspect2.txt
 git restore research/prebattle-error.txt
 git rm research/prebattle-error.txt
git add engine/pokeca_ai_strategy.cjs scripts/sync-reference-effects.cjs ui/deck-home.js ui/engine.bundle.js sw.js research/prebattle-{paired.cjs,results.json} tests/prebattle.test.cjs
git commit -m 'Evaluate registered attack costs before placement and both policies, expose pregame plan and verify tournament decks'
git push origin HEAD:research/prebattle-plan-20261223
