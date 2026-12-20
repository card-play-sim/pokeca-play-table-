'use strict';
// Regression: optional return-energy spread attacks (e.g. げきりゅうポンプ)
// let the player confirm an energy selection without the bench target the
// engine requires, so dispatch failed with RETURN_ENERGY_TARGET_MISMATCH and
// the attack could not be used. The bench-target request must depend on the
// energy selection, and the energy selection must be guided to the exact
// unit count (including multi-unit special Energy).
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const catalog = E.getReferenceEffectCatalog({ includeExtensions: true });
const find = pred => { const r = catalog.records.find(pred); assert(r, 'catalog record'); return r; };
const ogerpon = find(r => r.officialCardId === '45729');
const water = find(r => r.officialCardId === '49461');
const basic = find(r => r.officialCardId === '45893');
const tank = find(r => r.officialCardId === '45501'); // カビゴン HP160, no Bench protection
const turbo = find(r => r.name === 'ダブルターボエネルギー');
const print = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const deckHost = { id: 'h', name: 'h', cards: [print(ogerpon, 4), print(basic, 4), print(tank, 4), print(turbo, 4), print(water, 44)] };
const deckGuest = { id: 'g', name: 'g', cards: [print(ogerpon, 4), print(basic, 4), print(tank, 4), print(water, 48)] };
const clone = x => JSON.parse(JSON.stringify(x));

function startGame() {
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed: 2, firstPlayer: OB.HOST };
  const hp = OB.previewOpening(draft, 'host');
  const ha = hp.seven.find(c => c.name === 'オーガポン いどのめんex') || hp.seven.find(c => c.kind === 'pokemon' && c.basic);
  const inv = OB.createInvitation({ hostDeck: deckHost, seed: 2, firstPlayer: OB.HOST, hostMulligans: hp.mulligans.you, matchId: 'pump-test' });
  const gp = OB.previewOpening(inv, 'guest', OB.canonicalDeck(deckGuest));
  const ga = gp.seven.find(c => c.kind === 'pokemon' && c.basic);
  const gb = gp.seven.filter(c => c.kind === 'pokemon' && c.basic && c.id !== ga.id).slice(0, 2).map(c => c.id);
  const accepted = OB.acceptInvitation(inv, { guestDeck: deckGuest, guestMulligans: gp.mulligans.ai, guestBonusDraw: gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0, guestPlacement: { active: ga.id, bench: gb } });
  const hp2 = OB.previewOpening(accepted, 'host');
  const pkg = OB.finalizeInvitation(accepted, { hostBonusDraw: hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0, hostPlacement: { active: ha.id, bench: [] } });
  return OB.replay(pkg).game;
}
const fieldify = c => { c.damage = c.damage || 0; c.energies = c.energies || []; c.energyCards = c.energyCards || []; c.enteredTurn = c.enteredTurn ?? 0; return c; };
// Put the pump attacker Active with the given attached Energy and give the
// opponent a Bench, mid-game on the attacker's turn.
function setup(game, actorId, energyKinds) {
  const g = clone(game);
  const me = g.players.find(p => p.id === actorId), opp = g.players.find(p => p.id !== actorId);
  if (me.active.name !== 'オーガポン いどのめんex') {
    let found = null;
    for (const z of ['hand', 'bench', 'deck']) { const i = me[z].findIndex(c => c.name === 'オーガポン いどのめんex'); if (i >= 0) { found = me[z].splice(i, 1)[0]; break; } }
    assert(found, 'pump attacker available');
    const old = me.active; me.active = fieldify(found); me.hand.push(old);
  }
  me.active.enteredTurn = 0; me.active.damage = 0;
  const es = [];
  for (const kind of energyKinds) {
    const i = me.deck.findIndex(c => kind === 'water' ? c.kind === 'energy' && !c.isSpecial : c.name === 'ダブルターボエネルギー');
    assert(i >= 0, 'energy in deck: ' + kind);
    es.push(me.deck.splice(i, 1)[0]);
  }
  me.active.energyCards = es;
  me.active.energies = es.flatMap(e => e.isSpecial ? ['無色', '無色'] : [e.energyType || '水']);
  if (!opp.bench.length) { const i = opp.deck.findIndex(c => c.name === 'カビゴン'); assert(i >= 0, 'tank in opponent deck'); opp.bench.push(fieldify(opp.deck.splice(i, 1)[0])); }
  // Opponent Active and Bench must survive 100/120 damage for assertions.
  const ensureTank = (get, set) => {
    if (get().name === 'カビゴン') return;
    let found = null;
    for (const z of ['hand', 'deck', 'bench']) { const i = opp[z].findIndex(c => c.name === 'カビゴン' && c !== get() && c !== opp.bench[0]); if (i >= 0) { found = opp[z].splice(i, 1)[0]; break; } }
    assert(found, 'opponent tank available');
    const old = get(); set(fieldify(found)); opp.hand.push(old);
  };
  ensureTank(() => opp.active, c => { opp.active = c; });
  ensureTank(() => opp.bench[0], c => { opp.bench[0] = c; });
  opp.bench.forEach(fieldify); fieldify(opp.active);
  g.turnNumber = 7; g.turnPlayer = actorId; g.status = 'active';
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection; delete g.pendingPrizeSelectionQueue;
  me.normalEnergyAttached = true;
  return { g, energyIds: es.map(e => e.id), benchId: opp.bench[0].id, activeId: me.active.id };
}
function loadPort(g) {
  let local = g;
  const port = E.createUIPort({ getGame: () => local, setGame: n => { local = n; } });
  const r = port.loadGame(g);
  assert(r.ok, 'loadGame ' + JSON.stringify(r));
  return port;
}
function pumpOption(port, actor, activeId) {
  const atk = port.getPokemonActions(actor, activeId).find(o => o.kind === 'attack' && o.action.attackIndex === 1);
  assert(atk, 'pump attack option exists');
  assert(atk.enabled, 'pump attack enabled');
  return atk;
}

// --- Selection contract: bench target follows the energy choice ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const rt = atk.requests.find(r => r.key === 'returnTarget');
  const withEnergy = E.resolveReferenceRequest(rt, atk.requests, { returnMode: ['return'], energy: [s.energyIds[0]] });
  assert.equal(withEnergy.min, 1, 'energy chosen -> bench target required');
  assert.equal(withEnergy.max, 1);
  const declined = E.resolveReferenceRequest(rt, atk.requests, { returnMode: ['skip'], energy: [] });
  assert.equal(declined.min, 0, 'energy declined -> no bench target');
  assert.equal(declined.max, 0);
  console.log('PASS bench-target request follows the energy selection');
}

// --- Full pair deals base + bench damage and returns the Energy ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.benchId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'full pair dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const opp = after.players.find(p => p.id === 'ai'), me = after.players.find(p => p.id === 'you');
  assert.equal(opp.active.damage, 100, 'base damage');
  assert.equal(opp.bench[0].damage, 120, 'bench spread damage');
  assert(s.energyIds.every(id => me.deck.some(c => c.id === id)), 'returned Energy is in the deck');
  assert.equal(me.active.energyCards.length, 0);
  console.log('PASS full pair returns Energy and spreads bench damage');
}

// --- Declining the return still deals base damage only ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['skip'], energy: [], returnTarget: [] } }, { origin: 'HUMAN' });
  assert(r.ok, 'decline dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const opp = after.players.find(p => p.id === 'ai'), me = after.players.find(p => p.id === 'you');
  assert.equal(opp.active.damage, 100);
  assert.equal(opp.bench[0].damage, 0);
  assert.equal(me.active.energyCards.length, 3, 'Energy stays attached when declined');
  console.log('PASS declining the return deals base damage only');
}

// --- Incomplete pairs stay illegal (engine backstop) ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  assert.equal(port.dispatch('you', { ...atk.action, selections: { energy: s.energyIds, returnTarget: [] } }, { origin: 'HUMAN' }).ok, false);
  assert.equal(port.dispatch('you', { ...atk.action, selections: { energy: [], returnTarget: [s.benchId] } }, { origin: 'HUMAN' }).ok, false);
  assert.equal(port.dispatch('you', { ...atk.action, selections: { energy: [s.energyIds[0]], returnTarget: [s.benchId] } }, { origin: 'HUMAN' }).ok, false, 'partial units rejected');
  console.log('PASS incomplete pairs remain illegal');
}

// --- Multi-unit special Energy: exact units across physical cards ---
{
  const s = setup(startGame(), 'you', ['water', 'turbo']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const er = atk.requests.find(r => r.key === 'energy');
  const units = new Map(er.candidates.map(c => [c.id, c.selectionUnits]));
  assert.equal(units.get(s.energyIds[0]), 1, 'basic Energy carries 1 unit');
  assert.equal(units.get(s.energyIds[1]), 2, 'special Energy carries 2 units');
  assert(E.isSelectionAllowed(er.candidates, [s.energyIds[1]], er.constraints || []), 'partial pick stays selectable');
  assert(E.isSelectionAllowed(er.candidates, s.energyIds, er.constraints || []), 'exact-unit pick allowed');
  assert.equal(port.dispatch('you', { ...atk.action, selections: { energy: [s.energyIds[1]], returnTarget: [s.benchId] } }, { origin: 'HUMAN' }).ok, false, '2 of 3 units rejected');
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.benchId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'both cards (3 units) dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(after.players.find(p => p.id === 'ai').bench[0].damage, 120);
  console.log('PASS multi-unit special Energy selects by exact units');
}

// --- Online canonical form: guest-seat attacker, mirrored play agrees ---
{
  const s = setup(startGame(), 'ai', ['water', 'water', 'water']);
  const canonical = s.g;
  // Guest device plays the mirrored state; its selections must canonicalize
  // to the identical result as applying the canonical action directly.
  const local = OB.toLocalState(canonical, 'guest');
  const localPort = loadPort(local);
  const localActive = local.players.find(p => p.id === 'you').active;
  const atk = pumpOption(localPort, 'you', localActive.id);
  const localBench = local.players.find(p => p.id === 'ai').bench[0];
  const localEnergy = localActive.energyCards.map(c => c.id);
  const rt = atk.requests.find(r => r.key === 'returnTarget');
  assert.equal(E.resolveReferenceRequest(rt, atk.requests, { returnMode: ['return'], energy: [localEnergy[0]] }).min, 1, 'mirrored target required');
  const action = { ...atk.action, selections: { returnMode: ['return'], energy: localEnergy, returnTarget: [localBench.id] } };
  const r = localPort.dispatch('you', clone(action), { origin: 'HUMAN' });
  assert(r.ok, 'guest mirrored dispatch ' + JSON.stringify(r.errors));
  const canonicalPort = loadPort(clone(canonical));
  const canonicalAction = OB.toCanonicalAction(action, 'guest');
  const cr = canonicalPort.dispatch('ai', canonicalAction, { origin: 'HUMAN' });
  assert(cr.ok, 'canonical dispatch ' + JSON.stringify(cr.errors));
  assert.equal(OB.canonicalHashOfLocal(localPort.getSnapshot(), 'guest'), OB.stateHash(canonicalPort.getSnapshot()), 'mirrored and canonical results agree');
  assert.equal(canonicalPort.getSnapshot().players.find(p => p.id === 'you').bench[0].damage, 120, 'host bench took spread damage');
  console.log('PASS guest-seat pump attack agrees across mirrored and canonical play');
}

console.log('RETURN_ENERGY_SPREAD_SELECTION_PASS');
