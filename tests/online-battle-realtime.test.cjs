'use strict';
// Realtime online battle (WebRTC P2P protocol) verification.
// Covers: signaling payload roundtrip/validation, ICE server config,
// invitation/accept flow, per-action propagation with hash-chain
// verification, tampered/illegal action rejection, reconnect resync
// from the longer chain, and divergence reporting. The transport is an
// in-memory channel; real WebRTC is covered by the browser test.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const records = JSON.parse(fs.readFileSync('data/reference-effects/plans.json', 'utf8')).records;
const byId = new Map(records.map(r => [r.officialCardId, r]));
const print = (id, count) => { const r = byId.get(id); assert(r, 'missing print ' + id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const deckHost = { id: 'host-deck', name: 'ホストデッキ', cards: [print('45770', 4), print('49263', 4), print('49460', 26), print('49463', 26)] };
const deckGuest = { id: 'guest-deck', name: 'ゲストデッキ', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)] };

const E = loadEngine(), OB = E.onlineBattle, RT = E.onlineRealtime;
assert(RT && RT.createSession, 'onlineRealtime exported from bundle');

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
  const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'rtc-test-' + seed });
  const guest = placementFor(invitation, 'guest', guestDeck);
  const accepted = OB.acceptInvitation(invitation, { guestDeck, guestMulligans: guest.preview.mulligans.ai, guestBonusDraw: guest.bonus, guestPlacement: guest.placement });
  const host = placementFor(accepted, 'host');
  return OB.finalizeInvitation(accepted, { hostBonusDraw: host.bonus, hostPlacement: host.placement });
}function pair() {
  const events = { host: [], guest: [] };
  const link = { open: true };
  let host, guest;
  const deliver = (to, text) => { if (link.open) to.receive(text); };
  host = RT.createSession({ seat: 'host', send: t => deliver(guest, t), onEvent: e => events.host.push(e) });
  guest = RT.createSession({ seat: 'guest', send: t => deliver(host, t), onEvent: e => events.guest.push(e) });
  return { host, guest, events, link };
}
function policyAction(pkg) {
  const { game, nextActor } = OB.replay(pkg);
  const legal = E.getLegalActions(game, nextActor);
  assert(legal.actions.length, 'legal actions exist');
  const byType = types => legal.actions.find(a => types.includes(a.type));
  const action = byType(['take_prizes', 'resolve_reference_choice', 'promote_bench', 'evolve', 'attach_energy', 'attack', 'bench_basic', 'play_supporter', 'play_item']) || legal.actions[0];
  return { player: nextActor, action };
}

// --- Signaling payloads -----------------------------------------------------
{
  const sdp = { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.168.0.2 5000 typ host\r\n' };
  const payload = RT.encodeSignal({ role: 'offer', sdp, matchId: 'rtc-test-1' });
  const decoded = RT.decodeSignal(payload, 'offer');
  assert.equal(decoded.sdp.sdp, sdp.sdp);
  assert.equal(decoded.matchId, 'rtc-test-1');
  assert.equal(RT.decodeSignal(RT.signalUrl('https://example.invalid/app/#old', payload), 'offer').role, 'offer');
  // offerId identifies one invitation generation and survives the roundtrip.
  const withOffer = RT.decodeSignal(RT.encodeSignal({ role: 'answer', sdp: { type: 'answer', sdp: sdp.sdp }, matchId: 'rtc-test-1', offerId: 'offer-gen-7' }), 'answer');
  assert.equal(withOffer.offerId, 'offer-gen-7');
  assert.equal(decoded.offerId, null, 'legacy payloads without offerId still decode');
  assert.equal(RT.decodeSignal('  ' + payload + '  ', 'offer').role, 'offer');
  assert.throws(() => RT.decodeSignal(payload, 'answer'), /RTC_SIGNAL_ROLE_MISMATCH/);
  assert.throws(() => RT.decodeSignal('not-a-signal!!!'), /RTC_SIGNAL/);
  assert.throws(() => RT.encodeSignal({ role: 'offer', sdp: { type: 'offer', sdp: 'no media' } }), /RTC_SIGNAL_SDP/);
  assert.throws(() => RT.encodeSignal({ role: 'bogus', sdp }), /RTC_SIGNAL_ROLE/);
  console.log('PASS signaling payload roundtrip');
}

// --- Paste normalization ------------------------------------------------------
// Real pastes arrive as a full link, with line breaks inside the payload,
// or with an older string still sitting in the field next to the new one.
// decodeSignal must adopt the first token that fully validates.
{
  const sdp = { type: 'answer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.168.0.2 5000 typ host\r\na=candidate:2 1 udp 1 203.0.113.9 5001 typ srflx\r\n' };
  const answer = RT.encodeSignal({ role: 'answer', sdp, matchId: 'rtc-test-2', offerId: 'gen-9' });
  const offer = RT.encodeSignal({ role: 'offer', sdp: { type: 'offer', sdp: sdp.sdp }, matchId: 'rtc-test-2', offerId: 'gen-9' });
  // Full share link pasted into the answer field.
  assert.equal(RT.decodeSignal(RT.signalUrl('https://example.invalid/app/', answer), 'answer').offerId, 'gen-9');
  // Line breaks and spaces inside the payload.
  const broken = answer.slice(0, 40) + '\n  ' + answer.slice(40, 90) + '\r\n' + answer.slice(90);
  assert.equal(RT.decodeSignal(broken, 'answer').matchId, 'rtc-test-2');
  // Surrounding chat text around the payload.
  assert.equal(RT.decodeSignal('応答です\n' + answer + '\nよろしく', 'answer').role, 'answer');
  // An old offer string left in the field next to the new answer: the
  // answer token wins for the answer field, and vice versa.
  assert.equal(RT.decodeSignal(offer + '\n' + answer, 'answer').role, 'answer');
  assert.equal(RT.decodeSignal(answer + ' ' + offer, 'offer').role, 'offer');
  // Garbage around a valid payload still decodes; pure garbage still fails.
  assert.equal(RT.decodeSignal('!!! ' + answer + ' ???', 'answer').offerId, 'gen-9');
  assert.throws(() => RT.decodeSignal('!!! ???'), /RTC_SIGNAL/);
  assert.throws(() => RT.decodeSignal(''), /RTC_SIGNAL/);
  // ICE candidate counting: decoded signals carry the count, and a
  // candidate-less SDP reports zero (it can never connect).
  assert.equal(RT.decodeSignal(answer, 'answer').candidates, 2);
  assert.equal(RT.signalCandidates(sdp.sdp), 2);
  const noCandidates = RT.encodeSignal({ role: 'answer', sdp: { type: 'answer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' }, matchId: 'rtc-test-2', offerId: 'gen-9' });
  assert.equal(RT.decodeSignal(noCandidates, 'answer').candidates, 0);
  assert.equal(RT.signalCandidates({ sdp: { sdp: 'v=0\r\n' } }), 0);
  console.log('PASS signaling paste normalization');
}

// --- ICE servers ------------------------------------------------------------
{
  const servers = RT.buildIceServers(null);
  assert.ok(servers[0].urls.some(u => u.startsWith('stun:')));
  // Independent STUN operators: one unreachable operator must not cost
  // the srflx candidate (often the only usable path on a home Wi-Fi).
  const stunHosts = new Set(servers.flatMap(s => s.urls).map(u => u.replace(/^stuns?:/, '').split(':')[0].split('.').slice(-2).join('.')));
  assert.ok(stunHosts.size >= 2, 'STUN servers span multiple operators');
  const withTurn = RT.buildIceServers({ urls: 'turn:turn.example.invalid:3478', username: 'u', credential: 'p' });
  assert.equal(withTurn.length, servers.length + 1);
  assert.equal(RT.buildIceServers({ urls: 'https://bad.example' }).length, servers.length);
  console.log('PASS ICE server config');
}

// --- Candidate breakdown / failure guidance ----------------------------------
// Same-Wi-Fi failure case (2026-12-22 playtest): both phones on one
// Wi-Fi, ICE still failed. Chrome hides LAN addresses behind .local
// mDNS host candidates that some Android browsers / routers cannot
// resolve between devices, so the breakdown must tell that case apart.
{
  const mdnsOnly = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 abcd1234.local 5000 typ host\r\na=candidate:2 1 udp 1 abcd1234.local 5001 typ host\r\n';
  const withSrflx = mdnsOnly + 'a=candidate:3 1 udp 1 203.0.113.9 5002 typ srflx raddr 192.168.0.2 rport 5000\r\n';
  const lanIp = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.168.0.2 5000 typ host\r\n';
  assert.equal(JSON.stringify(RT.candidateSummary(mdnsOnly)), JSON.stringify({ total: 2, hostIp: 0, hostMdns: 2, srflx: 0, relay: 0, prflx: 0, other: 0 }));
  assert.equal(RT.candidateSummary(withSrflx).srflx, 1);
  assert.equal(RT.candidateSummary(lanIp).hostIp, 1);
  assert.equal(RT.candidateSummary('').total, 0);
  assert.equal(RT.candidateSummary(null).total, 0);
  // Decoded signals carry the breakdown for the failure guidance.
  const decoded = RT.decodeSignal(RT.encodeSignal({ role: 'answer', sdp: { type: 'answer', sdp: withSrflx } }), 'answer');
  assert.equal(decoded.candidateKinds.srflx, 1);
  assert.equal(decoded.candidateKinds.hostMdns, 2);
  // Guidance: .local-only side points at name resolution / isolation,
  // no-candidate side at recreating, relay present stays silent.
  assert.match(RT.connectionGuidance(RT.candidateSummary(mdnsOnly), RT.candidateSummary(withSrflx)), /名前を解決できない/);
  assert.match(RT.connectionGuidance(RT.candidateSummary(''), null), /接続候補が作れていない/);
  assert.match(RT.connectionGuidance(RT.candidateSummary(withSrflx), RT.candidateSummary(withSrflx)), /プライバシーセパレータ/);
  const relay = withSrflx + 'a=candidate:4 1 udp 1 198.51.100.7 5003 typ relay\r\n';
  assert.equal(RT.connectionGuidance(RT.candidateSummary(relay), RT.candidateSummary(relay)), '');
  assert.equal(RT.connectionGuidance(null, null), '');
  console.log('PASS candidate breakdown and failure guidance');
}

// --- Invitation / accept / start flow ---------------------------------------
// Official opening order over the wire: invitation (host mulligan
// declarations), accept (guest declarations + bonus + placement), then
// start (host bonus + placement). No setup choice is pending once the
// battle begins.
{
  const { host, guest, events } = pair();
  const draft = { decks: { host: OB.canonicalDeck(deckHost) }, seed: 777, firstPlayer: OB.HOST };
  const hostPreview = OB.previewOpening(draft, 'host');
  const invitation = OB.createInvitation({ hostDeck: deckHost, seed: 777, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'rtc-flow' });
  host.setPackage(invitation);
  host.onConnected(); guest.onConnected();
  const invitationEvent = events.guest.find(e => e.type === 'invitation');
  assert.ok(invitationEvent, 'guest received invitation');
  const g = placementFor(invitationEvent.pkg, 'guest', deckGuest);
  const accepted = OB.acceptInvitation(invitationEvent.pkg, { guestDeck: deckGuest, guestMulligans: g.preview.mulligans.ai, guestBonusDraw: g.bonus, guestPlacement: g.placement });
  guest.setPackage(accepted);
  guest.announce();
  assert.equal(host.package().stage, 'accepted', 'host received accept');
  const acceptEvent = events.host.find(e => e.type === 'package' && e.reason === 'accept');
  assert.ok(acceptEvent, 'host notified of accept');
  const h = placementFor(host.package(), 'host');
  const started = OB.finalizeInvitation(host.package(), { hostBonusDraw: h.bonus, hostPlacement: h.placement });
  host.setPackage(started);
  host.announce();
  assert.equal(guest.package().stage, 'playing', 'guest received start');
  assert.equal(guest.package().headHash, started.headHash);
  const startEvent = events.guest.find(e => e.type === 'package' && e.reason === 'start');
  assert.ok(startEvent, 'guest notified of start');
  console.log('PASS invitation, accept and start flow');
}

// --- Action propagation with hash-chain verification ------------------------
{
  const { host, guest } = pair();
  const pkg = startedPackage(424242);
  host.setPackage(pkg); guest.setPackage(pkg);
  host.onConnected(); guest.onConnected();
  let current = pkg;
  for (let i = 0; i < 8; i++) {
    const { player, action } = policyAction(current);
    const next = OB.applyCanonicalAction(current, player, action);
    (player === OB.HOST ? host : guest).localPackageUpdated(next);
    current = next;
    assert.equal(host.package().headHash, current.headHash, 'host hash after action ' + (i + 1));
    assert.equal(guest.package().headHash, current.headHash, 'guest hash after action ' + (i + 1));
  }
  OB.replay(host.package());
  console.log('PASS action propagation');
}

// --- Tampered hash rejected, resync requested --------------------------------
{
  const { host, guest, events } = pair();
  const pkg = startedPackage(5150);
  host.setPackage(pkg); guest.setPackage(pkg);
  host.onConnected(); guest.onConnected();
  const { player, action } = policyAction(pkg);
  const next = OB.applyCanonicalAction(pkg, player, action);
  const entry = { ...next.actions[0], hashAfter: '0000000000000000' };
  const text = JSON.stringify({ format: RT.MESSAGE_FORMAT, version: 1, kind: 'action', entry });
  (player === OB.HOST ? guest : host).receive(text);
  const receiverEvents = player === OB.HOST ? events.guest : events.host;
  assert.ok(receiverEvents.some(e => e.type === 'error' && e.code === 'RTC_HASH_MISMATCH'), 'hash mismatch reported');
  console.log('PASS tampered action rejection');
}

// --- Stale / double answer application guard ---------------------------------
// Applying an answer when the PeerConnection is not in have-local-offer
// (double import, regenerated invitation) must produce Japanese guidance,
// never a raw RTCPeerConnection state error.
{
  const base = { signalingState: 'have-local-offer', expectedMatchId: 'm1', signalMatchId: 'm1', expectedOfferId: 'gen-2', signalOfferId: 'gen-2' };
  assert.equal(RT.answerApplicationError(base), null, 'current answer may be applied');
  for (const state of ['stable', 'have-remote-offer', 'closed', 'new']) {
    const message = RT.answerApplicationError({ ...base, signalingState: state });
    assert.ok(message && message.includes('古い招待'), 'state ' + state + ' yields guidance');
    assert.ok(!/[A-Za-z]{4,}/.test(message.replace('招待', '')), 'guidance is plain Japanese: ' + message);
  }
  assert.ok(RT.answerApplicationError({ ...base, signalOfferId: 'gen-1' }).includes('古い招待'), 'stale offer generation rejected');
  assert.ok(RT.answerApplicationError({ ...base, signalOfferId: null }).includes('古い招待'), 'answer without generation rejected when one is expected');
  assert.ok(RT.answerApplicationError({ ...base, signalMatchId: 'other-match' }).includes('別の対戦'), 'other-match answer rejected');
  console.log('PASS stale answer application guard');
}

// --- Illegal remote action rejected ------------------------------------------
// Replay failures surface as RTC_ACTION_REJECTED error events plus a sync
// re-request; they must not vanish silently or crash the channel handler.
{
  const { host, guest, events } = pair();
  const pkg = startedPackage(6006);
  host.setPackage(pkg); guest.setPackage(pkg);
  host.onConnected(); guest.onConnected();
  const { nextActor } = OB.replay(pkg);
  const entry = { seq: 1, player: nextActor, action: { type: 'attack', attackId: 'nonexistent-attack' }, hashAfter: 'x' };
  const receiver = nextActor === OB.HOST ? guest : host;
  const receiverEvents = nextActor === OB.HOST ? events.guest : events.host;
  receiver.receive(JSON.stringify({ format: RT.MESSAGE_FORMAT, version: 1, kind: 'action', entry }));
  assert.ok(receiverEvents.some(e => e.type === 'error' && e.code === 'RTC_ACTION_REJECTED'), 'illegal action reported as sync error');
  assert.equal(receiver.package().actions.length, 0, 'illegal action not adopted');
  console.log('PASS illegal action rejection');
}

// --- Reconnect resync from the longer chain ----------------------------------
{
  const { host, guest, link } = pair();
  const pkg = startedPackage(8080);
  host.setPackage(pkg); guest.setPackage(pkg);
  host.onConnected(); guest.onConnected();
  link.open = false;
  let current = pkg;
  for (let i = 0; i < 2; i++) {
    const { player, action } = policyAction(current);
    current = OB.applyCanonicalAction(current, player, action);
    host.localPackageUpdated(current);
  }
  assert.equal(guest.package().actions.length, 0);
  link.open = true;
  host.onConnected(); guest.onConnected();
  assert.equal(guest.package().actions.length, current.actions.length);
  assert.equal(guest.package().headHash, current.headHash);
  OB.replay(guest.package());
  console.log('PASS reconnect resync');
}

// --- Divergence reported ------------------------------------------------------
{
  const { host, guest, events } = pair();
  host.setPackage(startedPackage(1111));
  guest.setPackage(startedPackage(2222));
  host.onConnected(); guest.onConnected();
  assert.ok(events.host.some(e => e.type === 'error') || events.guest.some(e => e.type === 'error'), 'divergence reported');
  console.log('PASS divergence reporting');
}

// --- Extension check ------------------------------------------------------------
{
  const pkg = startedPackage(3333);
  const { player, action } = policyAction(pkg);
  const next = OB.applyCanonicalAction(pkg, player, action);
  assert.equal(RT.isExtensionOf(pkg, next), true);
  assert.equal(RT.isExtensionOf(next, pkg), false);
  assert.equal(RT.isExtensionOf(pkg, startedPackage(4444)), false);
  console.log('PASS extension check');
}

// --- Turn 1 state: setup choices are finished before the battle -----------
// Mulligan declarations, the bonus draw and placement all happen during
// setup, so the canonical game at battle start is turn 1 with the first
// player as turnPlayer and NO pending mulligan choice on either side.
// The bonus draw is already reflected in the placed board and hand sizes.
{
  let sawHostBonus = false, sawGuestBonus = false, sawEqual = false;
  for (let seed = 1; seed <= 120 && !(sawHostBonus && sawGuestBonus && sawEqual); seed++) {
    const pkg = startedPackage(seed);
    const { game, nextActor } = OB.replay(pkg);
    assert.equal(game.turnNumber, 1, 'turn 1 at battle start, seed ' + seed);
    assert.equal(game.turnPlayer, OB.HOST, 'first player is turnPlayer, seed ' + seed);
    assert.equal(nextActor, OB.HOST, 'first player acts first, seed ' + seed);
    assert(!game.pendingReferenceChoice || game.pendingReferenceChoice.kind !== 'MULLIGAN', 'no mulligan choice pending at battle start, seed ' + seed);
    assert.equal(OB.canonicalHashOfLocal(game, 'host'), pkg.headHash, 'host board hash tracks head, seed ' + seed);
    const diff = pkg.mulligans.host - pkg.mulligans.guest;
    if (diff > 0) { sawGuestBonus = true; assert.equal(pkg.bonusDraws.host, 0, 'host draws no bonus when it mulliganed more'); }
    else if (diff < 0) { sawHostBonus = true; assert.equal(pkg.bonusDraws.guest, 0, 'guest draws no bonus when it mulliganed more'); }
    else { sawEqual = true; assert.equal(pkg.bonusDraws.host + pkg.bonusDraws.guest, 0, 'no bonus on equal mulligans'); }
    for (const [side, bonus] of [[OB.HOST, pkg.bonusDraws.host], [OB.GUEST, pkg.bonusDraws.guest]]) {
      const p = game.players.find(x => x.id === side);
      const firstDraw = side === pkg.firstPlayer ? 1 : 0;
      assert.equal(p.hand.length + p.bench.length + 1, 7 + bonus + firstDraw, 'pool size for ' + side + ', seed ' + seed);
      assert.equal(p.prizeCards.length, 6, 'prizes set after bonus, seed ' + seed);
    }
  }
  assert.ok(sawHostBonus && sawGuestBonus && sawEqual, 'all mulligan distributions covered');
  console.log('PASS turn 1 setup-complete state transitions');
}

console.log('PASS online realtime protocol');

// Exercise the actual receipt builder in both directions with a real action packet.
{
 const code=fs.readFileSync('ui/mobile.js','utf8');
 const section=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)));
 const ctx={Pokeca:E,OB:()=>OB,idOf:c=>c?.id||c?.cardId,onlineSeatPlayer:s=>s==='host'?OB.HOST:OB.GUEST,console};
 vm.runInNewContext(section('function receiptIndex(','function publicHistoryReceipt(')+
   section('const opponentActionLabels=','function opponentReplayNode(')+
   section('function onlineReplayFrames(','let onlineCursor='),ctx);
 const frames=ctx.onlineReplayFrames;
 let pkg=startedPackage(1768);
 for(const seat of ['host','guest']){
  const viewer=seat==='host'?'guest':'host';
  const {game,nextActor}=OB.replay(pkg);
  const own=game.players.find(p=>p.id===nextActor);
  const action=E.getLegalActions(game,nextActor).actions.find(a=>a.type==='attach_energy');
  assert(action);
  const initial=frames(pkg,viewer,null);
  const wire=[],session=RT.createSession({seat,send:t=>wire.push(t)});
  session.setPackage(pkg);
  pkg=OB.applyCanonicalAction(pkg,nextActor,action);
  const untouched=JSON.stringify(pkg);
  const batch=frames(pkg,viewer,initial.cursor);
  assert.equal(JSON.stringify(pkg),untouched);
  assert.equal(batch.frames.length,1);
  assert.equal(frames(pkg,viewer,batch.cursor).frames.length,0);
  assert.equal(frames(pkg,seat,null).frames.filter(x=>x.label==='エネルギーをつける').length,seat==='host'?0:1);
  const frame=batch.frames[0];
  assert(frame.card?.name.includes('エネルギー'));
  assert(frame.text.includes(own.active.name)||own.bench.some(c=>frame.text.includes(c.name)),frame.text);
  session.localPackageUpdated(pkg);
  assert.equal(wire.length,1);
  const packet=JSON.parse(wire[0]);
  assert.deepEqual(Object.keys(packet).sort(),['entry','format','kind','version']);
  assert.deepEqual(packet.entry,JSON.parse(JSON.stringify(pkg.actions.at(-1))));
  for(const card of own.hand){
   if(card.id===action.cardId||card.id===action.energyId||card===own.hand[action.cardIndex])continue;
   const id=viewer==='host'?card.id:OB.mirrorAction({id:card.id}).id;
   assert(!JSON.stringify(frame).includes('"'+id+'"'));
   assert(!wire[0].includes('"'+card.id+'"'));
  }
  const end=E.getLegalActions(batch.canonical,nextActor).actions.find(a=>a.type==='end_turn');
  pkg=OB.applyCanonicalAction(pkg,nextActor,end);
 }
 const secret={name:'SECRET_HAND',id:'hidden'};
 const ai={id:'ai',hand:[secret],bench:[],active:null};
 const before={players:[ai],history:[]};
 const raw={players:[ai],history:[{player:'ai',type:'draw',details:{cardIds:['hidden'],privateTo:'ai'}}]};
 const delta=ctx.publicBoardDelta(before,raw,raw);
 assert(!JSON.stringify(delta).includes('SECRET_HAND'));
 assert(!JSON.stringify(ctx.opponentActionTitle({type:'take_prizes',cardId:'hidden'},raw)).includes('SECRET_HAND'));
 console.log('PASS online public receipt, mirrored targets, private draw, unchanged wire, duplicate sync');
}

{
  const {host,guest,link,events}=pair();
  const pkg=startedPackage(8080);
  host.setPackage(pkg);guest.setPackage(pkg);
  host.onConnected();guest.onConnected();
  events.host.length=events.guest.length=0;
  assert.equal(host.probe(),true);
  assert.deepEqual(events.host.map(x=>x.type),['verified']);
  assert.deepEqual(events.guest.map(x=>x.type),['verified']);
  link.open=false;
  const {player,action}=policyAction(pkg);
  const next=OB.applyCanonicalAction(pkg,player,action);
  host.localPackageUpdated(next);
  assert.equal(guest.package().actions.length,0);
  link.open=true;
  host.probe();
  assert.equal(guest.package().headHash,next.headHash);
  guest.probe();
  assert.equal(host.package().actions.length,1);
  host.onDisconnected();
  assert.equal(host.probe(),false);
  console.log('PASS idle probe, missed action recovery, no duplicate action');
}

{
  const pkg=startedPackage(8080),{player,action}=policyAction(pkg);
  const next=OB.applyCanonicalAction(pkg,player,action);
  const wire=[],sent=[],errors=[];
  const make=seat=>RT.createSession({seat,send:text=>{
    const message=JSON.parse(text);
    sent.push(message);
    wire.push([seat,text]);
  },onEvent:event=>{if(event.type==='error')errors.push(event.code);}});
  const host=make('host'),guest=make('guest');
  host.setPackage(next);guest.setPackage(pkg);
  host.onConnected({resume:true});guest.onConnected({resume:true});
  while(wire.length){
    const [seat,text]=wire.shift(),to=seat==='host'?guest:host;
    const m=JSON.parse(text);
    if(m.kind==='resume-moves'){
      const bad=JSON.parse(text);bad.entries[0].hashAfter='bad';
      assert.throws(()=>to.receive(JSON.stringify(bad)),/HASH_MISMATCH/);
      assert.equal(to.package().headHash,pkg.headHash);
    }
    to.receive(text);
  }
  assert.equal(guest.package().headHash,next.headHash);
  assert.deepEqual(errors,[]);
  assert.equal(sent.filter(m=>m.kind==='resume-moves').length,1);
  for(const m of sent){
    assert(['resume-head','resume-moves'].includes(m.kind));
    assert(!/"(pkg|decks|hand|seed|placements|prizeCards|mulligans)":/.test(JSON.stringify(m)));
  }
  console.log('PASS manual resume replays only missed moves, rejects tampering and omits private snapshots');
}
