set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
grep -nE 'function energyUnits|DEFERRED_COPY|COPY_ATTACK|SPECIAL_ENERGY|EXCITE_DIVE' engine/pokeca_reference_effect_runtime.cjs |cut -c1-320 > research/inspect.txt
grep -A32 'function energyUnits' engine/pokeca_reference_effect_runtime.cjs >> research/inspect.txt
git grep -n 'strategyDeckProfile' engine/ | grep -v strategy.cjs |cut -c1-220 >> research/inspect.txt
git add research/inspect.txt
git commit -m 'Inspect shared energy and copy semantics'
git push origin HEAD:research/prebattle-plan-20261223
