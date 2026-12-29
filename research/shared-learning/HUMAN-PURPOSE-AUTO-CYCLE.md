# 自然なプロAI判断からの自動学習（研究専用）

正規大会デッキを使い、プロAIの実際の選択・判断根拠・直前盤面をローカルに保存する。試験用の悪手を人為的に入力した制御テストは実測と混ぜない。

1. 学習と検証の大会デッキ・seedを分離。学習前に行動種類ごとに標本を固定する。
2. 保存盤面から全合法候補を正規エンジンで比較。途中経過を小分けに保存し、再開後も同じ盤面から続行。
3. 悪手の代替を全候補と再比較する。明確な好手と相対改善だけが確認された未確定の仮説を別集計する。戦略ガードの拒否を回避しない。
4. 各候補を別の大会デッキ・未学習seedで単独検証。全候補で好手、違法・悪化・保留・時間切れなし、異なる2デッキで完走・変更が確認された候補のみ、次の**研究対戦**に適用する。未合格なら元のAI。
5. 実験用モデルは既存の本番承認スキーマに通らない。D1・通信・課金・配信設定へのアクセスなし。

リポジトリルートで実行（保存フォルダはリポジトリ外の新規ディレクトリ）。途中終了後は同一の設定で再実行する。別版・別設定の保存物は再利用しない。

```sh
TRAIN_PAIR=0 TRAIN_SEEDS=91231,91232 HOLDOUT_SEEDS=95831,95832 NEXT_SEED=95833 SAMPLE_LIMIT=3 node research/shared-learning/human-purpose-auto-cycle.mjs ../local-pro-cycle
```

`TRAIN_TYPES`、`CAPTURE_LIMIT`、`SAMPLE_LIMIT`で事前の標本範囲を設定できる。`HOLDOUT_LIMIT=0`（既定）で検証対戦を完走。正数の打切り試験は資格を付与しない。ローカル記録のexact rootは共有用の記録ではないので、公開やD1への送信は禁止。公開する証跡は件数・判定理由・公開特徴のみ。

## Dot初回実測（旧研究エンジン bbe6243 / #570ベース）

4大会デッキ、自然4戦の事前選定21場面、元の選択の全合法代替78件を比較。好手2、悪手3、保留16。悪手はスタジアム使用・グッズ検索・攻撃順。すべての代替が比較上の確定好手ではなかった。相対優越かつ別候補による明確な劣後が未観測・ガード許可の仮説2件を生成。別デッキの2seed×各候補、144判断（いずれも途中打切り）、変更1、改善0、悪化1、違法0、候補資格0。次の独立研究戦は不採用モデルを外して53手完走、変更0、違法0。

悪化例（seed 95831 2T）は、検索グッズより、主力でないバトル場への悪エネ手張りを優先し、色付き必要コストを減らせなかった。一般条件で拒否するガードを追加し、固定盤面で阻止を確認した。旧戦略版の資格証拠は再利用不可。最新main #571の統合後、既存の固定2改善維持・誤適用阻止、今回の新しい誤適用阻止、学習再開および #571回帰を再検証。旧研究版の対戦数値は最新mainの実測と混同しない。

現時点で自然な好手への変更を正式に証明した候補はない。追加課金・本番反映なし。

## Device decision connection (public-plan-v4)

The original review worker only enumerated human turns; it also evaluated a
fresh public teacher guess, not the Pro choice actually played. The mobile
recorder now retains bounded receipt flags **locally**, and the resumed review
worker includes a deterministic evenly distributed sample of at most 32 normal
AI decisions per finished match (in addition to human moves). It checks the
canonical recorded action, observation and exact legal menu before a trial.
The shared match payload and its 32 KiB limit do not change.

A hypothesis comes from previous completed reviews on other deck fingerprints.
Freeze its training deck set; compare the actual recorded Pro choice with the
alternative under common artificial random scenarios and all legal alternatives.
A full-good alternative and a strictly relative improvement are distinct.
Relative improvement is eligible only when the complete menu has no known
strictly better alternative, with all remaining unknowns explained by modeled
tradeoffs (not lack of coverage, unsupported effects, incomplete continuation,
or disagreement). A rule may be applied only after at least two independent
completed matches with improvements on two training-disjoint AI deck
compositions, no regression, unknown changed action, illegal move or unmatched
receipt. No rule was approved merely from two good moves in one match.

On the normal mobile next-match refresh, the existing approved runtime can pin
the verified device-only model if no approved shared server policy is present.
The standard AI, existing D1 approval process and server model schema remain
unchanged. The pin can be restored from the same device's existing battle
save; imported JSON is not a source of the pin. In-battle model changes are
prohibited. Terminal/private decisions and a bounded decision-time screen
remain protected. The new proof stays in IndexedDB; it is never sent to D1.
Existing shared DB profile delivery remains authoritative. Cross-device
propagation of this new exact local proof is **not** implemented here.

Reproduction: node tests/human-purpose-device-runtime.test.mjs (exact replay
and separately labeled positive-control runtime pin), node
tests/human-exact-worker-resume.test.mjs (actual module worker AI/human review).
The proof in the runtime positive control is injected solely to exercise the
load/pin/restore contract and is not an actual approved policy.

Measured on the previous exact synthetic tournament captures: seed 55721
turns 8 and 10 each improve the actual incumbent in both continuation
scenarios. All 10 and 7 alternatives respectively were compared, with zero
strictly dominating alternatives; the remaining mixed cases (4 and 1)
are tradeoffs. Both are relative-good, not universal-best, and are from the
same match. Seed 20151 turn 18 remains blocked. New natural games
97141–97144 (four genuine tournament decks, three completed and one partial)
audited 136 Pro decisions, no changed choices, zero illegal actions or timeouts.
This does not qualify the rule for independent-deck adoption.

### Follow-up (public-plan-v5)

The live Pro worker now reserves a small portion of the existing decision
budget for a pinned device policy; it does not extend the deadline. Fallback
to a device policy requires an authenticated 204 (no approved server policy),
not an authentication or server error. The exact 55721 examples actually
shared an unmeasured energy route versus a basic Energy that advances the
typed cost on the **same** primary evolution-line target. Generate
`typed_main_route` evidence for that shared purpose, instead of treating the
pre-evolution's cheapest printed attack as the real goal. Preserve role,
target, public threat, and terminal/private guards. This is a hypothesis
until independent deck validation, not automatic broad adoption. On the
four newer games, 21 attachment decisions gave no additional change
(19 context mismatches, one resource guard, one no legal destination).
Two new bad-move hypotheses (search→draw, search→attachment) were tested on
other tournament pairs: 146 decisions, zero changes/illegal actions/timeouts
(two complete and two partial). The qualification gate remains unsatisfied.
