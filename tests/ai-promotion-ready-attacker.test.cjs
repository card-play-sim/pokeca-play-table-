'use strict';
// Regression tests for the 2026-12-28 morning playtest log
// (match-my6faiz3): the pro AI's main attacker finished its Energy on
// the Bench (T5) yet was never brought in, and after its Active was
// knocked out (T7) it promoted a support ex, attached an Energy to it
// "to develop its attack", then immediately retreated into the ready
// main attacker that could have been promoted directly. General
// criteria only:
//  (a) a completed attacker that can attack this turn wins the
//      post-knockout promotion over walls and developing lines, even
//      when its damage preview is not exact;
//  (b) with a ready attacker on the Bench and an Active that cannot
//      attack meaningfully, switch/retreat into the attack;
//  (c) an Energy attached to an Active that is about to retreat is
//      retreat payment, never "attack development"; when the retreat
//      is already payable the Energy is not parked on the departing
//      Active at all;
//  (d) with no ready attacker, the low-Prize wall still goes first.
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
const aiDeck = { id: 'ai', name: 'promotion', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 2), entry(byName('ドラパルトex'), 3),
  entry(byName('キチキギスex'), 2), entry(byName('メガガルーラex'), 2), entry(byName('メガレックウザex'), 2),
  entry(energyId('炎'), 10), entry(energyId('超'), 11), entry(energyId('雷'), 4),
  entry(byName('ハイパーボール'), 4), entry(byName('リーリエの決心'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 4),
  entry(byName('エネルギーつけかえ'), 2),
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

function buildGame(setup, { turnNumber = 7 } = {}) {
  let n = 777;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = []; own.active = null;
  game.pendingReferenceChoice = null;
  setup(own, takeEnergy, game);
  game.turnNumber = turnNumber;
  game.pendingPrizeSelection = null;
  return game;
}

async function decideOnce(game, policy) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let last = null;
  const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = await policy(input); return last; });
  assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
  return last;
}

async function playScene(game, policy, steps = 20) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const actions = [];
  const details = [];
  for (let step = 0; step < steps; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => {
      last = await policy(input, d => details.push(d));
      return last;
    });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last?.type);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.status !== 'active') break;
  }
  return { actions, details };
}

const proPolicy = async (input, onDetail) => engine.chooseTeacherProCandidate(input, {
  expired: () => false,
  onProgress: (action, detail) => { if (detail?.strategy) onDetail?.(detail.strategy); },
  onEvaluate: null,
});
const standardPolicy = async input => engine.chooseTacticalCandidate(input);
const readyDragapult = (o, takeE) => asField(take(o, 'ドラパルトex'), [takeE(o, '炎'), takeE(o, '超')]);

(async () => {
  // (a) Unit level: a completed attacker whose damage preview is not
  // exact (scaling / coin-bonus damage) must still win the promotion
  // over a two-Prize support wall and a developing basic.
  {
    const { choosePublicReplacement } = require('../engine/pokeca_ai_strategy.cjs');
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
      'unit: completed ready attacker promoted despite inexact preview, got ' + picked?.benchInstanceId);
    console.log('PASS (a) unit promotion: completed attacker over wall with inexact preview');
  }

  // (a) Real board: after the Active is knocked out, the ready
  // three-Energy Mega on the Bench is promoted directly, not the
  // support ex that cannot attack.
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    const game = buildGame((o, takeE, g) => {
      o.bench = [asField(take(o, 'キチキギスex')),
        asField(take(o, 'メガガルーラex'), [takeE(o, '炎'), takeE(o, '超'), takeE(o, '雷')]),
        asField(take(o, 'ドラメシヤ'))];
      o.hand = [];
      const opp = g.players.find(p => p.id !== 'ai');
      opp.active = asField(take(opp, 'ピカチュウex'));
      opp.bench = [];
      g.turnPlayer = opp.id;
      g.pendingReferenceChoice = { kind: 'PROMOTE', playerId: 'ai', options: o.bench.map(c => c.id) };
    });
    const own = game.players.find(p => p.id === 'ai');
    const kangaskhan = own.bench[1];
    const chosen = await decideOnce(game, policy);
    assert.equal(chosen?.benchInstanceId, kangaskhan.id,
      label + ' (a): ready attacker promoted directly, got ' + (own.active?.name || chosen?.benchInstanceId));
    assert.equal(own.active?.name, 'メガガルーラex', label + ' (a): ready attacker is Active');
    console.log('PASS (a) ' + label + ' promotion: ready attacker promoted directly');
  }

  // (d) No ready attacker: the one-Prize basic wall is promoted over
  // the two-Prize support that cannot attack.
  {
    const game = buildGame((o, takeE, g) => {
      o.bench = [asField(take(o, 'キチキギスex')), asField(take(o, 'ドラメシヤ'))];
      o.hand = [];
      const opp = g.players.find(p => p.id !== 'ai');
      opp.active = asField(take(opp, 'ピカチュウex'));
      opp.bench = [];
      g.turnPlayer = opp.id;
      g.pendingReferenceChoice = { kind: 'PROMOTE', playerId: 'ai', options: o.bench.map(c => c.id) };
    });
    const own = game.players.find(p => p.id === 'ai');
    const chosen = await decideOnce(game, standardPolicy);
    assert.equal(own.active?.name, 'ドラメシヤ',
      '(d): low-prize wall promoted when nothing can attack, got ' + own.active?.name);
    console.log('PASS (d) promotion: wall first when no ready attacker');
  }

  // (b) The Active can only poke for 10 while a ready attacker on the
  // Bench knocks out the opposing Active: retreat into the attack.
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    const game = buildGame((o, takeE, g) => {
      o.active = asField(take(o, 'ドラメシヤ'), [takeE(o, '超')]);
      o.bench = [readyDragapult(o, takeE)];
      o.hand = [];
      const opp = g.players.find(p => p.id !== 'ai');
      opp.active = asField(take(opp, 'ピカチュウex'));
      opp.bench = [];
      g.turnPlayer = 'ai';
    }, { turnNumber: 5 });
    const opp = game.players.find(p => p.id !== 'ai');
    const { actions } = await playScene(game, policy);
    assert.deepEqual(actions, ['retreat', 'attack_turn'],
      label + ' (b): retreat into the ready attacker, got ' + actions.join(','));
    assert.equal(opp.active, null,
      label + ' (b): opposing Active knocked out by the switched-in attacker');
    console.log('PASS (b) ' + label + ' mid-turn switch into ready attacker');
  }

  // (c1) T7 replica: the Active support cannot retreat yet (no Energy)
  // and cannot attack even after one Energy; the ready attacker waits
  // on the Bench. Attaching to pay the retreat and then attacking is
  // the line, and the attachment must be recorded as retreat payment,
  // never as attack development.
  {
    const game = buildGame((o, takeE, g) => {
      o.active = asField(take(o, 'キチキギスex'));
      o.bench = [readyDragapult(o, takeE)];
      o.hand = [takeE(o, '炎')];
      const opp = g.players.find(p => p.id !== 'ai');
      opp.active = asField(take(opp, 'ピカチュウex'));
      opp.bench = [];
      g.turnPlayer = 'ai';
    });
    const { actions, details } = await playScene(game, proPolicy);
    assert.deepEqual(actions, ['attach_energy', 'retreat', 'attack_turn'],
      '(c1): attach as payment, retreat, attack; got ' + actions.join(','));
    const attach = details.find(d => d.attachment);
    assert(attach, '(c1): attachment receipt recorded');
    assert.equal(attach.attachment.reason, 'enable_retreat',
      '(c1): attachment recorded as retreat payment, got ' + attach.attachment.reason);
    console.log('PASS (c1) attachment to a departing Active is retreat payment');
  }

  // (c2) The retreat is already payable: do not park the hand Energy
  // on the departing support Active; retreat and attack directly.
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    let handEnergy = null;
    const game = buildGame((o, takeE, g) => {
      o.active = asField(take(o, 'キチキギスex'), [takeE(o, '炎')]);
      o.bench = [readyDragapult(o, takeE)];
      handEnergy = takeE(o, '超');
      o.hand = [handEnergy];
      const opp = g.players.find(p => p.id !== 'ai');
      opp.active = asField(take(opp, 'ピカチュウex'));
      opp.bench = [];
      g.turnPlayer = 'ai';
    });
    const own = game.players.find(p => p.id === 'ai');
    const { actions } = await playScene(game, policy);
    assert.deepEqual(actions, ['retreat', 'attack_turn'],
      label + ' (c2): retreat directly without parking Energy, got ' + actions.join(','));
    assert(own.hand.some(c => c.id === handEnergy.id),
      label + ' (c2): hand Energy kept instead of parked on the departing Active');
    console.log('PASS (c2) ' + label + ' no Energy parked on a departing Active');
  }
  console.log('PASS promotion / switch / attachment consistency');
})().catch(e => { console.error(e); process.exitCode = 1; });
