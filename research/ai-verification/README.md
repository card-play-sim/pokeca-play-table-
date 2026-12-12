# v259 独立対戦検証

基準は公開版v259の `70d73c24a6cc3e8acc441c50eff51a4f056068ae`。比較エンジンのSHA-256は `669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e`。`index.html`、エンジン、モバイルUI、AIプロWorker、Service Workerを公開URLと照合済み。対戦実行は基準エンジンの合法手列挙と実行ゲートを通る。AI本体と配布ファイルを編集する工程はない。

## 実行

リポジトリルートでNode 24以上を使用する。HTTPプロキシが必要な環境では `NODE_USE_ENV_PROXY=1` を付ける。

```sh
node research/ai-verification/compare.cjs --games 1000 --plan-only --out artifacts/v259-1000
node research/ai-verification/compare.cjs --games 1000 --out artifacts/v259-1000
node research/ai-verification/compare.cjs --candidate /path/to/candidate-checkout --games 1000 --out artifacts/candidate-1000
node research/ai-verification/compare.cjs --control standard --games 8 --out artifacts/standard-smoke
node research/ai-verification/compare.cjs --saved-decks /path/to/pokeca-deck.json --games 1000 --out artifacts/saved-candidate
```

既定の比較相手はv259 AIプロ。候補は別チェックアウトの `ui/engine.bundle.js` と `ui/teacher-pro-worker.js` を取り込み、ハッシュ付きで実行フォルダに固定する。v259の `chooseTeacherProCandidate` とWorker盤面評価のインターフェースを前提とする。候補を標準AI経路で評価する場合は `--candidate-mode standard` を指定する。対戦効果の違いを含む改善版の検証には、候補版自身での別の実エンジン検証も必要になる。

5つの大会入賞デッキを公式レシピと印刷版で照合する。デッキビルダーから書き出した `{schemaVersion:1,deck}` または `{decks:[...]}` を受け取り、アプリの保存デッキ検証と同じ `matchEntries` を通す。エンジン側でも各席の60枚と印刷版別枚数を再照合する。組み合わせは同型戦を含む。1シードにつき同じデッキ配置で先攻と候補担当席を4通り交差する。開発に使ったシードと評価用シードを分ける場合は、別の `--seed` と別の出力先を使う。

CPU枠に合わせた並列ワーカーが各試合を一度ずつ処理する。`--jobs` で上書きできる。プランにデッキ、シード、検証コード、基準・候補ハッシュを記録する。同じコマンドで再実行すると合致する試合レシートを再利用する。強制終了後に `.run.lock` が残った場合は、ファイル内のPIDが停止済みであることを確認してからロックを削除し、同じ引数で再開する。

## 判定と証跡

- `summary.json` に合法手通過数、完走と停止、先後・デッキ別成績、ターン累積時間、非公開情報監査、きぜつ・サイド交換を保存する。試合不完走、非公開情報の差分または個体IDの露出、候補の10秒超過があれば終了コードは1になる。
- `matches/*.json.gz` に観測盤面、合法候補、選択・理由、計算できた候補評価と将来盤面、実行結果、次の担当ターン、勝敗を保存する。探索で同条件のスコアが得られていない候補は理由とともに `null` を記録する。保存デッキの実行フォルダはローカルに保管する。
- 確定勝利候補は公開プレビューでダメージ・きぜつ・勝利が確定した単純な効果に限定する。同じターンに勝ち切った場合は見逃し集計から分離する。即敗北を観測し、最後の1体の任意の自己きぜつは回避可能と記録する。副作用や未知のカードを伴う手は確定扱いしない。色の合わない手張り、攻撃を失う有償交代、盤面上の利得を確認できないサポートはレビュー対象とする。
- 自分の山札順、相手の手札と山札、裏向きサイド、実戦乱数を別々に変え、固定の探索条件で観測・合法候補・両方の選択を比較する。公開済みサイドや解決中の選択を含む局面はこの差し替えテストの対象外。別途、相手のサイド取得時に履歴へ残る個体IDを監査する。該当IDを候補へ渡す前に検証側で除き、公開v259の公平性ゲートには不合格を記録する。
- Nodeの対戦では同一エンジン・合法ゲートでポリシーを比較する。Android相当の検証はChromiumのPixel 5エミュレーションとCDP CPUスロットリングで実際のUIとWorkerを計測する。物理端末は別の証跡として扱う。

```sh
node research/ai-verification/compare.cjs --replay-dir /path/to/teacher-public \
  --evidence-report reports/ai-pro-public-100-20261211.json --out artifacts/historical-audit
node --test research/ai-verification/verification.test.cjs
```

Chromiumの回帰は、別のシェルで `python -m http.server 8765 --bind 127.0.0.1` を起動した上で次を実行する。

```sh
CHROMIUM_EXECUTABLE=/usr/bin/chromium POKECA_AI_CPU_THROTTLE=4 \
  POKECA_AI_CPU_PLAN=artifacts/v259-1000/plan.json \
  python tests/test_saved_opponent_selection_browser.py
```

## WORK候補の受領後

候補の別チェックアウトを指定し、同じ出力先で順番に実行する。10戦は先攻と担当席を交差させた2組と、担当席を入れ替える1組。両ポリシーの先攻回数は5回ずつ。100戦以降は4条件がそろった組を使う。後続段階は同じプランの合格済み前段階を要求し、先に終わった試合レシートを再利用する。

```sh
node research/ai-verification/replay.cjs --candidate /path/to/work-checkout
for stage in 10 100 500 1000; do
  node research/ai-verification/compare.cjs --candidate /path/to/work-checkout \
    --stage "$stage" --out artifacts/work-qualification || break
done
```

`--plan-only` を各コマンドの比較側に追加すると、試合を開始せずにステージの計画を確認できる。独立資格判定は、試合前に候補バンドルの未加工 `getAIPolicyOptions` を記録済み条件で検査する。基準v259の生の観測に残る露出数は候補の露出判定と別に記録する。本対戦のルールと合法ゲートは基準エンジンに固定し、既知のカード個体IDは双方のポリシー入力から除く。候補のブラウザやWorker独自の入出力変更は別の実機能検証の対象になる。

### 再現データと判定

- `fixtures/v259-knockout-privacy.json` は8試合のデッキ、開始シード、先攻、合法手の列、元レシートのハッシュと26件の露出位置を固定した。非公開のサイド個体IDそのものは再現データに書き出していない。旧版での26件再現、候補の生観測への露出、公開きぜつイベントの保持、観測・合法メニューの一致、固定探索条件での行動一致を個別に検査する。
- `replay.test.cjs` は未変更のv259で露出検査に失敗することと、テスト専用の境界対照で識別子を除去すると同じ検査に通ることを確認する。境界対照の合格をWORK候補の合格として記録しない。
- `fixtures/historical-knockouts.json.gz` はハッシュ照合した過去600戦から抽出した16件。最後の1体の任意の自己きぜつ1件、攻撃による相手側だけの複数きぜつ4件、特性による双方の複数きぜつ11件。実行時の手、ターン、きぜつ内訳と、再判定用の公開盤面と、合法ゲートを通して同じ状態に到達する記録済みの手順を収録する。
- 確定勝利候補を見送ってそのターンに勝った場合、確定勝利の見逃しには含めない。実際に選んだ手と結果を参照し、同一ターンでの手順選択を検討できる。未完走時は最終判断を保留する。
- 悪手発生率は合法実行された判断を分母とし、「確定勝利をそのターン中に逃した」または「回避可能な最後の1体の自己きぜつ」がある判断を数える。色の合わない手張り、有償交代、盤面上の利得を確認できないサポートは要レビューとして別集計。攻撃継続率の分母は、攻撃した後に次の自分の番が観測された回数。分子は、その次の番でも合法に攻撃した回数。合法攻撃が候補に出たターンで実際に攻撃した割合も別集計する。勝率・サイド交換効率・平均／中央値／P95／最大の思考時間と合わせて出力する。

```sh
node --test research/ai-verification/verification.test.cjs research/ai-verification/replay.test.cjs
node research/ai-verification/historical-replay.cjs
```
