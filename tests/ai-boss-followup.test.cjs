'use strict';
// Scene tests for the Boss's Orders followup judgment (2026-12-29
// playtest diagnosis, tournament decks vs the frozen anchor: of 7
// Boss plays, 4 failed — 3 fired on turns whose Active could not
// attack at all, 1 dragged in the only target the attack could not
// knock out while three knockout-able targets stood by). Target
// ranking (#552, gustTargetProfile / bossTargetRank) already priced
// WHICH target; what was missing is the axis of WHETHER the gust
// converts this turn: a gust is worth only what the followup attack
// can actually do to the dragged target. The fix, in general form:
//   - a gust whose target this turn's payable attacks cannot damage
//     at all is ineffective this turn (supporterEffectiveThisTurn)
//     and earns no gust value in the preparation scoring;
//   - a target the attack knocks out earns the removal value plus
//     the Prizes the knockout itself takes now;
//   - a target it cannot finish is discounted further when another
//     opposing Pokemon could have been knocked out instead.
// Scenes are the failing decision points of the diagnosis, rebuilt
// from the recorded boards (diag-tournament-losses-20261229.md):
//  (S1) 737930-you T11: Active Munkidori with no Energy and no
//       payable attack, Boss in hand, a free-retreat Latias ex on
//       the opposing Bench. Boss must not be played.
//  (S2) 745849-ai T13: Active Raging Bolt ex whose only payable
//       attack deals 0 damage. Boss must not be played.
//  (S3) 745849-ai T21: Active Raging Bolt ex with no Energy at all.
//       Boss must not be played.
//  (S4) 761687-ai T9: Active Iron Leaves ex with a payable 180
//       attack; the opposing Active (140 left) and two Bench
//       Pokemon (70 / 10 left) can all be knocked out, but the
//       300-left Dragapult ex cannot. The turn must end with a
//       knockout, not with Boss spent on the unfinishable target.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const strategy = ctx.window.strategy;
const runtime = ctx.window.runtime;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'boss-followup-own', cards: [
  entry(byName('テツノイサハex'), 2), entry(byName('タケルライコex'), 3),
  entry(byName('ニャースex'), 2), entry(byName('メガガルーラex'), 2),
  entry(byName('リーリエのピッピex'), 1), entry(byName('マシマシラ'), 2),
  entry(byName('ラティアスex'), 1), entry(byName('ドラメシヤ'), 2),
  entry(byName('ドロンチ'), 2), entry(byName('ドラパルトex'), 2),
  entry(energyId('草'), 7), entry(energyId('雷'), 7), entry(energyId('超'), 7),
  entry(energyId('炎'), 4), entry(energyId('闘'), 4),
  entry(byName('ボスの指令'), 4), entry(byName('ジャッジマン'), 2),
  entry(byName('ハイパーボール'), 2), entry(byName('夜のタンカ'), 2),
  entry(byName('なかよしポフィン'), 2),
]};
const oppDeck = { id: 'opp', name: 'boss-followup-opp', cards: [
  entry(byName('メガガルーラex'), 2), entry(byName('ラティアスex'), 2),
  entry(byName('タケルライコex'), 2), entry(byName('ドラパルトex'), 3),
  entry(byName('ドラメシヤ'), 3), entry(byName('ドロンチ'), 2),
  entry(byName('ヨノワール'), 2), entry(byName('ヨマワル'), 2),
  entry(byName('サマヨール'), 1), entry(byName('スボミー'), 2),
  entry(byName('キチキギスex'), 2),
  entry(energyId('超'), 8), entry(energyId('炎'), 6), entry(energyId('雷'), 6),
  entry(energyId('草'), 4), entry(energyId('闘'), 2),
  entry(byName('ボスの指令'), 2), entry(byName('ハイパーボール'), 2),
  entry(byName('リーリエの決心'), 2), entry(byName('なかよしポフィン'), 2),
  entry(byName('ジャッジマン'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });
const hurt = (c, damage) => { c.damage = damage; return c; };

function buildGame(setup, { turnNumber = 11, ownPrizes = 6, oppPrizes = 6 } = {}) {
  let n = 424243;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  for (const side of game.players) {
    side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = [];
    side.discard = [];
  }
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  const refs = setup(own, opp, takeEnergy, game) || {};
  own.prizes = ownPrizes; own.prizeCards = own.deck.splice(-ownPrizes);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = oppPrizes; opp.prizeCards = opp.deck.splice(-oppPrizes);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp, refs };
}

async function captureInput(game) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let captured = null;
  const res = await engine.chooseAndDispatch(port, 'ai', async input => {
    if (!captured) captured = input;
    return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
  });
  assert(res.ok, 'capture dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
  assert(captured, 'input captured');
  return captured;
}

async function playScene(game, policy, steps = 20) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let step = 0; step < steps; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = await policy(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.status !== 'active') break;
  }
  return actions;
}
const only = (process.env.SCENE || '').split(',').filter(Boolean);
const run = tag => !only.length || only.includes(tag);
const isBoss = (choice, hand) => choice?.type === 'play_supporter' &&
  hand.some(c => c.id === choice.cardId && c.name === 'ボスの指令');
// The unit-level judgment behind the candidate checks: every legal
// Boss action on these boards must be judged ineffective this turn,
// because no followup attack can damage the dragged target at all.
function assertBossIneffective(input, hand, tag) {
  const g = input.observation;
  const own = g.players.find(p => p.id === g.turnPlayer);
  const opp = g.players.find(p => p.id !== g.turnPlayer);
  const bossActs = input.legalActions.filter(a => isBoss(a, hand));
  assert(bossActs.length >= 1, tag + ': a Boss play is among the legal actions');
  for (const a of bossActs) {
    assert.equal(strategy.supporterEffectiveThisTurn(g, own, opp, a, runtime), false,
      tag + ': Boss must be judged ineffective this turn (no followup attack can damage the target)');
  }
}

// (S1) 737930-you T11, decision #32 of the recorded game.
function boardS1(own, opp, takeE) {
  own.active = asField(take(own, 'マシマシラ'));
  own.bench = [];
  own.hand = [take(own, 'ボスの指令'), takeE(own, '超'), takeE(own, '超'), takeE(own, '炎'),
    take(own, 'ドロンチ'), take(own, 'ドラパルトex'), take(own, 'ドラパルトex'), take(own, '夜のタンカ')];
  opp.active = asField(take(opp, 'メガガルーラex'), [takeE(opp, '超'), takeE(opp, '超'), takeE(opp, '超')]);
  const latias = asField(take(opp, 'ラティアスex'));
  const raikou = asField(take(opp, 'タケルライコex'), [takeE(opp, '雷')]);
  opp.bench = [latias, raikou];
  opp.hand = [];
  return { latias };
}

// (S2) 745849-ai T13, decision #51 of the recorded game.
function boardS2(own, opp, takeE) {
  own.active = hurt(asField(take(own, 'タケルライコex'), [takeE(own, '闘')]), 20);
  own.bench = [asField(take(own, 'ニャースex')), hurt(asField(take(own, 'ラティアスex'), [takeE(own, '雷')]), 30)];
  own.hand = [take(own, 'ハイパーボール'), take(own, 'ボスの指令')];
  opp.active = hurt(asField(take(opp, 'スボミー')), 20);
  const dragapult = asField(take(opp, 'ドラパルトex'), [takeE(opp, '超')]);
  const dreepy = hurt(asField(take(opp, 'ドラメシヤ')), 20);
  opp.bench = [dragapult, dreepy];
  opp.hand = [];
  return { dragapult };
}

// (S3) 745849-ai T21, decision #76 of the recorded game.
function boardS3(own, opp, takeE) {
  own.active = hurt(asField(take(own, 'タケルライコex')), 170);
  own.bench = [asField(take(own, 'ニャースex')),
    hurt(asField(take(own, 'ラティアスex'), [takeE(own, '雷'), takeE(own, '雷')]), 100)];
  own.hand = [take(own, 'ニャースex'), take(own, 'ボスの指令')];
  opp.active = hurt(asField(take(opp, 'スボミー')), 20);
  opp.bench = [asField(take(opp, 'ドラパルトex'), [takeE(opp, '超')]),
    hurt(asField(take(opp, 'ドロンチ')), 20), asField(take(opp, 'ヨマワル')),
    asField(take(opp, 'ドラメシヤ'))];
  opp.hand = [];
  return {};
}

// (S4) 761687-ai T9, decision #47 of the recorded game (after the
// retreat into Iron Leaves ex).
function boardS4(own, opp, takeE) {
  own.active = hurt(asField(take(own, 'テツノイサハex'), [takeE(own, '草'), takeE(own, '草'), takeE(own, '雷')]), 10);
  own.bench = [asField(take(own, 'ニャースex'), [takeE(own, '雷')]),
    hurt(asField(take(own, 'メガガルーラex')), 20),
    hurt(asField(take(own, 'タケルライコex'), [takeE(own, '雷')]), 20),
    hurt(asField(take(own, 'リーリエのピッピex')), 20)];
  own.hand = [take(own, 'ジャッジマン'), take(own, 'ボスの指令'), takeE(own, '超')];
  opp.active = hurt(asField(take(opp, 'ヨノワール')), 20);
  const dragapultHurt = hurt(asField(take(opp, 'ドラパルトex')), 20);
  opp.bench = [asField(take(opp, 'キチキギスex')),
    asField(take(opp, 'ドラパルトex'), [takeE(opp, '炎'), takeE(opp, '超')]),
    dragapultHurt, hurt(asField(take(opp, 'スボミー')), 20),
    hurt(asField(take(opp, 'ドロンチ')), 20)];
  opp.hand = [];
  return { dragapultHurt };
}

(async () => {
  if (run('S1')) {
    const probe = buildGame(boardS1, { turnNumber: 11, oppPrizes: 5 });
    const hand = probe.own.hand;
    const input = await captureInput(probe.game);
    assertBossIneffective(input, hand, 'S1');
    const strategic = engine.chooseStrategicCandidate(input);
    assert(!isBoss(strategic, hand),
      'S1: strategic candidate must not play Boss with no payable attack, got ' + JSON.stringify(strategic?.type));
    const standard = engine.chooseStandardCandidate(input);
    assert(!isBoss(standard, hand),
      'S1: standard candidate must not play Boss with no payable attack, got ' + JSON.stringify(standard?.type));
    console.log('PASS (S1) no-attack turn: Boss is not played');
  }

  if (run('S2')) {
    const probe = buildGame(boardS2, { turnNumber: 13, ownPrizes: 3 });
    const hand = probe.own.hand;
    const input = await captureInput(probe.game);
    assertBossIneffective(input, hand, 'S2');
    const strategic = engine.chooseStrategicCandidate(input);
    assert(!isBoss(strategic, hand),
      'S2: strategic candidate must not play Boss when the only payable attack deals 0, got ' + JSON.stringify(strategic?.type));
    const standard = engine.chooseStandardCandidate(input);
    assert(!isBoss(standard, hand),
      'S2: standard candidate must not play Boss when the only payable attack deals 0, got ' + JSON.stringify(standard?.type));
    console.log('PASS (S2) zero-damage attack turn: Boss is not played');
  }

  if (run('S3')) {
    const probe = buildGame(boardS3, { turnNumber: 21, ownPrizes: 3 });
    const hand = probe.own.hand;
    const input = await captureInput(probe.game);
    assertBossIneffective(input, hand, 'S3');
    const strategic = engine.chooseStrategicCandidate(input);
    assert(!isBoss(strategic, hand),
      'S3: strategic candidate must not play Boss with no Energy on the Active, got ' + JSON.stringify(strategic?.type));
    const standard = engine.chooseStandardCandidate(input);
    assert(!isBoss(standard, hand),
      'S3: standard candidate must not play Boss with no Energy on the Active, got ' + JSON.stringify(standard?.type));
    console.log('PASS (S3) no-energy turn: Boss is not played');
  }

  if (run('S4')) {
    const probe = buildGame(boardS4, { turnNumber: 9, ownPrizes: 4 });
    const input = await captureInput(probe.game);
    const strategic = engine.chooseStrategicCandidate(input);
    if (strategic?.type === 'play_supporter') {
      assert.notEqual(strategic.selections?.bench?.[0], probe.refs.dragapultHurt.id,
        'S4: strategic candidate must not gust the one target the attack cannot knock out');
    }
    const { game, opp, refs } = buildGame(boardS4, { turnNumber: 9, ownPrizes: 4 });
    const fieldBefore = [opp.active, ...opp.bench].filter(Boolean).length;
    const actions = await playScene(game, async i => engine.chooseTacticalCandidate(i));
    const bossPlay = actions.find(a => a?.type === 'play_supporter');
    if (bossPlay) {
      assert.notEqual(bossPlay.selections?.bench?.[0], refs.dragapultHurt.id,
        'S4: played gust must not target the one Pokemon the attack cannot knock out');
    }
    const fieldAfter = [opp.active, ...opp.bench].filter(Boolean).length;
    assert(fieldAfter < fieldBefore || game.players.find(p => p.id === 'ai').prizes < 4,
      'S4: the turn must end with a knockout (field ' + fieldBefore + ' -> ' + fieldAfter +
      ', actions ' + actions.map(a => a?.type).join(',') + ')');
    console.log('PASS (S4) knockout available: the turn ends with a knockout');
  }
  console.log('PASS boss followup scenes');
})().catch(e => { console.error(e); process.exitCode = 1; });
