# 好手・悪手の学習から次戦反映まで（2026-12-30）
基準: main #581 (f2aa3f13cd3933a2c964be85c179ae0c2b765de7)。追加課金、実D1変更、公開、新しい承認経路なし。

- 実対戦の確定データを3試合分、既存の認証済み学習受け口へ送信し SQLite の模擬D1に保存。107判断から16旧候補を生成した。
- 旧候補は10戦35判断の変化のみで採用されることを既に確認。修正後の別再走4戦では、16変更の正規エンジン同一盤面比較で改善0・悪化1・同等6・不明9。勝敗とは別に検証。旧承認証跡の再利用を実際の承認ストアで拒否できることも確認した。
- 新しい候補は手の種類だけでなく効果・役割・必要エネ・計画軸・対象位置・脅威・サイド状況を組み合わせる。独立した大会デッキで各変更を2つの共通乱数シナリオから反撃と次の自分の番まで比較する。勝敗を採用条件にしない。誤適用、不明、全く改善しない候補は採用しない。部分採用後も実際の合成モデルを独立再検証する。
- 3試合の既存共有記録から条件付き仮説7件を生成。別デッキ10試合475行動で変更0、採用0。条件の一部だけを広げた14仮説も独立試験中。これらは「強化完了」ではない。
- 既存の自然対戦を固定した3盤面を用いた回帰: 2つの良い代替を同一盤面で再測定、文脈型候補による実際の選択改善1件、悪化防止1件。学習に使用した盤面なので独立対戦の合格根拠にはしない。
- 実D1の本人対戦や本番管理端末での自動反映は未検証。端末の詳細戦術判定 (#579) の共有証拠を既存承認経路に連結する作業も残っている。従来の保存経路と既存承認済み方針は変更しない。

再現: node tests/pro-cycle.test.mjs / node tests/pro-context-learning-quality.test.mjs / node tests/learning-client-integration.test.mjs / node tests/online-learning.test.mjs / node tests/shared-learning-server-switch.test.mjs / node tests/tactical-worker-release.test.mjs / node scripts/build-pwa-release.cjs --check / node scripts/build-teacher-browser.cjs --check
