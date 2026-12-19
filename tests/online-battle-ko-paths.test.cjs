'use strict';
// Knockout-path seat-symmetry suite for online lockstep. Every route that
// knocks out a Pokemon makes the other seat take a prize (and the owner
// promote), so each route is exercised with the GUEST as the actor through
// the UI recording path, asserting canonical replay hash equality per step:
//  1. Plain attack KO by the guest.
//  2. Direct-knockout attack with recoil self-KO by the guest
//     (ナンジャモのマルマイン「どきどきボム」: coin flip, both actives KO).
//  3. Pokemon-Checkup KO: guest poisons the host active; the KO lands
//     during checkup, the guest takes the prize.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const records = E.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byId = i => records.find(r => String(r.officialCardId) === i);
const entry = (r, count) => { assert(r, 'record exists'); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId }; };
const deckPlain = { id: 'plain', name: '通常', cards: [entry(byId('45202'), 4), entry(byId('46559'), 4), entry(byId('45770'), 4), entry(byId('45759'), 4), entry(byId('49463'), 44)] };
const deckAttack = { id: 'attack', name: '攻撃', cards: [entry(byId('45770'), 4), entry(byId('49263'), 4), entry(byId('49460'), 26), entry(byId('49463'), 26)] };
const deckBomb2 = { id: 'dokidoki', name: 'どきどき', cards: [entry(byId('47034'), 4), entry(byId('47035'), 4), entry(byId('49462'), 52)] };
const deckPoison = { id: 'poison', name: 'どく', cards: [entry(byId('45759'), 4), entry(byId('49465'), 56)] };
const dokidokiId = byId('47035').attacks.find(a => a.name === 'どきどきボム').effectId;
const poisonId = byId('45759').attacks.find(a => a.name === 'どくえき').effectId;

function placementFor(pkg, seat, deck) {
  const preview = OB.previewOpening(pkg, seat, seat === 'guest' ? OB.canonicalDeck(deck) : undefined);
  const bonus = preview.bonus.actor === (seat === 'guest' ? OB.GUEST : OB.HOST) ? preview.bonus.max : 0;
  const pool = [...preview.seven, ...preview.bonusCandidates.slice(0, bonus)];
  const basic = pool.find(c => c.kind === 'pokemon' && c.basic === true);
  const bench = pool.filter(c => c !== basic && c.kind === 'pokemon' && c.basic === true).slice(0, 2).map(c => c.id);
  return { placement: { active: basic.id, bench }, bonus, preview };
}
function startedPackage(seed, hostDeck, guestDeck) {
  const draft = { decks: { host: OB.canonicalDeck(hostDeck) }, seed, firstPlayer: OB.HOST };
  const hostPreview = OB.previewOpening(draft, 'host');
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'ko-paths-' + seed });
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
const settled = g => !g.pendingPrizeSelection && !(g.pendingPrizeSelectionQueue || []).length && !g.pendingReferenceChoice;
const ONLY = process.env.KO_ONLY ? Number(process.env.KO_ONLY) : 0;
const runCase = n => ONLY === 0 || ONLY === n;

function playUiPath(seed, { hostDeck, guestDeck, guestPolicy, maxSteps = 400, stopWhen = () => false } = {}) {
  let pkg = startedPackage(seed, hostDeck, guestDeck);
  const stepper = OB.createStepper(pkg);
  const ports = { host: makeLocal(stepper.game(), 'host'), guest: makeLocal(stepper.game(), 'guest') };
  let stopped = false;
  for (let step = 0; step < maxSteps && !stopped; step++) {
    const nextActor = stepper.actor();
    assert(nextActor, 'game not finished before stop condition (step ' + step + ')');
    const seat = OB.seatOf(nextActor);
    const port = ports[seat];
    const game = port.getSnapshot();
    const legal = E.getLegalActions(game, 'you');
    assert(legal.actions.length, 'legal actions exist');
    const byType = types => legal.actions.find(a => types.includes(a.type));
    const own = game.players.find(p => p.id === 'you');
    let action = byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']);
    if (!action && seat === 'guest') action = guestPolicy({ game, legal, byType, own });
    if (!action) {
      action = (own && own.bench.length < 3 ? byType(['bench_basic']) : null) ||
        legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
        byType(['end_turn']) || legal.actions[0];
    }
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
  return { pkg, stepper, stopped };
}

// --- 1. Guest plain attack KO ------------------------------------------------
if (runCase(1)) {
  let done = null;
  for (let seed = 21; seed < 26 && !done; seed++) {
    try {
      const r = playUiPath(seed, {
        hostDeck: deckPlain, guestDeck: deckAttack, maxSteps: 160,
        guestPolicy: ({ byType, own, legal }) =>
          byType(['evolve']) ||
          (own.bench.length < 3 ? byType(['bench_basic']) : null) ||
          legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
          byType(['attack_turn', 'attack', 'effect_attack']) ||
          byType(['end_turn']),
        stopWhen: g => settled(g) && g.players.find(p => p.id === OB.GUEST).prizes < 6
      });
      if (r.stopped) done = r;
    } catch (e) {
      if (/canonical replay hash/.test(e.message)) throw e;
      if (!/game not finished/.test(e.message)) throw e;
    }
  }
  assert(done, 'a seed reached the guest attack KO resolution');
  const { pkg, stepper } = done;
  const g = stepper.game();
  assert.ok(g.players.find(p => p.id === OB.HOST).active, 'host promoted after attack KO');
  const { game } = OB.replay(pkg);
  assert.equal(OB.stateHash(game), pkg.headHash, 'guest attack-KO chain replays identically');
  console.log('PASS guest plain attack KO replays identically');
}

// --- 2. Guest direct-KO attack with recoil self-KO ---------------------------
if (runCase(2)) {
  let done = null;
  for (let seed = 31; seed < 39 && !done; seed++) {
    try {
      const r = playUiPath(seed, {
        hostDeck: deckPlain, guestDeck: deckBomb2, maxSteps: 160,
        guestPolicy: ({ byType, own, legal, game }) => {
          const foe = game.players.find(p => p.id === 'ai');
          const bomb = own.active?.name === 'ナンジャモのマルマイン'
            ? legal.actions.find(a => a.type === 'attack_turn' && a.attackIndex === 0)
            : null;
          if (bomb && own.bench.length >= 1 && foe.bench.length >= 1) return bomb;
          return byType(['evolve']) ||
            (own.bench.length < 3 ? byType(['bench_basic']) : null) ||
            legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
            byType(['end_turn']);
        },
        stopWhen: g => settled(g) && g.players.every(p => p.prizes < 6)
      });
      if (r.stopped) done = r;
    } catch (e) {
      if (!/game not finished|canonical replay hash/.test(e.message)) throw e;
      if (/canonical replay hash/.test(e.message)) throw e; // divergence is the bug under test
    }
  }
  assert(done, 'a seed reached the double-KO dokidoki resolution');
  const g = done.stepper.game();
  assert.ok(g.players.find(p => p.id === OB.HOST).active, 'host promoted after direct KO');
  assert.ok(g.players.find(p => p.id === OB.GUEST).active, 'guest promoted after recoil self-KO');
  const { game } = OB.replay(done.pkg);
  assert.equal(OB.stateHash(game), done.pkg.headHash, 'direct-KO chain replays identically');
  console.log('PASS guest direct-KO attack with recoil self-KO replays identically');
}

// --- 3. Checkup KO from guest poison -----------------------------------------
if (runCase(3)) {
  // The KO must land at the checkup after the GUEST's own turn, so the
  // guest records the end_turn action whose resolution takes the prize.
  // (A checkup KO after the host's turn is recorded by the host and is
  // seat-symmetric even without the fix.) Soften with かいてんアタック
  // (40) first so the poison ticks reach the KO on a guest checkup.
  let done = null;
  for (let seed = 41; seed < 61 && !done; seed++) {
    try {
      const r = playUiPath(seed, {
        hostDeck: deckPlain, guestDeck: deckPoison, maxSteps: 200,
        guestPolicy: ({ byType, own, legal, game }) => {
          const foe = game.players.find(p => p.id === 'ai');
          const poisoned = foe.active && (foe.active.statusCondition === 'POISONED' || (foe.active.referenceExtraStatuses || []).includes('POISONED'));
          const poison = own.active?.name === 'フシデ'
            ? legal.actions.find(a => a.type === 'attack_turn' && a.attackIndex === 0)
            : null;
          const soften = own.active?.name === 'フシデ'
            ? legal.actions.find(a => a.type === 'attack_turn' && a.attackIndex === 1)
            : null;
          if (poisoned) return byType(['end_turn']);
          if (foe.active && foe.active.damage < 40 && soften) return soften;
          if (poison) return poison;
          return (own.bench.length < 3 ? byType(['bench_basic']) : null) ||
            legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
            byType(['end_turn']);
        },
        stopWhen: g => settled(g) && g.players.find(p => p.id === OB.GUEST).prizes < 6
      });
      const ko = r.stepper.game().history.find(e => e.type === 'knockout' && e.details?.knockoutPhase === 'pokemon_checkup');
      if (r.stopped && ko && ko.player === OB.GUEST) done = r;
    } catch (e) {
      if (/canonical replay hash/.test(e.message)) throw e;
      if (!/game not finished/.test(e.message)) throw e;
    }
  }
  assert(done, 'a seed reached a guest-recorded checkup KO');
  const { pkg, stepper } = done;
  const g = stepper.game();
  assert.ok(g.history.some(e => e.type === 'knockout' && e.details?.knockoutPhase === 'pokemon_checkup' && e.player === OB.GUEST),
    'the KO landed during Pokemon Checkup after the guest turn');
  assert.ok(g.players.find(p => p.id === OB.HOST).active, 'host promoted after checkup KO');
  const { game } = OB.replay(pkg);
  assert.equal(OB.stateHash(game), pkg.headHash, 'checkup-KO chain replays identically');
  console.log('PASS guest poison checkup KO replays identically');
}

console.log('PASS online battle KO paths suite');
