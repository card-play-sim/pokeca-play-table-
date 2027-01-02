'use strict';
// Scene tests for base-audit hole H9: three judgment points still
// read the PRINTED retreat cost (record facts) instead of the
// effective cost the runtime folds onto the field card
// (card.retreatCost reflects Abilities like SKYLINE, Tools and
// field effects), and the promotion exposure check compared the
// opponent's raw printed damage against the replacement's remaining
// HP without passing through weakness/resistance against that
// replacement. PR #498 fixed the engine side of the Skyline
// incident; these are the evaluation-side remainders.
//
// The fix is general-form only (no card names): every retreat-cost
// read goes through the single effective reader (retreatCostOf),
// and the exposure reply goes through estimateDamageAgainst aimed
// at the replacement itself.
const assert = require('node:assert/strict');
const {
  retreatRankValue, retreatReleaseValue, avoidRedundantControlAttachment, preservePublicSplashRoleAttachment,
} = require('../engine/pokeca_ai_strategy.cjs');

const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
const expired = () => false;

// ------------------------------------------------------------------
// A: promotion exposure (retreatRankValue). The opponent's Active
// hits for a raw 100 (or 160). A replacement that is weak to the
// attack type actually takes double and must be priced as exposed;
// one with resistance actually survives a hit the raw number says
// kills it. Before the fix both were judged on the raw number, so
// the weak/resistant scores equalled the neutral score.
// ------------------------------------------------------------------
{
  const runtime = { energyUnits, record: c => c };
  const strat = { profile: { energy: {} }, objective: { priorities: { setup: 0.33, finish: 0.33 } } };
  const mon = (name, o = {}) => ({
    id: name, name, species: name, kind: 'pokemon',
    hp: o.hp ?? 150, damage: 0, prizeCount: o.prizes ?? 1,
    types: o.types || ['水'], energyCards: o.energy || [{ energyType: '炎' }],
    attacks: o.attacks || [{ damage: 50, cost: ['炎'], plan: { mechanic: 'VANILLA_DAMAGE' } }],
    weakness: o.weakness ?? null, resistance: o.resistance ?? null,
  });
  const own = { id: 'ai', active: mon('タテ役'), bench: [], prizes: 6, hand: [] };
  const foeWith = dmg => ({
    id: 'opp', prizes: 6, hand: [], handCount: 4, bench: [],
    active: mon('相手エース', {
      hp: 300, prizes: 2, types: ['炎'],
      attacks: [{ damage: dmg, cost: ['炎'], plan: { mechanic: 'VANILLA_DAMAGE' } }],
    }),
  });
  const foe = foeWith(100), foe160 = foeWith(160);
  const state = { turnNumber: 5, players: [own, foe] };
  const rank = (rep, f = foe) => retreatRankValue(own, f, strat, runtime, rep, 0, state);

  const neutral = mon('中立', { hp: 150 });
  const weak = mon('弱点持ち', { hp: 150, weakness: { types: ['炎'], value: '×2' } });
  assert.equal(rank(weak), rank(neutral) - 8,
    'A1: a replacement weak to the reply is priced as knocked out by it');
  console.log('PASS A1 exposure passes through weakness');

  const neutral2 = mon('中立その2', { hp: 150 });
  const resist = mon('抵抗持ち', { hp: 150, resistance: { types: ['炎'], value: '-30' } });
  assert.equal(rank(resist, foe160), rank(neutral2, foe160) + 8,
    'A2: resistance is credited, so a survivable promotion is not priced as a loss');
  console.log('PASS A2 exposure passes through resistance');

  // Preservation: a plain hit that already KOs on the raw number is
  // penalised before and after; a bulky weak replacement that even
  // the doubled hit cannot KO is not penalised either way.
  const thin = mon('薄い', { hp: 90 });
  assert.equal(rank(thin), rank(neutral) - 8,
    'A3 (preservation): a raw-number knockout stays penalised');
  const bulkyWeak = mon('分厚い弱点', { hp: 250, weakness: { types: ['炎'], value: '×2' } });
  const bulky = mon('分厚い', { hp: 250 });
  assert.equal(rank(bulkyWeak), rank(bulky),
    'A4 (preservation): doubled damage that still cannot KO earns no penalty');
  console.log('PASS A3/A4 exposure preservation');
  // The blanket promotion-rank penalty introduced a measured regression.
  // Retain the previous cost accounting and instead withhold the release
  // bonus for a manual attachment that cannot open a useful attack.
  const inert=mon('攻撃不能',{hp:250,energy:[],attacks:[{damage:120,cost:['超','炎'],plan:{mechanic:'VANILLA_DAMAGE'}}]});
  const ready=mon('攻撃可能',{hp:250,attacks:[{damage:120,cost:['炎'],plan:{mechanic:'VANILLA_DAMAGE'}}]});
  const paid=(rep,f=foe)=>retreatRankValue(own,f,strat,runtime,rep,1,state);
  assert.equal(paid(inert),rank(inert)-16);
  assert.equal(paid(ready),rank(ready)-16);
  assert.equal(paid(inert,foe160),rank(inert,foe160)-16);
  own.active.retreatCost=2;own.bench=[inert];
  assert.equal(retreatReleaseValue(own,foe,strat,runtime,own.active,state,1),0,'no release credit for unready bench');
  own.bench=[ready];
  assert(retreatReleaseValue(own,foe,strat,runtime,own.active,state,1)>0,'credit reachable meaningful attack');
  console.log('PASS targeted retreat release credit without broad rank penalty');

}

// ------------------------------------------------------------------
// B: preservePublicSplashRoleAttachment priced the bench Pokemon's
// retreat payability from the printed cost. With an aura folding
// the effective cost down (printed 2, effective 0, one Energy
// attached) the role qualifies and the redirect evaluation must
// proceed; with an effect raising the cost (printed 0, effective
// 2, one Energy) it must bail at the gate. Proceeding is observed
// through the transition preview the function only reaches after
// the gate.
// ------------------------------------------------------------------
{
  const build = (folded, printed) => {
    const calls = { transition: 0 };
    const runtime = {
      energyUnits, record: c => c._rec || null,
      previewAIAttack: () => ({ exact: false }),
      previewAITransition: () => { calls.transition++; return { stub: true }; },
      previewAITerminal: () => ({}),
      publicCounterTransferReady: () => false,
      preflight: () => ({ handled: true, errors: [] }),
      previewAIReplyThreat: () => 'no_direct_win_found',
    };
    const old = {
      id: 'splash', name: '飛び散り役', species: '飛び散り役', kind: 'pokemon',
      hp: 120, damage: 0, prizeCount: 1, basic: true, retreatCost: folded,
      energyCards: [{ energyType: '炎' }],
      _rec: {
        facts: { basic: true, retreatCost: printed }, abilities: [],
        attacks: [{ damage: 30, cost: ['無色'], plan: { mechanic: 'VANILLA_DAMAGE' } }],
      },
    };
    const active = {
      id: 'act', name: 'バトル場', species: 'バトル場', kind: 'pokemon',
      hp: 200, damage: 0, prizeCount: 1, energyCards: [],
      _rec: {
        facts: {}, abilities: [],
        attacks: [{ damage: 0, cost: [], plan: { mechanic: 'ATTACK_SPLASH_DAMAGE', commands: ['DAMAGE'] } }],
      },
    };
    const foeActive = { id: 'foe', name: '相手場', kind: 'pokemon', hp: 200, damage: 0, energyCards: [], _rec: { facts: {}, abilities: [], attacks: [] } };
    const energy = { kind: 'energy', energyType: '炎' };
    const own = { id: 'ai', active, bench: [old], hand: [energy], prizes: 6, discard: [] };
    const foe = { id: 'opp', active: foeActive, bench: [], hand: [], prizes: 6, discard: [] };
    const g = { turnPlayer: 'ai', turnNumber: 5, referenceEffectValidation: true, players: [own, foe] };
    const normal = { type: 'attach_energy', target: 0, cardIndex: 0 };
    const splash = { type: 'attack_turn', attackIndex: 0 };
    const input = { observation: g, legalActions: [normal, splash] };
    return { result: preservePublicSplashRoleAttachment(input, normal, runtime, expired), calls, normal };
  };

  const b1 = build(0, 2);
  assert.equal(b1.result, b1.normal, 'B1: no redirect is invented, the normal attachment stands');
  assert.equal(b1.calls.transition, 1,
    'B1: effective cost 0 (aura) qualifies the splash role despite printed cost 2');
  console.log('PASS B1 splash role follows the effective (lowered) retreat cost');

  const b2 = build(2, 0);
  assert.equal(b2.result, b2.normal, 'B2: the normal attachment stands');
  assert.equal(b2.calls.transition, 0,
    'B2: effective cost 2 (raised) disqualifies the role despite printed cost 0');
  console.log('PASS B2 splash role follows the effective (raised) retreat cost');

  const b3 = build(1, 1);
  assert.equal(b3.calls.transition, 1,
    'B3 (preservation): printed equals effective, the role qualifies as before');
  console.log('PASS B3 splash role preservation');
}

// ------------------------------------------------------------------
// C: avoidRedundantControlAttachment only fires for a free-retreat
// item-lock Active, but it read the printed cost. An aura making
// the retreat free (printed 2, effective 0) must let the redundant
// attachment be redirected to the lock attack; an effect raising
// the cost (printed 0, effective 1) must keep the attachment,
// because that Energy is exactly what the retreat needs.
// ------------------------------------------------------------------
{
  const runtime = {
    energyUnits, record: c => c,
    previewAITerminal: () => ({ reply: { turnNumber: 3, referenceItemLock: [{ playerId: 'b', turnNumber: 3 }] } }),
    previewAIReplyThreat: () => 'no_direct_win_found',
  };
  const profile = { size: 60, energy: { '超': 4 }, evolutionLines: {}, attackRoutes: [] };
  const lockCard = (folded, printed) => ({
    id: `lock-${folded}-${printed}`, name: 'ロック役', species: 'ロック役', kind: 'pokemon',
    basic: true, hp: 250, damage: 0, prizeCount: 1,
    retreatCost: folded, facts: { retreatCost: printed }, energyCards: [], abilities: [],
    attacks: [{ damage: 10, cost: [], plan: { mechanic: 'ITEM_LOCK' } }],
  });
  const build = active => {
    const own = { id: 'a', active, bench: [], prizes: 6, hand: [{ kind: 'energy', energyType: '超' }], discard: [], strategyDeckProfile: profile };
    const foe = { id: 'b', active: { id: 'foe', name: '相手', kind: 'pokemon', hp: 250, damage: 0, energyCards: [], attacks: [] }, bench: [], hand: [], discard: [], prizes: 6 };
    const g = { status: 'active', turnPlayer: 'a', turnNumber: 2, referenceEffectValidation: true, players: [own, foe] };
    const attach = { type: 'attach_energy', target: 'active', cardIndex: 0 };
    const attackLock = { type: 'attack_turn', attackIndex: 0 };
    return { input: { observation: g, legalActions: [attach, attackLock] }, attach, attackLock };
  };
  const run = (folded, printed) => {
    const scene = build(lockCard(folded, printed));
    return { ...scene, result: avoidRedundantControlAttachment(scene.input, scene.attach, runtime, expired) };
  };

  const c1 = run(0, 2);
  assert.equal(c1.result, c1.attackLock,
    'C1: aura-free retreat makes the attachment redundant even at printed cost 2');
  console.log('PASS C1 redundant control attachment follows the effective (lowered) cost');

  const c2 = run(1, 0);
  assert.equal(c2.result, c2.attach,
    'C2: a raised effective cost keeps the attachment the retreat needs');
  console.log('PASS C2 redundant control attachment follows the effective (raised) cost');

  const c3 = run(0, 0);
  assert.equal(c3.result, c3.attackLock,
    'C3 (preservation): printed and effective free retreat redirects as before');
  const c4 = run(2, 2);
  assert.equal(c4.result, c4.attach,
    'C3 (preservation): a genuinely costly retreat keeps the attachment');
  console.log('PASS C3 redundant control attachment preservation');
}

console.log('PASS ai-retreat-cost-effective');
