'use strict';
// Scene tests for the gust pre-fetch readiness fix (diagnosis
// 2026-12-29, "ラムダでボスをほとんど毎回持ってくる問題").
//
// The #555 pre-fetch bonus priced a Boss's Orders by the line's
// top printed damage: a Basic of the line standing on the field
// was enough for the full bonus, whether or not any attacker of
// that line could actually attack by the turn the fetched card
// can first be played. In real matches the finisher therefore
// ranked first (or a point behind first) in almost every search,
// and in most of those matches it was never played at all.
//
// The fix is general-form only (no card names): the damage the
// bonus may use is limited to routes that can actually attack by
// that first playable turn — ready now, or one evolution step
// away with the evolution card in hand and at most one Energy
// short (one hand attachment). The target must also clear a
// floor on the same value ruler the gust choice itself uses
// (#552, gustTargetProfile), so a jobless low-HP Basic is not a
// concrete target however easy it is to knock out. A completed
// attacker with a target waiting keeps the fetch first.
const assert = require('node:assert/strict');
const { rankSearchPool } = require('../engine/pokeca_ai_strategy.cjs');

const record = c => c._rec || null;
const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
const mon = (name, o = {}) => ({
  id: o.id || name, name, species: name, kind: 'pokemon',
  hp: o.hp ?? 100, damage: o.damage || 0, prizeCount: o.prizes ?? 1,
  basic: o.basic ?? true, evolvesFrom: o.from, enteredTurn: o.entered ?? 1,
  energyCards: o.energy || [],
  _rec: {
    facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: o.retreat ?? 0 },
    abilities: o.abilities || [], attacks: o.attacks || [], mainPlan: o.mainPlan,
  },
});
const trainer = (name, commands, mechanic) => ({
  id: name, name, kind: 'trainer',
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: { commands, mechanic } },
});
const energyCard = type => ({
  id: 'エネ' + type, name: '基本' + type + 'エネルギー', kind: 'energy', energyType: type,
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: undefined },
});
// Two-stage line: ベビー -> ミドル (60) -> エースex (200).
const profile = {
  attackRoutes: [
    { name: 'エースex', from: 'ミドル', attacks: [{ damage: 200, cost: ['炎', '炎'] }] },
    { name: 'ミドル', from: 'ベビー', attacks: [{ damage: 60, cost: ['炎'] }] },
  ],
  evolutionLines: { 'ベビー': 2, 'ミドル': 1 },
  energy: {},
};
const pick = (pool, field, held, foes, prof = profile, turn = 5) =>
  rankSearchPool(pool, field, held, prof,
    { record, energyUnits, space: true, turn, foes })(pool, []).best;

const boss = trainer('ボス', ['FORCE_SWITCH'], 'BOSS');
const draw = trainer('ドローサポート', ['DRAW'], 'DRAW_SUPPORTER');

// A (reproduction, record 43 turn 4 shape): only the line's Basic
// stands on the field — no evolution card in hand, no Energy. The
// opponent's Bench holds a low-HP Basic the line's top print (200)
// could knock out on paper. Before the fix the finisher tied the
// draw Supporter at the top and won the tie by pool order; the
// fetch must now go to the card that develops the line instead.
{
  const field = [mon('ベビー')];
  const foes = [mon('相手エース', { hp: 300 }),
    mon('的ベビー', { hp: 100, prizes: 1, attacks: [{ damage: '30', cost: ['無'] }] })];
  assert.equal(pick([boss, draw], field, [], foes), draw,
    'A: no ready route, no finisher fetch on paper damage');
  console.log('PASS A unprepared line does not fetch the finisher');
}

// B (preservation, record 26 shape completed): the evolved
// attacker stands ready with its Energy paid, and a concrete
// target waits on the opponent's Bench. Fetching the finisher
// ahead of time stays first, ahead of a draw Supporter.
{
  const field = [mon('エースex', { from: 'ミドル', basic: false,
    energy: [{ energyType: '炎' }, { energyType: '炎' }] })];
  const foes = [mon('相手エース', { hp: 300 }),
    mon('ターゲットex', { hp: 170, prizes: 2, attacks: [{ damage: '200', cost: ['炎', '炎'] }] })];
  assert.equal(pick([draw, boss], field, [], foes), boss,
    'B: ready attacker and waiting target keep the pre-fetch first');
  console.log('PASS B ready attacker keeps the pre-fetch');
}

// C (existing preservation): the opponent's Bench holds only a
// wall — high HP, weak attack, one Prize. There is no target
// worth dragging, so the needed evolution is fetched instead.
{
  const field = [mon('ベビー')];
  const foes = [mon('カベ', { hp: 300 }),
    mon('壁役', { hp: 210, prizes: 1, attacks: [{ damage: '40', cost: ['炎'] }] })];
  const evolution = mon('ミドル', { from: 'ベビー', basic: false });
  assert.equal(pick([boss, evolution], field, [], foes), evolution,
    'C: no concrete target, no pre-fetch; the needed card is fetched');
  console.log('PASS C no target no fetch');
}

// D (competition, record 32 turn 7 shape): the attacker completes
// next turn and the hand is thin, so a draw Supporter and the
// finisher compete. The order must be decided by the attacker's
// readiness, not by a one-point accident of flat values.
{
  const foes = [mon('相手エース', { hp: 300 }),
    mon('育ちかけex', { hp: 55, prizes: 2, attacks: [{ damage: '150', cost: ['炎', '炎'] }] })];
  // D1: the evolution card is in hand and the Energy is attached —
  // the route attacks next turn, so the finisher is fetched.
  const fieldReady = [mon('ベビー', { energy: [{ energyType: '炎' }] })];
  const heldReady = [mon('ミドル', { from: 'ベビー', basic: false })];
  assert.equal(pick([draw, boss], fieldReady, heldReady, foes), boss,
    'D1: route ready by next turn, finisher fetched over draw');
  console.log('PASS D1 readiness in time fetches the finisher');
  // D2: same board without the evolution card in hand — the route
  // cannot attack by the turn the finisher could be played, so
  // the draw Supporter that develops the hand wins instead.
  assert.equal(pick([draw, boss], fieldReady, [], foes), draw,
    'D2: route not ready in time, draw wins over the finisher');
  console.log('PASS D2 readiness too late fetches development');
}

// E (over-tightening guard): the line's Basic stands on the field,
// the evolution card is in hand and the Energy is covered between
// the field and the hand — the route attacks next turn, so the
// fetch is a genuine "usable next turn" pre-fetch and stays
// allowed.
{
  const profileE = {
    attackRoutes: [
      { name: 'エース', from: 'ベビー', attacks: [{ damage: 180, cost: ['炎', '炎'] }] },
    ],
    evolutionLines: { 'ベビー': 2 },
    energy: {},
  };
  const field = [mon('ベビー', { energy: [{ energyType: '炎' }] })];
  const held = [mon('エース', { from: 'ベビー', basic: false }), energyCard('炎')];
  const foes = [mon('相手エース', { hp: 300 }),
    mon('ターゲットex', { hp: 170, prizes: 2, attacks: [{ damage: '200', cost: ['炎', '炎'] }] })];
  assert.equal(pick([draw, boss], field, held, foes, profileE), boss,
    'E: one step and one attachment away still counts as ready');
  console.log('PASS E next-turn-ready route keeps the pre-fetch');
}

console.log('PASS ai-lambda-boss-fetch');
