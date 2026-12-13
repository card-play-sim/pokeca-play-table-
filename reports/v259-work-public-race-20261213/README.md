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

## 結果

| 段階 | 強化版の成績 | 判断の最大 | 1ターンの最大 |
| --- | --- | --- | --- |
| 初回 | 1勝0敗 | 0.940秒 | 1.680秒 |
| 修正前の比較 | 5勝5敗 | 1.389秒 | 6.727秒 |
| 修正後・未使用乱数 | 54勝46敗 | 1.510秒 | 8.660秒 |

100戦の7,378手はすべて正規エンジンで処理できた。25組の対応を保った両側の符号反転検定は p＝0.25。今回の成績は強化版が上回ったものの、安定した勝率向上を確認できる差ではなかった。強化版が先攻では29勝21敗、後攻では25勝25敗。タケルライコex／ファイアローex担当では3勝11敗、フーディン／ドデカバシ担当では12勝4敗だった。

46敗の内訳は相手のサイド取り切り31件、ポケモン切れ8件、山札切れ7件。全46件で実際に木探索した別の合法手を記録し、うち5件では同じ盤面からサイド取得や手札補充に向かう具体的な手順を確認した。これらの手順は勝利を保証しない。

100戦中、エネルギーを払わないにげるからの手札補充ルートを7回、山札を温存できるきぜつを3回選んだ。次ターン準備の専用判定は、100戦で最終選択を変更した記録が0回だった。先行10戦では、1回の特性で自分と相手が同時にきぜつし、自分がサイド2枚を取るルートを1回選んだ。

手札・山札・裏向きサイド・乱数状態を変えた入力監査は100戦中160局面で一致。過去16局面の追加再生では勝ちと判定した6件と負けと判定した1件が正規エンジンの終局と一致し、9件は未確定だった。最後の1体の自己きぜつで敗北した履歴は、時間切れ経路でもその手を選ばずに番を終えた。勝利ターン予測19件、攻撃予測16件、次ターン準備14件も再実行した。

`hundred-summary.json` が全対戦の集計、`hundred-losses.json` が46敗の分析、`hundred-*.json.br` が生ログ。再開コマンドは同じ場所にある完了済み Brotli 証跡を読み込み、対応する対戦を再実行せずに復元する。

## 終局・敗戦局面の監査の再実行

```sh
git fetch origin verify/v259-independent-20261212
git show 095180d28a4c3491aaa5865c61d8db37a0f836ad:research/ai-verification/fixtures/v259-knockout-privacy.json > /tmp/v259-work-audit-decks.json
git show 095180d28a4c3491aaa5865c61d8db37a0f836ad:research/ai-verification/fixtures/historical-knockouts.json.gz > /tmp/v259-work-audit-cases.json.gz
node research/teacher-ai/work-public-race-audit-20261213.cjs /tmp/v259-work-audit-decks.json /tmp/v259-work-audit-cases.json.gz reports/v259-work-public-race-20261213/ten-8.json.br
```
