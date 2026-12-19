'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync('ui/saved-decks.js', 'utf8'), ctx);
const saved = ctx.window.PokecaSavedDecks;
assert.equal(typeof saved.representative, 'function', 'representative is exported');

function fixture() {
  const cards = new Map();
  const plans = new Map();
  const add = (id, name, { stage = 0, evolvesFrom = null, attacks = [], category = 'pokemon' } = {}) => {
    cards.set(id, { id, name, url: 'https://example.test/' + id + '.jpg', category, pack: 'TST', number: '001/001' });
    plans.set(id, {
      officialCardId: id, name, deckName: name, category,
      attacks: attacks.map(damage => ({ name: 'わざ', cost: ['無色'], damage, text: '', plan: { mechanic: 'VANILLA_DAMAGE', commands: ['DAMAGE'] } })),
      abilities: [], facts: { stage, evolvesFrom, basic: stage === 0 },
    });
  };
  return { cards, plans, add };
}

// 1. The winning evolution line is represented by its final stage.
{
  const { cards, plans, add } = fixture();
  add('1', 'たねA', { attacks: ['30'] });
  add('2', '1進化A', { stage: 1, evolvesFrom: 'たねA', attacks: ['80'] });
  add('3', '2進化A', { stage: 2, evolvesFrom: '1進化A', attacks: ['200'] });
  add('4', 'サポート', { category: 'support' });
  const deck = { name: 'テスト', cards: { 1: 4, 2: 3, 3: 3, 4: 4 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, plans).name, '2進化A');
}

// 2. Copy investment matters: a slightly weaker but heavily invested line wins.
{
  const { cards, plans, add } = fixture();
  add('1', '単体X', { attacks: ['200'] });
  add('2', 'たねY', { attacks: ['20'] });
  add('3', '1進化Y', { stage: 1, evolvesFrom: 'たねY', attacks: ['60'] });
  add('4', '2進化Y', { stage: 2, evolvesFrom: '1進化Y', attacks: ['120'] });
  // X: 200 * sqrt(4) = 400. Y: 120 * sqrt(12) ~= 416.
  const deck = { name: 'テスト', cards: { 1: 4, 2: 4, 3: 4, 4: 4 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, plans).name, '2進化Y');
}

// 3. A user-chosen cover card always wins over the computed axis.
{
  const { cards, plans, add } = fixture();
  add('1', '主軸', { attacks: ['250'] });
  add('2', 'お気に入り', { attacks: ['10'] });
  const deck = { name: 'テスト', coverCardId: '2', cards: { 1: 4, 2: 1 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, plans).name, 'お気に入り');
}

// 4. Variable damage notation is estimated, not read as its base number.
{
  const { cards, plans, add } = fixture();
  add('1', '固定180', { attacks: ['180'] });
  add('2', '70×', { attacks: ['70×'] });
  const deck = { name: 'テスト', cards: { 1: 4, 2: 4 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, plans).name, '70×');
}

// 5. Without plans the picker still gets the legacy cover fallback.
{
  const { cards, add } = fixture();
  add('1', '先頭', { attacks: ['10'] });
  add('2', '主軸', { attacks: ['250'] });
  const deck = { name: 'テスト', cards: { 1: 4, 2: 4 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, null).name, '先頭');
}

// 6. A deck with no planned Pokemon falls back instead of failing.
{
  const { cards, plans, add } = fixture();
  add('1', 'サポート', { category: 'support' });
  const deck = { name: 'テスト', cards: { 1: 4 }, blocked: [] };
  assert.equal(saved.representative(deck, cards, plans).name, 'サポート');
}

// 7. An injected engine estimate is used when provided.
{
  const { cards, plans, add } = fixture();
  add('1', '固定180', { attacks: ['180'] });
  add('2', '70×', { attacks: ['70×'] });
  const deck = { name: 'テスト', cards: { 1: 4, 2: 4 }, blocked: [] };
  const conservative = attack => (String(attack.damage).endsWith('×') ? 70 : Number(attack.damage) || 0);
  assert.equal(saved.representative(deck, cards, plans, conservative).name, '固定180');
}

// 8. Real catalog + plans: the Dragapult tournament deck is represented by
// its final-stage main attacker, not by an arbitrary first card.
{
  const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const realCtx = { window: {} };
  vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js', 'utf8'), realCtx);
  vm.runInNewContext(fs.readFileSync('ui/saved-decks.js', 'utf8'), realCtx);
  const api = realCtx.window.PokecaDeckCodeImport, realSaved = realCtx.window.PokecaSavedDecks;
  const cards = api.catalogFrom(
    read('data/official-image-registry.json'), read('data/reference-effects/catalog.json'),
    read('data/deck-building/catalog.json'), read('data/deck-building/m7-official-image-extension.json'));
  const plans = realSaved.plansFrom(read('data/reference-effects/plans.json'), read('data/effect-extensions/compiled.json'));
  const decks = require('../research/teacher-ai/teacher-real-match-smoke.cjs');
  return decks.loadTournamentDecks().then(tournament => {
    for (const entry of tournament) {
      const deckCards = {}, categories = {};
      for (const e of entry.cards) {
        const id = String(e.referenceOfficialCardId);
        deckCards[id] = (deckCards[id] || 0) + e.count;
        categories[id] = e.category;
      }
      const deck = { name: entry.name, cards: deckCards, categories, blocked: [] };
      const rep = realSaved.representative(deck, cards, plans);
      assert(rep, 'representative exists for ' + entry.name);
      const record = plans.get(String(rep.id));
      assert.equal(record.category, 'pokemon', 'representative is a Pokemon for ' + entry.name);
      const power = Math.max(0, ...(record.attacks || []).map(a => {
        const parsed = /^(\d+)/.exec(String(a.damage ?? ''));
        return parsed ? Number(parsed[1]) : 0;
      }));
      assert(power >= 120, 'representative is a main attacker for ' + entry.name + ' (got ' + rep.name + ')');
    }
    console.log('DECK_REPRESENTATIVE_PASS');
  });
}
