# EARLY-MXPZQ-001/002/003 — 序盤第4号・公開反映係への一括引き渡し

- 対象: 標準AI・プロAI (teacher-pro-public-v2)
- 対戦ID: match-mxpzq079-cx18ac0vaq
- 研究基準: 1bea18f46698c55283c63c39acdfbfc0de9dc52b
- 統合確認済みmain (v262): d2d849cb1936e14809ae7e3e910021e2c0d4e908
- 検証済み修正コミット: ff717ad776893e8c839c6a160a389032e0225780
- 研究ブランチ: research/ai-early-mxpzq
- main/Pagesは未変更。3案件一括で公開反映係へ。

## 差分
engine/pokeca_ai_strategy.cjs (+236/-8), engine/pokeca_reference_effect_runtime.cjs (+37/-6), engine/pokeca_reference_validation_adapter.cjs (+21/-2)。
検証: research/teacher-ai/early-mxpzq-integrated.cjs, early-mxpzq-real-worker.js, 専用CI 2本。

001: 先後・主力/後続/補助役・登場時特性用ベンチ枠・手札温存リスクの評価。
002: 炎/超を同一進化ラインへ集中、進化前特性、主力攻撃継続と後続育成、カウンター役への手張り、進化温存、公開されたダメカン特性による後続喪失リスク、自己きぜつ特性持ちへの進化価値。
003: 検索コストの重要進化札/サポート温存、残存枚数の上限推定、既知の回収手段を評価。裏サイド位置や山札順は使用しない。

## 再現・回帰
統合回帰32/32。標準AIと実プロWorker、デスクトップとモバイル模擬で60/60合法判断、連続行動の正規dispatch監査合格。非公開入力拒否5種類×2環境、入力改変なし。
200 seeded match setups/turn transitions、300 seeded opening rejection integrity、既存6種合法行動、attachment evolution、self-attach draw order、v260 terminal safety/private receipts、バンドル整合性合格。
進化前特性→進化→手張り→ファントムダイブを両AIで実行。主力攻撃を維持して後続に手張り、相手の合法な番終了を挟み次の攻撃を継続。
モバイル模擬最大単回: 標準256.3ms、プロ311.3ms。攻撃接続全体1080.3ms/723.6ms、2ターン後続検証全体3298.5ms/2432ms。Android実機値ではない。
従来固定デッキは既存回帰の再現だけに使用。新規学習なし。
初期配置・完全な手札・個体別エネ・合法手が実戦ログに未収録のため、構成した盤面による検証であって元対戦の完全再現ではない。公開ダメカンリスク判定と進化評価は個別回帰で確認したもので、すべての反撃を保証するものではない。

## 正式証跡
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49783792903
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49783792890
- 生成候補: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49783792903/artifacts/16992652374
  ZIP SHA256 e0125d622120e3dea324af55b8ca34cd11245b15a89c863c3ebcf18025b9f95b
- main統合後のSHA・Chromium報告: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49783792890/artifacts/16993107397
  ZIP SHA256 68d22b235bb802d576f81b1ef011492c7cf836d72ee4ec31740aecff782e90f8

## 公開反映係への依頼
現行mainとの差分確認後、3案件を一括統合。現行mainを保持して正規生成手順でバンドル/PWAを生成し、既存公開前CI・配信SHA一致・公開Chromium・独立監査を確認すること。研究候補の古い生成物で最新mainのUIを上書きしないこと。別案件の修正は行わず、競合・不合格があれば序盤係へ差し戻し。
