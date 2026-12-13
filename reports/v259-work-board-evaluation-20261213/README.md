# 公開盤面の評価関数修復

54勝46敗版は `4ed83a206167f9c657b5c65f3ff573baca06ea30`、50勝50敗版は `2280d0790126d9e444ceda7aab4c87981058484f`。どちらの実装と生ログもコミットで固定している。この実験の主比較は新しい評価関数と54勝46敗版の `revised`。攻撃準備を追加する `evaluation-tempo` は別の対戦で `evaluation` と比較する。

## 修復した評価

旧版は両陣営のどちらか1体にモデル化できないワザ・特殊エネルギーがあると、バトル場14%、後続14%、進化4%を合計で無効にしていた。既存の部分評価案は他のポケモンを評価できる一方、未知の攻撃能力を0に置いた。今回の候補はワザのダメージが未知なら値を欠損として保持し、独立して確認できる支払い準備度を使う。攻撃役には打点と必要エネルギー、後続には育成の近さ、補助役にはワザの効果を評価する。色指定の未払いと無色の未払いは別に数える。

公開盤面から正規エンジンのコスト、特殊エネルギーの供給単位、支払い可否、変動ダメージ式を使う。バトルポケモンの確定ダメージ・サイドは実際の合法判定と正規プレビューを通した結果だけを使う。ベンチ・進化の見積もりは条件付きの準備度として扱う。手札枚数の増減、サイド差、既存の公開反撃評価を合わせ、勝敗確定の判断は同じ正規ゲートに委ねる。

評価と予測の再利用は同じ判断中の同じ公開盤面、対象、支払い、オプションに限定する。新旧共通で、残り時間が少ない番には次の合法手生成用の時間を先に確保した。1行動5秒、1ターン10秒の合否には、候補生成を含む最初の実測を使う。単体・過去敗戦再検証、10戦、100戦の順で実行し、100戦の初回時間・安全性全合格かつ対応比較で勝率向上を確認できた場合だけ500戦に拡大する。

## 再開

Node 24 でリポジトリ直下から実行。

```sh
node research/teacher-ai/work-board-evaluation-audit-20261213.cjs reports/v259-work-board-evaluation-20261213/regression.json
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-board-evaluation-20261213/ten-manifest.json /tmp/pokeca-board-eval/ten
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-board-evaluation-20261213/hundred-manifest.json /tmp/pokeca-board-eval/hundred
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-board-evaluation-20261213/ablation-manifest.json /tmp/pokeca-board-eval/ablation
```

保存済みの対戦ログは下記のように展開できる。同じ出力先には途中ログがあれば再生して続行する。

```sh
node research/teacher-ai/work-attack-tempo-report-20261213.cjs restore reports/v259-work-board-evaluation-20261213 /tmp/pokeca-board-eval/hundred hundred
node research/teacher-ai/work-attack-tempo-report-20261213.cjs summarize /tmp/pokeca-board-eval/hundred reports/v259-work-board-evaluation-20261213 hundred
```
