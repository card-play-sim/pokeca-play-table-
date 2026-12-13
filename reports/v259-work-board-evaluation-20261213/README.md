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

## 10戦と回帰試験

評価関数のみの候補は4勝6敗。攻撃80回対74回、サイド29枚対32枚。初回計測の最大は1行動1.675秒・1ターン7.610秒で、時間超過と未完了は0。単体・既存回帰32件と専用監査8件は合格した。旧版の11敗から抽出した42局面では、評価関数だけの候補が比較基準から3手変え、攻撃準備を追加した場合はさらに5手が変わった。局面ごとの行動変更は勝率評価に含めない。

同じ公開盤面への予測・遷移・候補生成を繰り返す監査では、キャッシュの有無で返り値が一致した。再実行手順は以下。

```sh
node research/teacher-ai/work-board-evaluation-cache-audit-20261213.cjs reports/v259-work-board-evaluation-20261213/cache-audit.json
```

## 攻撃準備処理の個別比較

評価関数を揃え、前回の攻撃準備処理を足す場合と足さない場合を別の10戦で比較した。追加側は5勝5敗。変更されたのは手札補充よりサイド取得を優先した2手で、次ターン準備と山札回復による選択変更はなかった。行動最大1.803秒、ターン最大9.480秒、時間超過0。42の記録局面で個々の処理を直接比較すると、攻撃・山札側で5件、準備単体で0件の代替が得られた。合法手の変更は確認できたが、勝率上昇を確認できる処理はなかったため、主比較の候補には統合しなかった。

10戦の実ログでは新しいキャッシュが3,947件を再利用した。残りの照会と双方の行動時間分布は `ten-timing.json` に記録した。
