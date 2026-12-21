'use strict';
// Online battle by file exchange (asynchronous lockstep).
//
// Both devices build the identical canonical match from a start package
// (canonical deck specs + seed + first player + both opening placements)
// and then exchange the canonical action sequence. Every applied action is
// followed by a hash of the canonical state, forming a continuity chain:
// any divergence (different engine build, tampered action, illegal move)
// is detected on import instead of silently corrupting the match.
//
// Canonical seats: host = engine player 'you', guest = engine player 'ai'.
// The guest device plays the mirrored state (seat ids and physical card id
// prefixes swapped) so the existing single-player UI can drive it unchanged;
// actions and hashes are always recorded in canonical form.
//
// Determinism note: online games must NOT be marked as live-coin games
// (markLiveCoinGame switches coin flips to crypto randomness). Unmarked
// reference games draw coins and shuffles from the seeded referenceRngState,
// which both devices reproduce identically.
const Adapter = require('./pokeca_reference_validation_adapter');
const UIPort = require('./pokeca_ui_port');
const Controller = require('./pokeca_canonical_controller');
const EffectData = require('./pokeca_reference_effect_data');

const FORMAT = 'pokeca-online-battle';
// Version 2: opening setup follows the official order (mulligan
// declarations with revealed hands, bonus draw, then placement).
const VERSION = 2;
const ENGINE_CONTRACT = 'effect-v0.1-stage2';
const HOST = 'you';
const GUEST = 'ai';
const clone = x => JSON.parse(JSON.stringify(x));

// FNV-1a 64-bit. Synchronous and identical in Node and browsers.
function hashString(text) {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}
function stateHash(game) { return hashString(stableStringify(game)); }
function catalogDigest() {
  const rows = (EffectData.records || []).map(r => [r.officialCardId, r.deckName, r.category, r.source?.sha256 || ''].join('|')).sort();
  return hashString(rows.join('\n'));
}
function setupRng(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

// --- Deck canonicalization -------------------------------------------------
// A canonical deck spec lists each distinct print once, sorted by official
// card id, so the same 60 cards always produce the same physical card ids
// (reference-<seat>-<n>) on every device.
function canonicalDeck(deck) {
  if (!deck || !Array.isArray(deck.cards)) throw Error('ONLINE_DECK_SCHEMA');
  const merged = new Map();
  for (const entry of deck.cards) {
    const id = String(entry.referenceOfficialCardId || '');
    if (!/^[1-9][0-9]*$/.test(id)) throw Error('ONLINE_DECK_PRINT_ID:' + (entry.name || ''));
    if (!Number.isInteger(entry.count) || entry.count < 1 || entry.count > 60) throw Error('ONLINE_DECK_COUNT:' + entry.name);
    const half = entry.referenceCombinedHalf;
    if (half !== undefined && !['left', 'right'].includes(half)) throw Error('ONLINE_DECK_HALF:' + entry.name);
    const key = id + '|' + (half || '');
    const prior = merged.get(key);
    if (prior) {
      if (prior.name !== entry.name || prior.category !== entry.category) throw Error('ONLINE_DECK_PRINT_CONFLICT:' + id);
      prior.count += entry.count;
    } else {
      merged.set(key, { name: entry.name, category: entry.category, count: entry.count, referenceOfficialCardId: id, ...(half ? { referenceCombinedHalf: half } : {}) });
    }
  }
  const cards = [...merged.values()].sort((a, b) =>
    Number(a.referenceOfficialCardId) - Number(b.referenceOfficialCardId) ||
    String(a.referenceCombinedHalf || '').localeCompare(String(b.referenceCombinedHalf || '')));
  if (cards.reduce((n, c) => n + c.count, 0) !== 60) throw Error('ONLINE_DECK_TOTAL');
  // Deck names often reveal the deck's contents (e.g. the main Pokémon), so
  // they must never travel to the opponent. Shared packages carry a generic
  // label only; each device resolves its own deck name locally by deck id.
  return { id: String(deck.id || 'deck'), name: 'デッキ', cards };
}
function deckDigest(deck) { return hashString(stableStringify(canonicalDeck(deck).cards)); }

// --- Seat mirroring --------------------------------------------------------
// Swap engine seat ids ('you' <-> 'ai') and physical card id prefixes
// (reference-0- <-> reference-1-) in every key and string value. The
// transform is an involution: applying it twice restores the input.
function mirrorValue(value) {
  if (typeof value === 'string') {
    if (value === HOST) return GUEST;
    if (value === GUEST) return HOST;
    return value.replace(/reference-0-/g, 'reference-\u0001-').replace(/reference-1-/g, 'reference-0-').replace(/reference-\u0001-/g, 'reference-1-');
  }
  if (Array.isArray(value)) return value.map(mirrorValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[mirrorValue(key)] = mirrorValue(item);
    return out;
  }
  return value;
}
function mirrorState(game) { return mirrorValue(clone(game)); }
function mirrorAction(action) { return mirrorValue(clone(action)); }
function toLocalState(game, seat) { return seat === 'guest' ? mirrorState(game) : clone(game); }
function toCanonicalState(game, seat) { return seat === 'guest' ? mirrorState(game) : clone(game); }
function toCanonicalAction(action, seat) { return seat === 'guest' ? mirrorAction(action) : clone(action); }
function canonicalHashOfLocal(game, seat) { return stateHash(toCanonicalState(game, seat)); }

// --- Match construction ----------------------------------------------------
function buildCanonicalGame(pkg) {
  const manifest = { decks: [pkg.decks.host, pkg.decks.guest] };
  let built;
  try {
    built = Adapter.create(manifest, {
      rng: setupRng(pkg.seed),
      firstDeck: 0,
      firstPlayer: pkg.firstPlayer,
      startingActive: { [HOST]: pkg.placements.host.active, [GUEST]: pkg.placements.guest.active },
      startingBench: { [HOST]: [...pkg.placements.host.bench], [GUEST]: [...pkg.placements.guest.bench] },
      mulligans: { [HOST]: pkg.mulligans.host, [GUEST]: pkg.mulligans.guest },
      bonusDraws: { [HOST]: pkg.bonusDraws.host, [GUEST]: pkg.bonusDraws.guest }
    });
  } catch (error) { throw Error('ONLINE_MATCH_CREATE:' + error.message); }
  if (!built.ok) throw Error('ONLINE_MATCH_CREATE:' + (built.stage || 'failed'));
  // The revealed mulligan hands recorded in the package must be exactly the
  // declared attempts this construction reproduces, on both devices.
  const revealIds = reveals => (reveals || []).map(hand => hand.map(c => c.id).join(',')).join('|');
  if (revealIds(built.mulliganReveals?.you) !== revealIds(pkg.mulliganReveals?.host)) throw Error('ONLINE_MULLIGAN_REVEAL_HOST');
  if (revealIds(built.mulliganReveals?.ai) !== revealIds(pkg.mulliganReveals?.guest)) throw Error('ONLINE_MULLIGAN_REVEAL_GUEST');
  // Online lockstep must be seat-symmetric: both seats choose their prize
  // positions manually, so a guest KO recorded on the mirrored local game
  // (guest = 'you', pending prize selection) replays identically in the
  // canonical game (guest = 'ai'). Without this, canonical replay auto-takes
  // the prizes and the hash chain diverges.
  built.game.onlineSeatSymmetric = true;
  return built.game;
}
// Load through the same UIPort path the live UI uses (audit + refresh), so
// hashes computed here match hashes computed in the browser. The loaded
// initial snapshot is cached per package identity: replaying long action
// chains would otherwise rebuild the match (120 card bindings) per call.
const initialCache = new Map();
function loadCanonical(pkg) {
  // Keyed by the construction inputs, never by the claimed initialHash:
  // a tampered seed or deck must rebuild and fail the hash comparison.
  const cacheKey = hashString(stableStringify({ seed: pkg.seed, firstPlayer: pkg.firstPlayer, decks: pkg.decks, placements: pkg.placements, mulligans: pkg.mulligans, bonusDraws: pkg.bonusDraws, mulliganReveals: pkg.mulliganReveals }));
  let game;
  if (initialCache.has(cacheKey)) {
    game = clone(initialCache.get(cacheKey));
  } else {
    game = buildCanonicalGame(pkg);
  }
  const port = UIPort.createUIPort({ getGame: () => game, setGame: next => { game = next; } });
  const loaded = port.loadGame(game);
  if (!loaded.ok) throw Error('ONLINE_MATCH_LOAD:' + (loaded.errors || []).join(' / '));
  if (!initialCache.has(cacheKey)) {
    if (initialCache.size >= 8) initialCache.clear();
    initialCache.set(cacheKey, port.getSnapshot());
  }
  return { port, game: () => game };
}
function actorOf(game) {
  return game.pendingPrizeSelection?.playerId || game.pendingReferenceChoice?.playerId || game.turnPlayer;
}
// Concession is a protocol-level action: the engine controller does not
// accept a concede dispatch (the live UI edits state directly), so the
// online layer applies the same transition deterministically on both
// devices. Either seat may concede at any point before the game ends.
function applyConcession(game, player) {
  if (![HOST, GUEST].includes(player)) throw Error('ONLINE_CONCEDE_PLAYER');
  if (game.status === 'finished') throw Error('ONLINE_CONCEDE_FINISHED');
  const winner = player === HOST ? GUEST : HOST;
  game.status = 'finished';
  game.winner = winner;
  game.history.push({ turnNumber: game.turnNumber, player, type: 'concede', details: { winner } });
  return game;
}
function applyCanonical(game, player, action) {
  if (action?.type === 'concede') { applyConcession(game, player); return { ok: true }; }
  return Controller.executeCanonicalAction(game, player, clone(action));
}
function seatOf(canonicalPlayerId) { return canonicalPlayerId === HOST ? 'host' : 'guest'; }

// Opening-hand preview for one seat. The host preview uses the host deck as
// a placeholder opponent: the host shuffle is consumed first, so the host
// opening sequence is identical to the final match. The guest preview uses
// the real host deck from the package for the same reason.
//
// The preview carries the full mulligan attempt sequence so the UI can run
// the official declaration flow: show each Basic-less hand, reveal it to
// the opponent, redraw, then the bonus-draw choice, then placement from
// the kept seven plus any bonus cards.
function previewOpening(pkg, seat, ownDeck) {
  const decks = seat === 'host' ? [pkg.decks.host, pkg.decks.guest || pkg.decks.host] : [pkg.decks.host, ownDeck];
  const built = Adapter.create({ decks }, {
    rng: setupRng(pkg.seed),
    firstDeck: 0,
    firstPlayer: pkg.firstPlayer,
    startingBench: { [HOST]: [], [GUEST]: [] }
  });
  if (!built.ok) throw Error('ONLINE_PREVIEW:' + (built.stage || 'failed'));
  const sideId = seat === 'host' ? HOST : GUEST;
  const side = built.game.players.find(p => p.id === sideId);
  // The first player's hand already includes the first turn-start draw;
  // placement is chosen from the original seven opening cards only.
  const drawnIds = new Set(built.game.history.filter(h => h.type === 'draw' && h.details?.playerId === side.id).flatMap(h => h.details.cardIds || []));
  const seven = [side.active, ...side.bench, ...side.hand.filter(c => !drawnIds.has(c.id))].filter(Boolean);
  if (seven.length !== 7) throw Error('ONLINE_PREVIEW_HAND:' + seven.length);
  const attempts = clone(built.openingAttempts?.[sideId] || [seven]);
  const pool = built.openingPools?.[sideId];
  // The bonus actor/max are only meaningful once both decks are known
  // (guest preview, or host finalize with the guest deck present).
  const bothDecksKnown = seat === 'guest' || !!pkg.decks?.guest;
  const difference = built.mulligans[HOST] - built.mulligans[GUEST];
  const bonusActor = !bothDecksKnown || !difference ? null : (difference > 0 ? GUEST : HOST);
  const bonusMax = bonusActor === sideId ? Math.min(Math.abs(difference), pool?.bonusCandidates?.length || 0) : 0;
  return {
    seven: clone(seven),
    mulligans: clone(built.mulligans),
    attempts,
    reveals: clone(built.mulliganReveals?.[sideId] || []),
    bonusCandidates: clone(pool?.bonusCandidates || []),
    bonus: { actor: bonusActor, max: bonusMax, known: bothDecksKnown }
  };
}
// Validate a declared mulligan count against the deterministic attempt
// sequence: every declared hand must lack an opening-eligible Basic and
// the kept hand must have one (enforced again at match construction).
function validateDeclaredMulligans(preview, declared, seatLabel) {
  if (!Number.isInteger(declared) || declared < 0) throw Error('ONLINE_MULLIGAN_COUNT:' + seatLabel);
  if (declared !== preview.attempts.length - 1) throw Error('ONLINE_MULLIGAN_COUNT:' + seatLabel);
  return declared;
}
function validateBonusDraw(preview, seat, value) {
  const sideId = seat === 'host' ? HOST : GUEST;
  if (value === undefined) value = 0;
  if (!Number.isInteger(value) || value < 0) throw Error('ONLINE_BONUS_DRAW:' + seat);
  if (preview.bonus.actor !== sideId && value !== 0) throw Error('ONLINE_BONUS_DRAW:' + seat);
  if (preview.bonus.actor === sideId && value > preview.bonus.max) throw Error('ONLINE_BONUS_DRAW:' + seat);
  return value;
}
function placementPool(preview, bonusDraw) {
  return [...preview.seven, ...preview.bonusCandidates.slice(0, bonusDraw)];
}
function validatePlacement(seven, placement) {
  const byId = new Map(seven.map(c => [c.id, c]));
  const active = byId.get(placement?.active);
  const openingActiveAllowed = c => c && c.kind === 'pokemon' && (c.basic === true ||
    (c.abilities || []).some(a => a.plan?.mechanic === 'PASSIVE_OPENING_ACTIVE_EXCEPTION'));
  if (!openingActiveAllowed(active)) throw Error('ONLINE_PLACEMENT_ACTIVE');
  const bench = placement.bench || [];
  if (!Array.isArray(bench) || bench.length > 5 || new Set(bench).size !== bench.length || bench.includes(placement.active)) throw Error('ONLINE_PLACEMENT_BENCH');
  for (const id of bench) {
    const card = byId.get(id);
    if (!card || card.kind !== 'pokemon' || card.basic !== true) throw Error('ONLINE_PLACEMENT_BENCH_CARD:' + id);
  }
  return { active: placement.active, bench: [...bench] };
}

// --- Package lifecycle -----------------------------------------------------
function basePackage() {
  return {
    format: FORMAT, version: VERSION, engineContract: ENGINE_CONTRACT,
    catalogDigest: catalogDigest(), matchId: null, seed: null, firstPlayer: HOST,
    decks: { host: null, guest: null }, placements: { host: null, guest: null },
    mulligans: { host: null, guest: null }, bonusDraws: { host: 0, guest: 0 },
    mulliganReveals: { host: [], guest: [] },
    actions: [], initialHash: null, headHash: null, stage: 'invitation',
    createdAt: null, updatedAt: null
  };
}
// Official opening order, split across the exchange rounds:
//   invitation: host deck + declared mulligans (revealed hands recorded)
//   accepted:   guest deck + declared mulligans + guest bonus draw +
//               guest placement (the guest knows both mulligan counts)
//   playing:    host bonus draw + host placement, initial hash fixed
function createInvitation({ hostDeck, seed, firstPlayer = HOST, hostMulligans, matchId, now } = {}) {
  if (![HOST, GUEST].includes(firstPlayer)) throw Error('ONLINE_FIRST_PLAYER');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('ONLINE_SEED');
  const pkg = basePackage();
  pkg.matchId = matchId || ('online-' + hashString(String(seed) + ':' + deckDigest(hostDeck)).slice(0, 12));
  pkg.seed = seed >>> 0;
  pkg.firstPlayer = firstPlayer;
  pkg.decks.host = canonicalDeck(hostDeck);
  const preview = previewOpening(pkg, 'host');
  pkg.mulligans.host = validateDeclaredMulligans(preview, hostMulligans, 'host');
  pkg.mulliganReveals.host = clone(preview.reveals);
  pkg.createdAt = now || null;
  pkg.updatedAt = pkg.createdAt;
  return pkg;
}
function acceptInvitation(pkg, { guestDeck, guestMulligans, guestBonusDraw = 0, guestPlacement, now } = {}) {
  validatePackage(pkg);
  if (pkg.stage !== 'invitation') throw Error('ONLINE_STAGE:' + pkg.stage);
  const next = clone(pkg);
  next.decks.guest = canonicalDeck(guestDeck);
  const preview = previewOpening(next, 'guest', next.decks.guest);
  next.mulligans.guest = validateDeclaredMulligans(preview, guestMulligans, 'guest');
  next.mulliganReveals.guest = clone(preview.reveals);
  next.bonusDraws.guest = validateBonusDraw(preview, 'guest', guestBonusDraw);
  next.placements.guest = validatePlacement(placementPool(preview, next.bonusDraws.guest), guestPlacement);
  next.stage = 'accepted';
  next.updatedAt = now || next.updatedAt;
  return next;
}
function finalizeInvitation(pkg, { hostBonusDraw = 0, hostPlacement, now } = {}) {
  validatePackage(pkg);
  if (pkg.stage !== 'accepted') throw Error('ONLINE_STAGE:' + pkg.stage);
  const next = clone(pkg);
  const preview = previewOpening(next, 'host');
  if (preview.mulligans[HOST] !== next.mulligans.host || preview.mulligans[GUEST] !== next.mulligans.guest) throw Error('ONLINE_MULLIGAN_MISMATCH');
  next.bonusDraws.host = validateBonusDraw(preview, 'host', hostBonusDraw);
  next.placements.host = validatePlacement(placementPool(preview, next.bonusDraws.host), hostPlacement);
  const { port } = loadCanonical(next);
  next.initialHash = stateHash(port.getSnapshot());
  next.headHash = next.initialHash;
  next.stage = 'playing';
  next.updatedAt = now || next.updatedAt;
  return next;
}
function validatePackage(pkg) {
  if (!pkg || pkg.format !== FORMAT) throw Error('ONLINE_FORMAT');
  if (pkg.version !== VERSION) throw Error('ONLINE_VERSION:' + pkg.version);
  if (pkg.engineContract !== ENGINE_CONTRACT) throw Error('ONLINE_ENGINE_CONTRACT:' + pkg.engineContract);
  if (pkg.catalogDigest !== catalogDigest()) throw Error('ONLINE_CATALOG_MISMATCH');
  if (typeof pkg.matchId !== 'string' || !pkg.matchId) throw Error('ONLINE_MATCH_ID');
  if (!Number.isInteger(pkg.seed) || pkg.seed < 0 || pkg.seed > 0xffffffff) throw Error('ONLINE_SEED');
  if (![HOST, GUEST].includes(pkg.firstPlayer)) throw Error('ONLINE_FIRST_PLAYER');
  if (!pkg.decks?.host) throw Error('ONLINE_HOST_INCOMPLETE');
  canonicalDeck(pkg.decks.host);
  const validReveals = (reveals, count) => Array.isArray(reveals) && reveals.length === count &&
    reveals.every(hand => Array.isArray(hand) && hand.length === 7 && hand.every(c => c && typeof c.id === 'string'));
  if (!Number.isInteger(pkg.mulligans?.host) || pkg.mulligans.host < 0) throw Error('ONLINE_HOST_MULLIGANS');
  if (!validReveals(pkg.mulliganReveals?.host, pkg.mulligans.host)) throw Error('ONLINE_HOST_REVEALS');
  if (!Number.isInteger(pkg.bonusDraws?.host) || pkg.bonusDraws.host < 0) throw Error('ONLINE_HOST_BONUS');
  if (!Number.isInteger(pkg.bonusDraws?.guest) || pkg.bonusDraws.guest < 0) throw Error('ONLINE_GUEST_BONUS');
  if (pkg.stage === 'accepted' || pkg.stage === 'playing' || pkg.stage === 'finished') {
    if (!pkg.decks.guest || !pkg.placements?.guest) throw Error('ONLINE_GUEST_INCOMPLETE');
    canonicalDeck(pkg.decks.guest);
    if (!Number.isInteger(pkg.mulligans?.guest) || pkg.mulligans.guest < 0) throw Error('ONLINE_GUEST_MULLIGANS');
    if (!validReveals(pkg.mulliganReveals?.guest, pkg.mulligans.guest)) throw Error('ONLINE_GUEST_REVEALS');
  }
  if (pkg.stage === 'playing' || pkg.stage === 'finished') {
    if (!pkg.placements?.host) throw Error('ONLINE_HOST_INCOMPLETE');
    if (!Array.isArray(pkg.actions)) throw Error('ONLINE_ACTIONS');
    pkg.actions.forEach((entry, i) => {
      if (entry.seq !== i + 1 || ![HOST, GUEST].includes(entry.player) || !entry.action || typeof entry.action.type !== 'string' || typeof entry.hashAfter !== 'string') throw Error('ONLINE_ACTION_ENTRY:' + (i + 1));
    });
    if (typeof pkg.initialHash !== 'string' || typeof pkg.headHash !== 'string') throw Error('ONLINE_HASH');
  } else if (pkg.stage !== 'invitation' && pkg.stage !== 'accepted') throw Error('ONLINE_STAGE:' + pkg.stage);
  return true;
}

// Replay the whole package on a fresh engine instance, verifying actor
// order, legality (canonical controller preflight + postflight audits,
// the same validation UIPort.dispatch performs) and the hash chain.
// Returns the canonical state and whose choice is next.
function replay(pkg, observer = null) {
  validatePackage(pkg);
  if (pkg.stage === 'invitation' || pkg.stage === 'accepted') throw Error('ONLINE_NOT_STARTED');
  const { port } = loadCanonical(pkg);
  let game = port.getSnapshot();
  const initial = stateHash(game);
  if (initial !== pkg.initialHash) throw Error('ONLINE_INITIAL_HASH_MISMATCH');
  for (const entry of pkg.actions) {
    if (entry.action.type !== 'concede') {
      const actor = actorOf(game);
      if (actor !== entry.player) throw Error('ONLINE_ACTOR_MISMATCH:' + entry.seq + ':' + actor + '!=' + entry.player);
    }
    const prior = observer?.capture?.(entry) ? clone(game) : null;
    const result = applyCanonical(game, entry.player, entry.action);
    if (!result.ok) throw Error('ONLINE_ILLEGAL_ACTION:' + entry.seq + ':' + (result.errors || []).join(' / '));
    const hash = stateHash(game);
    if (hash !== entry.hashAfter) throw Error('ONLINE_HASH_MISMATCH:' + entry.seq);
    if (prior) observer.observe(clone(entry), prior, clone(game));
  }
  if (stateHash(game) !== pkg.headHash) throw Error('ONLINE_HEAD_HASH_MISMATCH');
  return { game, nextActor: game.status === 'finished' ? null : actorOf(game), finished: game.status === 'finished', winner: game.winner || null };
}

// Append one canonical action that the local device has already applied to
// its live game. `canonicalGameAfter` is the canonical form of the live
// state after the action; its hash extends the chain.
function appendCanonicalAction(pkg, player, action, canonicalGameAfter, now) {
  validatePackage(pkg);
  if (pkg.stage !== 'playing') throw Error('ONLINE_STAGE:' + pkg.stage);
  const hashAfter = stateHash(canonicalGameAfter);
  const next = clone(pkg);
  next.actions.push({ seq: next.actions.length + 1, player, action: clone(action), hashAfter });
  next.headHash = hashAfter;
  if (canonicalGameAfter.status === 'finished') next.stage = 'finished';
  next.updatedAt = now || next.updatedAt;
  return next;
}
// Convenience for tests and tooling: replay, apply one canonical action
// through the canonical controller, and return the extended package.
function applyCanonicalAction(pkg, player, action, now) {
  const { game, nextActor } = replay(pkg);
  if (action?.type !== 'concede' && nextActor !== player) throw Error('ONLINE_ACTOR_MISMATCH:expected ' + nextActor);
  const result = applyCanonical(game, player, action);
  if (!result.ok) throw Error('ONLINE_ILLEGAL_ACTION:' + (result.errors || []).join(' / '));
  return appendCanonicalAction(pkg, player, action, game, now);
}

// Incremental stepper: replays the package once, then applies further
// canonical actions one at a time, extending the hash chain. This is the
// primitive a realtime transport (step 2) will drive per received action.
function createStepper(pkg) {
  const { game, nextActor } = replay(pkg);
  let current = clone(pkg);
  let state = game;
  return {
    game: () => clone(state),
    actor: () => (state.status === 'finished' ? null : actorOf(state)),
    finished: () => state.status === 'finished',
    package: () => clone(current),
    step(player, action, now) {
      const actor = state.status === 'finished' ? null : actorOf(state);
      if (action?.type !== 'concede' && actor !== player) throw Error('ONLINE_ACTOR_MISMATCH:expected ' + actor);
      const result = applyCanonical(state, player, action);
      if (!result.ok) throw Error('ONLINE_ILLEGAL_ACTION:' + (result.errors || []).join(' / '));
      current = appendCanonicalAction(current, player, action, state, now);
      return clone(current);
    }
  };
}

module.exports = {
  FORMAT, VERSION, ENGINE_CONTRACT, HOST, GUEST,
  hashString, stableStringify, stateHash, catalogDigest, setupRng,
  canonicalDeck, deckDigest,
  mirrorState, mirrorAction, toLocalState, toCanonicalState, toCanonicalAction, canonicalHashOfLocal,
  buildCanonicalGame, loadCanonical, actorOf, seatOf,
  previewOpening, validatePlacement,
  createInvitation, acceptInvitation, finalizeInvitation, validatePackage, replay,
  appendCanonicalAction, applyCanonicalAction, createStepper, applyConcession
};
