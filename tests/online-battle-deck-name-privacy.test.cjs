'use strict';
// Deck-name privacy for online battles. Deck names often reveal the deck's
// contents, so shared packages must never carry them and replay must stay
// deterministic without them. Packages created before this change (real
// names embedded) must still validate and replay identically.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const HOST_SECRET = 'ヒミツホストデッキ';
const GUEST_SECRET = 'ヒミツゲストデッキ';
const deckHost = { id: 'host-deck', name: HOST_SECRET, cards: [print('45770', 4), print('49263', 4), print('49460', 26), print('49463', 26)] };
const deckGuest = { id: 'guest-deck', name: GUEST_SECRET, cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)] };

{
  const E = loadEngine(), OB = E.onlineBattle;
  // Canonicalization strips the deck name but keeps id and cards intact.
  const canon = OB.canonicalDeck(deckHost);
  assert.equal(canon.name, 'デッキ', 'canonical deck name is generic');
  assert.equal(canon.id, 'host-deck', 'deck id is preserved for local name lookup');
  assert.equal(OB.deckDigest(deckHost), OB.deckDigest({ ...deckHost, name: '別の名前' }), 'digest ignores deck name');

  const seed = 2;
  const isBasic = c => c.kind === 'pokemon' && c.basic === true;
  const placement = pool => { const active = pool.find(isBasic); assert(active, 'placement pool has a basic'); return { active: active.id, bench: [] }; };
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed, firstPlayer: OB.HOST };
  const hostPreview = OB.previewOpening(draft, 'host');
  assert(hostPreview.seven.some(isBasic), 'host opening has a basic');
  const invitation = OB.createInvitation({ hostDeck: deckHost, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'privacy-match', now: '2026-12-20T00:00:00.000Z' });
  const invitationJson = JSON.stringify(invitation);
  assert(!invitationJson.includes(HOST_SECRET), 'invitation package must not carry the host deck name');
  assert.equal(invitation.decks.host.name, 'デッキ');

  const guestPreview = OB.previewOpening(invitation, 'guest', OB.canonicalDeck(deckGuest));
  const guestBonus = guestPreview.bonus.actor === OB.GUEST ? guestPreview.bonus.max : 0;
  const guestPool = [...guestPreview.seven, ...guestPreview.bonusCandidates.slice(0, guestBonus)];
  const accepted = OB.acceptInvitation(invitation, { guestDeck: deckGuest, guestMulligans: guestPreview.mulligans.ai, guestBonusDraw: guestBonus, guestPlacement: placement(guestPool), now: '2026-12-20T00:01:00.000Z' });
  const acceptedJson = JSON.stringify(accepted);
  assert(!acceptedJson.includes(HOST_SECRET) && !acceptedJson.includes(GUEST_SECRET), 'accepted package must not carry either deck name');
  assert.equal(accepted.decks.guest.name, 'デッキ');

  const hostFinalPreview = OB.previewOpening(accepted, 'host');
  const hostBonus = hostFinalPreview.bonus.actor === OB.HOST ? hostFinalPreview.bonus.max : 0;
  const hostPool = [...hostFinalPreview.seven, ...hostFinalPreview.bonusCandidates.slice(0, hostBonus)];
  const started = OB.finalizeInvitation(accepted, { hostBonusDraw: hostBonus, hostPlacement: placement(hostPool), now: '2026-12-20T00:02:00.000Z' });
  const startedJson = JSON.stringify(started);
  assert(!startedJson.includes(HOST_SECRET) && !startedJson.includes(GUEST_SECRET), 'started package must not carry either deck name');
  assert.equal(started.decks.guest.name, 'デッキ');

  // Replay stays deterministic without deck names.
  const replayed = OB.replay(started);
  assert.equal(OB.stateHash(replayed.game), started.headHash, 'replay hash intact without deck names');

  // Backward compatibility: a pre-change package with real names embedded
  // still validates and replays to the identical hash (names never entered
  // the game state).
  const legacy = JSON.parse(startedJson);
  legacy.decks.host.name = HOST_SECRET;
  legacy.decks.guest.name = GUEST_SECRET;
  const legacyReplay = OB.replay(legacy);
  assert.equal(OB.stateHash(legacyReplay.game), started.headHash, 'legacy package with names replays identically');
  console.log('PASS online deck-name privacy (packages, replay, legacy compat)');
}
