# v260 戦略発動率と攻撃評価の再開手順

引き継ぎ元は `8bc93062`。試験版は公開v260のエンジンをNode.jsで読み込み、研究用の候補生成・評価を接続する。合法手の確定と実際の実行は既存ゲートウェイを通す。

## 再現

Node.js 24で、リポジトリ直下から実行する。

```bash
node research/teacher-ai/v260-activation-audit.cjs
node research/teacher-ai/v260-attack-coverage.cjs
node research/teacher-ai/v260-activation-regression.cjs
node research/teacher-ai/v260-strategy-replay.cjs
node research/teacher-ai/v260-stadium-canonical-fixture.cjs
node tests/v260-ai-terminal-safety.test.cjs
node tests/v260-independent-terminal.test.cjs
node tests/parallel04-active-stadium.test.cjs
node tests/parallel04-stadium-evolution.test.cjs
```

```bash
export POKECA_STRATEGY_OUTPUT=test-results/v260-activation-final
node research/teacher-ai/v260-strategy-matches.cjs 10
node research/teacher-ai/v260-activation-results.cjs "$POKECA_STRATEGY_OUTPUT" 10
```

先後と担当を各組で交代する。追加2戦は、同じ出力先で `v260-strategy-matches.cjs 2 10` を実行する。対戦番号と乱数を維持して再比較する。思考時間には合法手生成と選択を含める。Android実機・Worker通信の計測は別途必要。

発動件数は、実行時予算と候補枝の状況に依存する。枝での比較、期限内に枝を完了できなかった場合、実行後のカード移動・きぜつを別に集計する。過去ログからの抽出は元の戦略スコープを維持する。

## 証跡の読み方

- `activation-archive-audit.json` は旧32戦について、元の戦略関数を公開観測と記録済み合法手に適用した結果。
- `activation-five-losses.json.br` は前回の5敗で試験版が実行した全275行動。山札切れは対戦11の78手目にリッチエネルギーで山札が5枚から1枚になり、次の通常ドローで0枚になった。
- `activation-attack-coverage.json` の86はデッキごとのワザ枠の合計。共通の印刷版を一度だけ数えると84。変動、選択、コインは推定または範囲を返し、確定きぜつには正規エンジンの判定を使う。
- `activation-match-archive/development` は攻撃評価の接続後の10戦。`final` はスタジアムの維持・張り替え判断を追加した後の比較と山札切れ再現用の追加2戦。
- 対戦ログはBrotli圧縮。展開例は下記のとおり。

```bash
node -e 'process.stdout.write(require("node:zlib").brotliDecompressSync(require("node:fs").readFileSync(process.argv[1])))' reports/v260-human-strategy-20261213/activation-match-archive/final/0.json.br
```

任意使用型は元の7デッキに採用されていない。偉大な大樹の構築フィクスチャと既存の任意使用型回帰を実行する。採用済みの保存デッキを使った比較には、そのデッキの60枚明細が必要。
