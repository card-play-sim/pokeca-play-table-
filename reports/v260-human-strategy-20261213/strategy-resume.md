# v260 先生AIの戦略統合・再開手順

公開v260の基準は `741b99f1edf0b020369222fbfd9736a0a33e0d41`。対戦は保存済み大会入賞デッキと正規エンジンを使い、各組で初期乱数と先攻側を固定して試験版と現行版の担当を交代する。固定デッキの対戦は使わない。

## 再現

リポジトリ直下で Node.js 24 を使用する。

```bash
for script in stadium-purpose-audit tree-before-lock lock-continuity-audit lock-release shared-development stadium-canonical-fixture; do
  node "research/teacher-ai/v260-${script}.cjs" || exit
done
node tests/v260-ai-terminal-safety.test.cjs
node tests/v260-independent-terminal.test.cjs
node research/teacher-ai/v260-strategy-replay.cjs
```

```bash
export POKECA_STRATEGY_OUTPUT=test-results/v260-strategy
node research/teacher-ai/v260-strategy-matches.cjs 1 0
node research/teacher-ai/v260-strategy-matches.cjs 9 1
node research/teacher-ai/v260-strategy-report.cjs 10
```

対戦プログラムの引数は実行試合数と開始番号。中断時は最後の完了ファイルを確認し、未完了の番号から再実行する。比較を再現するときは新規ディレクトリを使い、実測時間の揺れを検証結果に残す。10戦のうち未完走を含む組がある場合、追加の組は `2 10` で実行できる。元の不合格も集計に含める。

## 保存した対戦記録

`strategy-match-archive/before` は統合直後、`guard` は低価値な反復エネルギー移動を除外した版、`final` は手札からの進化を正規エンジンで検証してサイド取得を狙う処理を加えた版。各 `.json.br` は Brotli 圧縮済みの対戦記録。以下で任意のログを展開できる。

```bash
node -e 'process.stdout.write(require("node:zlib").brotliDecompressSync(require("node:fs").readFileSync(process.argv[1])))' reports/v260-human-strategy-20261213/strategy-match-archive/final/0.json.br
```

思考時間には合法手の生成と選択を含む。物理AndroidやブラウザーWorkerの起動・通信は計測対象外。主力・後続の準備指標は、手元の情報で評価できるワザとエネルギーに限る。別指標として初回のサイド取得可能な攻撃、または90以上の確定ダメージを持つ攻撃の番を集計する。

100戦への判定では、先頭10戦の完走・時間基準に加え、担当交代の組成績とサイド取得を確認する。100戦で勝敗が改善し、組単位の両側符号検定で5%未満となった場合に500戦へ進む。比較に使用した条件と不合格もログに残す。
