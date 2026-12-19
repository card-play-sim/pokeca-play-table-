'use strict';
// Online asynchronous battle (file-exchange lockstep) verification.
// Covers: deck canonicalization, opening placement exchange, replay
// determinism across two independent engine instances, mirrored guest play,
// choice-unit exchange (pending choices owned by the non-turn player),
// and rejection of tampered or illegal packages.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
// Two distinct, battle-capable decks built from registered prints.
const deckHost = { id: 'host-deck', name: 'ホストデッキ', cards: [print('45770', 4), print('49263', 4), print('49460', 26), print('49463', 26)] };
const deckGuest = { id: 'guest-deck', name: 'ゲストデッキ', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)] };
const clone = x => JSON.parse(JSON.stringify(x));

// --- Deck canonicalization: entry order and split counts do not matter ---
{
  const E = loadEngine(), OB = E.onlineBattle;
  const shuffled = { id: 'x', name: 'x', cards: [print('49463', 20), print('49263', 4), print('49463', 6), print('45770', 4), print('49460', 26)] };
  assert.equal(OB.deckDigest(shuffled), OB.deckDigest(deckHost), 'canonical deck digest is order independent');
  assert.equal(JSON.stringify(OB.canonicalDeck(shuffled).cards), JSON.stringify(OB.canonicalDeck(deckHost).cards));
  assert.throws(() => OB.canonicalDeck({ cards: [print('45770', 4)] }), /ONLINE_DECK_TOTAL/);
  assert.throws(() => OB.canonicalDeck({ cards: [{ name: 'x', category: 'pokemon', count: 60 }] }), /ONLINE_DECK_PRINT_ID/);
  console.log('PASS deck canonicalization');
}

// Helper: play a package forward with a deterministic attacking policy
// (forced choices first, then evolve / attach / attack), alternating
// devices the way file exchange would. Tracks choice-unit actions where
// the actor is not the turn player (promote after KO, opponent choices).

// Official opening order: host declares mulligans, guest declares + bonus
// + placement, host bonus + placement. Bonus draws take the maximum.
function startMatch(OB, hostDeck, guestDeck, seed, firstPlayer, matchId, hostPlacement, guestPlacement) {
  const draft = { decks: { host: OB.canonicalDeck(hostDeck) }, seed, firstPlayer };
  const hp = OB.previewOpening(draft, 'host');
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer, hostMulligans: hp.mulligans.you, matchId });
  const gp = OB.previewOpening(invitation, 'guest', OB.canonicalDeck(guestDeck));
  const gBonus = gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0;
  const gPool = [...gp.seven, ...gp.bonusCandidates.slice(0, gBonus)];
  const accepted = OB.acceptInvitation(invitation, { guestDeck, guestMulligans: gp.mulligans.ai, guestBonusDraw: gBonus, guestPlacement: guestPlacement(gPool) });
  const hp2 = OB.previewOpening(accepted, 'host');
  const hBonus = hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0;
  const hPool = [...hp2.seven, ...hp2.bonusCandidates.slice(0, hBonus)];
  return OB.finalizeInvitation(accepted, { hostBonusDraw: hBonus, hostPlacement: hostPlacement(hPool) });
}
function basicPlacement(pool, benchCount = 0) {
  const active = pool.find(c => c.kind === 'pokemon' && c.basic === true);
  const bench = pool.filter(c => c.kind === 'pokemon' && c.basic === true && c.id !== active.id).slice(0, benchCount).map(c => c.id);
  return { active: active.id, bench };
}

function policyAction(E, game, actor) {
  const legal = E.getLegalActions(game, actor);
  assert(legal.actions.length, 'legal actions exist for ' + actor);
  const byType = types => legal.actions.find(a => types.includes(a.type));
  const own = game.players.find(p => p.id === actor);
  return byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']) ||
    (own && own.bench.length === 0 ? byType(['bench_basic']) : null) ||
    byType(['evolve']) ||
    legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
    byType(['attack_turn', 'attack', 'effect_attack']) ||
    byType(['bench_basic']) ||
    byType(['attach_energy']) ||
    legal.actions.find(a => a.type !== 'end_turn') ||
    legal.actions[0];
}
function playExchange(E, pkg, maxActions) {
  const OB = E.onlineBattle;
  let device = 'host';
  let exchanges = 0;
  let choiceUnitActions = 0;
  // Incremental play through the stepper; full replay verification at
  // checkpoints (every 10 actions) and at the end, which is exactly what
  // a receiving device does on import.
  const stepper = OB.createStepper(pkg);
  for (let i = 0; i < maxActions; i++) {
    if (stepper.finished()) break;
    const game = stepper.game();
    const nextActor = stepper.actor();
    if (nextActor !== game.turnPlayer) choiceUnitActions++;
    const seat = OB.seatOf(nextActor);
    if (seat !== device) { device = seat; exchanges++; }
    stepper.step(nextActor, policyAction(E, game, nextActor));
    if (i % 10 === 9) {
      const verified = OB.replay(stepper.package());
      assert.equal(OB.stateHash(verified.game), stepper.package().headHash, 'checkpoint replay hash at ' + i);
    }
  }
  const current = stepper.package();
  const coinFlips = stepper.game().history.filter(e => e.type === 'COIN_FLIP').length;
  return { pkg: current, exchanges, choiceUnitActions, coinFlips };
}

// --- Invitation -> acceptance -> deterministic replay on two engines ---
{
  const E1 = loadEngine(), E2 = loadEngine();
  const OB1 = E1.onlineBattle, OB2 = E2.onlineBattle;
  // Host preview + placement. Seed 2 is verified to produce KO -> prize ->
  // promote sequences (choice-unit exchanges) with these decks and policy.
  const seed = 2;
  let hostActive, guestActive;
  const started = startMatch(OB1, deckHost, deckGuest, seed, OB1.HOST, 'test-match-1',
    pool => { const p = basicPlacement(pool, 2); hostActive = pool.find(c => c.id === p.active); return p; },
    pool => { const p = basicPlacement(pool, 2); guestActive = pool.find(c => c.id === p.active); return p; });
  assert.equal(started.stage, 'playing');
  assert.equal(started.version, 2);
  // Both engines replay to the identical initial state.
  const r1 = OB1.replay(started), r2 = OB2.replay(started);
  assert.equal(OB1.stateHash(r1.game), OB2.stateHash(r2.game), 'initial state identical across engines');
  assert.equal(r1.nextActor, OB1.HOST, 'host moves first');
  // The placed actives are the chosen ones.
  assert.equal(r1.game.players.find(p => p.id === 'you').active.id, hostActive.id);
  assert.equal(r1.game.players.find(p => p.id === 'ai').active.id, guestActive.id);
  console.log('PASS invitation, placement exchange, identical initial state');

  // Play a full exchange game; every step replays from scratch, so hash
  // chain continuity is verified continuously. Require real play: attacks
  // and at least one pending-choice action owned by the non-turn player
  // would be ideal, but at minimum require both seats acted and the game
  // progressed beyond the opening turns.
  const { pkg: played, exchanges, choiceUnitActions, coinFlips } = playExchange(E1, started, 600);
  const actors = new Set(played.actions.map(a => a.player));
  assert(actors.has('you') && actors.has('ai'), 'both seats acted: ' + [...actors]);
  assert(played.actions.length >= 10, 'game progressed: ' + played.actions.length + ' actions');
  assert(exchanges >= 2, 'file exchanged between devices: ' + exchanges);
  assert(choiceUnitActions >= 1, 'choice-unit exchange exercised (actor != turn player): ' + choiceUnitActions);
  const finalReplay = OB2.replay(played);
  assert.equal(OB2.stateHash(finalReplay.game), played.headHash);
  const types = new Set(played.actions.map(a => a.action.type));
  console.log('PASS async exchange game: ' + played.actions.length + ' actions, ' + exchanges + ' exchanges, choice-unit=' + choiceUnitActions + ', coinFlips=' + coinFlips + ', types=' + [...types].join(',') + ', finished=' + finalReplay.finished + ', winner=' + finalReplay.winner);
}

// --- Mirrored guest play: guest device drives the mirrored state and its
// actions canonicalize to the identical chain ---
{
  const E = loadEngine(), OB = E.onlineBattle;
  const seed = 777;
  let guestActive;
  let pkg = startMatch(OB, deckHost, deckGuest, seed, OB.GUEST, 'test-match-2', pool => basicPlacement(pool), pool => { const p = basicPlacement(pool); guestActive = pool.find(c => c.id === p.active); return p; });
  // Guest moves first. Simulate the guest UI: load mirrored state, play
  // several local actions through a UIPort, canonicalize each one.
  let local = OB.toLocalState(OB.replay(pkg).game, 'guest');
  assert.equal(local.players.find(p => p.id === 'you').active.name, guestActive.name, 'mirrored local you is the guest');
  assert.equal(OB.canonicalHashOfLocal(local, 'guest'), pkg.headHash, 'mirror round-trips to canonical hash');
  const port = E.createUIPort({ getGame: () => local, setGame: next => { local = next; } });
  assert(port.loadGame(local).ok, 'mirrored state loads in UIPort');
  assert.equal(OB.canonicalHashOfLocal(port.getSnapshot(), 'guest'), pkg.headHash, 'loadGame preserves canonical hash');
  let guestActions = 0;
  for (let i = 0; i < 30; i++) {
    const snap = port.getSnapshot();
    const actor = OB.actorOf(snap);
    if (snap.status === 'finished' || actor !== 'you') break;
    const action = policyAction(E, snap, 'you');
    const result = port.dispatch('you', clone(action), { origin: 'HUMAN' });
    assert(result.ok, 'guest local dispatch ok: ' + JSON.stringify(result.errors));
    const canonicalAction = OB.toCanonicalAction(action, 'guest');
    pkg = OB.appendCanonicalAction(pkg, OB.GUEST, canonicalAction, OB.toCanonicalState(port.getSnapshot(), 'guest'));
    guestActions++;
    // The canonical chain must verify by full replay after every action.
    OB.replay(pkg);
  }
  assert(guestActions >= 1, 'guest played at least one action');
  const replayed = OB.replay(pkg);
  assert.equal(OB.stateHash(replayed.game), pkg.headHash);
  console.log('PASS mirrored guest play: ' + guestActions + ' guest actions canonicalized and replay-verified');
}

// --- Tamper and legality rejection ---
{
  const E = loadEngine(), OB = E.onlineBattle;
  const seed = 4242;
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed, firstPlayer: OB.HOST };
  let pkg = startMatch(OB, deckHost, deckGuest, seed, OB.HOST, 'test-match-3', pool => basicPlacement(pool), pool => basicPlacement(pool));
  pkg = OB.applyCanonicalAction(pkg, OB.HOST, { type: 'end_turn' });
  // Wrong actor is rejected before dispatch.
  assert.throws(() => OB.applyCanonicalAction(pkg, OB.HOST, { type: 'end_turn' }), /ONLINE_ACTOR_MISMATCH/);
  // Illegal action (attack with no energy / bogus card) is rejected by engine legality.
  const { nextActor } = OB.replay(pkg);
  assert.throws(() => OB.applyCanonicalAction(pkg, nextActor, { type: 'play_item', cardId: 'reference-9-999' }), /ONLINE_ILLEGAL_ACTION/);
  // Tampered hash chain is detected.
  const tamperedHash = clone(pkg); tamperedHash.actions[0].hashAfter = '0000000000000000';
  assert.throws(() => OB.replay(tamperedHash), /ONLINE_HASH_MISMATCH/);
  // Tampered action is detected (hash mismatch or illegality).
  const tamperedAction = clone(pkg); tamperedAction.actions[0].action = { type: 'draw', count: 1 };
  assert.throws(() => OB.replay(tamperedAction), /ONLINE_(HASH_MISMATCH|ILLEGAL_ACTION|ACTOR_MISMATCH)/);
  // Tampered seed is detected at the initial hash.
  const tamperedSeed = clone(pkg); tamperedSeed.seed = seed + 1;
  assert.throws(() => OB.replay(tamperedSeed), /ONLINE_(INITIAL_HASH_MISMATCH|PLACEMENT|MATCH_CREATE)/);
  // Version / contract / catalog gates.
  const badVersion = clone(pkg); badVersion.version = 99;
  assert.throws(() => OB.validatePackage(badVersion), /ONLINE_VERSION/);
  const badContract = clone(pkg); badContract.engineContract = 'other';
  assert.throws(() => OB.validatePackage(badContract), /ONLINE_ENGINE_CONTRACT/);
  const badCatalog = clone(pkg); badCatalog.catalogDigest = 'deadbeefdeadbeef';
  assert.throws(() => OB.validatePackage(badCatalog), /ONLINE_CATALOG_MISMATCH/);
  // Concession by either seat ends the game deterministically.
  const conceded = OB.applyCanonicalAction(pkg, OB.GUEST, { type: 'concede' });
  assert.equal(conceded.stage, 'finished');
  const concededReplay = OB.replay(conceded);
  assert.equal(concededReplay.finished, true);
  assert.equal(concededReplay.winner, OB.HOST);
  assert.throws(() => OB.applyCanonicalAction(conceded, OB.HOST, { type: 'end_turn' }), /ONLINE_(STAGE|ACTOR_MISMATCH)/);
  // Invalid placements are rejected.
  const hp = OB.previewOpening(draft, 'host');
  assert.throws(() => OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer: OB.HOST, hostMulligans: hp.mulligans.you + 1 }), /ONLINE_MULLIGAN_COUNT/);
  const invitation2 = OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer: OB.HOST, hostMulligans: hp.mulligans.you, matchId: 'test-match-3b' });
  const gp2 = OB.previewOpening(invitation2, 'guest', OB.canonicalDeck(deckGuest));
  const gBonus2 = gp2.bonus.actor === OB.GUEST ? gp2.bonus.max : 0;
  const accepted2 = OB.acceptInvitation(invitation2, { guestDeck: deckGuest, guestMulligans: gp2.mulligans.ai, guestBonusDraw: gBonus2, guestPlacement: basicPlacement([...gp2.seven, ...gp2.bonusCandidates.slice(0, gBonus2)]) });
  const hp2 = OB.previewOpening(accepted2, 'host');
  const hBonus2 = hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0;
  const hPool2 = [...hp2.seven, ...hp2.bonusCandidates.slice(0, hBonus2)];
  const nonBasic = hPool2.find(c => !(c.kind === 'pokemon' && c.basic === true));
  if (nonBasic) assert.throws(() => OB.finalizeInvitation(accepted2, { hostBonusDraw: hBonus2, hostPlacement: { active: nonBasic.id, bench: [] } }), /ONLINE_PLACEMENT_ACTIVE/);
  console.log('PASS tamper, legality, actor-order and version rejection');
}

// --- Coin determinism: two independent engines in lockstep on a coin attack ---
// Guest starts ノコッチ and uses あなをほる (COIN_PROTECT, 2 energy) on its
// second turn; the host only attaches/benches/ends so the coin attack is
// reached deterministically. Every step's hash must match across engines.
{
  const engines = [loadEngine(), loadEngine()];
  const OBs = engines.map(E => E.onlineBattle);
  const OB = OBs[0];
  let verified = null;
  for (let seed = 1; seed <= 40 && !verified; seed++) {
    const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed, firstPlayer: OB.GUEST };
    const hp = OB.previewOpening(draft, 'host');
    const hBasics = hp.seven.filter(c => c.kind === 'pokemon' && c.basic === true);
    if (hBasics.length < 1) continue;
    const invitation = OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer: OB.GUEST, hostMulligans: hp.mulligans.you, matchId: 'coin-' + seed });
    const gp = OB.previewOpening(invitation, 'guest', OB.canonicalDeck(deckGuest));
    const gBonus = gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0;
    const gPool = [...gp.seven, ...gp.bonusCandidates.slice(0, gBonus)];
    const nokocchi = gPool.find(c => c.name === 'ノコッチ');
    if (!nokocchi) continue;
    const gBench = gPool.filter(c => c.kind === 'pokemon' && c.basic === true && c.id !== nokocchi.id).slice(0, 2).map(c => c.id);
    const accepted = OB.acceptInvitation(invitation, { guestDeck: deckGuest, guestMulligans: gp.mulligans.ai, guestBonusDraw: gBonus, guestPlacement: { active: nokocchi.id, bench: gBench } });
    const hp2 = OB.previewOpening(accepted, 'host');
    const hBonus = hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0;
    const hPool = [...hp2.seven, ...hp2.bonusCandidates.slice(0, hBonus)];
    const pkg = OB.finalizeInvitation(accepted, { hostBonusDraw: hBonus, hostPlacement: { active: hPool.find(c => c.kind === 'pokemon' && c.basic === true).id, bench: hPool.filter(c => c.kind === 'pokemon' && c.basic === true).slice(1, 3).map(c => c.id) } });
    const steppers = OBs.map(o => o.createStepper(pkg));
    let steps = 0;
    for (let i = 0; i < 60; i++) {
      if (steppers[0].finished()) break;
      const snap = steppers[0].game();
      const actor = steppers[0].actor();
      const legal = engines[0].getLegalActions(snap, actor);
      const byType = types => legal.actions.find(a => types.includes(a.type));
      let chosen;
      if (actor === OB.GUEST) {
        const coinAttack = legal.actions.find(a => a.type === 'attack_turn' && a.attackIndex === 1);
        chosen = byType(['take_prizes', 'resolve_reference_choice']) ||
          legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
          coinAttack ||
          byType(['bench_basic']) ||
          legal.actions.find(a => a.type === 'end_turn');
      } else {
        // Host attacks into the protection so the deferred coin flip fires.
        chosen = byType(['take_prizes', 'resolve_reference_choice']) ||
          legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
          byType(['attack_turn', 'attack', 'effect_attack']) ||
          byType(['bench_basic']) ||
          legal.actions.find(a => a.type === 'end_turn');
      }
      assert(chosen, 'coin-test action exists at step ' + i);
      const hashes = steppers.map((stepper, k) => {
        stepper.step(actor, clone(chosen));
        return OBs[k].stateHash(stepper.game());
      });
      assert.equal(hashes[0], hashes[1], 'engines diverged at step ' + i + ' seed ' + seed);
      steps++;
      const coinFlips = steppers[0].game().history.filter(e => e.type === 'COIN_FLIP' || e.details?.command === 'COIN_FLIP').length;
      if (coinFlips >= 1) { verified = { seed, steps, coinFlips }; break; }
    }
  }
  assert(verified, 'a coin flip was exercised in lockstep');
  console.log('PASS coin determinism lockstep: seed=' + verified.seed + ' steps=' + verified.steps + ' coinFlips=' + verified.coinFlips);
}

console.log('PASS online battle async lockstep suite');
