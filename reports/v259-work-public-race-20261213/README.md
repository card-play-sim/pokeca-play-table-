# WORK AI対戦比較 2026-12-13

引き継ぎ地点は `5175c50c305675efcdeecf9a246ea6d533861767`。この実験は正規エンジンの Node 実行で、公開アプリの配信ファイルには変更を加えていない。旧版は引き継ぎ地点の先生AI。新旧双方に公開盤面の終局ゲートを共通適用する。

## 再開

リポジトリ直下で Node 24 を使用する。マニフェストには大会成績の出典、公式レシピのハッシュ、印刷IDと枚数、先攻、担当、乱数シードが入っている。

```sh
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-public-race-20261213/smoke-manifest.json /tmp/v259-work-smoke
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-public-race-20261213/ten-manifest.json /tmp/v259-work-ten
```

同じ出力先を指定すると完了済み対戦をスキップし、途中データがあれば記録済みの全操作を正規エンジンで再生して再開する。各判断の合法手、選択理由、探索評価、行動前の当事者視点、行動後の公開盤面が記録される。保存済みの `.json.br` は Brotli 圧縮した対戦証跡。
