'use strict';
// Scene tests for the 2026-12-29 playtest report: at setup the AI
// benched a counter-engine Basic (an activated Ability that moves
// damage counters) next to its main-line Active, while the human
// player kept the same card in hand.
//
// A counter-transfer Ability has no job at setup: no Pokemon on
// either side carries damage counters yet, and the holder must still
// receive its Energy before it can act at all. Its work is deferred
// and situational — it begins once damage and Energy exist, and the
// card can still be benched from hand on the first turn, before any
// attack can land. Setup placement therefore gives it no job score,
// and the opening reserve (the one plain body kept against an
// opening knockout) is not spent on it — nor on a reactive Ability
// whose condition cannot hold yet. The rule is derived from effect
// commands and plan flags only, never from card names.
//
// Scenes:
//  (1) reported scene: main-line Basic + counter-engine Basic in the
//      opening hand of a deck whose profile completes the counter
//      engine (checkup partner registered). The counter Basic stays
//      in hand, going first or second. FAILS before the fix.
//  (2) same hand in a deck without the checkup partner (the engine
//      synergy is absent even at deck level). The counter Basic
//      still stays in hand. FAILS before the fix.
//  (3) the main-line Basics next to the counter Basic are still
//      placed (one starts, the other is benched), and the counter
//      Basic is placed neither way. FAILS before the fix.
//  (4) preservation: a plain jobless spare Basic is still placed as
//      the opening reserve when it is the only other Basic. Passes
//      before and after.
//  (5) a reactive two-prize Basic as the only other Basic is not
//      spent as the reserve either; it stays in hand. FAILS before
//      the fix (the reserve drafted it).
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
let seq = 0;
const card = name => {
  const r = byName(name), f = r.facts || {};
  return {
    id: 'c' + (seq++), name: r.deckName, species: r.deckName, kind: 'pokemon',
    basic: f.basic === true, hp: f.hp, prizeCount: f.prizeCount,
    retreatCost: f.retreatCost, evolvesFrom: f.evolvesFrom || null, stage: f.stage,
    attacks: JSON.parse(JSON.stringify(r.attacks || [])),
    abilities: JSON.parse(JSON.stringify(r.abilities || []))
  };
};
const energy = t => ({ id: 'e' + (seq++), name: '基本' + t + 'エネルギー', kind: 'energy', energyType: t });
const trainer = (name, cardType) => ({ id: 't' + (seq++), name, kind: 'trainer', cardType });
const build = list => list.flatMap(([name, n]) => Array.from({ length: n }, () => card(name)));
const { deckProfile, chooseOpeningPlacement } = require('../engine/pokeca_ai_strategy.cjs');

// Hota-style deck: two evolution lines (ドラパルトex / バシャーモex),
// the counter engine pair (ユキメノコ checkup + マシマシラ counter).
const engineDeck = build([['ドラメシヤ', 4], ['ドロンチ', 4], ['ドラパルトex', 3],
  ['アチャモ', 4], ['ワカシャモ', 3], ['バシャーモex', 3],
  ['マシマシラ', 4], ['ユキワラシ', 2], ['ユキメノコ', 2], ['スボミー', 1]])
  .concat(Array.from({ length: 12 }, () => energy('悪')),
    Array.from({ length: 9 }, () => energy('炎')),
    Array.from({ length: 9 }, () => energy('超')));
const engineProfile = deckProfile(engineDeck);
assert((engineProfile.openingRoles?.counter || 0) > 0 && (engineProfile.openingRoles?.checkup || 0) > 0,
  'scene deck registers the counter engine');
// Same deck without the checkup partner: no engine synergy at all.
const bareDeck = build([['ドラメシヤ', 4], ['ドロンチ', 4], ['ドラパルトex', 3],
  ['アチャモ', 4], ['ワカシャモ', 3], ['バシャーモex', 3], ['マシマシラ', 4], ['スボミー', 1]])
  .concat(Array.from({ length: 13 }, () => energy('悪')),
    Array.from({ length: 10 }, () => energy('炎')),
    Array.from({ length: 11 }, () => energy('超')));
const bareProfile = deckProfile(bareDeck);
assert((bareProfile.openingRoles?.checkup || 0) === 0, 'bare deck has no checkup partner');

const names = (seven, ids) => ids.map(id => seven.find(c => c.id === id)?.name);
const reportedHand = () => [card('アチャモ'), card('マシマシラ'),
  trainer('ふしぎなアメ', 'ITEM'), trainer('夜のタンカ', 'ITEM'), trainer('アカマツ', 'SUPPORTER'),
  trainer('ボスの指令', 'SUPPORTER'), energy('悪')];

// (1) reported scene, engine complete at deck level.
for (const goingFirst of [true, false]) {
  const seven = reportedHand();
  const choice = chooseOpeningPlacement(seven, engineProfile, goingFirst);
  assert.equal(names(seven, [choice.activeId])[0], 'アチャモ', 'main-line Basic starts (goingFirst=' + goingFirst + ')');
  assert(!names(seven, choice.benchIds).includes('マシマシラ'),
    'counter-engine Basic stays in hand at setup (goingFirst=' + goingFirst + ')');
  assert.equal(choice.benchIds.length, 0, 'no other Basic is placed (goingFirst=' + goingFirst + ')');
}
console.log('PASS (1) reported scene: counter-engine Basic held at setup');

// (2) no checkup partner in the deck.
for (const goingFirst of [true, false]) {
  const seven = reportedHand();
  const choice = chooseOpeningPlacement(seven, bareProfile, goingFirst);
  assert.equal(names(seven, [choice.activeId])[0], 'アチャモ', 'main-line Basic starts (bare, goingFirst=' + goingFirst + ')');
  assert(!names(seven, choice.benchIds).includes('マシマシラ'),
    'counter-engine Basic stays in hand without the engine partner (goingFirst=' + goingFirst + ')');
}
console.log('PASS (2) counter-engine Basic held without the checkup partner');

// (3) the main line next to it is still placed — and only it.
{
  const seven = [card('アチャモ'), card('ドラメシヤ'), card('マシマシラ'),
    trainer('ふしぎなアメ', 'ITEM'), trainer('夜のタンカ', 'ITEM'), trainer('アカマツ', 'SUPPORTER'), energy('悪')];
  const choice = chooseOpeningPlacement(seven, engineProfile, true);
  const placed = names(seven, [choice.activeId, ...choice.benchIds]);
  assert(placed.includes('アチャモ') && placed.includes('ドラメシヤ'), 'both main-line Basics are placed');
  assert(!placed.includes('マシマシラ'), 'counter-engine Basic is not placed alongside');
}
console.log('PASS (3) main lines placed, counter-engine Basic held');

// (4) preservation: a plain jobless spare is still the opening reserve.
{
  const seven = [card('アチャモ'), card('ヤミカラス'),
    trainer('ふしぎなアメ', 'ITEM'), trainer('夜のタンカ', 'ITEM'), trainer('アカマツ', 'SUPPORTER'),
    trainer('ボスの指令', 'SUPPORTER'), energy('悪')];
  const choice = chooseOpeningPlacement(seven, bareProfile, true);
  assert(names(seven, choice.benchIds).includes('ヤミカラス'),
    'plain spare Basic is still placed as the opening reserve');
}
console.log('PASS (4) plain spare still placed as the reserve');

// (5) a reactive Basic is not spent as the reserve.
{
  const seven = [card('アチャモ'), card('キチキギスex'),
    trainer('ふしぎなアメ', 'ITEM'), trainer('夜のタンカ', 'ITEM'), trainer('アカマツ', 'SUPPORTER'),
    trainer('ボスの指令', 'SUPPORTER'), energy('悪')];
  const choice = chooseOpeningPlacement(seven, engineProfile, true);
  assert.equal(names(seven, [choice.activeId])[0], 'アチャモ', 'main-line Basic starts');
  assert(!names(seven, choice.benchIds).includes('キチキギスex'),
    'reactive Basic stays in hand instead of serving as the reserve');
  assert.equal(choice.benchIds.length, 0, 'no reserve is drafted from held cards');
}
console.log('PASS (5) reactive Basic not spent as the reserve');
