# DOT 引き渡し　相手の反撃と役割の代替性

基準 508d0a4aa734ef1d4a8b28a20b895aa5c1a71e0c。学習・承認・配信の変更なし。研究用。統合前に配信用キャッシュの更新と自然対戦での検証が必要。

相手の公開盤面を分析し、呼び出して今倒せる場合だけ、残る反撃打点と失われる役割を preparationRank に加点する。主力は現在の打点とあと1エネの推定値から判定。交代・特性の発動条件や次の手札は保証しない。カード名による分岐なし。

```
git show 508d0a4aa734ef1d4a8b28a20b895aa5c1a71e0c:ui/engine.bundle.js > /tmp/control.js
node research/opponent-roles.cjs
node tests/ai-boss-followup.test.cjs
node research/opponent.cjs /tmp/control.js
node research/opponent.cjs /tmp/control.js pro
```

4大会デッキのカードを再配置した局面。進化履歴・初手からの到達可能性は検証外。自分はゲッコウガex、残りHP100/310。d順はドラパルト、タケルライコ、ゲッコウガ、Nのゾロアーク。results は標準、pro は chooseTeacherProCandidate 単体で、実機Workerや非公開情報を使う追加探索は含まない。a 現行、b 変更、alt 別の合法な呼び出し。初手以降は同モードの現行判断で相手の次ターン終了まで比較。ms は初手の候補生成後の経過時間。net は取得サイド差。

両モード各8件で現行が代替より優位4、劣位2、同点2。変更後は優位6、劣位0、同点2。HP100でテツノイサハとイベルタルの反撃を防いだ2件のみ変更。HP310では同じ変更をすると1枚損するため現行維持。全298行動で違法0。勝率未測定。