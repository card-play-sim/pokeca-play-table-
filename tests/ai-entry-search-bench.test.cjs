'use strict';
// Regression tests for the 2026-12-21 playtest note: a search-entry
// Pokemon (Meowth ex) is not benched casually. It is held in hand unless
// the hand is in trouble (no Supporter, thin hand, no Energy for the
// Active) or it is the decisive play; benching it spends a Bench slot
// and exposes two Prizes. The rule is general (any hand-entry search /
// draw trigger), not card-name based.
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
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2), entry(byName('ニャースex'), 2),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 8), entry(energyId('超'), 9), entry(energyId('悪'), 3),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ヒカリ'), 1), entry(byName('ふしぎなアメ'), 1),
]};
const oid = c => c?.validationReference?.officialCardId;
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
const asField = (c, energies = []) => ({ ...c, damage: 0, energyCards: energies, energies: energies.map(e => e.energyType), enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}

function reset(game) {
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.prizeCards = [];
  }
  opp.active = asField(takeFromDeck(opp, 'ドラパルトex'), [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]);
  opp.bench = [asField(takeFromDeck(opp, 'ドラパルトex'))];
  opp.hand = [takeEnergy(opp, '炎')];
  opp.prizes = 4; opp.prizeCards = opp.deck.splice(-4);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  own.prizes = 6;
  game.turnNumber = 8;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { own, opp };
}

async function playTurn(game, policy, steps = 10) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let step = 0; step < steps; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = policy(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.turnPlayer !== 'ai' || game.status !== 'active') break;
  }
  return actions;
}

const standardPolicy = input => engine.chooseTacticalCandidate(input);

(async () => {
  // Comfortable hand: Supporter and Energy in hand, developed board,
  // Active ready to attack. The search-entry Pokemon stays in hand.
  {
    const game = build(20261231);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ドロンチ'), [takeEnergy(own, '超')]);
    own.bench = [asField(takeFromDeck(own, 'スボミー')),
      asField(takeFromDeck(own, 'ドラメシヤ')),
      asField(takeFromDeck(own, 'ヨマワル'))];
    const meowth = takeFromDeck(own, 'ニャースex');
    own.hand = [meowth, takeFromDeck(own, 'ヒカリ'), takeEnergy(own, '炎'),
      takeFromDeck(own, 'ハイパーボール'), takeFromDeck(own, 'ボスの指令'),
      takeFromDeck(own, 'リーリエの決心')];
    own.prizeCards = own.deck.splice(-6);
    if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
    const actions = await playTurn(game, standardPolicy);
    const benched = actions.filter(a => a?.type === 'bench_basic' && a.cardId === meowth.id);
    assert.equal(benched.length, 0,
      'search-entry Pokemon held while hand is comfortable, actions: ' + actions.map(a => a.type).join(','));
  }
  // Hand in trouble: no Supporter, thin hand. Bench it and use the
  // entry search so a Supporter reaches the hand.
  {
    const game = build(20261232);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ドラメシヤ'));
    own.bench = [asField(takeFromDeck(own, 'ヨマワル'))];
    const meowth = takeFromDeck(own, 'ニャースex');
    own.hand = [meowth, takeEnergy(own, '炎')];
    own.prizeCards = own.deck.splice(-6);
    if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
    const actions = await playTurn(game, standardPolicy);
    const types = actions.map(a => a.type);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === meowth.id),
      'search-entry Pokemon benched when hand is in trouble: ' + types.join(','));
    assert(types.includes('use_ability'), 'entry Ability used: ' + types.join(','));
    assert(own.hand.some(c => c.cardType === 'SUPPORTER') || types.includes('play_supporter'),
      'searched Supporter reached hand or was played');
  }
  console.log('PASS search-entry Pokemon held unless hand is in trouble');
// Promotion after a knockout (same playtest): a developing main line
// with only a weak ready attack must not be fed to a reply knockout
// while a wall can take the hit; a ready attacker that knocks out the
// opposing Active is promoted.
{
  const { choosePublicReplacement } = require('../engine/pokeca_ai_strategy.cjs');
  const mon = (id, species, hp, damage, prizeCount = 1, energy = 0) => ({
    id, species, name: species, kind: 'pokemon', basic: true, hp, damage: 0, prizeCount,
    energyCards: Array.from({ length: energy }, () => ({ kind: 'energy', energyType: '超' })),
    attacks: damage ? [{ damage, cost: [] }] : [],
  });
  const runtime = {
    energyUnits: card => (card.energyCards || []).map(e => [e.energyType]),
    record: () => null,
    previewAIOptions: (state, actor) => ({
      moves: state.players.find(p => p.id === actor).active?.attacks?.length
        ? [{ type: 'attack_turn', attackIndex: 0 }] : [],
    }),
    previewAIAttack: (state, actor) => ({
      damage: state.players.find(p => p.id === actor).active.attacks[0].damage,
      exact: true, prizes: 1,
    }),
  };
  const board = (bench, oppDamage = 150, oppHp = 320) => ({
    turnPlayer: 'ai', turnNumber: 6, attackUsed: true,
    pendingReferenceChoice: { kind: 'PROMOTE', playerId: 'you' },
    players: [
      { id: 'you', prizes: 5, active: null, bench, hand: [], discard: [],
        strategyDeckProfile: { energy: {}, evolutionLines: { developing: 3 } } },
      { id: 'ai', prizes: 4, active: mon('opp', 'opp', oppHp, oppDamage, 2), bench: [], hand: [], discard: [] },
    ],
  });
  const promote = id => ({ type: 'resolve_reference_choice', benchInstanceId: id });
  // Weak ready attack (70) on the developing line, reply knocks it out;
  // the wall survives the reply. Promote the wall.
  {
    const bench = [mon('dev', 'developing', 110, 70, 1, 1), mon('wall', 'wall', 170, 0)];
    const choices = bench.map(c => promote(c.id));
    assert.equal(choosePublicReplacement(board(bench), 'you', choices, runtime), choices[1],
      'wall promoted over developing line with only a weak attack');
  }
  // Ready main attacker knocks out the opposing Active: promote it.
  {
    const bench = [mon('main', 'mainline', 320, 200, 2, 2), mon('wall', 'wall', 170, 0)];
    const choices = bench.map(c => promote(c.id));
    assert.equal(choosePublicReplacement(board(bench, 150, 150), 'you', choices, runtime), choices[0],
      'ready knockout attacker promoted');
  }
  // No ready attack at all: wall over a two-Prize developing line.
  {
    const bench = [mon('dev2', 'developing', 200, 0, 2, 1), mon('wall', 'wall', 90, 0)];
    const choices = bench.map(c => promote(c.id));
    assert.equal(choosePublicReplacement(board(bench), 'you', choices, runtime), choices[1],
      'wall promoted when nothing can attack');
  }
  console.log('PASS promotion: wall over developing line, ready knockout promoted');
}

})().catch(error => { console.error(error); process.exit(1); });
