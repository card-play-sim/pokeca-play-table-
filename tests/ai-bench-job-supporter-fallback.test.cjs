'use strict';
// Scene tests for the 2026-12-28 playtest diagnoses.
//
// A: Benching requires a job. A Basic is benched (at setup or during a
// turn) for base value only when it has work now: an evolution line to
// develop, a Bench ability that functions now, a hand-entry trigger,
// the deck plan's attacker, or a disruption attack worth promoting. A
// reactive ability (REVERSAL_DRAW class: usable only when an own
// Pokemon was knocked out during the opponent's last turn) is not a
// job until its condition holds, and a jobless Basic keeps a fixed
// prize liability instead of the base value, so it stays in hand.
// The rule is general (plan mechanics and deck profile only), never
// card-name based.
//
// B: The baseline type-order fallback must not spend the turn's
// Supporter on an effect that cannot work this turn. A Supporter whose
// whole effect modifies this turn's attacks (damage boost / bonus
// Prizes for an attack knockout) is skipped by the fallback when no
// applicable attack can be used; general draw/search Supporters are
// still played.
//
// Each scene runs independently and reports PASS/FAIL per scene; the
// process exits non-zero when any scene fails. Set SCENES=A1,B1 to run
// a subset.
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
// Main line: Beldum -> Metang -> Metagross (steel). Fezandipiti ex is a
// reactive support (REVERSAL_DRAW). Murkrow has no evolution in this
// deck and no Darkness supply: a jobless spare. Meowth ex is the
// hand-entry search role held by the #491 rule.
const aiDeck = { id: 'ai', name: 'metagross', cards: [
  entry(byName('ダンバル'), 4), entry(byName('メタング'), 3), entry(byName('メタグロス'), 3),
  entry(byName('キチキギスex'), 2), entry(byName('ニャースex'), 1), entry(byName('ヤミカラス'), 3),
  entry(energyId('鋼'), 12), entry(energyId('超'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('アカマツ'), 3), entry(byName('ヒカリ'), 2), entry(byName('ふしぎなアメ'), 3),
  entry(byName('からておうの稽古'), 4), entry(byName('ジャッジマン'), 2),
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
  opp.active = asField(takeFromDeck(opp, 'メタグロス'), [takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼')]);
  opp.bench = [asField(takeFromDeck(opp, 'ダンバル'))];
  opp.hand = [takeEnergy(opp, '鋼')];
  opp.prizes = 4; opp.prizeCards = opp.deck.splice(-4);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  own.prizes = 6;
  game.turnNumber = 4;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { own, opp };
}
const prizes = own => { own.prizeCards = own.deck.splice(-6); if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id); };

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

async function captureBaselineInput(game) {
  let captured = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const res = await engine.chooseAndDispatch(port, 'ai', async input => {
    captured = input;
    return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
  });
  assert(res.ok, 'capture dispatch failed');
  return captured;
}
function stranded(game, handCard) {
  const { own } = reset(game);
  own.active = asField(takeFromDeck(own, 'ダンバル'));
  own.bench = [asField(takeFromDeck(own, 'メタグロス'), [takeEnergy(own, '鋼'), takeEnergy(own, '鋼'), takeEnergy(own, '鋼')])];
  own.hand = [takeFromDeck(own, handCard)];
  prizes(own);
  return own;
}

const scenes = [
  // A1: opening placement. The main-line Basic is placed; the reactive
  // two-prize support and the jobless spare stay in hand.
  ['A1 opening placement', async () => {
    const game = build(20261241);
    const own = game.players.find(p => p.id === 'ai');
    const all = [...own.deck, ...own.hand, own.active, ...own.bench, ...(own.prizeCards || [])];
    assert.equal(all.length, 60, 'full deck available');
    const take = deckName => {
      const r = byName(deckName);
      const i = all.findIndex(c => String(oid(c)) === String(r.officialCardId));
      assert(i >= 0, 'card missing ' + deckName);
      return all.splice(i, 1)[0];
    };
    const takeE = type => {
      const i = all.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
      assert(i >= 0, 'energy missing ' + type);
      return all.splice(i, 1)[0];
    };
    const activeCard = take('ダンバル');
    const lineCard = take('ダンバル');
    const reactive = take('キチキギスex');
    const spare = take('ヤミカラス');
    const side = { active: activeCard, bench: [], hand: [lineCard, reactive, spare, takeE('鋼'), take('リーリエの決心'), take('ハイパーボール')] };
    const deckCards = [...all, activeCard, lineCard, reactive, spare, ...side.hand.slice(3)];
    assert.equal(engine.applyOpeningPlacement(side, deckCards, false), true, 'opening placement applied');
    const benchedIds = side.bench.map(c => c.id);
    assert(benchedIds.includes(lineCard.id), 'main-line Basic placed at setup');
    assert(!benchedIds.includes(reactive.id), 'reactive two-prize support held at setup');
    assert(!benchedIds.includes(spare.id), 'jobless spare held at setup');
  }],
  // A2: during a turn, the reactive support is not benched while its
  // condition (an own knockout last turn) has not happened.
  ['A2 reactive support held during the turn', async () => {
    const game = build(20261242);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    const reactive = takeFromDeck(own, 'キチキギスex');
    own.hand = [reactive];
    prizes(own);
    const actions = await playTurn(game, standardPolicy);
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === reactive.id),
      'reactive support not benched before its condition, actions: ' + actions.map(a => a.type).join(','));
    assert(actions.some(a => a?.type === 'end_turn'), 'turn passed instead: ' + actions.map(a => a.type).join(','));
  }],
  // A3: a jobless spare Basic is not benched during a turn either.
  ['A3 jobless spare held during the turn', async () => {
    const game = build(20261243);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    const spare = takeFromDeck(own, 'ヤミカラス');
    own.hand = [spare];
    prizes(own);
    const actions = await playTurn(game, standardPolicy);
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === spare.id),
      'jobless spare not benched, actions: ' + actions.map(a => a.type).join(','));
    assert(actions.some(a => a?.type === 'end_turn'), 'turn passed instead: ' + actions.map(a => a.type).join(','));
  }],
  // A4: the main line still develops: a main-line Basic in hand is
  // benched onto an empty Bench.
  ['A4 main-line Basic benched', async () => {
    const game = build(20261244);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [];
    const line = takeFromDeck(own, 'ダンバル');
    own.hand = [line];
    prizes(own);
    const actions = await playTurn(game, standardPolicy);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === line.id),
      'main-line Basic benched, actions: ' + actions.map(a => a.type).join(','));
  }],
  // A5: the #491 entry hold is unchanged: with a comfortable hand and a
  // developed board, the search-entry Pokemon stays in hand.
  ['A5 entry-search hold maintained', async () => {
    const game = build(20261245);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'メタング'), [takeEnergy(own, '鋼')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル')), asField(takeFromDeck(own, 'ダンバル')), asField(takeFromDeck(own, 'メタング'))];
    const meowth = takeFromDeck(own, 'ニャースex');
    own.hand = [meowth, takeFromDeck(own, 'リーリエの決心'), takeEnergy(own, '鋼'),
      takeFromDeck(own, 'ハイパーボール'), takeFromDeck(own, 'ボスの指令'), takeFromDeck(own, 'アカマツ')];
    prizes(own);
    const actions = await playTurn(game, standardPolicy);
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === meowth.id),
      'search-entry Pokemon held while hand is comfortable, actions: ' + actions.map(a => a.type).join(','));
  }],
  // A6: once an own Pokemon was knocked out during the opponent's last
  // turn, the reactive ability has a job and the card may be benched.
  ['A6 reactive support benched after a knockout', async () => {
    const game = build(20261246);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    const reactive = takeFromDeck(own, 'キチキギスex');
    own.hand = [reactive];
    prizes(own);
    game.history = Array.isArray(game.history) ? game.history : [];
    game.history.push({ turnNumber: game.turnNumber - 1, type: 'knockout', details: { targetPlayerId: 'ai' } });
    const actions = await playTurn(game, standardPolicy);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === reactive.id),
      'reactive support benched once its condition held, actions: ' + actions.map(a => a.type).join(','));
  }],
  // B1: the baseline fallback does not spend the Supporter on a
  // this-turn damage boost when nothing can attack. The Active has no
  // Energy (no attack, no retreat), the charged Metagross is stranded
  // on the Bench, and the only card in hand is the boost Supporter.
  ['B1 fallback does not waste a this-turn boost Supporter', async () => {
    const game = build(20261247);
    stranded(game, 'からておうの稽古');
    const captured = await captureBaselineInput(game);
    assert(captured.legalActions.some(a => a.type === 'play_supporter'), 'boost Supporter is legal');
    assert(!captured.legalActions.some(a => a.type === 'attack_turn'), 'no attack is legal');
    const chosen = engine.chooseBaseline({ legalActions: captured.legalActions, observation: captured.observation });
    assert.equal(chosen.type, 'end_turn', 'fallback passes instead of wasting the boost Supporter, got ' + chosen.type);
  }],
  // B2: a general draw Supporter in the same stranded position is
  // still played by the fallback.
  ['B2 fallback still plays a draw Supporter', async () => {
    const game = build(20261248);
    stranded(game, 'リーリエの決心');
    const captured = await captureBaselineInput(game);
    const chosen = engine.chooseBaseline({ legalActions: captured.legalActions, observation: captured.observation });
    assert.equal(chosen.type, 'play_supporter', 'fallback still plays a useful draw Supporter, got ' + chosen.type);
  }],
  // B3: scope check on the boost itself, with synthetic cards on the
  // non-reference path. The Active can attack for zero printed damage
  // (so the fallback is reached); the boost applies only when the
  // Active matches its ex scope.
  ['B3 boost scope respected by the fallback', async () => {
    const { chooseBaseline } = require('../engine/pokeca_ai_baseline_policy.cjs');
    const mk = prizeCount => {
      const sup = { id: 'sup', kind: 'trainer', cardType: 'SUPPORTER',
        mainPlan: { mechanic: 'BOOST_EX_DAMAGE_THIS_TURN', commands: ['MODIFY_DAMAGE'], amount: 40 } };
      const p = { id: 'ai', prizes: 6, hand: [sup], bench: [], deckCount: 30, handCount: 1,
        active: { id: 'act', name: 'attacker', species: 'attacker', kind: 'pokemon', hp: 200, damage: 0, prizeCount,
          energyCards: [], attacks: [{ name: 'poke', damage: '0', cost: [] }] } };
      const o = { id: 'you', prizes: 6, hand: [], bench: [], deckCount: 30,
        active: { id: 'def', name: 'defender', species: 'defender', kind: 'pokemon', hp: 200, damage: 0, prizeCount: 1, energyCards: [], attacks: [] } };
      const g = { turnPlayer: 'ai', turnNumber: 6, players: [p, o] };
      const legalActions = [{ type: 'attack_turn', attackIndex: 0 },
        { type: 'play_supporter', cardId: 'sup' }, { type: 'end_turn' }];
      return chooseBaseline({ legalActions, observation: g });
    };
    assert.equal(mk(2).type, 'play_supporter', 'boost Supporter played when an ex can attack');
    assert.equal(mk(1).type, 'end_turn', 'boost Supporter skipped when the Active is not an ex');
  }],
];

(async () => {
  const only = (process.env.SCENES || '').split(',').map(s => s.trim()).filter(Boolean);
  let failures = 0;
  for (const [name, run] of scenes) {
    if (only.length && !only.some(prefix => name.startsWith(prefix))) continue;
    try {
      await run();
      console.log('PASS ' + name);
    } catch (error) {
      failures++;
      console.log('FAIL ' + name + ': ' + String(error.message || error).split('\n')[0]);
    }
  }
  if (failures) { console.error(failures + ' scene(s) failed'); process.exit(1); }
  console.log('PASS ai-bench-job-supporter-fallback');
})().catch(error => { console.error(error); process.exit(1); });
