'use strict';
// Scene tests for the hollow-attack guard (2026-12-29 tournament
// analysis, recurring cause 3). In seed 745849 the AI, ahead 3-0 on
// Prizes, held a 12-card hand and chose Raiko's hand-refresh attack:
// 0 damage, and the refresh gained no cards (12 in hand, draw 6), so
// its effect priced at exactly 0 — yet it discarded the entire hand,
// Ace Spec and attackers included. The choice came from the public
// strategy layer: the baseline handed the attack in through its
// "any non-vanilla plan is worth using" early return, and the main
// comparison never charges an attack for costs the preview does not
// model (the discarded hand), so nothing outranked it. The fix
// prices the effect on the live board with the shared ruler
// (attackPlanBonus, the #556 valuation) in the baseline, and adds a
// guard in the main comparison: an attack whose damage prices at
// exactly zero AND whose effect prices at zero is replaced by the
// best real attack, the best evaluated preparation, or ending the
// turn. An attack the preview cannot price falls back to the printed
// estimate (a printed zero still proves zero); an attack with no
// estimate at all is unknown, not hollow. When the hollow attack is
// the only legal action it is still chosen.
// Scenes:
//  (A)  the recorded shape: 12-card hand, refresh attack payable,
//       Supporter / attachment / retreat already spent, Bench at
//       four with benchable bodies and an Energy switch in hand.
//       The refresh attack prices at damage 0 / bonus 0 and must not
//       be chosen by any policy; the hand must survive the turn's
//       first decision intact.
//  (B)  preservation: a dead one-card hand makes the same refresh
//       attack worth 40, and it must still be chosen.
//  (C)  only-legal: with the menu cut down to the hollow attack it
//       is returned (no invented pass); with only end_turn beside
//       it, ending the turn wins.
//  (U)  unit checks on the ruler boundary: the refresh prices at 0
//       with six or more cards in hand and above 0 below that.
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
const aiDeck = { id: 'ai', name: 'raiko', cards: [
  entry(byName('タケルライコex'), 3), entry(byName('ニャースex'), 2), entry(byName('パオジアン'), 2),
  entry(byName('ラティアスex'), 3), entry(byName('オーガポン みどりのめんex'), 3), entry(byName('メガガルーラex'), 3),
  entry(byName('テツノイサハex'), 1), entry(byName('ガチグマ アカツキex'), 1), entry(byName('キチキギスex'), 1),
  entry(byName('リーリエのピッピex'), 1), entry(byName('ファイアローex'), 1),
  entry(byName('アンフェアスタンプ'), 1), entry(byName('エネルギーつけかえ'), 2),
  entry(byName('ハイパーボール'), 2), entry(byName('リーリエの決心'), 2),
  entry(energyId('闘'), 6), entry(energyId('超'), 6), entry(energyId('雷'), 6),
  entry(energyId('草'), 5), entry(energyId('炎'), 5), entry(energyId('水'), 4),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('スボミー'), 4), entry(byName('ドラパルトex'), 3), entry(byName('ドラメシヤ'), 4),
  entry(byName('ドロンチ'), 2), entry(byName('メガガルーラex'), 3), entry(byName('ハラバリー'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('リーリエの決心'), 4),
  entry(energyId('超'), 9), entry(energyId('炎'), 9), entry(energyId('雷'), 8), entry(energyId('水'), 8),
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

function buildGame(setup, { turnNumber = 11, ownPrizes = 3 } = {}) {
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
  if (refs.mark) refs.mark(game);
  own.prizes = ownPrizes; own.prizeCards = own.deck.splice(-ownPrizes);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp };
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
const proPolicy = input => engine.chooseTeacherProCandidate(input,
  { expired: () => false, onProgress: () => {}, onEvaluate: null });
const only = (process.env.SCENE || '').split(',').filter(Boolean);
const run = tag => !only.length || only.includes(tag);

// (A) board: the recorded decision point. Raiko Active with one
// Fighting Energy (only the refresh attack is payable), the turn's
// Supporter, hand attachment and retreat already spent, four Bench
// Pokemon, and the exact 12-card hand: benchable bodies, an Energy
// switch and an unplayable Ace Spec — no search, no draw, no Energy.
function sceneA(own, opp, tE) {
  own.active = asField(take(own, 'タケルライコex'), [tE(own, '闘')]);
  own.active.damage = 10;
  own.turnLimits = { supporterUsed: true, abilityUses: {} };
  own.normalEnergyAttached = true;
  own.bench = [
    asField(take(own, 'ニャースex')), asField(take(own, 'パオジアン')),
    asField(take(own, 'オーガポン みどりのめんex')), asField(take(own, 'ラティアスex'), [tE(own, '超')]),
  ];
  own.hand = [
    take(own, 'タケルライコex'), take(own, 'アンフェアスタンプ'), take(own, 'ラティアスex'),
    take(own, 'メガガルーラex'), take(own, 'ファイアローex'), take(own, 'エネルギーつけかえ'),
    take(own, 'テツノイサハex'), take(own, 'リーリエのピッピex'), take(own, 'ガチグマ アカツキex'),
    take(own, 'キチキギスex'), take(own, 'オーガポン みどりのめんex'), take(own, 'メガガルーラex'),
  ];
  opp.active = asField(take(opp, 'スボミー'));
  opp.active.damage = 20;
  opp.bench = [asField(take(opp, 'ドラパルトex'), [tE(opp, '超')]), asField(take(opp, 'ドラメシヤ'))];
  opp.bench[1].damage = 20;
  opp.hand = [];
  return { mark: g => { g.retreatUsed = true; } };
}
// (B) board: a dead one-card hand (an unplayable Stage 2). The same
// refresh attack now gains five net cards and must stay choosable.
function sceneB(own, opp, tE) {
  own.active = asField(take(own, 'タケルライコex'), [tE(own, '闘')]);
  own.bench = [asField(take(own, 'ニャースex'))];
  own.hand = [take(own, 'ファイアローex')];
  opp.active = asField(take(opp, 'メガガルーラex'));
  opp.bench = []; opp.hand = [];
}

(async () => {
  if (run('A')) {
    const { game, own } = buildGame(sceneA);
    const input = await captureInput(game);
    const attack = input.legalActions.find(a => a.type === 'attack_turn');
    assert(attack, 'A: the refresh attack is in the menu');
    assert.equal(attack.attackIndex, 0, 'A: menu attack is the refresh');
    assert(input.legalActions.some(a => a.type === 'bench_basic'), 'A: benching is available');
    assert(input.legalActions.some(a => a.type === 'play_item'), 'A: an item is available');
    const bonus = strategy.attackPlanBonus(game, 'ai', attack, runtime);
    assert.equal(bonus, 0, 'A: the refresh prices at exactly 0 with a 12-card hand, got ' + bonus);
    for (const [name, policy] of [['strategic', engine.chooseStrategicCandidate],
        ['tactical', engine.chooseTacticalCandidate], ['pro', proPolicy]]) {
      const choice = policy(input);
      assert(!(choice?.type === 'attack_turn' && choice.attackIndex === 0),
        'A: ' + name + ' must not choose the hollow refresh attack, got ' + choice?.type);
    }
    // Played through one decision, the 12-card hand must survive:
    // the refresh would have replaced it with six drawn cards.
    const played = buildGame(sceneA);
    const port = engine.createUIPort({ getGame: () => played.game, setGame: g => { Object.assign(played.game, g); } });
    const res = await engine.chooseAndDispatch(port, 'ai', async i => engine.chooseTacticalCandidate(i));
    assert(res.ok, 'A: dispatch failed');
    assert(played.own.hand.length >= 11, 'A: hand survives the decision, got ' + played.own.hand.length);
    console.log('PASS (A) hollow refresh attack with a full hand is not chosen and the hand survives');
  }

  if (run('B')) {
    const { game } = buildGame(sceneB, { turnNumber: 5, ownPrizes: 6 });
    const input = await captureInput(game);
    const attack = input.legalActions.find(a => a.type === 'attack_turn');
    assert(attack, 'B: the refresh attack is in the menu');
    const bonus = strategy.attackPlanBonus(game, 'ai', attack, runtime);
    assert(bonus > 0, 'B: the refresh prices above 0 with a dead hand, got ' + bonus);
    for (const [name, policy] of [['strategic', engine.chooseStrategicCandidate],
        ['tactical', engine.chooseTacticalCandidate], ['pro', proPolicy]]) {
      const choice = policy(input);
      assert.equal(choice?.type, 'attack_turn', 'B: ' + name + ' still attacks, got ' + choice?.type);
      assert.equal(choice.attackIndex, 0, 'B: ' + name + ' still chooses the refresh');
    }
    console.log('PASS (B) refresh attack with a dead hand is still chosen');
  }

  if (run('C')) {
    const { game } = buildGame(sceneA);
    const input = await captureInput(game);
    const attack = input.legalActions.find(a => a.type === 'attack_turn');
    const end = input.legalActions.find(a => a.type === 'end_turn');
    const onlyAttack = engine.chooseStrategicCandidate({ ...input, legalActions: [attack] });
    assert.equal(onlyAttack?.type, 'attack_turn', 'C: the only legal action is still returned');
    const attackOrEnd = engine.chooseStrategicCandidate({ ...input, legalActions: [attack, end] });
    assert.equal(attackOrEnd?.type, 'end_turn', 'C: ending the turn beats the hollow attack');
    console.log('PASS (C) hollow attack kept when it is the only legal action, passed otherwise');
  }

  if (run('U')) {
    // The ruler boundary for the hand-refresh family: replacing a
    // hand of six or more with six drawn cards gains nothing and
    // prices at 0; below that it prices above 0.
    const mk = handSize => {
      const { game, own } = buildGame((o, p, tE) => {
        o.active = asField(take(o, 'タケルライコex'), [tE(o, '闘')]);
        o.bench = [];
        o.hand = [];
        const fillers = ['ニャースex', 'パオジアン', 'ラティアスex', 'キチキギスex', 'テツノイサハex', 'ガチグマ アカツキex', 'リーリエのピッピex'];
        for (let i = 0; i < handSize; i++) o.hand.push(take(o, fillers[i % fillers.length]));
        p.active = asField(take(p, 'メガガルーラex'));
        p.bench = []; p.hand = [];
      }, { turnNumber: 5, ownPrizes: 6 });
      return { game, own };
    };
    const six = mk(6);
    assert.equal(strategy.attackPlanBonus(six.game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime), 0,
      'U: six-card hand refresh prices at 0');
    const five = mk(5);
    assert(strategy.attackPlanBonus(five.game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime) > 0,
      'U: five-card hand refresh prices above 0');
    console.log('PASS (U) refresh ruler boundary at six cards');
  }
  console.log('PASS zero effect attack scenes');
})().catch(e => { console.error(e); process.exitCode = 1; });
