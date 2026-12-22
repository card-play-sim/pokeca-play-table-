'use strict';
// Regression tests for the 2026-12-22 playtest log (match-mxxwkznd):
// the pro AI finished a whole game without attacking once. Its bench
// attacker was fully ready while the Active could not attack, yet no
// retreat ever appeared in the menu. Root cause: the retreat payment was
// generated from the cached retreatCost field, while legality validation
// used the refreshed cost. A free-retreat aura (Latias ex's Skyline)
// entering play mid-turn made the two disagree, so every retreat option
// was silently filtered out. General criteria only: generation and
// validation must both use the effective retreat cost.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'mega', cards: [
  entry(byName('メガレックウザex'), 3), entry(byName('メガガルーラex'), 2), entry(byName('ラティアスex'), 2),
  entry(byName('ヒビキのホウオウex'), 2), entry(byName('キチキギスex'), 1),
  entry(energyId('炎'), 10), entry(energyId('雷'), 10), entry(energyId('超'), 8),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('エネルギーつけかえ'), 4), entry(byName('ふしぎなアメ'), 4),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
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

function buildGame(setup, { turnNumber = 8, prizes = null } = {}) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  setup(own, takeEnergy);
  opp.active = asField(take(opp, 'ピカチュウex'));
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  if (prizes) {
    for (const [side, target] of [[own, prizes[0]], [opp, prizes[1]]]) {
      while (side.prizeCards.length > target) side.discard.push(side.prizeCards.pop());
      side.prizes = side.prizeCards.length;
    }
  }
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return game;
}

async function playScene(setup, policy, opts) {
  const game = buildGame(setup, opts);
  const own = game.players.find(p => p.id === 'ai');
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  for (let step = 0; step < 20; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = await policy(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last?.type);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.status !== 'active') break;
  }
  return { actions, own };
}

const proPolicy = async input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {}, onEvaluate: null });
const standardPolicy = async input => engine.chooseTacticalCandidate(input);
const readyRayquaza = (o, takeE) => asField(take(o, 'メガレックウザex'), [takeE(o, '炎'), takeE(o, '雷'), takeE(o, '雷')]);

(async () => {
  // Losing the damaged active gives up the last two prizes. Compare
  // passing to a real retreat and its public follow-up, without drawing.
  {
    const game = buildGame((o, energy) => {
      o.active = asField(take(o, 'ヒビキのホウオウex'), [energy(o, '炎'), energy(o, '炎')]);
      o.active.damage = 200;
      o.bench = [readyRayquaza(o, energy), asField(take(o, 'ラティアスex'))];
    }, { prizes: [6, 2] });
    const rival = game.players.find(p => p.id !== 'ai');
    rival.active = asField(take(rival, 'ドラパルトex'), [takeEnergy(rival, '超')]);
    const input = engine.getAIPolicyOptions(game, 'ai');
    const pass = input.legalActions.find(a => a.type === 'end_turn');
    const trace = { transitions: 0 };
    const escape = ctx.window.strategy.choosePublicNextTurnSafety(input, pass,
      ctx.window.runtime, () => false, trace);
    assert.equal(escape.type, 'retreat', JSON.stringify(trace));
    assert.equal(trace.status, 'reply_avoided');
    assert(trace.transitions > 0);
    let last;
    const chosen = engine.chooseTeacherProCandidate(input, {
      expired: () => false, onProgress: (action, detail) => { last = detail; }
    });
    assert.equal(chosen.type, 'retreat');
    assert(last.search.maxDepth >= 1, JSON.stringify(last));
    assert(last.search.transitions >= 1);
  }
  // Menu-level: with Skyline in play and a stale cached cost, retreat
  // options must exist and must be the free (no-payment) ones.
  {
    const game = buildGame((o, takeE) => {
      o.active = asField(take(o, 'ヒビキのホウオウex'), [takeE(o, '炎'), takeE(o, '炎')]);
      o.bench = [readyRayquaza(o, takeE), asField(take(o, 'ラティアスex'))];
      o.hand = [];
    });
    const legal = engine.getLegalActions(game, 'ai');
    const retreats = legal.actions.filter(a => a.type === 'retreat');
    assert(retreats.length >= 2, 'skyline: retreat options must be generated');
    assert(retreats.every(a => (a.energyIds || []).length === 0), 'skyline: retreat must be free');
  }
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    // Control: no aura, retreat payable as-is -> retreat and attack.
    {
      const { actions } = await playScene((o, takeE) => {
        o.active = asField(take(o, 'ヒビキのホウオウex'), [takeE(o, '炎'), takeE(o, '炎')]);
        o.bench = [readyRayquaza(o, takeE)];
        o.hand = [];
      }, policy);
      assert.deepEqual(actions, ['retreat', 'attack_turn'], label + ': control scene retreats and attacks');
    }
    // Log mechanism: Skyline on the bench, stale cached cost -> the ready
    // bench attacker must still come in and attack.
    {
      const { actions, own } = await playScene((o, takeE) => {
        o.active = asField(take(o, 'ヒビキのホウオウex'), [takeE(o, '炎'), takeE(o, '炎')]);
        o.bench = [readyRayquaza(o, takeE), asField(take(o, 'ラティアスex')), asField(take(o, 'メガガルーラex'))];
        o.hand = [];
      }, policy);
      assert.deepEqual(actions, ['retreat', 'attack_turn'], label + ': skyline scene retreats and attacks');
      assert.equal(own.active?.name, 'メガレックウザex', label + ': ready attacker becomes Active');
    }
    // Log turn 10: Active nearly knocked out, losing the prize race, bench
    // attacker ready -> retreat and attack instead of passing.
    {
      const { actions } = await playScene((o, takeE) => {
        const hooh = asField(take(o, 'ヒビキのホウオウex'), [takeE(o, '炎'), takeE(o, '炎')]);
        hooh.damage = 200;
        o.active = hooh;
        o.bench = [readyRayquaza(o, takeE), asField(take(o, 'メガガルーラex')), asField(take(o, 'メガガルーラex')),
          asField(take(o, 'ラティアスex')), asField(take(o, 'キチキギスex'))];
        o.hand = [];
      }, policy, { turnNumber: 10, prizes: [6, 2] });
      assert.deepEqual(actions, ['retreat', 'attack_turn'], label + ': late-game scene retreats and attacks');
    }
  }
  console.log('PASS stranded attacker retreat (skyline cost consistency)');
})().catch(e => { console.error(e); process.exitCode = 1; });
