// Fake RTCPeerConnection bridged over BroadcastChannel.
//
// Two pages in one browser run the app's full realtime flow (manual
// signaling through the real UI, session handshake, resume) against
// this fake, deterministically and without real ICE — which cannot
// complete in some sandboxes/CI networks at all. Tests drive drops by
// mutating the fake peer's state and firing its handlers, or by
// closing it (window.__fakePc). Installed via add_init_script before
// the app loads.
(() => {
  if (window.__fakeRtcInstalled) return;
  window.__fakeRtcInstalled = true;
  const pageId = 'page-' + Math.random().toString(36).slice(2, 10);
  // Transport: a test-provided bridge (window.fakeRtcBridge, forwarded
  // between pages by the test runner) when present — BroadcastChannel
  // does not cross separate browser contexts — else BroadcastChannel
  // (same-context pages, e.g. two tabs).
  const bc = typeof window.fakeRtcBridge === 'function' ? null : new BroadcastChannel('pokeca-fake-rtc-v1');
  function post(msg) {
    msg.page = pageId;
    if (bc) bc.postMessage(msg);
    else window.fakeRtcBridge(JSON.stringify(msg));
  }
  window.__fakeBridgeReceive = (text) => { try { handle(JSON.parse(text)); } catch {} };
  const SDP = [
    'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0',
    'm=application 9 UDP/DTLS/SCTP 5000',
    'a=candidate:1 1 udp 2113937151 192.168.0.2 5000 typ host',
    'a=sctp-port:5000', ''
  ].join('\r\n');
  const channels = new Map(); // chanId -> Set<FakeChannel>
  let pendingChan = null;     // {pc, chan} announced by the remote page
  let remoteReadyPc = null;   // remote pc id holding both descriptions

  function registerChannel(ch) {
    if (!channels.has(ch.id)) channels.set(ch.id, new Set());
    channels.get(ch.id).add(ch);
  }
  function deliver(chanId, fromPc, data) {
    for (const ch of channels.get(chanId) || []) {
      if (ch.pc.id === fromPc || ch.readyState === 'closed') continue;
      queueMicrotask(() => { if (ch.readyState === 'open' && ch.onmessage) ch.onmessage({ data }); });
    }
  }
  function handle(m) {
    if (!m || m.page === pageId) return;
    if (m.t === 'chan') pendingChan = { pc: m.pc, chan: m.chan };
    else if (m.t === 'ready') { remoteReadyPc = m.pc; for (const pc of window.__fakePcs) pc._maybeConnect(); }
    else if (m.t === 'msg') deliver(m.chan, m.from, m.data);
    else if (m.t === 'chanclose') {
      for (const ch of channels.get(m.chan) || []) if (ch.pc.id !== m.from) ch._closeFromRemote();
    }
    else if (m.t === 'pcclose') { for (const pc of window.__fakePcs) pc._remoteClosed(m.pc); }
  }
  if (bc) bc.onmessage = (event) => handle(event.data || {});

  class FakeChannel {
    constructor(pc, id, peerPc) {
      this.pc = pc; this.id = id; this._peerPc = peerPc || null;
      this.readyState = 'connecting'; this.bufferedAmount = 0;
      this.onopen = null; this.onclose = null; this.onmessage = null; this.onerror = null;
      registerChannel(this);
    }
    send(data) { post({ t: 'msg', chan: this.id, from: this.pc.id, data: String(data) }); }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      post({ t: 'chanclose', chan: this.id, from: this.pc.id });
      if (this.onclose) this.onclose();
    }
    _open() { if (this.readyState === 'open') return; this.readyState = 'open'; if (this.onopen) this.onopen(); }
    _closeFromRemote() { if (this.readyState === 'closed') return; this.readyState = 'closed'; if (this.onclose) this.onclose(); }
  }

  class FakePC {
    constructor() {
      this.id = 'pc-' + Math.random().toString(36).slice(2, 10);
      this.signalingState = 'stable';
      this.iceConnectionState = 'new';
      this.connectionState = 'new';
      this.iceGatheringState = 'complete';
      this.localDescription = null;
      this.remoteDescription = null;
      this.oniceconnectionstatechange = null;
      this.onconnectionstatechange = null;
      this.ondatachannel = null;
      this._listeners = {};
      this._chan = null;
      this._connected = false;
      this._closed = false;
      window.__fakePcs.push(this);
      window.__fakePc = this;
    }
    addEventListener(name, fn) { (this._listeners[name] = this._listeners[name] || []).push(fn); }
    removeEventListener(name, fn) { const l = this._listeners[name] || []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
    createDataChannel() {
      const ch = new FakeChannel(this, this.id + ':ch');
      this._chan = ch;
      post({ t: 'chan', pc: this.id, chan: ch.id });
      return ch;
    }
    async createOffer() { return { type: 'offer', sdp: SDP }; }
    async createAnswer() { return { type: 'answer', sdp: SDP }; }
    async setLocalDescription(desc) {
      this.localDescription = { type: desc.type, sdp: desc.sdp };
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
      this._announceReady();
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = { type: desc.type, sdp: desc.sdp };
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
      this._announceReady();
    }
    _announceReady() {
      if (this.localDescription && this.remoteDescription) post({ t: 'ready', pc: this.id });
      this._maybeConnect();
    }
    _maybeConnect() {
      if (this._connected || this._closed) return;
      if (!this.localDescription || !this.remoteDescription || !remoteReadyPc) return;
      this._connected = true;
      this.iceConnectionState = 'connected';
      this.connectionState = 'connected';
      if (this.oniceconnectionstatechange) this.oniceconnectionstatechange();
      if (this.onconnectionstatechange) this.onconnectionstatechange();
      if (this._chan) { this._chan._peerPc = remoteReadyPc; this._chan._open(); }
      if (pendingChan && pendingChan.pc === remoteReadyPc) {
        const endpoint = new FakeChannel(this, pendingChan.chan, pendingChan.pc);
        if (this.ondatachannel) this.ondatachannel({ channel: endpoint });
        endpoint._open();
      }
    }
    _remoteClosed(pcId) {
      if (this._closed || !pcId) return;
      let touched = false;
      for (const set of channels.values()) for (const ch of set) {
        if (ch.pc === this && ch._peerPc === pcId && ch.readyState !== 'closed') { ch._closeFromRemote(); touched = true; }
      }
      if (touched) {
        this.iceConnectionState = 'disconnected';
        if (this.oniceconnectionstatechange) this.oniceconnectionstatechange();
      }
    }
    close() {
      if (this._closed) return;
      this._closed = true;
      post({ t: 'pcclose', pc: this.id });
      for (const set of channels.values()) for (const ch of set) {
        if (ch.pc === this && ch.readyState !== 'closed') ch._closeFromRemote();
      }
      this.iceConnectionState = 'closed';
      this.connectionState = 'closed';
      if (this.oniceconnectionstatechange) this.oniceconnectionstatechange();
      if (this.onconnectionstatechange) this.onconnectionstatechange();
    }
  }
  window.__fakePcs = [];
  window.RTCPeerConnection = FakePC;
})();
