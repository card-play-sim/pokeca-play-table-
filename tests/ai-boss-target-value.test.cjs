'use strict';
// Scene tests for the Boss's Orders target evaluation (2026-12-28 base
// audit H4). Before the fix the target was priced almost purely by
// remaining HP: the baseline rank was 215 - min(130, hp), and the main
// strategy gave a gust play no intrinsic value at all (base 0, so it
// never entered the preparation comparison; the win-line adjustment
// only knew "can be knocked out by the line's damage" as a binary).
// A developing main line, an Energy-loaded Bench Pokemon and a Bench
// engine Ability were worth nothing as targets, so the cheap low-HP
// body was dragged out (or Boss was never played) while the opponent's
// real attacker finished growing. The fix prices a gust target in
// general form, from public print/field data only:
//   prizes it yields + its grown attack potential (Energy completion
//   and a publicly revealed evolution) + attached Energy + a Bench
//   engine Ability, discounted by remaining HP / by whether this
//   turn's attack can actually knock it out.
// Scenes:
//  (A1) win line: both Bench targets can be knocked out for the last
//       Prize; the developing main line (evolution revealed in the
//       opponent's discard, Energy attached) must be chosen over the
//       cheap damaged Basic. Exercises the baseline rank.
//  (A2) no win: the same board without the last-Prize pressure. The
//       main strategy must still gust the developing line and knock
//       it out instead of poking the high-HP wall Active.
//  (B)  the straightforward knockout: a damaged two-Prize ex that the
//       followup attack knocks out beats the developing one-Prize
//       line as the gust target.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'boss-target', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 2), entry(byName('ドラパルトex'), 3),
  entry(byName('メガガルーラex'), 2), entry(byName('ピカチュウex'), 2),
  entry(energyId('炎'), 8), entry(energyId('超'), 8), entry(energyId('雷'), 6),
  entry(byName('ハイパーボール'), 4), entry(byName('リーリエの決心'), 4),
  entry(byName('ボスの指令'), 4), entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 4),
  entry(byName('エネルギーつけかえ'), 2), entry(byName('ジャッジマン'), 3),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('メガガルーラex'), 3), entry(byName('ピカチュウex'), 3),
  entry(energyId('炎'), 6), entry(energyId('超'), 10), entry(energyId('雷'), 8),
  entry(byName('ハイパーボール'), 4), entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 4), entry(byName('ジャッジマン'), 1),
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

function buildGame(setup, { turnNumber = 7, ownPrizes = 4 } = {}) {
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
  opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp, refs };
}

// Own Pikachu ex is ready (120 damage). The opposing Active is a
// high-HP wall the 120 cannot knock out. On the Bench: a damaged
// one-Prize Basic (30 HP left, weak attacks, nothing attached) and a
// developing Drakloak carrying two Energy, with its evolution
// (Dragapult ex) publicly revealed in the opponent's discard. The
// 120 knocks out either Bench target, so the choice between them is
// purely the target evaluation.
function developingBoard(own, opp, takeE) {
  own.active = asField(take(own, 'ピカチュウex'), [takeE(own, '雷'), takeE(own, '雷'), takeE(own, '雷')]);
  own.bench = [];
  own.hand = [take(own, 'ボスの指令')];
  opp.active = asField(take(opp, 'メガガルーラex'));
  const cheap = asField(take(opp, 'ドラメシヤ'));
  cheap.damage = cheap.hp - 30;
  const developing = asField(take(opp, 'ドロンチ'), [takeE(opp, '炎'), takeE(opp, '超')]);
  opp.bench = [cheap, developing];
  opp.discard = [take(opp, 'ドラパルトex')];
  opp.hand = [];
  return { cheap, developing };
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
const bossTargetOf = action => action?.selections?.bench?.[0];

(async () => {
  // (A1) Baseline rank: with one Prize left to take, both Bench
  // targets are one attack from a knockout and a win. The old
  // HP-only rank dragged the 30-HP Basic (215-30=185) over the
  // developing line (215-90=125); the target value must put the
  // developing line first, so the standard candidate's win search
  // commits to the developing line.
  if (run('A1')) {
    const { game, refs } = buildGame((own, opp, takeE) => developingBoard(own, opp, takeE), { ownPrizes: 1 });
    const input = await captureInput(game);
    const gusts = input.legalActions.filter(a => a.type === 'play_supporter');
    assert(gusts.length >= 2, 'A1: both gust targets are legal actions, got ' + gusts.length);
    const choice = engine.chooseStandardCandidate(input);
    assert.equal(choice?.type, 'play_supporter', 'A1: a gust is played, got ' + choice?.type);
    assert.equal(bossTargetOf(choice), refs.developing.id,
      'A1: developing line is the gust target, got target ' + bossTargetOf(choice));
    console.log('PASS (A1) baseline rank: developing line over cheap damaged Basic');
  }

  // (A2) Main strategy, no win at stake (4 Prizes left): the
  // strategic candidate itself must value the gust. Before the fix a
  // gust play scored 0 in the strategy's preparation terms, so the
  // strategic candidate attacked the wall directly and only the
  // tactical search layer above it could rescue the play. The chosen
  // gust is then played through the real engine to confirm the
  // knockout actually happens.
  if (run('A2')) {
    // captureInput dispatches an end_turn on its game, so the
    // candidate check and the play-through use separate builds of
    // the same deterministic board.
    const probe = buildGame((own, opp, takeE) => developingBoard(own, opp, takeE), { ownPrizes: 4 });
    const input = await captureInput(probe.game);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'play_supporter',
      'A2: strategic candidate plays the gust, got ' + choice?.type);
    assert.equal(bossTargetOf(choice), probe.refs.developing.id,
      'A2: developing line is the gust target');
    const { game, opp, refs } = buildGame((own, opp, takeE) => developingBoard(own, opp, takeE), { ownPrizes: 4 });
    // Play-through with the tactical candidate (which wraps the
    // strategic one) confirms the line executes in the real engine.
    const actions = await playScene(game, async i => engine.chooseTacticalCandidate(i));
    assert.equal(actions[0]?.type, 'play_supporter',
      'A2: first played action is the gust, got ' + actions.map(a => a?.type).join(','));
    assert.equal(bossTargetOf(actions[0]), refs.developing.id, 'A2: played gust target');
    assert.equal(actions[1]?.type, 'attack_turn',
      'A2: the gust is followed by the attack, got ' + actions.map(a => a?.type).join(','));
    assert(!opp.bench.some(c => c.id === refs.developing.id) && opp.active?.id !== refs.developing.id,
      'A2: developing line was knocked out');
    console.log('PASS (A2) strategic candidate: gust the developing line and knock it out');
  }

  // (B) The straightforward knockout: a damaged two-Prize ex with its
  // attack Energy attached (100 HP left, one attack from a knockout,
  // two Prizes) is the gust target, not the developing one-Prize
  // line and not the wall Active.
  if (run('B')) {
    const boardB = (own, opp, takeE) => {
      own.active = asField(take(own, 'ピカチュウex'), [takeE(own, '雷'), takeE(own, '雷'), takeE(own, '雷')]);
      own.bench = [];
      own.hand = [take(own, 'ボスの指令')];
      opp.active = asField(take(opp, 'メガガルーラex'));
      const ex = asField(take(opp, 'ドラパルトex'), [takeE(opp, '炎'), takeE(opp, '超')]);
      ex.damage = ex.hp - 100;
      const developing = asField(take(opp, 'ドロンチ'), [takeE(opp, '超')]);
      opp.bench = [ex, developing];
      opp.discard = [];
      opp.hand = [];
      return { ex, developing };
    };
    const probe = buildGame(boardB, { ownPrizes: 4 });
    const input = await captureInput(probe.game);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'play_supporter',
      'B: strategic candidate plays the gust, got ' + choice?.type);
    assert.equal(bossTargetOf(choice), probe.refs.ex.id,
      'B: the damaged two-Prize ex is the gust target');
    const { game, opp, refs } = buildGame(boardB, { ownPrizes: 4 });
    const actions = await playScene(game, async i => engine.chooseTacticalCandidate(i));
    assert.equal(actions[0]?.type, 'play_supporter',
      'B: first played action is the gust, got ' + actions.map(a => a?.type).join(','));
    assert.equal(bossTargetOf(actions[0]), refs.ex.id, 'B: played gust target');
    assert.equal(actions[1]?.type, 'attack_turn',
      'B: the gust is followed by the attack, got ' + actions.map(a => a?.type).join(','));
    assert(!opp.bench.some(c => c.id === refs.ex.id) && opp.active?.id !== refs.ex.id,
      'B: the ex was knocked out');
    console.log('PASS (B) strategic candidate: gust the knockout-able two-Prize ex');
  }
  console.log('PASS boss target value scenes');
})().catch(e => { console.error(e); process.exitCode = 1; });
