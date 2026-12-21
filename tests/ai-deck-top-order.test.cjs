const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Deck-top family (playtest 2026-12-21): cards searched out of the deck and
// placed on top, revealed windows reordered, hand cards put on top / sent
// to the bottom / swapped with the top card. The AI must choose and order
// them by board need (general criteria, no card-name branches), and the
// player sheet must show that tap order becomes deck order.
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const byAbility = (name, mechanic, mode) => {
  const r = records.find(x => x.deckName === name &&
    x.abilities?.some(a => a.plan?.mechanic === mechanic && a.plan.mode === mode));
  assert(r, 'record missing ' + name + ' ' + mechanic);
  return r;
};
const byAttack = (name, mechanic) => {
  const r = records.find(x => x.deckName === name &&
    x.attacks?.some(a => a.plan?.mechanic === mechanic));
  assert(r, 'record missing ' + name + ' ' + mechanic);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2),
  entry(byName('ミブリム'), 2), entry(byAttack('テツノブジン', 'DECK_ORDER_SELECT'), 2), entry(byName('ゴチミル'), 2),
  entry(byName('デカグース'), 2), entry(byAbility('モルペコ', 'ABILITY_TOP_CARD_OPERATION', 'peekDiscard'), 2),
  entry(energyId('炎'), 6), entry(energyId('超'), 8), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 2), entry(byName('暗号マニアの解読'), 2),
  entry(byName('推理セット'), 2), entry(byName('ハイダイ'), 2), entry(byName('夜のアカデミー'), 2),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 3),
]};
const oid = c => c.validationReference?.officialCardId;
const takeFromDeck = (side, deckName) => {
  let i = side.deck.findIndex(c => c.name === deckName);
  if (i < 0) { // swap a prized copy back into the deck for the scene
    const j = (side.prizeCards || []).findIndex(c => c.name === deckName);
    assert(j >= 0, 'not in deck ' + deckName);
    [side.prizeCards[j], side.deck[0]] = [side.deck[0], side.prizeCards[j]];
    if (side.prizeSlots) side.prizeSlots = side.prizeCards.map(c => c.id);
    i = 0;
  }
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const g = built.game;
  for (const p of g.players) { p.deck.push(...p.hand, p.active, ...p.bench); p.hand = []; p.bench = []; }
  g.turnNumber = 5;
  g.turnPlayer = 'ai';
  g.pendingReferenceChoice = null;
  g.pendingPrizeSelection = null;
  return g;
}
const sides = g => [g.players.find(x => x.id === 'ai'), g.players.find(x => x.id !== 'ai')];
const namesIn = (side, ids) => Array.from(ids || [], id =>
  [...side.deck, ...side.hand].find(c => c.id === id)?.name);
function actionFor(g, cardName) {
  const [p] = sides(g);
  const card = p.hand.find(c => c.name === cardName);
  assert(card, 'not in hand ' + cardName);
  const a = engine.getLegalActions(g, 'ai').actions.find(x => x.cardId === card.id);
  assert(a, 'no legal action for ' + cardName);
  return a;
}

// 1. Supporter: search two cards onto the top of the deck by need, in
// order, and the executed deck top matches the chosen order.
{
  const g = build(42), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ドラメシヤ'));
  p.bench = [asField(takeFromDeck(p, 'ヨマワル'))];
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeFromDeck(p, '暗号マニアの解読'), takeEnergy(p, '超')];
  const picks = namesIn(p, actionFor(g, '暗号マニアの解読').selections.cards);
  assert.equal(picks[0], 'ドロンチ', 'evolution for the Active goes on top first: ' + picks);
  assert.equal(picks[1], 'ドラパルトex', 'main-line evolution follows the first pick: ' + picks);
  p.deck.reverse();
  assert.deepEqual(namesIn(p, actionFor(g, '暗号マニアの解読').selections.cards), picks,
    'deck order must not change the picks');
  const port = engine.createUIPort({ getGame: () => g, setGame: next => { Object.assign(g, next); } });
  const res = port.dispatch('ai', actionFor(g, '暗号マニアの解読'));
  assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
  assert.deepEqual(Array.from(p.deck.slice(0, 2), c => c.name), picks, 'deck top follows the chosen order');
}

// 2. Item: reorder the revealed top three by need; a window with nothing
// needed is shuffled to the bottom instead of fixing weak draws.
{
  const g = build(43), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ドラメシヤ'));
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeFromDeck(p, '推理セット')];
  p.deck.unshift(takeFromDeck(p, 'なかよしポフィン'), takeEnergy(p, '悪'), takeFromDeck(p, 'ドロンチ'));
  let a = actionFor(g, '推理セット');
  assert.deepEqual(Array.from(a.selections.mode), ['top']);
  assert.equal(namesIn(p, a.selections.cards)[0], 'ドロンチ', 'needed evolution first');
  p.deck.splice(0, 3);
  p.deck.unshift(takeFromDeck(p, 'なかよしポフィン'), takeFromDeck(p, '夜のアカデミー'), takeFromDeck(p, '暗号マニアの解読'));
  a = actionFor(g, '推理セット');
  assert.deepEqual(Array.from(a.selections.mode), ['bottom'], 'weak window goes to the bottom');
  assert.deepEqual(Array.from(a.selections.cards), []);
}

// 3. Supporter: hand cards sent to the bottom are the least needed ones.
{
  const g = build(44), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ドラメシヤ'));
  p.bench = [asField(takeFromDeck(p, 'ヨマワル'))];
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeFromDeck(p, 'ハイダイ'), takeFromDeck(p, 'ドロンチ'),
    takeEnergy(p, '悪'), takeEnergy(p, '悪'), takeFromDeck(p, 'ボスの指令')];
  const picks = namesIn(p, actionFor(g, 'ハイダイ').selections.cards);
  assert(!picks.includes('ドロンチ'), 'needed evolution stays in hand: ' + picks);
  assert.deepEqual(picks, ['基本悪エネルギー', '基本悪エネルギー']);
}

// 4. Ability swap with the top card gives up the least needed hand card;
// peek-and-discard keeps a needed top card and discards an unneeded one.
{
  const g = build(45), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ドラメシヤ'));
  p.bench = [asField(takeFromDeck(p, 'デカグース')), asField(takeFromDeck(p, 'モルペコ'))];
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeFromDeck(p, 'ドラパルトex'), takeEnergy(p, '悪'), takeEnergy(p, '悪')];
  const ability = name => {
    const mon = [p.active, ...p.bench].find(c => c.name === name);
    const a = engine.getLegalActions(g, 'ai').actions.find(x =>
      x.type === 'use_ability' && x.sourceInstanceId === mon.id);
    assert(a, 'no ability action for ' + name);
    return a;
  };
  assert.deepEqual(namesIn(p, ability('デカグース').selections.cards), ['基本悪エネルギー'],
    'swap gives up spare Energy, not the needed evolution');
  p.deck.unshift(takeFromDeck(p, 'ドロンチ'));
  assert.deepEqual(Array.from(ability('モルペコ').selections.cards), [], 'needed top card is kept');
  p.deck.splice(0, 1);
  p.deck.unshift(takeFromDeck(p, 'なかよしポフィン'));
  assert.deepEqual(namesIn(p, ability('モルペコ').selections.cards), ['なかよしポフィン'],
    'unneeded top card is discarded');
}

// 5. Stadium: the hand card put on top is the most needed one.
{
  const g = build(46), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ドラメシヤ'));
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  g.stadium = takeFromDeck(p, '夜のアカデミー');
  g.stadiumOwner = 'ai';
  p.hand = [takeEnergy(p, '悪'), takeFromDeck(p, 'ドロンチ'), takeFromDeck(p, 'なかよしポフィン')];
  const a = engine.getLegalActions(g, 'ai').actions.find(x => x.type === 'use_stadium');
  assert(a, 'stadium action available');
  assert.deepEqual(namesIn(p, a.selections.cards), ['ドロンチ']);
}

// 6. Attacks that reorder a revealed window: own deck most needed first,
// opponent deck least useful first.
{
  const g = build(47), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'テツノブジン'), [takeEnergy(p, '超')]);
  p.bench = [asField(takeFromDeck(p, 'ドラメシヤ'))];
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeEnergy(p, '超')];
  p.deck.unshift(takeFromDeck(p, 'なかよしポフィン'), takeEnergy(p, '悪'),
    takeFromDeck(p, 'ドロンチ'), takeEnergy(p, '超'));
  const a = engine.getLegalActions(g, 'ai').actions.find(x =>
    x.type === 'attack_turn' && x.selections?.cards?.length === 4);
  assert(a, 'window reorder attack available');
  assert.equal(namesIn(p, a.selections.cards)[0], 'ドロンチ');
}
{
  const g = build(48), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ゴチミル'), [takeEnergy(p, '超')]);
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  o.bench = [asField(takeFromDeck(o, 'ヨマワル'))];
  p.hand = [takeEnergy(p, '超')];
  o.deck.unshift(takeFromDeck(o, 'ドロンチ'), takeFromDeck(o, 'なかよしポフィン'),
    takeEnergy(o, '悪'), takeFromDeck(o, 'サマヨール'), takeEnergy(o, '超'));
  const a = engine.getLegalActions(g, 'ai').actions.find(x =>
    x.type === 'attack_turn' && x.selections?.cards?.length === 5);
  assert(a, 'opponent window reorder attack available');
  const picks = namesIn(o, a.selections.cards);
  assert(!['ドロンチ', 'サマヨール'].includes(picks[0]),
    'opponent draws the least useful card first: ' + picks);
  assert(['ドロンチ', 'サマヨール'].includes(picks.at(-1)),
    'opponent needed evolutions are buried last: ' + picks);
}

// 7. Attack that reorders one pick at a time (pending choice): the AI
// picks the most needed card for the top first.
{
  const g = build(49), [p, o] = sides(g);
  p.active = asField(takeFromDeck(p, 'ミブリム'), [takeEnergy(p, '超')]);
  p.bench = [asField(takeFromDeck(p, 'ドラメシヤ'))];
  o.active = asField(takeFromDeck(o, 'ドラメシヤ'));
  p.hand = [takeEnergy(p, '超')];
  p.deck.unshift(takeFromDeck(p, 'なかよしポフィン'), takeEnergy(p, '悪'), takeFromDeck(p, 'ドロンチ'));
  const port = engine.createUIPort({ getGame: () => g, setGame: next => { Object.assign(g, next); } });
  const attack = engine.getLegalActions(g, 'ai').actions.find(x => x.type === 'attack_turn');
  assert(attack, 'reorder attack available');
  assert.deepEqual(Array.from(attack.selections.mode), ['own']);
  assert(port.dispatch('ai', attack).ok, 'attack dispatch');
  for (let step = 0; step < 4 && g.pendingReferenceChoice; step++) {
    const input = engine.getAIPolicyOptions(g, 'ai');
    const choice = engine.chooseTacticalCandidate(input);
    assert(port.dispatch('ai', choice).ok, 'pending pick dispatch');
  }
  assert.equal(p.deck[0].name, 'ドロンチ', 'most needed card ends up on top');
}

// 8. Player sheet explains the order and badges tap positions.
{
  const mobile = fs.readFileSync('ui/mobile.js', 'utf8');
  for (const text of ['山札の上に置くカードを順に選ぶ', '1枚目が一番上', 'orderedSelection',
    '山札の上を順に並べ替える', '山札の下に戻す手札を順に選ぶ', '山札の上に置く手札を選ぶ'])
    assert(mobile.includes(text), 'mobile sheet missing: ' + text);
}

console.log('PASS deck-top search order, window reorder, bottom/swap/peek, stadium, pending order, sheet labels');
