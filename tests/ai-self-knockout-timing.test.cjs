'use strict';
// Regression tests for the 2026-12-20 playtest report: the AI used a
// self-knockout counter ability (Cursed Bomb) too early, sacrificing its
// Pokemon and giving up a Prize for non-lethal damage. Log scene: turn 10,
// own Prizes 6 / opponent Prizes 4, counters put on a full-HP two-Prize
// Active that the same turn's attack still could not knock out.
// The rule is general (any voluntary self-knockout ability), not card-name
// based: sacrifice only for a knockout now, a knockout combined with this
// turn's attack, or a late closing line; otherwise hold the Pokemon.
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
  entry(energyId('炎'), 8), entry(energyId('超'), 9), entry(energyId('悪'), 4), entry(byName('ゼロの大空洞'), 1),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ふしぎなアメ'), 2),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 13), entry(byName('バトルコロシアム'), 1), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 2),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7),
]};
const oid = c => c?.validationReference?.officialCardId;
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

async function playTurn(seed, setup, oppSetup, turnNumber = 10) {
  const game = build(seed);
  const own = game.players.find(p => p.id === 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  setup(own, game);
  const opp = game.players.find(p => p.id !== 'ai');
  opp.deck.push(...opp.hand, opp.active, ...opp.bench);
  opp.hand = []; opp.bench = [];
  oppSetup(opp, game);
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  let lastAction = null;
  const recording = async input => { lastAction = await proPolicy(input); return lastAction; };
  for (let step = 0; step < 24; step++) {
    const res = await engine.chooseAndDispatch(port, 'ai', recording);
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(lastAction);
    if (lastAction?.type === 'end_turn' || lastAction?.type === 'attack_turn') break;
    while (game.pendingPrizeSelection && game.pendingPrizeSelection.playerId !== 'ai') {
      const ores = await engine.chooseAndDispatch(port, game.pendingPrizeSelection.playerId,
        async input => engine.chooseTacticalCandidate(input));
      if (!ores.ok) break;
    }
    if (game.turnPlayer !== 'ai' && !game.pendingPrizeSelection) break;
    if (game.status !== 'active') break;
  }
  return { game, actions, own: game.players.find(p => p.id === 'ai'), opp: game.players.find(p => p.id !== 'ai') };
}

const ownScene = own => {
  const d = asField(takeFromDeck(own, 'ドラパルトex'));
  d.energyCards = [takeEnergy(own, '炎')]; d.energies = ['炎'];
  own.active = d;
  own.bench = [asField(takeFromDeck(own, 'サマヨール')), asField(takeFromDeck(own, 'ドロンチ')), asField(takeFromDeck(own, 'マシマシラ')), asField(takeFromDeck(own, 'ヨマワル'))];
  own.hand = [takeFromDeck(own, 'ハイパーボール'), takeEnergy(own, '悪')];
  own.prizes = 6;
};

(async () => {
  // Log scene: non-lethal counters on a full-HP two-Prize Active, attack
  // still cannot knock it out. The sacrifice must be held.
  {
    const { own, opp, actions } = await playTurn(10101, ownScene, opp => {
      const pika = asField(takeFromDeck(opp, 'ピカチュウex'));
      pika.energyCards = [takeEnergy(opp, '雷'), takeEnergy(opp, '雷'), takeEnergy(opp, '雷')];
      pika.energies = ['雷', '雷', '雷'];
      opp.active = pika;
      opp.bench = [asField(takeFromDeck(opp, 'ドラメシヤ'))];
      opp.hand = [takeEnergy(opp, '雷'), takeEnergy(opp, '雷')];
      opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
    });
    // With improved search the AI may instead fetch the evolution, place
    // enough counters, and knock the two-Prize Active out with this turn's
    // attack -- a justified trade. What must never happen is the original
    // scene: sacrificing the holder while the target survives.
    const holderHeld = [own.active, ...own.bench].some(c => nameOf(c) === 'サマヨール');
    const targetKnockedOut = ![opp.active, ...opp.bench].some(c => nameOf(c) === 'ピカチュウex');
    assert(holderHeld || targetKnockedOut,
      'early: self-knockout holder is not sacrificed for non-lethal counters');
    if (holderHeld) assert.equal(opp.prizes, 4, 'early: no Prize is given away');
    else {
      assert.equal(own.prizes, 4, 'early: combo knockout takes two Prizes');
      assert.equal(opp.prizes, 3, 'early: only one Prize is given away');
    }
    assert(actions.some(a => a?.type === 'attack_turn'), 'early: AI still attacks');
  }
  // Lethal counters on a two-Prize Bench Pokemon: sacrifice is correct.
  {
    const { game, own, opp, actions } = await playTurn(20202, ownScene, opp => {
      opp.active = asField(takeFromDeck(opp, 'ドラメシヤ'));
      const pika = asField(takeFromDeck(opp, 'ピカチュウex'));
      pika.damage = 160;
      opp.bench = [pika];
      opp.hand = [takeEnergy(opp, '雷')];
      opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
    });
            assert(![opp.active, ...opp.bench].some(c => nameOf(c) === 'ピカチュウex'),
      'lethal: two-Prize target is knocked out by the counters');
    assert(own.prizes <= 4, 'lethal: two Prizes are taken');
  }
  // Counters plus this turn's attack knock out the Active: sacrifice is
  // correct even though the counters alone are not lethal.
  {
    const { own, opp } = await playTurn(40404, ownScene, opp => {
      const pika = asField(takeFromDeck(opp, 'ピカチュウex'));
      pika.damage = 80;
      opp.active = pika;
      opp.bench = [asField(takeFromDeck(opp, 'ドラメシヤ'))];
      opp.hand = [takeEnergy(opp, '雷')];
      opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
    });
    assert(nameOf(opp.active) !== 'ピカチュウex' || opp.active.damage >= 200,
      'combo: counters plus attack knock out the Active');
    assert(own.prizes <= 4, 'combo: two Prizes are taken');
  }

  // Stadium: an opponent's Stadium must not stay up when we hold our own.
  {
    const { game, actions } = await playTurn(51515, (own, game) => {
      ownScene(own);
      own.hand = [takeFromDeck(own, 'ゼロの大空洞')];
    }, (opp, game) => {
      opp.active = asField(takeFromDeck(opp, 'ピカチュウex'));
      opp.bench = [asField(takeFromDeck(opp, 'ドラメシヤ'))];
      opp.hand = [takeEnergy(opp, '雷')];
      opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
      game.stadium = takeFromDeck(opp, 'バトルコロシアム');
      game.stadiumOwner = opp.id;
    });
    assert(actions.some(a => a?.type === 'play_stadium'), 'stadium: own Stadium is played');
    assert.equal(game.stadiumOwner, 'ai', 'stadium: opponent Stadium is replaced');
  }
  // Energy: a ready main attacker does not take a third energy while the
  // reserve line is still short.
  {
    const { own } = await playTurn(61616, own => {
      const d = asField(takeFromDeck(own, 'ドラパルトex'));
      d.energyCards = [takeEnergy(own, '炎'), takeEnergy(own, '超')]; d.energies = ['炎', '超'];
      own.active = d;
      own.bench = [asField(takeFromDeck(own, 'ドロンチ')), asField(takeFromDeck(own, 'スボミー'))];
      own.hand = [takeEnergy(own, '超')];
      own.prizes = 6;
    }, opp => {
      opp.active = asField(takeFromDeck(opp, 'ピカチュウex'));
      opp.bench = [asField(takeFromDeck(opp, 'ドラメシヤ'))];
      opp.hand = [takeEnergy(opp, '雷')];
      opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
    });
    const reserve = own.bench.find(c => nameOf(c) === 'ドロンチ');
    assert((reserve?.energyCards?.length || 0) >= 1,
      'energy: reserve line receives the energy instead of the ready Active');
  }
  console.log('PASS ai self-knockout timing regression scenes');
})().catch(error => { console.error(error); process.exit(1); });
