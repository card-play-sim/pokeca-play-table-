'use strict';
// Regression: optional ("のぞむなら") attack effects must let the player
// decline, and declining must not run the effect's follow-up processing
// (deck shuffle for searches). Also covers the coupled-selection attack
// 激流ポンプ (ATTACK_RETURN_ENERGY_SPREAD), whose energy/target selections
// must be coupled so a legal UI choice cannot be rejected with
// RETURN_ENERGY_TARGET_MISMATCH, and KO attacks resolving in solo play.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const deckA = { id: 'deck-a', name: 'デッキA', cards: [print('50400', 4), print('45770', 4), print('49263', 4), print('49460', 48)] };
const deckB = { id: 'deck-b', name: 'デッキB', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)] };
const rng = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const player = (g, id) => g.players.find(p => p.id === id);
const idOf = c => c.id || c.instanceId;

function createMatch(E, seed) {
  const result = E.createReferenceValidationMatch({ decks: [deckA, deckB] }, { rng: rng(seed), firstPlayer: 'you', startingBench: { you: [], ai: [] } });
  assert(result.ok, 'match creation succeeds');
  return result.game;
}
// Turn an existing field Pokemon instance into the given print so the
// scenario does not depend on evolution lines being present in the deck.
function becomePrint(mon, officialCardId) {
  const r = byId.get(officialCardId);
  mon.name = r.name; mon.hp = r.facts.hp; mon.damage = 0;
  mon.validationReference = { officialCardId: r.officialCardId, officialName: r.name, set: r.set, cardNumber: r.cardNumber, sourceSha256: r.source.sha256, imageSourceUrl: r.imageSourceUrl, adopted: false };
  mon.energyCards = []; mon.tools = [];
  return mon;
}
function attachEnergies(g, mon, count) {
  const owner = g.players.find(p => p.active === mon || p.bench.includes(mon));
  const taken = [];
  for (let i = 0; i < count; i++) {
    const idx = owner.deck.findIndex(c => c.kind === 'energy');
    assert(idx >= 0, 'energy available in deck');
    taken.push(owner.deck.splice(idx, 1)[0]);
  }
  mon.energyCards = taken;
  return taken;
}
function attackOption(E, g, actor) {
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const active = player(g, actor).active;
  const options = port.getPokemonActions(actor, idOf(active)).filter(o => o.kind === 'attack');
  assert(options.length, 'attack options exist');
  return { port, option: options[0] };
}
function clearPendingChoices(E, g) {
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  for (let i = 0; i < 10 && g.pendingReferenceChoice; i++) {
    const actor = g.pendingReferenceChoice.playerId;
    const legal = E.getLegalActions(g, actor);
    const choice = legal.actions.find(a => a.type === 'resolve_reference_choice') || legal.actions[0];
    const used = port.dispatch(actor, choice);
    assert(used.ok, 'pending choice resolves: ' + JSON.stringify(used.errors || ''));
  }
  assert(!g.pendingReferenceChoice, 'no pending choice remains');
}
function setupHunt(seed, { ko = false } = {}) {
  const E = loadEngine();
  const g = createMatch(E, seed);
  clearPendingChoices(E, g);
  const you = player(g, 'you'), ai = player(g, 'ai');
  becomePrint(you.active, '50400'); // ファイアローex かぎづめハント 150
  attachEnergies(g, you.active, 2);
  if (ko) ai.active.damage = Math.max(0, ai.active.hp - 100); // 150 damage KOs
  else ai.active.hp = 400;
  g.turnPlayer = 'you'; g.turnNumber = 3;
  return { E, g, you, ai };
}

// --- HUNT: declining the optional search must not shuffle the deck ---
{
  const { E, g, you } = setupHunt(101);
  const { port, option } = attackOption(E, g, 'you');
  const modeReq = (option.requests || []).find(r => r.key === 'searchMode');
  assert(modeReq, 'HUNT offers an explicit のぞむ/のぞまない (searchMode) choice');
  const deckBefore = you.deck.map(idOf).join(',');
  const handBefore = you.hand.length;
  const action = { ...option.action, selections: { searchMode: ['skip'], cards: [] } };
  const used = port.dispatch('you', action);
  assert(used.ok, 'declined HUNT attack resolves: ' + JSON.stringify(used.errors || ''));
  assert.equal(you.deck.map(idOf).join(','), deckBefore, 'declining the search does not shuffle the deck');
  assert.equal(you.hand.length, handBefore, 'declining the search adds no cards');
  console.log('PASS HUNT decline leaves deck order untouched');
}

// --- HUNT: accepting the search adds chosen cards and shuffles ---
{
  const { E, g, you } = setupHunt(202);
  const { port, option } = attackOption(E, g, 'you');
  const chosen = you.deck.slice(0, 2).map(idOf);
  const action = { ...option.action, selections: { searchMode: ['search'], cards: chosen } };
  const used = port.dispatch('you', action);
  assert(used.ok, 'accepted HUNT attack resolves: ' + JSON.stringify(used.errors || ''));
  for (const id of chosen) assert(you.hand.some(c => idOf(c) === id), 'chosen card added to hand');
  console.log('PASS HUNT accept searches chosen cards');
}

// --- KO attack in solo play: prizes and promotion proceed ---
{
  const { E, g, you, ai } = setupHunt(303, { ko: true });
  const { port, option } = attackOption(E, g, 'you');
  const prizesBefore = you.prizes;
  const action = { ...option.action, selections: { searchMode: ['skip'], cards: [] } };
  const used = port.dispatch('you', action);
  assert(used.ok, 'KO attack resolves: ' + JSON.stringify(used.errors || ''));
  assert(g.pendingPrizeSelection || you.prizes < prizesBefore || ai.active === null || g.status === 'finished',
    'KO progresses to prize selection / promotion / finish instead of stalling');
  console.log('PASS solo KO attack progresses');
}

// --- 激流ポンプ: energy/target selections are coupled ---
{
  const resolve = loadEngine().resolveReferenceRequest;
  const requests = [
    { key: 'energy', kind: 'CARD', min: 0, max: 2, candidates: [{ id: 'e1' }, { id: 'e2' }] },
    { key: 'returnTarget', kind: 'CARD', min: 0, max: 1, candidates: [{ id: 'b1' }], dependencies: [{ kind: 'countFromSelection', key: 'energy', threshold: 1, count: 1 }] },
  ];
  const withEnergy = resolve(requests[1], requests, { energy: ['e1', 'e2'] });
  assert.equal(withEnergy.min, 1, 'target required once energy is returned');
  assert.equal(withEnergy.max, 1);
  const without = resolve(requests[1], requests, { energy: [] });
  assert.equal(without.min, 0, 'no target when declining the return');
  assert.equal(without.max, 0);
  console.log('PASS return-energy target coupling resolves');
}

// --- 激流ポンプ in a real battle: return 3 energy, hit the bench ---
{
  const E = loadEngine();
  const g = createMatch(E, 404);
  clearPendingChoices(E, g);
  const you = player(g, 'you'), ai = player(g, 'ai');
  const ext = JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json', 'utf8'));
  const ogerpon = (ext.records || ext).find(r => r.officialCardId === '45859');
  assert(ogerpon, 'Ogerpon Wellspring ex extension record exists');
  you.active.name = ogerpon.name; you.active.hp = ogerpon.facts.hp; you.active.damage = 0;
  you.active.validationReference = { officialCardId: ogerpon.officialCardId, officialName: ogerpon.name, set: ogerpon.set, cardNumber: ogerpon.cardNumber, sourceSha256: ogerpon.source.sha256, imageSourceUrl: ogerpon.imageSourceUrl, adopted: false };
  you.active.energyCards = []; you.active.tools = [];
  const energies = attachEnergies(g, you.active, 3);
  for (const e of energies) e.energyType = '水'; // げきりゅうポンプ cost: 水無無
  // Give the opponent a bench Pokemon to receive the spread damage.
  const benchIdx = ai.deck.findIndex(c => c.kind === 'pokemon');
  const benchMon = ai.deck.splice(benchIdx, 1)[0];
  benchMon.hp = 200; benchMon.damage = 0; benchMon.energyCards = []; benchMon.tools = [];
  ai.bench.push(benchMon);
  ai.active.hp = 400;
  g.turnPlayer = 'you'; g.turnNumber = 3;
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const options = port.getPokemonActions('you', idOf(you.active)).filter(o => o.kind === 'attack');
  const pump = options.find(o => (o.requests || []).some(r => r.key === 'returnTarget'));
  assert(pump, '激流ポンプ option carries the return-target request');
  const targetReq = pump.requests.find(r => r.key === 'returnTarget');
  assert((targetReq.dependencies || []).some(d => d.kind === 'countFromSelection' && d.key === 'energy'),
    'return target is coupled to the energy selection');
  const energyReq = pump.requests.find(r => r.key === 'energy');
  assert((energyReq.constraints || []).some(c => c.kind === 'exactUnits'), 'energy selection carries the unit constraint');
  const deckBefore = you.deck.length;
  const action = { ...pump.action, selections: { returnMode: ['return'], energy: energies.map(idOf), returnTarget: [idOf(benchMon)] } };
  const used = port.dispatch('you', action);
  assert(used.ok, '激流ポンプ resolves: ' + JSON.stringify(used.errors || ''));
  assert.equal(you.active.energyCards.length, 0, 'three energy returned to the deck');
  assert.equal(you.deck.length, deckBefore + 3, 'returned energy is back in the deck');
  assert(benchMon.damage > 0, 'bench target takes the spread damage');
  console.log('PASS 激流ポンプ returns energy and hits the bench');
}

// --- 激流ポンプ declined: no return, no shuffle, no bench damage ---
{
  const E = loadEngine();
  const g = createMatch(E, 505);
  clearPendingChoices(E, g);
  const you = player(g, 'you'), ai = player(g, 'ai');
  const ext = JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json', 'utf8'));
  const ogerpon = (ext.records || ext).find(r => r.officialCardId === '45859');
  you.active.name = ogerpon.name; you.active.hp = ogerpon.facts.hp; you.active.damage = 0;
  you.active.validationReference = { officialCardId: ogerpon.officialCardId, officialName: ogerpon.name, set: ogerpon.set, cardNumber: ogerpon.cardNumber, sourceSha256: ogerpon.source.sha256, imageSourceUrl: ogerpon.imageSourceUrl, adopted: false };
  you.active.energyCards = []; you.active.tools = [];
  for (const e of attachEnergies(g, you.active, 3)) e.energyType = '水';
  const benchIdx = ai.deck.findIndex(c => c.kind === 'pokemon');
  const benchMon = ai.deck.splice(benchIdx, 1)[0];
  benchMon.hp = 200; benchMon.damage = 0; benchMon.energyCards = []; benchMon.tools = [];
  ai.bench.push(benchMon);
  ai.active.hp = 400;
  g.turnPlayer = 'you'; g.turnNumber = 3;
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const pump = port.getPokemonActions('you', idOf(you.active)).filter(o => o.kind === 'attack')
    .find(o => (o.requests || []).some(r => r.key === 'returnTarget'));
  assert(pump, '激流ポンプ option exists');
  const deckBefore = you.deck.map(idOf).join(',');
  const used = port.dispatch('you', { ...pump.action, selections: { returnMode: ['skip'], energy: [], returnTarget: [] } });
  assert(used.ok, 'declined 激流ポンプ resolves: ' + JSON.stringify(used.errors || ''));
  assert.equal(you.active.energyCards.length, 3, 'no energy returned when declined');
  assert.equal(you.deck.map(idOf).join(','), deckBefore, 'declining does not shuffle the deck');
  assert.equal(benchMon.damage, 0, 'no bench damage when declined');
  console.log('PASS declined 激流ポンプ leaves deck and bench untouched');
}

console.log('OPTIONAL_EFFECTS_SELECTION_PASS');
