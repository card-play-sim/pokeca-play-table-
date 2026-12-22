set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
trap 'if [ $? -ne 0 ]; then git add -f research/prebattle-error.txt; git commit -m "Report validation failure"; git push origin HEAD:research/prebattle-plan-20261223; fi' EXIT
exec 2>research/prebattle-error.txt
echo $GITHUB_RUN_ID >&2
python3 <<'PY'
from pathlib import Path
p=Path('engine/pokeca_ai_strategy.cjs')
s=p.read_text()
s=s.replace("const tags=flags.filter","const tags=c.kind==='energy'?[]:flags.filter").replace("if(/相手.*(?:使えない|トラッシュ|特殊状態)/.test(e.text||''))tags.push('妨害');","""if(/相手の(?:手札|ポケモン|バトルポケモン)[^。]*(?:使えない|トラッシュさせる|特殊状態)/.test(e.text||'')||
      /FORCE_SWITCH|HAND_LOCK|ITEM_LOCK|RETREAT_LOCK/.test(commands+' '+p?.mechanic))tags.push('妨害');
   if(c.kind!=='pokemon'&&/相手の手札|おたがいのプレイヤーは、それぞれ.*手札/.test(r?.text||r?.mainText||''))tags.push('妨害');""")
s=s.replace("const effects=c.kind", "const effects=c.kind")
s=s.replace("if(p.scope==='ownTopPokemon'){", """if(p.scope==='publicCopy'&&p.publicScope?.startsWith('own')&&p.publicScope.endsWith('Bench')){
     // Take the required group label from the verified move text.
     const group=a.text?.match(/「([^」]+)」/)?.[1];
     const pool=mons.filter(y=>group&&y.name.startsWith(group)&&path(y)&&(y!==x||y.count>1))
       .flatMap(y=>(y.card.attacks||[]).filter(b=>b.plan&&!/COPY/.test(b.plan.mechanic)).map(b=>({y,b,d:printedDamageEstimate(b).damage})));
     const best=pool.sort((u,v)=>v.d-u.d)[0];
     if(!best){unknown.add(label+'（ベンチのコピー先未確認）');continue;}
     condition='ベンチの'+best.y.name+'から '+best.b.name;
     damage=best.d;
     links.add(label+' → '+condition);
    }else if(p.scope==='ownTopPokemon'){""")
s=s.replace("damage=pool.reduce((n,v)=>n+v.d*v.y.count,0)/60;", """const expected=new Map();
     for(const v of pool)if(!expected.has(v.y))expected.set(v.y,v.d*v.y.count);
     damage=[...expected.values()].reduce((n,v)=>n+v,0)/60;""")
s=s.replace("if(!target||target===own.active&&own.bench.length&&target.retreatCost>0)return true;", """if(!target)return true;
  if(target===own.active&&own.bench.length&&target.retreatCost>0&&
     !input.legalActions.some(m=>m.type==='retreat')&&
     (target.energyCards||[]).length<target.retreatCost)return true;""")
s=s.replace("const all=visible.map(c=>({name:name(c),from:c.evolvesFrom||null,","const all=(profile.prebattle?[]:visible).map(c=>({name:name(c),from:c.evolvesFrom||null,")
s=s.replace("const paths=[{name:name(c),attacks:profile.prebattle?.blocked.includes(String(c.validationReference?.officialCardId))?[]:c.attacks||[],steps:0,held:true}];","""const current=c.evolutionCards?.at(-1)||c;
   const registered=profile.prebattle?.moves[String(current.validationReference?.officialCardId)];
   const paths=[{name:name(c),attacks:registered?(c.attacks||[]).filter(a=>registered.includes(a.name)):c.attacks||[],steps:0,held:true}];""")
s=s.replace("profile.prebattle={primary:analysis.primary?.name,second:analysis.second?.name,noAttack,blocked};","""const moves=Object.fromEntries(cards.filter(c=>c.kind==='pokemon').map(c=>[String(c.validationReference.officialCardId),c.attacks.map(a=>a.name)]));
    profile.prebattle={primary:analysis.primary?.name,second:analysis.second?.name,noAttack,moves};""")
s=s.replace("const noAttack=[],blocked=[];","const noAttack=[],blocked=[];")
s=s.replace("const score=Math.min(350,estimate.damage)*","const score=(profile.prebattle?.primary===route.name?8:profile.prebattle?.second===route.name?3:0)+Math.min(350,estimate.damage)*",1)
s=s.replace("require('./pokeca_reference_effect_runtime'));\n    cards=cards.map", "require('./pokeca_reference_effect_runtime'));\n    cards=cards.map")
s=s.replace("const moves=Object.fromEntries(cards.filter(c=>c.kind==='pokemon').map(c=>[String(c.validationReference.officialCardId),c.attacks.map(a=>a.name)]));","""const moves={};
    for(const c of cards){
      if(c.kind!=='pokemon')continue;
      const k=String(c.validationReference.officialCardId);
      if(!c.attacks.length||c.attacks.length!==require('./pokeca_reference_effect_runtime').referenceRecord(k).attacks.length)moves[k]=c.attacks.map(a=>a.name);
    }""")
s=s.replace("if(!plan||g.pendingPrizeSelection", "if(!plan?.noAttack?.length||g.pendingPrizeSelection")
s=s.replace("profile.prebattle?.moves[","profile.prebattle?.moves?.[")
s=s.replace("const all=(profile.prebattle?[]:visible)", "const all=(profile.prebattle?[]:visible)")
p.write_text(s)
PY
node --check engine/pokeca_ai_strategy.cjs
node scripts/sync-reference-effects.cjs
node scripts/build-pwa-release.cjs
cat >> tests/prebattle.test.cjs <<'EXTRA'
assert(!plans.some(a=>a.roles.some(x=>x.energy&&x.roles.includes('加速'))));
assert(plans[1].links.some(x=>x.includes('きょくらいごう')));
assert(plans[1].excluded.some(x=>x.includes('アイシクルループ')));
assert(plans[1].routes.some(x=>x.name==='ファイアローex'));
const catalog=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const entry=(r,count)=>({name:r.deckName,category:r.category,referenceOfficialCardId:r.officialCardId,count});
const flexible=catalog.find(r=>r.mainPlan?.mechanic==='ENERGY_LEGACY_PRIZE_REDUCTION');
const base=noPsi.cards.find(c=>c.name==='基本草エネルギー');
const sample=structuredClone(noPsi.cards);
sample.find(c=>c.name===base.name).count--;
sample.push(entry(flexible,1));
assert(!E.previewDeck(sample).routes.some(r=>r.name==='ラティアスex'),'one flexible unit cannot pay two symbols');
sample.find(c=>c.name===base.name).count--;
sample.push({...psi,count:1});
assert(E.previewDeck(sample).routes.some(r=>r.name==='ラティアスex'),'one basic plus one flexible unit');
const copy=catalog.find(r=>r.facts?.basic&&r.attacks?.some(a=>a.plan?.scope==='ownTopPokemon'));
if(copy){
 const source=copy.attacks.find(a=>a.plan?.scope==='ownTopPokemon');
 const fixture=structuredClone(decks[1].cards);
 fixture.find(c=>c.name===base.name).count--;
 fixture.push(entry(copy,1));
 for(const type of source.cost.filter(t=>t!=='無色')){
  const basic=catalog.find(r=>r.facts?.basicEnergyType===type);
  fixture.find(c=>c.name===base.name).count--;
  fixture.push(entry(basic,1));
 }
 assert(E.previewDeck(fixture).routes.some(x=>x.move===source.name&&x.condition.includes('山札上')));
}

EXTRA
node tests/prebattle.test.cjs > research/prebattle-results.json
git add tests/prebattle.test.cjs engine/pokeca_ai_strategy.cjs ui/engine.bundle.js sw.js research/prebattle-results.json
git rm --ignore-unmatch -f research/prebattle-error.txt
git commit -m 'Resolve copy targets, separate basic energy from acceleration and validate current evolution routes'
git push origin HEAD:research/prebattle-plan-20261223
