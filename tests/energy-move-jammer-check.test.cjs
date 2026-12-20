'use strict';
// Regression: Energy-move effects (Elgyem ちょっとずらす, Blissey ex
// ハッピースイッチ) and Bronzong しんかジャマー evolution lock.
// Checks selection contracts, special-Energy units, attack availability
// updates, lock scope (hand evolution + Rare Candy), expiry, and online
// mirrored/canonical agreement.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const catalog = E.getReferenceEffectCatalog({ includeExtensions: true });
const find = pred => { const r = catalog.records.find(pred); assert(r, 'catalog record'); return r; };
const byId = id => find(r => r.officialCardId === id);
const bronzor = byId('45174'), bronzong = byId('45175');
const elgyem = byId('47579'), beheeyem = byId('47580');
const tank = byId('45501'); // カビゴン
const blissey = byId('45776');
const chansey = find(r => r.name === 'ラッキー' && r.facts && r.facts.basic);
const totodile = find(r => r.name === 'ワニノコ' && r.facts && r.facts.basic);
const feraligatr = byId('47362');
const candy = byId('47880');
const turbo = find(r => r.name === 'ダブルターボエネルギー');
const psychic = byId('44962'); // 基本超エネルギー
const print = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const deckHost = { id: 'h', name: 'h', cards: [print(bronzor, 4), print(bronzong, 4), print(elgyem, 4), print(beheeyem, 4), print(tank, 4), print(chansey, 2), print(blissey, 2), print(psychic, 36)] };
const deckGuest = { id: 'g', name: 'g', cards: [print(totodile, 4), print(feraligatr, 4), print(elgyem, 4), print(beheeyem, 4), print(tank, 4), print(bronzor, 4), print(bronzong, 4), print(candy, 4), print(turbo, 4), print(psychic, 24)] };
const clone = x => JSON.parse(JSON.stringify(x));

function startGame() {
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed: 3, firstPlayer: OB.HOST };
  const hp = OB.previewOpening(draft, 'host');
  const inv = OB.createInvitation({ hostDeck: deckHost, seed: 3, firstPlayer: OB.HOST, hostMulligans: hp.mulligans.you, matchId: 'move-jammer-test' });
  const gp = OB.previewOpening(inv, 'guest', OB.canonicalDeck(deckGuest));
  const gBonus = gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0;
  const gPool = [...gp.seven, ...gp.bonusCandidates.slice(0, gBonus)];
  const ga = gPool.find(c => c.kind === 'pokemon' && c.basic);
  const gb = gPool.filter(c => c.kind === 'pokemon' && c.basic && c.id !== ga.id).slice(0, 1).map(c => c.id);
  const accepted = OB.acceptInvitation(inv, { guestDeck: deckGuest, guestMulligans: gp.mulligans.ai, guestBonusDraw: gBonus, guestPlacement: { active: ga.id, bench: gb } });
  const hp2 = OB.previewOpening(accepted, 'host');
  const hBonus = hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0;
  const hPool = [...hp2.seven, ...hp2.bonusCandidates.slice(0, hBonus)];
  const ha = hPool.find(c => c.kind === 'pokemon' && c.basic);
  const pkg = OB.finalizeInvitation(accepted, { hostBonusDraw: hBonus, hostPlacement: { active: ha.id, bench: [] } });
  return OB.replay(pkg).game;
}
const fieldify = c => { c.damage = c.damage || 0; c.energies = c.energies || []; c.energyCards = c.energyCards || []; c.enteredTurn = 0; return c; };
function take(p, name, zones = ['hand', 'deck', 'bench']) {
  for (const z of zones) { const i = p[z].findIndex(c => c.name === name); if (i >= 0) return p[z].splice(i, 1)[0]; }
  assert(false, 'take ' + name);
}
function setActive(p, card) { const old = p.active; if (old) p.hand.push(old); p.active = fieldify(card); return p.active; }
function setBench(p, cards) { for (const old of p.bench) p.hand.push(old); p.bench = cards.map(fieldify); return p.bench; }
function giveHand(p, name) { const c = take(p, name, ['deck']); p.hand.push(c); return c; }
function attach(p, mon, kind, n = 1) {
  const es = [];
  for (let k = 0; k < n; k++) {
    const i = p.deck.findIndex(c => kind === 'turbo' ? c.name === 'ダブルターボエネルギー' : c.kind === 'energy' && !c.isSpecial);
    assert(i >= 0, 'energy in deck ' + kind);
    es.push(p.deck.splice(i, 1)[0]);
  }
  mon.energyCards = [...(mon.energyCards || []), ...es];
  mon.energies = [...(mon.energies || []), ...es.flatMap(e => e.isSpecial ? ['無色', '無色'] : [e.energyType || '超'])];
  return es;
}
function baseState() {
  const g = clone(startGame());
  g.turnNumber = 7; g.turnPlayer = 'you'; g.status = 'active';
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection; delete g.pendingPrizeSelectionQueue;
  for (const p of g.players) { p.normalEnergyAttached = true; }
  return g;
}
const P = (g, id) => g.players.find(p => p.id === id);
function loadPort(g) {
  let local = g;
  const port = E.createUIPort({ getGame: () => local, setGame: n => { local = n; } });
  const r = port.loadGame(g);
  assert(r.ok, 'loadGame ' + JSON.stringify(r));
  return port;
}
function attackOption(port, actor, monId, index) {
  const atk = port.getPokemonActions(actor, monId).find(o => o.kind === 'attack' && o.action.attackIndex === index);
  assert(atk, 'attack option ' + index);
  return atk;
}
function endTurnIfNeeded(port, actor) {
  const s = port.getSnapshot();
  if (s.turnPlayer === actor && s.status === 'active') {
    const r = port.dispatch(actor, { type: 'end_turn' }, { origin: 'HUMAN' });
    assert(r.ok, 'end_turn ' + JSON.stringify(r.errors));
  }
}

// --- A: ちょっとずらす moves 1 Energy; attack availability flips ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  attach(me, myElgyem, 'psychic', 1);
  const oppActive = setActive(opp, take(opp, 'リグレー'));
  const [moved] = attach(opp, oppActive, 'psychic', 1);
  const oppBench = setBench(opp, [take(opp, 'リグレー')])[0];
  attach(opp, oppBench, 'psychic', 2);
  const port = loadPort(g);
  const atk = attackOption(port, 'you', myElgyem.id, 0);
  assert(atk.enabled, 'ちょっとずらす enabled');
  const er = atk.requests.find(r => r.key === 'energy');
  assert(er.candidates.some(c => c.id === moved.id), 'opponent Active Energy is a candidate');
  const tr = atk.requests.find(r => r.key === 'moveTo0');
  const resolved = E.resolveReferenceRequest(tr, atk.requests, { energy: [moved.id] });
  assert(!resolved.candidates.some(c => (c.instanceId || c.id) === oppActive.id), 'source Pokemon excluded from targets');
  assert(resolved.candidates.some(c => (c.instanceId || c.id) === oppBench.id), 'bench Pokemon is a target');
  const r = port.dispatch('you', { ...atk.action, selections: { energy: [moved.id], moveTo0: [oppBench.id] } }, { origin: 'HUMAN' });
  assert(r.ok, 'move dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const aOpp = P(after, 'ai');
  assert.equal(aOpp.active.energyCards.length, 0, 'source lost the Energy');
  assert(aOpp.bench[0].energyCards.some(c => c.id === moved.id), 'target gained the Energy');
  endTurnIfNeeded(port, 'you');
  // Attack payability follows the attachments: promote each in a scratch
  // state and read the engine's own enabled flags.
  const swapCheck = (monId, index) => {
    const s3 = clone(port.getSnapshot());
    const o3 = P(s3, 'ai');
    const bi = o3.bench.findIndex(c => c.id === monId);
    if (bi >= 0) { const old = o3.active; o3.active = o3.bench[bi]; o3.bench[bi] = old; }
    s3.turnPlayer = 'ai';
    const p3 = loadPort(s3);
    return attackOption(p3, 'ai', monId, index).enabled;
  };
  assert.equal(swapCheck(oppBench.id, 1), true, 'bench ビーム payable after receiving Energy');
  assert.equal(swapCheck(oppActive.id, 0), false, 'Active ちょっとずらす no longer payable');
  console.log('PASS ちょっとずらす moves Energy and attack availability flips');
}

// --- B: special Energy moves as one card carrying 2 units ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  attach(me, myElgyem, 'psychic', 1);
  const oppActive = setActive(opp, take(opp, 'カビゴン'));
  const [turboCard] = attach(opp, oppActive, 'turbo', 1);
  const oppBench = setBench(opp, [take(opp, 'リグレー')])[0];
  attach(opp, oppBench, 'psychic', 1);
  const port = loadPort(g);
  const atk = attackOption(port, 'you', myElgyem.id, 0);
  const er = atk.requests.find(r => r.key === 'energy');
  const cand = er.candidates.find(c => c.id === turboCard.id);
  assert(cand, 'special Energy is a candidate');
  assert.equal(cand.moveUnits, 2, 'special Energy carries 2 units');
  const r = port.dispatch('you', { ...atk.action, selections: { energy: [turboCard.id], moveTo0: [oppBench.id] } }, { origin: 'HUMAN' });
  assert(r.ok, 'special move dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert(P(after, 'ai').bench[0].energyCards.some(c => c.id === turboCard.id), 'special Energy moved');
  endTurnIfNeeded(port, 'you');
  const s4 = clone(port.getSnapshot());
  const o4 = P(s4, 'ai');
  const old4 = o4.active; o4.active = o4.bench[0]; o4.bench[0] = old4;
  s4.turnPlayer = 'ai';
  assert(attackOption(loadPort(s4), 'ai', oppBench.id, 1).enabled, 'ビーム payable with moved special Energy');
  console.log('PASS special Energy moves as one card with 2 units');
}

// --- C: moving onto the same Pokemon is rejected ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  attach(me, myElgyem, 'psychic', 1);
  const oppActive = setActive(opp, take(opp, 'カビゴン'));
  const [e] = attach(opp, oppActive, 'psychic', 1);
  setBench(opp, [take(opp, 'カビゴン')]);
  const port = loadPort(g);
  const atk = attackOption(port, 'you', myElgyem.id, 0);
  const r = port.dispatch('you', { ...atk.action, selections: { energy: [e.id], moveTo0: [oppActive.id] } }, { origin: 'HUMAN' });
  assert.equal(r.ok, false, 'same-Pokemon move rejected');
  console.log('PASS same-Pokemon Energy move is rejected');
}

// --- D: opponent has only the Active: attack usable, nothing moves ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  attach(me, myElgyem, 'psychic', 1);
  const oppActive = setActive(opp, take(opp, 'カビゴン'));
  attach(opp, oppActive, 'psychic', 1);
  setBench(opp, []);
  const port = loadPort(g);
  const atk = attackOption(port, 'you', myElgyem.id, 0);
  const er = atk.requests.find(r => r.key === 'energy');
  assert.equal(er.max, 0, 'no movable Energy without another target');
  const r = port.dispatch('you', { ...atk.action, selections: { energy: [], moveTo0: [] } }, { origin: 'HUMAN' });
  assert(r.ok, 'attack usable with no move ' + JSON.stringify(r.errors));
  assert.equal(P(port.getSnapshot(), 'ai').active.energyCards.length, 1, 'Energy stays');
  console.log('PASS ちょっとずらす is usable when no move is possible');
}

// --- E: own-side move via ハッピースイッチ (basic only) ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  const [e] = attach(me, myElgyem, 'psychic', 1);
  const chan = take(me, 'ラッキー');
  const tankBench = take(me, 'カビゴン');
  setBench(me, [chan, tankBench]);
  const blis = giveHand(me, 'ハピナスex');
  setActive(opp, take(opp, 'カビゴン'));
  const port = loadPort(g);
  const ev = port.dispatch('you', { type: 'evolve', cardId: blis.id, targetInstanceId: chan.id }, { origin: 'HUMAN' });
  assert(ev.ok, 'evolve to Blissey ex ' + JSON.stringify(ev.errors));
  const ability = port.getPokemonActions('you', chan.id).find(o => o.action.type === 'use_ability');
  assert(ability, 'ハッピースイッチ option exists');
  assert(ability.enabled !== false, 'ハッピースイッチ enabled');
  const er = ability.requests.find(r => r.key === 'energy');
  assert(er.candidates.some(c => c.id === e.id), 'own basic Energy is a candidate');
  const r = port.dispatch('you', { ...ability.action, selections: { energy: [e.id], moveTo0: [tankBench.id] } }, { origin: 'HUMAN' });
  assert(r.ok, 'ability move dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert(P(after, 'you').bench.find(c => c.id === tankBench.id).energyCards.some(c => c.id === e.id), 'Energy moved to own bench');
  assert.equal(P(after, 'you').active.energyCards.length, 0, 'own Active lost the Energy');
  console.log('PASS ハッピースイッチ moves own basic Energy');
}

// --- F: しんかジャマー lock scope and expiry ---
function jammerSetup() {
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const bron = setActive(me, take(me, 'ドーミラー'));
  attach(me, bron, 'psychic', 1);
  const zong = giveHand(me, 'ドータクン');
  const oppElgyem = setActive(opp, take(opp, 'リグレー'));
  const oppToto = setBench(opp, [take(opp, 'ワニノコ')])[0];
  const obem = giveHand(opp, 'オーベム');
  const gatr = giveHand(opp, 'オーダイル');
  const ame = giveHand(opp, 'ふしぎなアメ');
  return { g, bron, zong, oppElgyem, oppToto, obem, gatr, ame };
}
function candyHasTarget(port, actor, ameId, targetId) {
  const opts = port.getHandActions(actor, ameId);
  return opts.some(o => (o.requests || []).some(r => (r.candidates || []).some(c => (c.instanceId || c.id) === targetId)));
}
{
  // Control: without the jammer, hand evolution and Rare Candy are available.
  const s = jammerSetup();
  s.g.turnNumber = 8; s.g.turnPlayer = 'ai';
  const port = loadPort(s.g);
  assert(port.getHandActions('ai', s.obem.id).some(o => o.action.type === 'evolve'), 'control: evolve option exists');
  assert(candyHasTarget(port, 'ai', s.ame.id, s.oppToto.id), 'control: Rare Candy can target ワニノコ');
  console.log('PASS control: evolution available without jammer');
}
{
  const s = jammerSetup();
  const port = loadPort(s.g);
  const ev = port.dispatch('you', { type: 'evolve', cardId: s.zong.id, targetInstanceId: s.bron.id }, { origin: 'HUMAN' });
  assert(ev.ok, 'evolve to Bronzong ' + JSON.stringify(ev.errors));
  const atk = attackOption(port, 'you', s.bron.id, 0);
  assert(atk.enabled, 'しんかジャマー enabled');
  const r = port.dispatch('you', { ...atk.action }, { origin: 'HUMAN' });
  assert(r.ok, 'jammer dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  assert.equal(P(after, 'ai').active.damage, 30, 'jammer deals 30');
  endTurnIfNeeded(port, 'you');
  const s2 = port.getSnapshot();
  assert.equal(s2.turnPlayer, 'ai');
  assert(!port.getHandActions('ai', s.obem.id).some(o => o.action.type === 'evolve'), 'locked: no evolve option');
  const direct = port.dispatch('ai', { type: 'evolve', cardId: s.obem.id, targetInstanceId: s.oppElgyem.id }, { origin: 'HUMAN' });
  assert.equal(direct.ok, false, 'locked: direct evolve rejected');
  assert(!candyHasTarget(port, 'ai', s.ame.id, s.oppToto.id), 'locked: Rare Candy cannot target');
  console.log('PASS しんかジャマー blocks hand evolution and Rare Candy on the next turn');
  // Expiry: two turns later evolution is back.
  const e1 = port.dispatch('ai', { type: 'end_turn' }, { origin: 'HUMAN' });
  assert(e1.ok, 'ai end_turn ' + JSON.stringify(e1.errors));
  const e2 = port.dispatch('you', { type: 'end_turn' }, { origin: 'HUMAN' });
  assert(e2.ok, 'you end_turn ' + JSON.stringify(e2.errors));
  assert.equal(port.getSnapshot().turnPlayer, 'ai');
  assert(port.getHandActions('ai', s.obem.id).some(o => o.action.type === 'evolve'), 'expired: evolve option returns');
  const ev2 = port.dispatch('ai', { type: 'evolve', cardId: s.obem.id, targetInstanceId: s.oppElgyem.id }, { origin: 'HUMAN' });
  assert(ev2.ok, 'expired: evolve dispatch ' + JSON.stringify(ev2.errors));
  assert.equal(P(port.getSnapshot(), 'ai').active.name, 'オーベム', 'evolution applied after expiry');
  console.log('PASS しんかジャマー expires after the locked turn');
}

// --- G: online symmetry for the jammer (guest seat) ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const bron = setActive(opp, take(opp, 'ドーミラー'));
  attach(opp, bron, 'psychic', 1);
  const zong = giveHand(opp, 'ドータクン');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  const obem = giveHand(me, 'オーベム');
  g.turnPlayer = 'ai';
  const canonical = g;
  const local = OB.toLocalState(canonical, 'guest');
  const localPort = loadPort(local);
  const localBron = P(local, 'you').active;
  const localZong = P(local, 'you').hand.find(c => c.name === 'ドータクン');
  const evLocal = localPort.dispatch('you', { type: 'evolve', cardId: localZong.id, targetInstanceId: localBron.id }, { origin: 'HUMAN' });
  assert(evLocal.ok, 'guest local evolve ' + JSON.stringify(evLocal.errors));
  const atk = attackOption(localPort, 'you', localBron.id, 0);
  const action = { ...atk.action };
  const r = localPort.dispatch('you', clone(action), { origin: 'HUMAN' });
  assert(r.ok, 'guest local jammer ' + JSON.stringify(r.errors));
  const canonicalPort = loadPort(clone(canonical));
  const evCanon = canonicalPort.dispatch('ai', OB.toCanonicalAction({ type: 'evolve', cardId: localZong.id, targetInstanceId: localBron.id }, 'guest'), { origin: 'HUMAN' });
  assert(evCanon.ok, 'canonical evolve ' + JSON.stringify(evCanon.errors));
  const cr = canonicalPort.dispatch('ai', OB.toCanonicalAction(action, 'guest'), { origin: 'HUMAN' });
  assert(cr.ok, 'canonical jammer ' + JSON.stringify(cr.errors));
  assert.equal(OB.canonicalHashOfLocal(localPort.getSnapshot(), 'guest'), OB.stateHash(canonicalPort.getSnapshot()), 'mirrored and canonical jammer results agree');
  endTurnIfNeeded(canonicalPort, 'ai');
  assert(!canonicalPort.getHandActions('you', obem.id).some(o => o.action.type === 'evolve'), 'host evolution locked identically');
  console.log('PASS guest-seat しんかジャマー agrees across mirrored and canonical play');
}

// --- H: protected opponent Active does not block bench-to-bench moves ---
{
  const g = baseState();
  const me = P(g, 'you'), opp = P(g, 'ai');
  const myElgyem = setActive(me, take(me, 'リグレー'));
  attach(me, myElgyem, 'psychic', 1);
  const oppActive = setActive(opp, take(opp, 'カビゴン'));
  const [guardedEnergy] = attach(opp, oppActive, 'psychic', 1);
  oppActive.referenceProtection = { opponentTurn: 7 };
  const benchElgyem = take(opp, 'リグレー');
  const benchTank = take(opp, 'カビゴン');
  setBench(opp, [benchElgyem, benchTank]);
  const [benchEnergy] = attach(opp, benchElgyem, 'psychic', 1);
  const port = loadPort(g);
  const atk = attackOption(port, 'you', myElgyem.id, 0);
  const er = atk.requests.find(r => r.key === 'energy');
  assert(!er.candidates.some(c => c.id === guardedEnergy.id), 'protected Active Energy is not a candidate');
  assert(er.candidates.some(c => c.id === benchEnergy.id), 'bench Energy is a candidate');
  const tr = atk.requests.find(r => r.key === 'moveTo0');
  const resolved = E.resolveReferenceRequest(tr, atk.requests, { energy: [benchEnergy.id] });
  assert(!resolved.candidates.some(c => (c.instanceId || c.id) === oppActive.id), 'protected Active is not a target');
  const r = port.dispatch('you', { ...atk.action, selections: { energy: [benchEnergy.id], moveTo0: [benchTank.id] } }, { origin: 'HUMAN' });
  assert(r.ok, 'bench-to-bench move dispatch ' + JSON.stringify(r.errors));
  const after = port.getSnapshot();
  const aOpp = P(after, 'ai');
  assert(aOpp.active.energyCards.some(c => c.id === guardedEnergy.id), 'protected Active keeps its Energy');
  assert(aOpp.bench.find(c => c.id === benchTank.id).energyCards.some(c => c.id === benchEnergy.id), 'bench-to-bench move applied');
  console.log('PASS protected Active does not block bench-to-bench Energy moves');
}

console.log('ENERGY_MOVE_JAMMER_CHECK_PASS');
