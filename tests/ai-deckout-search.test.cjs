'use strict';
// Scene tests for two judgment holes found by the 2026-12-29
// tournament-deck loss analysis (diag-tournament-losses-20261229.md):
//
//  (1) Deck-out unawareness (745849-ai): leading 3-0 on Prizes, the
//      AI burned its own deck from 46 cards to 0 and lost — at 11
//      cards left it played a deck search twice in one turn. The
//      draw/search scoring priced what an action gains but never
//      what it burns. The fix (deckRiskCost, general form): a thin
//      deck (<=12) stops paying the generic search base when the
//      search fills no gap and enables nothing, and an action that
//      would leave the deck unable to cover the turn draws needed
//      to close the game (Prizes remaining + a two-turn spare) is
//      charged per card of shortfall, after the zero clamp, so a
//      wasteful burn scores below doing nothing.
//  (2) Search target mistake (737930-you T3): a deck search whose
//      cost discarded two key cards fetched a SECOND copy of the
//      final-stage evolution already in hand, while its line had
//      no base on the field at all; the correct fetch was the
//      line's base, and the line then never came online for three
//      turns. The fix (rankSearchPool, general form): an evolution
//      card already held, whose pre-evolution stands neither on
//      the field nor in hand, is priced at -50 (it starts nothing
//      and evolves nothing), and the base of the deck's strongest
//      evolution line earns a line-start bonus when no stage of
//      that line is on the field yet.
//
// Scenes are rebuilt from the recorded boards, with the two
// tournament decks of the diagnosis (Dragapult ex / Dusknoir and
// Raging Bolt ex / Talonflame ex).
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
const byId = id => {
  const r = records.find(x => String(x.officialCardId) === String(id) &&
    x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing official id ' + id);
  return r;
};
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
// The two tournament decks of the diagnosis (60 cards each).
const dragaCards = [
  entry(byId(47142), 3), entry(byId(49972), 4), entry(byId(49971), 4), entry(byId(46047), 1),
  entry(byId(46046), 2), entry(byId(46045), 2), entry(byId(45849), 1), entry(byId(49956), 1),
  entry(byId(50004), 1), entry(byId(50081), 1), entry(byId(48467), 4), entry(byId(49573), 4),
  entry(byId(49976), 3), entry(byId(48468), 3), entry(byId(48440), 3), entry(byId(50205), 1),
  entry(byId(45640), 1), entry(byId(49586), 4), entry(byId(49585), 3), entry(byId(47148), 2),
  entry(byId(48521), 1), entry(byId(50074), 1), entry(byId(47796), 1), entry(byId(48711), 1),
  entry(byId(50749), 3), entry(byId(50746), 3), entry(byId(50751), 2),
];
const raikouCards = [
  entry(byId(45532), 2), entry(byId(45856), 3), entry(byId(48466), 4), entry(byId(45556), 1),
  entry(byId(47235), 1), entry(byId(46324), 2), entry(byId(46058), 1), entry(byId(49694), 3),
  entry(byId(50537), 2), entry(byId(45679), 1), entry(byId(46372), 1), entry(byId(49976), 4),
  entry(byId(42242), 3), entry(byId(48440), 2), entry(byId(47870), 1), entry(byId(49975), 1),
  entry(byId(46171), 4), entry(byId(41090), 1), entry(byId(41096), 3), entry(byId(46650), 3),
  entry(byId(46183), 2), entry(byId(49982), 1), entry(byId(42947), 2), entry(byId(42949), 3),
  entry(byId(49463), 2), entry(byId(42944), 7),
];
const dragaDeck = id => ({ id, name: 'tournament-dragapult', cards: dragaCards });
const raikouDeck = id => ({ id, name: 'tournament-raikou', cards: raikouCards });

const take = (side, deckName) => {
  const i = side.deck.findIndex(c => c.name === deckName);
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: energyCards.map(e => e.energyType), enteredTurn: 0 });
const hurt = (c, damage) => { c.damage = damage; return c; };

function buildGame(ownDef, oppDef, setup, { turnNumber = 3, ownPrizes = 6, oppPrizes = 6, ownDeckSize = null } = {}) {
  let n = 424243;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [ownDef, oppDef] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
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
  if (ownDeckSize !== null) own.deck.splice(0, own.deck.length - ownDeckSize);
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
const rankOf = (input, action) => {
  const g = input.observation;
  const own = g.players.find(p => p.id === g.turnPlayer);
  const opp = g.players.find(p => p.id !== g.turnPlayer);
  const strat = strategy.strategyFor(g, own, opp, runtime, null);
  return strategy.preparationRank(g, own, opp, action, strat, runtime);
};
const actionFor = (input, hand, type, name) =>
  input.legalActions.find(a => a.type === type && hand.some(c => c.id === a.cardId && c.name === name));

// (A) 737930 T3: Dragapult deck, Hyper Ball in hand, the final
// stage already in hand, NO stage of the main line on the field.
function boardA(own, opp, takeE) {
  own.active = asField(take(own, 'サマヨール'), [takeE(own, '炎')]);
  own.active.enteredTurn = 1;
  own.active.evolvedTurn = 3; // it evolved this very turn, as recorded
  own.bench = [asField(take(own, 'マシマシラ'))];
  own.hand = [take(own, 'ハイパーボール'), take(own, 'ボスの指令'), take(own, 'アカマツ'),
    take(own, '夜のタンカ'), takeE(own, '超'), take(own, 'ドラパルトex')];
  opp.active = asField(take(opp, 'ラティアスex'));
  opp.bench = [asField(take(opp, 'メガガルーラex')),
    asField(take(opp, 'タケルライコex'), [takeE(opp, '雷')])];
  opp.hand = [];
  return {};
}

// (B1) Developed Dragapult board, a plain deck search in hand and
// nothing left to fill: the search keeps its generic value while
// the deck is healthy, and loses it once the deck is thin.
function boardB1(own, opp, takeE) {
  own.active = asField(take(own, 'ドラパルトex'), [takeE(own, '炎'), takeE(own, '超')]);
  own.bench = [asField(take(own, 'ドラパルトex')), asField(take(own, 'マシマシラ')),
    asField(take(own, 'キチキギスex')), asField(take(own, 'スボミー'))];
  own.hand = [take(own, 'ポケパッド')];
  opp.active = asField(take(opp, 'ラティアスex'));
  opp.bench = [asField(take(opp, 'タケルライコex'))];
  opp.hand = [];
  return {};
}

// (B2) The endgame of 745849-ai: 3 Prizes still needed, 3 cards
// left in the deck, a search Supporter in hand, and an attack
// already payable. Burning the deck here must score below passing.
function boardB2(own, opp, takeE) {
  own.active = asField(take(own, 'タケルライコex'),
    [takeE(own, '雷'), takeE(own, '雷'), takeE(own, '闘')]);
  own.bench = [asField(take(own, 'ラティアスex')), asField(take(own, 'ニャースex'))];
  own.hand = [take(own, 'シアノ'), takeE(own, '草')];
  opp.active = hurt(asField(take(opp, 'スボミー')), 20);
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  opp.hand = [];
  return {};
}

// (B4) Preservation: a thin deck (10) but the search fills a real
// gap — the evolution of the Active is still in the deck. The
// concrete payoff must keep its value.
function boardB4(own, opp, takeE) {
  own.active = asField(take(own, 'ドラメシヤ'));
  own.bench = [asField(take(own, 'マシマシラ'))];
  own.hand = [take(own, 'ポケパッド')];
  opp.active = asField(take(opp, 'ラティアスex'));
  opp.bench = [];
  opp.hand = [];
  return {};
}

(async () => {
  if (run('A1')) {
    const { game, own } = buildGame(dragaDeck('ai'), raikouDeck('opp'), boardA, { turnNumber: 3 });
    const handBefore = own.hand.map(c => c.name);
    let played = false;
    const actions = await playScene(game, async input => {
      const ub = input.legalActions.find(a => a.type === 'play_item' &&
        own.hand.some(c => c.id === a.cardId && c.name === 'ハイパーボール'));
      if (ub && !played) { played = true; return ub; }
      return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
    });
    assert(played, 'A1: Hyper Ball was among the legal actions and got played');
    const gained = own.hand.map(c => c.name).filter(n => !handBefore.includes(n));
    assert(gained.includes('ドラメシヤ'),
      'A1: the search must start the absent main line (fetch ドラメシヤ), gained: ' + gained.join(','));
    assert(!gained.includes('ヨノワール') && !gained.includes('ドラパルトex'),
      'A1: the search must not fetch the side evolution or the held duplicate, gained: ' + gained.join(','));
    console.log('PASS (A1) search starts the absent main line');
  }

  if (run('A2')) {
    const { own, opp } = buildGame(dragaDeck('ai'), raikouDeck('opp'), boardA, { turnNumber: 3 });
    const profile = own.strategyDeckProfile;
    assert(profile, 'A2: deck profile present');
    const held = own.hand.filter(c => !['ハイパーボール', 'ボスの指令', 'アカマツ'].includes(c.name));
    const pool = own.deck.filter(c => c.kind === 'pokemon');
    const record = c => runtime.referenceRecord?.(c.validationReference?.officialCardId) || runtime.record?.(c);
    const choose = strategy.rankSearchPool(pool, [own.active, ...own.bench], held, profile,
      { record, energyUnits: runtime.energyUnits, space: true, turn: 3, bench: false, stadium: false,
        foes: [opp.active, ...opp.bench] });
    const scores = {};
    for (const c of pool) if (!(c.name in scores)) scores[c.name] = choose([c], []).value;
    assert(scores['ドラメシヤ'] > scores['ヨノワール'],
      'A2: the main line base must outrank completing the side line (' +
      scores['ドラメシヤ'] + ' vs ' + scores['ヨノワール'] + ')');
    assert.equal(scores['ドラパルトex'], -50,
      'A2: the held evolution with no base anywhere is priced as unusable, got ' + scores['ドラパルトex']);
    console.log('PASS (A2) fetch ranking: line start first, unusable duplicate last');
  }

  if (run('B1')) {
    const fat = buildGame(dragaDeck('ai'), raikouDeck('opp'), boardB1, { turnNumber: 8, ownDeckSize: 30 });
    const fatInput = await captureInput(fat.game);
    const fatAction = actionFor(fatInput, fat.own.hand, 'play_item', 'ポケパッド');
    assert(fatAction, 'B1: Poke Pad play is legal at deck 30');
    const fatRank = rankOf(fatInput, fatAction);
    assert(fatRank > 0, 'B1: a plain search keeps its generic value at deck 30, got ' + fatRank);
    const thin = buildGame(dragaDeck('ai'), raikouDeck('opp'), boardB1, { turnNumber: 8, ownDeckSize: 12 });
    const thinInput = await captureInput(thin.game);
    const thinAction = actionFor(thinInput, thin.own.hand, 'play_item', 'ポケパッド');
    assert(thinAction, 'B1: Poke Pad play is legal at deck 12');
    const thinRank = rankOf(thinInput, thinAction);
    assert(thinRank <= 0 && thinRank < fatRank,
      'B1: at deck 12 the same purposeless search loses its generic value (' + fatRank + ' -> ' + thinRank + ')');
    console.log('PASS (B1) thin deck: purposeless search value is withdrawn');
  }

  if (run('B2')) {
    const { game, own, opp } = buildGame(raikouDeck('ai'), dragaDeck('opp'), boardB2,
      { turnNumber: 19, ownPrizes: 3, ownDeckSize: 3 });
    const hand = own.hand;
    const input = await captureInput(game);
    const cyrano = actionFor(input, hand, 'play_supporter', 'シアノ');
    assert(cyrano, 'B2: the search Supporter is among the legal actions');
    const rank = rankOf(input, cyrano);
    assert(rank < 0, 'B2: burning the last cards with 3 Prizes to go scores below passing, got ' + rank);
    const isCyrano = c => c?.type === 'play_supporter' && hand.some(x => x.id === c.cardId && x.name === 'シアノ');
    assert(!isCyrano(engine.chooseStrategicCandidate(input)), 'B2: strategic candidate must not burn the deck');
    assert(!isCyrano(engine.chooseStandardCandidate(input)), 'B2: standard candidate must not burn the deck');
    console.log('PASS (B2) endgame: deck-burning search is refused');
  }

  if (run('B4')) {
    const { game, own } = buildGame(dragaDeck('ai'), raikouDeck('opp'), boardB4,
      { turnNumber: 3, ownDeckSize: 10 });
    const input = await captureInput(game);
    const pad = actionFor(input, own.hand, 'play_item', 'ポケパッド');
    assert(pad, 'B4: Poke Pad play is legal');
    const rank = rankOf(input, pad);
    assert(rank > 0, 'B4: a gap-filling search keeps its value on a thin deck, got ' + rank);
    console.log('PASS (B4) thin deck: gap-filling search keeps its value');
  }
  console.log('PASS deckout/search scenes');
})().catch(e => { console.error(e); process.exitCode = 1; });
