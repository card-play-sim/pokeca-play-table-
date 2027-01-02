'use strict';
// Opening placement must follow general roles derived from card data and the
// registered deck: one-prize main-line Basics start, two-prize and support
// Basics do not, and Basics whose ability fires when played from hand to the
// Bench stay in hand during setup (placement would waste the trigger).
const assert = require('node:assert/strict');
const fs = require('node:fs');

const catalog = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8'));
const record = name => {
  const r = catalog.records.find(x => x.deckName === name);
  assert(r, 'catalog record ' + name);
  return r;
};
let seq = 0;
const card = name => {
  const r = record(name), f = r.facts || {};
  return {
    id: 'c' + (seq++), name: r.deckName, species: r.deckName, kind: 'pokemon',
    basic: f.basic === true, hp: f.hp, prizeCount: f.prizeCount,
    retreatCost: f.retreatCost, evolvesFrom: f.evolvesFrom || null, stage: f.stage,
    attacks: JSON.parse(JSON.stringify(r.attacks || [])),
    abilities: JSON.parse(JSON.stringify(r.abilities || []))
  };
};
const energy = t => ({ id: 'e' + (seq++), name: '基本' + t + 'エネルギー', kind: 'energy', energyType: t });
const item = name => ({ id: 't' + (seq++), name, kind: 'trainer', cardType: 'ITEM' });
const { deckProfile, chooseOpeningPlacement, openingRole } = require('../engine/pokeca_ai_strategy.cjs');

const build = list => list.flatMap(([name, n]) => Array.from({ length: n }, () => card(name)));
const dragapultDeck = build([['ドラメシヤ', 4], ['ドロンチ', 4], ['ドラパルトex', 3], ['スボミー', 2], ['マシマシラ', 2], ['キチキギスex', 1], ['ニャースex', 1]])
  .concat(Array.from({ length: 43 }, () => energy('超')));
const dragapultProfile = deckProfile(dragapultDeck);
const names = (seven, ids) => ids.map(id => seven.find(c => c.id === id)?.name);

// Reported case: a two-prize hand-entry Basic must not start over the
// one-prize main-line Basic, and must stay in hand instead of the Bench.
// The counter-engine Basic also stays in hand (2026-12-29 rule): its
// Ability moves damage counters, and no damage counters exist at
// setup, so it has no opening job and is not spent as the reserve.
for (const goingFirst of [true, false]) {
  const seven = [card('ニャースex'), card('ドラメシヤ'), card('マシマシラ'), card('ドロンチ'), energy('炎'), energy('超'), item('なかよしポフィン')];
  const choice = chooseOpeningPlacement(seven, dragapultProfile, goingFirst);
  assert.equal(names(seven, [choice.activeId])[0], 'ドラメシヤ', 'main-line Basic starts (goingFirst=' + goingFirst + ')');
  assert(!names(seven, choice.benchIds).includes('ニャースex'), 'hand-entry Basic stays in hand');
  assert(!names(seven, choice.benchIds).includes('マシマシラ'), 'counter-engine Basic stays in hand at setup');
}
console.log('PASS reported opening case keeps the hand-entry Basic in hand');

// Entry detection is general: it follows the verified ability text and plan
// signals, not a card name or one mechanic label.
{
  const textEntry = {
    id: 'x1', name: '合成エントリ', species: '合成エントリ', kind: 'pokemon', basic: true,
    hp: 200, prizeCount: 2, retreatCost: 1, evolvesFrom: null, stage: 0,
    attacks: [{ name: '合成ワザ', cost: ['無色'], damage: '60' }],
    abilities: [{ name: '合成特性', text: '自分の番に、このカードを手札からベンチに出したとき、1回使える。自分の山札を1枚引く。', plan: { mechanic: 'SYNTHETIC_DRAW', commands: ['DRAW'] } }]
  };
  const mechanicEntry = {
    id: 'x2', name: '合成エントリ2', species: '合成エントリ2', kind: 'pokemon', basic: true,
    hp: 200, prizeCount: 1, retreatCost: 1, evolvesFrom: null, stage: 0,
    attacks: [{ name: '合成ワザ', cost: ['無色'], damage: '60' }],
    abilities: [{ name: '合成特性2', text: '自分の番に1回使える。', plan: { mechanic: 'ABILITY_ENTRY_SYNTHETIC', commands: ['DRAW'] } }]
  };
  assert.equal(openingRole(textEntry, dragapultProfile).entry, true, 'text-based entry detection');
  assert.equal(openingRole(mechanicEntry, dragapultProfile).entry, true, 'mechanic-based entry detection');
  const seven = [textEntry, mechanicEntry, card('ドラメシヤ'), energy('炎'), energy('超'), item('なかよしポフィン'), item('ハイパーボール')];
  const choice = chooseOpeningPlacement(seven, dragapultProfile, true);
  assert.equal(names(seven, [choice.activeId])[0], 'ドラメシヤ');
  assert(!choice.benchIds.includes('x1') && !choice.benchIds.includes('x2'), 'both entry Basics stay in hand');
}
console.log('PASS entry detection is general, not card-specific');

// Exception: when the only Basic has a hand-entry ability, it still starts
// (a Basic Active is mandatory), and no Bench is forced.
{
  const seven = [card('ニャースex'), card('ドロンチ'), energy('炎'), energy('超'), item('なかよしポフィン'), item('ハイパーボール'), energy('悪')];
  const choice = chooseOpeningPlacement(seven, dragapultProfile, true);
  assert.equal(names(seven, [choice.activeId])[0], 'ニャースex', 'sole Basic starts despite its entry ability');
  assert.deepEqual(choice.benchIds, []);
}
console.log('PASS sole entry Basic still starts');

// A two-prize reactive Basic without an entry ability also yields the
// Active spot to the one-prize main-line Basic. It is not benched as
// the reserve either (2026-12-29 rule): a reactive Ability whose
// condition cannot hold yet is kept in hand, like the entry and
// counter-engine Basics — the reserve is a plain body only.
{
  const seven = [card('キチキギスex'), card('ドラメシヤ'), energy('炎'), energy('超'), item('なかよしポフィン'), item('ハイパーボール'), energy('悪')];
  const choice = chooseOpeningPlacement(seven, dragapultProfile, true);
  assert.equal(names(seven, [choice.activeId])[0], 'ドラメシヤ');
  assert(!names(seven, choice.benchIds).includes('キチキギスex'), 'reactive two-prize Basic stays in hand at setup');
  assert.equal(choice.benchIds.length, 0, 'no held card is drafted as the reserve');
}
console.log('PASS two-prize reactive Basic yields the Active spot and stays in hand');

// Kangaskhan deck: the Active spot goes to a one-prize Basic while the
// two-prize main attacker is benched.
{
  const kangaskhanDeck = build([['メガガルーラex', 4], ['ファイアローex', 2], ['ラティアスex', 1], ['リーリエのピッピex', 1], ['マシマシラ', 3], ['ロケット団のニューラ', 2], ['シェイミ', 1], ['ニャースex', 1]])
    .concat(Array.from({ length: 45 }, () => energy('悪')));
  const profile = deckProfile(kangaskhanDeck);
  const seven = [card('メガガルーラex'), card('ロケット団のニューラ'), card('シェイミ'), card('ニャースex'), energy('悪'), energy('超'), item('ハイパーボール')];
  const choice = chooseOpeningPlacement(seven, profile, true);
  const active = seven.find(c => c.id === choice.activeId);
  assert.equal(active.prizeCount ?? 1, 1, 'one-prize Basic starts');
  assert(names(seven, choice.benchIds).includes('メガガルーラex'), 'main two-prize attacker is benched');
  assert(!names(seven, choice.benchIds).includes('ニャースex'), 'hand-entry Basic stays in hand');
}
console.log('PASS kangaskhan opening roles');

// End to end: the shipped bundle's reference match applies the same choice
// for the AI seat with a real opening hand.
{
  const vm = require('node:vm');
  const ctx = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
  const E = ctx.window.Pokeca;
  const manifest = JSON.parse(fs.readFileSync('data/fixed-test-decks.json', 'utf8'));
  const rng = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let checked = false;
  for (let seed = 1; seed <= 4000 && !checked; seed++) {
    const result = E.createReferenceValidationMatch(manifest, { firstDeck: 0, rng: rng(seed), firstPlayer: 'you', startingBench: { you: [] } });
    assert(result.ok, 'match creation seed ' + seed);
    const ai = result.game.players.find(p => p.id === 'ai');
    const sevenNames = [ai.active, ...ai.bench, ...ai.hand].map(c => c.name);
    if (!['ニャースex', 'ドラメシヤ', 'マシマシラ'].every(n => sevenNames.includes(n))) continue;
    assert.equal(ai.active.name, 'ドラメシヤ', 'AI starts the main-line Basic (seed ' + seed + ')');
    assert(ai.hand.some(c => c.name === 'ニャースex'), 'AI keeps the hand-entry Basic in hand');
    assert(ai.hand.some(c => c.name === 'マシマシラ'), 'AI keeps the counter-engine Basic in hand at setup');
    const port = E.createUIPort({ getGame: () => result.game, setGame: g => { result.game = g; } });
    assert(port.loadGame(result.game).ok, 'placement is a legal game state');
    checked = true;
  }
  assert(checked, 'seed search found the reported opening hand');
}
console.log('PASS bundle reference match applies role-based opening placement');

// The fixed-120 and imported-deck match adapters apply the same AI opening
// placement instead of benching every Basic.
{
  const vm = require('node:vm');
  const ctx = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
  const E = ctx.window.Pokeca;
  assert.equal(typeof E.applyOpeningPlacement, 'function', 'bundle exports opening placement');
  const manifest = JSON.parse(fs.readFileSync('data/fixed-test-decks.json', 'utf8'));
  const kinds = { pokemon: 'pokemon', energy: 'energy', goods: 'trainer', support: 'trainer', supporter: 'trainer', item: 'trainer', tool: 'tool', stadium: 'stadium' };
  const records = {};
  for (const deck of manifest.decks) for (const entry of deck.cards) {
    const r = record(entry.name);
    records[entry.name] = {
      name: entry.name, verified: true, officialCardId: r.officialCardId, kind: kinds[entry.category],
      hp: r.facts?.hp ?? 100, basic: r.facts?.basic === true,
      attacks: r.attacks || [], abilities: r.abilities || [], facts: r.facts,
      ...(kinds[entry.category] === 'energy' ? { energyType: r.facts?.basicEnergyType || entry.name.match(/^基本(.+)エネルギー$/)?.[1] } : {}),
      ...(kinds[entry.category] === 'trainer' ? { cardType: ['support', 'supporter'].includes(entry.category) ? 'SUPPORTER' : 'ITEM' } : {}),
      effectStatus: 'verified', engineReadable: true, sourceEvidence: 'synthetic-test'
    };
  }
  const rng = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const checkPlacement = (label, make) => {
    for (let seed = 1; seed <= 4000; seed++) {
      const result = make(seed);
      assert(result.ok, label + ' match creation seed ' + seed + ' ' + JSON.stringify(result.errors || result.stage || ''));
      const ai = result.game.players.find(p => p.id === 'ai');
      const sevenNames = [ai.active, ...ai.bench, ...ai.hand].map(c => c.name);
      if (!['ニャースex', 'ドラメシヤ', 'マシマシラ'].every(n => sevenNames.includes(n))) continue;
      assert.equal(ai.active.name, 'ドラメシヤ', label + ': AI starts the main-line Basic (seed ' + seed + ')');
      assert(ai.hand.some(c => c.name === 'ニャースex'), label + ': AI keeps the hand-entry Basic in hand');
      assert(ai.hand.some(c => c.name === 'マシマシラ'), label + ': AI keeps the counter-engine Basic in hand at setup');
      const physical = [ai.active, ...ai.bench, ...ai.hand, ...ai.deck, ...ai.prizeCards];
      assert.equal(physical.length, 60, label + ': AI zones still hold 60 cards');
      assert.equal(new Set(physical.map(c => c.id)).size, 60, label + ': AI card identities stay unique');
      assert(ai.bench.length <= 5 && ai.bench.every(c => c.basic === true || c.facts?.basic === true), label + ': Bench holds only Basics');
      return;
    }
    assert.fail(label + ': seed search found the reported opening hand');
  };
  // The adapters' legal-action probe validates formal-catalog identity,
  // which synthetic records cannot satisfy; match creation and placement
  // still run through the real engine.
  const facade = { createMatchFromVerifiedDecks: E.createMatchFromVerifiedDecks, applyOpeningPlacement: E.applyOpeningPlacement };
  const fixedCtx = {}; fixedCtx.window = fixedCtx; vm.createContext(fixedCtx);
  vm.runInContext(fs.readFileSync('ui/fixed-120-match-adapter.js', 'utf8'), fixedCtx);
  checkPlacement('fixed-120', seed => fixedCtx.PokecaFixed120.createMatch(manifest, records, facade, { rng: rng(seed), firstPlayer: 'you', testOnlyAllowSynthetic: true }));

  const importedCtx = {}; vm.runInNewContext(fs.readFileSync('ui/imported-deck-match.js', 'utf8'), importedCtx);
  const toImported = deck => ({
    total: 60, playable: true, identityStatus: 'CONFIRMED',
    cards: deck.cards.map(c => ({ name: c.name, officialCardId: record(c.name).officialCardId, count: c.count, identityStatus: 'CONFIRMED' }))
  });
  checkPlacement('imported', seed => importedCtx.PokecaImportedDeckMatch.createMatch(
    toImported(manifest.decks[0]), toImported(manifest.decks[1]), Object.values(records), facade, { rng: rng(seed), firstPlayer: 'you' }));
}
console.log('PASS fixed-120 and imported adapters apply role-based opening placement');

// Both lines have equal printed power; the deck's analyzed primary line
// starts first. A second-axis duplicate without a known evolution stays
// in hand when the first copy and primary reserve already have jobs.
{
 const mk=(name)=>({id:'line'+seq++,name,species:name,kind:'pokemon',basic:true,hp:70,prizeCount:1,retreatCost:1,attacks:[],abilities:[]});
 const p={energy:{炎:3,超:3},evolutionLines:{主たね:3,副たね:2},planningRoutes:[
  {name:'主たね',from:null,attacks:[]},{name:'主中間',from:'主たね',attacks:[]},{name:'主力',from:'主中間',attacks:[{damage:200,cost:['炎','超']}]},
  {name:'副たね',from:null,attacks:[]},{name:'副中間',from:'副たね',attacks:[]},{name:'副力',from:'副中間',attacks:[{damage:200,cost:['炎','超']}]}
 ],prebattle:{primary:'主力',second:'副力'}};
 for(const first of [true,false]){
  const seven=[mk('副たね'),mk('副たね'),mk('主たね'),mk('主たね'),energy('炎'),energy('超'),item('検索')];
  const ch=chooseOpeningPlacement(seven,p,first);
  assert.equal(names(seven,[ch.activeId])[0],'主たね');
  assert.equal(names(seven,ch.benchIds).filter(x=>x==='副たね').length,1);
  assert(names(seven,ch.benchIds).includes('主たね'));
 }
 const only=[mk('副たね'),mk('副たね'),energy('炎'),energy('超'),item('検索'),item('別の検索'),item('入替')];
 assert.equal(chooseOpeningPlacement(only,p,true).benchIds.length,1,'sole line reserve still placed');
 console.log('PASS opening primary line and reserve, no excess secondary duplicate');
}
