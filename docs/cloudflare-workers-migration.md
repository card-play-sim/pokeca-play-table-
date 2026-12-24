# Cloudflare Workers への配信移行手順

目的: 公開範囲を「誰でもアクセスできる」状態から「許可した人だけ」に切り替える。

## 目標構成

- 公開場所: Cloudflare Workers（静的サイト配信、アプリ本体は今まで通り静的ファイル）
- アクセス制限: 合言葉ロック（Workers の入口で合言葉をチェックし、合わない人はアプリのファイルを一切取得できない）。当初予定の Cloudflare Zero Trust Access は、有効化にクレジットカード登録が必須だったため見送り、カード不要のこちらに切り替えた。
- GitHub: プライベートリポジトリ
- デプロイ: mainブランチにマージされると GitHub Actions がテスト（PWAリリース整合性チェック＋配信物の全件指紋照合）を通過したものだけを Workers へ自動デプロイ

## このPRで用意したもの

- `wrangler.toml` — Workers の設定（名前 `pokeca-play-table`、配信フォルダ `dist/`、未知のパスはアプリ画面へ返す＝今の GitHub Pages と同じ挙動）。秘密情報は入れていない。
- `scripts/build-workers-dist.cjs` — 配信物を `dist/` に組み立てるスクリプト。Pages版で欠けて問題になった `data/effect-extensions/compiled.json` と `data/deck-building/` の3ファイル（catalog.json / m7-official-image-extension.json / official-import-verified-extension.json）を含む必須ファイル一式を集め、アプリの更新チェックと同じ「51件の指紋照合」を通過しないと失敗する。Workers の上限（20,000ファイル・1ファイル25MiB）も検査する。手元検証では 86ファイル・合計40.1MiB・最大11.8MiB で合格。
- `.github/workflows/deploy-cloudflare-workers.yml` — main への push で上記チェックを通してから `wrangler deploy` するワークフロー。Cloudflare の資格情報は GitHub Secrets（`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）参照のみで、値そのものはリポジトリに入れない。
- `.gitignore` に `dist/` を追加。

このPRをマージしても、Secrets を設定するまではデプロイは失敗するだけで、本番（GitHub Pages）には一切影響しない。

### 合言葉ロックの追加（続くPRで用意したもの）

- `worker/gate.js`（新規）— 配信入口の合言葉チェック。合言葉は Workers の Secret `GATE_PASSWORD` で持ち、リポジトリには値を入れない。詳細と設定手順は「4. アクセス制限（合言葉ロック）」を参照。
- `wrangler.toml` — Worker 本体（`main = "worker/gate.js"`）と静的アセットの binding（`ASSETS`、`run_worker_first = true`）を追加。全リクエストがゲートを通ってから配信物に届く。
- `tests/workers-gate.test.cjs`（新規）— ゲートの再発防止テスト。配信物を組み立てたうえで、合言葉なしでは全ファイルが拒否されること、合言葉で入れること、ログイン後のクッキーで PWA の更新チェック（51件の指紋照合）がそのまま通ること、合言葉変更で全クッキーが無効になることを確認する。

## 切り替え手順（このPRのマージ後）

### 1. Cloudflare 側の準備（管理画面）

1. Cloudflare ダッシュボード → Workers & Pages → 対象アカウントの「workers.dev サブドメイン」を確認する（URLは `https://pokeca-play-table.<サブドメイン>.workers.dev` になる）。
2. My Profile → API Tokens → Create Token → テンプレート「Edit Cloudflare Workers」を選び、対象アカウントだけに絞って発行する。

### 2. GitHub 側に Secrets を登録

リポジトリ Settings → Secrets and variables → Actions に2件を登録する（値は画面上でのみ入力し、チャットやファイルに書かない）。

- `CLOUDFLARE_API_TOKEN`: 上で発行したトークン
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare ダッシュボードのURLや Workers の概要画面に表示されるアカウントID

### 3. 初回デプロイと動作確認

1. このPRがマージされると自動デプロイが走る（失敗したら Actions のログで Secrets 未設定などを切り分ける）。
2. workers.dev のURLを開き、次を確認する:
   - アプリが開き、「更新を完了できませんでした」が出ない（＝51件の検証が通っている）
   - 保存済みデッキ・カード検索・公式コード取り込みが動く
   - 通信対戦の接続ができる

### 4. アクセス制限（合言葉ロック）

仕組み: 配信の入口（`worker/gate.js`）が全リクエストを先に受け、合言葉クッキーを持たないリクエストにはアプリのファイル（HTML/JS/JSON）を一切渡さない。ページを開いた人には日本語の合言葉入力画面が出る。合言葉が合えばクッキーが発行され、30日間はそのまま使える。クッキーの中身は合言葉そのものではなく合言葉から作った署名なので、合言葉を変えると既存のクッキーは全部無効になり、全員が新しい合言葉を入れ直す形になる。

1. 合言葉を決め、Workers の Secret に登録する（値は画面上でのみ入力し、チャットやファイルに書かない）。
   - ダッシュボード: Workers & Pages → `pokeca-play-table` → Settings → Variables and Secrets → Add → Type: Secret、名前 `GATE_PASSWORD`、値に合言葉。
   - コマンド: `npx wrangler secret put GATE_PASSWORD`（対話入力）。
2. **重要: Secret を登録するまではロックはかからず、今まで通り誰でも開ける状態のまま**である。初回デプロイ（このゲートを含むPRのマージ）の直後に必ず登録し、登録が済むまでは「身内限定になった」と案内しないこと。登録すると自動で新しい版が配信され、その時点からロックが効く。
3. 確認する:
   - シークレットウィンドウ等で開き、合言葉入力画面が出ること。合言葉なしではアプリのファイルが取れないこと（画面が開けないこと）。
   - 合言葉を入れるとアプリが開き、「更新を完了できませんでした」が出ないこと（＝ログイン後のクッキーで51件の検証が通っている）。
   - 間違った合言葉では入れないこと。
4. 合言葉を変えたいとき: 手順1と同じ方法で新しい値を登録し直すだけ。全員（ホタさんも）次に開いたときに新しい合言葉を入れ直す。友達には新しい合言葉を別途伝える。
5. クッキーの期限（30日）が切れた場合の復旧: インストール済みアプリはキャッシュで開くことがあるが、更新チェックが失敗して「更新を完了できませんでした」と出ることがある。その場合はブラウザで `https://pokeca-play-table.<サブドメイン>.workers.dev/__gate/login` を直接開いて合言葉を入れ直せば、以後は通常に戻る。

### 4.5 Pages 配信への合言葉ロック追加（2026-12-24 追加の決定）

経緯: Workers の住所（`*.workers.dev`）がホタさんの通常の Chrome でだけ ERR_FAILED で開けなかった（シークレットタブ・アプリ内ブラウザ・pages.dev は正常。QUIC オフ／プリロードなし／セキュア DNS オフ／5G 回線でも再現し、Chrome 側に残った記録が原因と切り分け）。そこで、本命の住所を Pages（`https://pokeca-play-table.pages.dev/`）に移し、同じ合言葉ロックを Pages 側にも付けることにした。

仕組み: ゲートの実体は Workers と共通の `worker/gate.js`。`scripts/build-pages-dist.cjs` が Workers と同じ配信セットを組み立てたうえで、`worker/gate.js` を `dist/_worker.js` にコピーする（Pages の advanced mode）。Pages には Workers の `not_found_handling = "single-page-application"` が無いので、未知のパスの画面遷移はゲート側でアプリの土台（index.html）にフォールバックする（ファイルの 404 はそのまま返す）。

Pages プロジェクトの設定（ダッシュボード → Workers & Pages → `pokeca-play-table`（Pages））:

1. Settings → Builds & deployments → Build command を `node scripts/build-pages-dist.cjs` に、Build output directory を `dist` にする。
2. Settings → Environment variables → Production と Preview の両方に、暗号化変数 `GATE_PASSWORD`（値＝合言葉）を登録する。**登録するまではロックはかからず公開状態のまま**なので、ビルド設定の変更と同じ作業の中で必ず登録する。
3. Deployments → 最新デプロイを Retry して新しい設定で配信し直す。
4. 確認する（手順4の3と同じ観点＋ Pages 住所で）:
   - クッキーなしでは合言葉入力画面に送られ、アプリのファイルが取れないこと。
   - 合言葉でアプリが開き、「更新を完了できませんでした」が出ないこと。
   - ホタさんの通常の Chrome で開けること（今回の引っ越しの目的そのもの）。

### 5. 後片付け（忘れると穴が残る）

当初の計画では Pages プロジェクトを削除する予定だったが、手順4.5で Pages が本命の住所になったため、代わりに **Workers 側（`*.workers.dev` の配信）を止める**。GitHub Pages（手順6）も従来どおり止める。どちらも、Pages 住所でホタさんの通常の Chrome と友達の iPhone の確認が済んでから行う。

### 6. GitHub Pages を止める

1. リポジトリ Settings → Pages → Build and deployment の Source を「None」にする（サイトが止まる）。
2. `.github/workflows/deploy-play-table-pages.yml` は、止めた後に別PRで削除する（このPRではまだ触らない。本番が Pages の間は必要）。
3. 公開URLを叩く検証ワークフロー（verify-published-pwa / published-mobile-browser など）は Pages 停止後に失敗するようになるので、同じタイミングで Workers のURLへ差し替えるか無効化する。

### 7. 友達への案内

新しい Pages のURL（`https://pokeca-play-table.pages.dev/`）と合言葉を送り、ホーム画面への追加し直しと、初回の合言葉入力を案内する。保存済みデッキはURLごとに保存されるため、新しいURLでは0件からになる（デッキコードで移せる）。

### 8. リポジトリのプライベート化（最後に行う）

Settings → General → Danger Zone → Change repository visibility → Make private。

## プライベート化の影響

- **GitHub Pages は止まる**（無料プランでは非公開リポジトリから Pages を公開できない）。手順6で先に止めるので実質同じだが、順番を逆にすると Pages が先に落ちる。必ず Workers＋Access の確認が終わってから行う。
- **GitHub Actions の無料枠が月2,000分になる**（公開リポジトリでは標準ランナーは実質無料）。このリポジトリにはワークフローが約180本あり、push のたびに多数が走るため、**今の使い方のままだと2,000分を使い切る可能性が高い**。プライベート化の前に Settings → Billing → Usage で現在の月間使用量を確認し、不要なワークフローの整理（無効化）とセットで判断すること。今回の実測では GitHub API の回数制限で使用量を取得できなかったため、未確認として扱う。
- **Cloudflare 側の Git 連携への影響**: Pages プロジェクトは GitHub App 経由でこのリポジトリだけに接続されている。非公開リポジトリでも Cloudflare の Git 連携自体は動作する（App のインストールは公開範囲の変更後も残る）が、本移行後は Pages プロジェクトを削除するので影響はない。Workers へのデプロイは App ではなく API トークン方式なので、非公開化の影響を受けない。
- **その他の影響**: リポジトリや Issue への公開リンクは、メンバー以外開けなくなる。既存のフォーク（もしあれば）は残り、非公開化では消えない。アプリの利用（対戦・AI）には影響しない。

## 戻し方

切り替え後に問題が出たら: GitHub Pages の Source を元に戻し（リポジトリが公開の間だけ可能）、`deploy-play-table-pages.yml` を再実行すれば旧URLが復活する。プライベート化した後に戻す場合は、先にリポジトリを公開に戻す必要がある。
