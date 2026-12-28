'use strict';
// Scene tests for base-audit hole H12: hand-disruption evaluation was
// a fixed condition formula on the public side ("behind and the
// opponent holds 4+ cards -> flat 20", with no charge for resetting
// your own hand too, and an own-hand-only reset collecting the same
// bonus), and on the Pro side a fixed table of three mechanics with
// hardcoded redraw counts.
//
// The fix derives the reset shape — who gives up their hand, how the
// new hand is formed (shuffle vs bottom return) and how many cards
// each side draws — from the effect plan's commands and the printed
// text structure, never from card or mechanic names. Public value is
// then the estimated strength of the opponent's hand (public size and
// the public discard) against the redraw the card deals, minus the
// own-hand cost of a both-player reset. The Pro side keeps judging
// from the actual hand and redraw (#544), now for any print with the
// reset wording shape.
//
// Public scenes are differential: one variable changes at a time, so
// pre-fix the ranks are equal (or the wrong card is paid) and the
// assertions fail; post-fix they separate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { preparationRank, handResetProfile } = require('../engine/pokeca_ai_strategy.cjs');

// ---- printed texts (main text of the real prints, plus two wording
// variants that reuse the same sentence shapes) ----
const JUDGE_TEXT = 'おたがいのプレイヤーは、それぞれ手札をすべて山札にもどして切る。その後、それぞれ山札を4枚引く。サポートは、自分の番に1枚しか使えない。';
const UNFAIR_TEXT = 'このカードは、前の相手の番に、自分のポケモンがきぜつしていなければ使えない。おたがいのプレイヤーは、それぞれ手札をすべて山札にもどして切る。その後、自分は5枚、相手は2枚、山札を引く。';
const RED_TEXT = 'このカードは、相手のサイドの残り枚数が3枚以下のときにしか使えない。相手は相手自身の手札をすべてウラにして切り、山札の下にもどす。その後、相手は山札を3枚引く。';
const LILLIE_TEXT = '自分の手札をすべて山札にもどして切る。その後、山札を6枚引く。自分のサイドの残り枚数が6枚なら、引く枚数は8枚になる。サポートは、自分の番に1枚しか使えない。';
const SHUFFLE3_TEXT = '相手は相手自身の手札をすべて山札にもどして切る。その後、相手は山札を3枚引く。';
const BOTH3_TEXT = 'おたがいのプレイヤーは、それぞれ手札をすべて山札にもどして切る。その後、それぞれ山札を3枚引く。';

// ================= public side =================
const runtime = {
  record: c => c?._rec || null,
  energyUnits: c => (c.energyCards || []).map(e => [e.energyType]),
};
const mon = (id) => ({
  id, name: id, species: id, kind: 'pokemon', hp: 200, damage: 0,
  prizeCount: 1, attacks: [], energyCards: [],
});
const trainer = (id, mechanic, commands, text) => ({
  id, name: id, kind: 'trainer',
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: { mechanic, commands }, text },
});
const filler = (i) => trainer('filler' + i, 'VANILLA', [], '');
const fillers = n => Array.from({ length: n }, (_, i) => filler(i));
const strategy = (behind) => ({
  phase: 'mid', deck: 'balanced', profile: { energy: {} }, behind,
  objective: { priorities: { setup: 0.4, finish: 0.2 } }, line: null,
});
const rankPlay = ({ card, type, hand, deckCount = 30, oppHand, oppDiscard = [], behind = true }) => {
  const own = {
    id: 'ai', active: mon('mine'), bench: [], hand, discard: [], deckCount, prizes: 4,
  };
  const opponent = {
    id: 'you', active: mon('theirs'), bench: [], handCount: oppHand,
    discard: oppDiscard, deckCount: 30, prizes: 3,
  };
  return preparationRank({}, own, opponent,
    { type, cardId: card.id }, strategy(behind), runtime);
};

// P1: the opponent's hand size moves the value of a both-player reset.
// Pre-fix the term is the same flat value for 4 and 6 cards.
{
  const judge = trainer('judge', 'JUDGE', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'], JUDGE_TEXT);
  const hand = [judge, ...fillers(3)];
  const r6 = rankPlay({ card: judge, type: 'play_supporter', hand, oppHand: 6 });
  const r4 = rankPlay({ card: judge, type: 'play_supporter', hand, oppHand: 4 });
  assert.ok(r6 > r4, `P1: stronger opposing hand must raise the reset value (${r6} vs ${r4})`);
  console.log('PASS P1 public reset value follows the opposing hand size');
}
// P2: a both-player reset charges for my own cards beyond the redraw.
// UNFAIR is an Item, so no Supporter cost masks the term. Pre-fix the
// two hand sizes price identically once the draw term is off.
{
  const unfair = trainer('unfair', 'UNFAIR', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'], UNFAIR_TEXT);
  const small = rankPlay({ card: unfair, type: 'play_item', hand: [unfair, ...fillers(2)], deckCount: 2, oppHand: 6 });
  const large = rankPlay({ card: unfair, type: 'play_item', hand: [unfair, ...fillers(7)], deckCount: 2, oppHand: 6 });
  assert.ok(small > large + 8, `P2: resetting a large own hand must cost (${small} vs ${large})`);
  console.log('PASS P2 both-player reset charges the own hand it gives up');
}
// P3: an own-hand-only reset is not disruption: the opponent's hand
// size must not move its value at all. Pre-fix it collects the flat
// disruption bonus once the opponent holds 4+ cards.
{
  const lillie = trainer('lillie', 'LILLIE', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'], LILLIE_TEXT);
  const hand = [lillie, ...fillers(1)];
  const r2 = rankPlay({ card: lillie, type: 'play_supporter', hand, oppHand: 2 });
  const r7 = rankPlay({ card: lillie, type: 'play_supporter', hand, oppHand: 7 });
  assert.equal(r7, r2, `P3: own-hand reset must ignore the opposing hand (${r7} vs ${r2})`);
  console.log('PASS P3 own-hand reset earns no disruption value');
}
// P4: resetting a two-card hand into three fresh cards is a gift, not
// disruption; resetting five is worth far more. Pre-fix the gap is
// only the small flat bonus.
{
  const red = trainer('red', 'RED_CARD', ['RETURN_TO_DECK', 'DRAW'], RED_TEXT);
  const hand = [red, ...fillers(5)];
  const r5 = rankPlay({ card: red, type: 'play_item', hand, oppHand: 5 });
  const r2 = rankPlay({ card: red, type: 'play_item', hand, oppHand: 2 });
  assert.ok(r5 - r2 > 8, `P4: value must track the net cards removed (${r5} vs ${r2})`);
  console.log('PASS P4 public reset value tracks net cards removed');
}
// P5: a bottom return buries the hand; a shuffle can deal the same
// cards back. Same draw count, same opposing hand: bottom is worth
// more. Pre-fix both shapes price identically.
{
  const red = trainer('red', 'RED_CARD', ['RETURN_TO_DECK', 'DRAW'], RED_TEXT);
  const shuf = trainer('shuf', 'SHUFFLE_RESET', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'], SHUFFLE3_TEXT);
  const rB = rankPlay({ card: red, type: 'play_item', hand: [red, ...fillers(5)], oppHand: 6 });
  const rS = rankPlay({ card: shuf, type: 'play_item', hand: [shuf, ...fillers(5)], oppHand: 6 });
  assert.ok(rB > rS, `P5: bottom return must outprice a shuffle (${rB} vs ${rS})`);
  console.log('PASS P5 bottom return outprices a shuffle back');
}
// P6 (preservation): with a one-card opposing hand there is nothing
// to disrupt; the reset is worth nothing on either code path.
{
  const red = trainer('red', 'RED_CARD', ['RETURN_TO_DECK', 'DRAW'], RED_TEXT);
  const r1 = rankPlay({ card: red, type: 'play_item', hand: [red, ...fillers(5)], oppHand: 1 });
  assert.equal(r1, 0);
  console.log('PASS P6 nothing to disrupt in a one-card hand');
}

// ================= derivation unit checks =================
{
  const plan = (mechanic, commands) => ({ mechanic, commands });
  assert.deepEqual(handResetProfile(plan('RED_CARD', ['RETURN_TO_DECK', 'DRAW']), RED_TEXT),
    { scope: 'opponent', model: 'bottom', drawOpp: 3, drawMe: 0 });
  assert.deepEqual(handResetProfile(plan('JUDGE', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW']), JUDGE_TEXT),
    { scope: 'both', model: 'shuffle', drawOpp: 4, drawMe: 4 });
  assert.deepEqual(handResetProfile(plan('UNFAIR', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW']), UNFAIR_TEXT),
    { scope: 'both', model: 'shuffle', drawOpp: 2, drawMe: 5 });
  assert.deepEqual(handResetProfile(plan('LILLIE', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW']), LILLIE_TEXT),
    { scope: 'own', model: 'shuffle', drawOpp: 0, drawMe: 6 });
  // The shape comes from the wording, not the mechanic label.
  assert.deepEqual(handResetProfile(plan('ANY_LABEL', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW']), UNFAIR_TEXT),
    { scope: 'both', model: 'shuffle', drawOpp: 2, drawMe: 5 });
  assert.deepEqual(handResetProfile(plan('ANY_LABEL', ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW']), BOTH3_TEXT),
    { scope: 'both', model: 'shuffle', drawOpp: 3, drawMe: 3 });
  assert.equal(handResetProfile(plan('DRAW', ['DRAW']), '自分の山札を3枚引く。'), null);
  assert.equal(handResetProfile(null, JUDGE_TEXT), null);
  console.log('PASS U1 reset shape derived from commands and wording');
}

// ================= Pro side =================
const code = fs.readFileSync('ui/teacher-pro-worker.js', 'utf8');
const { proPrivateChoice, proDisruption } = Function('self',
  code + ';return {proPrivateChoice, proDisruption};')({});
const T = (id, rec, text) => ({ id, kind: 'trainer', rec, text });
const REDp = T('red', { mechanic: 'RED_CARD', commands: ['RETURN_TO_DECK', 'DRAW'] }, RED_TEXT);
const PAIRp = T('pair', { mechanic: 'FUTURE_PAIR', commands: ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'] }, UNFAIR_TEXT);
const BOTTOMp = T('bottom', { mechanic: 'FUTURE_BOTTOM', commands: ['RETURN_TO_DECK', 'DRAW'] }, RED_TEXT);
const BOTH3p = T('both3', { mechanic: 'FUTURE_BOTH3', commands: ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'] }, BOTH3_TEXT);
const LILLIEp = T('lillie', { mechanic: 'FUTURE_OWN', commands: ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'] }, LILLIE_TEXT);
const FILLERp = T('filler', { mechanic: 'VANILLA', commands: [] }, '');
const ENERGYp = { id: 'we', kind: 'energy', energyType: '水' };
const Ep = {
  getReferenceEffectRecord: c => (c && c.rec ? { mainPlan: c.rec, text: c.text } : null),
  printedDamageEstimate: a => {
    if (!a) return { damage: 0 };
    if (Number.isFinite(a.damage)) return { damage: a.damage };
    const m = /^(\d+)([×x+])?$/.exec(String(a.damage ?? '').trim());
    if (!m) return { damage: 0 };
    const base = Number(m[1]);
    return { damage: m[2] === '×' || m[2] === 'x' ? base * 5 : base };
  },
};
const Mp = (id, species, o = {}) => ({
  id, species, name: species, hp: o.hp ?? 200, damage: o.damage ?? 0,
  prizeCount: o.prizeCount ?? 1, attacks: o.attacks || [], energyCards: o.energyCards || [],
});
const pFillers = n => Array.from({ length: n }, (_, i) => ({ ...FILLERp, id: 'pf' + i }));
function proot(me, opp) {
  return {
    status: 'active', turnNumber: 5, turnPlayer: 'ai',
    players: [
      { id: 'ai', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...me },
      { id: 'you', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...opp },
    ],
  };
}
const pDeadline = () => performance.now() + 5000;
const ATKp = { type: 'attack_turn', attackIndex: 0 };
const playP = card => ({ type: 'play_item', cardId: card.id });
const playSupP = card => ({ type: 'play_supporter', cardId: card.id });

(async () => {
  // U2: the Pro descriptor is derived the same way, for any label.
  assert.deepEqual(proDisruption(Ep, REDp), { scope: 'opponent', model: 'bottom', drawOpp: 3, drawMe: 0 });
  assert.deepEqual(proDisruption(Ep, PAIRp), { scope: 'both', model: 'shuffle', drawOpp: 2, drawMe: 5 });
  assert.deepEqual(proDisruption(Ep, BOTH3p), { scope: 'both', model: 'shuffle', drawOpp: 3, drawMe: 3 });
  assert.equal(proDisruption(Ep, LILLIEp), null);
  assert.equal(proDisruption(Ep, FILLERp), null);
  console.log('PASS U2 pro reset descriptor derived from wording');

  // N1: a reset print the old table never heard of is judged from the
  // actual hand and redraw: it fires into a strong hand (attack Energy
  // plus a full set of draw supporters) and stays in hand against a
  // stalled one. Pre-fix the unknown label is invisible: always null.
  {
    const draw = T('draw', { mechanic: 'DRAW', commands: ['DRAW'] }, '');
    const me = { hand: [BOTH3p], active: Mp('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) };
    const menu = [ATKp, playP(BOTH3p)];
    const strong = proot(me, {
      active: Mp('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '50' }] }),
      hand: [ENERGYp, draw, { ...draw, id: 'draw2' }, { ...draw, id: 'draw3' }], deck: pFillers(6),
    });
    const got = await proPrivateChoice(strong, menu, ATKp, pDeadline(), 1, Ep);
    assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_disrupt');
    const stalled = proot(me, {
      active: Mp('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '50' }] }),
      hand: pFillers(4), deck: pFillers(6),
    });
    assert.equal(await proPrivateChoice(stalled, menu, ATKp, pDeadline(), 1, Ep), null);
    console.log('PASS N1 unknown-label reset judged from the actual hand');
  }
  // N2: with two reset shapes available, the one whose redraw is
  // weaker wins — the same scene as #544 S2b, but both prints carry
  // labels the old table never listed, and the shapes come from the
  // wording (bottom/3 vs both-shuffle/5-and-2).
  {
    const oppActive = Mp('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '180' }] });
    const deck = [...pFillers(3), ENERGYp, ...pFillers(6)];
    const g = proot(
      { hand: [BOTTOMp, PAIRp], active: Mp('ma', 'mine', { hp: 300, attacks: [{ cost: ['水'], damage: '50' }] }) },
      { active: oppActive, hand: [ENERGYp, ...pFillers(3)], deck });
    const menu = [ATKp, playP(BOTTOMp), playP(PAIRp)];
    const got = await proPrivateChoice(g, menu, ATKp, pDeadline(), 1, Ep);
    assert.equal(got?.action, menu[2]); assert.equal(got?.reason, 'private_disrupt');
    console.log('PASS N2 reset type chosen by the redraw it deals (general labels)');
  }
  // N3 (preservation): an own-hand-only reset as the incumbent play is
  // never confirmed as disruption, however strong the opposing hand.
  {
    const lilliePlay = playSupP(LILLIEp);
    const g = proot(
      { hand: [LILLIEp], active: Mp('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) },
      {
        active: Mp('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '120' }] }),
        hand: [ENERGYp, ...pFillers(3)], deck: pFillers(6),
      });
    assert.equal(await proPrivateChoice(g, [lilliePlay, ATKp], lilliePlay, pDeadline(), 1, Ep), null);
    console.log('PASS N3 own-hand reset never confirmed as disruption');
  }
  console.log('PASS ai-disruption-eval-general');
})().catch(e => { console.error(e); process.exitCode = 1; });
