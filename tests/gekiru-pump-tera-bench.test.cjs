'use strict';
// Regression: げきりゅうポンプ's Bench snipe silently dealt 0 damage to a
// Terastal Pokemon ex (the Terastal rule prevents attack damage to the
// Bench). The player saw energy returned with no Bench damage and no
// explanation, and the Bench selection gave no hint the target was
// protected. Bench-damage prevention must be visible: selection candidates
// carry the prevention reason, and a prevented snipe records a
// PREVENT_DAMAGE event. Damage counters are not damage and still apply.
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
const tank = find(r => r.officialCardId === '45501'); // カビゴン, no Bench protection
const dragapult = find(r => r.name === 'ドラパルトex'); // Terastal ex: Bench damage prevented
const dreepy = find(r => r.name === 'ドラメシヤ');
const turbo = find(r => r.name === 'ダブルターボエネルギー');
const fire = find(r => r.name === '基本炎エネルギー');
const psychic = find(r => r.name === '基本超エネルギー');
const crystal = find(r => r.officialCardId === '46033'); // きらめく結晶: Tera attack cost -1
const print = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const deckHost = { id: 'h', name: 'h', cards: [print(ogerpon, 4), print(dragapult, 3), print(dreepy, 4), print(basic, 4), print(tank, 4), print(turbo, 4), print(fire, 10), print(psychic, 10), print(crystal, 4), print(water, 13)] };
const deckGuest = { id: 'g', name: 'g', cards: [print(ogerpon, 4), print(dragapult, 3), print(dreepy, 4), print(basic, 4), print(tank, 4), print(water, 41)] };
const clone = x => JSON.parse(JSON.stringify(x));

function startGame() {
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed: 2, firstPlayer: OB.HOST };
  const hp = OB.previewOpening(draft, 'host');
  const ha = hp.seven.find(c => c.name === 'オーガポン いどのめんex') || hp.seven.find(c => c.kind === 'pokemon' && c.basic);
  const inv = OB.createInvitation({ hostDeck: deckHost, seed: 2, firstPlayer: OB.HOST, hostMulligans: hp.mulligans.you, matchId: 'pump-tera-test' });
  const gp = OB.previewOpening(inv, 'guest', OB.canonicalDeck(deckGuest));
  const ga = gp.seven.find(c => c.kind === 'pokemon' && c.basic);
  const gb = gp.seven.filter(c => c.kind === 'pokemon' && c.basic && c.id !== ga.id).slice(0, 2).map(c => c.id);
  const accepted = OB.acceptInvitation(inv, { guestDeck: deckGuest, guestMulligans: gp.mulligans.ai, guestBonusDraw: gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0, guestPlacement: { active: ga.id, bench: gb } });
  const hp2 = OB.previewOpening(accepted, 'host');
  const pkg = OB.finalizeInvitation(accepted, { hostBonusDraw: hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0, hostPlacement: { active: ha.id, bench: [] } });
  return OB.replay(pkg).game;
}
const fieldify = c => { c.damage = c.damage || 0; c.energies = c.energies || []; c.energyCards = c.energyCards || []; c.enteredTurn = c.enteredTurn ?? 0; return c; };
const take = (p, name) => { for (const z of ['hand', 'bench', 'deck']) { const i = p[z].findIndex(c => c.name === name); if (i >= 0) return p[z].splice(i, 1)[0]; } assert.fail('missing ' + name); };
// Pump attacker Active with the given Energy; opponent Active is a tank and
// the Bench holds a Terastal ex first, then a tank.
function setup(game, actorId, energyKinds) {
  const g = clone(game);
  const me = g.players.find(p => p.id === actorId), opp = g.players.find(p => p.id !== actorId);
  if (me.active.name !== 'オーガポン いどのめんex') {
    const found = take(me, 'オーガポン いどのめんex');
    const old = me.active; me.active = fieldify(found); me.hand.push(old);
  }
  me.active.enteredTurn = 0; me.active.damage = 0;
  const es = [];
  for (const kind of energyKinds) {
    const i = me.deck.findIndex(c => kind === 'water' ? c.name === '基本水エネルギー' : c.name === 'ダブルターボエネルギー');
    assert(i >= 0, 'energy in deck: ' + kind);
    es.push(me.deck.splice(i, 1)[0]);
  }
  me.active.energyCards = es;
  me.active.energies = es.flatMap(e => e.isSpecial ? ['無色', '無色'] : [e.energyType || '水']);
  const oldActive = opp.active;
  opp.active = fieldify(take(opp, 'カビゴン'));
  opp.hand.push(oldActive);
  opp.bench = [fieldify(take(opp, 'ドラパルトex')), fieldify(take(opp, 'カビゴン'))];
  g.turnNumber = 10; g.turnPlayer = actorId; g.status = 'active';
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection; delete g.pendingPrizeSelectionQueue;
  me.normalEnergyAttached = true;
  return { g, energyIds: es.map(e => e.id), teraId: opp.bench[0].id, tankId: opp.bench[1].id, activeId: me.active.id };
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
  assert(atk && atk.enabled, 'pump attack option enabled');
  return atk;
}
const preventionEvents = snap => snap.history.filter(h => h.details?.command === 'PREVENT_DAMAGE');

// --- Selection candidates mark the protected Bench target ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const rt = atk.requests.find(r => r.key === 'returnTarget');
  const byId = new Map(rt.candidates.map(c => [c.id, c]));
  assert.equal(byId.get(s.teraId).benchDamagePrevention, 'TERA_BENCH_PROTECTION', 'Terastal target is marked protected');
  assert.equal(byId.get(s.tankId).benchDamagePrevention, undefined, 'unprotected target carries no mark');
  console.log('PASS selection candidates mark Bench-damage prevention');
}

// --- Sniping the Terastal target is prevented, with the reason recorded ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.teraId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const opp = after.players.find(p => p.id === 'ai'), me = after.players.find(p => p.id === 'you');
  assert.equal(opp.active.damage, 100, 'base damage still applies');
  assert.equal(opp.bench[0].damage, 0, 'Terastal rule prevents Bench damage');
  assert(s.energyIds.every(id => me.deck.some(c => c.id === id)), 'Energy still returned');
  const events = preventionEvents(after);
  assert.equal(events.length, 1, 'one prevention event recorded');
  assert.equal(events[0].details.mechanic, 'TERA_BENCH_PROTECTION');
  assert.equal(events[0].details.targetInstanceId, s.teraId);
  assert.equal(events[0].details.amount, 120);
  console.log('PASS prevented snipe records the Terastal reason');
}

// --- Sniping an unprotected target still deals 120, no prevention event ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.tankId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(after.players.find(p => p.id === 'ai').bench[1].damage, 120);
  assert.equal(preventionEvents(after).length, 0, 'no prevention event for a clean snipe');
  console.log('PASS unprotected snipe still deals 120');
}

// --- Declining the return: no Bench damage, no prevention event ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['skip'], energy: [], returnTarget: [] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(after.players.find(p => p.id === 'ai').bench[0].damage, 0);
  assert.equal(preventionEvents(after).length, 0);
  console.log('PASS declining records no prevention');
}

// --- Special Energy mix: prevention still applies and is recorded ---
{
  const s = setup(startGame(), 'you', ['water', 'turbo']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.teraId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(after.players.find(p => p.id === 'ai').bench[0].damage, 0);
  assert.equal(preventionEvents(after)[0]?.details.mechanic, 'TERA_BENCH_PROTECTION');
  console.log('PASS special-Energy snipe prevention is recorded');
}

// --- Default completion prefers a target that can take the damage ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  assert.equal(JSON.stringify(atk.action.selections.returnTarget), JSON.stringify([s.tankId]), 'completed action snipes the unprotected target');
  console.log('PASS default completion avoids the protected target');
}

// --- Damage counters are not damage: they still land on a Terastal Bench ---
{
  const g = clone(startGame());
  const me = g.players.find(p => p.id === 'you'), opp = g.players.find(p => p.id === 'ai');
  const drag = fieldify(take(me, 'ドラパルトex'));
  const old = me.active; me.active = drag; me.hand.push(old);
  const es = [];
  for (const name of ['基本炎エネルギー', '基本超エネルギー']) {
    const i = me.deck.findIndex(c => c.name === name);
    assert(i >= 0, name + ' in deck');
    es.push(me.deck.splice(i, 1)[0]);
  }
  drag.energyCards = es; drag.energies = ['炎', '超']; drag.enteredTurn = 0; drag.damage = 0;
  const oldActive = opp.active;
  opp.active = fieldify(take(opp, 'カビゴン'));
  opp.hand.push(oldActive);
  opp.bench = [fieldify(take(opp, 'ドラパルトex'))];
  g.turnNumber = 10; g.turnPlayer = 'you'; g.status = 'active';
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection; delete g.pendingPrizeSelectionQueue;
  me.normalEnergyAttached = true;
  const port = loadPort(g);
  const atk = port.getPokemonActions('you', drag.id).find(o => o.kind === 'attack' && o.label === 'ファントムダイブ');
  assert(atk && atk.enabled, 'phantom dive enabled');
  const r = port.dispatch('you', { ...atk.action, selections: atk.action.selections, targetIds: atk.action.targetIds }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const oppAfter = after.players.find(p => p.id === 'ai');
  const teraAfter = [oppAfter.active, ...oppAfter.bench].find(c => c && c.name === 'ドラパルトex');
  assert(teraAfter, 'Terastal Pokemon still in play');
  assert.equal(teraAfter.damage, 60, 'counters still placed on Terastal Bench');
  console.log('PASS damage counters still land on a Terastal Bench');
}

// --- Online canonical form: guest-seat snipe prevention agrees ---
{
  const s = setup(startGame(), 'ai', ['water', 'water', 'water']);
  const canonical = s.g;
  const local = OB.toLocalState(canonical, 'guest');
  const localPort = loadPort(local);
  const localActive = local.players.find(p => p.id === 'you').active;
  const atk = pumpOption(localPort, 'you', localActive.id);
  const rt = atk.requests.find(r => r.key === 'returnTarget');
  assert(rt.candidates.some(c => c.benchDamagePrevention === 'TERA_BENCH_PROTECTION'), 'mirrored candidates mark prevention');
  const localTera = rt.candidates.find(c => c.benchDamagePrevention === 'TERA_BENCH_PROTECTION');
  const localEnergy = localActive.energyCards.map(c => c.id);
  const action = { ...atk.action, selections: { returnMode: ['return'], energy: localEnergy, returnTarget: [localTera.id] } };
  const r = localPort.dispatch('you', clone(action), { origin: 'HUMAN' });
  assert(r.ok, 'guest mirrored dispatch ' + JSON.stringify(r.errors));
  const canonicalPort = loadPort(clone(canonical));
  const cr = canonicalPort.dispatch('ai', OB.toCanonicalAction(action, 'guest'), { origin: 'HUMAN' });
  assert(cr.ok, 'canonical dispatch ' + JSON.stringify(cr.errors));
  assert.equal(OB.canonicalHashOfLocal(localPort.getSnapshot(), 'guest'), OB.stateHash(canonicalPort.getSnapshot()), 'mirrored and canonical results agree');
  const events = preventionEvents(canonicalPort.getSnapshot());
  assert.equal(events.length, 1, 'canonical prevention event recorded');
  assert.equal(events[0].details.mechanic, 'TERA_BENCH_PROTECTION');
  console.log('PASS guest-seat prevented snipe agrees across mirrored and canonical play');
}

// --- The optional snipe asks のぞむ/のぞまない before the Energy sheet ---
// Regression: confirming the optional Energy sheet with nothing selected
// silently declined the effect, so the Bench selection never appeared and
// the player reported the snipe simply did not happen.
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  assert.equal(atk.requests[0].key, 'returnMode', 'explicit gate comes first');
  assert.equal(JSON.stringify(atk.requests[0].candidates.map(c => c.id)), JSON.stringify(['return', 'skip']));
  assert.equal(atk.requests[0].min, 1);
  assert.equal(atk.requests[0].max, 1);
  const energyReq = atk.requests.find(r => r.key === 'energy');
  assert((energyReq.dependencies || []).some(d => d.kind === 'requiresSelection' && d.key === 'returnMode' && d.value === 'return'),
    'Energy sheet only follows のぞむ');
  // Gate answers that disagree with the coupled pair are rejected.
  assert.equal(port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: [], returnTarget: [] } }, { origin: 'HUMAN' }).ok, false,
    'のぞむ without returning Energy is rejected');
  assert.equal(port.dispatch('you', { ...atk.action, selections: { returnMode: ['skip'], energy: s.energyIds, returnTarget: [s.tankId] } }, { origin: 'HUMAN' }).ok, false,
    'のぞまない with a snipe is rejected');
  assert.equal(port.dispatch('you', { ...atk.action, selections: { energy: s.energyIds, returnTarget: [s.tankId] } }, { origin: 'HUMAN' }).ok, false,
    'missing gate answer is rejected');
  console.log('PASS optional snipe asks のぞむ/のぞまない explicitly');
}

// --- KOing the Active still snipes the Bench before prize selection ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const opp = s.g.players.find(p => p.id === 'ai');
  opp.active.damage = opp.active.hp - 50; // 100 base damage KOs
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.tankId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const oppAfter = after.players.find(p => p.id === 'ai');
  const sniped = [oppAfter.active, ...oppAfter.bench].find(c => c && c.id === s.tankId);
  assert(sniped, 'sniped Bench Pokemon still in play');
  assert.equal(sniped.damage, 120, 'Bench snipe lands even when the Active is KOed');
  assert.equal(after.pendingPrizeSelection?.playerId, 'you', 'prize selection follows the snipe');
  console.log('PASS KO attack still snipes the Bench');
}

// --- No Bench target: the gate explains why there is no snipe ---
{
  const s = setup(startGame(), 'you', ['water', 'water', 'water']);
  const opp = s.g.players.find(p => p.id === 'ai');
  opp.hand.push(...opp.bench); opp.bench = [];
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const gate = atk.requests.find(r => r.key === 'returnMode');
  assert(gate, 'gate is shown even without a Bench target');
  assert.equal(gate.candidates.length, 1);
  assert.equal(gate.candidates[0].id, 'skip');
  assert(gate.candidates[0].name.includes('相手のベンチポケモンがいない'), 'gate explains the missing Bench target: ' + gate.candidates[0].name);
  const energyReq = atk.requests.find(r => r.key === 'energy');
  assert.equal(energyReq.candidates.length, 0, 'no Energy return offered without a Bench target');
  assert.equal(energyReq.max, 0);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['skip'], energy: [], returnTarget: [] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  console.log('PASS no Bench target explains why there is no snipe selection');
}

// --- Cost discount: return what is attached and still snipe ---
// Official Q&A: with 2 Energy and きらめく結晶 attached, げきりゅうポンプ
// may return the 2 Energy and still deal 120 to a Bench Pokemon (the same
// holds when the attack is copied with only 2 Energy attached). PR #476
// wrongly treated fewer than 3 attached Energy as "no additional effect"
// and skipped every selection sheet silently.
{
  const s = setup(startGame(), 'you', ['water', 'water']);
  const me = s.g.players.find(p => p.id === 'you');
  me.active.tools = [take(me, 'きらめく結晶')];
  const opp = s.g.players.find(p => p.id === 'ai');
  opp.active.damage = opp.active.hp - 50; // 100 base damage KOs
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const gate = atk.requests.find(r => r.key === 'returnMode');
  assert(gate, 'gate is shown with 2 Energy attached');
  assert.equal(JSON.stringify(gate.candidates.map(c => c.id)), JSON.stringify(['return', 'skip']),
    'のぞむ is offered even with fewer than 3 Energy');
  const energyReq = atk.requests.find(r => r.key === 'energy');
  assert.equal(energyReq.max, 2, 'return up to the attached Energy');
  // Returning only part of what is attached is not the printed effect.
  assert.equal(port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: [s.energyIds[0]], returnTarget: [s.tankId] } }, { origin: 'HUMAN' }).ok, false,
    'returning only 1 of 2 attached Energy is rejected');
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['return'], energy: s.energyIds, returnTarget: [s.tankId] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const meAfter = after.players.find(p => p.id === 'you'), oppAfter = after.players.find(p => p.id === 'ai');
  assert.equal(meAfter.active.energyCards.length, 0, 'both Energy returned');
  assert(s.energyIds.every(id => meAfter.deck.some(c => c.id === id)), 'returned Energy is in the deck');
  const sniped = [oppAfter.active, ...oppAfter.bench].find(c => c && c.id === s.tankId);
  assert(sniped, 'sniped Bench Pokemon still in play');
  assert.equal(sniped.damage, 120, 'Bench snipe lands with only 2 Energy returned');
  assert.equal(after.pendingPrizeSelection?.playerId, 'you', 'prize selection follows the KO');
  console.log('PASS cost-discounted pump returns 2 Energy and still snipes');
}

// --- Declining with 2 Energy attached keeps the Energy ---
{
  const s = setup(startGame(), 'you', ['water', 'water']);
  const me = s.g.players.find(p => p.id === 'you');
  me.active.tools = [take(me, 'きらめく結晶')];
  const port = loadPort(s.g);
  const atk = pumpOption(port, 'you', s.activeId);
  const r = port.dispatch('you', { ...atk.action, selections: { returnMode: ['skip'], energy: [], returnTarget: [] } }, { origin: 'HUMAN' });
  assert(r.ok, 'dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(after.players.find(p => p.id === 'you').active.energyCards.length, 2, 'Energy stays attached');
  assert.equal(after.players.find(p => p.id === 'ai').bench[1].damage, 0, 'no Bench damage when declining');
  console.log('PASS declining with 2 Energy keeps the Energy');
}

console.log('GEKIRU_PUMP_TERA_BENCH_PASS');
