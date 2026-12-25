# プロAIの学習サイクルと独立検証

この変更は #524 の上に積んだ検証用ブランチです。#524 は #522 と #506 を含みます。画面のAI選択、デッキ選択、通信の同期処理は変更しません。PRを作成しただけでは定期実行、D1への書き込み、本番への配信は始まりません。

## 記録と読み分け

- 既存の合言葉認証と共有設定を通過した端末で新しいプロ対戦を開始すると、対戦中は端末内で記録し、対戦終了後に共有用要約を送ります。保存先は既存の pokeca-learning の learning_matches です。容量制限、再送、重複排除、停止設定は #522 の実装を使います。途中から再開した試合では前半の判断が記録されない場合があります。
- プロは schema 2 を使います。engineVersion は pro-cycle-v1 と配信された engine.bundle.js・teacher-pro-worker.js の各SHA-256から計算します。判断規則の互換性を変更するときは、ランタイムと検証側でこの版を合わせて上げます。aiVersion に採用中の方針も反映します。標準の版とは分離し、プロの生の手札・山札順・裏サイド・乱数は記録用入力に渡しません。プロの専用判断は許可した理由コードだけを要約します。
- 人間同士の通信は #524 が両端末で公開情報を再生した schema 3 を利用します。操作、公開盤面、直後の変化は観測事実です。目的は推測と記録し、見えていない選択肢は不明のままとします。投了、引き分け、非互換の版、重複試合を勝敗学習から除外します。
- 認証と版が一致する各ソースの直近48件を読み、目的別に行動、選択肢、サイド増減、対戦結果を集計します。候補は、サイドの優劣とベンチの混み具合が近く、プロに両方の行動が提示されていた局面から抽出します。同じ試合で同じ行動を繰り返しても、同じ条件の勝敗票は1票です。通信で同条件の独立した3試合以上に根拠がある場合だけ優先度に加点します。相関だけで採用しません。
- 今回学習するのは準備行動の順序です。特定カードの名前を規則に含めません。行動先が一意でない場合、攻撃可能な場面、終盤、確定勝利と即敗北回避、既に非公開情報で決めた手、時間切れは上書きしません。プロの通常判断に対する候補であり、標準には適用しません。

## 採否判定

プロは候補と従来版を両方とも完全情報で比較します。標準は候補を渡さず、既存の標準同士を対照として検証します。各24シードで候補の席を交換して48戦ずつ、合計96戦です。両席のサイドを自動取得とします。初期状態と先後は同じペア内で固定し、対戦エンジンの合法手に限定します。試合が完了しない場合や、行動の実行失敗、公開観測への非公開情報の混入、回帰検証の失敗がある場合は処理を止めます。

プロの勝ち越しと実際の判断変更に加え、各ペアの勝敗点を合計した符号検定で片側 p ≤ 0.05 が必要です。中立ペアを除き、同じシードで両席とも勝った場合などを1勝とします。両モードで違法行動0、判断時間p95が950ms以内、時間切れは比較相手より最大1件増までです。標準で候補の影響が出た場合も不採用です。ms は候補生成と公開安全確認を済ませたあとの判断時間、totalMs はそれらを含む時間です。対戦エンジンの実行はNode上で、スマホ実機の速度とは異なります。

## Dotの再集計

リポジトリ直下で Node 22.13 以降を使います。管理用トークンは不要です。

```sh
node research/shared-learning/pro-review.mjs
node tests/pro-cycle.test.mjs
node tests/ai-pro-private-observation.test.cjs
node tests/online-learning.test.mjs
node tests/learning-client-integration.test.mjs
node scripts/build-pwa-release.cjs --check
python tests/test_pro_learning_browser.py
python tests/test_online_learning_browser.py
```

ブラウザテストには Playwright と Chromium が必要です。必要に応じて CHROMIUM_EXECUTABLE で実行ファイルを指定します。通信テストの実DBはメモリ上のSQLiteです。プロのブラウザテストは配信情報とAPI応答をローカルで再現し、実際のブラウザの対戦操作から終了後の送信内容を確認します。

pro-review ディレクトリには検証専用の大会デッキ対戦ログを収録しています。training.jsonl はドラパルトex／ヨノワールとタケルライコex／ファイアローexの4戦分です。比較はゲッコウガex対Nのゾロアークexとゲッコウガex同士を用い、学習用の2デッキと重複させていません。本番の匿名要約にはデッキ識別情報がないため、任意の実利用デッキとの重複までは照合できません。プロと標準の比較明細は pro.jsonl と standard.jsonl です。再集計は採用処理に接続しません。

## 管理者用の自動処理（本番では未起動）

独立検証と別途の運用承認を受けてから、既存DBの5テーブルと learning_policy_profiles、既存の合言葉、LEARNING_DB、LEARNING_ENABLED を確認します。新しいDBや有料サービスは不要です。既存の無料プランでのみ使用し、追加課金が生じる環境では起動しません。検証を行う管理端末だけに CLOUDFLARE_ACCOUNT_ID、POKECA_D1_ID、対象D1に限定した CLOUDFLARE_API_TOKEN、POKECA_FREE_D1=1、非公開の絶対パス POKECA_EVIDENCE_DIR を設定します。アプリ、PR、ログにトークンを入れません。無料設定は管理者の確認値で、課金状況を自動取得するものではありません。

管理端末で node research/shared-learning/pro-cycle.mjs を実行すると読み取りとローカル検証のみ行います。--watch を付けると端末が起動している間、各処理終了後に24時間待って再評価します。承認後に限り、POKECA_PRO_APPROVAL=enabled と --activate の両方を指定すると、再検証にも合格した候補だけを既存の learning_policy_profiles と approved_learning_policy に登録します。保存済みの試験結果ファイルを読み込んで承認する経路はありません。管理端末で対戦を実行し、同じ候補と基準版を確認してから承認を条件付きで更新します。競合や承認取り消し時は上書きしません。既存の方針を試合開始時に固定し、試合途中の切り替えはしません。取得失敗時は基礎AIを使います。

停止時は管理端末の記録ディレクトリに PAUSE を置きます。進行中の試合後に止まり、停止中は登録しません。未完の検証は再開時に同じシードで最初から測定します。処理に失敗した場合は終了し、承認済み方針を保持します。再起動後も同一基準版・同一候補に対する完了済みの検証を繰り返しません。別の候補が生まれれば新しい検証を行います。

## 同条件の再測定

このPRの初回測定では、ローカルで生成した8戦のうち先頭4戦が揃った時点で候補を固定しました。後続4戦は候補生成にも勝率比較にも含めていません。プロの24組すべてで、席を交換すると候補側と旧版側が1勝ずつでした。行動変更だけを強さの改善として数えません。

以下は独立検証用です。ローカルで96戦を再度実行します。対戦時間はCPU負荷で変動し、制限時間によって選択や勝敗も変化し得ます。通常の管理処理では候補と旧版の組に対してシードを決定し、同じ重みの再試行による偶然の採用を防ぎます。

```sh
work=$(mktemp -d)
cp research/shared-learning/pro-review/{candidate-id.txt,training.jsonl} "$work/"
node research/shared-learning/pro-review.mjs > "$work/report.json"
for mode in standard pro; do
  node -e 'const mode=process.argv[1],r=require(process.argv[2]);console.log(JSON.stringify({mode,start:925000,candidate:mode==="pro"?r.analysis.candidate:null}))' "$mode" "$work/report.json" |
    node research/shared-learning/pro-batch.mjs > "$work/$mode.jsonl"
done
node research/shared-learning/pro-review.mjs "$work"
```
