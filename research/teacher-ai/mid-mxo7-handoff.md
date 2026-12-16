# AI公開反映専門係への正式再提出 — 中盤改善第3号
2026-12-16 / 全案件一括 / main変更なし
- 基準main: 943c849f7ed8c737d6e1a2611420ba414456ed4c
- 研究ブランチ: research/ai-mid-mxo7
- 最終CI合格コミット: f9f2248cb6f756af5fd6fd7ecbb0a9c3273ebe8e
- 本体最終修正: cfbf55ceb5a89bac5c9644e0fa1f65c229adaa43
- 証跡保存: 935f62a7803b32e245d50799cf7cd42c06162709
- 旧研究基準 c7e27fd7bddbec79119950eda67e99efecd4f99b から標準AI chooseTacticalCandidate へ接続。先生AI専用検索・外部APIは標準経路に導入しない。
- 対象本体: engine/pokeca_ai_strategy.cjs, engine/pokeca_reference_effect_runtime.cjs。生成バンドル・PWAは公開係で正規生成し照合する。
- イベルタル拘束、ダメカン連携、主力攻撃切替、エネルギー配分、スボミー妨害維持、公開情報による反撃・敗北予測。複数対象攻撃前の非きぜつダメカン移動、相手昇格候補全件の公開予測も実装。
- 最終CI: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49733131047 (job 153204390842 success)
- 証跡: https://github.com/card-play-sim/pokeca-play-table-/blob/935f62a7803b32e245d50799cf7cd42c06162709/research/teacher-ai/mid-mxo7-standard-final-evidence-20261216.json
- 標準AI序盤24/24、中盤60/60、先生AI中盤26/26、両AI中盤合法実行148/148、非公開情報検査24/24、正規エンジン8盤面と敗北経路2盤面、既存終端安全性・生成整合性合格。
- モバイル模擬最大単回標準518.8ms/先生333.8ms、最大盤面2347.7ms/807.1ms。Android実機・対戦勝率未検証。公開直接反撃の予測であり隠れた手札による将来の行動は確定しない。
- 再現: CIの生成・正規エンジン・標準序盤・Chromium検証を参照。回避不能ファントムダイブ盤面の全4経路敗北、ジェットヘッドのみの盤面ではマシマシラ交代のみ直接勝利なし。標準AIで交代選択確認。
- 最新mainと整合を確認の上、序盤4案件および既存終端安全性を保持して全件一括統合。必要な公開前CI、Pages配信SHA照合、公開Chromiumと独立監査。部分公開禁止。不合格時は該当箇所を差し戻す。追加API課金なし。
- 研究班は公開を行っていない。
