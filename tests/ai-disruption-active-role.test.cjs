'use strict';
// Regression tests for the 2026-12-20 playtest reports: a free item-lock
// attacker must take the Active spot from a stranded support Pokemon, the
// Bench is a commitment rather than a default, a main attacker must be
// readied for its main attack instead of settling for a small attack, and
// a disruption Active must not be retreated for an attacker that cannot
// yet pay its main attack. Scenes follow the exported match log
// (pokeca-reference-match-log-2026-12-20T02-28-48-309Z).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 8), entry(energyId('超'), 10), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ふしぎなアメ'), 2),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 2),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7),
]};
const oid = c => c.validationReference?.officialCardId;
const nameOf = c => c?.name || records.find(r => String(r.officialCardId) === String(oid(c)))?.deckName;
const takeFromDeck = (side, deckName) => {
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
const asField = c => ({ ...c, damage: 0, energyCards: [], energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}

const proPolicy = async input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {}, onEvaluate: null });
const tacticalPolicy = async input => engine.chooseTacticalCandidate(input);

// Plays up to `turns` AI turns (opponent plays tactical turns between) and
// returns the AI actions taken, in order, with the game state.
async function playScenario(seed, setup, turnNumber = 1, turns = 1, oppSetup = null) {
  const game = build(seed);
  const own = game.players.find(p => p.id === 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  setup(own);
  if (oppSetup) {
    const opp = game.players.find(p => p.id !== 'ai');
    opp.deck.push(...opp.hand, opp.active, ...opp.bench);
    opp.hand = []; opp.bench = [];
    oppSetup(opp);
  }
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  let lastAction = null;
  const recording = async input => { lastAction = await proPolicy(input); return lastAction; };
  for (let step = 0; step < 20 * turns; step++) {
    const before = game.players.find(p => p.id === 'ai');
    const handBefore = before.hand.map(c => ({ id: c.id, name: nameOf(c) }));
    const res = await engine.chooseAndDispatch(port, 'ai', recording);
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push({ action: lastAction, handBefore, turn: game.turnNumber });
    if (lastAction?.type === 'end_turn' || lastAction?.type === 'attack_turn') {
      turns--;
      if (turns <= 0) break;
      const opp = game.players.find(p => p.id !== 'ai');
      for (let s = 0; s < 16; s++) {
        if (game.turnPlayer !== opp.id && !game.pendingReferenceChoice && !game.pendingPrizeSelection) break;
        const ores = await engine.chooseAndDispatch(port, opp.id, tacticalPolicy);
        if (!ores.ok) break;
        if (game.turnPlayer === 'ai' && !game.pendingReferenceChoice && !game.pendingPrizeSelection) break;
      }
    }
    if (game.status !== 'active') break;
  }
  return { game, actions, own: game.players.find(p => p.id === 'ai'), opp: game.players.find(p => p.id !== 'ai') };
}

const oppScene3 = opp => {
  const active = asField(takeFromDeck(opp, 'ドラパルトex'));
  active.damage = 110;
  active.energyCards = [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]; active.energies = ['炎', '超'];
  opp.active = active;
  opp.bench = [asField(takeFromDeck(opp, 'ピカチュウex')), asField(takeFromDeck(opp, 'ドラメシヤ'))];
  opp.hand = [takeEnergy(opp, '雷'), takeEnergy(opp, '雷')];
};

(async () => {
  // Scene 1 (log T1): support Active, lock attacker in hand with an energy.
  {
    const { own } = await playScenario(12345, own => {
      own.active = asField(takeFromDeck(own, 'マシマシラ'));
      own.hand = [takeFromDeck(own, 'ドラメシヤ'), takeFromDeck(own, 'スボミー'), takeFromDeck(own, 'ヨマワル'), takeEnergy(own, '炎'), takeFromDeck(own, 'ドロンチ'), takeFromDeck(own, 'なかよしポフィン')];
    });
    assert.equal(nameOf(own.active), 'スボミー', 'scene1: item-lock attacker takes the Active spot on turn 1');
    assert(own.bench.some(c => nameOf(c) === 'マシマシラ'), 'scene1: support Pokemon returns to the Bench');
  }
  // Scene 2 (log T3): stranded support Active, main line and lock attacker
  // on the Bench. Within two turns the support Pokemon must leave the
  // Active spot and the main attacker must be developed.
  {
    const { own, actions } = await playScenario(4444, own => {
      own.active = asField(takeFromDeck(own, 'マシマシラ'));
      const drakloak = asField(takeFromDeck(own, 'ドロンチ'));
      drakloak.energyCards = [takeEnergy(own, '炎')]; drakloak.energies = ['炎'];
      own.bench = [drakloak, asField(takeFromDeck(own, 'スボミー'))];
      own.hand = [takeEnergy(own, '超'), takeFromDeck(own, 'ドラパルトex'), takeFromDeck(own, 'ハイパーボール')];
    }, 3, 2);
    assert.notEqual(nameOf(own.active), 'マシマシラ', 'scene2: support Pokemon does not stay stranded in the Active spot');
    assert(['スボミー', 'ドラパルトex'].includes(nameOf(own.active)), 'scene2: lock attacker or main attacker is Active');
    assert([own.active, ...own.bench].some(c => nameOf(c) === 'ドラパルトex'), 'scene2: main attacker is developed');
    assert(actions.some(a => a.action?.type === 'attack_turn'), 'scene2: AI attacks instead of passing idle');
  }
  // Scene 3a (log T5/T7/T9): main attacker Active with one energy and the
  // second energy in hand: attach and use the main attack.
  {
    const { actions, opp } = await playScenario(5555, own => {
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
      own.active = d;
      own.bench = [asField(takeFromDeck(own, 'スボミー')), asField(takeFromDeck(own, 'ドラメシヤ')), asField(takeFromDeck(own, 'ヨマワル'))];
      own.hand = [takeEnergy(own, '超'), takeFromDeck(own, 'ハイパーボール'), takeFromDeck(own, 'なかよしポフィン')];
    }, 6, 1, oppScene3);
    const attack = actions.find(a => a.action?.type === 'attack_turn');
    assert(attack, 'scene3a: AI attacks');
    assert.equal(attack.action.attackIndex, 1, 'scene3a: main attack (Phantom Dive) is used after attaching');
    assert((opp.active.damage || 0) >= 300 || opp.bench.some(c => (c.damage || 0) > 0) || opp.active.damage >= 110 + 200 || nameOf(opp.active) !== 'ドラパルトex',
      'scene3a: main attack damage reaches the opponent');
  }
  // Scene 3b: no energy in hand, energy-search supporter available.
  {
    const { actions } = await playScenario(6666, own => {
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
      own.active = d;
      own.bench = [asField(takeFromDeck(own, 'スボミー')), asField(takeFromDeck(own, 'ドラメシヤ')), asField(takeFromDeck(own, 'ヨマワル'))];
      own.hand = [takeFromDeck(own, 'アカマツ'), takeFromDeck(own, 'ボスの指令'), takeFromDeck(own, 'ハイパーボール')];
    }, 6, 1, oppScene3);
    const supporter = actions.find(a => a.action?.type === 'play_supporter');
    assert(supporter, 'scene3b: a supporter is played');
    assert.equal(supporter.handBefore.find(c => c.id === supporter.action.cardId)?.name, 'アカマツ',
      'scene3b: energy search that completes the main attack beats a gust');
    const attack = actions.find(a => a.action?.type === 'attack_turn');
    assert.equal(attack?.action.attackIndex, 1, 'scene3b: main attack follows the energy search');
  }
  // Scene 3c: lock attacker Active, main attacker on Bench one energy short,
  // energy in hand: attach, retreat, main attack.
  {
    const { actions, own } = await playScenario(7777, own => {
      own.active = asField(takeFromDeck(own, 'スボミー'));
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
      own.bench = [d, asField(takeFromDeck(own, 'ドラメシヤ'))];
      own.hand = [takeEnergy(own, '超')];
    }, 6, 1, oppScene3);
    assert.equal(nameOf(own.active), 'ドラパルトex', 'scene3c: ready main attacker is promoted');
    const attack = actions.find(a => a.action?.type === 'attack_turn');
    assert.equal(attack?.action.attackIndex, 1, 'scene3c: main attack is used');
  }
  // Scene 3d (log T5): lock attacker Active, main attacker one energy short,
  // no energy and no prize available: keep the lock attacker and lock.
  {
    const { actions, own } = await playScenario(8888, own => {
      own.active = asField(takeFromDeck(own, 'スボミー'));
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
      own.bench = [d, asField(takeFromDeck(own, 'ドラメシヤ'))];
      own.hand = [takeFromDeck(own, 'ハイパーボール'), takeFromDeck(own, 'なかよしポフィン')];
    }, 6, 1, opp => {
      const active = asField(takeFromDeck(opp, 'ドラパルトex'));
      active.damage = 110;
      active.energyCards = [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]; active.energies = ['炎', '超'];
      opp.active = active;
      opp.bench = [asField(takeFromDeck(opp, 'ピカチュウex'))];
      opp.hand = [takeEnergy(opp, '雷'), takeEnergy(opp, '雷')];
    });
    assert.equal(nameOf(own.active), 'スボミー', 'scene3d: lock attacker is not retreated for an unready main attacker');
    const attack = actions.find(a => a.action?.type === 'attack_turn');
    assert(attack, 'scene3d: lock attack is used');
    assert.equal(attack.action.attackIndex, 0, 'scene3d: item-lock attack is used');
  }
  // Scene 3e: small attack knocks out the Active; with no energy to ready
  // the main attack, taking the knockout with the small attack is right.
  {
    const { actions, own } = await playScenario(9999, own => {
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
      own.active = d;
      own.bench = [asField(takeFromDeck(own, 'スボミー'))];
      own.hand = [takeFromDeck(own, 'ハイパーボール')];
    }, 6, 1, opp => {
      const active = asField(takeFromDeck(opp, 'ドラメシヤ'));
      active.damage = 10;
      opp.active = active;
      opp.bench = [asField(takeFromDeck(opp, 'ピカチュウex'))];
      opp.hand = [takeEnergy(opp, '雷')];
    });
    const attack = actions.find(a => a.action?.type === 'attack_turn');
    assert(attack, 'scene3e: AI attacks');
    assert.equal(attack.action.attackIndex, 0, 'scene3e: small attack takes the available knockout');
    assert.equal(own.prizes, 5, 'scene3e: prize is taken');
  }
  // Bench judgment: a duplicate basic with a nearly full Bench stays in
  // hand, while the lock attacker is still promoted.
  {
    const { own } = await playScenario(3333, own => {
      own.active = asField(takeFromDeck(own, 'ドラメシヤ'));
      own.bench = [asField(takeFromDeck(own, 'マシマシラ')), asField(takeFromDeck(own, 'ヨマワル'))];
      own.hand = [takeFromDeck(own, 'スボミー'), takeFromDeck(own, 'ドラメシヤ'), takeFromDeck(own, 'ヨマワル'), takeEnergy(own, '超'), takeFromDeck(own, 'ドロンチ')];
    });
    assert.equal(nameOf(own.active), 'スボミー', 'bench: lock attacker is promoted');
    assert(own.hand.some(c => nameOf(c) === 'ヨマワル'), 'bench: duplicate basic stays in hand instead of filling the last slot');
    assert.equal(own.bench.filter(c => nameOf(c) === 'ヨマワル').length, 1, 'bench: only one copy of the duplicate line is benched');
  }
  // Bench judgment, positive case: an evolution basic with its evolution in
  // hand is benched.
  {
    const { own } = await playScenario(2222, own => {
      own.active = asField(takeFromDeck(own, 'マシマシラ'));
      own.hand = [takeFromDeck(own, 'ドラメシヤ'), takeFromDeck(own, 'ドロンチ'), takeEnergy(own, '炎')];
    }, 3, 1);
    assert(own.bench.some(c => nameOf(c) === 'ドラメシヤ'), 'bench: evolution basic with a known next stage is benched');
  }
  console.log('PASS ai disruption active-role regression scenes');
})().catch(error => { console.error(error); process.exit(1); });
