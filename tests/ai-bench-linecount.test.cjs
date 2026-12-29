'use strict';
// Scene tests: "is this evolution line already on the field?" was
// counted by exact top-species matching in both the Bench judgment
// (localPreparation's deployed) and the deck-search fetch judgment
// (rankSearchPool's present). An evolved stack is registered under
// its final stage's species, so a completed line's Basic was priced
// as an undeployed first body: full development value in the Bench
// judgment (lineValue 18 + 14 x opening, no redundancy discount) and
// full fetch value in the search judgment (no -28 per stack).
// Measured in real play (learning record row-36, 2026-12-29): with
// the Blaziken line completed, a second Torchic was benched and
// sniped for Prizes; with Dragapult ex complete and a Drakloak on
// the Bench, two more Dreepy were fetched straight to the Bench and
// sat there as counter fodder until the loss.
//
// The fix counts line membership instead of exact species: the
// candidate's evolution-line closure (the same closure shape
// rankSearchPool already built as lineSet, now shared as
// evolutionLineSet) decides which field stacks count as deployed.
// No card names anywhere in the fix.
//
// Test 1 (bench_basic, reproduction): the line's final stage is the
// Active, a Stage 1 is on the Bench, the line's Basic is in hand and
// no evolution card is in hand. Before the fix the Basic is benched
// (preparation rank 77.7); after the fix it is not benched and its
// rank drops to the deployed-line price (23.6 measured).
// Test 2 (fetch, reproduction): direct rankSearchPool. The line is
// deployed at three stacks (final stage x2 + Stage 1), none of them
// the Basic itself; the pool holds two copies of that Basic and one
// Basic of another line whose own Basic already stands. Before the
// fix the completed line's Basic ranks first and its second copy is
// picked next (71, then 71-55=16 over the other Basic's 7); after
// the fix the other line's Basic ranks above it (7 over -13).
// Test 3 (preservation): no stage of the line is on the field — the
// Basic keeps its full bench and fetch value, before and after.
// Test 4 (preservation): the Basic itself stands on the field and
// its evolution is in hand — the "evolution in hand" price (14)
// stays and benching a second copy is not unduly blocked, before
// and after (rank 64.8 and the bench play both unchanged).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const strategy = ctx.window.strategy;
const runtime = ctx.window.runtime;
const { rankSearchPool } = require('../engine/pokeca_ai_strategy.cjs');
const decks = [{"id": "FkVVb5-MGYuvf-5bkFFk", "name": "ドラパルトex／ヨノワール", "cards": [{"name": "ドラパルトex", "category": "pokemon", "count": 3, "referenceOfficialCardId": "47142"}, {"name": "ドロンチ", "category": "pokemon", "count": 4, "referenceOfficialCardId": "49972"}, {"name": "ドラメシヤ", "category": "pokemon", "count": 4, "referenceOfficialCardId": "49971"}, {"name": "ヨノワール", "category": "pokemon", "count": 1, "referenceOfficialCardId": "46047"}, {"name": "サマヨール", "category": "pokemon", "count": 2, "referenceOfficialCardId": "46046"}, {"name": "ヨマワル", "category": "pokemon", "count": 2, "referenceOfficialCardId": "46045"}, {"name": "マシマシラ", "category": "pokemon", "count": 1, "referenceOfficialCardId": "45849"}, {"name": "スボミー", "category": "pokemon", "count": 1, "referenceOfficialCardId": "49956"}, {"name": "キチキギスex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "50004"}, {"name": "ニャースex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "50081"}, {"name": "なかよしポフィン", "category": "item", "count": 4, "referenceOfficialCardId": "48467"}, {"name": "ポケパッド", "category": "item", "count": 4, "referenceOfficialCardId": "49573"}, {"name": "ハイパーボール", "category": "item", "count": 3, "referenceOfficialCardId": "49976"}, {"name": "ふしぎなアメ", "category": "item", "count": 3, "referenceOfficialCardId": "48468"}, {"name": "夜のタンカ", "category": "item", "count": 3, "referenceOfficialCardId": "48440"}, {"name": "スペシャルレッドカード", "category": "item", "count": 1, "referenceOfficialCardId": "50205"}, {"name": "アンフェアスタンプ", "category": "item", "count": 1, "referenceOfficialCardId": "45640"}, {"name": "リーリエの決心", "category": "supporter", "count": 4, "referenceOfficialCardId": "49586"}, {"name": "ボスの指令", "category": "supporter", "count": 3, "referenceOfficialCardId": "49585"}, {"name": "アカマツ", "category": "supporter", "count": 2, "referenceOfficialCardId": "47148"}, {"name": "ヒカリ", "category": "supporter", "count": 1, "referenceOfficialCardId": "48521"}, {"name": "メイのはげまし", "category": "supporter", "count": 1, "referenceOfficialCardId": "50074"}, {"name": "危ない廃墟", "category": "stadium", "count": 1, "referenceOfficialCardId": "47796"}, {"name": "ロケット団の監視塔", "category": "stadium", "count": 1, "referenceOfficialCardId": "48711"}, {"name": "基本超エネルギー", "category": "energy", "count": 3, "referenceOfficialCardId": "50749"}, {"name": "基本炎エネルギー", "category": "energy", "count": 3, "referenceOfficialCardId": "50746"}, {"name": "基本悪エネルギー", "category": "energy", "count": 2, "referenceOfficialCardId": "50751"}]}, {"id": "YD4JG8-MvnmEi-x8xccx", "name": "タケルライコex／ファイアローex", "cards": [{"name": "タケルライコex", "category": "pokemon", "count": 2, "referenceOfficialCardId": "45532"}, {"name": "オーガポン みどりのめんex", "category": "pokemon", "count": 3, "referenceOfficialCardId": "45856"}, {"name": "メガガルーラex", "category": "pokemon", "count": 4, "referenceOfficialCardId": "48466"}, {"name": "テツノイサハex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "45556"}, {"name": "リーリエのピッピex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "47235"}, {"name": "ラティアスex", "category": "pokemon", "count": 2, "referenceOfficialCardId": "46324"}, {"name": "キチキギスex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "46058"}, {"name": "ニャースex", "category": "pokemon", "count": 3, "referenceOfficialCardId": "49694"}, {"name": "ファイアローex", "category": "pokemon", "count": 2, "referenceOfficialCardId": "50537"}, {"name": "ガチグマ アカツキex", "category": "pokemon", "count": 1, "referenceOfficialCardId": "45679"}, {"name": "パオジアン", "category": "pokemon", "count": 1, "referenceOfficialCardId": "46372"}, {"name": "ハイパーボール", "category": "item", "count": 4, "referenceOfficialCardId": "49976"}, {"name": "エネルギーつけかえ", "category": "item", "count": 3, "referenceOfficialCardId": "42242"}, {"name": "夜のタンカ", "category": "item", "count": 2, "referenceOfficialCardId": "48440"}, {"name": "アンフェアスタンプ", "category": "item", "count": 1, "referenceOfficialCardId": "47870"}, {"name": "ガラスのラッパ", "category": "item", "count": 1, "referenceOfficialCardId": "49975"}, {"name": "アカマツ", "category": "supporter", "count": 4, "referenceOfficialCardId": "46171"}, {"name": "ジャッジマン", "category": "supporter", "count": 1, "referenceOfficialCardId": "41090"}, {"name": "ボスの指令", "category": "supporter", "count": 3, "referenceOfficialCardId": "41096"}, {"name": "シアノ", "category": "supporter", "count": 3, "referenceOfficialCardId": "46650"}, {"name": "ゼロの大空洞", "category": "stadium", "count": 2, "referenceOfficialCardId": "46183"}, {"name": "ジャミングタワー", "category": "stadium", "count": 1, "referenceOfficialCardId": "49982"}, {"name": "基本雷エネルギー", "category": "energy", "count": 2, "referenceOfficialCardId": "42947"}, {"name": "基本闘エネルギー", "category": "energy", "count": 3, "referenceOfficialCardId": "42949"}, {"name": "基本超エネルギー", "category": "energy", "count": 2, "referenceOfficialCardId": "49463"}, {"name": "基本草エネルギー", "category": "energy", "count": 7, "referenceOfficialCardId": "42944"}]}];
const oid = c => c.validationReference?.officialCardId;
const printId = {};
for (const d of decks) { printId[d.name] = {}; for (const c of d.cards) printId[d.name][c.name] = String(c.referenceOfficialCardId); }
const DRAGA = 'ドラパルトex／ヨノワール';
const RAIKO = 'タケルライコex／ファイアローex';
const take = (side, deckName, deckLabel) => {
  const want = printId[deckLabel]?.[deckName];
  for (const zone of [side.deck, side.hand, side.bench, side.discard || [], side.prizeCards || []]) {
    const i = zone.findIndex(c => String(oid(c)) === want);
    if (i >= 0) { const [card] = zone.splice(i, 1); return card; }
  }
  assert.fail('not found ' + deckName + ' (' + want + ')');
};
const takeEnergy = (side, type) => {
  for (const zone of [side.deck, side.hand, side.discard || [], side.prizeCards || []]) {
    const i = zone.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
    if (i >= 0) { const [card] = zone.splice(i, 1); return card; }
  }
  assert.fail('energy not found ' + type);
};
const asField = (c, energyCards = [], extra = {}) => ({ ...c, damage: 0, energyCards, energies: energyCards.map(e => e.energyType), enteredTurn: 0, ...extra });

function buildGame(mutate, TURN = 5) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, ...(side.active ? [side.active] : []), ...side.bench, ...(side.discard || []), ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.discard = []; side.active = null; side.prizeCards = [];
  }
  mutate({ game, own, opp, TURN });
  own.prizes = 6; own.prizeCards = own.deck.splice(-6);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = TURN;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp };
}

function oppBoard(opp) {
  opp.active = asField(take(opp, 'メガガルーラex', RAIKO), [takeEnergy(opp, '雷'), takeEnergy(opp, '草'), takeEnergy(opp, '闘')]);
  opp.bench = [asField(take(opp, 'ラティアスex', RAIKO)), asField(take(opp, 'テツノイサハex', RAIKO))];
}

async function captureInput(game) {
  let captured = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const res = await engine.chooseAndDispatch(port, 'ai', async input => {
    captured = input;
    return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
  });
  assert(res.ok, 'capture dispatch failed');
  return captured;
}

async function benchRank(build) {
  const { game, own, opp } = build;
  const card = own.hand.find(c => c.kind === 'pokemon' && c.basic);
  assert(card, 'scene hand holds a basic Pokemon');
  const input = await captureInput(game);
  const action = input.legalActions.find(a => a.type === 'bench_basic' && a.cardId === card.id);
  assert(action, 'bench_basic is legal for the scene card');
  const strat = strategy.strategyFor(input.observation, own, opp, runtime);
  return { card, rank: strategy.preparationRank(input.observation, own, opp, action, strat, runtime) };
}

async function playTurn(build) {
  const { game, own } = build;
  const card = own.hand.find(c => c.kind === 'pokemon' && c.basic);
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let step = 0; step < 12; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = engine.chooseTacticalCandidate(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.turnPlayer !== 'ai' || game.status !== 'active') break;
  }
  return { card, actions };
}

// Test 1 scene: Dragapult ex (the line's final stage) is the Active
// one Energy short of its attack, a Drakloak stands on the Bench,
// and the hand holds a Dreepy plus the missing Energy. No evolution
// card is in hand.
const sceneCompletedLine = () => buildGame(({ own, opp, TURN }) => {
  own.active = asField(take(own, 'ドラパルトex', DRAGA), [takeEnergy(own, '炎')], { enteredTurn: TURN - 2 });
  own.bench = [asField(take(own, 'ドロンチ', DRAGA), [], { enteredTurn: TURN - 1 }),
    asField(take(own, 'ヨマワル', DRAGA), [], { enteredTurn: TURN - 1 })];
  own.hand = [take(own, 'ドラメシヤ', DRAGA), takeEnergy(own, '超')];
  oppBoard(opp);
});

// Test 3 scene: no stage of the Dragapult line is on the field.
const sceneNoLine = () => buildGame(({ own, opp, TURN }) => {
  own.active = asField(take(own, 'キチキギスex', DRAGA), [], { enteredTurn: TURN - 1 });
  own.bench = [asField(take(own, 'ヨマワル', DRAGA), [], { enteredTurn: TURN - 1 })];
  own.hand = [take(own, 'ドラメシヤ', DRAGA), takeEnergy(own, '炎')];
  oppBoard(opp);
});

// Test 4 scene: a Dreepy already stands on the Bench; the hand holds
// a second Dreepy and its evolution (Drakloak).
const sceneEvolutionInHand = () => buildGame(({ own, opp, TURN }) => {
  own.active = asField(take(own, 'キチキギスex', DRAGA), [], { enteredTurn: TURN - 1 });
  own.bench = [asField(take(own, 'ドラメシヤ', DRAGA), [], { enteredTurn: TURN - 1 })];
  own.hand = [take(own, 'ドラメシヤ', DRAGA), take(own, 'ドロンチ', DRAGA), takeEnergy(own, '炎')];
  oppBoard(opp);
});

(async () => {
  // Test 1 (bench_basic, reproduction): a completed line's Basic is
  // no longer benched, and its preparation rank falls from the
  // undeployed price to the deployed-line price.
  {
    const { rank } = await benchRank(sceneCompletedLine());
    assert(rank < 40, 'test1: completed line Basic is priced as deployed, got rank ' + rank);
    const { card, actions } = await playTurn(sceneCompletedLine());
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'test1: the completed line Basic is not benched; actions: ' + actions.map(a => a?.type).join(','));
    console.log('PASS test1 bench_basic completed line not benched (rank ' + rank.toFixed(1) + ')');
  }

  // Test 2 (fetch, reproduction): direct rankSearchPool with
  // synthetic cards. Line X is deployed at three stacks, none of
  // them its Basic; the other line's Basic already stands once.
  {
    const record = c => c._rec || null;
    const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
    const mon = (name, o = {}) => ({
      id: o.id || name + Math.random(), name, species: name, kind: 'pokemon',
      hp: o.hp ?? 100, damage: 0, prizeCount: 1,
      basic: o.basic ?? true, evolvesFrom: o.from, enteredTurn: 1,
      energyCards: [],
      _rec: {
        facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: 0 },
        abilities: [], attacks: o.attacks || [], mainPlan: undefined,
      },
    });
    const profile = {
      attackRoutes: [
        { name: 'エースXex', from: 'ミドルX', attacks: [{ damage: 200, cost: ['炎', '炎'] }] },
        { name: 'ミドルX', from: 'ベビーX', attacks: [{ damage: 60, cost: ['炎'] }] },
        { name: 'エースY', from: 'ベビーY', attacks: [] },
      ],
      evolutionLines: { 'ベビーX': 4 },
      energy: {},
    };
    const fieldX = [mon('エースXex', { from: 'ミドルX', basic: false }),
      mon('ミドルX', { from: 'ベビーX', basic: false }),
      mon('エースXex', { from: 'ミドルX', basic: false }),
      mon('ベビーY')];
    const basicX1 = mon('ベビーX'), basicX2 = mon('ベビーX'), basicY = mon('ベビーY');
    const choose = rankSearchPool([basicX1, basicX2, basicY], fieldX, [], profile,
      { record, energyUnits, space: true, turn: 9, bench: true, foes: [] });
    const first = choose([basicX1, basicX2, basicY], []);
    assert.equal(first.best, basicY,
      'test2: the other line Basic outranks the completed line Basic; got value ' + first.value);
    assert(first.value > 0, 'test2: the other line Basic keeps a positive fetch value, got ' + first.value);
    const second = choose([basicX1, basicX2], [basicY]);
    assert(second.value < 0,
      'test2: the completed line Basic fetch value is discounted below zero, got ' + second.value);
    console.log('PASS test2 fetch completed line discounted (other=' + first.value + ', completed=' + second.value + ')');
  }

  // Test 3 (preservation): with no stage of the line on the field,
  // the Basic keeps its full value on both paths.
  {
    const { rank } = await benchRank(sceneNoLine());
    assert(rank > 40, 'test3: undeployed line Basic keeps full bench value, got rank ' + rank);
    const { card, actions } = await playTurn(sceneNoLine());
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'test3: the undeployed line Basic is still benched; actions: ' + actions.map(a => a?.type).join(','));
    const record = c => c._rec || null;
    const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
    const mon = (name, o = {}) => ({
      id: o.id || name + Math.random(), name, species: name, kind: 'pokemon',
      hp: 100, damage: 0, prizeCount: 1, basic: o.basic ?? true,
      evolvesFrom: o.from, enteredTurn: 1, energyCards: [],
      _rec: { facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: 0 }, abilities: [], attacks: [], mainPlan: undefined },
    });
    const profile = {
      attackRoutes: [
        { name: 'エースXex', from: 'ミドルX', attacks: [{ damage: 200, cost: ['炎', '炎'] }] },
        { name: 'ミドルX', from: 'ベビーX', attacks: [{ damage: 60, cost: ['炎'] }] },
      ],
      evolutionLines: { 'ベビーX': 4 },
      energy: {},
    };
    const basicX = mon('ベビーX');
    const choose = rankSearchPool([basicX], [mon('タンク')], [], profile,
      { record, energyUnits, space: true, turn: 5, bench: true, foes: [] });
    const pick = choose([basicX], []);
    assert.equal(pick.best, basicX, 'test3: the undeployed line Basic is still fetched');
    // 71 base (35 + 12 evolution lines + 24 route role, no deployed
    // discount) + 45 for starting the deck's strongest line from
    // zero: the exact pre-fix total, unchanged by the fix.
    assert.equal(pick.value, 116, 'test3: the undeployed line Basic keeps its full fetch value, got ' + pick.value);
    console.log('PASS test3 undeployed line keeps full value (bench rank ' + rank.toFixed(1) + ', fetch 116)');
  }

  // Test 4 (preservation): the Basic stands on the field and its
  // evolution is in hand — the evolution-in-hand price stays and a
  // second copy is still benched.
  {
    const { rank } = await benchRank(sceneEvolutionInHand());
    assert(rank > 40, 'test4: evolution-in-hand bench value is preserved, got rank ' + rank);
    const { card, actions } = await playTurn(sceneEvolutionInHand());
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'test4: the second copy is still benched with its evolution in hand; actions: ' + actions.map(a => a?.type).join(','));
    console.log('PASS test4 evolution in hand preserved (rank ' + rank.toFixed(1) + ')');
  }

  console.log('ai-bench-linecount: all scenes passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
