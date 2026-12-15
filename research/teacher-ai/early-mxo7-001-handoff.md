# AI序盤修正・検証専門係 第3号 — EARLY-MXO7-001 部分改善引き渡し
## 対象
既存の型別主力育成判断に、公開盤面に成立するダメカン蓄積・移動・退却妨害の役割評価を追加。危険なベンチ保護役の退避を、回復後の公開攻撃予測に基づいて判断。
- 基準main: 4f0f30f513945c06c08fdec01d70f4988cd57bb2（最終照合一致）
- 研究ブランチ: research/ai-early-mxo7-001
- 本体修正: f9dff509a54ea1d11c2c64dc05ae5a319a4fa812
- 追加本体修正: 5f573a6e053bb044dea536ec7e850742d94d0cd6
- 生成済み修正候補: 403805525321263b4035d4f71bc9fdfb73782a19
- 対象: engine/pokeca_ai_strategy.cjs (blob b9071bfcebaface1f127466a54ca6a9f735c2fe4), ui/engine.bundle.js (c05ad4e0fc35129dea6d24b89ea0a316819b28d1), sw.js (eb64ded74a1919b35c1dac6089c0009327dccfe6)
- 研究スクリプト・CI・引き渡し文書は公開対象外。
## 証跡
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49664618454 : 初回比較5/5。ギモーからマシマシラ・イベルタル・退避用シェイミへ変更。蓄積戦略なし、確定勝利は維持。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49664827407 : 退避実行不合格。手張り後に特性で回復して終了。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49665217911 : 最終生成バンドル5/5、公平性5/5、既存回帰6/6、合法実行監査、最大44ms、連続110ms。回復後も60ダメージでKOされる盤面にて、シェイミ10→40HP、イベルタル110HPへ退避、ターン終了。確定勝利実行成功。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49665455336 : Chromium実Worker30/30、初回起動込み299.3ms、起動後最大99.7ms、最大連続306.9ms。Pixel 5エミュレーション、ページCPU低速化4倍（Worker適用度未確認）。
## 再現
research/teacher-ai/early-mxo7-001.cjs（5f573a6e時点）を基準と生成バンドルで比較。ブラウザーは2301533d時点のearly-mxo7-001-browser.py。既知のダメカンと悪エネによるアドレナブレイン起動、既に起動済みなら無エネの退却妨害役、保護役の退避、蓄積戦略なし、確定勝利の5盤面。山札順・裏サイド順・相手手札変更でも同一判断。
## 統合注意
004と同じengine/pokeca_ai_strategy.cjsを変更する。004の先行統合状況と既存PRを確認し、ソース差分を合成すること。特に末尾chooseTeacherProCandidateの既存安全性処理を保持。単独候補の生成物で他班・004の変更を上書きせず、正規生成手順でバンドル/PWAを再生成。既存必須公開前CI、公開Chromium、独立監査、配信コミット・SHA一致を確認。
## 限界
元対戦の完全盤面がないため合成盤面による部分改善。マシマシラのダメカンがない時点の事前育成、複数マシマシラ配分、イベルタル実際の妨害攻撃・ロック戦略、シェイミの退避手張りの過剰選択（手張り時はHP30以下・合法退避見込みで評価、退避実行時は公開攻撃脅威を確認）、全デッキの勝率、Android実機速度は未検証。確定勝利・終局既存回帰を維持。002進化温存、003残課題は別途。main・公開は未変更。
