'use strict';
// Cursed Bomb (サマヨール) seat-symmetry regression suite for online lockstep.
// Cursed Bomb knocks out the user's own Dusclops and puts 5 damage counters
// on one opponent Pokemon. The knockout makes the OPPONENT take a prize and
// the user promote a new active, so it exercises prize selection for the
// non-actor seat in both directions:
//  1. Guest uses Cursed Bomb (counters do not KO): host prize choice and
//     guest promotion recorded through the UI path replay identically.
//  2. Host uses Cursed Bomb: symmetric.
//  3. Guest Cursed Bomb counters KO the host active (simultaneous KO):
//     both seats take prizes, both promote, hashes stay identical.
//  4. Single-player (non-online) Cursed Bomb still resolves for both the
//     human seat (manual prize for the human when the AI bombs) and the
//     AI seat (automatic prize).
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const records = E.getReferenceEffectCatalog({ includeExtensions: true }).records;
const mid = records.find(r => r.name === 'サマヨール' && r.abilities?.some(a => a.name === 'カースドボム' && a.plan?.selfKnockout));
const base = records.find(r => r.name === 'ヨマワル' && r.facts?.basic && r.attacks?.every(a => a.plan) && r.abilities?.every(a => a.plan));
assert(mid && base, 'Dusclops line records exist');
const byId = i => records.find(r => String(r.officialCardId) === i);
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const bombId = mid.abilities.find(a => a.name === 'カースドボム').effectId;
const isBomb = a => a.type === 'use_ability' && a.abilityId === bombId;
const deckBomb = { id: 'bomb-deck', name: 'カースドボム', cards: [entry(base, 4), entry(mid, 4), entry(byId('49463'), 52)] };
const deckPlain = { id: 'plain-deck', name: '通常', cards: [entry(byId('45202'), 4), entry(byId('46559'), 4), entry(byId('49463'), 52)] };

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
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'cursed-bomb-' + seed });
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
function policyAction(port, { bombSeat = null, seat = null, softenFirst = false } = {}) {
  const game = port.getSnapshot();
  const legal = E.getLegalActions(game, 'you');
  assert(legal.actions.length, 'legal actions exist');
  const byType = types => legal.actions.find(a => types.includes(a.type));
  const own = game.players.find(p => p.id === 'you');
  const foe = game.players.find(p => p.id === 'ai');
  const pending = byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']);
  if (pending) return pending;
  if (seat === bombSeat) {
    const bomb = legal.actions.find(isBomb);
    if (bomb && softenFirst && foe.active && foe.active.damage + 50 < foe.active.hp) {
      // Soften the opponent active with an attack first so the bomb's
      // 5 counters finish it (simultaneous KO case).
      const attack = byType(['attack_turn', 'attack', 'effect_attack']);
      if (attack) return attack;
    }
    if (bomb && own.bench.length >= 1 && foe.bench.length >= 1) {
      // Prefer a bomb action whose counter target is the opponent active.
      const selValues = v => Array.isArray(v) ? v.flatMap(selValues) : v && typeof v === 'object' ? Object.values(v).flatMap(selValues) : [v];
      const targeted = legal.actions.filter(isBomb).find(a => selValues(a.selections || {}).includes(foe.active?.id));
      return targeted || bomb;
    }
    return byType(['evolve']) ||
      (own && own.bench.length < 3 ? byType(['bench_basic']) : null) ||
      legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
      byType(['end_turn']) ||
      legal.actions[0];
  }
  // Non-bomb seat stays passive so the Dusclops line survives to evolve.
  return (own && own.bench.length < 3 ? byType(['bench_basic']) : null) ||
    legal.actions.find(a => a.type === 'attach_energy' && a.target === 'active') ||
    byType(['end_turn']) ||
    legal.actions[0];
}
// Play through the UI recording path, asserting canonical replay hash
// equality after every action. Returns when stopWhen(canonicalGame) holds.
function playUiPath(seed, { hostDeck, guestDeck, bombSeat, maxSteps = 300, stopWhen = () => false, softenFirst = false } = {}) {
  let pkg = startedPackage(seed, hostDeck, guestDeck);
  const stepper = OB.createStepper(pkg);
  const ports = { host: makeLocal(stepper.game(), 'host'), guest: makeLocal(stepper.game(), 'guest') };
  let bombUsed = false, stopped = false;
  for (let step = 0; step < maxSteps && !stopped; step++) {
    const nextActor = stepper.actor();
    assert(nextActor, 'game not finished before stop condition (step ' + step + ')');
    const seat = OB.seatOf(nextActor);
    const port = ports[seat];
    const action = policyAction(port, { bombSeat, seat, softenFirst });
    const result = port.dispatch('you', action);
    assert(result.ok, 'dispatch ok: ' + (result.errors || []).join('/'));
    if (isBomb(action)) bombUsed = true;
    const canonicalAction = OB.toCanonicalAction(action, seat);
    pkg = OB.appendCanonicalAction(pkg, nextActor, canonicalAction, OB.toCanonicalState(port.getSnapshot(), seat));
    const stepped = stepper.step(nextActor, canonicalAction);
    assert.equal(stepped.headHash, pkg.headHash,
      'canonical replay hash matches UI-recorded hash after ' + action.type + ' (seq ' + pkg.actions.length + ')');
    ports[seat === 'host' ? 'guest' : 'host'] = makeLocal(stepper.game(), seat === 'host' ? 'guest' : 'host');
    if (bombUsed && stopWhen(stepper.game())) stopped = true;
  }
  return { pkg, stepper, bombUsed, stopped };
}
const settled = g => !g.pendingPrizeSelection && !(g.pendingPrizeSelectionQueue || []).length && !g.pendingReferenceChoice;
const ONLY = process.env.CB_ONLY ? Number(process.env.CB_ONLY) : 0;
const runCase = n => ONLY === 0 || ONLY === n;

// --- 1. Guest Cursed Bomb ---------------------------------------------------
if (runCase(1)) {
  const { pkg, stepper, bombUsed, stopped } = playUiPath(11, {
    hostDeck: deckPlain, guestDeck: deckBomb, bombSeat: 'guest',
    stopWhen: g => settled(g) && g.players.find(p => p.id === OB.HOST).prizes < 6
  });
  assert(bombUsed && stopped, 'guest Cursed Bomb resolved with host prize taken');
  const g = stepper.game();
  assert.ok(g.players.find(p => p.id === OB.GUEST).active, 'guest promoted a new active after self-KO');
  assert.equal(g.players.find(p => p.id === OB.HOST).prizes, 5, 'host took exactly 1 prize for the self-KO');
  const { game } = OB.replay(pkg);
  assert.equal(OB.stateHash(game), pkg.headHash, 'guest Cursed Bomb chain replays identically');
  console.log('PASS guest Cursed Bomb replays identically (host prize + guest promotion)');
}

// --- 2. Host Cursed Bomb ----------------------------------------------------
if (runCase(2)) {
  const { pkg, stepper, bombUsed, stopped } = playUiPath(12, {
    hostDeck: deckBomb, guestDeck: deckPlain, bombSeat: 'host',
    stopWhen: g => settled(g) && g.players.find(p => p.id === OB.GUEST).prizes < 6
  });
  assert(bombUsed && stopped, 'host Cursed Bomb resolved with guest prize taken');
  const g = stepper.game();
  assert.ok(g.players.find(p => p.id === OB.HOST).active, 'host promoted a new active after self-KO');
  assert.equal(g.players.find(p => p.id === OB.GUEST).prizes, 5, 'guest took exactly 1 prize for the self-KO');
  const { game } = OB.replay(pkg);
  assert.equal(OB.stateHash(game), pkg.headHash, 'host Cursed Bomb chain replays identically');
  console.log('PASS host Cursed Bomb replays identically (guest prize + host promotion)');
}

// --- 3. Guest Cursed Bomb counters KO the host active (simultaneous KO) -----
if (runCase(3)) {
  const { pkg, stepper, bombUsed, stopped } = playUiPath(13, {
    hostDeck: deckPlain, guestDeck: deckBomb, bombSeat: 'guest', softenFirst: true,
    stopWhen: g => settled(g) && g.players.every(p => p.prizes < 6)
  });
  assert(bombUsed && stopped, 'simultaneous-KO Cursed Bomb resolved');
  const g = stepper.game();
  const { game: replayed } = OB.replay(pkg);
  assert.equal(OB.stateHash(replayed), pkg.headHash, 'simultaneous-KO Cursed Bomb chain replays identically');
  assert.equal(g.players.find(p => p.id === OB.HOST).prizes, 5, 'host took 1 prize for Dusclops self-KO');
  assert.equal(g.players.find(p => p.id === OB.GUEST).prizes, 5, 'guest took 1 prize for counter KO');
  assert.ok(g.players.find(p => p.id === OB.HOST).active, 'host promoted after counter KO');
  assert.ok(g.players.find(p => p.id === OB.GUEST).active, 'guest promoted after self-KO');
  console.log('PASS Cursed Bomb simultaneous KO queues both prize recipients symmetrically');
}

// --- 4. Single-player Cursed Bomb -------------------------------------------
if (runCase(4)) {
  const build = (decks = [deckBomb, deckPlain]) => {
    let n = 456;
    const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
    const built = E.createReferenceValidationMatch({ decks }, { rng, firstPlayer: 'you', firstDeck: 0 });
    assert(built.ok, JSON.stringify(built.errors));
    return built;
  };
  // Human ('you') bombs: AI takes its prize automatically, human promotes.
  {
    let g = build().game;
    const port = E.createUIPort({ getGame: () => g, setGame: v => { g = v; } });
    const own = g.players.find(p => p.id === 'you');
    const pull = (p, rec) => { for (const z of [p.hand, p.deck]) { const i = z.findIndex(c => c.validationReference.officialCardId === rec.officialCardId); if (i >= 0) return z.splice(i, 1)[0]; } throw Error('fixture card missing'); };
    const evo = pull(own, mid); own.hand.push(evo);
    const benchCard = pull(own, base); own.hand.push(benchCard);
    g.turnNumber = 3; g.pendingReferenceChoice = null;
    const idOf = x => x.id || x.cardId;
    const evoAction = E.getLegalActions(g, 'you').actions.find(a => a.type === 'evolve' && a.cardId === idOf(evo));
    assert(evoAction && port.dispatch('you', evoAction).ok, 'evolve Dusclops');
    const benchAction = E.getLegalActions(g, 'you').actions.find(a => a.type === 'bench_basic' && a.cardId === idOf(benchCard));
    assert(benchAction && port.dispatch('you', benchAction).ok, 'bench a basic');
    const bomb = E.getLegalActions(g, 'you').actions.find(isBomb);
    assert(bomb, 'Cursed Bomb is a legal action for the human');
    const r = port.dispatch('you', bomb);
    assert(r.ok, 'human Cursed Bomb dispatch: ' + (r.errors || []).join('/'));
    for (let guard = 0; guard < 12 && (g.pendingPrizeSelection || g.pendingReferenceChoice); guard++) {
      const actor = g.pendingPrizeSelection?.playerId || g.pendingReferenceChoice?.playerId;
      const actions = E.getLegalActions(g, actor).actions;
      assert(actions.length, 'legal actions for pending actor ' + actor);
      const a = actions.find(x => x.type === 'take_prizes') || actions[0];
      assert(port.dispatch(actor, a).ok, 'resolve pending for ' + actor);
    }
    assert.equal(g.players.find(p => p.id === 'ai').prizes, 5, 'AI took 1 prize for the self-KO');
    assert.ok(g.players.find(p => p.id === 'you').active, 'human promoted after self-KO');
    console.log('PASS single-player human Cursed Bomb resolves (AI prize + human promotion)');
  }
  // AI bombs: human takes the prize by manual selection.
  {
    let g = build([deckPlain, deckBomb]).game;
    const port = E.createUIPort({ getGame: () => g, setGame: v => { g = v; } });
    const ai = g.players.find(p => p.id === 'ai');
    const pull = (p, rec) => { for (const z of [p.hand, p.deck]) { const i = z.findIndex(c => c.validationReference.officialCardId === rec.officialCardId); if (i >= 0) return z.splice(i, 1)[0]; } throw Error('fixture card missing'); };
    // Evolve the AI active into Dusclops through the legal-action path and
    // bench a survivor, on the AI turn.
    const evo = pull(ai, mid); ai.hand.push(evo);
    const benchCard = pull(ai, base); ai.hand.push(benchCard);
    g.turnPlayer = 'ai'; g.phase = 'main'; g.turnNumber = 4; g.pendingReferenceChoice = null; g.pendingPrizeSelection = null;
    const idOf = x => x.id || x.cardId;
    const evoAction = E.getLegalActions(g, 'ai').actions.find(a => a.type === 'evolve' && a.cardId === idOf(evo));
    assert(evoAction && port.dispatch('ai', evoAction).ok, 'AI evolves Dusclops');
    const benchAction = E.getLegalActions(g, 'ai').actions.find(a => a.type === 'bench_basic' && a.cardId === idOf(benchCard));
    assert(benchAction && port.dispatch('ai', benchAction).ok, 'AI benches a basic');
    const bomb = E.getLegalActions(g, 'ai').actions.find(isBomb);
    assert(bomb, 'Cursed Bomb is a legal action for the AI');
    const r = port.dispatch('ai', bomb);
    assert(r.ok, 'AI Cursed Bomb dispatch: ' + (r.errors || []).join('/'));
    for (let guard = 0; guard < 12 && (g.pendingPrizeSelection || g.pendingReferenceChoice); guard++) {
      const actor = g.pendingPrizeSelection?.playerId || g.pendingReferenceChoice?.playerId;
      const actions = E.getLegalActions(g, actor).actions;
      assert(actions.length, 'legal actions for pending actor ' + actor);
      const a = actions.find(x => x.type === 'take_prizes') || actions[0];
      assert(port.dispatch(actor, a).ok, 'resolve pending for ' + actor);
    }
    assert.equal(g.players.find(p => p.id === 'you').prizes, 5, 'human took 1 prize for the AI self-KO');
    assert.ok(g.players.find(p => p.id === 'ai').active, 'AI promoted after self-KO');
    console.log('PASS single-player AI Cursed Bomb resolves (human manual prize + AI promotion)');
  }
}

console.log('PASS online battle Cursed Bomb suite');
