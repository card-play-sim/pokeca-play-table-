# Cloudflare Workers への配信移行手順

目的: 公開範囲を「誰でもアクセスできる」状態から「許可した人だけ」に切り替える。

## 目標構成

- 公開場所: Cloudflare Workers（静的サイト配信、アプリ本体は今まで通り静的ファイル）
- アクセス制限: Cloudflare Zero Trust Access（許可したメールアドレス＋メールで届く数字コードでのログイン）
- GitHub: プライベートリポジトリ
- デプロイ: mainブランチにマージされると GitHub Actions がテスト（PWAリリース整合性チェック＋配信物の全件指紋照合）を通過したものだけを Workers へ自動デプロイ

## このPRで用意したもの

- `wrangler.toml` — Workers の設定（名前 `pokeca-play-table`、配信フォルダ `dist/`、未知のパスはアプリ画面へ返す＝今の GitHub Pages と同じ挙動）。秘密情報は入れていない。
- `scripts/build-workers-dist.cjs` — 配信物を `dist/` に組み立てるスクリプト。Pages版で欠けて問題になった `data/effect-extensions/compiled.json` と `data/deck-building/` の3ファイル（catalog.json / m7-official-image-extension.json / official-import-verified-extension.json）を含む必須ファイル一式を集め、アプリの更新チェックと同じ「51件の指紋照合」を通過しないと失敗する。Workers の上限（20,000ファイル・1ファイル25MiB）も検査する。手元検証では 86ファイル・合計40.1MiB・最大11.8MiB で合格。
- `.github/workflows/deploy-cloudflare-workers.yml` — main への push で上記チェックを通してから `wrangler deploy` するワークフロー。Cloudflare の資格情報は GitHub Secrets（`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）参照のみで、値そのものはリポジトリに入れない。
- `.gitignore` に `dist/` を追加。

このPRをマージしても、Secrets を設定するまではデプロイは失敗するだけで、本番（GitHub Pages）には一切影響しない。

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

### 4. アクセス制限（Zero Trust Access）

1. Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted。
2. ドメインに Workers のURLのホスト名（`pokeca-play-table.<サブドメイン>.workers.dev`）を指定。
3. ポリシー: Allow / Include → Emails → 許可するメールアドレス（ホタさんと友達）を列挙。ログイン方法は One-time PIN（メールに届く数字コード）。
4. セッション有効期間は最長（1か月）にすると、入れ直しの手間がほぼなくなる。
5. シークレットウィンドウ等で開き、許可していない状態では中身が見えないこと、許可アドレスでは入れることを確認する。

### 5. Cloudflare Pages 側の後片付け（忘れると穴が残る）

今の `pokeca-play-table.pages.dev` はこのままだと公開され続ける。Workers 側の確認が済んだら、Cloudflare ダッシュボードで Pages プロジェクト `pokeca-play-table` を削除する（または同じ Access をかける）。削除が確実。

### 6. GitHub Pages を止める

1. リポジトリ Settings → Pages → Build and deployment の Source を「None」にする（サイトが止まる）。
2. `.github/workflows/deploy-play-table-pages.yml` は、止めた後に別PRで削除する（このPRではまだ触らない。本番が Pages の間は必要）。
3. 公開URLを叩く検証ワークフロー（verify-published-pwa / published-mobile-browser など）は Pages 停止後に失敗するようになるので、同じタイミングで Workers のURLへ差し替えるか無効化する。

### 7. 友達への案内

新しい workers.dev のURLを送り、ホーム画面への追加し直しと、初回のメールコードログインを案内する。保存済みデッキはURLごとに保存されるため、新しいURLでは0件からになる（デッキコードで移せる）。

### 8. リポジトリのプライベート化（最後に行う）

Settings → General → Danger Zone → Change repository visibility → Make private。

## プライベート化の影響

- **GitHub Pages は止まる**（無料プランでは非公開リポジトリから Pages を公開できない）。手順6で先に止めるので実質同じだが、順番を逆にすると Pages が先に落ちる。必ず Workers＋Access の確認が終わってから行う。
- **GitHub Actions の無料枠が月2,000分になる**（公開リポジトリでは標準ランナーは実質無料）。このリポジトリにはワークフローが約180本あり、push のたびに多数が走るため、**今の使い方のままだと2,000分を使い切る可能性が高い**。プライベート化の前に Settings → Billing → Usage で現在の月間使用量を確認し、不要なワークフローの整理（無効化）とセットで判断すること。今回の実測では GitHub API の回数制限で使用量を取得できなかったため、未確認として扱う。
- **Cloudflare 側の Git 連携への影響**: Pages プロジェクトは GitHub App 経由でこのリポジトリだけに接続されている。非公開リポジトリでも Cloudflare の Git 連携自体は動作する（App のインストールは公開範囲の変更後も残る）が、本移行後は Pages プロジェクトを削除するので影響はない。Workers へのデプロイは App ではなく API トークン方式なので、非公開化の影響を受けない。
- **その他の影響**: リポジトリや Issue への公開リンクは、メンバー以外開けなくなる。既存のフォーク（もしあれば）は残り、非公開化では消えない。アプリの利用（対戦・AI）には影響しない。

## 戻し方

切り替え後に問題が出たら: GitHub Pages の Source を元に戻し（リポジトリが公開の間だけ可能）、`deploy-play-table-pages.yml` を再実行すれば旧URLが復活する。プライベート化した後に戻す場合は、先にリポジトリを公開に戻す必要がある。
