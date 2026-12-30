# 詳細盤面の検証証拠 → 既存の共有学習へ
## 変更の範囲
- 既存の同一端末アーカイブと tactical Worker を再利用。行動種別ごとに最大8箇所、各最大2代替を同一盤面・2乱数シナリオで比較する。未比較の行動は判定済みとしない。正確な再現ができない場合・利益と損失が混在した場合は学習材料にしない。
- 実測の相対的な優劣を、効果・対象の役割・必要エネルギー・盤面条件の12個の公開数値特徴、理由コードと2シナリオの利益差（サイド、反撃、育成など）だけに圧縮する。盤面・手札・山札・カード名・生の対戦IDは補足に含めない。
- 既存の通常ログ送信を待たせない。保存済みの試合に限り同じ認証・同じD1内の補足テーブルへ1回送信。リロード後も保持・再送可能。同じ試合/端末の重複は格納せず、元ログは変更しない。合言葉、同一オリジン、対戦中送信停止、合計32KB/試合、350MB総容量を維持。新規DBや別の承認処理は作らない。
- 管理端末側の既存 recent→analyze→proposal→assess→install に補足を結合する。補足の到着も入力ハッシュに反映。候補だけで承認せず独立対戦の実際の手の改善を検証する。標準AIは既存方式維持。
## 移行（未実施）
本番DBの変更はしていない。既存の無料 D1 に `worker/learning-exact-evidence.sql` を実行する加算・再実行可能な移行（新しいDBではない）。正常確認後のみ `LEARNING_EXACT_ENABLED=1` を有効化。移行や設定がない間は元の記録・学習経路を維持。テーブル存在を管理端末で確認できなければ旧経路を継続し監査に記録。実DBでの保存と読み出し、利用量の確認が必須。試合を手動で削除する運用では、関連補足の削除・バイト会計も含める。
## 実測
- 元の自然対戦固定盤面から実際の Worker が相対改善1ペアを抽出、候補2規則から実際の選択を改善。学習に使用した固定盤面であり独立対戦の証明ではない。
- 実際の大会デッキ16行動の自然対戦（seed 99401）で4判断をサンプル、比較5件（相対悪化2・同等3、ほか候補なし1）。現行手が良い2件の根拠を抽出。既存通常記録5689バイト、補足242バイト。既存の認証受け口から模擬D1にそれぞれ1件登録し、同じ承認処理が4候補を生成した。独立対戦検証中、正式採用なし。
- 模擬D1の移行2回、元ログの不変性、認証、異端末拒否、非公開項目拒否、重複防止、総容量と1試合容量の超過停止、クライアント自動送信、対戦中停止、候補化をテスト済み。
- Node実module Workerの固定盤面テスト合格。既存Node保存・通信・方針テスト合格。Chromiumの実ファイルがローカルに存在しないため実ブラウザの移行テストは既存CIに追加（未確認）。追加課金・実D1書込・本番反映なし。

### Follow-up: exhaustive move comparison (research)
The previous two-alternative probe produced four confirmations of incumbent
moves, not evidence of naturally occurring mistakes. The exact archive worker
now compares the raw legal menu using the existing resumable reviewPosition,
two alternatives per worker invocation, retaining compact oriented witnesses
before advancing the cursor. A completed comparison does not imply that all
moves can be ranked; unsupported or conflicting branches remain unknown.
Observed bad incumbent moves are retained before confirmations of good moves
under the same pair/count/byte bounds. Eight positions are sampled from both
earlier and later board contexts using prize pressure and board occupancy,
not fixed turns/card names. Neither approval nor the database layout changes.
An archived natural regression fixture compared all 7 alternatives in 4
chunks; one guarded bad-move witness was eligible and the exact worker model
selected the expected improved alternative. This is a regression, not an
independent adoption result. Real-D1 activation still requires the migration
and existing authorization; no production change has been made.

### Positive application-path integration regression (18:20 JST)
The latest full-menu comparison also completed 30 alternatives over four
positions from two genuine tournament-deck simulated matches (158 actions),
finding one actual incumbent error and three compact proof pairs in total.
Both records and supplemental proofs were stored through the real API and
isolated SQLite/D1 adapter; the real proposal generated six context rules.
Independent 10-game comparison (seeds 46492160–46492164, paired seats,
different tournament decks): 779 actions, zero changed decisions, zero
illegal actions, zero timeouts, 5–5, p95 468.492/467.806 ms. No adoption;
a new independent diagnostic found 27 source mismatches and 2 missing targets.
This is not evidence of increased strength. All 32 jobs on 3775fef passed.

A separate integration regression in exact-archive-connection.test.mjs
now exercises the entire positive and negative path in one isolated database:
actual measured archive Worker evidence → actual API save → actual
read/propose → actual guarded SQL install → authenticated manifest →
pin on next match → actual engine legal dispatch → save/reopen pin.
The acceptance benchmark intentionally uses a **synthetic test double**
to trigger the accept branch; its results are not actual game evidence.
The reject fixture was blocked, the in-progress match remained unchanged,
the next session chose the measured better alternative and persisted the
policy on restoration. This proves technical wiring separately from
independent candidate quality and production-D1 activation, both still pending.

### 次の自然対戦検証：対象の偏りと適用不可能な候補の修正

- 端末と研究側で共通の比較対象抽出を使用。1種類の行動ばかりが先に選ばれる問題を解消し、行動種別・行動者・盤面の状況を分散する。対戦結果やカード名で抽出しない。
- 実運用の変更不可条件（攻撃可能・終端・山札残量・保護された判断など）と、学習候補を生成する条件を共通化。全合法候補の測定自体は維持し、適用できない比較を正式候補にしない。非公開情報を参照した判断等の実行側保護も維持。
- 候補上限16件内で、独立した複数試合から支持された候補を単発の比較より優先。承認条件・無料DB・圧縮形式は変更しない。
- 自然対戦からの候補を、別デッキ・別シードの評価に回す。合成例の成功は実戦採用実績に含めない。

実対戦由来の再検証（c6e1913）: 大会デッキ6試合の282合法代替手を比較（実際の選択より良い、候補として安全な代替の証拠13件、全方向の圧縮証拠28ペア）。別の1試合は時間節約のため未完了で除外。既存の認証APIを通し隔離DBに6試合と6補足が保存され、56仮説のうち上限16規則の候補が生成された。未学習デッキの10戦（seed 83165966–83165970、席反転）、662行動・5勝5敗・選択変更0・違法0・候補側p95 860.81ms（候補探索込み1155.07ms）、従来側p95 959.89ms（探索込み1317.30ms）、タイムアウト15対17。採用0、次戦は従来版。並列測定値で実機速度とは別。

次の修正:
- 端末内では実際の悪手を優先して保持していたが、補足データと候補生成でその区別が消えていた。既存の補足データに選択された悪手のペア番号のみを任意で保持する（数字の配列、最大32、後方互換）。新規テーブルや別経路なし。不正番号は拒否し、実際のミスについて独立試合での支持を優先して候補を並べる。これは優先度の変更であり自動採用の証明ではない。
- 異なるシードでの改善だけでなく、実際に候補を使ったデッキが2種類以上で改善することを採用条件にする。同一デッキの2シードだけの改善は広い適用の証明にしない。
