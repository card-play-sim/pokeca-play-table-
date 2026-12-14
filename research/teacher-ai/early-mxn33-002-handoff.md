# EARLY-MXN33-002 — 序盤修正・検証係 引き渡し（2026-12-15 JST）

判定：研究候補の指定範囲の検証合格、公開反映係へ提出可能。公開・main統合は未実施。

## 基準と対象
- main基準: b9a09435cee5f3fb7b27da6b9f8b784f76ef0778
- 正式修正コミット: b01fe5d0ae5a5d01928a5b6cf4cd7b0237c59aa9
- 速度検証時の研究ブランチ先端: b10a992fdaedbfcfc4da83ed014edce657664beb
- ブランチ: research/ai-early-mxn33-002
- 提出直前の照合: main遅れ0、先行8、同ブランチ名のPR検索0件。統合時に最新main・既存PR・競合を再確認。
- 対象ログ: match-mxn33due-egyfbmvfhd 第8ターン付近。手札・山札・印刷ID等の不明情報は合成設定、完全再現ではない。

## 修正内容・取り込み対象
正式修正コミットの4ファイルのみが実行コード・配信生成物の差分。
- engine/pokeca_ai_strategy.cjs: 先生AIの確定勝利を妨げない無料スタジアム検索判断。公開観測・自分のデッキ構成の既知情報を使用。
- engine/pokeca_reference_effect_runtime.cjs: AIの合法な自分の山札検索選択処理で進化準備を優先。非公開情報を方策に渡さない。共有ランタイムなので他班の修正との競合に注意。
- ui/engine.bundle.js: 上記同期。
- sw.js: PWAキャッシュハッシュ同期。
研究用スクリプト2件と一回限りのActions定義2件は証跡・生成用。公開版へそのまま取り込む必要なし。反映係は正式修正コミットの対象差分を使用し、最新main上で必要な生成物同期を行う。既存PRがあれば再作成しない。

## 検証証跡
- 研究段階回帰11/11、合法性違反0、実戦想定2/2、時間切れ代替判断合格。https://github.com/card-play-sim/pokeca-play-table-/blob/6f2852f27a40c24b957f990bcee475d1a429bcfb/research/teacher-ai/early-mxn33-002.cjs
- 再現（研究時点のチェックアウトで実行）: node research/teacher-ai/early-mxn33-002.cjs 。このスクリプトは未適用の基準にパッチを当てる設計であり、正式適用済みブランチでそのまま再実行しない。
- 正式組立・構文・生成物一致・PWA整合・既存v260確定勝利/即敗北/時間制限/標準AIルーティング: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49416894602 （成功）
- 正式コードSHA（Git blob）: strategy 346903221aefe462ac90a9c54d3289a0074e6872; runtime 77b93ebe7aa056709cf7b44335054d9d18046362; bundle 85ef0af26c9e86ce322cf3c96167cd97c5b4c7f9; sw 5330f96f366d39688fcf8bffcc54800ecf23bade。GitHub読み戻し一致。
- 速度: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49417301604 （成功）、成果物 https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49417301604/artifacts/16820202957
- Pixel 5 Chromiumエミュレーション、CDP CPU 4x制限、実Workerと実UIのWorker制御関数、合成盤面4件。物理Androidではない。全UI対戦ではなく抽出した制御関数による部分対戦。Worker自体のCPU速度が物理端末相当と校正されたわけではない。
- 実測思考時間（合法手生成とWorker起動を含む、ms）: base 最大308.7/累積496.9、log 342.8/615.9、logReorder 341.4/615.8、win 305.8/305.8。合計13判断。最大0.3428秒・累積最大0.6159秒、時間超過0。行動解決を含む総実時間は別指標。
- 4/4初期判断が合法・元入力不変・非公開情報遮断。3/3育成局面で検索→進化→特性→攻撃→サイド1枚。1/1確定勝利局面で実際にAI勝利。実戦想定2件は相手の次のバトルポケモン選択待ちまで到達。
- 前後比較（研究時点の実戦想定）: スタジアム未使用→使用、ギモー→マリィのオーロンゲex、60→180＋ベンチ30、取得サイド0→1。

## 未検証・統合条件
- 修正の直接対象は先生AIの戦略経路。標準AIの既存ルーティング維持は合格だが、標準AIで同じ検索判断改善を証明したわけではない。
- 物理Android、全対戦の勝率、中盤以降の全ターン、他班との結合、公開後のPages配信SHA・公開Chromium4分割・独立監査は未検証。必要な公開前後の既存ゲートは反映係が維持。
- 共有ランタイム・AI戦略・bundle・swの競合に注意。生成物の手動競合解消ではなく最新統合ソースから正規生成する。
- WORK/Codex重複実行、PR再作成、重複CI、main直接変更は実施なし。
