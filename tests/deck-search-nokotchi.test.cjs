'use strict';
// Regression: searching 「ノコッチ」 must find every registered print.
// The card was in the catalog all along (45202/46790 HP60, 47086, 49290), and
// the deck builder's card search did return it; the dead end was the deck
// home search box (デッキ名・カード名で検索), which only searches saved decks
// and answered a bare 「該当するデッキがありません。」 — indistinguishable from
// "the card is not registered". This test pins both surfaces:
//   1. the deck-builder search predicate (ui/deck-builder.js drawCards with
//      the default regulation/category filters) hits all ノコッチ prints;
//   2. saved-decks' catalogNameMatches (used by ui/deck-home.js to say the
//      card is registered and link to the card search) finds the same prints.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const registry = read('data/official-image-registry.json');
const formal = read('data/reference-effects/catalog.json');
const classification = read('data/deck-building/catalog.json');

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js', 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync('ui/saved-decks.js', 'utf8'), ctx);
const importer = ctx.window.PokecaDeckCodeImport, saved = ctx.window.PokecaSavedDecks;
assert(importer && saved, 'deck import / saved-deck modules must load');
const cards = importer.catalogFrom(registry, formal, classification,
  read('data/deck-building/m7-official-image-extension.json'),
  read('data/deck-building/official-import-verified-extension.json'));

const NOKOTCHI_PRINTS = ['45202', '46790', '46944', '47086', '49290'];

// 1. Deck-builder card search predicate, copied from ui/deck-builder.js
//    (searchKey normalization + name/ID match, default filters = all).
const searchKey = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
function builderSearch(query) {
  const q = searchKey(String(query).trim());
  return [...cards.values()].filter(card => searchKey(card.name).includes(q) || card.id.includes(q));
}
for (const query of ['ノコッチ', 'のこっち']) {
  const hits = builderSearch(query).filter(card => card.name === 'ノコッチ').map(card => card.id).sort();
  assert.deepEqual(hits, [...NOKOTCHI_PRINTS].sort(),
    'deck-builder search for ' + query + ' must hit every ノコッチ print');
}

// 2. Home-search catalog lookup: same prints, grouped by card name.
assert.equal(typeof saved.catalogNameMatches, 'function', 'catalogNameMatches must be exported');
const groups = saved.catalogNameMatches(cards, 'ノコッチ');
const nokotchi = groups.find(group => group.name === 'ノコッチ');
assert(nokotchi, 'catalogNameMatches must find ノコッチ');
// (Joined-string comparison: the module runs in a vm realm, so its arrays
// fail deepStrictEqual prototype checks despite equal contents.)
assert.equal(nokotchi.prints.map(card => card.id).sort().join(','), [...NOKOTCHI_PRINTS].sort().join(','),
  'catalogNameMatches must return every ノコッチ print');
assert(groups.some(group => group.name === 'アオキのノコッチ'),
  'partial-name search must also surface アオキのノコッチ');
assert.equal(saved.catalogNameMatches(cards, '存在しないカード名xyz').length, 0,
  'unknown names must stay empty so the home screen keeps its plain message');

console.log('deck-search-nokotchi: all ノコッチ prints searchable on both surfaces');
