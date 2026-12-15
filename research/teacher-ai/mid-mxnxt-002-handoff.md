# MID-MXNXT-002 — 公開反映係への検証済み引き渡し

状態: 研究ビルド・実Chromium回帰合格。公開前必須CI・統合・公開は反映係の担当。物理Android測定なし。

- 基準 main: 3840926263df9c4dcf7a1b066d5b0d54a3e65f03
- 研究ブランチ: research/ai-mid-mxnxt-002
- 検証対象: 33cc44ba0bce459e7202e993cdf4bc24a67b4aea
- mainとの差: 2026-12-15 照合時点で behind 0。main/Pages 未変更、既存PRなし。
- 製品ソース: engine/pokeca_ai_port.cjs, engine/pokeca_ai_strategy.cjs, engine/pokeca_reference_effect_runtime.cjs の3ファイルのみ。研究スクリプト、研究CI、JSON証跡をmainに持ち込まない。
- MID-MXNXT-001 は別ブランチ。strategy.cjs を共有するためファイル単位の上書き統合禁止。双方の差分を保持して既存の統合回帰を行う。

## 修正・根拠
- 非終局のベンチきぜつを合法手から除外していた処理を修正。合法候補を最大12件に制限し、正規エンジン公開情報プレビューで取得サイドと後続攻撃の維持を確認。
- 修正前後の構築盤面16/16: https://github.com/card-play-sim/pokeca-play-table-/commit/37b893a968bddc43e2da4d50df9cec02e01e445e
- 隔離Worker回帰、公平性: https://github.com/card-play-sim/pokeca-play-table-/commit/979c4e1668b417b5a1e7e5c4c42df546f3373ce5
- 本番Workerコード、正式生成、実Chromium: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49445474420
- 生成SHA256・差分・全測定結果: https://github.com/card-play-sim/pokeca-play-table-/actions/runs/49445474420/artifacts/16835655702
- 最初の2回のCI失敗は検証ページの文字コード不整合。明示UTF-8 HTMLで修正し、元の基本超49463・基本悪49465が実際に使用されたことを成功ログで確認。製品コード・合格条件変更なし。

## 実測
| 環境 | 行動回帰 | 公平性 | 最大Worker往復 | 最大構築盤面処理 |
|---|---:|---:|---:|---:|
| desktop Chromium | 8/8 | 6/6 | 327ms | 452.7ms |
| mobile viewport + page CPU 4x | 8/8 | 6/6 | 349.2ms | 871.9ms |

Workerの初回ロード込み往復、合法手照合・正規UI port dispatch・再ロード監査。最大構築盤面処理はセットアップも含む2手以下のケースで、完全対戦のターン累積ではない。モバイル負荷はpage targetに適用、Worker targetの4倍負荷保証なし。特性1枚+攻撃2枚=3枚で勝利、確定勝利維持、悪エネ/ダメカンなし、通常移動も確認。非公開手札・山札・裏サイド・乱数・相手内部プロフィールを拒否、隠しカード交換後の観測・合法手・判断一致。

## 反映時の既存手順
正規生成: node scripts/sync-reference-effects.cjs; node scripts/build-teacher-browser.cjs; node scripts/build-pwa-release.cjs; 同3コマンド --check; node scripts/check-reference-bundle-sync.cjs。3製品ソースの生成bundle一致を確認。公開用の既存必須CI・Pages配信コミット/SHA一致・公開Chromium4分割・独立監査は別途必要。研究CIは公開前必須CIの代替ではない。
再現: 成功runの研究workflowと mid-mxnxt-002-real-worker.js を参照。既存合格研究CIの無用な再実行は不要。

## 未解決・適用範囲
相手バトル場が特性できぜつし交代先が複数の非終局盤面の最適判断は未検証。本修正の保証範囲は特性の確定勝利と、バトル場が不変のベンチきぜつから攻撃継続する場合。実ログ完全再現・大会デッキ対戦勝率・物理Android実測は未確認。現在の中盤001別案件も独立検証中。

## CI実測の抜粋

```json
{
  "desktop": {
    "rows": [
      {
        "kind": "combo",
        "action": "use_ability",
        "ms": 327,
        "followMs": 4.599999999991269,
        "taken": 3,
        "winner": "ai",
        "total": 452.6999999999971
      },
      {
        "kind": "benchKO",
        "action": "use_ability",
        "ms": 25.89999999999418,
        "followMs": 11.89999999999418,
        "taken": 1,
        "winner": null,
        "total": 109.10000000000582
      },
      {
        "kind": "win",
        "action": "use_ability",
        "ms": 23.69999999999709,
        "followMs": null,
        "taken": 1,
        "winner": "ai",
        "total": 58.29999999998836
      },
      {
        "kind": "attackWin",
        "action": "attack_turn",
        "ms": 2.6999999999970896,
        "followMs": null,
        "taken": 2,
        "winner": "ai",
        "total": 33.30000000000291
      },
      {
        "kind": "noDamage",
        "action": "attack_turn",
        "ms": 8.60000000000582,
        "followMs": null,
        "taken": 0,
        "winner": null,
        "total": 35.10000000000582
      },
      {
        "kind": "noDark",
        "action": "attack_turn",
        "ms": 9.19999999999709,
        "followMs": null,
        "taken": 0,
        "winner": null,
        "total": 38.39999999999418
      },
      {
        "kind": "activeKO",
        "action": "use_ability",
        "ms": 19.80000000000291,
        "followMs": 8.69999999999709,
        "taken": 2,
        "winner": null,
        "total": 83
      },
      {
        "kind": "normal",
        "action": "use_ability",
        "ms": 29.89999999999418,
        "followMs": 7.19999999999709,
        "taken": 0,
        "winner": null,
        "total": 87.90000000000873
      }
    ],
    "fairness": [
      "opponentHand",
      "opponentDeck",
      "prizeCards",
      "referenceRngState",
      "opponentProfile",
      "hiddenShuffle"
    ],
    "energyBindings": [
      {
        "name": "基本超エネルギー",
        "defaultId": "49463",
        "selected": "49463"
      },
      {
        "name": "基本悪エネルギー",
        "defaultId": "49465",
        "selected": "49465"
      }
    ],
    "firstRoundTripMs": 327,
    "elapsedMs": 994.9000000000087,
    "pass": true,
    "scope": "Real desktop Chromium Worker.",
    "maxActionMs": 327,
    "maxFixtureMs": 452.6999999999971
  },
  "mobile-emulation": {
    "rows": [
      {
        "kind": "combo",
        "action": "use_ability",
        "ms": 349.1999999999971,
        "followMs": 6,
        "taken": 3,
        "winner": "ai",
        "total": 871.8999999999942
      },
      {
        "kind": "benchKO",
        "action": "use_ability",
        "ms": 32.30000000000291,
        "followMs": 14.5,
        "taken": 1,
        "winner": null,
        "total": 357.6000000000058
      },
      {
        "kind": "win",
        "action": "use_ability",
        "ms": 26.09999999999127,
        "followMs": null,
        "taken": 1,
        "winner": "ai",
        "total": 175.1999999999971
      },
      {
        "kind": "attackWin",
        "action": "attack_turn",
        "ms": 4.19999999999709,
        "followMs": null,
        "taken": 2,
        "winner": "ai",
        "total": 140.09999999999127
      },
      {
        "kind": "noDamage",
        "action": "attack_turn",
        "ms": 11.700000000011642,
        "followMs": null,
        "taken": 0,
        "winner": null,
        "total": 123.30000000000291
      },
      {
        "kind": "noDark",
        "action": "attack_turn",
        "ms": 11.200000000011642,
        "followMs": null,
        "taken": 0,
        "winner": null,
        "total": 125.19999999999709
      },
      {
        "kind": "activeKO",
        "action": "use_ability",
        "ms": 22.19999999999709,
        "followMs": 9.30000000000291,
        "taken": 2,
        "winner": null,
        "total": 259.3000000000029
      },
      {
        "kind": "normal",
        "action": "use_ability",
        "ms": 34.19999999999709,
        "followMs": 10.30000000000291,
        "taken": 0,
        "winner": null,
        "total": 266.1999999999971
      }
    ],
    "fairness": [
      "opponentHand",
      "opponentDeck",
      "prizeCards",
      "referenceRngState",
      "opponentProfile",
      "hiddenShuffle"
    ],
    "energyBindings": [
      {
        "name": "基本超エネルギー",
        "defaultId": "49463",
        "selected": "49463"
      },
      {
        "name": "基本悪エネルギー",
        "defaultId": "49465",
        "selected": "49465"
      }
    ],
    "firstRoundTripMs": 349.1999999999971,
    "elapsedMs": 2594,
    "pass": true,
    "scope": "Real Chromium Worker; mobile viewport and 4x page-target CPU throttle, not calibrated Android hardware or guaranteed Worker-target throttle.",
    "maxActionMs": 349.1999999999971,
    "maxFixtureMs": 871.8999999999942
  }
}
```
