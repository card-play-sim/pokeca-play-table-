'use strict';
// Regression tests for the 2026-12-29 evening playtest (match
// my8lt3le): the AI's Lucario line never attacked. Two general
// defects, no card-name branches:
//  (A) Post-knockout promotion: two developing candidates of the same
//      line were both scored as walls, and the wall formula charges
//      a flat penalty per attached Energy — so the individual that
//      carried the line's Energy progress (one Energy short of its
//      evolved attack) lost to its untouched copy (two short), and
//      the promotion reset the line's progress. A candidate that is
//      its line's most advanced individual, within two turns of
//      attacking on a line whose stages can still arrive, is scored
//      with a progress credit instead of the invested penalties.
//  (B) Search cost: the default completion picks discard cards by
//      discardResourceCost, whose Energy price knew nothing of the
//      route plan — the last Steel Energy, the exact part that
//      would have completed the main route, was priced as a plain
//      scarce Energy and burned as a Hyper Ball cost, after which
//      the route could never attack. The price now includes an
//      opportunity term: when the Energy's type is part of the
//      plan's typed shortage and this turn's hand attachment would
//      shorten that individual's turns-to-attack, the delay is
//      priced from the route's attack value (uncompressed in item
//      scoring). Replaceable parts (another copy in hand) and
//      unrelated types earn nothing; with the hand attachment spent
//      the term drops to a quarter so the search is not blocked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const strategy = require('../engine/pokeca_ai_strategy.cjs');
const { choosePublicReplacement, discardResourceCost, discardOpportunityCost, strategicRoutePlan } = strategy;

// ------------------------------------------------------------------
// (A) Promotion, unit level.
const monA = (id, species, hp, prizeCount, energyTypes, attacks, evolvesFrom = null) => ({
  id, species, name: species, kind: 'pokemon', basic: !evolvesFrom, evolvesFrom,
  hp, damage: 0, prizeCount,
  energyCards: energyTypes.map(t => ({ kind: 'energy', energyType: t })),
  attacks,
});
const profileA = {
  energy: { '鋼': 8, '炎': 8 },
  evolutionLines: { 'ベビーM': 2, 'ミドルN': 2 },
  pokemonCopies: { 'エースM': 2, 'エースN': 2 },
  attackRoutes: [
    { name: 'エースM', from: 'ベビーM', attacks: [{ damage: 120, cost: ['鋼', '鋼'] }] },
    { name: 'エースN', from: 'ミドルN', attacks: [{ damage: 150, cost: ['炎', '炎', '炎', '炎'] }] },
  ],
};
const runtimeA = {
  energyUnits: card => (card.energyCards || []).map(e => [e.energyType]),
  record: () => null,
  previewAIOptions: (state, actor) => {
    const active = state.players.find(p => p.id === actor).active;
    const payable = (active?.attacks || []).some(a => (a.cost || []).length <= (active.energyCards || []).length);
    return { moves: payable ? [{ type: 'attack_turn', attackIndex: 0 }] : [] };
  },
  previewAIAttack: (state, actor) => {
    const active = state.players.find(p => p.id === actor).active;
    const atk = (active?.attacks || []).find(a => (a.cost || []).length <= (active.energyCards || []).length);
    return { damage: atk ? atk.damage : 0, exact: actor !== 'ai', prizes: active?.prizeCount ?? 1 };
  },
};
function boardA(deckCount) {
  const bench = [
    monA('invested', 'ベビーM', 70, 1, ['鋼'], [{ damage: 30, cost: ['鋼'] }]),
    monA('plain', 'ベビーM', 70, 1, [], [{ damage: 30, cost: ['鋼'] }]),
    monA('other', 'ミドルN', 90, 1, ['炎'], [{ damage: 40, cost: ['炎'] }], 'ベビーN'),
  ];
  return {
    board: {
      turnPlayer: 'opp', turnNumber: 7, attackUsed: true,
      pendingReferenceChoice: { kind: 'PROMOTE', playerId: 'ai' },
      players: [
        { id: 'ai', prizes: 6, deckCount, active: null, bench, hand: [], discard: [], strategyDeckProfile: profileA },
        { id: 'opp', prizes: 6, deckCount: 30, active: monA('oppA', '相手', 320, 2, ['鋼'], [{ damage: 200, cost: ['鋼'] }]), bench: [], hand: [], discard: [] },
      ],
    },
    choices: bench.map(c => ({ type: 'resolve_reference_choice', benchInstanceId: c.id })),
  };
}
{
  const { board, choices } = boardA(30);
  const picked = choosePublicReplacement(board, 'ai', choices, runtimeA);
  assert.equal(picked?.benchInstanceId, 'invested',
    'A: the individual carrying the line progress (1 short) is promoted over its untouched copy (2 short), got ' + picked?.benchInstanceId);
  console.log('PASS A promotion: line-progress individual promoted over untouched copy');
}
{
  // A2 control: the line can no longer be completed (empty deck), so
  // the invested individual keeps the wall treatment and the
  // untouched copy goes first.
  const { board, choices } = boardA(0);
  const picked = choosePublicReplacement(board, 'ai', choices, runtimeA);
  assert.equal(picked?.benchInstanceId, 'plain',
    'A2: blocked line keeps wall scoring, got ' + picked?.benchInstanceId);
  console.log('PASS A2 promotion: blocked line keeps wall treatment');
}
{
  // A1 control (#546 regression): a completed attacker that can
  // attack this turn still wins the promotion outright, ahead of a
  // two-Prize support wall and developing basics.
  const mon = (id, species, hp, damage, prizeCount, energy, costLen) => ({
    id, species, name: species, kind: 'pokemon', basic: true, hp, damage: 0, prizeCount,
    energyCards: Array.from({ length: energy }, () => ({ kind: 'energy', energyType: '鋼' })),
    attacks: damage ? [{ damage, cost: Array.from({ length: costLen }, () => '鋼') }] : [],
  });
  const runtime = {
    energyUnits: card => (card.energyCards || []).map(e => [e.energyType]),
    record: () => null,
    previewAIOptions: (state, actor) => {
      const active = state.players.find(p => p.id === actor).active;
      const payable = (active?.attacks || []).some(a => (a.cost || []).length <= (active.energyCards || []).length);
      return { moves: payable ? [{ type: 'attack_turn', attackIndex: 0 }] : [] };
    },
    previewAIAttack: (state, actor) => {
      const active = state.players.find(p => p.id === actor).active;
      const atk = active.attacks.find(a => (a.cost || []).length <= (active.energyCards || []).length);
      return { damage: atk ? atk.damage : 0, exact: false, prizes: active.prizeCount };
    },
  };
  const bench = [
    mon('support', 'support', 210, 90, 2, 0, 3),
    mon('main', 'mainMega', 340, 240, 3, 2, 2),
    mon('basic1', 'basic1', 70, 10, 1, 0, 1),
    mon('basic2', 'basic2', 70, 10, 1, 0, 1),
  ];
  bench[3].damage = 40;
  const board = {
    turnPlayer: 'opp', turnNumber: 7, attackUsed: true,
    pendingReferenceChoice: { kind: 'PROMOTE', playerId: 'ai' },
    players: [
      { id: 'ai', prizes: 6, active: null, bench, hand: [], discard: [],
        strategyDeckProfile: { energy: { '鋼': 12 }, evolutionLines: { basic1: 2 } } },
      { id: 'opp', prizes: 6, active: mon('oppA', 'opp', 320, 200, 2, 1, 1), bench: [], hand: [], discard: [] },
    ],
  };
  const choices = bench.map(c => ({ type: 'resolve_reference_choice', benchInstanceId: c.id }));
  const picked = choosePublicReplacement(board, 'ai', choices, runtime);
  assert.equal(picked?.benchInstanceId, 'main',
    'A1: completed ready attacker still promoted first (#546), got ' + picked?.benchInstanceId);
  console.log('PASS A1 promotion: completed attacker regression (#546)');
}

// ------------------------------------------------------------------
// (C) Promotion, unit level: the second night match's T15 shape
// (analysis-match-20261229-pm2, reading 1). A completed attacker at
// 70 HP remaining (250 damage on a 320 HP body), its 180 attack
// fully paid, loses the post-knockout promotion when the preview
// enumerates no attack move for it at all — a bench-target splash
// attack returns no preview move, so the candidate read as "cannot
// attack" and was wall-scored below a basic that genuinely could
// not attack. The printed-potential floor now also covers the
// no-move case for a candidate holding a payable damage attack.
{
  const runtimeC = {
    energyUnits: card => (card.energyCards || []).map(e => [e.energyType]),
    record: () => null,
    // The splash attack's enumeration gap: no moves for anyone.
    previewAIOptions: () => ({ moves: [] }),
    previewAIAttack: () => ({ damage: 0, exact: false, prizes: 1 }),
  };
  const profileC = {
    energy: { '悪': 10, '水': 6 },
    evolutionLines: { 'ベビーX': 2, 'ベビーW': 2 },
    pokemonCopies: { 'エースX': 2 },
    attackRoutes: [
      { name: 'エースX', from: 'ベビーX', attacks: [{ damage: 180, cost: ['悪', '悪'] }] },
    ],
  };
  const main = monA('mainC', 'エースX', 320, 2, ['悪', '悪', '悪'], [{ damage: 180, cost: ['悪', '悪'] }], 'ベビーX');
  main.damage = 250;
  const wall = monA('wallC', 'ベビーW', 60, 1, [], [{ damage: 20, cost: ['水'] }]);
  const board = {
    turnPlayer: 'opp', turnNumber: 15, attackUsed: true,
    pendingReferenceChoice: { kind: 'PROMOTE', playerId: 'ai' },
    players: [
      { id: 'ai', prizes: 3, deckCount: 20, active: null, bench: [main, wall], hand: [], discard: [], strategyDeckProfile: profileC },
      { id: 'opp', prizes: 2, deckCount: 20, active: monA('oppC', '相手', 120, 1, ['草', '草'], [{ damage: 170, cost: ['草', '無'] }]), bench: [], hand: [], discard: [] },
    ],
  };
  const choices = [main, wall].map(c => ({ type: 'resolve_reference_choice', benchInstanceId: c.id }));
  const picked = choosePublicReplacement(board, 'ai', choices, runtimeC);
  assert.equal(picked?.benchInstanceId, 'mainC',
    'C unit: completed attacker promoted even when the preview enumerates no move for its splash attack, got ' + picked?.benchInstanceId);
  console.log('PASS C unit promotion: payable attacker not buried by an empty preview');
}

// ------------------------------------------------------------------
// (B) Discard opportunity, unit level.
{
  const record = c => c._rec || null;
  const runtime = { energyUnits: c => (c.energyCards || []).map(e => [e.energyType]), record };
  const mon = (id, name, o = {}) => ({
    id, name, species: name, kind: 'pokemon', hp: o.hp ?? 100, damage: 0,
    prizeCount: o.prizes ?? 1, basic: o.basic ?? true, evolvesFrom: o.from || null,
    enteredTurn: 1, energyCards: o.energy || [], attacks: o.attacks || [],
    _rec: { facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: 0 }, abilities: [], attacks: o.attacks || [] },
  });
  const energyCard = (id, type) => ({ id, name: '基本' + type + 'エネルギー', kind: 'energy', energyType: type });
  const profile = {
    energy: { '鋼': 8, '炎': 8 },
    evolutionLines: { 'ベビーM': 2, 'ベビーS': 2 },
    attackRoutes: [
      { name: 'エースM', from: 'ベビーM', attacks: [{ damage: 240, cost: ['鋼', '鋼'] }] },
      { name: 'エースS', from: 'ベビーS', attacks: [{ damage: 80, cost: ['炎'] }] },
    ],
    pokemonCopies: { 'エースM': 2, 'エースS': 2 },
  };
  const build = ({ attached = false, handEnergy = ['steel'], extraSteel = false } = {}) => {
    const item = { id: 'item', name: 'サーチグッズ', kind: 'trainer',
      _rec: { mainPlan: { commands: ['SEARCH_DECK', 'DISCARD', 'ADD_TO_HAND'], mechanic: 'SEARCH_ITEM', category: 'item', text: '' } } };
    const steel = energyCard('steel', '鋼');
    const steel2 = energyCard('steel2', '鋼');
    const fire = energyCard('fire', '炎');
    const evoS = mon('evoS', 'エースS', { from: 'ベビーS', basic: false, hp: 120, attacks: [{ damage: 80, cost: ['炎'] }] });
    const supY = { id: 'supY', name: 'サポートY', kind: 'trainer', cardType: 'SUPPORTER',
      _rec: { mainPlan: { commands: ['DRAW'], mechanic: 'DRAW_SUPPORTER', category: 'supporter', text: '' } } };
    const hand = [item, evoS, supY];
    if (handEnergy.includes('steel')) hand.push(steel);
    if (extraSteel) hand.push(steel2);
    if (handEnergy.includes('fire')) hand.push(fire);
    const own = {
      id: 'ai', prizes: 6, deckCount: 40, discard: [], turnLimits: {},
      normalEnergyAttached: attached,
      active: mon('activeM', 'ベビーM', { hp: 70, attacks: [{ damage: 10, cost: ['無'] }] }),
      bench: [mon('sideS', 'ベビーS', { hp: 60, attacks: [{ damage: 20, cost: ['炎'] }] })],
      hand, strategyDeckProfile: profile,
    };
    const plan = strategicRoutePlan(own, profile, runtime, null);
    return { own, item, steel, steel2, fire, plan };
  };
  {
    const { own, item, steel, plan } = build({});
    assert.equal(plan.primary?.destination, 'エースM', 'B unit: route plan primary is the main line');
    // Attaching the Steel shortens the primary's turns-to-attack
    // 2 -> 1: opportunity = 240 * 1 / (2 + 1) = 80.
    assert.equal(discardOpportunityCost(own, steel, plan, runtime), 80,
      'B unit: completing part priced from the route attack value');
    assert.equal(discardResourceCost(own, steel, item, runtime, plan), 155,
      'B unit: scarcity 75 + opportunity 80');
    // Callers that cannot pass a plan (the runtime completion sort)
    // derive the same price from the deck profile.
    assert.equal(discardResourceCost(own, steel, item, runtime), 155,
      'B unit: price holds without an explicit plan argument');
    console.log('PASS B unit: completing-part opportunity in the discard price');
  }
  {
    // B1 unit control: an unrelated type earns nothing, and a second
    // copy in hand makes the part replaceable.
    const { own, steel, fire, plan } = build({ handEnergy: ['steel', 'fire'] });
    assert.equal(discardOpportunityCost(own, fire, plan, runtime), 0,
      'B1 unit: unrelated Energy type has no opportunity');
    const two = build({ extraSteel: true });
    assert.equal(discardOpportunityCost(two.own, two.steel, two.plan, runtime), 0,
      'B1 unit: replaceable part (second copy in hand) has no opportunity');
    console.log('PASS B1 unit: unrelated type / replaceable part earn no opportunity');
  }
  {
    // B2 unit control: with the hand attachment already spent, the
    // opportunity drops to a quarter instead of blocking the search.
    const { own, item, steel, plan } = build({ attached: true });
    assert.equal(discardOpportunityCost(own, steel, plan, runtime), 20,
      'B2 unit: opportunity quartered once the hand attachment is spent');
    assert.equal(discardResourceCost(own, steel, item, runtime, plan), 70,
      'B2 unit: scarcity 50 + quartered opportunity 20');
    console.log('PASS B2 unit: spent attachment quarters the opportunity');
  }
}

// ------------------------------------------------------------------
// (B) Real-cards replica of the evening match's T7: the Active Riolu
// was promoted last turn with no Energy; the benched Riolu carries
// the line's only Steel. Hand: Hyper Ball x2, the last Steel Energy,
// one Fighting Energy; Mega Lucario Z ex waits in the deck. The
// search must not be paid with the Steel Energy.
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byId = id => {
  const r = records.find(x => String(x.officialCardId) === String(id) &&
    x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + id);
  return r;
};
const entry = (id, count) => { const r = byId(id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId }; };
const aiDeck = { id: 'ai', name: 'lucario', cards: [
  entry(47761, 4), entry(50912, 3), entry(45263, 4), entry(50142, 3), entry(45913, 2),
  entry(50843, 4), entry(50853, 2), entry(50855, 4), entry(45209, 4), entry(47880, 3),
  entry(50323, 3), entry(49466, 14), entry(49464, 10),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(47142, 3), entry(49972, 4), entry(49971, 4), entry(46047, 1),
  entry(46046, 2), entry(46045, 2), entry(45849, 1), entry(49956, 1),
  entry(50004, 1), entry(50081, 1), entry(48467, 4), entry(49573, 4),
  entry(49976, 3), entry(48468, 3), entry(48440, 3), entry(50205, 1),
  entry(45640, 1), entry(49586, 4), entry(49585, 3), entry(47148, 2),
  entry(48521, 1), entry(50074, 1), entry(47796, 1), entry(48711, 1),
  entry(50749, 3), entry(50746, 3), entry(50751, 2),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, idWanted) => {
  const i = side.deck.findIndex(c => String(oid(c)) === String(idWanted));
  assert(i >= 0, 'not in deck ' + idWanted);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = [], extra = {}) => ({ ...c, damage: 0, energyCards, energies: energyCards.map(e => e.energyType), enteredTurn: 0, ...extra });

function buildScene() {
  let n = 777;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 400));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, ...(side.active ? [side.active] : []), ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = []; side.discard = [];
  }
  const TURN = 7;
  own.active = asField(take(own, 47761), [], { enteredTurn: TURN - 1 });
  own.bench = [asField(take(own, 47761), [takeEnergy(own, '鋼')], { enteredTurn: TURN - 2 })];
  const ball1 = take(own, 50843), ball2 = take(own, 50843);
  const steel = takeEnergy(own, '鋼'), fighting = takeEnergy(own, '闘');
  own.hand = [ball1, ball2, steel, fighting];
  opp.active = asField(take(opp, 47142), [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]);
  opp.bench = [];
  own.prizes = 6; own.prizeCards = own.deck.splice(-6);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = TURN;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp, ball1, ball2, steel, fighting };
}
async function decideOnce(game, policy) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let chosen = null;
  const res = await engine.chooseAndDispatch(port, 'ai', async input => { chosen = await policy(input); return chosen; });
  assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 300));
  return chosen;
}
const discardIds = chosen => (chosen?.selections?.discard || []).concat(chosen?.selections?.discardCost || []);
const standardPolicy = async input => engine.chooseTacticalCandidate(input);
const proPolicy = async input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {}, onEvaluate: null });

(async () => {
  for (const [label, policy] of [['standard', standardPolicy], ['pro', proPolicy]]) {
    const { game, steel } = buildScene();
    const chosen = await decideOnce(game, policy);
    assert.equal(chosen?.type, 'play_item', label + ' B: the search is played, got ' + chosen?.type);
    assert(!discardIds(chosen).includes(steel.id),
      label + ' B: the completing Steel Energy is not paid as the search cost');
    console.log('PASS B ' + label + ': search cost keeps the completing Steel Energy');
  }
  {
    // B1 control: a second Steel Energy in hand makes the part
    // replaceable — the search may pay a Steel again.
    const s = buildScene();
    const extraSteel = takeEnergy(s.own, '鋼');
    s.own.hand = [s.ball1, s.ball2, s.steel, extraSteel];
    const chosen = await decideOnce(s.game, standardPolicy);
    assert.equal(chosen?.type, 'play_item', 'B1: the search is played, got ' + chosen?.type);
    assert(discardIds(chosen).includes(s.steel.id) || discardIds(chosen).includes(extraSteel.id),
      'B1: a replaceable Steel Energy may be paid as the search cost');
    console.log('PASS B1: replaceable Steel Energy may still be discarded');
  }
  {
    // B2 control: the hand attachment is already spent — the search
    // still proceeds (the quartered opportunity does not block it).
    const s = buildScene();
    s.own.normalEnergyAttached = true;
    const chosen = await decideOnce(s.game, standardPolicy);
    assert.equal(chosen?.type, 'play_item', 'B2: the search still proceeds, got ' + chosen?.type);
    console.log('PASS B2: search proceeds when the hand attachment is spent');
  }
  console.log('PASS lucario no-attack fixes (promotion progress + completing-part price)');
})().catch(e => { console.error(e); process.exitCode = 1; });

// ------------------------------------------------------------------
// (C) Real-cards replica of the second night match's T15
// (analysis-match-20261229-pm2, reading 1): the AI's stack B was
// knocked out on T14 and it must promote. On the Bench sits stack A,
// a completed Grimmsnarl ex with 250 damage taken and its 180
// splash attack fully paid, next to bench-mates that cannot attack
// at all. The splash attack returns no preview move, so before the
// fix the completed attacker was wall-scored and the non-attacker
// went in (and the AI never attacked that turn). The completed
// attacker must be promoted.
const byNameC = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const energyEntryC = (type, count) => {
  const r = records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
  assert(r, 'energy record missing ' + type);
  return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId };
};
const entryC = (r, count) => entry(r.officialCardId, count);
const grimDeck = { id: 'ai', name: 'grimmsnarl', cards: [
  entry(47257, 4), entry(47258, 2), entry(47259, 2),
  entry(45722, 2), entry(45724, 2), entry(45746, 2),
  energyEntryC('悪', 16), energyEntryC('水', 8),
  entryC(byNameC('ハイパーボール'), 4), entryC(byNameC('リーリエの決心'), 4),
  entryC(byNameC('ボスの指令'), 2), entryC(byNameC('なかよしポフィン'), 4),
  entryC(byNameC('ふしぎなアメ'), 4), energyEntryC('悪', 4),
]};
const dudDeck = { id: 'opp', name: 'dudunsparce', cards: [
  entry(47805, 4),
  energyEntryC('草', 16), energyEntryC('超', 8),
  entryC(byNameC('ハイパーボール'), 4), entryC(byNameC('リーリエの決心'), 4),
  entryC(byNameC('ボスの指令'), 2), entryC(byNameC('なかよしポフィン'), 4),
  entryC(byNameC('ふしぎなアメ'), 4), entryC(byNameC('ピカチュウex'), 4),
  energyEntryC('雷', 10),
]};
function buildSceneC(withMashimashira) {
  let n = 777;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [grimDeck, dudDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 400));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, ...(side.active ? [side.active] : []), ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = []; side.discard = [];
  }
  const stackA = asField(take(own, 47259), [takeEnergy(own, '悪'), takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 7 });
  stackA.damage = 250;
  const snorunt = asField(take(own, 45722), [], { enteredTurn: 9 });
  own.bench = [stackA, snorunt];
  if (withMashimashira) own.bench.push(asField(take(own, 45746), [], { enteredTurn: 3 }));
  own.hand = [];
  opp.active = asField(take(opp, 47805), [takeEnergy(opp, '草'), takeEnergy(opp, '草')], { enteredTurn: 14 });
  opp.bench = [asField(take(opp, 47805), [], { enteredTurn: 12 }), asField(take(opp, 47805), [], { enteredTurn: 13 })];
  own.prizes = 3; own.prizeCards = own.deck.splice(-3);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = 2; opp.prizeCards = opp.deck.splice(-2);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = 15;
  game.turnPlayer = opp.id;
  game.pendingReferenceChoice = { kind: 'PROMOTE', playerId: 'ai', options: own.bench.map(c => c.id) };
  game.pendingPrizeSelection = null;
  return { game, own, stackA };
}
(async () => {
  for (const variant of [false, true]) {
    for (const [label, policy] of [['standard', standardPolicy], ['pro', proPolicy]]) {
      const s = buildSceneC(variant);
      const chosen = await decideOnce(s.game, policy);
      assert.equal(chosen?.benchInstanceId, s.stackA.id,
        `C ${label} (mashimashira=${variant}): the completed attacker is promoted at T15, got active=${s.own.active?.name}`);
      assert.equal(s.own.active?.name, 'マリィのオーロンゲex',
        `C ${label} (mashimashira=${variant}): stack A is Active`);
      console.log(`PASS C ${label} promotion (mashimashira=${variant}): damaged completed attacker promoted at T15`);
    }
  }
  console.log('PASS T15 promotion fix (payable attacker behind an empty preview)');
})().catch(e => { console.error(e); process.exitCode = 1; });
