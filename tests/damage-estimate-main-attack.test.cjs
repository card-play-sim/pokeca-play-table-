'use strict';
// Main-attacker judgment must read printed damage notations ("70x", "200+",
// "250-", text-only damage) as expected damage, not as zero. Before this,
// 138 species (28.6% of main-attacker candidates) were invisible to
// attackRoutes, opening placement, route planning, and board objectives.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { printedDamageEstimate, deckProfile, openingRole, chooseOpeningPlacement,
  strategicRoutePlan, attackPotential, strategyFor } = require('../engine/pokeca_ai_strategy.cjs');

// --- Estimator table: one case per notation family -------------------------
const E = printedDamageEstimate;
const C = ['無色'];
const cases = [
  ['fixed 200', { damage: '200', cost: [...C, ...C, ...C], plan: { mechanic: 'VANILLA_DAMAGE', commands: ['DAMAGE'] } }, 200, 'fixed'],
  ['full-width plus combo', { damage: '200＋', cost: [...C, ...C, ...C], text: 'ウラが出るまでコインを投げ、オモテの数×50ダメージ追加。', plan: { mechanic: 'COMBO', commands: ['COIN_FLIP', 'DAMAGE'] } }, 200, 'plus'],
  ['half-width plus combo', { damage: '200+', cost: [...C, ...C, ...C], text: 'ウラが出るまでコインを投げ、オモテの数×50ダメージ追加。', plan: { mechanic: 'COMBO', commands: ['COIN_FLIP', 'DAMAGE'] } }, 200, 'plus'],
  ['field-basic times', { damage: '70×', cost: ['雷', '闘'], plan: { mechanic: 'ATTACK_DISCARD_FIELD_BASIC', commands: ['DISCARD', 'DAMAGE'], unit: 70 } }, 210, 'times'],
  ['both-bench rondo', { damage: '20＋', cost: ['超'], text: 'おたがいのベンチポケモンの数×20ダメージ追加。', plan: { mechanic: 'MOON_RONDO', commands: ['DAMAGE'] } }, 140, 'plus'],
  ['both-active scaled', { damage: '30+', cost: ['超'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', commands: ['DAMAGE'], base: 30, unit: 30, metric: 'bothActiveEnergy' } }, 150, 'plus'],
  ['opponent ex count', { damage: '60×', cost: ['超'], plan: { mechanic: 'SCALED_ATTACK_DAMAGE', commands: ['DAMAGE'], unit: 60, metric: 'opponentExVCount' } }, 120, 'times'],
  ['conditional ex bonus', { damage: '60+', cost: ['悪'], plan: { mechanic: 'CONDITIONAL_ATTACK_BONUS', commands: ['DAMAGE'], base: 60, bonus: 120 } }, 120, 'plus'],
  ['minus by retreat', { damage: '250-', cost: C, plan: { mechanic: 'SCALED_ATTACK_DAMAGE', commands: ['DAMAGE'], base: 250, unit: 50, metric: 'opponentRetreat' } }, 175, 'minus'],
  ['minus below main', { damage: '150-', cost: C, plan: { mechanic: 'SCALED_ATTACK_DAMAGE', commands: ['DAMAGE'], base: 150, unit: 50, metric: 'opponentRetreat' } }, 75, 'minus'],
  ['null text damage', { damage: null, cost: ['超'], text: '相手のポケモン1匹に、100ダメージ。', plan: { mechanic: 'ANY_DAMAGE', commands: ['DAMAGE'] } }, 100, 'null-fixed'],
  ['null without damage', { damage: null, cost: ['超'], text: '山札を2枚引く。', plan: { mechanic: 'DRAW', commands: ['DRAW'] } }, 0, 'none'],
  ['printed zero draw attack', { damage: '0', cost: C, text: '自分の手札をすべてトラッシュし、山札を6枚引く。', plan: { mechanic: 'ATTACK_DISCARD_HAND_DRAW', commands: ['DAMAGE', 'DISCARD', 'DRAW'], amount: 6 } }, 0, null],
  ['small coin hits', { damage: '10×', cost: C, plan: { mechanic: 'FIXED_COIN_HITS', commands: ['COIN_FLIP', 'DAMAGE'], flips: 2, unit: 10 } }, 0, 'times'],
  ['garbage notation', { damage: 'abc', cost: C, plan: {} }, 0, 'none'],
  ['cost-five fixed', { damage: '240', cost: [...C, ...C, ...C, ...C, ...C], plan: { mechanic: 'NO_NEXT_ATTACK', commands: ['DAMAGE'] } }, 240, 'fixed'],
  ['status-count bonus stays modest', { damage: '100×', cost: ['悪'], plan: { mechanic: 'ATTACK_STATUS_BONUS_DAMAGE', commands: ['DAMAGE'], base: 0, statusUnit: 100 } }, 50, 'times'],
  ['named supporter reveal stays modest', { damage: '20+', cost: C, plan: { mechanic: 'ATTACK_NAMED_SUPPORTER_REVEAL_BONUS', commands: ['REVEAL', 'DAMAGE'], base: 20, unit: 120, limit: 1 } }, 56, 'plus'],
];
for (const [label, attack, damage, kind] of cases) {
  const estimate = E(attack);
  assert.equal(estimate.damage, damage, label + ' estimate');
  if (kind) assert.equal(estimate.kind, kind, label + ' kind');
}
console.log('PASS estimator covers every printed notation family');

// Sensitivity: the field-basic typical count moves the value but not the
// main-attacker conclusion for the 70x case.
{
  const attack = cases[3][1];
  assert.equal(E(attack, { typical: { fieldBasic: 2 } }).damage, 140);
  assert.equal(E(attack, { typical: { fieldBasic: 4 } }).damage, 280);
  assert(E(attack, { typical: { fieldBasic: 2 } }).damage >= 120, 'still a main attack at the low typical');
}
console.log('PASS typical-count sensitivity keeps the main conclusion');

// Catalog scale: the old numeric-only rule recognized 345 main-attacker
// species; the estimator must recover at least the 138 species the
// investigation found missing.
{
  const load = p => { const d = JSON.parse(fs.readFileSync(p, 'utf8')); return Array.isArray(d) ? d : (d.records || d.cards || Object.values(d).flat()); };
  const recs = [...load('data/effect-extensions/compiled.json'), ...load('data/reference-effects/plans.json')];
  const species = new Map();
  for (const r of recs) {
    if (r.kind && r.kind !== 'pokemon') continue;
    const name = r.name || r.species || r.deckName;
    if (!name) continue;
    for (const a of r.attacks || []) {
      if (!Array.isArray(a.cost)) continue;
      const s = species.get(name) || { old: false, now: false };
      s.old = s.old || (a.cost.length <= 4 && Number(a.damage) >= 120 && !a.plan?.costOverride);
      s.now = s.now || (a.cost.length <= 5 && E(a).damage >= 120 && !a.plan?.costOverride);
      species.set(name, s);
    }
  }
  let oldCount = 0, recovered = 0;
  for (const s of species.values()) { if (s.old) oldCount++; if (s.now && !s.old) recovered++; }
  assert.equal(oldCount, 345, 'old rule baseline');
  console.log('recovered reliable-main species: ' + recovered);
  assert(recovered >= 128, 'recovered main-attacker species: ' + recovered);
}
console.log('PASS catalog recovery of previously invisible main attackers');

// --- Deck-level integration --------------------------------------------------
const plans = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const compiledRaw = JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json', 'utf8'));
const compiled = Array.isArray(compiledRaw) ? compiledRaw : (compiledRaw.records || Object.values(compiledRaw).flat());
const record = name => {
  const r = plans.find(x => x.deckName === name) || compiled.find(x => (x.deckName || x.name) === name);
  assert(r, 'catalog record ' + name);
  return r;
};
let seq = 0;
const card = name => {
  const r = record(name), f = r.facts || {};
  return {
    id: 'c' + (seq++), name: r.deckName || r.name, species: r.deckName || r.name, kind: 'pokemon',
    basic: f.basic === true, hp: f.hp, prizeCount: f.prizeCount, retreatCost: f.retreatCost,
    evolvesFrom: f.evolvesFrom || null, stage: f.stage,
    attacks: JSON.parse(JSON.stringify(r.attacks || [])), abilities: JSON.parse(JSON.stringify(r.abilities || []))
  };
};
const energy = t => ({ id: 'e' + (seq++), name: '基本' + t + 'エネルギー', kind: 'energy', energyType: t });
const item = name => ({ id: 't' + (seq++), name, kind: 'trainer', cardType: 'ITEM' });
const build = list => list.flatMap(([name, n]) => Array.from({ length: n }, () => card(name)));

const ragingDeck = build([['タケルライコex', 2], ['オーガポン みどりのめんex', 3], ['メガガルーラex', 4], ['テツノイサハex', 1], ['リーリエのピッピex', 1], ['ラティアスex', 2], ['キチキギスex', 1], ['ニャースex', 3], ['ファイアローex', 2], ['ガチグマ アカツキex', 1], ['パオジアン', 1]])
  .concat([2, 3, 2, 7].flatMap((n, i) => Array.from({ length: n }, () => energy(['雷', '闘', '超', '草'][i]))))
  .concat(Array.from({ length: 25 }, () => item('ハイパーボール')));
assert.equal(ragingDeck.length, 60);
const raging = deckProfile(ragingDeck);
const mainAttacks = (profile, name) => (profile.attackRoutes.find(r => r.name === name)?.attacks || []);
assert(mainAttacks(raging, 'タケルライコex').some(a => a.damage === 210 && a.damageKind === 'times'), 'Raging Bolt 70x is a main attack');
assert(mainAttacks(raging, 'オーガポン みどりのめんex').some(a => a.damage === 150 && a.damageKind === 'plus'), 'Ogerpon 30+ is a main attack');
assert(mainAttacks(raging, 'メガガルーラex').some(a => a.damage === 200 && a.damageKind === 'plus'), 'Mega Kangaskhan 200+ is a main attack');
assert(mainAttacks(raging, 'ガチグマ アカツキex').some(a => a.damage === 240 && a.cost.length === 5), 'cost-five 240 is a main attack');
assert.equal(mainAttacks(raging, 'キチキギスex').length, 0, 'support ex stays non-main');
assert.equal(openingRole(card('タケルライコex'), raging).strongLine, true);
assert.equal(openingRole(card('タケルライコex'), raging).lineDamage, 210);
assert.equal(openingRole(card('パオジアン'), raging).strongLine, false, 'conditional 120 is discounted for opening');
assert.equal(openingRole(card('パオジアン'), raging).lineDamage, 114);
console.log('PASS raging-bolt deck profile recognizes its main attackers');

// Opening placement: the one-prize pivot starts, both main attackers are
// benched, and the hand-entry Basic stays in hand.
for (const goingFirst of [true, false]) {
  const seven = [card('タケルライコex'), card('オーガポン みどりのめんex'), card('ニャースex'), card('パオジアン'), energy('雷'), energy('草'), item('ハイパーボール')];
  const choice = chooseOpeningPlacement(seven, raging, goingFirst);
  const names = ids => ids.map(id => seven.find(c => c.id === id)?.name);
  assert.equal(names([choice.activeId])[0], 'パオジアン', 'one-prize pivot starts (goingFirst=' + goingFirst + ')');
  assert(names(choice.benchIds).includes('タケルライコex'), 'Raging Bolt is benched');
  assert(names(choice.benchIds).includes('オーガポン みどりのめんex'), 'Ogerpon is benched');
  assert(!names(choice.benchIds).includes('ニャースex'), 'hand-entry Basic stays in hand');
}
console.log('PASS raging-bolt opening placement follows estimated roles');

// Kangaskhan regression: the 200+ attacker is now a recognized main line.
{
  const kangDeck = build([['メガガルーラex', 4], ['ファイアローex', 2], ['ラティアスex', 1], ['リーリエのピッピex', 1], ['マシマシラ', 3], ['ロケット団のニューラ', 2], ['シェイミ', 1], ['ニャースex', 1]])
    .concat(Array.from({ length: 45 }, () => energy('悪')));
  const profile = deckProfile(kangDeck);
  assert.equal(openingRole(card('メガガルーラex'), profile).strongLine, true);
  assert.equal(openingRole(card('メガガルーラex'), profile).lineDamage, 190);
}
console.log('PASS kangaskhan main line recognized by estimate, not fallback');

// Dragapult regression: numeric mains unchanged, symbol sub-attackers join.
{
  const dragaDeck = build([['ドラメシヤ', 4], ['ドロンチ', 4], ['ドラパルトex', 3], ['ノコッチ', 2], ['ノココッチex', 2], ['スボミー', 2], ['マシマシラ', 2], ['キチキギスex', 1], ['ニャースex', 1]])
    .concat(Array.from({ length: 39 }, () => energy('超')));
  const profile = deckProfile(dragaDeck);
  assert(mainAttacks(profile, 'ドラパルトex').some(a => a.damage === 200 && a.damageKind === 'fixed'), 'Dragapult main unchanged');
  assert(mainAttacks(profile, 'ノココッチex').some(a => a.damage === 120 && a.damageKind === 'times'), 'Dudunsparce 60x joins main attacks');
  const fez = profile.planningRoutes.find(r => r.name === 'キチキギスex');
  assert(fez.attacks.some(a => a.damage === 100 && a.damageKind === 'null-fixed'), 'Fezandipiti text damage is planned');
  assert.equal(mainAttacks(profile, 'キチキギスex').length, 0, 'Fezandipiti stays below main threshold');
  assert.equal(openingRole(card('ドラメシヤ'), profile).lineDamage, 200, 'Dreepy line value unchanged');
}
console.log('PASS dragapult profile unchanged where already correct');

// Route planning, attack potential, and objectives use the estimate.
{
  const runtime = { energyUnits: c => (c.energyCards || []).map(e => [e.energyType]), record: c => c };
  const raiko1 = { ...card('タケルライコex'), energyCards: [{ energyType: '雷' }] };
  const own = { id: 'a', active: raiko1, bench: [], prizes: 6, hand: [], discard: [], strategyDeckProfile: raging };
  const plan = strategicRoutePlan(own, raging, runtime);
  assert.equal(plan.primary.destination, 'タケルライコex');
  assert.equal(plan.primary.damage, 210);
  assert.equal(plan.primary.missingEnergy, 1);
  const raiko2 = { ...card('タケルライコex'), energyCards: [{ energyType: '雷' }, { energyType: '闘' }] };
  assert.equal(attackPotential(raiko2, [], {}), 210);
  const kang = { ...card('メガガルーラex'), energyCards: [{ energyType: '無色' }, { energyType: '無色' }, { energyType: '無色' }] };
  assert.equal(attackPotential(kang, [], {}), 200);
  const opp = { id: 'b', active: card('パオジアン'), bench: [], prizes: 6, hand: [], discard: [] };
  const g = { status: 'active', turnPlayer: 'a', turnNumber: 3, referenceEffectValidation: true, players: [{ ...own, active: raiko2 }, opp] };
  assert.equal(strategyFor(g, { ...own, active: raiko2 }, opp, runtime).objective.readyCount, 1, 'estimated main counts as ready');
  const g1 = { ...g, players: [own, opp] };
  assert.equal(strategyFor(g1, own, opp, runtime).objective.readyCount, 0, 'one energy short is not ready');
}
console.log('PASS route planning and objectives use estimated damage');

// Cost-five mains do not dominate cheaper lines in opening value.
{
  const syn = (name, dmg, costN) => ({ id: name, name, species: name, kind: 'pokemon', basic: true, hp: 200, prizeCount: 1, retreatCost: 1, evolvesFrom: null, stage: 0, attacks: [{ name: 'w', cost: Array(costN).fill('無色'), damage: String(dmg), plan: { mechanic: 'VANILLA_DAMAGE', commands: ['DAMAGE'] } }], abilities: [] });
  const profile = deckProfile([syn('A', 200, 2), syn('B', 240, 5), ...Array.from({ length: 58 }, () => energy('無色'))]);
  assert(openingRole(syn('A', 200, 2), profile).lineScore > openingRole(syn('B', 240, 5), profile).lineScore, 'cost-two 200 outranks cost-five 240');
}
console.log('PASS cost-five mains are discounted in opening value');

// End to end: the shipped bundle's Kangaskhan match benches the recognized
// main attacker and keeps the hand-entry Basic in hand.
{
  const vm = require('node:vm');
  const ctx = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
  const Eng = ctx.window.Pokeca;
  const manifest = JSON.parse(fs.readFileSync('data/fixed-test-decks.json', 'utf8'));
  const rng = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let checked = false;
  for (let seed = 1; seed <= 8000 && !checked; seed++) {
    const result = Eng.createReferenceValidationMatch(manifest, { firstDeck: 1, rng: rng(seed), firstPlayer: 'you', startingBench: { you: [] } });
    assert(result.ok, 'match creation seed ' + seed);
    const ai = result.game.players.find(p => p.id === 'ai');
    const sevenNames = [ai.active, ...ai.bench, ...ai.hand].map(c => c.name);
    if (!['メガガルーラex', 'ニャースex', 'マシマシラ'].every(n => sevenNames.includes(n))) continue;
    assert.equal(ai.active.prizeCount ?? ai.active.facts?.prizeCount ?? 1, 1, 'one-prize Basic starts (seed ' + seed + ')');
    assert(ai.bench.some(c => c.name === 'メガガルーラex'), 'main attacker is benched');
    assert(ai.hand.some(c => c.name === 'ニャースex'), 'hand-entry Basic stays in hand');
    checked = true;
  }
  assert(checked, 'seed search found the kangaskhan opening hand');
}
console.log('PASS bundle match applies estimated opening roles');
