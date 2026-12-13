# WORK AI対戦比較 2026-12-13

引き継ぎ地点は `5175c50c305675efcdeecf9a246ea6d533861767`。この実験は正規エンジンの Node 実行で、公開アプリの配信ファイルには変更を加えていない。旧版は引き継ぎ地点の先生AI。新旧双方に公開盤面の終局ゲートを共通適用する。

## 再開

リポジトリ直下で Node 24 を使用する。マニフェストには大会成績の出典、公式レシピのハッシュ、印刷IDと枚数、先攻、担当、乱数シードが入っている。

```sh
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-public-race-20261213/smoke-manifest.json /tmp/v259-work-smoke
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-public-race-20261213/ten-manifest.json /tmp/v259-work-ten
```

同じ出力先を指定すると完了済み対戦をスキップし、途中データがあれば記録済みの全操作を正規エンジンで再生して再開する。各判断の合法手、選択理由、探索評価、行動前の当事者視点、行動後の公開盤面が記録される。保存済みの `.json.br` は Brotli 圧縮した対戦証跡。

## 10戦からの修正と100戦の再開

10戦は5勝5敗。第8試合の敗戦（0始まり）を再生し、手札が少なく攻撃できない場面で、エネルギー消費なしのにげるから手札補充ワザにつなげる経路を追加した。同じ試合では、後続から基本エネルギー2枚を使うと主力のエネルギーを残して1枚取れた。山札が少ない場面に限って手札をすべて捨てるワザより優先するよう修正した。どちらも記録盤面で正規エンジンのプレビューを使用して確認した。

```sh
node research/teacher-ai/work-public-race-match-20261213.cjs reports/v259-work-public-race-20261213/hundred-manifest.json /tmp/v259-work-hundred
node research/teacher-ai/work-public-race-report-20261213.cjs /tmp/v259-work-hundred reports/v259-work-public-race-20261213 hundred
```

シードごとに新旧のデッキ担当と先後を交差させた4戦を行う。100戦は25組、7種類の大会入賞デッキを使用する。10戦と100戦のシードは重複しない。正式に完了した対戦だけが勝敗に入る。各手の候補生成と判断を計測し、5秒または同じ番の合計10秒超過は未完了として記録する。公開情報の差し替え監査に失敗した対戦も同様に扱う。AndroidとブラウザWorkerの計測は対象外。
