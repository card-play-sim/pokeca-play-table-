# AI公開反映専門係への引き渡し — 中盤改善レポート第3号

対象: MID-MXO7 / match-mxo7usf9-k047a2vdiu（teacher-pro-public-v2）
基準: 16d8f4ffe2a41a563a8ab3a90df614d582735c4c
確認済みmain: 943c849f7ed8c737d6e1a2611420ba414456ed4c（v261）
検証済みコード: c7e27fd7bddbec79119950eda67e99efecd4f99b
研究ブランチ: research/ai-mid-mxo7
最終監査保存: 0250fa5bc8f32a633360af2d0a087ad78380cf24
本体差分: engine/pokeca_ai_strategy.cjs (+608/-12), engine/pokeca_reference_effect_runtime.cjs (+6)
検証済みblob: strategy 8b76cc6e6c6aa04c77bf862717d226bb7ca51e45; runtime 164112ffc207f4067b9052529eb0ef7fbf7b58c2

## 内容
妨害・攻撃切替、ダメカン移動と攻撃の連携、主力交代・手張りの優先順位、後続育成、公開反撃予測、不要な交代の抑制。オーロンゲexとドラパルトexを優先し、公開情報・カード効果・役割に基づく共通判断を強化。相手の選択付きワザが正規preflightでエネルギー不足と確定する場合のみ反撃候補から除外。使用可能な未解決の反撃はunknownを維持。

## 検証
最終CI https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49725381414
正規エンジン追加8/8、実Chromium Worker 26/26（13盤面×2環境）、合法実行46/46、公平性12/12、既存終端安全性・生成バンドル整合性合格。
最大Worker往復279.4ms、最大盤面667ms（Android実機ではない）。
先行比較23盤面: 合法実行44/44→45/45、最大390→381ms（隔離された同期Worker、最終CIとは別計測）。
再現: 研究ブランチのCI mid-mxo7-research-worker.yml を参照。正規生成スクリプトでbundle/Worker/PWAを再生成し、canonical fixtureおよびPlaywright実Worker検証を実施。
主力未完成時にバトル場へ手張り→攻撃、完成後にマシマシラへの手張り→必要時アドレナブレイン→攻撃を確認。非公開入力拒否・隠しゾーン並べ替え不変を確認。
証跡: research/teacher-ai/mid-mxo7-integrated-worker-evidence-20261216.json, mid-mxo7-final-source-audit-20261216.json, mid-mxo7-splash-role-attachment-regression-20261216.json。

## 反映時の制約
確認mainと研究差分に変更ファイルの重複なし。実際のマージは未実施。PR検索で該当headなし。最新mainを再確認し、他班の修正を保持、既存の必須CI、Pages配信SHA一致、公開Chromium4分割・独立監査を実施。失敗は中盤班に差し戻す。
重要: 検証対象はteacher-pro-public-v2。現行通常対戦はchooseTacticalCandidateを呼ぶため、今回のchooseTeacherProCandidate実Worker合格だけで標準AIへの適用を主張しない。標準AIへの接続変更が必要なら中盤班へ差し戻し、標準経路で検証してから公開判断する。実戦勝率、Android実機、実際の序盤班との統合は未確認。追加API課金なしの方針維持。main・Pages未変更。
