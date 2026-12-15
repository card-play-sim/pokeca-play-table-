# AI序盤修正・検証専門係 第2号 — EARLY-MXNXT-002 合格部分引き渡し
2026-12-15 JST

## 対象
ドロンチのていさつしれい使用機会を逃す問題。公開観測と合法手のみを参照し、確定勝利・不確実な攻撃・山札不足・手札過多・終局に近い局面を保護し、攻撃または番終了を選ぶ前にRECONを再評価する。

- 基準main: 212011e437259e4ef9f1b0e068b9091518717d26（最終照合一致）
- AI本体修正: c37a4afbd662ba0f91d030b355505b25f8278e5f
- 生成済み修正候補: c7d6533d2cdda40726d7efbcafb7d928a9d9b4b4
- 研究ブランチ: research/ai-early-mxnxt-002
- 対象ファイル: engine/pokeca_ai_strategy.cjs (Git blob 54793f27369c150d478944b681c9e2461f493a83), ui/engine.bundle.js (f56b08b2d15ac0125ab7d4ec2535e3908b8627bb), sw.js (b9dcd7bd0397284f48179ab3c06a6ec72fb61aa8)
- 研究スクリプト・研究CI・本レポートは公開対象外。Git blob SHAとPages配信SHA-256は別。

## 証跡
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49431569405 : 研究版7/7
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49431774447 : 生成版7/7、12/12実行監査、既存安全性5/5、公平性2/2、最大単行動17ms、最大連続40ms、バンドル・PWA整合・担当外差分なし
- https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49431945649 : Chromium実Worker判断一致36/36、初回起動込み221.3ms、起動後最大20.4ms、最大連続235.2ms、エラー・5秒超過0。Pixel 5エミュレーション、ページCPU低速化4倍設定。Workerへの低速化適用度は未確認。

## 再現と比較
research/teacher-ai/early-mxnxt-002.cjs（c37a4afb時点）を生成バンドルと基準mainに対して実行。ブラウザー検証はa109e1d4時点のearly-mxnxt-002-browser.py。
attack: 旧 特性0→70ダメージ / 新 特性1→70ダメージ。
double: 旧 特性0→70ダメージ / 新 異なる2体の特性2→70ダメージ。
両盤面で手札計3枚増加、攻撃維持。番終了前の既存正常動作、使用済み、無効化、山札不足、確定勝利を維持。相手手札・山札順・裏サイドの変更で判断一致。

## 統合注意
001/003の既提出候補 ab19229fc72612a0a5c3020c122f0f842d1bd710 と同じ3ファイルを変更している。002の生成ファイルをそのまま上書きすると001/003が消えるため禁止。反映係は両方のソース差分を保持して合成し、正規生成手順でバンドルとPWAを再生成、統合回帰および既存公開前CI・公開Chromium・独立監査を行うこと。既存PRを確認して重複作成しない。研究班はmain・公開版に変更していない。

## 限界
合成盤面での改善。元対戦ログには完全な手札・盤面がなく完全再現ではない。特性の全種類や全場面に対する使用漏れ解消ではない。Android実機・全試合速度・勝率は未測定。合格部分のみ提出し、残課題と分離する。
