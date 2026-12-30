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
// #301: public run 46271500724, independent audit 46273440243; exact compiled records from main ee672ad.
const prior301Public = new Map([
  ["45169",{"reason":null,"hash":"3577e990b57b58538f210c63a57094996515acb74092a41bd1f47d20e1211a2b"}],
  ["45189",{"reason":null,"hash":"2ba466cc9f0d7aa668e3c61518fb1f54a2a51d0aa36585ef37c86fc56cd340dd"}],
  ["45190",{"reason":null,"hash":"1771f416e5bd5d769016179e3246143ed8f146a2c49deb06239a12ba4c7d46a8"}],
  ["45522",{"reason":null,"hash":"351baedd8b4a3baa2baa951af0816704c980d771d16f0d2a97b2f515c336df48"}],
  ["45581",{"reason":null,"hash":"a234e62e18b0af1af41d62bbe48d8a0d10f789648e5320045c88a568261cdc2c"}],
  ["45587",{"reason":null,"hash":"504f1d9e15e0c652157cb48074bd49ccdaba1f33e0c0c059316f88c89f41a844"}],
  ["45755",{"reason":"ENGINE_EXECUTION_FAILED","hash":"e14ec0d943d26e3a82c744ba345969761c91253a8f10df4708f90f8eabcfaee2"}],
  ["45852",{"reason":"ENGINE_EXECUTION_FAILED","hash":"8539860a253ffea33fb7fac4fb6753552f22bbe240c290b5adaf48fffc13ea07"}],
  ["45880",{"reason":null,"hash":"3ffde380a7833c817298ef6c2a069f1686fa6b5c3d4ea19f4421f6a72f398821"}],
  ["46014",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"76d8113539e6560e458e4d2958b17a2eb8de7209328140b01db45ada82b31653"}],
  ["46020",{"reason":null,"hash":"fe94c887997d354f924aef2dfd8b6effac36b0b972d4427e1b172076cfdecd8f"}],
  ["46126",{"reason":null,"hash":"482a7645521c08c1cd08e70b60dcf5fe8e3b3d442a1504d123160d780c350661"}],
  ["46244",{"reason":null,"hash":"ebad9d6f0dbc0130efd04b098be48e224aa8552528845da1b2151dd732ea6381"}],
  ["46255",{"reason":null,"hash":"399e68892617044de1af85680e4b4e79214766883b675908bf0d4960aac7f4ad"}],
  ["46271",{"reason":null,"hash":"a95dad096ae0bcb916704a2c00cfc50b5d294cfcd0dd06b39d6bf1142c84e2f6"}],
  ["46317",{"reason":null,"hash":"a6b588d8125c912720f08a1b84762044460adbfee9f46e1d70e9130a25490f04"}],
  ["46433",{"reason":null,"hash":"28e4445ab79010493ca694185e029aaae80135d376ad7c8863024ea55a62aff4"}],
  ["46536",{"reason":null,"hash":"8c2058da5c62b595bc24ef3c58a40c77a108f25c0cfe596891611e994cf2f608"}],
  ["46751",{"reason":"ENGINE_EXECUTION_FAILED","hash":"b9dfc010d6c56d422b8cffac2cfedfc40857793687c0b870c8382be39879f586"}],
  ["46794",{"reason":null,"hash":"6294157679c837328742fc2f1bebcc2f891efad9c6e83f292e36ad82aecf7700"}],
  ["47274",{"reason":null,"hash":"795750f2f238d3ea1a3f8d20244f7e68c31f0e2e260e08d264533c252599096b"}],
  ["47300",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"60566cd3bdba9e9eeec199cf01b2603caf43afcd21ece4f03e5a60708229b489"}],
  ["47366",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"ee6cbfd05f4d7b26b9e6f566baeefb07fab0f7d42ac23f533fcc24b679ee35e7"}],
  ["47399",{"reason":null,"hash":"0e9b5e07fc5c7420559ccf7f207635d8d9aa8a235b10938ef4b9fdbedc180370"}],
  ["47410",{"reason":null,"hash":"91a46f24253d5c2aad03773a7a21c328c64d332974272a01a750cf7a0e62bc95"}],
  ["47461",{"reason":null,"hash":"4386b2361dcaae3403200a6a864bf1297a43ea6a9275defdf4da471160591fad"}],
  ["47468",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"ef0b1d6052cccc08bb8f148a726bdb20df554ea4459f64926422d3584aecbf47"}],
  ["47504",{"reason":null,"hash":"c24e079e968e050d494da0a873832b54ad2eb41b2c3642b9aa5b6871f95fc7e0"}],
  ["47511",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"1deacb8d8101a8be3eef0b5df222c715c3c62b2219f5f6fbb986dc576fb41ced"}],
  ["47543",{"reason":null,"hash":"b0d93cdf20462beb7efb652d4670d282adf6d8e0376aa092d11ad5f0d8489b59"}],
  ["47563",{"reason":null,"hash":"47eebe9dc6c2c442489d7c3f60508ae227741285301afb67353679be06ca092b"}],
  ["47657",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"6ffa9a58c660030fc101295273ccbb80f1c2c99595e42e86bad81b559f1ccde3"}],
  ["47686",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"39954d9904576f77d6ade34087c6bc4af6b01200ae17e8e59c9bacadb02947e6"}],
  ["47765",{"reason":null,"hash":"b5cbb8768cfacc1d0cbc30065a0ba05fed83ebd67ae68934fa80bcfc2253729e"}],
  ["47807",{"reason":null,"hash":"fec8b5cbda3b89cac191191a7a0194735047259e9fab63f42e8ba13757ab0ed7"}],
  ["47916",{"reason":null,"hash":"bf19d7d7dad2be6bb9353a0f87f2481960f97411b8e675b68227ebfeb9d2be78"}],
  ["47936",{"reason":null,"hash":"d2f729fef4177a8a6efcbb927569ada7f0b7853114cc30148b426b1a3a35f0b0"}],
  ["48030",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"8bf68754c0c44b1e29befcd1516843c70137ada61ee26fc915167fe56326f588"}],
  ["48057",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"18a54c3cb0f3097c0af7e116ddbd5b9b3e8f7461a56d0a958c4005a3ef0f56b8"}],
  ["48343",{"reason":null,"hash":"e8b9414250f24bc841b8b2d21c288147ee01df454cce7acdc6bbd2cf489d19ef"}],
  ["48348",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"338e69a8d0b79f002ae29e4ee93797d7c51920a8831a27679011d0674dbdbe45"}],
  ["48351",{"reason":null,"hash":"7dc78c2463f0e7d3b1c219f3c35309d8d037b13eff0af92d3d3395cb4f1c41be"}],
  ["48360",{"reason":null,"hash":"45b03ad09e45931ac88a0e37d9341924155ae7fff43a36e49794ec0a68da5a5d"}],
  ["48381",{"reason":null,"hash":"b8304054d4bc7aa7cb8d0f37e4062d161b8a033f012bb6723bf74f78e328b248"}],
  ["48426",{"reason":null,"hash":"63ec664e97f15a16f79196e9a35795feaac2543a2b9879eee9bb2f67dab5576f"}],
  ["48532",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"1f35a73a9e667608d4990067e7ae21f8dc11fe94e221329f2f8e2190b2457701"}],
  ["48572",{"reason":null,"hash":"0e5673b18230dc3298021acbd79b212c4dae1856ee683ff4a05a937342bf2ffe"}],
  ["48590",{"reason":null,"hash":"a2160f9206184ae0cc58f937a2265394f42ef9e69f0d9dfb093c71ac1a136223"}],
  ["48662",{"reason":null,"hash":"97cbcace66e7e1271d218820cc00e5e637c4d338a2a51059cdc987501159d8b3"}],
  ["48666",{"reason":null,"hash":"477b6eb75d5e15ee7430cf130ba69a9545cbb67e54b306a88dfa409c2d75c403"}],
  ["48719",{"reason":null,"hash":"b61f9ed505728d746b9042f2c680ba58510163fad3e5f3b44683fb754af9846e"}],
  ["48749",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"1f0d92aaa9087a772ad3029dfe9cd9ff2417f9083273d2b0636b432a57d76fa4"}],
  ["48816",{"reason":null,"hash":"968e0beeedb1650b3157f9e35bf628c90be8e0925a2430bb98cbbc4fe7091513"}],
  ["48929",{"reason":null,"hash":"ae2c88a4a787785cc413ec920b700fbb36163676d8222de5d684e5e2d1ffd61d"}],
  ["49124",{"reason":null,"hash":"91e64cb17d920b8d713152ac3208c743b2a09a078c029e87ea9360cb0b21d249"}],
  ["49142",{"reason":"ENGINE_EXECUTION_FAILED","hash":"a44daa573218942676289b2975c4245be73e26789bb8b5c8b545dc50a20bf878"}],
  ["49146",{"reason":null,"hash":"518ad4f9c400eefe47d26f88787be7a32800b0177f3fc885d3594b74dfd612f2"}],
  ["49147",{"reason":null,"hash":"efdc3b361a1008a5f5a29373677339e1038579265b8b950771d1ebb6d65b83ad"}],
  ["49345",{"reason":null,"hash":"78550445bdeade5c16cc5016fef56a26140bcac3837b543b8e20cc98cebff3bb"}],
  ["49649",{"reason":null,"hash":"d33b8510bfa8b2be2f33665124697f6af2f8b3e5179594124e0575268d6b4f54"}],
  ["49684",{"reason":null,"hash":"7d72a692757d57c9b5ddfdfd3061458f633ab3035c373ce9fb4b28af9876cd48"}],
  ["50057",{"reason":null,"hash":"0fde8d52845f0121cb50666ce848111258a5c5405b839c3dd593bf0da53cbb8a"}],
  ["50061",{"reason":null,"hash":"44aac7f12370cb3f90e8082a9a968b2788fd30ce9d10e16979378616014dc436"}],
  ["50091",{"reason":null,"hash":"7c75676307d2c798b13dc177166bdaa4f53cb1a50459d4816a2ea6da596e8e0a"}],
  ["50110",{"reason":null,"hash":"5c1a776a8d9ca9a9a4bef675a0c1a3da69838157ebc050c8e8b8bf37f3e04340"}],
  ["50113",{"reason":"ENGINE_EXECUTION_FAILED","hash":"f13138e161bac46f166766d4ed8a452773e282c94831e14306836ad9d5cfc0f5"}],
  ["50134",{"reason":null,"hash":"ff9986980cc6c138976357f15814325f2d09a4fcaaf3441d551477639f89e622"}],
  ["50139",{"reason":null,"hash":"3d52ecfa53790a665d08b38d564c1726012a9c0da17f50c1bd7497ccc12dee82"}],
  ["50187",{"reason":"ENGINE_EXECUTION_FAILED","hash":"94fbb2ecdd162f58f14268ae9e4c446e62997727409f2848c0c05c85df95d1a6"}],
  ["50190",{"reason":null,"hash":"5feff186c53da36a3367150a2060c0ca7a7fda92815288165e592e1ab03ddb21"}],
  ["50225",{"reason":"ENGINE_EXECUTION_FAILED","hash":"b52a49841669522e5a4622abfd6381ca0113d57256c4e2f47320f87a3e47b5af"}],
  ["50232",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"ac682aa43ddf9e57a542d7e0926ee2ba8f35b232794d6b6446356f7b6218f1cf"}],
  ["50242",{"reason":null,"hash":"256ae90c89138db4273a3f81448e8234fb6d51b39c0bf7521ff1d729a1bf7e85"}],
  ["50247",{"reason":null,"hash":"d0c6b7c4f501c0742c789497429c272bacc5f8c959ebe3da9d6f69a7e76c5454"}],
  ["50275",{"reason":null,"hash":"728a7524fa4813c2dd42e7da9827a80e7b84626aa044dcdb05cde23d73d61821"}],
  ["50306",{"reason":null,"hash":"1104109b3c8e16156a5ebf8dc15dd65824f6f893c1ae7f096acbef6d6452a3e1"}],
  ["50459",{"reason":null,"hash":"174971055205b1de8f2cb2126170d5e96df8a613cd3f8b07908707aee5702c2c"}],
  ["50617",{"reason":null,"hash":"525f9dadf889c50883987022f40ef3da5bb62358790306930095fff347086b08"}],
  ["50634",{"reason":null,"hash":"efafdcd393c11f7096c8a2ab439e32982b0caf6758b46fb3ba5cc7a94c07db07"}],
  ["50667",{"reason":null,"hash":"9ba8cc9f25e27f0e040101fb486606f7876f92125e9b2425a5a2ff628b5e7748"}],
  ["50674",{"reason":null,"hash":"58ac90d30df454984a8927ffba021623f30c5773d912cb7adf650ca84eb09585"}],
  ["50695",{"reason":null,"hash":"89a616702c459e8f0102346d80f5274326b59f7a000cc946fcb9a0ceb753cbef"}],
  ["50701",{"reason":null,"hash":"b0f4e1c9ddc36e1a19690d8979b5298c0e5006c19704c936c2b2f76d22c413ce"}],
  ["50863",{"reason":null,"hash":"fd22335dac9b63c239f69cdb795a1b31b46fd4abf81c47fd3fbc011f4bfffd6c"}],
  ["50928",{"reason":null,"hash":"9f3a80ba483781f6e7ae0e602d735b43d1c583cbfbfb29cff275d8de99b3dfd8"}],
]);
for(const [id,entry] of prior301Public){
  assert(connected.has(id),'Prior #301 public print missing: '+id);
  assert.equal(compiledDigest(connected.get(id)),entry.hash,'Prior #301 public print changed: '+id);
}
// #302: public run 46344851159, independent audit 46346972096; exact records from main 10c06dce.
const prior302Public=new Map([
  ["50707",{"reason":null,"hash":"043932eacc37ae5cd28e87ef5169d91ef6ab1198964730b9b6caf6c950d1dae2"}],
  ["45738",{"reason":null,"hash":"bb65fa98d714d3210f4f0623b0904c9d023e3406b6494d783e3592adb63d3fbd"}],
  ["46380",{"reason":null,"hash":"dd873903c8fee024f7bab212b9003216459a3f51d3d8047e09bb4bf20ba6e9a3"}],
  ["46636",{"reason":null,"hash":"2e2c7a37a99b925d770db888479029e244cf9ebe3ca9d51be3b51ddfe3d2da32"}],
  ["46718",{"reason":null,"hash":"16a72cba5b11e7a4b0fa3f93279c30a70cc2fe0401381ca9b6b6f425a051b168"}],
  ["45299",{"reason":null,"hash":"45eee5f0be19282b196fca40337588ae5147e9beb181ebdaf38bcf91866354b1"}],
  ["47302",{"reason":null,"hash":"b890ca12b74b679100c29dd0753af250a45c392e7ba35ad36748f81e388f22f2"}],
  ["45626",{"reason":null,"hash":"a23ca7cff703d3d53c423f502249de838982e8f241d572597eb1908d126bc13d"}],
  ["45673",{"reason":null,"hash":"5a6efc95d1204259cf4b8d8078aef047076fcda32a1726aa29f44b271eaa8636"}],
  ["47426",{"reason":"EXECUTION_EVIDENCE_INCOMPLETE","hash":"492871a35ddd021d0db06c793f0d4c1ab4483fecb50cb90bb6f91e0647c54669"}],
  ["48535",{"reason":null,"hash":"9110c218e727e847114380f3c8f25289dbf981b6ad9370f4ebbbb0118e25d011"}],
  ["45161",{"reason":null,"hash":"43ddd89b16f12f84e7c606f4c44c4c33e88678527668c8ff7e788ff3f3ceb1cb"}],
  ["45724",{"reason":null,"hash":"2a0cda8ce4defb44da69bc454baae2e6f7b6ecebe2cc5a22401de784709194bb"}],
  ["45846",{"reason":null,"hash":"c695c4fd5481232ccaebad0d4bf3622dcb20d869c604d3f48dc9e2c1e4861be2"}],
  ["46210",{"reason":null,"hash":"37c4270c40e1bd6265ffc5e966ff1123b9e8f690938094de0dac2ce962f240a4"}],
  ["46695",{"reason":null,"hash":"4a4385f647e6e0381c7275cb36db624780f11808b3546e78dd8a6fd9e19111c4"}],
  ["46699",{"reason":null,"hash":"758383d87197b201dc36e40b0ef1f86d20f56b4343abc8166a221a1ca565a06a"}],
  ["46730",{"reason":null,"hash":"b275284b5f967223ea6770f3805a31825c856d3a97f48b0c51fd8988e8a533d0"}],
  ["49677",{"reason":null,"hash":"f3b571d06edf6b2edf467c3a84854350a74ecf5e543f8161c6af0393c9000aa8"}],
  ["50373",{"reason":null,"hash":"4d5069a3b203c15ec618289fa067906007dc61d6e105151d1ab25a8783fc8f3b"}],
  ["47442",{"reason":null,"hash":"ac6d4ebea0cc768579ad7eaf36ccb3e2adb93057168199e54eacf58f7fb480c8"}],
  ["47443",{"reason":null,"hash":"55cfb6cbd0c32c7a13fe00c4e4cdac572fbf1db73dcfb8d8cf6f806a1fe3cd05"}],
  ["48527",{"reason":null,"hash":"c101d9922e16e2941306eddc25ccd98618e26c3d8a4e4a70419b63b8f103d78c"}],
  ["48589",{"reason":null,"hash":"6acb97d12da2bc54b7f6f89ef69415062682961fad83baf4bb31e8b9e95ba457"}],
  ["48761",{"reason":null,"hash":"29937d33e31f86f3a3b639b755fa909852ef93f39e1976bfa83a37955b8c951d"}],
  ["49962",{"reason":null,"hash":"1b8fdb1b916b753939308ba32f1597fb44d46db3c08bfb0042155c721f86854a"}],
  ["47133",{"reason":null,"hash":"17323206a7c690512473839010a258540324237c7f283ce5867939ec6a12c4d3"}],
  ["48884",{"reason":null,"hash":"e78cb0cf673fab967778f1259abfeff8ecdbb525723fa891ef8ad803465a87be"}],
  ["49015",{"reason":null,"hash":"aa103027ea0ee41e085ef43b053440944ec36d5e386841a125877fd2f5bb8811"}],
  ["49140",{"reason":null,"hash":"63a6dc0cb4a486a973be35b80e3f1c8afe54292923baf53976350e7a60e268ee"}],
  ["48528",{"reason":null,"hash":"728b5a99315426752a4ce6524da2ff3aee81476559126eb54cd24fb7123a3aff"}],
  ["49954",{"reason":null,"hash":"d27b249ee2ace90689ea0dcd200be15cc484b034bdb4fffc1764e89e1bea8a46"}],
]);
for(const [id,entry] of prior302Public){
  assert(connected.has(id),'Prior #302 public print missing: '+id);
  assert.equal(compiledDigest(connected.get(id)),entry.hash,'Prior #302 public print changed: '+id);
}
const priorBatchSupersedes=row=>previousBatchBlockers.get(String(row.id))?.reason===row.reason;
const priorSupersedes = row => (prior302Public.get(String(row.id))?.reason===row.reason)||(prior301Public.get(String(row.id))?.reason===row.reason)||priorBatchSupersedes(row)||(String(row.id)==='46452'&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'||String(row.id)==='50293'&&row.reason==='ENGINE_EXECUTION_FAILED'||['45962','50930'].includes(String(row.id))&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE')&&priorPublicRecords.has(String(row.id));
// Exact four-shard execution and all ten Pixel 5 battle slots after paired placement.
const verifiedPairedDependencies = new Map([
  ["50356","556ccf91e8334234b21a17a18a24c32e52a4a0ba3f2bc98408efd33738738129"],
  ["50521","eca53a10b46cc3d7b1507fa22b5d98ff93a867f449a0911f65351ffafa63259e"],
  ["50377","a032efbd762ac94936f1f413fe28164d7662e6799faae4d6ef99b6e4adb4ff23"],
  ["50525","fd40e5b248e2de6a3579b3511486718164252a19f24c0f2b80574ae038d93572"],
  ["50408","2b613033a09e93b3f416b9966f78423e1a7943f56c3a94e01c9c022804903890"],
  ["50544","e8f4ecb4c1b0c95792620ad7bd367c60cee38b7549df63edd4a6352fc7fd7b3b"],
]);
function repairedPairedDependency(row){
  const id=String(row.id),hash=verifiedPairedDependencies.get(id);
  if(!hash||row.reason!=='EXECUTION_EVIDENCE_INCOMPLETE')return false;
  assert(connected.has(id),'Re-executed Stadium dependency missing: '+id);
  assert.equal(compiledDigest(connected.get(id)),hash,'Re-executed Stadium dependency changed: '+id);
  return true;
}
// Issue #291 / PR #306 verified every slot of these previously deferred
// exact records, including Pixel 5 battle and offline restore.
const verifiedDeferred291 = new Map([
  ...verifiedPairedDependencies,
  ["46415","8d2022bd259b73755b617ab558fa4ccf668d0fc0b4d82953064074e2d8240e2c"],
  ["45609","a936a93a653aa8eabb333ec4f27bb1a7530fc9e390ffb28fcc17f5f5d3266cb6"],
  ["45676","db4edc9d57c055f293803ccc32d6560acc8734b1c025c4a90bb0e87ba1b4fb4b"],
  ["46717","60f922a2675ee7395ff5a8a561104640de97f5e2a6100637869c957e7b4e37ec"],
  ["46787","b65d10cd5aed98036cb9a6b85f7b750e7a7c1a35784f83b791f24893b92b5e2a"],
  ["47144","9f6fb29ee596ae33dcbc4cb022ffabdd22722d7a2ab1bb235407e849e623eb31"],
  ["47145","15938a0f47b99bc344d780b573a0a89a007359adfca8dae5b4e20fc70e1fc8a8"],
  ["45895","95ade9acdc76086a4c2f1e69dfe9fbb113bf0efb03ccad58feb3e63f2192ebbf"],
  ["46047","9b123adb8085ff02fc2d3e40f4f9fca82b81bbf2f1a96fcb2ddcf05d32db18b7"],
  ["46727","9c3513df99d3b12220fc025b0776f10c203a232bfc1c2d65f761336f88aca107"],
  ["45894","b9985cba2863805ba02c044ec99fe11876fef2bb0f4d3bc7a70edbc445a4a03f"],
  ["46726","792c02d324c499ae4ea5e88290416aa49cd60b7e99ab3bcf5ee5a9f7cc09b194"],
  ["47839","121e0bce1609a61a94ac0029d7fdce8abdecd75d8eae5b4ddd1bdea55117ca15"],
  ["48458","bb8fb7204ab6acfa91adbc5d950af57e32e9040a6984a5b78bddc7c8207bf44d"],
  ["48595","97b8fa19939b70f716989367217e8e0d37d0f2a8863a99ba08893b231aa2cfe6"],
  ["48596","52e954ee00e011ceaa955651d7156249cb4c36bf86e26dc73e7e80271d35c332"],
  ["48998","89841fc15d565c93871601c8f3e82f27be701d1b532190292ad51cb6db5cbef1"],
  ["49025","11e81654342977762dd6f4a360ffec308de15dcf67d89408cad1707c700f53fe"],
  ["49026","d4698a8c0ecf04af609035963302773cc6596b59435618974a640c61f4d97513"],
  ["49206","765409a2a3fd7dea671d43082618e45f7e5133b19593bc7f24535df89ea260b6"],
  ["49282","f1511b389fe54cf592ac4111ef0a00309464df115e0f9cf1e120294a433173d4"],
  ["48264","ef1ad94112cff8f85620529e69e81570612d481c45154e2b03eecb1e52273af8"],
  ["49990","e70eca8095acab76ffbc7992bb41b88109498efee996dffab7d2dd7ecf95387b"],
  ["50000","613d76ca1232fd652190d14142185bc5bdd9c73fda791e7eb15a64ff8446295c"],
  ["50829","d079cd3bf76f8e4afc75b31bf627a4316426f0f72b396d7a3457667def220420"],
  ["46046","dae60b0922b56162e036854417ed48c784864e08d0c6319613ec7ccafd6b0646"],
  ["45912","b0b0439b0c56d455f0957216f0ff84dd266c4cc9a8dd181ba11894f0b8cebe9b"],
  ["46057","bca60bfde48d181608483f27ccef8e652fe234cd10c921ceb37a7f7a6d71758b"],
  ["46065","9868ad2ee93277f6c1ad22854a27293817096a854c65a6d23087d32d582ca862"],
  ["46764","e8c2711fe1153dbacf4ffc463f958e756a2a09aac6377345f90df669d70747be"],
  ["48376","4ef95a897c49f4846961b26a059b8b5a9f019fadb84f41dbf8f0899163fe673a"],
  ["48503","18edd635077a0def0a88eb78efbf309135e6045023bac37812299ba9ecd619d7"],
  ["48605","b4043a54076c890526ddbdfa29566625bb530abff91c1d541805fd9463fab231"],
  ["49966","feec5564165c32274256cbb47740bdf57eb84324c2d302e1b1ddebd66b4d8530"],
]);
// PR #320 candidate run 46868746328 verified every slot of these exact records
// in the engine and all four Chromium shards, including AI parity and save restoration.
const verifiedHandoff320 = new Map([
  ["47435",{"hash":"88ef68a7b508a4898e0795f50824251b20bb4f5f5c8b16929adf60af623516f1","earlier":null,"later":null}],
  ["45737",{"hash":"65c8d95eeb3d80e7f183e92e85606eaff0cf8844175c343834f232d9d18a6d16","earlier":null,"later":null}],
  ["45909",{"hash":"d89eabfc0b88ea9221d2cc55a5e9aa9682b24f71b9b786bbf1598721f794ca0c","earlier":null,"later":null}],
  ["49672",{"hash":"1641efb3f61bd8af0b8c665c5b22201b60a4b46ae8726853fd14bd60931d23a6","earlier":null,"later":null}],
  ["49699",{"hash":"913018f6be3dd9413a835ef4257e33bad8d3e9dca9097ca606ed6ff722073038","earlier":null,"later":null}],
  ["50244",{"hash":"91e8430af3fb07c8658e30bdb7f6278972e1f4a4e8eb331e2bc2fb0a3e4ab402","earlier":null,"later":null}],
  ["50271",{"hash":"21f860317abc3f2b8cc7cabe80f8f23de627d7d25a52c06549ef64e64698a4a1","earlier":null,"later":null}],
  ["50288",{"hash":"6a0cd1dd36d52eda2eb33ec7144006088e2ad0c57a9a3be235bbc0f81f424c2d","earlier":null,"later":null}],
  ["50309",{"hash":"190e88bde548f9aedce6828d03b73fc86e3e8a594ef63250ac1858b15db61033","earlier":null,"later":null}],
  ["50369",{"hash":"930384d1fdf4cec8adabc7c288bf1c5cc9a8a8ada82530c4bc918de698de4d5e","earlier":null,"later":null}],
  ["47069",{"hash":"43ea411b73241bfed5b4ab0415a4884484baf558cece50d867f091d3851cd71f","earlier":null,"later":null}],
  ["47237",{"hash":"c058418b24fe606957ce5e17133b7e7be4ea5dcf9e0cdc5bdf71f125798bd1c2","earlier":null,"later":null}],
  ["47247",{"hash":"9c4959c109ed1dd0af2a4bf75633ec44f0c53e582b265816d85449d210a47a66","earlier":null,"later":null}],
  ["47251",{"hash":"02675e64d0a44df53d6ae32a7a22f9cf17908c595fa6e7480c6f4765b14c1b87","earlier":null,"later":null}],
  ["47742",{"hash":"6cd77986c9e3e1b20c695d853d490ff86bb0855ad7195b5ae4d1c9fe482a9a36","earlier":null,"later":null}],
  ["48584",{"hash":"9cc3db148646c2a905544303b6687bda6cb43bfd8139465eda384f2834bb155a","earlier":null,"later":null}],
  ["48601",{"hash":"8718c4022f7f2131ffcbbf6b388e47ba383fc73bd3636d1a0c62b83fdfffa533","earlier":null,"later":null}],
  ["48619",{"hash":"2e844fa2491f22f6a6fb034c1c600d90239b30eb894e6bcb4385404c47c6a31d","earlier":null,"later":null}],
  ["48634",{"hash":"1984291972ccf0e48506171c5dcf354329b881e3f025c9ce40b0ccb36526b21e","earlier":null,"later":null}],
  ["48695",{"hash":"ea17eb0201f6608cf86cf89d44bc265dd610ae226f2fad2dd9e99dff1bf6a773","earlier":"EXECUTION_EVIDENCE_INCOMPLETE","later":"DEFERRED_EXACT_TARGET_SCOPE"}],
  ["49057",{"hash":"a594b15515efc76e8476204bde7439f533a2b63466ca89ccff0fedf0ca9df4cb","earlier":null,"later":null}],
  ["49186",{"hash":"937229848a489a581a73752e3942a92465e14752a5e5cbd9710de535e067c33d","earlier":null,"later":null}],
  ["49965",{"hash":"92382c6a54824ed6281001de6c85af33b0cffe5aeb6dbebde42be08131facbed","earlier":null,"later":null}],
  ["49981",{"hash":"ebf05aea59bd6a52774c2492de089ca3d554166ef62953523cd21fd02f047e9f","earlier":"EXECUTION_EVIDENCE_INCOMPLETE","later":"DEFERRED_EXACT_TARGET_SCOPE"}],
  ["50002",{"hash":"fe711105b8dbe98ae5b1cfc3e3b4d45f1bebc0a8ea5a1e8033ff00bd33fa7d25","earlier":null,"later":null}],
  ["49002",{"hash":"653fbf436ff8a797066ead131bed9cee6f6b39e66bddaadaa9b05abe939ee04b","earlier":null,"later":null}],
  ["48053",{"hash":"ddc83cc6c97aeba146fcbcb161b4666fc10be8a8cd71fb303538d0ee833e5a1b","earlier":null,"later":null}],
  ["47681",{"hash":"d18f51b8ab4f81b4161172b2c07112cbc86b5be86a677accee31b18475838772","earlier":null,"later":null}],
  ["49184",{"hash":"c25a36146d862237a77b88788c42fa8eec50df2be2f6dc248b082cb7e7fb541e","earlier":null,"later":null}],
]);
for(const [id,receipt] of verifiedHandoff320){
  assert(connected.has(id),'Verified handoff print missing: '+id);
  const current=connected.get(id);
  if(compiledDigest(current)!==receipt.hash){
    // The historical handoff receipt is immutable. A verified correction
    // to omitted ordinary-ex prize metadata may differ in exactly those
    // two facts; the reconstructed prior record must match the original
    // pinned digest and the current one must pass the shared evidence gate.
    const prior={...current,facts:{...current.facts,prizeCount:1,rulePokemon:false}};
    assert.equal(compiledDigest(prior),receipt.hash,'Verified handoff print changed: '+id);
    const result=require('../scripts/validate-release-print-preservation.cjs').verify({records:[prior]},{records:[current]});
    assert.deepEqual(result.correctedExPrizeMetadata,[id]);
  }
}
// PR #342: candidate run 47231556556 and preservation run 47236949527
// verified these four exact records, all eight browser effect slots, AI parity
// and exact offline restoration. Pin records from saved commit db83f0cb57.
const verifiedHandoff342 = new Map([
  [
    "46432",
    {
      "officialCardId": "46432",
      "name": "イッカネズミ",
      "deckName": "イッカネズミ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/46432",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/SV8/046432_P_IKKANEZUMI.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "ファミリーマーチ",
          "cost": [
            "無色"
          ],
          "damage": "0",
          "text": "自分の山札から「イッカネズミ（『ポケモンex』をふくむ）」を2枚まで選び、ベンチに出す。そして山札を切る。",
          "effectId": "reference-46432-attack-0",
          "plan": {
            "mechanic": "MASS_ZONE_TRANSFER",
            "commands": [
              "SEARCH_DECK",
              "BENCH_FROM_ZONE",
              "SHUFFLE_DECK"
            ],
            "zone": "deck",
            "destination": "bench",
            "category": "pokemon",
            "limit": 2,
            "sharedWording": true,
            "attackSearchBatch": true,
            "names": [
              "イッカネズミ",
              "イッカネズミex"
            ],
            "privateSearch": true
          }
        },
        {
          "name": "れんぞくまえば",
          "cost": [
            "無色"
          ],
          "damage": "30×",
          "text": "コインを4回投げ、オモテの数×30ダメージ。",
          "effectId": "reference-46432-attack-1",
          "plan": {
            "mechanic": "FIXED_COIN_HITS",
            "commands": [
              "COIN_FLIP",
              "DAMAGE"
            ],
            "flips": 4,
            "unit": 30
          }
        }
      ],
      "abilities": [],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 80,
        "evolvesFrom": "ワッカネズミ",
        "retreatCost": 1,
        "types": [
          "無色"
        ],
        "weakness": {
          "types": [
            "闘"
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
        "path": "data/effect-extensions/evidence/46432.json",
        "sha256": "fb3b1df0c1a21fe995e3688b6d5b00ee0109815d31310eb390c8a9436ed90fce",
        "htmlSha256": "fb3b1df0c1a21fe995e3688b6d5b00ee0109815d31310eb390c8a9436ed90fce",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "48387",
    {
      "officialCardId": "48387",
      "name": "フライゴン",
      "deckName": "フライゴン",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/48387",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M2/048387_P_FURAIGON.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "カッターウインド",
          "cost": [
            "闘",
            "闘"
          ],
          "damage": "130",
          "text": "",
          "effectId": "reference-48387-attack-0",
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
          "name": "すなのはばたき",
          "text": "自分の番に、このカードを手札から出して進化させたときと、このポケモンがバトル場で相手のワザのダメージを受けてきぜつしたとき、それぞれ1回使える。相手の山札を上から2枚トラッシュする。",
          "effectId": "reference-48387-ability-0",
          "plan": {
            "mechanic": "ABILITY_EVOLVE_OR_KO_MILL",
            "commands": [
              "DISCARD"
            ],
            "origin": "evolve",
            "amount": 2,
            "sharedWording": true
          }
        }
      ],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 150,
        "evolvesFrom": "ビブラーバ",
        "retreatCost": 1,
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
        "stage": 2,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/48387.json",
        "sha256": "4f937d30e99a2b0465a8c120f21242a54ea75f717640d135fc393f13625a1559",
        "htmlSha256": "4f937d30e99a2b0465a8c120f21242a54ea75f717640d135fc393f13625a1559",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "48494",
    {
      "officialCardId": "48494",
      "name": "フライゴン",
      "deckName": "フライゴン",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/48494",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M2/048494_P_FURAIGON.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "カッターウインド",
          "cost": [
            "闘",
            "闘"
          ],
          "damage": "130",
          "text": "",
          "effectId": "reference-48494-attack-0",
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
          "name": "すなのはばたき",
          "text": "自分の番に、このカードを手札から出して進化させたときと、このポケモンがバトル場で相手のワザのダメージを受けてきぜつしたとき、それぞれ1回使える。相手の山札を上から2枚トラッシュする。",
          "effectId": "reference-48494-ability-0",
          "plan": {
            "mechanic": "ABILITY_EVOLVE_OR_KO_MILL",
            "commands": [
              "DISCARD"
            ],
            "origin": "evolve",
            "amount": 2,
            "sharedWording": true
          }
        }
      ],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 150,
        "evolvesFrom": "ビブラーバ",
        "retreatCost": 1,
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
        "stage": 2,
        "basic": false,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/48494.json",
        "sha256": "bf80640c53d3c4e8a2e1518828b75a355be4113831e59ba877b6825cf827a3c6",
        "htmlSha256": "bf80640c53d3c4e8a2e1518828b75a355be4113831e59ba877b6825cf827a3c6",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ],
  [
    "48637",
    {
      "officialCardId": "48637",
      "name": "モモワロウ",
      "deckName": "モモワロウ",
      "set": "OFFICIAL_PAGE_REFERENCE",
      "cardNumber": "",
      "officialPageUrl": "https://www.pokemon-card.com/card-search/details.php/card/48637",
      "imageSourceUrl": "https://www.pokemon-card.com/assets/images/card_images/large/M2a/048637_P_MOMOWAROU.jpg",
      "category": "pokemon",
      "deckPrintAdopted": false,
      "attacks": [
        {
          "name": "もちラッシュ",
          "cost": [
            "悪"
          ],
          "damage": "20",
          "text": "次の自分の番、このポケモンの「もちラッシュ」のダメージは「+50」される。",
          "effectId": "reference-48637-attack-0",
          "plan": {
            "mechanic": "ATTACK_NAMED_NEXT_DAMAGE_BOOST",
            "commands": [
              "DAMAGE",
              "ADD_STATE"
            ],
            "attackName": "もちラッシュ",
            "amount": 50,
            "sharedWording": true
          }
        }
      ],
      "abilities": [
        {
          "name": "さいごのくさり",
          "text": "このポケモンが、相手のポケモンからワザのダメージを受けてきぜつしたとき、自分の山札から好きなカードを1枚選び、手札に加える。そして山札を切る。",
          "effectId": "reference-48637-ability-0",
          "plan": {
            "mechanic": "PASSIVE_KO_SEARCH",
            "commands": [
              "SEARCH_DECK",
              "ADD_TO_HAND",
              "SHUFFLE_DECK"
            ],
            "min": 1,
            "limit": 1,
            "sharedWording": true
          }
        }
      ],
      "rulesText": [],
      "text": "",
      "facts": {
        "hp": 80,
        "evolvesFrom": null,
        "retreatCost": 1,
        "types": [
          "悪"
        ],
        "weakness": {
          "types": [
            "闘"
          ],
          "value": "×2"
        },
        "resistance": null,
        "stage": 0,
        "basic": true,
        "prizeCount": 1,
        "rulePokemon": false,
        "teraBenchProtection": false
      },
      "source": {
        "kind": "saved-official-extension",
        "path": "data/effect-extensions/evidence/48637.json",
        "sha256": "c41d90bc45bcf1220a6083180883e143fd06807a950dcb1006be535dfd7ba661",
        "htmlSha256": "c41d90bc45bcf1220a6083180883e143fd06807a950dcb1006be535dfd7ba661",
        "textSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
      },
      "mainPlan": null
    }
  ]
]);
for (const [id,record] of verifiedHandoff342) {
  assert(connected.has(id),'Verified #342 print missing: '+id);
  assert.deepEqual(connected.get(id),record,'Verified #342 exact record changed: '+id);
}
// Only the precise historical incomplete-evidence blocker can be superseded.
// All other earlier/later blockers retain the original fail-closed behavior.
const handoffSupersedes=(row,which)=>verifiedHandoff320.get(String(row.id))?.[which]===row.reason||
  (which==='earlier'&&checkpoint.baseCommit==='43db0b1cb8917090f00861accb1bc5fc367882bc'&&
   String(row.id)==='46432'&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'&&verifiedHandoff342.has('46432'));
const ids = [...new Set([...checkpoint.qualified.map(String),...priorPublicRecords.keys(),...previousBatchBlockers.keys(),...prior301Public.keys(),...prior302Public.keys(),...laterIds,...verifiedDeferred291.keys(),...verifiedHandoff320.keys(),...verifiedHandoff342.keys()])];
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
  } else if (!repairedPairedDependency(row)&&!priorSupersedes(row)&&!handoffSupersedes(row,'earlier')) assert(!connected.has(String(row.id)), 'Withheld candidate must stay out of the release: '+row.id);
}
for (const row of next.blockers) {
  assert(!laterIds.has(String(row.id)),'Later candidate cannot also be withheld: '+row.id);
  const id = String(row.id);
  // The old next-batch checkpoint may predate this exact-target replay.
  // Only a deferred scope entry can be superseded by current verified evidence.
  if (currentIds.has(id)) {
    assert.equal(row.reason,'DEFERRED_EXACT_TARGET_SCOPE','Later hard blocker cannot be superseded: '+id);
    assert(!withheld.has(id),'Current candidate is still blocked: '+id);
  } else if (verifiedDeferred291.has(id)) {
    assert.equal(row.reason,'DEFERRED_EXACT_TARGET_SCOPE','Later hard blocker cannot be superseded: '+id);
    assert(connected.has(id),'Exact re-executed print missing: '+id);
    assert.equal(compiledDigest(connected.get(id)),verifiedDeferred291.get(id),'Exact re-executed print changed: '+id);
  } else if(!handoffSupersedes(row,'later')) assert(!connected.has(id),'Later withheld candidate must stay out of release: '+id);
}
for (const id of ids) {
  assert(!withheld.has(id)||laterIds.has(id)||checkpoint.blockers.some(row=>String(row.id)===id&&(repairedPairedDependency(row)||priorSupersedes(row)||handoffSupersedes(row,'earlier'))), 'Qualified print cannot also be withheld: '+id);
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
