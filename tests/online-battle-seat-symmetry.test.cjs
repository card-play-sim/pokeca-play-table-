'use strict';
// Seat-symmetry regression suite for online lockstep:
//  1. Host KO -> prize choice -> guest promotion, recorded through the UI
//     path, replays identically and syncs to a behind guest.
//  2. Simultaneous KO owes prizes to BOTH seats: the second recipient is
//     queued, never mixed into the first recipient's pending count.
//  3. A guest-KO chain survives file-exchange serialization (validate +
//     replay), and a tampered chain is rejected.
//  4. Selection-heavy play (search/discard/gust trainers) recorded by the
//     guest replays with identical hashes.
//  5. Sync failures surface as error events and trigger a sync re-request
//     instead of being swallowed.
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
const trainers = [print('50843', 4), print('50853', 4), print('45209', 4), print('49386', 4), print('46199', 4), print('50323', 4), print('50847', 4), print('50851', 4), print('50855', 4)];
const deckHostTrainers = { id: 'host-trainers', name: 'ホストトレーナー', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49263', 4), ...trainers, print('49463', 8)] };
const deckGuestTrainers = { id: 'guest-trainers', name: 'ゲストトレーナー', cards: [print('45770', 4), print('45202', 4), print('46559', 4), print('49263', 4), ...trainers, print('49463', 8)] };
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
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'seat-symmetry-' + seed });
  const guest = placementFor(invitation, 'guest', guestDeck);
  const accepted = OB.acceptInvitation(invitation, { guestDeck, guestMulligans: guest.preview.mulligans.ai, guestBonusDraw: guest.bonus, guestPlacement: guest.placement });
  const host = placementFor(accepted, 'host');
  return OB.finalizeInvitation(accepted, { hostBonusDraw: host.bonus, hostPlacement: host.placement });
}function makeLocal(canonicalGame, seat) {
  let local = OB.toLocalState(canonicalGame, seat);
  const port = E.createUIPort({ getGame: () => local, setGame: n => { local = n; } });
  const loaded = port.loadGame(local);
  assert(loaded.ok, 'loadGame ' + seat + ': ' + (loaded.errors || []).join('/'));
  return port;
}
function policyAction(port, step = 0, trainersFirst = false) {
  const game = port.getSnapshot();
  const legal = E.getLegalActions(game, 'you');
  assert(legal.actions.length, 'legal actions exist');
  const byType = types => legal.actions.find(a => types.includes(a.type));
  const own = game.players.find(p => p.id === 'you');
  const trainerActions = legal.actions.filter(a => ['play_item', 'play_supporter', 'play_stadium'].includes(a.type));
  return byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']) ||
    (trainersFirst && trainerActions.length ? trainerActions[step % trainerActions.length] : null) ||
    byType(['use_ability']) ||
    (own && own.bench.length < 2 ? byType(['bench_basic']) : null) ||
    byType(['evolve']) ||
    legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
    byType(['attack_turn', 'attack', 'effect_attack']) ||
    byType(['bench_basic']) ||
    byType(['attach_energy']) ||
    legal.actions.find(a => a.type !== 'end_turn') ||
    legal.actions[0];
}
// Play through the UI recording path, asserting canonical replay hash
// equality after every action. Stops when stopWhen(canonicalGame) is true.
function playUiPath(seed, { hostDeck, guestDeck, trainersFirst = false, maxSteps = 400, stopWhen = () => false, trackBehindSeat = null } = {}) {
  let pkg = startedPackage(seed, hostDeck, guestDeck);
  const stepper = OB.createStepper(pkg);
  const ports = { host: makeLocal(stepper.game(), 'host'), guest: makeLocal(stepper.game(), 'guest') };
  let behindPkg = null;
  let stopped = false;
  for (let step = 0; step < maxSteps && !stopped; step++) {
    const nextActor = stepper.actor();
    assert(nextActor, 'game not finished before stop condition (step ' + step + ')');
    const seat = OB.seatOf(nextActor);
    const port = ports[seat];
    assert.equal(OB.canonicalHashOfLocal(port.getSnapshot(), seat), pkg.headHash, 'local board matches chain head before action ' + (step + 1));
    const action = policyAction(port, step, trainersFirst);
    if (trackBehindSeat && seat !== trackBehindSeat && !behindPkg && ['attack', 'attack_turn', 'effect_attack'].includes(action.type)) behindPkg = pkg;
    const result = port.dispatch('you', action);
    assert(result.ok, 'dispatch ok: ' + (result.errors || []).join('/'));
    const canonicalAction = OB.toCanonicalAction(action, seat);
    pkg = OB.appendCanonicalAction(pkg, nextActor, canonicalAction, OB.toCanonicalState(port.getSnapshot(), seat));
    const stepped = stepper.step(nextActor, canonicalAction);
    assert.equal(stepped.headHash, pkg.headHash,
      'canonical replay hash matches UI-recorded hash after ' + action.type + ' (seq ' + pkg.actions.length + ')');
    ports[seat === 'host' ? 'guest' : 'host'] = makeLocal(stepper.game(), seat === 'host' ? 'guest' : 'host');
    if (stopWhen(stepper.game())) stopped = true;
  }
  return { pkg, stepper, ports, behindPkg, stopped };
}

// --- 1. Host KO symmetry ---------------------------------------------------
{
  const { pkg, stepper, behindPkg, stopped } = playUiPath(2, {
    hostDeck: deckGuest, guestDeck: deckHost,
    trackBehindSeat: 'guest',
    stopWhen: g => g.players.find(p => p.id === OB.HOST).prizes < 6 &&
      g.pendingReferenceChoice?.playerId === OB.GUEST && !g.players.find(p => p.id === OB.GUEST).active
  });
  assert(stopped, 'host KO -> prize -> guest promotion pending reached');
  assert(behindPkg && pkg.actions.length > behindPkg.actions.length, 'guest package is behind host package');
  const events = { host: [], guest: [] };
  let host, guest;
  host = RT.createSession({ seat: 'host', send: t => guest.receive(t), onEvent: e => events.host.push(e) });
  guest = RT.createSession({ seat: 'guest', send: t => host.receive(t), onEvent: e => events.guest.push(e) });
  host.setPackage(pkg);
  guest.setPackage(behindPkg);
  host.onConnected(); guest.onConnected();
  assert.equal(guest.package().headHash, host.package().headHash, 'guest adopted host chain on reconnect');
  const guestPort = makeLocal(OB.replay(guest.package()).game, 'guest');
  const guestBoard = guestPort.getSnapshot();
  assert.equal(guestBoard.players.find(p => p.id === 'you').active, null, 'guest active is knocked out on guest board');
  assert.ok(guestBoard.players.find(p => p.id === 'ai').prizes < 6, 'host prizes taken on guest board');
  assert.equal(guestBoard.pendingReferenceChoice?.playerId, 'you', 'guest promotion choice pending on guest board');
  console.log('PASS host KO recorded through UI path replays identically and syncs to guest');
}

// --- 2. Simultaneous KO queues both recipients -----------------------------
{
  const pkg = startedPackage(3);
  const { port, game } = OB.loadCanonical(pkg);
  const g = game();
  assert.equal(g.onlineSeatSymmetric, true, 'canonical game is seat-symmetric');
  const host = g.players.find(p => p.id === OB.HOST), guest = g.players.find(p => p.id === OB.GUEST);
  // Resolve any opening choice (mulligan draw) first.
  for (let guard = 0; guard < 6 && g.pendingReferenceChoice; guard++) {
    const actor = OB.actorOf(g);
    const choice = E.getLegalActions(g, actor).actions[0];
    const r = port.dispatch(actor, choice);
    assert(r.ok, 'opening choice dispatch: ' + (r.errors || []).join('/'));
  }
  // Give the host active enough energy to attack, then set both actives to
  // lethal damage so one attack resolution knocks out both.
  const energies = host.deck.filter(c => c.kind === 'energy').slice(0, 4);
  for (const e of energies) { host.deck.splice(host.deck.indexOf(e), 1); host.active.energyCards.push(e); }
  // Both benches need survivors so the simultaneous KO does not end the
  // game by bench-out before prizes are taken.
  for (const side of [host, guest]) {
    while (side.bench.length < 2) {
      const basic = side.deck.find(c => c.kind === 'pokemon' && c.basic === true) || side.hand.find(c => c.kind === 'pokemon' && c.basic === true);
      assert(basic, 'bench basic available for ' + side.id);
      const zone = side.deck.includes(basic) ? side.deck : side.hand;
      zone.splice(zone.indexOf(basic), 1);
      basic.energyCards = []; basic.energies = []; basic.tools = []; basic.evolutionCards = []; basic.damage = 0;
      side.bench.push(basic);
    }
  }
  g.turnPlayer = OB.HOST; g.phase = 'main'; g.attackUsed = false; g.turnNumber = 5;
  guest.active.damage = guest.active.hp - 10;
  host.active.damage = host.active.hp;
  const hostActiveId = host.active.id, guestActiveId = guest.active.id;
  const legal = E.getLegalActions(g, OB.HOST);
  const attack = legal.actions.find(a => ['attack_turn', 'attack', 'effect_attack'].includes(a.type));
  assert(attack, 'host attack available');
  const result = port.dispatch(OB.HOST, attack);
  assert(result.ok, 'simultaneous KO attack dispatch: ' + (result.errors || []).join('/'));
  const after = game();
  assert.ok(after.players.find(p => p.id === OB.HOST).discard.some(c => c.id === hostActiveId), 'host active knocked out');
  assert.ok(after.players.find(p => p.id === OB.GUEST).discard.some(c => c.id === guestActiveId), 'guest active knocked out');
  assert.ok(after.pendingPrizeSelection, 'prize selection pending after simultaneous KO');
  const owed = new Map();
  owed.set(after.pendingPrizeSelection.playerId, after.pendingPrizeSelection.count);
  for (const q of after.pendingPrizeSelectionQueue || []) owed.set(q.playerId, (owed.get(q.playerId) || 0) + q.count);
  assert.equal(owed.get(OB.HOST), 1, 'host owed exactly 1 prize');
  assert.equal(owed.get(OB.GUEST), 1, 'guest owed exactly 1 prize');
  // Both seats take their own prizes through the normal actor sequence.
  for (let guard = 0; guard < 12; guard++) {
    const cur = game();
    if (!cur.pendingPrizeSelection && !cur.pendingReferenceChoice) break;
    const actor = OB.actorOf(cur);
    const actions = E.getLegalActions(cur, actor).actions;
    assert(actions.length, 'legal actions for actor ' + actor + ' state=' + JSON.stringify({ status: cur.status, turnPlayer: cur.turnPlayer, pendingPrize: cur.pendingPrizeSelection, queue: cur.pendingPrizeSelectionQueue, pendingChoice: cur.pendingReferenceChoice && { kind: cur.pendingReferenceChoice.kind, playerId: cur.pendingReferenceChoice.playerId, options: cur.pendingReferenceChoice.options }, actives: cur.players.map(p => p.id + ':' + (p.active ? 'active' : 'none') + '/bench' + p.bench.length) }));
    const take = actions.find(a => a.type === 'take_prizes') || actions[0];
    const r = port.dispatch(actor, take);
    assert(r.ok, 'resolve pending for ' + actor + ': ' + (r.errors || []).join('/'));
  }
  const done = game();
  assert.equal(done.players.find(p => p.id === OB.HOST).prizes, 5, 'host took its prize');
  assert.equal(done.players.find(p => p.id === OB.GUEST).prizes, 5, 'guest took its prize');
  assert.ok(done.players.find(p => p.id === OB.HOST).active, 'host promoted a new active');
  assert.ok(done.players.find(p => p.id === OB.GUEST).active, 'guest promoted a new active');
  console.log('PASS simultaneous KO queues both prize recipients without mixing counts');
}

// --- 3. File-exchange round trip of a guest-KO chain -----------------------
{
  const { pkg, stopped } = playUiPath(3, {
    stopWhen: g => g.players.find(p => p.id === OB.GUEST).prizes < 6
  });
  assert(stopped, 'guest KO chain built');
  const text = JSON.stringify(pkg);
  const parsed = JSON.parse(text);
  OB.validatePackage(parsed);
  const { game } = OB.replay(parsed);
  assert.equal(OB.stateHash(game), parsed.headHash, 'file-exchange replay reproduces head hash');
  const tampered = JSON.parse(text);
  tampered.actions[tampered.actions.length - 1].hashAfter = '0000000000000000';
  assert.throws(() => OB.replay(tampered), /ONLINE_|HASH/, 'tampered file chain is rejected');
  console.log('PASS guest-KO chain survives file-exchange serialization; tampering rejected');
}

// --- 4. Selection-heavy guest play stays hash-symmetric --------------------
{
  const { pkg, stopped } = playUiPath(1, {
    hostDeck: deckHostTrainers, guestDeck: deckGuestTrainers, trainersFirst: true, maxSteps: 160,
    stopWhen: g => g.status === 'finished'
  });
  assert(pkg.actions.length >= 60, 'selection-heavy game recorded enough actions (' + pkg.actions.length + ')');
  assert.ok(pkg.actions.some(a => a.player === OB.GUEST && ['play_item', 'play_supporter'].includes(a.action.type)), 'guest played selection trainers');
  const { game } = OB.replay(pkg);
  assert.equal(OB.stateHash(game), pkg.headHash, 'selection-heavy chain replays identically');
  console.log('PASS selection-heavy guest play replays with identical hashes (' + pkg.actions.length + ' actions)');
}

// --- 5. Sync failures surface and re-request -------------------------------
{
  const { pkg, behindPkg, stopped } = playUiPath(3, {
    trackBehindSeat: 'host',
    stopWhen: g => g.players.find(p => p.id === OB.GUEST).prizes < 6
  });
  assert(stopped && behindPkg, 'guest-KO chain with behind host package');
  const sent = { host: [], guest: [] };
  const events = { host: [], guest: [] };
  let host, guest;
  host = RT.createSession({ seat: 'host', send: t => sent.host.push(JSON.parse(t)), onEvent: e => events.host.push(e) });
  guest = RT.createSession({ seat: 'guest', send: t => sent.guest.push(JSON.parse(t)), onEvent: e => events.guest.push(e) });
  host.setPackage(behindPkg);
  guest.setPackage(pkg);
  // Deliver the next guest action entry with a corrupted hash.
  const entry = JSON.parse(JSON.stringify(pkg.actions[behindPkg.actions.length]));
  entry.hashAfter = '0000000000000000';
  host.receive(JSON.stringify({ format: 'pokeca-rtc-message', version: 1, kind: 'action', entry }));
  assert.ok(events.host.some(e => e.type === 'error'), 'corrupted action surfaces an error event');
  assert.ok(sent.host.some(m => m.kind === 'sync-request'), 'corrupted action triggers a sync re-request');
  // Deliver a tampered sync package: error + one re-request, then no loop.
  const tampered = JSON.parse(JSON.stringify(pkg));
  tampered.actions[tampered.actions.length - 1].hashAfter = '0000000000000000';
  const before = sent.host.filter(m => m.kind === 'sync-request').length;
  host.receive(JSON.stringify({ format: 'pokeca-rtc-message', version: 1, kind: 'sync', pkg: tampered }));
  assert.ok(events.host.some(e => e.type === 'error' && e.code === 'RTC_SYNC_REJECTED'), 'tampered sync surfaces RTC_SYNC_REJECTED');
  assert.equal(sent.host.filter(m => m.kind === 'sync-request').length, before + 1, 'tampered sync triggers one re-request');
  host.receive(JSON.stringify({ format: 'pokeca-rtc-message', version: 1, kind: 'sync', pkg: tampered }));
  assert.equal(sent.host.filter(m => m.kind === 'sync-request').length, before + 1, 'identical failing sync does not loop re-requests');
  console.log('PASS sync failures surface as errors and re-request sync without looping');
}

console.log('PASS online battle seat symmetry suite');
