# AI序盤修正・検証専門係 第3号 — 001〜004 一括提出
対象: teacher-pro-public-v2 / match-mxo7usf9-k047a2vdiu。マリィのオーロンゲex系統。
旧001・004部分提出は撤回済み。本書のみを第3号統合候補として扱う。
## 統合対象
- 基準main: 4f0f30f513945c06c08fdec01d70f4988cd57bb2（最終確認一致）
- 研究ブランチ: research/ai-early-mxo7
- 全本体修正: ee43e2f3bd8cced9f2b74a830f81e6dfa344d800
- 生成済み統合候補: f020f67e8fe7b719dc9a5e350f1a01ebd5e25298
- 最終ブラウザー検証: 0e83522e982679b27abf084535d998b345f7e849
- engine/pokeca_ai_strategy.cjs: Git blob 4ca47b2f008f3a2d4d516d0eaa6887fb246d4a33
- engine/pokeca_reference_effect_runtime.cjs: Git blob 3ffbeff9245619289bfa7d87083eaa7ee019519b
- ui/engine.bundle.js: Git blob 86be0c282fb810b68e29c887fc38d23c1162461f
- sw.js: Git blob b3a7caaf1d354ef71c6340fc4cc71197a190f445
## 改善内容
001: 公開盤面の役割評価、ダメカン発生前のマシマシラへの悪エネ、イベルタルの退却妨害準備、シェイミへの不要な手張り抑制、公開攻撃脅威を確認した退避。
002: ユキメノコ・マシマシラの蓄積戦略で攻撃に参加できないベンチの進化を温存。低HP、交代可能、通常の進化、終盤は従来評価を保持。
003: 初期自デッキ構成と既知カードから基本エネ残存上限を推定。実際の合法な自山札検索の解決境界で現在の進化ポケモンの必要エネを満たし、後続の加速資源を温存。山札順・裏サイド・相手手札を方策へ渡さない。
004: 進化時限定の加速使用機会を優先。抑制・既知上限0・確定勝利を区別。
## 統合検証
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49667366716 : 24/24（001 7、002 5、003 6、004 6）、非公開情報変更による観測・判断不変、正規実行・監査、既存回帰6本、PWA生成・再生成整合性。単行動最大62ms、連続判断最大145ms。生成済み候補f020f67e。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49667805403 : Chromium実Worker33行動×3回=99/99、初回起動込み最大310.5ms、起動後最大65.3ms、最大連続310.5ms。Pixel 5エミュレーション、ページCPU低速化4倍（Worker適用度未確認）。物理Android実機ではない。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49667095963 : 001〜003の候補18/18。
- 旧部分提出停止記録: 001 8f69ee8769ae1364eb54a648b1a95f24df540005、004 97e22a073d65b20e8a7cee2254d12e97b2d970ef。
## 再現と統合指示
research/teacher-ai/early-mxo7-integrated.cjs と early-mxo7-integrated-browser.py、既存の統合検証ログを使用。研究用テスト/CI/文書を配信対象に混入させない。最終確認時点の公開PR一覧34件にMXO7名義の既存PRなし（タイトル・ブランチ照合）。反映係にて最新mainと既存PRを再確認し、4ファイルを単一案件として統合。他班変更を上書きせず最新mainから正規生成し、必須公開前CI・公開Chromium・独立監査・Pages配信SHA一致を確認。不合格は差し戻し。部分公開禁止。
## 検証範囲と限界
合格は登録済み24合成盤面・既存回帰6本・ブラウザー99判断に対するもの。原対戦の完全状態は入手できず、実戦全体の再現ではない。イベルタルの妨害エネルギー準備を検証したが、ボスからの縛り戦術全体の成功率は未測定。全デッキ・大会対戦勝率、物理Android速度は未測定。未知の裏サイドによる加速失敗は確定予測できない。main/Pages変更なし。別チャットへの直接送信なし。
