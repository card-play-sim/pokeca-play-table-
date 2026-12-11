# Teacher AI

PR #420 recovered the teacher research sources from the project Library. The original file hashes were unavailable. Its browser experiment passed live hidden cards into the search. The public AI Pro policy uses the normal player observation and legal policy menu instead.

The browser Worker combines the recovered board evaluator with the existing public same-turn MCTS in `engine/pokeca_ai_strategy.cjs`. Rollouts sample candidate sequences with their own deterministic stream. The engine's public previews supply legal development sequences and a public retaliation estimate. Private draws, private responses and unresolved coin outcomes are outside the preview model. The earlier full-information bridge remains available as research source.

| Feature | Normal AI Pro status |
| --- | --- |
| Public board evaluation, reserve readiness and visible evolution | Active |
| Public MCTS for ordered preparations, including deterministic effects and energy movement | Active |
| Public retaliation and prize exchange estimates | Active |
| End turn and resource conservation | Legal alternatives in the public strategy |
| Full-information teacher bridge, consensus and separate threat/target/prize-route modules | Research source |
| Hypothetical unknown card distributions and stochastic card-effect rollouts | Pending |

Run from the repository root.

```sh
node --test research/teacher-ai/*.test.cjs tests/ai-pro-turn-budget.test.cjs
AI_BENCHMARK_AUDIT_ONLY=1 node tests/ai-strength-benchmark-real.cjs
node scripts/sync-reference-effects.cjs --check
node scripts/build-pwa-release.cjs --check
node research/teacher-ai/teacher-public-benchmark.cjs 4
```

The benchmark downloads the exact official deck lists and compares the public AI Pro against the live standard tactical policy under paired starting conditions. Use Node 24 with `NODE_USE_ENV_PROXY=1` when the environment requires its HTTP proxy. The optional second argument is a match offset divisible by four. Each group of four shares one setup seed while crossing seat and first player. Keep any offsets used for tuning out of the independent evaluation. The `--holdout` flag uses independently sourced tournament decks, a separate seed series and a separate artifact directory. The script writes compressed per-match receipts and summaries under `artifacts/teacher-public/`. Node timing includes menu generation and policy computation. Browser timing also includes Worker transport and startup in the Pro turn budget.
