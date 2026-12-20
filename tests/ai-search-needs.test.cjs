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
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 8), entry(energyId('超'), 10), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ヒカリ'), 1), entry(byName('エネルギー転送'), 1),
]};
const oid = c => c.validationReference?.officialCardId;
const nameOf = c => c?.name || records.find(r => String(r.officialCardId) === String(oid(c)))?.deckName;
const takeFromDeck = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = c => ({ ...c, damage: 0, energyCards: [], energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}
const g=build(42),p=g.players.find(x=>x.id==='ai');
p.deck.push(...p.hand,p.active,...p.bench);
p.hand=[];p.bench=[];
g.turnNumber=5;
const take=n=>takeFromDeck(p,n);
p.active=asField(take('ドラメシヤ'));
p.bench.push(asField(take('ヨマワル')));
p.hand.push(take('ヒカリ'),take('エネルギー転送'),takeEnergy(p,'超'),take('サマヨール'));
g.pendingReferenceChoice=null;
function picks(n){
 const card=p.hand.find(c=>c.name===n);
 const a=engine.getLegalActions(g,'ai').actions.find(a=>a.cardId===card.id);
 assert(a?.selections?.cards,n);
 return Array.from(a.selections.cards,id=>p.deck.find(c=>c.id===id).name);
}
const first=picks('ヒカリ');
assert(first.includes('ドロンチ')&&!first.includes('サマヨール'));
assert(first.includes('ドラパルトex'));
assert.deepEqual(picks('エネルギー転送'),['基本炎エネルギー']);
p.deck.reverse();
assert.deepEqual(picks('ヒカリ'),first);
p.deck.push(p.hand.pop());
p.hand.push(take('ドロンチ'));
assert(picks('ヒカリ').includes('サマヨール'));
assert(!picks('ヒカリ').includes('ドロンチ'));
console.log('PASS evolution gap, duplicate avoidance, typed attack cost, order invariance');
