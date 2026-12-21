'use strict';
// Realtime online battle protocol (step 2: WebRTC P2P).
//
// Transport-agnostic lockstep session logic on top of pokeca_online_battle.
// The browser layer owns the RTCPeerConnection and moves JSON messages;
// this module owns signaling payloads and the message protocol:
//
//   hello       { matchId, stage, actions, headHash }   sync handshake
//   invitation  { pkg }                                  host -> guest
//   accept      { pkg }                                  guest -> host
//   action      { entry }                                one canonical action
//   sync        { pkg }                                  full package resync
//   sync-request{ actions, headHash }                    ask peer for sync
//
// Every received action is applied through the canonical controller and
// its hashAfter must extend the local hash chain; divergence triggers a
// sync request instead of corrupting the match. Reconnection reuses the
// hello handshake: the side with more actions sends a sync package, the
// other side adopts it only if it is a strict extension of its own chain.
const OB = require('./pokeca_online_battle');

const SIGNAL_FORMAT = 'pokeca-rtc-signal';
const SIGNAL_VERSION = 1;
const MESSAGE_FORMAT = 'pokeca-rtc-message';
const MAX_SIGNAL_BYTES = 64 * 1024;
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

// Several STUN servers from different operators: on a home Wi-Fi the
// host candidates are mDNS names (.local) that some Android browsers /
// routers cannot resolve between devices, so the server-reflexive
// (srflx) candidate is often the only usable path. More independent
// STUN servers make that candidate appear reliably and quickly, even
// when one operator is unreachable from the player's network.
const DEFAULT_ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] }
];
// TURN is optional and user-configured (no TURN server is bundled).
// turn: { urls, username, credential } as in RTCIceServer.
function buildIceServers(turn) {
  const servers = DEFAULT_ICE_SERVERS.map(s => ({ urls: [...s.urls] }));
  if (turn && (typeof turn.urls === 'string' || Array.isArray(turn.urls))) {
    const urls = Array.isArray(turn.urls) ? turn.urls : [turn.urls];
    if (urls.length && urls.every(u => typeof u === 'string' && /^turns?:/.test(u))) {
      servers.push({ urls, username: String(turn.username || ''), credential: String(turn.credential || '') });
    }
  }
  return servers;
}

// --- Signaling payloads ----------------------------------------------------
// Manual signaling without a server: the whole SDP (with gathered ICE
// candidates) travels as one base64url text the players exchange through
// a share link, a messenger, or copy & paste.
function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(payload) {
  if (typeof payload !== 'string' || !/^[A-Za-z0-9_-]+$/.test(payload)) throw Error('RTC_SIGNAL_ENCODING');
  const padded = payload.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - payload.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function encodeSignal({ role, sdp, matchId, offerId } = {}) {
  if (!['offer', 'answer'].includes(role)) throw Error('RTC_SIGNAL_ROLE');
  if (!sdp || sdp.type !== role || typeof sdp.sdp !== 'string' || !sdp.sdp.includes('m=application')) throw Error('RTC_SIGNAL_SDP');
  const body = { format: SIGNAL_FORMAT, version: SIGNAL_VERSION, role, sdp: { type: sdp.type, sdp: sdp.sdp } };
  if (matchId) body.matchId = String(matchId);
  // offerId identifies one invitation generation: an answer created for an
  // older offer (regenerated invitation, double import) must be rejected
  // with guidance instead of a raw RTCPeerConnection state error.
  if (offerId) body.offerId = String(offerId);
  const text = toBase64Url(JSON.stringify(body));
  if (text.length > MAX_SIGNAL_BYTES) throw Error('RTC_SIGNAL_TOO_LARGE');
  return text;
}
// Number of ICE candidates carried by an SDP (or a decoded signal).
// A signal with zero candidates can never connect: ICE has no pair to
// check. The UI uses this to explain that case instead of leaving the
// player staring at a permanent "connecting" state.
function signalCandidates(input) {
  const sdpText = typeof input === 'string' ? input : input?.sdp?.sdp;
  if (typeof sdpText !== 'string') return 0;
  return (sdpText.match(/^a=candidate:/gm) || []).length;
}
// Breakdown of the ICE candidates in an SDP by kind. The distinction
// that matters on a home Wi-Fi: Chrome hides the LAN address behind an
// mDNS name (xxxx.local) host candidate, and some Android browsers /
// routers cannot resolve the peer's .local name, so two phones on the
// same Wi-Fi can still fail to connect when neither side has a usable
// srflx/relay candidate. The UI shows this breakdown when a connection
// fails so the player can see which case they are in.
function candidateSummary(input) {
  const sdpText = typeof input === 'string' ? input : input?.sdp?.sdp;
  const summary = { total: 0, hostIp: 0, hostMdns: 0, srflx: 0, relay: 0, prflx: 0, other: 0 };
  if (typeof sdpText !== 'string') return summary;
  for (const line of sdpText.split(/\r?\n/)) {
    if (!line.startsWith('a=candidate:')) continue;
    summary.total++;
    const fields = line.slice('a=candidate:'.length).trim().split(/\s+/);
    const address = fields[4] || '';
    const typIndex = fields.indexOf('typ');
    const type = typIndex >= 0 ? fields[typIndex + 1] : '';
    if (type === 'host') {
      if (/\.local$/i.test(address)) summary.hostMdns++;
      else summary.hostIp++;
    } else if (type === 'srflx') summary.srflx++;
    else if (type === 'relay') summary.relay++;
    else if (type === 'prflx') summary.prflx++;
    else summary.other++;
  }
  return summary;
}
// Plain-Japanese hint for a failed direct connection, derived from both
// sides' candidate breakdowns (either may be null when unknown).
// Returns '' when nothing specific can be said.
function connectionGuidance(local, remote) {
  const sides = [local, remote].filter(Boolean);
  if (!sides.length) return '';
  if (sides.some(s => s.total === 0)) {
    return '接続候補が作れていない端末があります。回線を切り替えて作り直してください。';
  }
  const mdnsOnly = s => s.hostIp === 0 && s.srflx === 0 && s.relay === 0 && s.hostMdns > 0;
  if (sides.some(mdnsOnly)) {
    return '同じWi-Fiでも、端末同士で接続先の名前を解決できない組み合わせのようです。片方の端末をモバイル回線に切り替えるか、ルーターのプライバシーセパレータ（端末間通信の遮断）を切って、もう一度お試しください。';
  }
  if (sides.every(s => s.relay === 0)) {
    return '同じWi-Fiの場合は、ルーターのプライバシーセパレータ（端末間通信の遮断）やゲスト用SSIDが原因のことがあります。両方の端末を同じ通常のSSIDにつないでお試しください。';
  }
  return '';
}
function tryDecodePayload(payload, expectedRole) {
  let body;
  try { body = JSON.parse(fromBase64Url(payload)); } catch { return { error: 'RTC_SIGNAL_PARSE' }; }
  if (!body || body.format !== SIGNAL_FORMAT) return { error: 'RTC_SIGNAL_FORMAT' };
  if (body.version !== SIGNAL_VERSION) return { error: 'RTC_SIGNAL_VERSION:' + body.version };
  if (!['offer', 'answer'].includes(body.role)) return { error: 'RTC_SIGNAL_ROLE' };
  if (expectedRole && body.role !== expectedRole) return { error: 'RTC_SIGNAL_ROLE_MISMATCH:' + body.role };
  if (!body.sdp || body.sdp.type !== body.role || typeof body.sdp.sdp !== 'string' || !body.sdp.sdp.includes('m=application')) return { error: 'RTC_SIGNAL_SDP' };
  return { signal: { role: body.role, sdp: { type: body.sdp.type, sdp: body.sdp.sdp }, matchId: body.matchId || null, offerId: body.offerId || null, candidates: signalCandidates(body.sdp.sdp), candidateKinds: candidateSummary(body.sdp.sdp) } };
}
// Players paste whatever the chat app gave them: a full share URL, the
// bare payload, a payload with line breaks, or a field where an old
// string still sits next to the new one. Collect every plausible
// base64url token and adopt the first one (longest first) that fully
// validates, instead of failing on the whole field.
function signalPayloadCandidates(text) {
  const found = new Set();
  for (const match of text.matchAll(/#rtc=([A-Za-z0-9_-]+)/g)) found.add(match[1]);
  for (const token of text.split(/\s+/)) {
    const cleaned = token.replace(/^[^A-Za-z0-9_-]+/, '').replace(/[^A-Za-z0-9_-]+$/, '').replace(/^rtc:/, '');
    if (cleaned) found.add(cleaned);
  }
  // A payload pasted with line breaks inside it: removing all whitespace
  // rejoins it into one token.
  const joined = text.replace(/\s+/g, '');
  for (const match of joined.matchAll(/[A-Za-z0-9_-]{40,}/g)) found.add(match[0]);
  return [...found].sort((a, b) => b.length - a.length);
}
function decodeSignal(text, expectedRole) {
  if (typeof text !== 'string') throw Error('RTC_SIGNAL_TYPE');
  const candidates = signalPayloadCandidates(text);
  if (!candidates.length) throw Error('RTC_SIGNAL_SIZE');
  let specificError = null;
  let oversized = false;
  for (const payload of candidates) {
    if (payload.length > MAX_SIGNAL_BYTES) { oversized = true; continue; }
    const result = tryDecodePayload(payload, expectedRole);
    if (result.signal) return result.signal;
    // Keep the most specific failure (a parseable signal with the wrong
    // role/format explains more than a generic parse failure).
    if (result.error !== 'RTC_SIGNAL_PARSE' && !specificError) specificError = result.error;
  }
  if (specificError) throw Error(specificError);
  throw Error(oversized ? 'RTC_SIGNAL_SIZE' : 'RTC_SIGNAL_PARSE');
}
// Guard for applying a guest answer on the host. Returns a plain-Japanese
// guidance message when the answer must not be applied, or null when it is
// safe to call setRemoteDescription. Applying an answer outside
// 'have-local-offer' (double import, stale invitation) otherwise throws a
// raw English RTCPeerConnection state error.
function answerApplicationError({ signalingState, expectedMatchId, signalMatchId, expectedOfferId, signalOfferId } = {}) {
  if (signalMatchId && expectedMatchId && signalMatchId !== expectedMatchId) {
    return 'この応答は別の対戦への応答です。現在の招待リンクに対する応答を取り込んでください';
  }
  if (expectedOfferId && signalOfferId !== expectedOfferId) {
    return 'この応答は取り込み済みか、古い招待への応答です。新しい招待を作り直してください';
  }
  if (signalingState !== 'have-local-offer') {
    return 'この応答は取り込み済みか、古い招待への応答です。新しい招待を作り直してください';
  }
  return null;
}
function signalUrl(baseUrl, payload) {
  return String(baseUrl).replace(/#.*$/, '') + '#rtc=' + payload;
}

// --- Session protocol ------------------------------------------------------
const clone = x => JSON.parse(JSON.stringify(x));
function isExtensionOf(shorter, longer) {
  if (shorter.matchId !== longer.matchId) return false;
  if (shorter.initialHash !== longer.initialHash) return false;
  if (shorter.actions.length > longer.actions.length) return false;
  return shorter.actions.every((entry, i) => entry.hashAfter === longer.actions[i].hashAfter);
}

// createSession({ seat, send, onEvent })
//   seat: 'host' | 'guest'
//   send(messageObject): transport hook (data channel in the browser)
//   onEvent(event): { type:'status'|'package'|'error'|'invitation'|'ready', ... }
// The session owns the canonical package. Local play still goes through
// the existing UI dispatch; after the UI records an action into the
// package (appendCanonicalAction), call localPackageUpdated(pkg) so the
// new action entry is transmitted.
function createSession({ seat, send, onEvent } = {}) {
  if (!['host', 'guest'].includes(seat)) throw Error('RTC_SEAT');
  if (typeof send !== 'function') throw Error('RTC_SEND');
  const emit = typeof onEvent === 'function' ? onEvent : () => {};
  let pkg = null;
  let connected = false;
  let peerHello = null;
  let resuming = false;
  let lastFailedSyncHead = null;

  const transmit = message => {
    const text = JSON.stringify({ format: MESSAGE_FORMAT, version: 1, ...message });
    if (text.length > MAX_MESSAGE_BYTES) throw Error('RTC_MESSAGE_TOO_LARGE');
    send(text);
  };
  const helloOf = () => pkg
    ? { kind: 'hello', probeVersion: 1, matchId: pkg.matchId, stage: pkg.stage, actions: pkg.actions.length, headHash: pkg.headHash }
    : { kind: 'hello', probeVersion: 1, matchId: null, stage: 'none', actions: 0, headHash: null };

  function adoptPackage(next, reason) {
    pkg = clone(next);
    emit({ type: 'package', pkg: clone(pkg), reason });
  }
  function requestSync() { transmit({ kind: 'sync-request', actions: pkg ? pkg.actions.length : 0, headHash: pkg ? pkg.headHash : null }); }
  function sendSync() { if (pkg) transmit({ kind: 'sync', pkg }); }

  // After (re)connecting, both sides hello; the longer chain wins, a
  // shorter side adopts only a strict extension, equal-length hash
  // mismatch is reported as divergence (file exchange remains the
  // manual recovery path).
  function reconcile(hello) {
    peerHello = hello;
    // Host still at invitation stage: the invitation message itself is
    // on its way (sent when the host reconciles our hello).
    if (!pkg && hello.stage === 'invitation') return;
    if (!pkg && hello.matchId) { requestSync(); return; }
    if (!pkg) return;
    if (hello.matchId && hello.matchId !== pkg.matchId) { emit({ type: 'error', code: 'RTC_MATCH_MISMATCH' }); return; }
    if (pkg.stage === 'invitation' && seat === 'host') { transmit({ kind: 'invitation', pkg }); return; }
    if (pkg.stage === 'accepted' && seat === 'guest' && hello.stage === 'invitation') { transmit({ kind: 'accept', pkg }); return; }
    if (pkg.stage === 'accepted' && seat === 'guest' && (hello.stage === 'playing' || hello.stage === 'finished')) { requestSync(); return; }
    if (pkg.stage === 'accepted' && seat === 'host') { emit({ type: 'package', pkg: clone(pkg), reason: 'accept' }); return; }
    if (hello.actions > pkg.actions.length) { requestSync(); return; }
    if (hello.actions < pkg.actions.length) { sendSync(); return; }
    if (hello.headHash && pkg.headHash && hello.headHash !== pkg.headHash) { emit({ type: 'error', code: 'RTC_DIVERGED' }); return; }
    emit({ type: 'ready', pkg: clone(pkg) });
  }

  // Manual recovery starts from two locally saved games. Never send a
  // snapshot, deck list, seed or opening hands through this handshake.
  function resumeHead(){
    transmit({...helloOf(),kind:'resume-head'});
  }
  function resumeMessage(message){
    if(!pkg||!['playing','finished'].includes(pkg.stage)||message.matchId!==pkg.matchId)
      throw Error('RTC_MATCH_MISMATCH');
    if(message.kind==='resume-head'){
      if(!Number.isSafeInteger(message.actions)||message.actions<0)throw Error('RTC_RESUME_COUNT');
      peerHello=message;
      if(message.actions>pkg.actions.length)return; // ordered suffix follows
      const prefix=message.actions?pkg.actions[message.actions-1].hashAfter:pkg.initialHash;
      if(prefix!==message.headHash)throw Error('RTC_DIVERGED');
      if(message.actions<pkg.actions.length){
        const entries=pkg.actions.slice(message.actions);
        const local=seat==='host'?OB.HOST:OB.GUEST;
        if(entries.some(e=>e.player!==local))throw Error('RTC_DIVERGED');
        transmit({kind:'resume-moves',matchId:pkg.matchId,base:prefix,headHash:pkg.headHash,entries});
        return;
      }
      resuming=false;
      emit({type:'ready',pkg:clone(pkg),reason:'resume'});
      return;
    }
    if(!peerHello||message.base!==pkg.headHash||message.headHash!==peerHello.headHash||
       !Array.isArray(message.entries)||!message.entries.length||
       message.entries.length+pkg.actions.length!==peerHello.actions)throw Error('RTC_DIVERGED');
    // Commit only after the entire suffix replays legally and matches.
    const stepper=OB.createStepper(pkg);
    const remote=seat==='host'?OB.GUEST:OB.HOST;
    let next=pkg;
    for(const entry of message.entries){
      if(entry.player!==remote||entry.seq!==next.actions.length+1)throw Error('RTC_ACTION_ACTOR');
      next=stepper.step(remote,entry.action);
      if(next.headHash!==entry.hashAfter)throw Error('RTC_HASH_MISMATCH');
    }
    if(next.headHash!==message.headHash)throw Error('RTC_DIVERGED');
    resuming=false;
    adoptPackage(next,'resume');
    resumeHead();
  }

  function receiveAction(entry) {
    if (!pkg || pkg.stage !== 'playing') throw Error('RTC_NOT_PLAYING');
    if (!entry || entry.seq !== pkg.actions.length + 1) { requestSync(); return; }
    const player = entry.player;
    if (player !== (seat === 'host' ? OB.GUEST : OB.HOST)) throw Error('RTC_ACTION_ACTOR');
    let next;
    try {
      next = OB.applyCanonicalAction(pkg, player, entry.action, entry.at || null);
    } catch (error) {
      // A replay failure (e.g. ONLINE_HASH_MISMATCH) must surface as a sync
      // error and trigger a resync, never vanish silently.
      emit({ type: 'error', code: 'RTC_ACTION_REJECTED', message: error.message });
      requestSync();
      return;
    }
    const applied = next.actions[next.actions.length - 1];
    if (applied.hashAfter !== entry.hashAfter) { emit({ type: 'error', code: 'RTC_HASH_MISMATCH' }); requestSync(); return; }
    adoptPackage(next, 'remote-action');
  }

  return {
    seat,
    package: () => (pkg ? clone(pkg) : null),
    connected: () => connected,
    setPackage(next) {
      if (next) OB.validatePackage(next);
      pkg = next ? clone(next) : null;
    },
    // Host: after createInvitation, and after finalizeInvitation ('start').
    // Guest: after acceptInvitation.
    announce() {
      if (!pkg) throw Error('RTC_NO_PACKAGE');
      if (pkg.stage === 'invitation') transmit({ kind: 'invitation', pkg });
      else if (pkg.stage === 'accepted' && seat === 'guest') transmit({ kind: 'accept', pkg });
      else if (seat === 'host' && (pkg.stage === 'playing' || pkg.stage === 'finished')) transmit({ kind: 'start', pkg });
      else transmit(helloOf());
    },
    // Health checks compare public heads without reloading an identical
    // board (which would dismiss an in-progress local selection).
    probe() {
      if (resuming || !connected || peerHello?.probeVersion !== 1 || !pkg ||
          !['playing','finished'].includes(pkg.stage)) return false;
      transmit({ ...helloOf(), kind: 'probe' });
      return true;
    },
    onConnected({resume=false}={}) {
      resuming=resume;
      if(resume)peerHello=null;
      connected = true;
      emit({ type: 'status', status: 'connected' });
      if(resuming)resumeHead();
      else transmit(helloOf());
    },
    onDisconnected() {
      connected = false;
      emit({ type: 'status', status: 'disconnected' });
    },
    // Called by the UI after it recorded a local action into the package.
    localPackageUpdated(next) {
      OB.validatePackage(next);
      const before = pkg ? pkg.actions.length : 0;
      pkg = clone(next);
      for (let i = before; i < pkg.actions.length; i++) {
        transmit({ kind: 'action', entry: pkg.actions[i] });
      }
    },
    receive(text) {
      if (typeof text !== 'string' || text.length > MAX_MESSAGE_BYTES) throw Error('RTC_MESSAGE_SIZE');
      let message;
      try { message = JSON.parse(text); } catch { throw Error('RTC_MESSAGE_PARSE'); }
      if (!message || message.format !== MESSAGE_FORMAT) throw Error('RTC_MESSAGE_FORMAT');
      if(resuming){
        if(!['resume-head','resume-moves'].includes(message.kind))throw Error('RTC_RESUME_REQUIRED');
        resumeMessage(message);
        return;
      }
      switch (message.kind) {
        case 'hello': reconcile(message); return;
        case 'probe':
        case 'probe-reply': {
          if (!pkg || !['playing','finished'].includes(pkg.stage)) return;
          if (message.matchId !== pkg.matchId) throw Error('RTC_MATCH_MISMATCH');
          if (message.kind === 'probe') transmit({ ...helloOf(), kind: 'probe-reply' });
          // On an ordered channel only the side that is behind asks for
          // history. Never push a stale snapshot across an in-flight move.
          if (message.actions > pkg.actions.length) requestSync();
          else if (message.actions === pkg.actions.length) {
            if (message.headHash !== pkg.headHash) emit({type:'error',code:'RTC_DIVERGED'});
            else emit({type:'verified'});
          }
          return;
        }
        case 'invitation': {
          if (seat !== 'guest') throw Error('RTC_INVITATION_SEAT');
          OB.validatePackage(message.pkg);
          if (message.pkg.stage !== 'invitation') throw Error('RTC_INVITATION_STAGE');
          pkg = clone(message.pkg);
          emit({ type: 'invitation', pkg: clone(pkg) });
          return;
        }
        case 'accept': {
          if (seat !== 'host') throw Error('RTC_ACCEPT_SEAT');
          OB.validatePackage(message.pkg);
          if (!pkg || message.pkg.matchId !== pkg.matchId) throw Error('RTC_MATCH_MISMATCH');
          if (message.pkg.stage !== 'accepted') throw Error('RTC_ACCEPT_STAGE');
          // The guest declared mulligans, chose any bonus draw and placed.
          // The host now does the same on its side and finalizes the start.
          adoptPackage(message.pkg, 'accept');
          transmit(helloOf());
          return;
        }
        case 'start': {
          if (seat !== 'guest') throw Error('RTC_START_SEAT');
          OB.validatePackage(message.pkg);
          if (!pkg || message.pkg.matchId !== pkg.matchId) throw Error('RTC_MATCH_MISMATCH');
          if (message.pkg.stage !== 'playing' && message.pkg.stage !== 'finished') throw Error('RTC_START_STAGE');
          try {
            OB.replay(message.pkg);
          } catch (error) {
            emit({ type: 'error', code: 'RTC_SYNC_REJECTED', message: error.message });
            requestSync();
            return;
          }
          adoptPackage(message.pkg, 'start');
          transmit(helloOf());
          return;
        }
        case 'action': receiveAction(message.entry); return;
        case 'sync-request': sendSync(); return;
        case 'sync': {
          OB.validatePackage(message.pkg);
          if (message.pkg.stage === 'invitation') {
            if (seat !== 'guest') throw Error('RTC_INVITATION_SEAT');
            pkg = clone(message.pkg);
            emit({ type: 'invitation', pkg: clone(pkg) });
            return;
          }
          try {
            OB.replay(message.pkg);
          } catch (error) {
            emit({ type: 'error', code: 'RTC_SYNC_REJECTED', message: error.message });
            // Ask once per failing head; re-requesting the identical chain
            // would loop. A new head (peer moved on) may retry.
            if (message.pkg.headHash !== lastFailedSyncHead) {
              lastFailedSyncHead = message.pkg.headHash;
              requestSync();
            }
            return;
          }
          // Guest still waiting at 'accepted' adopts the finalized start
          // package (same match, guest side unchanged) instead of treating
          // the null initial hash as divergence.
          if (pkg && pkg.stage === 'accepted' && (message.pkg.stage === 'playing' || message.pkg.stage === 'finished') &&
              message.pkg.matchId === pkg.matchId &&
              JSON.stringify(message.pkg.placements.guest) === JSON.stringify(pkg.placements.guest) &&
              JSON.stringify(message.pkg.decks.guest) === JSON.stringify(pkg.decks.guest)) {
            adoptPackage(message.pkg, 'start');
            transmit(helloOf());
            return;
          }
          if (pkg && pkg.stage !== 'invitation' && !isExtensionOf(pkg, message.pkg)) {
            if (isExtensionOf(message.pkg, pkg)) { sendSync(); return; }
            emit({ type: 'error', code: 'RTC_DIVERGED' }); return;
          }
          adoptPackage(message.pkg, 'sync');
          transmit(helloOf());
          return;
        }
        default: throw Error('RTC_MESSAGE_KIND:' + message.kind);
      }
    }
  };
}

module.exports = {
  SIGNAL_FORMAT, SIGNAL_VERSION, MESSAGE_FORMAT,
  DEFAULT_ICE_SERVERS, buildIceServers,
  encodeSignal, decodeSignal, signalUrl, signalCandidates, candidateSummary, connectionGuidance, answerApplicationError,
  createSession, isExtensionOf
};
