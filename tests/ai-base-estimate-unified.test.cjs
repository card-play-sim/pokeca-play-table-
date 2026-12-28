'use strict';
// Scene tests for the unified damage estimate (2026-12-28 base audit H1/H2).
//
// H1: the baseline policy priced attacks the engine preview cannot price
// (variable damage) as 1-damage swings, and its no-validation fallback
// applied weakness/resistance by hand (plain x2 only), missing the #512
// exceptions the engine and strategy share (skip flags, Fairy Zone style
// grants, temporary weakness changes, multiplier Abilities). Both paths
// now use the strategy module's printedDamageEstimate +
// estimateDamageAgainst; estimates never prove a knockout.
//
// H2: the Pro worker's threat profile and its private reply checks read
// printed damage with parseInt, so a "70x" attack counted at face value
// (or a "200+" attack at 200) and variable-damage finishers were
// invisible. They now use Pokeca.printedDamageEstimate (with a parseInt
// fallback when the estimate is unavailable).
//
// Each scene reports PASS/FAIL independently; the process exits non-zero
// when any scene fails.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let checks = 0, failures = 0;
const attack = i => ({ type: 'attack_turn', attackIndex: i });
function scene(name, fn) {
  const done = () => console.log('PASS', name);
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.then(done, e => { failures++; console.error('FAIL', name, '-', e.message); });
    done();
  } catch (e) { failures++; console.error('FAIL', name, '-', e.message); }
}

// ---------------------------------------------------------------- H1(b)
// Baseline, no-validation path: the #512 exceptions must hold.
const { chooseBaseline } = require('../engine/pokeca_ai_baseline_policy.cjs');
const board = (active, defender, bench = []) => ({
  turnPlayer: 'ai', turnNumber: 4,
  players: [
    { id: 'ai', prizes: 3, active, bench, hand: [] },
    { id: 'you', prizes: 6, active: defender, bench: [{ id: 'y' }], hand: [] },
  ],
});

// B1: a "do not calculate weakness" attack stays at face value, so the
// plain 100 that really doubles beats the printed 140 that does not.
// Pre-fix the hand-written x2 priced the skip attack at 280 and won.
scene('B1 skip-weakness exception', () => {
  const g = board(
    { id: 'a', hp: 200, damage: 0, types: ['闘'], energyCards: [], attacks: [
      { damage: '140', cost: ['闘'], plan: { mechanic: 'VANILLA_DAMAGE', skipWeakness: true, skipResistance: true } },
      { damage: '100', cost: ['闘'] },
    ] },
    { id: 'x', hp: 1000, damage: 0, prizeCount: 1, types: ['無色'], weakness: { types: ['闘'], value: '×2' } });
  assert.equal(chooseBaseline({ observation: g, legalActions: [attack(0), attack(1)] }).attackIndex, 1); checks++;
});
// B2: Fairy Zone style grant — a Dragon defender with no printed weakness
// is weak to Psychic while the granting Ability is on the attacker's
// field. Pre-fix the grant was invisible and the plain 80 won.
scene('B2 Fairy Zone grant', () => {
  const fairy = { id: 'f', name: 'fairy', types: ['超'], hp: 100, damage: 0, energyCards: [],
    abilities: [{ plan: { mechanic: 'FAIRY_ZONE' } }] };
  const g = board(
    { id: 'a', hp: 200, damage: 0, types: ['超'], energyCards: [], attacks: [
      { damage: '50', cost: ['超'] },
      { damage: '80', cost: ['超'], plan: { mechanic: 'VANILLA_DAMAGE', skipWeakness: true } },
    ] },
    { id: 'x', hp: 1000, damage: 0, prizeCount: 1, types: ['竜'] },
    [fairy]);
  assert.equal(chooseBaseline({ observation: g, legalActions: [attack(0), attack(1)] }).attackIndex, 0); checks++;
});
// B3: weakness multiplier Ability (x3 while the partner is on the field).
// Pre-fix the hand-written x2 priced the 40 at 80 and the skip attack at
// 200, so the wrong attack won both ways.
scene('B3 weakness multiplier Ability', () => {
  const holder = { id: 'h', name: 'holder', types: ['草'], hp: 100, damage: 0, energyCards: [],
    abilities: [{ plan: { mechanic: 'PASSIVE_WEAKNESS_MULTIPLIER', partnerName: 'バルビート', multiplier: 3 } }] };
  const partner = { id: 'p', name: 'バルビート', types: ['草'], hp: 100, damage: 0, energyCards: [] };
  const g = board(
    { id: 'a', hp: 200, damage: 0, types: ['闘'], energyCards: [], attacks: [
      { damage: '40', cost: ['闘'] },
      { damage: '100', cost: ['闘'], plan: { mechanic: 'VANILLA_DAMAGE', skipWeakness: true, skipResistance: true } },
    ] },
    { id: 'x', hp: 1000, damage: 0, prizeCount: 1, types: ['無色'], weakness: { types: ['闘'], value: '×2' } },
    [holder, partner]);
  assert.equal(chooseBaseline({ observation: g, legalActions: [attack(0), attack(1)] }).attackIndex, 0); checks++;
});
// B4 (preservation): this-turn damage prevention still zeroes a variable
// attack, so the baseline ends the turn instead of swinging into it.
scene('B4 protection zeroes the estimate', () => {
  const g = board(
    { id: 'a', hp: 200, damage: 0, types: ['雷'], energyCards: [], attacks: [
      { damage: '200+', cost: ['雷'] },
    ] },
    { id: 'x', hp: 300, damage: 0, prizeCount: 1, types: ['無色'], referenceProtection: { opponentTurn: 4 } });
  const end = { type: 'end_turn' };
  assert.equal(chooseBaseline({ observation: g, legalActions: [attack(0), end] }), end); checks++;
});

(async () => {
  // -------------------------------------------------------------- H1(a)
  // Baseline, validation path, real game: タケルライコex's きょくらいごう
  // (70x, ATTACK_DISCARD_FIELD_BASIC) cannot be priced by the engine
  // preview, so it fell to a 1-damage swing and the 0-damage hand-discard
  // attack won the ranking. The shared estimate prices it at 210.
  await scene('H1(a) real-game variable-damage ranking', async () => {
    const ctx = { window: {}, performance, console, setTimeout };
    vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
    const engine = ctx.window.Pokeca;
    const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
    const byName = name => {
      const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
      assert(r, 'record missing ' + name); return r;
    };
    const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
    const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
    const aiDeck = { id: 'ai', name: 'raikou', cards: [
      entry(byName('タケルライコex'), 4), entry(byName('ピカチュウex'), 4),
      entry(energyId('雷'), 16), entry(energyId('闘'), 12),
      entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
      entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
      entry(byName('ふしぎなアメ'), 4), entry(byName('ジャッジマン'), 2), entry(byName('アカマツ'), 4),
    ] };
    let n = 730011;
    const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
    const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
    assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
    const game = built.game;
    const oid = c => c?.validationReference?.officialCardId;
    const takeFromDeck = (side, deckName) => {
      const r = byName(deckName);
      const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
      assert(i >= 0, 'not in deck ' + deckName); return side.deck.splice(i, 1)[0];
    };
    const takeEnergy = (side, type) => {
      const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
      assert(i >= 0, 'energy not in deck ' + type); return side.deck.splice(i, 1)[0];
    };
    const asField = (c, energies = []) => ({ ...c, damage: 0, energyCards: energies, energies: energies.map(e => e.energyType), enteredTurn: 0 });
    const own = game.players.find(p => p.id === 'ai');
    const opp = game.players.find(p => p.id !== 'ai');
    for (const side of [own, opp]) {
      side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
      side.hand = []; side.bench = []; side.prizeCards = [];
    }
    own.active = asField(takeFromDeck(own, 'タケルライコex'), [takeEnergy(own, '雷'), takeEnergy(own, '闘')]);
    own.bench = [asField(takeFromDeck(own, 'ピカチュウex'))];
    own.hand = [];
    own.prizes = 6; own.prizeCards = own.deck.splice(-6);
    if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
    opp.active = asField(takeFromDeck(opp, 'ピカチュウex'));
    opp.bench = [asField(takeFromDeck(opp, 'ピカチュウex'))];
    opp.hand = [];
    opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
    if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
    game.turnNumber = 4; game.turnPlayer = 'ai'; game.attackUsed = false;
    game.pendingReferenceChoice = null; game.pendingPrizeSelection = null;

    const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
    let capturedInput = null;
    const r = await engine.chooseAndDispatch(port, 'ai', async input => {
      capturedInput = input;
      return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
    });
    assert(r.ok, 'capture dispatch failed: ' + JSON.stringify(r.errors || r).slice(0, 200));
    const attacks = capturedInput.legalActions.filter(a => a.type === 'attack_turn');
    assert(attacks.length >= 2, 'both Raikou attacks are legal: ' + JSON.stringify(attacks));
    const activeAttacks = capturedInput.observation.players.find(p => p.id === 'ai').active.attacks;
    const variableIndex = activeAttacks.findIndex(a => a.name === 'きょくらいごう');
    assert(variableIndex >= 0, 'きょくらいごう present on the active');
    const choice = engine.chooseBaseline(capturedInput);
    assert.equal(choice.type, 'attack_turn');
    assert.equal(choice.attackIndex, variableIndex); checks++;
  });

  // -------------------------------------------------------------- H2
  // Pro worker: threat profile and private reply checks use the shared
  // printed-damage estimate.
  const code = fs.readFileSync('ui/teacher-pro-worker.js', 'utf8');
  const { proProfile, proPrivateChoice } = Function('self', code + ';return {proProfile,proPrivateChoice};')({});
  const strategy = require('../engine/pokeca_ai_strategy.cjs');
  const E = {
    getReferenceEffectRecord: c => (c && c.rec ? { mainPlan: c.rec, text: c.text } : null),
    printedDamageEstimate: strategy.printedDamageEstimate,
  };
  const M = (id, species, o = {}) => ({
    id, species, name: species, hp: o.hp ?? 200, damage: o.damage ?? 0,
    prizeCount: o.prizeCount ?? 1, attacks: o.attacks || [], energyCards: o.energyCards || [],
  });
  const root = (me, opp) => ({
    status: 'active', turnNumber: 5, turnPlayer: 'ai',
    players: [
      { id: 'ai', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...me },
      { id: 'you', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...opp },
    ],
  });
  const deadline = () => performance.now() + 5000;
  const e = t => ({ kind: 'energy', energyType: t });

  // T1: "70x" threat counts at the shared estimate (210 for a bench-count
  // print), not the parseInt face value 70.
  scene('T1 70x threat estimate', () => {
    const mon = M('m', 'sp', { attacks: [{ cost: ['雷'], damage: '70×', text: '自分のベンチポケモンの数×70ダメージ。' }], energyCards: [e('雷')] });
    assert.equal(proProfile(E, { active: mon, bench: [] }, []).damage, 210); checks++;
  });
  // T1b: "200+" threat counts above 200 (260 with the prior-damage
  // bonus), not the parseInt 200.
  scene('T1b 200+ threat estimate', () => {
    const mon = M('m', 'sp', { attacks: [{ cost: ['無色', '無色'], damage: '200＋', plan: { mechanic: 'ATTACK_PRIOR_DAMAGE_BONUS' } }], energyCards: [e('無色'), e('無色')] });
    assert.equal(proProfile(E, { active: mon, bench: [] }, []).damage, 260); checks++;
  });
  // T2: passing up a known-unanswerable knockout — the finisher is the
  // variable-damage attack (estimate 260 vs 240 remaining). Pre-fix the
  // parseInt 200 never reached the remaining HP and no choice was made.
  await scene('T2 end-turn finisher sees variable damage', async () => {
    const big = { cost: ['無色', '無色'], damage: '200＋', plan: { mechanic: 'ATTACK_PRIOR_DAMAGE_BONUS' } };
    const me = { active: M('ma', 'mine', { hp: 300, attacks: [big] }) };
    const opp = { active: M('oa', 'opp', { hp: 240, attacks: [{ cost: [], damage: '10' }] }) };
    const END = { type: 'end_turn' }, ATK = { type: 'attack_turn', attackIndex: 0 };
    const got = await proPrivateChoice(root(me, opp), [END, ATK], END, deadline(), 1, E);
    assert.equal(got?.action, ATK); assert.equal(got?.reason, 'private_finish'); checks++;
  });
  // T3: before committing a weak attack, a variable-damage finisher in
  // the menu replaces it. Pre-fix the finisher search used parseInt and
  // found nothing.
  await scene('T3 finisher swap sees variable damage', async () => {
    const weak = { cost: ['無色'], damage: '100' };
    const big = { cost: ['無色', '無色'], damage: '200＋', plan: { mechanic: 'ATTACK_PRIOR_DAMAGE_BONUS' } };
    const me = { active: M('ma', 'mine', { hp: 300, attacks: [weak, big] }) };
    const opp = { active: M('oa', 'opp', { hp: 240, attacks: [{ cost: [], damage: '10' }] }) };
    const A0 = { type: 'attack_turn', attackIndex: 0 }, A1 = { type: 'attack_turn', attackIndex: 1 };
    const got = await proPrivateChoice(root(me, opp), [A0, A1], A0, deadline(), 1, E);
    assert.equal(got?.action, A1); assert.equal(got?.reason, 'private_finish'); checks++;
  });
  // T4: a variable-damage knockout that the known hand answers is
  // stripped by disruption first. Pre-fix the attacker's own damage was
  // read as 200, the knockout was not seen, and nothing happened.
  await scene('T4 strip-reply sees the variable-damage knockout', async () => {
    const big = { cost: ['無色', '無色'], damage: '200＋', plan: { mechanic: 'ATTACK_PRIOR_DAMAGE_BONUS' } };
    const RED = { id: 'red', kind: 'trainer', rec: { mechanic: 'RED_CARD', commands: ['RETURN_TO_DECK', 'DRAW'] },
      text: 'このカードは、相手のサイドの残り枚数が3枚以下のときにしか使えない。相手は相手自身の手札をすべてウラにして切り、山札の下にもどす。その後、相手は山札を3枚引く。' };
    const filler = i => ({ id: 'f' + i, kind: 'trainer', rec: { mechanic: 'VANILLA', commands: [] } });
    const me = { hand: [RED], active: M('ma', 'mine', { hp: 300, attacks: [big] }) };
    const opp = {
      active: M('oa', 'opp', { hp: 240, attacks: [{ cost: ['雷'], damage: '300' }] }),
      hand: [e('雷')], deck: [filler(1), filler(2), filler(3), filler(4), filler(5), filler(6)],
    };
    const ATK = { type: 'attack_turn', attackIndex: 0 }, PLAY = { type: 'play_item', cardId: 'red' };
    const got = await proPrivateChoice(root(me, opp), [ATK, PLAY], ATK, deadline(), 1, E);
    assert.equal(got?.action, PLAY); assert.equal(got?.reason, 'private_strip_reply'); checks++;
  });

  console.log('AI base estimate unification tests:', checks, 'assertions,', failures, 'failed scenes');
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
