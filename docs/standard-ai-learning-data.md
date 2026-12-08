# Standard AI learning data contract (#414)

The standard AI does not update itself during play. Finished-match learning exports are a durable evidence source, not automatic labels. A recorded winner does not prove that an earlier move was correct.

- Each decision has a stable ID, policy/build ID, exact redacted input, legal menu, selected action, actual branch reason and trace. Missing reasons remain null.
- Outcomes are separate from input features: matched research execution, immediate prize changes, next observed own-turn state metrics, terminal reward, and terminal cause.
- Full private execution state is included only in finished match exports, as an initial checkpoint and forward state changes. It is forbidden as policy input. Live random coin outcomes may be external; observed transitions are not a guarantee of counterfactual reproducibility.
- Human or independent engine verification adds a preferred legal action and reason in annotation (status verified). Unreviewed rows are never treated as correct answers.
- Split complete matches and deck groups into tuning and holdout sets before evaluation. Do not split individual decisions randomly; related matches/near-identical decks must stay together. Deck fingerprint is a grouping hint, not proof of a disjoint archetype.
- Run scripts/replay-standard-learning.cjs against old and candidate bundles, examine changed decisions and reason codes, then verify legal alternatives through the real engine on identical starting state and controlled external RNG. Preserve failed cases as regression fixtures.
- Report misplay categories, regressions and results by deck and first/second player. Only adopt a new standard policy after independent match validation. No automated live learning or changes to training AI.
