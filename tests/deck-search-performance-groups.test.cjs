'use strict';
// Regression: the deck builder's card search must group prints by performance,
// not by name alone. Same-name prints with different performance are different
// cards (ノコッチ HP60: かじる/あなをほる・にげる0 vs HP70: いれかわる/ぶつかる・
// にげる1) and must appear as separate results; prints that only differ in
// illustration or in era boilerplate rule text (なかよしポフィン, ヒーローマント)
// are the same card and must stay in one 絵柄 group.
//
// The grouping functions are extracted verbatim from ui/deck-builder.js and
// run against the real catalog + effect plans, so this pins the live code.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));

// --- Catalog cards, built the same way the app builds them. ---
const registry = read('data/official-image-registry.json');
const formal = read('data/reference-effects/catalog.json');
const classification = read('data/deck-building/catalog.json');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js', 'utf8'), ctx);
const importer = ctx.window.PokecaDeckCodeImport;
assert(importer, 'deck import module must load');
const cards = importer.catalogFrom(registry, formal, classification,
  read('data/deck-building/m7-official-image-extension.json'),
  read('data/deck-building/official-import-verified-extension.json'));

// --- Effect plans (first record per official ID wins, as in plansFrom). ---
const plans = new Map();
for (const record of [...read('data/reference-effects/plans.json').records,
                      ...read('data/effect-extensions/compiled.json').records]) {
  const id = String(record.officialCardId);
  if (!plans.has(id)) plans.set(id, record);
}

// --- Extract the grouping code from ui/deck-builder.js. ---
const source = fs.readFileSync('ui/deck-builder.js', 'utf8');
const start = source.indexOf('const categories = new Map(');
const end = source.indexOf('function keepDraft()');
assert(start >= 0 && end > start, 'grouping code must be extractable from deck-builder.js');
const chunk = source.slice(start, end);
assert(chunk.includes('function printPerformanceKey'), 'deck-builder.js must define printPerformanceKey');
const factory = new Function('initialPlans', chunk +
  '\nfor (const [id, record] of initialPlans) plans.set(id, record);' +
  '\nreturn { categoryOf, printPerformanceKey };');
const { categoryOf, printPerformanceKey } = factory([...plans.entries()]);

// --- Group every catalog card exactly like drawCards does. ---
const groups = new Map();
for (const card of cards.values()) {
  const key = categoryOf(card) + '\u0000' + card.name + '\u0000' + printPerformanceKey(card);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(card.id);
}
const groupsOf = name => [...groups.values()].filter(ids =>
  cards.get(ids[0]).name === name).map(ids => ids.slice().sort().join(',')).sort();

// ノコッチ: HP60 prints and HP70 prints are different cards -> two groups.
assert.deepEqual(groupsOf('ノコッチ'), ['45202,46790,46944', '47086,49290'],
  'ノコッチ HP60 (45202/46790/46944) and HP70 (47086/49290) must be separate search results');

// Same performance, different illustrations / boilerplate -> one group each.
const poffin = groupsOf('なかよしポフィン');
assert.equal(poffin.length, 1, 'なかよしポフィン prints share one performance and must stay grouped');
assert(poffin[0].split(',').length >= 10, 'なかよしポフィン group must keep every print');
const heroCape = groupsOf('ヒーローマント');
assert.equal(heroCape.length, 1, 'ヒーローマント prints (ACE SPEC boilerplate aside) must stay grouped');
assert.equal(heroCape[0].split(',').length, 4, 'ヒーローマント group must keep all 4 prints');

// Every print still appears exactly once across all groups.
const seen = [...groups.values()].flat();
assert.equal(seen.length, cards.size, 'grouping must not drop or duplicate prints');
assert.equal(new Set(seen).size, cards.size, 'each print must belong to exactly one group');

console.log('deck-search-performance-groups: performance-based grouping verified ' +
  `(${groups.size} groups over ${cards.size} prints)`);
