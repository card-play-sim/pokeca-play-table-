'use strict';
const assert = require('node:assert/strict');
const deck = require('../data/deck-building/catalog.json');
const extension = require('../data/effect-extensions/compiled.json');
const checkpoint = require('../reports/official-effect-continuation/candidate.json');
const {verifiedBasicException} = require('../scripts/list-card-auto-connect-ids.cjs');
const printable = new Map(deck.records.map(r => [String(r.officialCardId),r]));
const connected = new Map(extension.records.map(r => [String(r.officialCardId),r]));
const next = require('../reports/official-effect-continuation/next-full-batch-candidate.json');
const currentIds = new Set(checkpoint.qualified.map(String));
assert.equal(currentIds.size,checkpoint.qualified.length,'Duplicate current candidate IDs');
const laterIds = new Set(next.qualified.map(String));
assert.equal(laterIds.size,next.qualified.length,'Duplicate later candidate IDs');
// Independently verified public run 46210925972 (main cd2bc626, audit 46211927314).
// Preserve exact previous compiled records even when next-full-batch is replaced.
const priorPublicRecords = new Map([
  [
    "46452",
    {
      "officialCardId": "46452",
      "name": "わざマシンマシン",
      "deckName": "わざマシンマシン",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/46452",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV-P/046452_T_WAZAMASHINMASHIN.jpg",
      "category": "item",
      "deckPrintAdopted": false,
      "attacks": [],
      "abilities": [],
      "rulesText": [],
      "text": "自分の山札から、名前に「ワザマシン」とつく「ポケモンのどうぐ」を3枚まで選び、相手に見せて、手札に加える。そして山札を切る。",
      "facts": {
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/46452.json",
        "sha256": "9573367c0477bb4b4b4562c23d7e715639266937c9ef56c2b77c956ee2981a51",
        "htmlSha256": "9573367c0477bb4b4b4562c23d7e715639266937c9ef56c2b77c956ee2981a51",
        "textSha256": "b8e999bc31779cada8439ceca51f584c31180f31d5e4689da67606299d64995b"
      },
      "mainPlan": {
        "mechanic": "MASS_ZONE_TRANSFER",
        "commands": [
          "SEARCH_DECK",
          "REVEAL",
          "ADD_TO_HAND",
          "SHUFFLE_DECK"
        ],
        "zone": "deck",
        "destination": "hand",
        "category": "tool",
        "type": null,
        "stage": null,
        "team": null,
        "limit": 3,
        "activeOnly": false,
        "sharedWording": true,
        "nameContains": "ワザマシン"
      }
    }
  ],
  [
    "46441",
    {
      "officialCardId": "46441",
      "name": "ワザマシン フローライト",
      "deckName": "ワザマシン フローライト",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/46441",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV8/046441_T_WAZAMASHINFURORAITO.jpg",
      "category": "tool",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "フローライト",
          "cost": [
            "草",
            "水",
            "超"
          ],
          "damage": "0",
          "text": "このポケモンについているエネルギーをすべてトラッシュし、自分の「テラスタル」のポケモン全員のHPを、すべて回復する。",
          "effectId": "reference-46441-attack-0",
          "plan": {
            "mechanic": "TOOL_ATTACK_TERA_HEAL",
            "commands": [
              "DISCARD",
              "HEAL"
            ],
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "このカードをつけているポケモンは、このカードに書かれているワザを使える。［ワザを使うためのエネルギーは必要。］ ポケモンについているこのカードは、自分の番の終わりにトラッシュする。",
      "facts": {
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/46441.json",
        "sha256": "18ef4e2b348134181318097f7954244e3b1aff7927f12ac39a5aff7df4d7cec5",
        "htmlSha256": "18ef4e2b348134181318097f7954244e3b1aff7927f12ac39a5aff7df4d7cec5",
        "textSha256": "7f08948e128bcd1e06aea349291e63c55c50e5d0c79133ded153e1362bd01142"
      },
      "mainPlan": {
        "mechanic": "TOOL_GRANTED_ATTACK",
        "commands": [
          "ADD_STATE"
        ],
        "endTurnDiscard": true,
        "sharedWording": true
      }
    }
  ],
  [
    "50293",
    {
      "officialCardId": "50293",
      "name": "リトライバッジ",
      "deckName": "リトライバッジ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50293",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M5/050293_T_RITORAIBAJJI.jpg",
      "category": "tool",
      "deckPrintAdopted": false,
      "attacks": [],
      "abilities": [],
      "rulesText": [],
      "text": "自分の番ごとに1回、このカードをつけている[無色]ポケモンのワザで自分がコインを投げたとき、そのコインの結果をすべてなくし、はじめからコインを投げなおしてよい。",
      "facts": {
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50293.json",
        "sha256": "04ccc6b2931c22a4858f358db4250255a1aadd3595b81c8b9035ee562945e141",
        "htmlSha256": "04ccc6b2931c22a4858f358db4250255a1aadd3595b81c8b9035ee562945e141",
        "textSha256": "ebf1c9da6c6b1fcbaea83c16596f4b4bbde32b523416e56d3cbc11a568d572b5"
      },
      "mainPlan": {
        "mechanic": "TOOL_RETRY_BADGE",
        "commands": [
          "COIN_FLIP"
        ],
        "holderType": "無色",
        "oncePerTurn": true,
        "sharedWording": true
      }
    }
  ]
]);
// #299: independently audited public run 46241957207 (audit 46243435975).
// The two historic execution-evidence blockers were fully verified and published.
for (const record of [
  {
    "officialCardId": "45962",
    "name": "アバゴーラ",
    "deckName": "アバゴーラ",
    "set": "OFFICIAL_PAGE_REFERENCE",
    "cardNumber": "",
    "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/45962",
    "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV7/045962_P_ABAGORA.jpg",
    "category": "pokemon",
    "deckPrintAdopted": false,
    "attacks": [
      {
        "name": "ハイドロクラッシュ",
        "cost": [
          "水",
          "水"
        ],
        "damage": "150",
        "text": "",
        "effectId": "reference-45962-attack-0",
        "plan": {
          "mechanic": "VANILLA_DAMAGE",
          "commands": [
            "DAMAGE"
          ]
        }
      }
    ],
    "abilities": [
      {
        "name": "げんしのこころえ",
        "text": "このポケモンがいるかぎり、自分のポケモンが使うワザの、相手のバトル場の進化ポケモンへのダメージは「+30」される。",
        "effectId": "reference-45962-ability-0",
        "plan": {
          "mechanic": "PASSIVE_TEAM_ATTACK_BOOST",
          "commands": [
            "MODIFY_DAMAGE"
          ],
          "amount": 30,
          "team": null,
          "types": [],
          "evolvedSource": false,
          "evolvedTarget": true,
          "nonStack": false,
          "sharedWording": true
        }
      }
    ],
    "rulesText": [],
    "text": "",
    "facts": {
      "hp": 160,
      "evolvesFrom": "プロトーガ",
      "retreatCost": 3,
      "types": [
        "水"
      ],
      "weakness": {
        "types": [
          "雷"
        ],
        "value": "×2"
      },
      "resistance": null,
      "stage": 2,
      "basic": false,
      "prizeCount": 1,
      "rulePokemon": false,
      "teraBenchProtection": false
    },
    "source": {
      "kind": "saved-official-extension",
      "path": "data/effect-extensions/evidence/45962.json",
      "sha256": "7d70ad38dec74e8218db1b97992927ef2a7640817a97edb4fe05bfb49aa68b89",
      "htmlSha256": "7d70ad38dec74e8218db1b97992927ef2a7640817a97edb4fe05bfb49aa68b89",
      "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    "mainPlan": null
  },
  {
    "officialCardId": "50930",
    "name": "コルニの本気",
    "deckName": "コルニの本気",
    "set": "OFFICIAL_PAGE_REFERENCE",
    "cardNumber": "",
    "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50930",
    "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M7/050930_T_KORUNINOHONKI.jpg",
    "category": "supporter",
    "deckPrintAdopted": false,
    "attacks": [],
    "abilities": [],
    "rulesText": [],
    "text": "この番、自分の「メガシンカex」が使うワザの、相手のバトルポケモンへのダメージは、相手がすでにとったサイド1枚につき「+20」される。",
    "facts": {
      "prizeCount": 1,
      "rulePokemon": false,
      "teraBenchProtection": false
    },
    "source": {
      "kind": "saved-official-extension",
      "path": "data/effect-extensions/evidence/50930.json",
      "sha256": "59b82942871613f662492224c4e3eb0e25595c31068e10510e6b16b1682830f9",
      "htmlSha256": "59b82942871613f662492224c4e3eb0e25595c31068e10510e6b16b1682830f9",
      "textSha256": "1b659c522ef8a37cf32186f19966f79d3eb2d44f698487894bcc1620c85aa092"
    },
    "mainPlan": {
      "mechanic": "TRAINER_SCOPED_ATTACK_BOOST",
      "commands": [
        "MODIFY_DAMAGE"
      ],
      "scope": "mega",
      "unit": 20,
      "sharedWording": true
    }
  }
]) priorPublicRecords.set(String(record.officialCardId),record);
for(const [id,row] of priorPublicRecords) assert.deepEqual(connected.get(id),row,'Prior public print changed: '+id);
// Run 46250249745 (independent audit 46251921022) verified the prior #300 public batch.
const compiledDigest=record=>require('node:crypto').createHash('sha256').update(JSON.stringify(record)).digest('hex');
const previousBatchBlockers=new Map([
  ["50673",{"reason":"ENGINE_EXECUTION_FAILED","hash":"371b41521d1aecb263479909ecf5fefd419d233059eaee4ba308d057e46462c0"}],
  ["46267",{"reason":"ENGINE_EXECUTION_FAILED","hash":"f1aeaeb5367f1d5f572f428df41120ec1d0210566c0cd02e01cf426c44c64760"}],
  ["46702",{"reason":"ENGINE_EXECUTION_FAILED","hash":"4f139f31e63db86aaf2e9b920adf7e2169d83a85a679c278aa5c2d6aa9b6255d"}],
  ["49685",{"reason":"ENGINE_EXECUTION_FAILED","hash":"3274675f6100f269a689df04d9ff4b421d92589510bb4bd8b8e3207a54fa6a44"}],
  ["50065",{"reason":"ENGINE_EXECUTION_FAILED","hash":"e4565986ec4b7aa486cf885370c0724f2e4fa5e5d45336a3a21cbd9b8a178ad9"}],
  ["50127",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"ad8ba67c979e016706d6f17a705c1c7be5f4a4803de645c1fc7037d5ca45e23b"}],
  ["50238",{"reason":"ENGINE_EXECUTION_FAILED","hash":"80633696e3094db1374b004c3cf557c0ffd42dbb07a2c5cb12bf699720839c97"}],
  ["50305",{"reason":"ENGINE_EXECUTION_FAILED","hash":"12b3fabf3e593af110ef276c842ab07cbf00c9d64badc595dbf96f80d8fe7677"}],
  ["50394",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"835bc72155898bb6780070e6048203a37376fb7aa4e7a28659129f5460e94c2d"}],
  ["50528",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"cbf9e6e25d5123caad8d4243a413a7e89717aa1a0dee2bf7fb205fb7fd1dc291"}],
  ["47453",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"f964a5851491bb11fa3c8ed6b08a3e9064e3ba48b6aa283b5f32c2fd9001cf8a"}],
  ["48350",{"reason":"ENGINE_EXECUTION_FAILED","hash":"a12ed840d1e1010adebc901a2b5b3a3f936fdefbed428ed80e5ff3153eb58815"}],
  ["49150",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"5a15a5ae0e69e5aa1175a856d9638c18f3a09668d25eac8ddffd69cc833acdfd"}],
  ["47127",{"reason":"ENGINE_EXECUTION_FAILED","hash":"976e79e5b8e17ded1c6d6bac1c080c9d7dc7ef96dc0c4e3974580a5584f6f7a9"}],
  ["48878",{"reason":"ENGINE_EXECUTION_FAILED","hash":"4c13b4de441175f3d7098e1bdd5709781fbd9b1168e8d692baf1aabd055e931f"}],
  ["49250",{"reason":"ENGINE_EXECUTION_FAILED","hash":"ccc76c4d429b797732f99f4f31cd19c9a43803f18d1829b6cb70c38d9fa9c832"}],
  ["50064",{"reason":"ENGINE_EXECUTION_FAILED","hash":"a1001a4bed4c341f015db9a91f29b1ed3c4d63c4992ec37bdc06015b85148226"}],
  ["50080",{"reason":"ENGINE_EXECUTION_FAILED","hash":"6e54e41c213b281132f5c2f04014264c6a951ea8d06ffade5a4099c5b0d4f4c9"}],
  ["50084",{"reason":"ENGINE_EXECUTION_FAILED","hash":"0d5e498bff83aa668dde85d682d691b4005d3dbd78020f6fffc0f3d6d70b899b"}],
  ["49679",{"reason":"ENGINE_EXECUTION_FAILED","hash":"3bd861f481876745b19932d1d69da3cfc4c6e7e2041c33f2a28b15ff31a597b2"}],
]);
for(const [id,entry] of previousBatchBlockers){
  assert(connected.has(id),'Prior published print missing: '+id);
  assert.equal(compiledDigest(connected.get(id)),entry.hash,'Prior published print changed: '+id);
}
const priorBatchSupersedes=row=>previousBatchBlockers.get(String(row.id))?.reason===row.reason;
const priorSupersedes = row => priorBatchSupersedes(row)||(String(row.id)==='46452'&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'||String(row.id)==='50293'&&row.reason==='ENGINE_EXECUTION_FAILED'||['45962','50930'].includes(String(row.id))&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE')&&priorPublicRecords.has(String(row.id));
const ids = [...new Set([...checkpoint.qualified.map(String),...priorPublicRecords.keys(),...previousBatchBlockers.keys(),...laterIds])];
assert(ids.length > 0, 'Candidate batch must contain verified scoped prints');
assert.equal(new Set(ids).size, ids.length, 'Duplicate candidate official print IDs');
const withheld = new Set(checkpoint.blockers.map(row => String(row.id)));
assert.equal(withheld.size, checkpoint.blockers.length, 'Duplicate withheld official print IDs');
const blockedReasons = new Set([
  'UNVERIFIED_HIJ_SCOPE', 'PRINT_IDENTITY_CONFLICT',
  'ENGINE_EXECUTION_FAILED', 'EXECUTION_EVIDENCE_INCOMPLETE',
  // Deferred exact-target prints remain withheld; all exclusion assertions below still apply.
  'DEFERRED_EXACT_TARGET_SCOPE'
]);
// Run 46244141162 at ea41ea2: 127 exact prints / 200 unique effect slots,
// all DOM execution, AI parity and offline restoration verified. Only the
// previously failed IDs below may supersede ENGINE_EXECUTION_FAILED on this
// exact checkpoint, and only with their exact re-executed compiled records.
const exactReexecutedRecords = new Map([
  [
    "50673",
    {
      "officialCardId": "50673",
      "name": "フワンテ",
      "deckName": "フワンテ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50673",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M6a/050673_P_FUWANTE.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "まいあがる",
          "cost": [
            "超"
          ],
          "damage": "20",
          "text": "のぞむなら、このポケモンと、ついているすべてのカードを、山札にもどして切る。",
          "effectId": "reference-50673-attack-0",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": true,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 70,
        "evolvesFrom": null,
        "retreatCost": 1,
        "types": [
          "超"
        ],
        "weakness": {
          "types": [
            "悪"
          ],
          "value": "×2"
        },
        "resistance": {
          "types": [
            "闘"
          ],
          "value": "-30"
        },
        "stage": 0,
        "basic": true,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50673.json",
        "sha256": "e2e6d65abf3d23283416a56f715f3f48198f17cac4614cf5e2714124662c7375",
        "htmlSha256": "e2e6d65abf3d23283416a56f715f3f48198f17cac4614cf5e2714124662c7375",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "46267",
    {
      "officialCardId": "46267",
      "name": "サーフゴー",
      "deckName": "サーフゴー",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/46267",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV7a/046267_P_SAFUGO.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "リッチストライク",
          "cost": [
            "鋼"
          ],
          "damage": "30+",
          "text": "この番、このポケモンが「コレクレー」から進化していたなら、90ダメージ追加。",
          "effectId": "reference-46267-attack-0",
          "plan": {
            "mechanic": "MASS_BOARD_BONUS",
            "commands": [
              "DAMAGE"
            ],
            "predicate": "evolvedFromThisTurn",
            "base": 30,
            "bonus": 90,
            "name": "コレクレー",
            "sharedWording": true
          }
        },
        {
          "name": "サーフリターン",
          "cost": [
            "無色",
            "無色",
            "無色"
          ],
          "damage": "100",
          "text": "のぞむなら、このポケモンと、ついているすべてのカードを、自分の山札にもどして切る。",
          "effectId": "reference-46267-attack-1",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": true,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 130,
        "evolvesFrom": "コレクレー",
        "retreatCost": 2,
        "types": [
          "鋼"
        ],
        "weakness": {
          "types": [
            "炎"
          ],
          "value": "×2"
        },
        "resistance": {
          "types": [
            "草"
          ],
          "value": "-30"
        },
        "stage": 1,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/46267.json",
        "sha256": "91bab042c0f9a86c3bb70f741a20b2689acee32b9b8c0ae2a2bce83a23473ad3",
        "htmlSha256": "91bab042c0f9a86c3bb70f741a20b2689acee32b9b8c0ae2a2bce83a23473ad3",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "46702",
    {
      "officialCardId": "46702",
      "name": "グレイシアex",
      "deckName": "グレイシアex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/46702",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV8a/046702_P_GUREISHIAEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "フロストバレット",
          "cost": [
            "水",
            "無色"
          ],
          "damage": "110",
          "text": "相手のベンチポケモン1匹にも、30ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-46702-attack-0",
          "plan": {
            "mechanic": "ATTACK_SPLASH_DAMAGE",
            "commands": [
              "DAMAGE"
            ],
            "benchDamage": 30
          }
        },
        {
          "name": "ユークレース",
          "cost": [
            "草",
            "水",
            "悪"
          ],
          "damage": "0",
          "text": "ダメカンが6個のっている相手のポケモンを1匹選び、きぜつさせる。",
          "effectId": "reference-46702-attack-1",
          "plan": {
            "mechanic": "ATTACK_DIRECT_KNOCKOUT",
            "commands": [
              "ADD_STATE"
            ],
            "mode": "chosenCounters",
            "count": 6,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 270,
        "evolvesFrom": "イーブイ",
        "retreatCost": 1,
        "types": [
          "水"
        ],
        "weakness": {
          "types": [
            "鋼"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 1,
        "basic": false,
        "prizeCount": 2,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/46702.json",
        "sha256": "91b9d98f727abc3b55f691ba12811621e99a219e08edaf675cd03d76e2fb1434",
        "htmlSha256": "91b9d98f727abc3b55f691ba12811621e99a219e08edaf675cd03d76e2fb1434",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "49685",
    {
      "officialCardId": "49685",
      "name": "イベルタルex",
      "deckName": "イベルタルex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/49685",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/049685_P_IBERUTARUEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "デスソウル",
          "cost": [
            "悪",
            "悪",
            "無色"
          ],
          "damage": "0",
          "text": "残りHPが「50」以下の相手のポケモン全員を、それぞれきぜつさせる。",
          "effectId": "reference-49685-attack-0",
          "plan": {
            "mechanic": "ATTACK_DIRECT_KNOCKOUT",
            "commands": [
              "ADD_STATE"
            ],
            "mode": "remainingHpAll",
            "threshold": 50,
            "sharedWording": true
          }
        },
        {
          "name": "ダークストライク",
          "cost": [
            "悪",
            "悪",
            "無色"
          ],
          "damage": "210",
          "text": "次の自分の番、このポケモンは「ダークストライク」が使えない。",
          "effectId": "reference-49685-attack-1",
          "plan": {
            "mechanic": "ATTACK_NAMED_NEXT_TURN_LOCK",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "attackName": "ダークストライク"
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 210,
        "evolvesFrom": null,
        "retreatCost": 1,
        "types": [
          "悪"
        ],
        "weakness": {
          "types": [
            "雷"
          ],
          "value": "×2"
        },
        "resistance": {
          "types": [
            "闘"
          ],
          "value": "-30"
        },
        "stage": 0,
        "basic": true,
        "prizeCount": 2,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/49685.json",
        "sha256": "e6bc369d6fea091de22b7c80e106c76753530d91974588f14152029b9b8e703b",
        "htmlSha256": "e6bc369d6fea091de22b7c80e106c76753530d91974588f14152029b9b8e703b",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50065",
    {
      "officialCardId": "50065",
      "name": "イベルタルex",
      "deckName": "イベルタルex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50065",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/050065_P_IBERUTARUEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "デスソウル",
          "cost": [
            "悪",
            "悪",
            "無色"
          ],
          "damage": "0",
          "text": "残りHPが「50」以下の相手のポケモン全員を、それぞれきぜつさせる。",
          "effectId": "reference-50065-attack-0",
          "plan": {
            "mechanic": "ATTACK_DIRECT_KNOCKOUT",
            "commands": [
              "ADD_STATE"
            ],
            "mode": "remainingHpAll",
            "threshold": 50,
            "sharedWording": true
          }
        },
        {
          "name": "ダークストライク",
          "cost": [
            "悪",
            "悪",
            "無色"
          ],
          "damage": "210",
          "text": "次の自分の番、このポケモンは「ダークストライク」が使えない。",
          "effectId": "reference-50065-attack-1",
          "plan": {
            "mechanic": "ATTACK_NAMED_NEXT_TURN_LOCK",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "attackName": "ダークストライク"
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 210,
        "evolvesFrom": null,
        "retreatCost": 1,
        "types": [
          "悪"
        ],
        "weakness": {
          "types": [
            "雷"
          ],
          "value": "×2"
        },
        "resistance": {
          "types": [
            "闘"
          ],
          "value": "-30"
        },
        "stage": 0,
        "basic": true,
        "prizeCount": 2,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50065.json",
        "sha256": "0a312baeb9dcd6591984e0d6269d37aa5d79c93153b97653600f20a4bfd683e3",
        "htmlSha256": "0a312baeb9dcd6591984e0d6269d37aa5d79c93153b97653600f20a4bfd683e3",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50238",
    {
      "officialCardId": "50238",
      "name": "アシレーヌ",
      "deckName": "アシレーヌ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50238",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M5/050238_P_ASHIRENU.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "アクアリターン",
          "cost": [
            "水",
            "無色"
          ],
          "damage": "120",
          "text": "このポケモンと、ついているすべてのカードを、山札にもどして切る。",
          "effectId": "reference-50238-attack-0",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": false,
            "sharedWording": true
          }
        }
      ],
      "abilities": [
        {
          "name": "まんたんメロディ",
          "text": "自分の番に、このカードを手札から出して進化させたとき、1回使える。自分のポケモン1匹のHPを、すべて回復する。",
          "effectId": "reference-50238-ability-0",
          "plan": {
            "mechanic": "MASS_HEAL_OWN",
            "commands": [
              "HEAL"
            ],
            "type": null,
            "target": "choice",
            "amount": "all",
            "origin": "evolve",
            "sharedWording": true
          }
        }
      ],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 150,
        "evolvesFrom": "オシャマリ",
        "retreatCost": 2,
        "types": [
          "水"
        ],
        "weakness": {
          "types": [
            "雷"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 2,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50238.json",
        "sha256": "c39211c900b84e9cd2159799447af372df3594a9c004c05cf38f9e893d65bcc6",
        "htmlSha256": "c39211c900b84e9cd2159799447af372df3594a9c004c05cf38f9e893d65bcc6",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50305",
    {
      "officialCardId": "50305",
      "name": "アシレーヌ",
      "deckName": "アシレーヌ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50305",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M5/050305_P_ASHIRENU.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "アクアリターン",
          "cost": [
            "水",
            "無色"
          ],
          "damage": "120",
          "text": "このポケモンと、ついているすべてのカードを、山札にもどして切る。",
          "effectId": "reference-50305-attack-0",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": false,
            "sharedWording": true
          }
        }
      ],
      "abilities": [
        {
          "name": "まんたんメロディ",
          "text": "自分の番に、このカードを手札から出して進化させたとき、1回使える。自分のポケモン1匹のHPを、すべて回復する。",
          "effectId": "reference-50305-ability-0",
          "plan": {
            "mechanic": "MASS_HEAL_OWN",
            "commands": [
              "HEAL"
            ],
            "type": null,
            "target": "choice",
            "amount": "all",
            "origin": "evolve",
            "sharedWording": true
          }
        }
      ],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 150,
        "evolvesFrom": "オシャマリ",
        "retreatCost": 2,
        "types": [
          "水"
        ],
        "weakness": {
          "types": [
            "雷"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 2,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50305.json",
        "sha256": "ef9cf1e28de252110f1a4bc62ee16f9f3d30306920ee2d1c8e21f192beb61703",
        "htmlSha256": "ef9cf1e28de252110f1a4bc62ee16f9f3d30306920ee2d1c8e21f192beb61703",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "48350",
    {
      "officialCardId": "48350",
      "name": "エクスレッグ",
      "deckName": "エクスレッグ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/48350",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M2/048350_P_EKUSUREGGU.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "けたぐり",
          "cost": [
            "草"
          ],
          "damage": "30",
          "text": "",
          "effectId": "reference-48350-attack-0",
          "plan": {
            "mechanic": "VANILLA_DAMAGE",
            "commands": [
              "DAMAGE"
            ]
          }
        },
        {
          "name": "ジャンプシュート",
          "cost": [
            "無色",
            "無色",
            "無色"
          ],
          "damage": "150",
          "text": "このポケモンと、ついているすべてのカードを、山札にもどして切る。",
          "effectId": "reference-48350-attack-1",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": false,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 120,
        "evolvesFrom": "マメバッタ",
        "retreatCost": 1,
        "types": [
          "草"
        ],
        "weakness": {
          "types": [
            "炎"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 1,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/48350.json",
        "sha256": "d1468de7a335284d05079ca74cc38859419c6c6da60526d4f5a05e5ec95195e6",
        "htmlSha256": "d1468de7a335284d05079ca74cc38859419c6c6da60526d4f5a05e5ec95195e6",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "47127",
    {
      "officialCardId": "47127",
      "name": "グレイシアex",
      "deckName": "グレイシアex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/47127",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV8a/047127_P_GUREISHIAEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "フロストバレット",
          "cost": [
            "水",
            "無色"
          ],
          "damage": "110",
          "text": "相手のベンチポケモン1匹にも、30ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-47127-attack-0",
          "plan": {
            "mechanic": "ATTACK_SPLASH_DAMAGE",
            "commands": [
              "DAMAGE"
            ],
            "benchDamage": 30
          }
        },
        {
          "name": "ユークレース",
          "cost": [
            "草",
            "水",
            "悪"
          ],
          "damage": "0",
          "text": "ダメカンが6個のっている相手のポケモンを1匹選び、きぜつさせる。",
          "effectId": "reference-47127-attack-1",
          "plan": {
            "mechanic": "ATTACK_DIRECT_KNOCKOUT",
            "commands": [
              "ADD_STATE"
            ],
            "mode": "chosenCounters",
            "count": 6,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 270,
        "evolvesFrom": "イーブイ",
        "retreatCost": 1,
        "types": [
          "水"
        ],
        "weakness": {
          "types": [
            "鋼"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 1,
        "basic": false,
        "prizeCount": 2,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/47127.json",
        "sha256": "51fe625c458fa332a7bb0932065ff5e1d408077f88bff252815ac6a5cb311c1f",
        "htmlSha256": "51fe625c458fa332a7bb0932065ff5e1d408077f88bff252815ac6a5cb311c1f",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "48878",
    {
      "officialCardId": "48878",
      "name": "グレイシアex",
      "deckName": "グレイシアex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/48878",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/MC/048878_P_GUREISHIAEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "フロストバレット",
          "cost": [
            "水",
            "無色"
          ],
          "damage": "110",
          "text": "相手のベンチポケモン1匹にも、30ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-48878-attack-0",
          "plan": {
            "mechanic": "ATTACK_SPLASH_DAMAGE",
            "commands": [
              "DAMAGE"
            ],
            "benchDamage": 30
          }
        },
        {
          "name": "ユークレース",
          "cost": [
            "草",
            "水",
            "悪"
          ],
          "damage": "0",
          "text": "ダメカンが6個のっている相手のポケモンを1匹選び、きぜつさせる。",
          "effectId": "reference-48878-attack-1",
          "plan": {
            "mechanic": "ATTACK_DIRECT_KNOCKOUT",
            "commands": [
              "ADD_STATE"
            ],
            "mode": "chosenCounters",
            "count": 6,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 270,
        "evolvesFrom": "イーブイ",
        "retreatCost": 1,
        "types": [
          "水"
        ],
        "weakness": {
          "types": [
            "鋼"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 1,
        "basic": false,
        "prizeCount": 2,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/48878.json",
        "sha256": "7c5da457808c352891668ce3b01d56c0fef2ba86250505887ec2e87de39beb44",
        "htmlSha256": "7c5da457808c352891668ce3b01d56c0fef2ba86250505887ec2e87de39beb44",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "49250",
    {
      "officialCardId": "49250",
      "name": "サーフゴー",
      "deckName": "サーフゴー",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/49250",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/MC/049250_P_SAFUGO.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "リッチストライク",
          "cost": [
            "鋼"
          ],
          "damage": "30+",
          "text": "この番、このポケモンが「コレクレー」から進化していたなら、90ダメージ追加。",
          "effectId": "reference-49250-attack-0",
          "plan": {
            "mechanic": "MASS_BOARD_BONUS",
            "commands": [
              "DAMAGE"
            ],
            "predicate": "evolvedFromThisTurn",
            "base": 30,
            "bonus": 90,
            "name": "コレクレー",
            "sharedWording": true
          }
        },
        {
          "name": "サーフリターン",
          "cost": [
            "無色",
            "無色",
            "無色"
          ],
          "damage": "100",
          "text": "のぞむなら、このポケモンと、ついているすべてのカードを、自分の山札にもどして切る。",
          "effectId": "reference-49250-attack-1",
          "plan": {
            "mechanic": "ATTACK_RETURN_SELF_DECK",
            "commands": [
              "DAMAGE",
              "RETURN_TO_DECK",
              "SHUFFLE_DECK"
            ],
            "optional": true,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 130,
        "evolvesFrom": "コレクレー",
        "retreatCost": 2,
        "types": [
          "鋼"
        ],
        "weakness": {
          "types": [
            "炎"
          ],
          "value": "×2"
        },
        "resistance": {
          "types": [
            "草"
          ],
          "value": "-30"
        },
        "stage": 1,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/49250.json",
        "sha256": "0a3eea9c284ffc3a44233d89c9c2886bf8e2d1009e06721d43a3670a34874655",
        "htmlSha256": "0a3eea9c284ffc3a44233d89c9c2886bf8e2d1009e06721d43a3670a34874655",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50064",
    {
      "officialCardId": "50064",
      "name": "メガジガルデex",
      "deckName": "メガジガルデex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50064",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/050064_P_MJIGARUDEEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "ガイアウェーブ",
          "cost": [
            "闘",
            "闘",
            "闘"
          ],
          "damage": "200",
          "text": "次の相手の番、このポケモンが受けるワザのダメージは「-30」される。",
          "effectId": "reference-50064-attack-0",
          "plan": {
            "mechanic": "ATTACK_DAMAGE_REDUCTION",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "amount": 30
          }
        },
        {
          "name": "ムニキスゼロ",
          "cost": [
            "闘",
            "闘",
            "闘",
            "闘",
            "闘"
          ],
          "damage": "0",
          "text": "相手のポケモン全員に対して、それぞれ1回ずつコインを投げ、オモテが出たポケモン全員に、それぞれ150ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-50064-attack-1",
          "plan": {
            "mechanic": "ATTACK_COIN_PER_TARGET",
            "commands": [
              "COIN_FLIP",
              "DAMAGE"
            ],
            "amount": 150,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 310,
        "evolvesFrom": null,
        "retreatCost": 2,
        "types": [
          "闘"
        ],
        "weakness": {
          "types": [
            "草"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 0,
        "basic": true,
        "prizeCount": 3,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50064.json",
        "sha256": "8e96b85005554496f2e55ac931a5fab7b45106be8f638d21ccb269097549ecfc",
        "htmlSha256": "8e96b85005554496f2e55ac931a5fab7b45106be8f638d21ccb269097549ecfc",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50080",
    {
      "officialCardId": "50080",
      "name": "メガジガルデex",
      "deckName": "メガジガルデex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50080",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/050080_P_MJIGARUDEEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "ガイアウェーブ",
          "cost": [
            "闘",
            "闘",
            "闘"
          ],
          "damage": "200",
          "text": "次の相手の番、このポケモンが受けるワザのダメージは「-30」される。",
          "effectId": "reference-50080-attack-0",
          "plan": {
            "mechanic": "ATTACK_DAMAGE_REDUCTION",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "amount": 30
          }
        },
        {
          "name": "ムニキスゼロ",
          "cost": [
            "闘",
            "闘",
            "闘",
            "闘",
            "闘"
          ],
          "damage": "0",
          "text": "相手のポケモン全員に対して、それぞれ1回ずつコインを投げ、オモテが出たポケモン全員に、それぞれ150ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-50080-attack-1",
          "plan": {
            "mechanic": "ATTACK_COIN_PER_TARGET",
            "commands": [
              "COIN_FLIP",
              "DAMAGE"
            ],
            "amount": 150,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 310,
        "evolvesFrom": null,
        "retreatCost": 2,
        "types": [
          "闘"
        ],
        "weakness": {
          "types": [
            "草"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 0,
        "basic": true,
        "prizeCount": 3,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50080.json",
        "sha256": "c79cc1eafa0b80339f3343c3403699800a4157f1764dd532b007e6c1145e01df",
        "htmlSha256": "c79cc1eafa0b80339f3343c3403699800a4157f1764dd532b007e6c1145e01df",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "50084",
    {
      "officialCardId": "50084",
      "name": "メガジガルデex",
      "deckName": "メガジガルデex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/50084",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/050084_P_MJIGARUDEEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "ガイアウェーブ",
          "cost": [
            "闘",
            "闘",
            "闘"
          ],
          "damage": "200",
          "text": "次の相手の番、このポケモンが受けるワザのダメージは「-30」される。",
          "effectId": "reference-50084-attack-0",
          "plan": {
            "mechanic": "ATTACK_DAMAGE_REDUCTION",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "amount": 30
          }
        },
        {
          "name": "ムニキスゼロ",
          "cost": [
            "闘",
            "闘",
            "闘",
            "闘",
            "闘"
          ],
          "damage": "0",
          "text": "相手のポケモン全員に対して、それぞれ1回ずつコインを投げ、オモテが出たポケモン全員に、それぞれ150ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-50084-attack-1",
          "plan": {
            "mechanic": "ATTACK_COIN_PER_TARGET",
            "commands": [
              "COIN_FLIP",
              "DAMAGE"
            ],
            "amount": 150,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 310,
        "evolvesFrom": null,
        "retreatCost": 2,
        "types": [
          "闘"
        ],
        "weakness": {
          "types": [
            "草"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 0,
        "basic": true,
        "prizeCount": 3,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/50084.json",
        "sha256": "348d89a85e679a698cfffea02b4e29909095ac7e13a77abbd1867996c5c946cf",
        "htmlSha256": "348d89a85e679a698cfffea02b4e29909095ac7e13a77abbd1867996c5c946cf",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "49679",
    {
      "officialCardId": "49679",
      "name": "メガジガルデex",
      "deckName": "メガジガルデex",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/49679",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M3/049679_P_MJIGARUDEEX.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "ガイアウェーブ",
          "cost": [
            "闘",
            "闘",
            "闘"
          ],
          "damage": "200",
          "text": "次の相手の番、このポケモンが受けるワザのダメージは「-30」される。",
          "effectId": "reference-49679-attack-0",
          "plan": {
            "mechanic": "ATTACK_DAMAGE_REDUCTION",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "amount": 30
          }
        },
        {
          "name": "ムニキスゼロ",
          "cost": [
            "闘",
            "闘",
            "闘",
            "闘",
            "闘"
          ],
          "damage": "0",
          "text": "相手のポケモン全員に対して、それぞれ1回ずつコインを投げ、オモテが出たポケモン全員に、それぞれ150ダメージ。［ベンチは弱点・抵抗力を計算しない。］",
          "effectId": "reference-49679-attack-1",
          "plan": {
            "mechanic": "ATTACK_COIN_PER_TARGET",
            "commands": [
              "COIN_FLIP",
              "DAMAGE"
            ],
            "amount": 150,
            "sharedWording": true
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 310,
        "evolvesFrom": null,
        "retreatCost": 2,
        "types": [
          "闘"
        ],
        "weakness": {
          "types": [
            "草"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 0,
        "basic": true,
        "prizeCount": 3,
        "rulePokemon": true,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/49679.json",
        "sha256": "e7edd6c4634c51cf8e2353c55dbcdb70927a5b8555b9a75a69dc993f6f527b66",
        "htmlSha256": "e7edd6c4634c51cf8e2353c55dbcdb70927a5b8555b9a75a69dc993f6f527b66",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ]
]);
const atomicLedger = require('../reports/official-effect-continuation/atomic-battle-connection.json');
function repairedExactEngineFailure(row) {
  const id=String(row.id);
  if (row.reason!=='ENGINE_EXECUTION_FAILED'||!exactReexecutedRecords.has(id)||
      next.baseCommit!=='ea41ea2310fa94e5cfb5afbb5b8efed1c04fae16'||
      !laterIds.has(id)||!atomicLedger.entries.some(e=>String(e.officialCardId)===id&&e.state==='QUALIFIED_PREPUBLICATION')) return false;
  assert.deepEqual(connected.get(id),exactReexecutedRecords.get(id),'Re-executed exact print changed: '+id);
  return true;
}
// The exact 85-print release is derived from the complete slots in run 46267470998
// and re-executed on its isolated scope in run 46268855367.
const currentEngineRepairDigests=new Map([
  ["45755","e14ec0d943d26e3a82c744ba345969761c91253a8f10df4708f90f8eabcfaee2"],
  ["45852","8539860a253ffea33fb7fac4fb6753552f22bbe240c290b5adaf48fffc13ea07"],
  ["46751","b9dfc010d6c56d422b8cffac2cfedfc40857793687c0b870c8382be39879f586"],
  ["50113","f13138e161bac46f166766d4ed8a452773e282c94831e14306836ad9d5cfc0f5"],
  ["50187","94fbb2ecdd162f58f14268ae9e4c446e62997727409f2848c0c05c85df95d1a6"],
  ["50225","b52a49841669522e5a4622abfd6381ca0113d57256c4e2f47320f87a3e47b5af"],
  ["49142","a44daa573218942676289b2975c4245be73e26789bb8b5c8b545dc50a20bf878"],
]);
function repairedCurrentEngineFailure(row){
  const id=String(row.id),hash=currentEngineRepairDigests.get(id);
  if(row.reason!=='ENGINE_EXECUTION_FAILED'||!hash||next.baseCommit!=='53849009cb9e1e9899f35b59a8b6b7aee5275e79'||
    !laterIds.has(id)||!atomicLedger.entries.some(e=>String(e.officialCardId)===id&&e.state==='QUALIFIED_PREPUBLICATION'))return false;
  assert(connected.has(id),'Exact re-executed print missing: '+id);
  assert.equal(compiledDigest(connected.get(id)),hash,'Exact re-executed print changed: '+id);
  return true;
}
for (const row of checkpoint.blockers) {
  assert(blockedReasons.has(row.reason), 'Unknown blocker reason: '+row.reason);
  if(laterIds.has(String(row.id))) {
    // The exact Retry Badge re-execution in run 46207562236 passed after the
    // coin-event evidence correction. Retain all other hard-blocker exclusions.
    const repairedRetryBadge=String(row.id)==='50293'&&row.reason==='ENGINE_EXECUTION_FAILED'&&next.baseCommit==='47a1fff07182ae67dc133963201b85b8d12b291c'&&require('../reports/official-effect-continuation/atomic-battle-connection.json').entries.some(e=>String(e.officialCardId)==='50293'&&e.state==='QUALIFIED_PREPUBLICATION')&&connected.get('50293')?.mainPlan?.mechanic==='TOOL_RETRY_BADGE';
    assert(row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'||row.reason==='DEFERRED_EXACT_TARGET_SCOPE'||repairedRetryBadge||repairedExactEngineFailure(row)||repairedCurrentEngineFailure(row),'Earlier hard blocker cannot be superseded: '+row.id);
    assert(!next.blockers.some(b=>String(b.id)===String(row.id)),'Later candidate is still blocked: '+row.id);
  } else if (!priorSupersedes(row)) assert(!connected.has(String(row.id)), 'Withheld candidate must stay out of the release: '+row.id);
}
for (const row of next.blockers) {
  assert(!laterIds.has(String(row.id)),'Later candidate cannot also be withheld: '+row.id);
  const id = String(row.id);
  // The old next-batch checkpoint may predate this exact-target replay.
  // Only a deferred scope entry can be superseded by current verified evidence.
  if (currentIds.has(id)) {
    assert.equal(row.reason,'DEFERRED_EXACT_TARGET_SCOPE','Later hard blocker cannot be superseded: '+id);
    assert(!withheld.has(id),'Current candidate is still blocked: '+id);
  } else assert(!connected.has(id),'Later withheld candidate must stay out of release: '+id);
}
for (const id of ids) {
  assert(!withheld.has(id)||laterIds.has(id)||checkpoint.blockers.some(row=>String(row.id)===id&&priorSupersedes(row)), 'Qualified print cannot also be withheld: '+id);
  const print = printable.get(id);
  assert(print, 'Not in official searchable catalog: '+id);
  // Current regulation prints and *officially catalogued basic Energy
  // reprints* are the only two release scopes. Any other historic printing
  // must remain blocked; matching a same-name print is never sufficient.
  const isHIJ = ['H','I','J'].includes(print.regulationMark) && print.legality === 'printed-hij';
  const isBasic = verifiedBasicException(print);
  assert(isHIJ || isBasic, 'Official regulation/exception not verified: '+id);
  const plan = connected.get(id);
  assert(plan, 'No verified engine plan for print: '+id);
  assert.equal(plan.name, print.source.identityName, 'Official identity mismatch: '+id);
  assert.equal(plan.imageSourceUrl, print.source.identityImageUrl,
    'Official print JPEG identity mismatch: '+id);
  assert.equal(plan.officialPageUrl,
    'https://www.pokemon-card.com/card-search/details.php/card/'+id,
    'Official page not the exact physical printing: '+id);
  assert(/^[a-f0-9]{64}$/.test(plan.source?.sha256 || ''),
    'No verified official page SHA: '+id);
  if (isBasic) {
    const type = print.source.identityName.match(/^基本([草炎水雷超闘悪鋼])エネルギー$/)?.[1];
    assert(type, 'Unrecognized basic Energy type: '+id);
    assert.equal(plan.category,'energy','Non-Energy must never inherit a basic Energy exemption: '+id);
    assert.equal(plan.mainPlan?.mechanic,'BASIC_ENERGY', 'Basic Energy effect not attached: '+id);
    assert.equal(plan.facts?.basicEnergyType,type,'Official basic Energy type mismatch: '+id);
    assert.equal(plan.text,'','A special Energy effect must not be silently treated as basic: '+id);
  }
}
console.log('PASS '+ids.length+' candidate H/I/J or official-basic-energy-exception printings have exact official ID/name/JPEG/SHA; '+withheld.size+' unverified withheld');
