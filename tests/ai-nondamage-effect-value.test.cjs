'use strict';
// Scene tests for non-damage attack effect valuation (2026-12-28 base
// audit H8). Before the fix, attackPlanBonus priced only turn locks
// and Bench damage counters: every other non-damage effect — healing,
// hand redraws, status conditions, removing the Defending Pokemon's
// Energy, returning the attacker's own Energy, putting a Basic from
// the discard onto the Bench — was worth exactly 0 in the attack
// comparison, so a 0-damage effect attack lost to any damaging swing
// and effect riders never tipped a close comparison. The fix prices
// each family in general form, from the plan's commands/amounts and
// the live board (healed HP and whether the heal moves a Pokemon out
// of the opponent's best payable hit; net cards a redraw actually
// gains; the payable damage an Energy removal delays; bodies really
// available in the discard), never from card names.
// Scenes:
//  (H)  heal: a 30-point heal that moves the main attacker out of the
//       opponent's payable 50-damage hit must beat a 10-damage poke.
//  (R)  redraw: with a one-card dead hand, discarding it to draw 6
//       must beat a plain 70-damage swing at a 300-HP wall; the
//       played-through attack really replaces the hand with 6 cards.
//  (C1) damage control: with a full five-card hand and a Knock Out
//       available at exactly 70, the damaging swing must still win.
//  (C2) damage control: even with the one-card dead hand, an
//       available Knock Out must still beat the redraw.
//  (U)  unit checks on attackPlanBonus itself for the remaining
//       families: confusion, Defending-Pokemon Energy removal,
//       own-Energy return and Bench-from-discard all price above 0
//       on boards where they measurably do something.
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
// The Chien-Pao print carrying the own-Energy return attack (other
// prints of the same name carry different attacks).
const chienPaoLoop = records.find(r => r.deckName === 'パオジアン'
  && (r.attacks || []).some(a => a.plan?.mechanic === 'ATTACK_RETURN_SELF_ENERGY'));
assert(chienPaoLoop, 'an Icicle Loop Chien-Pao print exists');
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'nondamage', cards: [
  entry(byName('シュシュプ'), 4), entry(byName('ゼブライカ'), 4), entry(byName('シママ'), 4),
  entry(byName('ドラパルトex'), 3), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 2),
  entry(byName('マシマシラ'), 2), entry(byName('ヨマワル'), 3), entry(chienPaoLoop, 2),
  entry(byName('コアルヒー'), 2),
  entry(energyId('超'), 8), entry(energyId('炎'), 6), entry(energyId('雷'), 6), entry(energyId('水'), 5),
  entry(byName('ハイパーボール'), 3), entry(byName('リーリエの決心'), 2),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ハラバリー'), 4), entry(byName('メガガルーラex'), 3), entry(byName('ドラパルトex'), 3),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ピカチュウex'), 3),
  entry(energyId('超'), 8), entry(energyId('炎'), 8), entry(energyId('雷'), 8), entry(energyId('水'), 7),
  entry(byName('ハイパーボール'), 4), entry(byName('リーリエの決心'), 4),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeRecord = (side, r) => {
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'print not in deck ' + r.deckName + ' ' + r.officialCardId);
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

// (H) board: Spritzee Active (heal 30 / poke 10), a Dragapult ex on
// the Bench at 30 HP remaining with no Energy. The opposing
// Bellibolt's best payable hit is exactly 50, so the heal measurably
// moves Dragapult ex out of one-hit range (30 <= 50 < 30 + 30).
function healBoard(own, opp, tE) {
  own.active = asField(take(own, 'シュシュプ'), [tE(own, '超')]);
  const target = asField(take(own, 'ドラパルトex'));
  target.damage = 290;
  own.bench = [target];
  own.hand = [];
  opp.active = asField(take(opp, 'ハラバリー'), [tE(opp, '雷'), tE(opp, '炎')]);
  opp.bench = [asField(take(opp, 'ハラバリー'), [tE(opp, '雷'), tE(opp, '炎')])];
  opp.hand = [];
  return { target };
}
// (R) board: Zebstrika Active with both attacks payable, a one-card
// dead hand (a Stage 2 that cannot be played), a full-HP 300 wall.
function redrawBoard(own, opp, tE) {
  own.active = asField(take(own, 'ゼブライカ'), [tE(own, '雷'), tE(own, '炎')]);
  own.bench = [];
  own.hand = [take(own, 'ドラパルトex')];
  opp.active = asField(take(opp, 'メガガルーラex'));
  opp.bench = []; opp.hand = [];
  return {};
}

(async () => {
  if (run('H')) {
    const probe = buildGame(healBoard);
    const input = await captureInput(probe.game);
    const attacks = input.legalActions.filter(a => a.type === 'attack_turn').map(a => a.attackIndex);
    assert.equal(attacks.join(','), '0,1', 'H: both Spritzee attacks are legal, got ' + attacks);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'attack_turn', 'H: an attack is chosen, got ' + choice?.type);
    assert.equal(choice.attackIndex, 0, 'H: the heal attack is chosen over the 10-damage poke');
    const tac = buildGame(healBoard);
    const tacInput = await captureInput(tac.game);
    const tacChoice = engine.chooseTacticalCandidate(tacInput);
    assert.equal(tacChoice?.type, 'attack_turn', 'H: tactical candidate attacks, got ' + tacChoice?.type);
    assert.equal(tacChoice.attackIndex, 0, 'H: tactical candidate also heals');
    console.log('PASS (H) heal that saves the main attacker beats the small poke');
  }

  if (run('R')) {
    const probe = buildGame(redrawBoard);
    const input = await captureInput(probe.game);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'attack_turn', 'R: an attack is chosen, got ' + choice?.type);
    assert.equal(choice.attackIndex, 0, 'R: the redraw attack is chosen over the 70-damage swing');
    const { game, own } = buildGame(redrawBoard);
    const actions = await playScene(game, async i => engine.chooseTacticalCandidate(i));
    const attack = actions.find(a => a?.type === 'attack_turn');
    assert(attack, 'R: an attack was played, got ' + actions.map(a => a?.type).join(','));
    assert.equal(attack.attackIndex, 0, 'R: played attack is the redraw');
    assert.equal(own.hand.length, 6, 'R: hand was replaced with 6 drawn cards, got ' + own.hand.length);
    console.log('PASS (R) redraw with a dead hand beats plain damage and really draws 6');
  }

  if (run('C1')) {
    const board = (own, opp, tE) => {
      own.active = asField(take(own, 'ゼブライカ'), [tE(own, '雷'), tE(own, '炎')]);
      own.bench = [];
      own.hand = [tE(own, '炎'), tE(own, '炎'), tE(own, '超'), tE(own, '雷'), tE(own, '雷')];
      const wall = asField(take(opp, 'メガガルーラex'));
      wall.damage = wall.hp - 70;
      opp.active = wall;
      opp.bench = []; opp.hand = [];
      return {};
    };
    const probe = buildGame(board);
    const input = await captureInput(probe.game);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'attack_turn', 'C1: an attack is chosen, got ' + choice?.type);
    assert.equal(choice.attackIndex, 1, 'C1: the Knock Out swing is chosen over the redraw');
    console.log('PASS (C1) available Knock Out with a full hand beats the redraw');
  }

  if (run('C2')) {
    const board = (own, opp, tE) => {
      const refs = redrawBoard(own, opp, tE);
      opp.active.damage = opp.active.hp - 70;
      return refs;
    };
    const probe = buildGame(board);
    const input = await captureInput(probe.game);
    const choice = engine.chooseStrategicCandidate(input);
    assert.equal(choice?.type, 'attack_turn', 'C2: an attack is chosen, got ' + choice?.type);
    assert.equal(choice.attackIndex, 1, 'C2: the Knock Out swing is chosen even with a dead hand');
    console.log('PASS (C2) available Knock Out with a dead hand still beats the redraw');
  }

  if (run('U')) {
    // Confusion: Mashimashira's Psycho Trip (60 + confusion) against
    // an Active whose best payable hit is 120. The confusion rider
    // alone must price above 0 (it was exactly 0 before the fix).
    {
      const { game, own, opp } = buildGame((o, p, tE) => {
        o.active = asField(take(o, 'マシマシラ'), [tE(o, '超'), tE(o, '炎')]);
        o.bench = []; o.hand = [];
        p.active = asField(take(p, 'ピカチュウex'), [tE(p, '雷'), tE(p, '雷'), tE(p, '雷')]);
        p.bench = []; p.hand = [];
      });
      const bonus = strategy.attackPlanBonus(game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime);
      assert(bonus > 0, 'U-confusion: confusion rider prices above 0, got ' + bonus);
    }
    // Defending Energy removal: Koalhi's attack discards a Fire
    // Energy from the Defending Pokemon. The opposing Dragapult ex
    // has exactly the two Energy its 200-damage attack costs, one of
    // them Fire, so removing it measurably un-pays the attack.
    {
      const { game } = buildGame((o, p, tE) => {
        o.active = asField(take(o, 'コアルヒー'), [tE(o, '炎')]);
        o.bench = []; o.hand = [];
        p.active = asField(take(p, 'ドラパルトex'), [tE(p, '炎'), tE(p, '超')]);
        p.bench = []; p.hand = [];
      });
      const bonus = strategy.attackPlanBonus(game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime);
      assert(bonus > 0, 'U-energy: removing the Defending Energy prices above 0, got ' + bonus);
    }
    // Own-Energy return: Chien-Pao's Icicle Loop (120) returns one of
    // its Energy to hand; with three Energy attached the return rider
    // alone must price above 0. The print and the attack are located
    // by plan mechanic, since other Chien-Pao prints differ.
    {
      const rec = chienPaoLoop;
      const idx = rec.attacks.findIndex(a => a.plan?.mechanic === 'ATTACK_RETURN_SELF_ENERGY');
      const { game } = buildGame((o, p, tE) => {
        o.active = asField(takeRecord(o, rec), [tE(o, '水'), tE(o, '水'), tE(o, '炎')]);
        o.bench = []; o.hand = [];
        p.active = asField(take(p, 'メガガルーラex'));
        p.bench = []; p.hand = [];
      });
      const bonus = strategy.attackPlanBonus(game, 'ai', { type: 'attack_turn', attackIndex: idx }, runtime);
      assert(bonus > 0, 'U-return: own-Energy return rider prices above 0, got ' + bonus);
    }
    // Bench from discard: Duskull's call attack puts up to three
    // Duskull from the discard onto the Bench. With two in the
    // discard and Bench space free, the rider must price above 0;
    // with an empty discard it must price at 0.
    {
      const { game, own } = buildGame((o, p, tE) => {
        o.active = asField(take(o, 'ヨマワル'), [tE(o, '超')]);
        o.bench = []; o.hand = [];
        o.discard = [take(o, 'ヨマワル'), take(o, 'ヨマワル')];
        p.active = asField(take(p, 'メガガルーラex'));
        p.bench = []; p.hand = [];
      });
      const bonus = strategy.attackPlanBonus(game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime);
      assert(bonus > 0, 'U-bench: Bench-from-discard prices above 0 with bodies available, got ' + bonus);
      own.discard = [];
      const empty = strategy.attackPlanBonus(game, 'ai', { type: 'attack_turn', attackIndex: 0 }, runtime);
      assert.equal(empty, 0, 'U-bench: no bodies in the discard prices at 0, got ' + empty);
    }
    console.log('PASS (U) confusion / defender-energy / energy-return / bench-from-discard riders price above 0');
  }
  console.log('PASS nondamage effect value scenes');
})().catch(e => { console.error(e); process.exitCode = 1; });
