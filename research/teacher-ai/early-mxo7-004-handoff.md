# AI序盤修正・検証専門係 第3号 — EARLY-MXO7-004 / 003部分 引き渡し
## 対象
進化直後のパンクアップの使用機会消失を修正。対象は公式効果計画で確認できる進化時・基本エネルギー・山札検索加速。終局保護、確定勝利、公開情報による加速資源上限0の除外を含む。001役割別手張り、002進化温存、003の残りは別途継続。
- 基準main: 4f0f30f513945c06c08fdec01d70f4988cd57bb2（最終照合一致）
- 研究ブランチ: research/ai-early-mxo7
- 本体修正: dd90d46a268bebe655a0cc6336c48cdfeca6f2f6
- 生成済み修正候補: 961423037b7ce0a4b1615dfba6382e61ca81ef46
- 変更対象: engine/pokeca_ai_strategy.cjs (Git blob c731f8b374e170cebd415d80bbd00efcca613145), ui/engine.bundle.js (da25016ea12c4c8574c4f3620cd6bf13612ada26), sw.js (267789fee31554b712b7c3d9e19ceee28bd9f939)
- 研究スクリプト、研究CI、引き渡し文書は公開対象外。
## 証跡
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49569198630 : 原因再現（合法手あり、手張り後の特性失効）
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49569798775 : 修正前後比較6/6
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49570258332 : 生成バンドル6/6、公平性6/6、既存回帰6/6、実行監査、最大単行動32ms、加速から攻撃まで計51ms、バンドル・PWA整合。2枚加速→手張り→攻撃→勝利、確定勝利盤面も実行して勝利。
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49570642116 : Chromium実Worker判断一致24/24、初回起動込み243.3ms、起動後最大32.9ms、最大連続280.3ms。Pixel 5エミュレーション、ページCPU低速化4倍（Worker適用度は未確認）。
## 再現
research/teacher-ai/early-mxo7-004.cjs（dd90d46a時点）を基準と生成バンドルで比較。ブラウザー検証は342d3aff時点のearly-mxo7-004-browser.py。山札悪2枚→2加速、1枚→1加速、残数不明で実際0枚→合法検索0枚、公開情報から上限0→特性回避、特性無効→使用なし、確定勝利→攻撃。山札順、裏サイド、相手手札変更でも同一判断。
## 統合注意
mainとの差分・既存PRを確認し、他班変更がある場合はソース差分を合成して正規生成手順でバンドル/PWA再生成。既存必須公開前CI、公開Chromium、独立監査、配信コミットとSHA一致を確認。研究班ではmain統合・公開を行っていない。後続修正を待たず独立案件として処理可能。
## 限界
合成盤面での部分合格。実戦の完全盤面や手札がないため元ログ完全再現ではない。加速残数は上限推定であり正確な残数・サイド落ちを断定しない。全進化時特性、終局の全状況、パンクアップの最適配分、Android実機、全試合速度・勝率は未検証。001/002/003残課題は未提出。
