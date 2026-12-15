# MID-MXNXT-001 中盤修正・検証引き渡し
2026-12-15 JST / 反映係宛て。検証済み候補の提出であり、公開承認ではない。

## 対象と差分
- 基準 main: 3840926263df9c4dcf7a1b066d5b0d54a3e65f03
- 修正ソースの証跡参照: b44525ec973c0a88df7e9874c7f95ee3ff9632df
- 実CI合格コミット: b9bc188561f9b6d66fe69b2a512a23ab2b3f18b0
- ブランチ: research/ai-mid-mxnxt-001
- 本体差分: engine/pokeca_ai_strategy.cjs (+62/-1)。残りは研究CI・検証証跡。main比較時点で10 ahead/0 behind。ブランチ先端とCIコミットの一致を確認済み（本資料追加前）。
- 既存PRの検索（is:pr head:research/ai-mid-mxnxt-001）では該当なし。反映係は最新状態を再確認し、重複PRを作らないこと。
- 目的: 後続の攻撃完成・交代コスト・現在の攻撃価値を比較し、必要な場合のみ交代。確定勝利と合法性の優先は維持。

## 実測と再現
- CI run 49445980773 / job 152207148387: success。2026-12-15 11:21 JST完了。
- 同一基準の隔離比較（production-eval-regression.json）: 交代コスト1,2の盤面で通常攻撃→交代・ファントムダイブ。コスト0は修正前後とも交代。8/8合法・実行成功。最大単回判断24ms。
- 生成済みエンジン整合性・参照バンドル・PWAビルドとcheck、既存 ai-pro-turn-budget / v260-ai-terminal-safety がCI合格。
- 実Chromium Worker: PC 8/8、モバイル模擬8/8。各6/6公平性（相手手札、山札、裏サイド、乱数状態、相手プロファイル拒否と非公開順序変更不変）。各3盤面で交代後ファントムダイブを実dispatch。直接勝利盤面は各2サイド取得・勝者AI。
- PC最大Worker往復226.5ms、最大盤面処理294.4ms。モバイル模擬最大242.6ms、495.1ms。冷起動含む。交代後判断最大4.6ms（モバイル模擬）。テストは5秒/行動・10秒/盤面の上限を満たした。
- 再現: 当該CIコミットで .github/workflows/mid-mxnxt-001-research-worker.yml の手順。生成・整合性・既存テスト後、HTTPサーバとPlaywright Chromiumで research/teacher-ai/mid-mxnxt-001-real-worker.js を実行。既存合格CIを無用に再実行しないこと。
- CI: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49445980773
- 証跡: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49445980773/artifacts/16836295476
- ZIP digest: sha256:43adffae68c79962d06e33553251c3eb335175ea30769b109590d8f038aaba22。browser-report.json, generated-sha256.txt, generated-diff.txt（保持期限2026-12-29 JST）。
- 永続証跡: mid-mxnxt-001-canonical-turn-regression.json, mid-mxnxt-001-production-eval-regression.json, mid-mxnxt-001-worker-existing-regression.json, mid-mxnxt-001-timeout-baseline-comparison.json, mid-mxnxt-001-original-log-correlation.json（同じディレクトリ）。

## 残存課題・反映可否
1. 強制即時期限切れでは基準・修正双方が確定勝利攻撃ではなくretreatを返した。共通安全性問題。通常時の確定勝利は実Workerで合格。ただし実UI/Workerの強制期限切れ経路の勝利優先は未実証。終盤・共通安全性担当へ申し送り。中盤係で担当外修正しない。安全基準を緩和しない。
2. Pixel 7画面模擬＋ページ対象CPU4倍スロットルであって、Worker自体への4倍スロットルやAndroid実機相当の校正は保証されない。速度は限定盤面の測定であり、実UIの全ターン累積やAndroid相当の保証は未完。
3. 元対戦ログ match-mxnxtx54-cijecmz31s は70ダメージ8回、200ダメージ0回を確認したが、物理ID・完全盤面・合法手情報がない。元対戦の完全再生と該当ターンの交代可能性は未証明。構築盤面の回帰と区別する。
4. 反映時に最新main、序盤/終盤・中盤002の同一戦略ファイル競合、生成物と公開前必須CIを確認する。研究専用CIは本番に不要なら取り込まない。公開Chromium・独立監査・Pages配信SHA一致は反映係の担当、未実施。
5. 状態: 修正候補の実ブラウザー検証合格、引き渡し可能。公開可否は未承認（残存安全性・速度要件の確認が必要）。main/Pages変更なし。中盤002の重複作業なし。
