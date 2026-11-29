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
for(const [id,row] of priorPublicRecords) assert.deepEqual(connected.get(id),row,'Prior public print changed: '+id);
const priorSupersedes = row => (String(row.id)==='46452'&&row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'||String(row.id)==='50293'&&row.reason==='ENGINE_EXECUTION_FAILED')&&priorPublicRecords.has(String(row.id));
const ids = [...new Set([...checkpoint.qualified.map(String),...priorPublicRecords.keys(),...laterIds])];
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
for (const row of checkpoint.blockers) {
  assert(blockedReasons.has(row.reason), 'Unknown blocker reason: '+row.reason);
  if(laterIds.has(String(row.id))) {
    // The exact Retry Badge re-execution in run 46207562236 passed after the
    // coin-event evidence correction. Retain all other hard-blocker exclusions.
    const repairedRetryBadge=String(row.id)==='50293'&&row.reason==='ENGINE_EXECUTION_FAILED'&&next.baseCommit==='47a1fff07182ae67dc133963201b85b8d12b291c'&&require('../reports/official-effect-continuation/atomic-battle-connection.json').entries.some(e=>String(e.officialCardId)==='50293'&&e.state==='QUALIFIED_PREPUBLICATION')&&connected.get('50293')?.mainPlan?.mechanic==='TOOL_RETRY_BADGE';
    assert(row.reason==='EXECUTION_EVIDENCE_INCOMPLETE'||row.reason==='DEFERRED_EXACT_TARGET_SCOPE'||repairedRetryBadge,'Earlier hard blocker cannot be superseded: '+row.id);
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
