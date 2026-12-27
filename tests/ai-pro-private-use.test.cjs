'use strict';
// Scene tests for the widened private-information use in proPrivateChoice:
// disruption judged from the actual hand contents and the actual redraw,
// reply checks before a committed attack, and finishing into a known hand.
// Every scene is built so the pre-fix worker makes the weaker choice (or no
// private choice at all); see fix-pro-private-report.md for the mapping.
const fs = require('node:fs'), assert = require('node:assert/strict');
const code = fs.readFileSync('ui/teacher-pro-worker.js', 'utf8');
const choose = Function('self', code + ';return proPrivateChoice;')({});

const T = (id, rec) => ({ id, kind: 'trainer', rec });
const RED = T('red', { mechanic: 'RED_CARD', commands: ['RETURN_TO_DECK', 'DRAW'] });
const JUDGE = T('judge', { mechanic: 'JUDGE', commands: ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'] });
const UNFAIR = T('unfair', { mechanic: 'UNFAIR', commands: ['RETURN_TO_DECK', 'SHUFFLE_DECK', 'DRAW'] });
const HEAL = T('heal', { mechanic: 'HEAL_DAMAGE', commands: ['HEAL_DAMAGE'], amount: 120 });
const FILLER = T('filler', { mechanic: 'VANILLA', commands: [] });
const ENERGY = { id: 'we', kind: 'energy', energyType: '水' };
const E = { getReferenceEffectRecord: c => (c && c.rec ? { mainPlan: c.rec } : null) };
const M = (id, species, o = {}) => ({
  id, species, name: species, hp: o.hp ?? 200, damage: o.damage ?? 0,
  prizeCount: o.prizeCount ?? 1, attacks: o.attacks || [], energyCards: o.energyCards || [],
});
const fillers = n => Array.from({ length: n }, (_, i) => ({ ...FILLER, id: 'f' + i }));
function root(me, opp) {
  return {
    status: 'active', turnNumber: 5, turnPlayer: 'ai',
    players: [
      { id: 'ai', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...me },
      { id: 'you', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...opp },
    ],
  };
}
const deadline = () => performance.now() + 5000;
const ATK = { type: 'attack_turn', attackIndex: 0 };
const play = card => ({ type: 'play_item', cardId: card.id });
const playSup = card => ({ type: 'play_supporter', cardId: card.id });

(async () => {
  // S1: disruption fires because the actual hand is strong — a moderate
  // attack unlocked by its Energy plus a full set of draw supporters that
  // rebuild next turn — and the known redraw (bottom return: the current
  // deck top) holds none of it. Judged on damage alone this hand is quiet.
  {
    const oppActive = M('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '50' }] });
    const draw = T('draw', { mechanic: 'DRAW', commands: ['DRAW'] });
    const me = { hand: [RED], active: M('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) };
    const withKey = root(me, {
      active: oppActive, hand: [ENERGY, draw, { ...draw, id: 'draw2' }, { ...draw, id: 'draw3' }], deck: fillers(6),
    });
    const menu = [ATK, play(RED)];
    const got = await choose(withKey, menu, ATK, deadline(), 1, E);
    assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_disrupt');
    const stalled = root(me, {
      active: oppActive, hand: fillers(4), deck: fillers(6),
    });
    assert.equal(await choose(stalled, menu, ATK, deadline(), 1, E), null);
    console.log('PASS S1 disruption judged from actual hand contents');
  }
  // S2a: a disruption the public policy picked is vetoed when the known
  // redraw keeps their threat (their hand is weak, the deck top is loaded).
  {
    const oppActive = M('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '120' }] });
    const judgePlay = playSup(JUDGE);
    const g = root(
      { hand: [JUDGE], active: M('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) },
      { active: oppActive, hand: fillers(4), deck: [ENERGY, ...fillers(6)] });
    const menu = [judgePlay, ATK];
    const got = await choose(g, menu, judgePlay, deadline(), 1, E);
    assert.equal(got?.action, ATK); assert.equal(got?.reason, 'private_keep_hand');
    console.log('PASS S2a weak-hand disruption vetoed from the known redraw');
  }
  // S2b: with two disruption shapes available, the one whose redraw is
  // weaker wins — here the smaller asymmetric redraw beats the larger one
  // because the key Energy sits at the depth only the larger redraw reaches.
  {
    const oppActive = M('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '180' }] });
    const deck = [...fillers(3), ENERGY, ...fillers(6)];
    const g = root(
      { hand: [RED, UNFAIR], active: M('ma', 'mine', { hp: 300, attacks: [{ cost: ['水'], damage: '50' }] }) },
      { active: oppActive, hand: [ENERGY, ...fillers(3)], deck });
    const menu = [ATK, play(RED), play(UNFAIR)];
    const got = await choose(g, menu, ATK, deadline(), 1, E);
    assert.equal(got?.action, menu[2]); assert.equal(got?.reason, 'private_disrupt');
    console.log('PASS S2b disruption type chosen by the redraw it deals');
  }
  // S2c: an asymmetric both-player reset is confirmed from the contents
  // (previously this mechanic was not recognized by the private choice).
  {
    const oppActive = M('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '120' }] });
    const unfairPlay = play(UNFAIR);
    const g = root(
      { hand: [UNFAIR], active: M('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) },
      { active: oppActive, hand: [ENERGY, ...fillers(3)], deck: fillers(8) });
    const menu = [unfairPlay, ATK];
    const got = await choose(g, menu, unfairPlay, deadline(), 1, E);
    assert.equal(got?.action, unfairPlay); assert.equal(got?.reason, 'private_disrupt');
    console.log('PASS S2c asymmetric reset confirmed from actual contents');
  }
  // S3: my knockout walks into a counter that only their hand enables —
  // reset the hand first. If the redraw keeps the counter, accept instead.
  {
    const myActive = M('ma', 'mine', { hp: 130, prizeCount: 2, attacks: [{ cost: ['水'], damage: '150' }] });
    const oppBench = M('ob', 'base2', { hp: 200 });
    const counter = [
      { id: 'evo2', kind: 'pokemon', evolvesFrom: 'base2', attacks: [{ cost: ['水'], damage: '200' }] },
      ENERGY, ...fillers(2),
    ];
    const me = { hand: [RED], active: myActive, prizes: 2 };
    const opp = { active: M('oa', 'base', { hp: 140 }), bench: [oppBench], hand: counter, prizes: 3 };
    const menu = [ATK, play(RED)];
    const g = root(me, { ...opp, deck: fillers(6) });
    const got = await choose(g, menu, ATK, deadline(), 1, E);
    assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_strip_reply');
    const kept = root(me, { ...opp, deck: [counter[0], counter[1], ...fillers(4)] });
    assert.equal(await choose(kept, menu, ATK, deadline(), 1, E), null);
    console.log('PASS S3 counter stripped only when the redraw removes it');
  }
  // S4: the target survives through a known heal — strip the heal first.
  // A second heal waiting in the redraw defeats the strip.
  {
    const myActive = M('ma', 'mine', { hp: 200, attacks: [{ cost: ['水'], damage: '120' }] });
    const me = { hand: [RED], active: myActive };
    const opp = { active: M('oa', 'base', { hp: 200 }), hand: [HEAL, ...fillers(2)], prizes: 3 };
    const menu = [ATK, play(RED)];
    const g = root(me, { ...opp, deck: fillers(6) });
    const got = await choose(g, menu, ATK, deadline(), 1, E);
    assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_strip_reply');
    const kept = root(me, { ...opp, deck: [{ ...HEAL, id: 'heal2' }, ...fillers(5)] });
    assert.equal(await choose(kept, menu, ATK, deadline(), 1, E), null);
    console.log('PASS S4 known heal stripped before the finishing attack');
  }
  // S5: passing on a prepared board finishes only when the known hand —
  // here the weak hand left after a disruption — holds no counter.
  {
    const myActive = M('ma', 'mine', { hp: 130, attacks: [{ cost: ['水'], damage: '150' }] });
    const end = { type: 'end_turn' };
    const menu = [end, ATK];
    const weak = root(
      { active: myActive, prizes: 2 },
      { active: M('oa', 'base', { hp: 140 }), hand: fillers(2), deck: fillers(6), prizes: 3 });
    const got = await choose(weak, menu, end, deadline(), 1, E);
    assert.equal(got?.action, ATK); assert.equal(got?.reason, 'private_finish');
    const counter = [
      { id: 'evo2', kind: 'pokemon', evolvesFrom: 'base2', attacks: [{ cost: ['水'], damage: '200' }] },
      ENERGY,
    ];
    const strong = root(
      { active: myActive, prizes: 2 },
      {
        active: M('oa', 'base', { hp: 140 }), bench: [M('ob', 'base2', { hp: 200 })],
        hand: counter, deck: fillers(6), prizes: 3,
      });
    assert.equal(await choose(strong, menu, end, deadline(), 1, E), null);
    console.log('PASS S5 finish committed only into a hand with no answer');
  }
  // S6: the known deck top gates the disruption both ways. When the redraw
  // would hand the same key card straight back, the disruption is saved;
  // when the top card completes their hand but the redraw loses the piece
  // it pairs with, the disruption fires before they draw it.
  {
    const me = { hand: [RED], active: M('ma', 'mine', { attacks: [{ cost: ['水'], damage: '50' }] }) };
    const menu = [ATK, play(RED)];
    const strongActive = M('oa', 'base', { hp: 300, attacks: [{ cost: ['水'], damage: '180' }] });
    const returned = root(me, {
      active: strongActive, hand: [ENERGY, ...fillers(2)], deck: [ENERGY, ...fillers(6)],
    });
    assert.equal(await choose(returned, menu, ATK, deadline(), 1, E), null);
    const oppBench = M('ob', 'base2', { hp: 200 });
    const evo = { id: 'evo', kind: 'pokemon', evolvesFrom: 'base2', attacks: [{ cost: ['水'], damage: '120' }] };
    const reachable = root(me, {
      active: M('oa', 'front', { hp: 300 }), bench: [oppBench],
      hand: [evo, ...fillers(2)], deck: [ENERGY, ...fillers(6)],
    });
    const got = await choose(reachable, menu, ATK, deadline(), 1, E);
    assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_disrupt');
    const buried = root(me, {
      active: M('oa', 'front', { hp: 300 }), bench: [oppBench],
      hand: [evo, ...fillers(2)], deck: [...fillers(6), ENERGY, ...fillers(3)],
    });
    assert.equal(await choose(buried, menu, ATK, deadline(), 1, E), null);
    console.log('PASS S6 known top card gates the disruption both ways');
  }
  console.log('PASS ai-pro-private-use');
})().catch(e => { console.error(e); process.exitCode = 1; });
