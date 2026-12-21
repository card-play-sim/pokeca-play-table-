'use strict';
// Official opening order: first/second decision, mulligan declarations
// (declared hands are revealed to the opponent), the bonus draw for the
// side that mulliganed less, placement, then prizes. All setup choices
// finish before the battle starts: no mulligan choice may be pending at
// battle start, in single-player or online play.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadEngine() {
  const sandbox = { window: {}, performance, console, Math, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const manifest = JSON.parse(fs.readFileSync('data/fixed-test-decks.json', 'utf8'));
const rng = seed => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const isBasic = c => c.kind === 'pokemon' && c.basic === true;

// --- Single-player: declarations, bonus, placement, prizes ---------------
{
  let sawYouBonus = false, sawAiBonus = false, sawEqual = false, sawBonusPlacement = false;
  for (let seed = 1; seed <= 400 && !(sawYouBonus && sawAiBonus && sawEqual && sawBonusPlacement); seed++) {
    const make = choices => E.createReferenceValidationMatch(manifest, { firstDeck: 0, rng: rng(seed), startingBench: { you: [] }, ...choices });
    const auto = make({});
    if (!auto.ok) continue;
    const { you: my, ai: ma } = auto.mulligans;
    const diff = my - ma;
    const youBonus = diff < 0 ? Math.min(-diff, 53) : 0;
    const result = make({ mulligans: { you: my, ai: ma }, bonusDraws: { you: youBonus } });
    assert(result.ok, 'declared creation ok, seed ' + seed);
    assert(!result.game.pendingReferenceChoice || result.game.pendingReferenceChoice.kind !== 'MULLIGAN', 'no mulligan choice pending at battle start, seed ' + seed);
    // Reveals: exactly the declared hands, each without a Basic; the kept
    // hand is never revealed.
    assert.equal(result.openingAttempts.you.length, my + 1);
    assert.equal(result.mulliganReveals.you.length, my);
    assert(result.mulliganReveals.you.every(h => !h.some(isBasic)), 'revealed hands have no Basic');
    assert(result.openingAttempts.you[my].some(isBasic), 'kept hand has a Basic');
    assert(!result.mulliganReveals.you.some(h => h === result.openingAttempts.you[my]), 'kept hand is not revealed');
    assert.equal(result.mulliganReveals.ai.length, ma);
    // Bonus actor and pool.
    assert.equal(result.bonus.actor, diff < 0 ? 'you' : diff > 0 ? 'ai' : null);
    assert.equal(result.openingPools.you.seven.length, 7);
    // Prizes come after the bonus draw: bonus cards are never prizes and
    // every card is conserved.
    const you = result.game.players.find(p => p.id === 'you');
    const prizeIds = new Set(you.prizeCards.map(c => c.id));
    assert.equal(you.prizeCards.length, 6);
    for (const card of result.bonus.cards.you) assert(!prizeIds.has(card.id), 'bonus card is not a prize');
    const all = [you.active, ...you.bench, ...you.hand, ...you.deck, ...you.prizeCards];
    assert.equal(all.length, 60); assert.equal(new Set(all.map(c => c.id)).size, 60);
    if (diff < 0) sawYouBonus = true; else if (diff > 0) sawAiBonus = true; else sawEqual = true;
    // A bonus-drawn Basic can be placed as the Active.
    if (result.bonus.actor === 'you' && result.bonus.cards.you.some(isBasic)) {
      const bonusBasic = result.bonus.cards.you.find(isBasic);
      const placed = make({ mulligans: { you: my, ai: ma }, bonusDraws: { you: youBonus }, startingActive: { you: bonusBasic.id } });
      assert(placed.ok, 'bonus placement ok, seed ' + seed);
      assert.equal(placed.game.players.find(p => p.id === 'you').active.id, bonusBasic.id);
      sawBonusPlacement = true;
    }
    // Wrong declarations and unavailable bonus draws are rejected.
    assert.throws(() => make({ mulligans: { you: my + 1, ai: ma }, bonusDraws: { you: 0 } }), /declared mulligan|kept opening/);
    if (diff >= 0) assert.throws(() => make({ mulligans: { you: my, ai: ma }, bonusDraws: { you: 1 } }), /bonus draw/);
  }
  assert(sawYouBonus && sawAiBonus && sawEqual, 'all mulligan distributions covered');
  assert(sawBonusPlacement, 'bonus-drawn Basic placement covered');
  console.log('PASS single-player setup order');
}

// --- Online: stages, reveals, placement visibility, coin determinism -----
{
  const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
  const byId = new Map(records.map(r => [r.officialCardId, r]));
  const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
  // Few Basics, so mulligans happen often.
  const deckHost = { id: 'host-deck', name: 'ホスト', cards: [print('45770', 4), print('49460', 28), print('49463', 28)] };
  const deckGuest = { id: 'guest-deck', name: 'ゲスト', cards: [print('45202', 4), print('46559', 4), print('49460', 26), print('49463', 26)] };
  const placement = pool => {
    const active = pool.find(isBasic);
    return { active: active.id, bench: pool.filter(c => isBasic(c) && c.id !== active.id).slice(0, 2).map(c => c.id) };
  };
  // Coin determinism: the same seed gives the same toss on both devices.
  const E2 = loadEngine();
  for (const seed of [1, 42, 777, 123456]) {
    assert.equal(OB.setupRng(seed)() < 0.5, E2.onlineBattle.setupRng(seed)() < 0.5, 'coin toss identical across devices, seed ' + seed);
  }
  let sawReveal = false;
  for (let seed = 1; seed <= 200 && !sawReveal; seed++) {
    const firstPlayer = OB.setupRng(seed)() < 0.5 ? OB.HOST : OB.GUEST;
    const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed, firstPlayer };
    const hp = OB.previewOpening(draft, 'host');
    assert.throws(() => OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer, hostMulligans: hp.mulligans.you + 1 }), /ONLINE_MULLIGAN_COUNT/);
    const invitation = OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer, hostMulligans: hp.mulligans.you, matchId: 'mulligan-order-' + seed });
    assert.equal(invitation.stage, 'invitation');
    assert.equal(invitation.placements.host, null, 'host has not placed yet');
    assert.equal(invitation.mulliganReveals.host.length, hp.mulligans.you);
    assert(invitation.mulliganReveals.host.every(h => h.length === 7 && !h.some(isBasic)), 'host reveals are Basic-less hands');
    const gp = OB.previewOpening(invitation, 'guest', OB.canonicalDeck(deckGuest));
    const gBonus = gp.bonus.actor === OB.GUEST ? gp.bonus.max : 0;
    const gPool = [...gp.seven, ...gp.bonusCandidates.slice(0, gBonus)];
    const accepted = OB.acceptInvitation(invitation, { guestDeck: deckGuest, guestMulligans: gp.mulligans.ai, guestBonusDraw: gBonus, guestPlacement: placement(gPool) });
    assert.equal(accepted.stage, 'accepted');
    // The guest placement is recorded (visible to the host at finalize);
    // the host placement does not exist yet.
    assert(accepted.placements.guest.active, 'guest placement recorded');
    assert.equal(accepted.placements.host, null);
    assert.throws(() => OB.replay(accepted), /ONLINE_NOT_STARTED/);
    const hp2 = OB.previewOpening(accepted, 'host');
    const hBonus = hp2.bonus.actor === OB.HOST ? hp2.bonus.max : 0;
    const hPool = [...hp2.seven, ...hp2.bonusCandidates.slice(0, hBonus)];
    const started = OB.finalizeInvitation(accepted, { hostBonusDraw: hBonus, hostPlacement: placement(hPool) });
    assert.equal(started.stage, 'playing');
    assert(started.placements.host.active, 'host placement recorded at start');
    const { game, nextActor } = OB.replay(started);
    assert.equal(game.turnNumber, 1);
    assert.equal(nextActor, firstPlayer, 'coin winner moves first');
    assert(!game.pendingReferenceChoice || game.pendingReferenceChoice.kind !== 'MULLIGAN', 'no mulligan choice pending at battle start');
    // Reveals match on both devices; a tampered reveal is rejected.
    const hostGame = OB.replay(started).game, guestGame = E2.onlineBattle.replay(started).game;
    assert.equal(OB.stateHash(hostGame), E2.onlineBattle.stateHash(guestGame), 'identical state on both devices');
    if (started.mulligans.host + started.mulligans.guest > 0) {
      sawReveal = true;
      const tampered = JSON.parse(JSON.stringify(started));
      const side = tampered.mulligans.host > 0 ? 'host' : 'guest';
      tampered.mulliganReveals[side][0][0] = { ...tampered.mulliganReveals[side][0][0], id: 'reference-9-999' };
      assert.throws(() => OB.replay(tampered), /ONLINE_MULLIGAN_REVEAL/);
    }
    // The kept hands stay private: the public setup record (reveals)
    // contains only the declared hands, never the kept attempt.
    for (const [side, preview] of [['host', hp2], ['guest', gp]]) {
      const keptIds = new Set(preview.attempts[preview.attempts.length - 1].map(c => c.id));
      for (const hand of started.mulliganReveals[side]) {
        assert(!hand.some(c => keptIds.has(c.id)), side + ' kept hand is not in the public record');
      }
    }
  }
  assert(sawReveal, 'reveal case covered');
  console.log('PASS online setup order');
}
console.log('PASS mulligan setup order suite');
