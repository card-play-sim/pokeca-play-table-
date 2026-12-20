'use strict';
// Regression: guest KO -> prize choice -> host promotion, recorded through
// the live UI path (UIPort.dispatch on each seat's local game +
// appendCanonicalAction from the canonical snapshot, exactly like
// onlineRecordAction in ui/mobile.js), then reconnect resync.
//
// Real-device failure (2026-12-19): the guest knocked out the host's
// active and took prizes while disconnected; after reconnecting, the
// host board never adopted the guest's advanced state. The canonical
// replay of the guest's attack_turn entry must produce the same hash
// the guest recorded (pending prize selection), and the reconnect sync
// must adopt the longer chain with the host promotion choice pending.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const deckHost = { id: 'host-deck', name: 'ホストデッキ', cards: [print('45770', 4), print('45202', 4), print('46559', 4), print('49263', 4), print('49460', 22), print('49463', 22)] };
const deckGuest = { id: 'guest-deck', name: 'ゲストデッキ', cards: [print('45770', 4), print('49263', 4), print('49460', 26), print('49463', 26)] };
const E = loadEngine(), OB = E.onlineBattle, RT = E.onlineRealtime;

function placementFor(pkg, seat, deck) {
  const preview = OB.previewOpening(pkg, seat, seat === 'guest' ? OB.canonicalDeck(deck) : undefined);
  const bonus = preview.bonus.actor === (seat === 'guest' ? OB.GUEST : OB.HOST) ? preview.bonus.max : 0;
  const pool = [...preview.seven, ...preview.bonusCandidates.slice(0, bonus)];
  const basic = pool.find(c => c.kind === 'pokemon' && c.basic === true);
  const bench = pool.filter(c => c !== basic && c.kind === 'pokemon' && c.basic === true).slice(0, 2).map(c => c.id);
  return { placement: { active: basic.id, bench }, bonus, preview };
}
function startedPackage(seed, hostDeck = deckHost, guestDeck = deckGuest) {
  const draft = { decks: { host: OB.canonicalDeck(hostDeck) }, seed, firstPlayer: OB.HOST };
  const hostPreview = OB.previewOpening(draft, 'host');
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'guest-ko-' + seed });
  const guest = placementFor(invitation, 'guest', guestDeck);
  const accepted = OB.acceptInvitation(invitation, { guestDeck, guestMulligans: guest.preview.mulligans.ai, guestBonusDraw: guest.bonus, guestPlacement: guest.placement });
  const host = placementFor(accepted, 'host');
  return OB.finalizeInvitation(accepted, { hostBonusDraw: host.bonus, hostPlacement: host.placement });
}// Local UIPort per seat, loaded like onlineLoad (replay -> toLocalState -> loadGame).
function makeLocal(canonicalGame, seat) {
  let local = OB.toLocalState(canonicalGame, seat);
  const port = E.createUIPort({ getGame: () => local, setGame: n => { local = n; } });
  const loaded = port.loadGame(local);
  assert(loaded.ok, 'loadGame ' + seat + ': ' + (loaded.errors || []).join('/'));
  return port;
}
// Seed 3 reaches guest KO -> prize choice -> host promotion pending.
function policyAction(port) {
  const game = port.getSnapshot();
  const legal = E.getLegalActions(game, 'you');
  assert(legal.actions.length, 'legal actions exist');
  const byType = types => legal.actions.find(a => types.includes(a.type));
  const own = game.players.find(p => p.id === 'you');
  return byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']) ||
    (own && own.bench.length < 2 ? byType(['bench_basic']) : null) ||
    byType(['evolve']) ||
    legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
    byType(['attack_turn', 'attack', 'effect_attack']) ||
    byType(['bench_basic']) ||
    byType(['attach_energy']) ||
    legal.actions.find(a => a.type !== 'end_turn') ||
    legal.actions[0];
}

// Play through the UI recording path until the guest has taken prizes and
// the host promotion choice is pending. Every recorded action that can
// change knockout/prize state is verified by full canonical replay, which
// is what a receiving device does.
let pkg = startedPackage(3);
let stepper = OB.createStepper(pkg);
const ports = { host: makeLocal(stepper.game(), 'host'), guest: makeLocal(stepper.game(), 'guest') };
let hostPkgBeforeGuestKo = null;
let reached = false;
for (let step = 0; step < 600 && !reached; step++) {
  const nextActor = stepper.actor();
  assert(nextActor, 'game not finished before guest KO');
  const seat = OB.seatOf(nextActor);
  const port = ports[seat];
  const action = policyAction(port);
  assert.equal(OB.canonicalHashOfLocal(port.getSnapshot(), seat), pkg.headHash, 'local board matches chain head before action ' + (step + 1));
  if (seat === 'guest' && ['attack', 'attack_turn', 'effect_attack'].includes(action.type) && !hostPkgBeforeGuestKo) hostPkgBeforeGuestKo = pkg;
  const result = port.dispatch('you', action);
  assert(result.ok, 'dispatch ok: ' + (result.errors || []).join('/'));
  const canonicalAction = OB.toCanonicalAction(action, seat);
  pkg = OB.appendCanonicalAction(pkg, nextActor, canonicalAction, OB.toCanonicalState(port.getSnapshot(), seat));
  const stepped = stepper.step(nextActor, canonicalAction);
  assert.equal(stepped.headHash, pkg.headHash,
    'canonical replay hash matches UI-recorded hash after ' + action.type + ' (seq ' + pkg.actions.length + ')');
  if (['attack', 'attack_turn', 'effect_attack', 'take_prizes', 'resolve_reference_choice'].includes(action.type)) {
    const { game } = OB.replay(pkg);
    const other = seat === 'host' ? 'guest' : 'host';
    ports[other] = makeLocal(game, other);
    assert.equal(OB.canonicalHashOfLocal(ports[other].getSnapshot(), other), pkg.headHash, 'receiver loadGame preserves head hash');
  } else {
    ports[seat === 'host' ? 'guest' : 'host'] = makeLocal(stepper.game(), seat === 'host' ? 'guest' : 'host');
  }
  const g = stepper.game();
  const guestPrizes = g.players.find(p => p.id === OB.GUEST).prizes;
  const hostPromotionPending = g.pendingReferenceChoice?.playerId === OB.HOST && !g.players.find(p => p.id === OB.HOST).active;
  if (guestPrizes < 6 && hostPromotionPending) reached = true;
}
assert(reached, 'guest KO -> prize -> host promotion pending reached');
assert(hostPkgBeforeGuestKo && pkg.actions.length > hostPkgBeforeGuestKo.actions.length, 'host package is behind guest package');
console.log('PASS guest KO recorded through UI path replays identically (' + pkg.actions.length + ' actions)');

// Reconnect: host holds the pre-KO package, guest holds the advanced one.
// The hello handshake must deliver the guest chain to the host.
const events = { host: [], guest: [] };
let host, guest;
host = RT.createSession({ seat: 'host', send: t => guest.receive(t), onEvent: e => events.host.push(e) });
guest = RT.createSession({ seat: 'guest', send: t => host.receive(t), onEvent: e => events.guest.push(e) });
host.setPackage(hostPkgBeforeGuestKo);
guest.setPackage(pkg);
host.onConnected(); guest.onConnected();
assert.equal(host.package().headHash, guest.package().headHash, 'host adopted guest chain on reconnect');
assert.ok(events.host.some(e => e.type === 'package' && e.reason === 'sync'), 'host adopted via sync');
// Host then loads the adopted package like onlineLoad does.
const hostPort = makeLocal(OB.replay(host.package()).game, 'host');
assert.equal(OB.canonicalHashOfLocal(hostPort.getSnapshot(), 'host'), host.package().headHash, 'host board hash matches adopted head');
const hostBoard = hostPort.getSnapshot();
assert.equal(hostBoard.players.find(p => p.id === 'you').active, null, 'host active is knocked out on host board');
assert.ok(hostBoard.players.find(p => p.id === 'ai').prizes < 6, 'guest prizes taken on host board');
assert.equal(hostBoard.pendingReferenceChoice?.playerId, 'you', 'host promotion choice pending on host board');
console.log('PASS reconnect sync adopts guest KO state with host promotion pending');
console.log('PASS online realtime guest KO reconnect');
