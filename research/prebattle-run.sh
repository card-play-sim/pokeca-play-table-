set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
{ grep -nE 'energyUnits ?=|function energyUnits|DEFERRED_COPY|COPY_ATTACK|SPECIAL_ENERGY|EXCITE_DIVE' engine/pokeca_reference_effect_runtime.cjs |cut -c1-300
grep -A25 -E 'energyUnits ?=|function energyUnits' engine/pokeca_reference_effect_runtime.cjs || true
git grep -n 'strategyDeckProfile' engine/ | grep -v strategy.cjs |cut -c1-200
node -e "let rs=require('./data/effect-extensions/compiled.json').records;console.log([...new Set(rs.flatMap(r=>[r.category==='energy'?r.mainPlan?.mechanic:null,...(r.attacks||[]).map(a=>/COPY/.test(a.plan?.mechanic)?JSON.stringify(a.plan):null)]))])"
} > research/inspect2.txt
git add research/inspect2.txt
git commit -m 'Record supported runtime mechanics'
git push origin HEAD:research/prebattle-plan-20261223
