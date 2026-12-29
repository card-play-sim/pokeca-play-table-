'use strict';
// Regression test: energy stagnation on a side line (tournament-deck
// measurement 2026-12-29, seed 730011, Dragapult side, turn 6).
//
// Scene 1 reproduces the measured defect. The AI's hand attachment went to
// a benched Duskull with a Fire Energy. That line's finisher needs
// [Psychic, Psychic, Colorless]: Fire fills only the colorless slot while
// both typed requirements stand unmet, and neither evolution stage was in
// hand, so the attachment could not be scheduled into an attack at all —
// it sat there for the rest of the game. On the same bench stood the main
// line's Dreepy with every evolution stage in hand; its Fire slot is a
// real typed requirement of the main attack.
//
// The fix in chooseMainAttackAttachment is general (no card/deck names):
//  1. An attachment that reduces only the total cost while the typed
//     shortfall is unchanged and still open earns the banking fraction,
//     not a full turn of readiness progress.
//  2. A route whose remaining evolution stages are not in hand (and no
//     stage-skipping card in hand reaches its final stage) is
//     speculative: its readiness gain is capped at the banking fraction.
//
// Scene 2 is the mirror preservation case: the side line's stages ARE in
// hand, so its development keeps full value and wins the attachment.
// Scene 3 checks a lone speculative line is still developed at banking
// value instead of being abandoned (the turn's attachment still happens).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const decks = [{"id":"FkVVb5-MGYuvf-5bkFFk","name":"ドラパルトex／ヨノワール","cards":[{"name":"ドラパルトex","category":"pokemon","count":3,"referenceOfficialCardId":"47142"},{"name":"ドロンチ","category":"pokemon","count":4,"referenceOfficialCardId":"49972"},{"name":"ドラメシヤ","category":"pokemon","count":4,"referenceOfficialCardId":"49971"},{"name":"ヨノワール","category":"pokemon","count":1,"referenceOfficialCardId":"46047"},{"name":"サマヨール","category":"pokemon","count":2,"referenceOfficialCardId":"46046"},{"name":"ヨマワル","category":"pokemon","count":2,"referenceOfficialCardId":"46045"},{"name":"マシマシラ","category":"pokemon","count":1,"referenceOfficialCardId":"45849"},{"name":"スボミー","category":"pokemon","count":1,"referenceOfficialCardId":"49956"},{"name":"キチキギスex","category":"pokemon","count":1,"referenceOfficialCardId":"50004"},{"name":"ニャースex","category":"pokemon","count":1,"referenceOfficialCardId":"50081"},{"name":"なかよしポフィン","category":"item","count":4,"referenceOfficialCardId":"48467"},{"name":"ポケパッド","category":"item","count":4,"referenceOfficialCardId":"49573"},{"name":"ハイパーボール","category":"item","count":3,"referenceOfficialCardId":"49976"},{"name":"ふしぎなアメ","category":"item","count":3,"referenceOfficialCardId":"48468"},{"name":"夜のタンカ","category":"item","count":3,"referenceOfficialCardId":"48440"},{"name":"スペシャルレッドカード","category":"item","count":1,"referenceOfficialCardId":"50205"},{"name":"アンフェアスタンプ","category":"item","count":1,"referenceOfficialCardId":"45640"},{"name":"リーリエの決心","category":"supporter","count":4,"referenceOfficialCardId":"49586"},{"name":"ボスの指令","category":"supporter","count":3,"referenceOfficialCardId":"49585"},{"name":"アカマツ","category":"supporter","count":2,"referenceOfficialCardId":"47148"},{"name":"ヒカリ","category":"supporter","count":1,"referenceOfficialCardId":"48521"},{"name":"メイのはげまし","category":"supporter","count":1,"referenceOfficialCardId":"50074"},{"name":"危ない廃墟","category":"stadium","count":1,"referenceOfficialCardId":"47796"},{"name":"ロケット団の監視塔","category":"stadium","count":1,"referenceOfficialCardId":"48711"},{"name":"基本超エネルギー","category":"energy","count":3,"referenceOfficialCardId":"50749"},{"name":"基本炎エネルギー","category":"energy","count":3,"referenceOfficialCardId":"50746"},{"name":"基本悪エネルギー","category":"energy","count":2,"referenceOfficialCardId":"50751"}]},{"id":"YD4JG8-MvnmEi-x8xccx","name":"タケルライコex／ファイアローex","cards":[{"name":"タケルライコex","category":"pokemon","count":2,"referenceOfficialCardId":"45532"},{"name":"オーガポン みどりのめんex","category":"pokemon","count":3,"referenceOfficialCardId":"45856"},{"name":"メガガルーラex","category":"pokemon","count":4,"referenceOfficialCardId":"48466"},{"name":"テツノイサハex","category":"pokemon","count":1,"referenceOfficialCardId":"45556"},{"name":"リーリエのピッピex","category":"pokemon","count":1,"referenceOfficialCardId":"47235"},{"name":"ラティアスex","category":"pokemon","count":2,"referenceOfficialCardId":"46324"},{"name":"キチキギスex","category":"pokemon","count":1,"referenceOfficialCardId":"46058"},{"name":"ニャースex","category":"pokemon","count":3,"referenceOfficialCardId":"49694"},{"name":"ファイアローex","category":"pokemon","count":2,"referenceOfficialCardId":"50537"},{"name":"ガチグマ アカツキex","category":"pokemon","count":1,"referenceOfficialCardId":"45679"},{"name":"パオジアン","category":"pokemon","count":1,"referenceOfficialCardId":"46372"},{"name":"ハイパーボール","category":"item","count":4,"referenceOfficialCardId":"49976"},{"name":"エネルギーつけかえ","category":"item","count":3,"referenceOfficialCardId":"42242"},{"name":"夜のタンカ","category":"item","count":2,"referenceOfficialCardId":"48440"},{"name":"アンフェアスタンプ","category":"item","count":1,"referenceOfficialCardId":"47870"},{"name":"ガラスのラッパ","category":"item","count":1,"referenceOfficialCardId":"49975"},{"name":"アカマツ","category":"supporter","count":4,"referenceOfficialCardId":"46171"},{"name":"ジャッジマン","category":"supporter","count":1,"referenceOfficialCardId":"41090"},{"name":"ボスの指令","category":"supporter","count":3,"referenceOfficialCardId":"41096"},{"name":"シアノ","category":"supporter","count":3,"referenceOfficialCardId":"46650"},{"name":"ゼロの大空洞","category":"stadium","count":2,"referenceOfficialCardId":"46183"},{"name":"ジャミングタワー","category":"stadium","count":1,"referenceOfficialCardId":"49982"},{"name":"基本雷エネルギー","category":"energy","count":2,"referenceOfficialCardId":"42947"},{"name":"基本闘エネルギー","category":"energy","count":3,"referenceOfficialCardId":"42949"},{"name":"基本超エネルギー","category":"energy","count":2,"referenceOfficialCardId":"49463"},{"name":"基本草エネルギー","category":"energy","count":7,"referenceOfficialCardId":"42944"}]}];
const oid = c => c.validationReference?.officialCardId;
const printId = {};
for (const d of decks) { printId[d.name] = {}; for (const c of d.cards) printId[d.name][c.name] = String(c.referenceOfficialCardId); }
const DRAGA = 'ドラパルトex／ヨノワール';
const RAIKO = 'タケルライコex／ファイアローex';
const take = (side, deckName, deckLabel) => {
  const want = printId[deckLabel]?.[deckName];
  for (const zone of [side.deck, side.hand, side.bench, side.discard || [], side.prizeCards || []]) {
    const i = zone.findIndex(c => String(oid(c)) === want);
    if (i >= 0) {
      const [card] = zone.splice(i, 1);
      if (zone === side.prizeCards && side.deck.length) zone.push(side.deck.pop());
      return card;
    }
  }
  assert.fail('not found ' + deckName + ' (' + want + ')');
};
const takeEnergy = (side, type) => {
  for (const zone of [side.deck, side.hand, side.discard || [], side.prizeCards || []]) {
    const i = zone.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
    if (i >= 0) {
      const [card] = zone.splice(i, 1);
      if (zone === side.prizeCards && side.deck.length) zone.push(side.deck.pop());
      return card;
    }
  }
  assert.fail('energy not found ' + type);
};
const asField = (c, energyCards = [], extra = {}) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0, ...extra });

function buildGame(mutate) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, ...(side.active ? [side.active] : []), ...side.bench, ...(side.discard || []));
    side.hand = []; side.bench = []; side.discard = [];
    side.active = null;
  }
  const TURN = 5;
  mutate({ game, own, opp, TURN });
  if (Object.hasOwn(own, 'prizes')) own.prizes = 6;
  game.turnNumber = TURN;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return game;
}

function raikoBoard(opp) {
  opp.active = asField(take(opp, 'メガガルーラex', RAIKO), [takeEnergy(opp, '雷'), takeEnergy(opp, '草'), takeEnergy(opp, '闘')]);
  const latias = asField(take(opp, 'ラティアスex', RAIKO)); latias.damage = 80;
  opp.bench = [latias, asField(take(opp, 'テツノイサハex', RAIKO)), asField(take(opp, 'ファイアローex', RAIKO)), asField(take(opp, 'タケルライコex', RAIKO)), asField(take(opp, 'ニャースex', RAIKO))];
  if (Object.hasOwn(opp, 'prizes')) opp.prizes = 5;
  if (opp.prizeCards?.length) opp.prizeCards.splice(0, opp.prizeCards.length - 5);
}

async function playTurn(game, policy) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let i = 0; i < 30; i++) {
    if (game.turnPlayer !== 'ai' || game.status === 'finished') break;
    const res = await engine.chooseAndDispatch(port, 'ai', input => {
      const action = policy(input);
      assert(input.legalActions.includes(action));
      actions.push({ action, reason: engine.getStrategicDecisionReceipt(action)?.reason });
      return action;
    });
    assert(res.ok, JSON.stringify(res.errors));
    if (actions[actions.length - 1].action.type === 'end_turn') break;
  }
  return actions;
}
const tactical = input => engine.chooseTacticalCandidate(input);
const teacherPro = input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {} });

(async () => {
  // Scene 1: the defect scene (730011 turn 6).
  const scene1 = () => buildGame(({ own, opp, TURN }) => {
    own.active = asField(take(own, 'キチキギスex', DRAGA));
    const dreepy = asField(take(own, 'ドラメシヤ', DRAGA)); dreepy.enteredTurn = TURN;
    const duskull = asField(take(own, 'ヨマワル', DRAGA)); duskull.enteredTurn = TURN;
    own.bench = [dreepy, duskull];
    own.hand = [
      take(own, 'スペシャルレッドカード', DRAGA), take(own, 'リーリエの決心', DRAGA),
      takeEnergy(own, '炎'), takeEnergy(own, '炎'), takeEnergy(own, '超'),
      take(own, 'ドラパルトex', DRAGA), take(own, 'ドロンチ', DRAGA), take(own, 'ボスの指令', DRAGA), take(own, 'ドロンチ', DRAGA),
    ];
    raikoBoard(opp);
  });
  for (const [label, policy] of [['tactical', tactical], ['teacher-pro', teacherPro]]) {
    const actions = await playTurn(scene1(), policy);
    const attach = actions.find(a => a.action.type === 'attach_energy');
    assert(attach, label + ': an attachment happens');
    assert.strictEqual(attach.action.target, 0,
      label + ': attachment develops the main line (bench 0 = Dreepy), not the side line; got ' + JSON.stringify(attach.action));
  }

  // Scene 2: side line fully held in hand -> its development keeps full
  // value and wins the attachment over the unheld main line.
  const scene2 = () => buildGame(({ own, opp, TURN }) => {
    own.active = asField(take(own, 'キチキギスex', DRAGA));
    const dreepy = asField(take(own, 'ドラメシヤ', DRAGA)); dreepy.enteredTurn = TURN;
    const duskull = asField(take(own, 'ヨマワル', DRAGA)); duskull.enteredTurn = TURN;
    own.bench = [dreepy, duskull];
    own.hand = [
      take(own, 'スペシャルレッドカード', DRAGA), take(own, 'リーリエの決心', DRAGA),
      takeEnergy(own, '炎'), takeEnergy(own, '超'),
      take(own, 'サマヨール', DRAGA), take(own, 'ヨノワール', DRAGA), take(own, 'ボスの指令', DRAGA),
    ];
    raikoBoard(opp);
  });
  {
    const actions = await playTurn(scene2(), teacherPro);
    const attach = actions.find(a => a.action.type === 'attach_energy');
    assert(attach, 'teacher-pro: an attachment happens');
    assert.strictEqual(attach.action.target, 1,
      'teacher-pro: a fully held side route still receives the development attachment; got ' + JSON.stringify(attach.action));
  }

  // Scene 3: a lone speculative line (final stage in hand, intermediate
  // missing, no stage-skip card) is still developed at banking value:
  // the turn's attachment still happens instead of passing.
  const scene3 = () => buildGame(({ own, opp, TURN }) => {
    const duskull = asField(take(own, 'ヨマワル', DRAGA)); duskull.enteredTurn = TURN - 2;
    own.active = duskull;
    own.hand = [
      takeEnergy(own, '炎'), takeEnergy(own, '悪'),
      take(own, 'ヨノワール', DRAGA), take(own, 'スペシャルレッドカード', DRAGA), take(own, 'リーリエの決心', DRAGA),
    ];
    opp.active = asField(take(opp, 'メガガルーラex', RAIKO), [takeEnergy(opp, '雷'), takeEnergy(opp, '草'), takeEnergy(opp, '闘')]);
    if (Object.hasOwn(opp, 'prizes')) opp.prizes = 6;
  });
  {
    const actions = await playTurn(scene3(), teacherPro);
    assert(actions.some(a => a.action.type === 'attach_energy'),
      'teacher-pro: a lone speculative line is still developed (banking value), not abandoned; got ' + JSON.stringify(actions.map(a => a.action.type)));
  }

  console.log('ai-energy-stagnation-attach: all scenes passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
