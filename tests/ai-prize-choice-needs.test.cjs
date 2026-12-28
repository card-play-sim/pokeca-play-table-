'use strict';
// Scene tests for need-based prize selection (2026-12-28 base audit H11).
//
// The hole: taking prizes had no policy. The public baseline returned the
// first enumerated slot combination unconditionally, and the Pro worker
// priced the actual prize cards by kind alone (evolution +3 / Energy +2 /
// Pokemon +1.5 / other +1, -0.4 per copy already in hand) without looking
// at what the position is missing — a surplus third copy of an evolution
// outscored the Energy that completed the Active's attack, and a needed
// draw supporter lost to an evolution with no target on the field.
//
// The fix prices a prize card by need, in general form (no card names):
// an evolution a field Pokemon is still waiting for and the hand cannot
// already supply, the Energy that pays an attack's last missing cost, a
// Basic that starts a line the deck can grow, a draw/search trainer while
// the hand is thin. The Pro side reads the actual prize cards from the
// private root. The public side may only use public information: prizes
// an effect already turned face-up (the observation's faceUpPrizes carry
// only {name, officialCardId}, resolved through the player's own deck
// profile / reference records) and, for face-down slots, the average
// need over the cards not yet accounted for (profile inventory minus
// hand / field / discard / face-up prizes). Hidden prize identities are
// never read on the public side. Cards filling no current need share one
// floor value, so a position without needs keeps the legacy choice.
const assert = require('node:assert/strict');
const fs = require('node:fs');

let failures = 0;
function scene(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function')
      return r.then(() => console.log('PASS', name),
        e => { failures++; console.error('FAIL', name, '-', e.message); });
    console.log('PASS', name);
  } catch (e) { failures++; console.error('FAIL', name, '-', e.message); }
}

// ---------------------------------------------------------------- public
const { chooseBaseline } = require('../engine/pokeca_ai_baseline_policy.cjs');
const take = (...slots) => ({ type: 'take_prizes', slots });
function prizeObs(me, count = 1) {
  return {
    status: 'active', turnPlayer: 'ai', turnNumber: 5,
    pendingPrizeSelection: { playerId: 'ai', count },
    players: [
      { id: 'ai', prizes: 3, hand: [], active: null, bench: [], discard: [], ...me },
      { id: 'you', prizes: 3, hand: [], active: { id: 'y', hp: 200, damage: 0, attacks: [] }, bench: [], discard: [] },
    ],
  };
}
const W = id => ({ id, kind: 'energy', energyType: '水', name: '基本水エネルギー' });

// B1: a face-up prize holds the evolution the Active is waiting for, in
// the last slot. The old policy took slot 0 (a face-up junk trainer).
scene('B1 public takes the face-up evolution its Active is waiting for', () => {
  const g = prizeObs({
    active: { id: 'a', species: 'base', name: 'base', hp: 100, damage: 0, energyCards: [W('e0')], attacks: [{ cost: ['水'], damage: '30' }] },
    faceUpPrizes: [{ name: 'junk', officialCardId: 'T1' }, null, { name: 'evo', officialCardId: 'E1' }],
    strategyDeckProfile: {
      size: 60, evolutionLines: { base: 2 },
      inventory: [
        { print: 'T1', kind: 'trainer', name: 'junk', count: 4 },
        { print: 'E1', kind: 'pokemon', name: 'evo', from: 'base', hp: 200, power: 150, count: 2 },
        { print: 'W1', kind: 'energy', name: '基本水エネルギー', energyType: '水', count: 10 },
        { print: 'B1', kind: 'pokemon', name: 'base', basic: true, hp: 100, power: 30, count: 3 },
      ],
    },
  });
  const menu = [take(0), take(1), take(2)];
  assert.equal(chooseBaseline({ observation: g, legalActions: menu }), menu[2]);
});

// B2: nothing is face-up and there is no deck profile to price the
// unknown pool with — the legacy first combination stands.
scene('B2 public keeps the first combination when nothing is known or needed', () => {
  const g = prizeObs({
    active: { id: 'a', species: 'base', name: 'base', hp: 100, damage: 0, energyCards: [], attacks: [{ cost: ['水'], damage: '30' }] },
    faceUpPrizes: [null, null],
  });
  const menu = [take(0), take(1)];
  assert.equal(chooseBaseline({ observation: g, legalActions: menu }), menu[0]);
});

// B3: the only face-up prize is a junk trainer, while the unaccounted
// pool is rich in the evolution the Active is waiting for. Probability
// over the remaining composition beats the known junk card.
scene('B3 public prefers a face-down slot when the unknown pool holds the needed evolution', () => {
  const g = prizeObs({
    active: { id: 'a', species: 'base', name: 'base', hp: 100, damage: 0, energyCards: [], attacks: [{ cost: ['炎'], damage: '30' }] },
    faceUpPrizes: [{ name: 'junk', officialCardId: 'T1' }, null],
    strategyDeckProfile: {
      size: 60, evolutionLines: { base: 4 },
      inventory: [
        { print: 'T1', kind: 'trainer', name: 'junk', count: 4 },
        { print: 'E1', kind: 'pokemon', name: 'evo', from: 'base', hp: 200, power: 150, count: 4 },
        { print: 'W1', kind: 'energy', name: '基本水エネルギー', energyType: '水', count: 8 },
        { print: 'B1', kind: 'pokemon', name: 'base', basic: true, hp: 100, power: 30, count: 3 },
      ],
    },
  });
  const menu = [take(0), take(1)];
  assert.equal(chooseBaseline({ observation: g, legalActions: menu }), menu[1]);
});

// B4: taking two prizes with no information at all — the first
// combination stands, exactly as before.
scene('B4 public keeps the first combination for a two-prize take with no information', () => {
  const g = prizeObs({
    active: { id: 'a', species: 'base', name: 'base', hp: 100, damage: 0, energyCards: [], attacks: [{ cost: ['水'], damage: '30' }] },
    faceUpPrizes: [null, null, null],
  }, 2);
  const menu = [take(0, 1), take(0, 2), take(1, 2)];
  assert.equal(chooseBaseline({ observation: g, legalActions: menu }), menu[0]);
});

// ------------------------------------------------------------------- pro
const code = fs.readFileSync('ui/teacher-pro-worker.js', 'utf8');
const choose = Function('self', code + ';return proPrivateChoice;')({});
const E = {
  getReferenceEffectRecord: c => (c && c.rec ? { mainPlan: c.rec } : null),
  printedDamageEstimate: a => {
    if (!a) return { damage: 0 };
    if (Number.isFinite(a.damage)) return { damage: a.damage };
    const m = /^(\d+)([×x+])?$/.exec(String(a.damage ?? '').trim());
    if (!m) return { damage: 0 };
    const base = Number(m[1]);
    return { damage: m[2] === '×' || m[2] === 'x' ? base * 5 : m[2] === '+' ? base + (a.plan?.bonus ?? 0) : base };
  },
};
const M = (id, species, o = {}) => ({
  id, species, name: species, hp: o.hp ?? 200, damage: o.damage ?? 0,
  prizeCount: o.prizeCount ?? 1, attacks: o.attacks || [], energyCards: o.energyCards || [],
});
const FILLER = { id: 'f0', kind: 'trainer', name: 'filler' };
const fillers = n => Array.from({ length: n }, (_, i) => ({ ...FILLER, id: 'f' + i }));
function proRoot(me, opp) {
  return {
    status: 'active', turnNumber: 5, turnPlayer: 'ai',
    pendingPrizeSelection: { playerId: 'ai', count: 1 },
    players: [
      { id: 'ai', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...me },
      { id: 'you', hand: [], deck: [], prizeCards: [], prizes: 3, active: null, bench: [], ...opp },
    ],
  };
}
const deadline = () => performance.now() + 5000;

// P1: the hand already holds two copies of the evolution for the single
// bench target, so the prize copy is surplus; the other prize is the
// Energy that completes the Active's attack. Kind scoring took the
// evolution (3 - 2*0.4 = 2.2 over Energy 2).
scene('P1 pro takes the Energy that completes its attack over a surplus evolution', async () => {
  const evoX = id => ({ id, name: 'evoX', kind: 'pokemon', evolvesFrom: 'base', attacks: [{ cost: ['無色'], damage: '100' }] });
  const g = proRoot({
    hand: [evoX('hx1'), evoX('hx2')],
    active: M('ma', 'amon', { attacks: [{ cost: ['水', '水'], damage: '120' }], energyCards: [W('ae')] }),
    bench: [M('mb', 'base')],
    prizeCards: [evoX('px'), W('pe')], prizeSlots: ['px', 'pe'], prizes: 2,
    deck: fillers(6),
  }, { active: M('oa', 'foe') });
  const menu = [take(0), take(1)];
  const got = await choose(g, menu, menu[0], deadline(), 1, E);
  assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_prize_choice');
});

// P2: the only remaining copy of the evolution that unlocks a developed
// bench attacker is in the prizes; the other prize is Energy nothing on
// the field can use. The need-based choice agrees with the old one here.
scene('P2 pro still takes the needed evolution when it is the last copy', async () => {
  const evoY = { id: 'py', name: 'evoY', kind: 'pokemon', evolvesFrom: 'base2', attacks: [{ cost: ['無色', '無色'], damage: '180' }] };
  const fire = id => ({ id, kind: 'energy', energyType: '炎', name: '基本炎エネルギー' });
  const g = proRoot({
    hand: [],
    active: M('ma', 'amon', { attacks: [{ cost: ['炎'], damage: '60' }], energyCards: [fire('ae')] }),
    bench: [M('mb2', 'base2', { energyCards: [fire('be1'), fire('be2')] })],
    prizeCards: [W('pe'), evoY], prizeSlots: ['pe', 'py'], prizes: 2,
    deck: fillers(6),
  }, { active: M('oa', 'foe') });
  const menu = [take(0), take(1)];
  const got = await choose(g, menu, menu[0], deadline(), 1, E);
  assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_prize_choice');
});

// P3: an evolution with no target on the field, against a draw supporter
// while the hand is nearly empty. Kind scoring took the evolution
// (Pokemon 1.5 over trainer 1).
scene('P3 pro takes the draw supporter it needs over an evolution with no target', async () => {
  const drawSup = { id: 'pd', name: 'drawsup', kind: 'trainer', rec: { mechanic: 'DRAW_CARDS', commands: ['DRAW'], amount: 3 } };
  const evoZ = { id: 'pz', name: 'evoZ', kind: 'pokemon', evolvesFrom: 'base3', attacks: [{ cost: ['無色'], damage: '90' }] };
  const g = proRoot({
    hand: [{ ...FILLER, id: 'hf' }],
    active: M('ma', 'amon', { attacks: [{ cost: ['炎'], damage: '60' }] }),
    bench: [],
    prizeCards: [evoZ, drawSup], prizeSlots: ['pz', 'pd'], prizes: 2,
    deck: fillers(6),
  }, { active: M('oa', 'foe') });
  const menu = [take(0), take(1)];
  const got = await choose(g, menu, menu[0], deadline(), 1, E);
  assert.equal(got?.action, menu[1]); assert.equal(got?.reason, 'private_prize_choice');
});

Promise.resolve().then(() => setTimeout(() => {
  if (failures) { console.error(failures + ' scene(s) failed'); process.exit(1); }
  console.log('all prize-choice scenes passed');
}, 50));
