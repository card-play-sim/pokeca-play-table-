'use strict';
// Regression tests for the 2026-12-21 playtest report: the AI benched a
// search-entry Pokemon (Meowth ex) and brought nothing with its Ability.
// Log scene (turn 10): bench_basic -> play_supporter -> bench_basic ->
// attach_energy -> end_turn, with no Ability use after either benching.
// Entry Abilities are only legal in the action window immediately after
// the Pokemon arrives, so any other preparation first lets the window
// expire. The rule is general (any expiring entry search/draw Ability),
// not card-name based: use it before Supporters, Energy attachments and
// evolutions, which all remain available afterwards.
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
const asField = c => ({ ...c, damage: 0, energyCards: [], energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}

// Log-like board: damaged two-Prize Active with no Energy, a Bench that
// still needs development, a Supporter and an Energy in hand competing
// with the entry Ability for the next action.
function scene(seed, { supporterInDeck = true } = {}) {
  const game = build(seed);
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench, ...(own.prizeCards||[])); own.prizeCards=[];
  own.hand = []; own.bench = [];
  opp.deck.push(...opp.hand, opp.active, ...opp.bench);
  opp.hand = []; opp.bench = [];
  own.active = asField(takeFromDeck(own, 'ニャースex'));
  own.active.damage = 20;
  own.bench = [asField(takeFromDeck(own, 'サマヨール')),
    asField(takeFromDeck(own, 'マシマシラ')),
    asField(takeFromDeck(own, 'ドラメシヤ'))];
  own.hand = [takeFromDeck(own, 'ニャースex'), takeFromDeck(own, 'ヒカリ'),
    takeFromDeck(own, 'サマヨール'), takeEnergy(own, '炎')];
  own.prizes = 6; own.prizeCards = own.deck.splice(-6); if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  if (!supporterInDeck) {
    // No Supporter left to find: the resolved search selection is empty.
    own.discard = own.discard || [];
    own.deck = own.deck.filter(c => {
      if (c.cardType === 'SUPPORTER') { own.discard.push(c); return false; }
      return true;
    });
  }
  opp.active = asField(takeFromDeck(opp, 'ドラメシヤ'));
  opp.bench = [asField(takeFromDeck(opp, 'ヨマワル'))];
  opp.hand = [takeEnergy(opp, '炎')];
  opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
  game.turnNumber = 10;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const meowth = own.hand.find(c => c.name === 'ニャースex');
  const benched = port.dispatch('ai', { type: 'bench_basic', cardId: meowth.id });
  assert(benched.ok, 'bench dispatch failed');
  return { game, port };
}

async function playActions(game, port, policy, steps = 8) {
  const actions = [];
  for (let step = 0; step < steps; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => {
      last = policy(input);
      return last;
    });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.turnPlayer !== 'ai' || game.status !== 'active') break;
  }
  return actions;
}

const proPolicy = input => engine.chooseTeacherProCandidate(input,
  { expired: () => false, onProgress: () => {}, onEvaluate: null });
const standardPolicy = input => engine.chooseTacticalCandidate(input);

(async () => {
  // Pro AI: the expiring entry search is used before the Supporter and
  // the Energy attachment, and a Supporter actually reaches the hand.
  {
    const { game, port } = scene(20261221);
    const before = game.players.find(p => p.id === 'ai').hand.length;
    const actions = await playActions(game, port, proPolicy, 1);
    assert.equal(actions[0]?.type, 'use_ability',
      'entry Ability must precede other preparations, got ' + actions[0]?.type);
    const own = game.players.find(p => p.id === 'ai');
    assert.equal(own.hand.length, before + 1, 'searched Supporter reaches hand');
    assert(own.hand.some(c => c.cardType === 'SUPPORTER'), 'hand holds a Supporter');
  }
  // Standard AI: same ordering.
  {
    const { game, port } = scene(20261222);
    const actions = await playActions(game, port, standardPolicy, 1);
    assert.equal(actions[0]?.type, 'use_ability',
      'standard AI entry Ability first, got ' + actions[0]?.type);
  }
  // Full turn: Ability, then the Supporter is still playable afterwards.
  {
    const { game, port } = scene(20261223);
    const actions = await playActions(game, port, proPolicy);
    const types = actions.map(a => a.type);
    assert.equal(types[0], 'use_ability');
    assert(types.includes('play_supporter'), 'Supporter still used after: ' + types.join(','));
  }
  // Promotion scene from the same log: the Energy-attached middle
  // evolution is Active and its evolution is in hand. Evolve before
  // attaching more Energy or attacking unevolved.
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    const game = build(20261225);
    const own = game.players.find(p => p.id === 'ai');
    const opp = game.players.find(p => p.id !== 'ai');
    own.deck.push(...own.hand, own.active, ...own.bench, ...(own.prizeCards || []));
    own.hand = []; own.bench = []; own.prizeCards = [];
    opp.deck.push(...opp.hand, opp.active, ...opp.bench);
    opp.hand = []; opp.bench = [];
    own.active = asField(takeFromDeck(own, 'ドロンチ'));
    own.active.energyCards = [takeEnergy(own, '超')];
    own.active.energies = ['超'];
    own.bench = [asField(takeFromDeck(own, 'ニャースex')), asField(takeFromDeck(own, 'ヨマワル'))];
    own.hand = [takeFromDeck(own, 'ドラパルトex'), takeEnergy(own, '悪')];
    own.prizes = 6; own.prizeCards = own.deck.splice(-6);
    if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
    opp.active = asField(takeFromDeck(opp, 'ドラメシヤ'));
    opp.bench = [asField(takeFromDeck(opp, 'ヨマワル'))];
    opp.hand = [takeEnergy(opp, '炎')];
    opp.prizes = 4; opp.prizeCards = opp.prizeCards.slice(0, 4);
    game.turnNumber = 6;
    game.turnPlayer = 'ai';
    game.pendingReferenceChoice = null;
    game.pendingPrizeSelection = null;
    const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
    const actions = await playActions(game, port, policy, 1);
    assert.equal(actions[0]?.type, 'evolve',
      label + ' AI evolves Active main line first, got ' + actions[0]?.type);
  }
  console.log('PASS expiring entry Ability first, Active main line evolves before attacking');
})().catch(error => { console.error(error); process.exit(1); });
