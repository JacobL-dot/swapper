/* global SwapperLib, SwapperI18n */
const L = SwapperLib;
let t = SwapperI18n.make('en');
let locale = 'en';
function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
}
const api = window.swapper;
const $ = (s, el = document) => el.querySelector(s);
const CHUNK = 128 * 1024; // fits the WebRTC data-channel message limit (256 kB) with room for the header
// Default cap on the encoded width: 4K frames cost too much encode time. The viewer can pick another (0 = original).
let hostMaxWidth = 2560;
let hostFps = 60;
let info = { hostname: '', platform: '', port: 47800 };

// ================= small UI helpers
function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 3500);
}

function ask(title, value = '') {
  return new Promise((resolve) => {
    const modal = $('#modal'), input = $('#modal-input'), form = $('#modal-form');
    $('#modal-title').textContent = title;
    input.value = value;
    modal.hidden = false;
    input.focus();
    const done = (v) => { modal.hidden = true; form.onsubmit = null; $('#modal-cancel').onclick = null; resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); done(input.value.trim() || null); };
    $('#modal-cancel').onclick = () => done(null);
  });
}

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(locale, { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const PLATFORM = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
const cleanErr = (err) => String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

// ================= HOST: this computer shares its screen
const hostCard = $('#host-card');
let hostPc = null, hostStream = null, hostSender = null, hostCtl = null;

function renderHost(h) {
  if (!h || !h.running) { hostCard.dataset.state = 'off'; $('#host-toggle').checked = false; }
  else {
    $('#host-toggle').checked = true;
    $('#host-addr').textContent = h.addresses[0] || t('noNetwork');
    $('#host-other').textContent = h.addresses.length > 1 ? t('otherAddresses', { list: h.addresses.slice(1).join(', ') }) : '';
    $('#host-code').textContent = L.formatCode(h.code);
    if (hostCard.dataset.state === 'off') hostCard.dataset.state = h.connected ? 'connected' : 'waiting';
  }
  if (!h) return;
  $('#host-autostart').checked = !!h.autostart;
  const box = $('#paired');
  box.innerHTML = '';
  for (const d of h.trusted || []) {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `<span class="status-dot"></span><span class="nm"><span></span><small></small></span><span></span>
      <button class="icon-btn" title="${t('forget')}"><svg><use href="#i-x"/></svg></button>`;
    row.querySelector('.nm span').textContent = d.name;
    row.querySelector('.nm small').textContent = t('lastSeen', { date: fmtDate(d.lastSeen) });
    row.querySelector('button').onclick = async () => renderHost(await api.host.forget(d.id));
    box.append(row);
  }
  $('#paired-box').hidden = !(h.trusted || []).length;
}

$('#host-toggle').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const r = await api.host.start();
    if (r.error) { e.target.checked = false; return toast(r.error, 'err'); }
    renderHost(r);
  } else {
    await api.host.stop();
    stopHostSession();
    renderHost({ ...(await api.host.state()), running: false });
  }
});
$('#host-autostart').addEventListener('change', async (e) => renderHost(await api.host.autostart(e.target.checked)));
$('#host-regen').onclick = async () => renderHost(await api.host.regen());
$('#host-kick').onclick = () => api.host.kick();
api.host.onInfo(renderHost);

api.host.onPeer(async (p) => {
  if (p.state === 'connected') {
    hostCard.dataset.state = 'connected';
    $('#host-status').textContent = t('connectedTo', p);
    try { await startHostSession(); } catch (err) {
      toast(t('captureFailed', { msg: err.message }), 'err');
      api.host.signal({ status: 'captureFailed', msg: err.message });
      setTimeout(() => api.host.kick(), 500);
    }
  } else {
    stopHostSession();
    if (hostCard.dataset.state !== 'off') hostCard.dataset.state = 'waiting';
    $('#host-status').textContent = t('waiting');
  }
});

api.host.onSignal(async (d) => {
  if (!hostPc) return;
  try {
    if (d.sdp) await hostPc.setRemoteDescription({ type: d.sdp.type, sdp: L.tuneSdp(d.sdp.sdp) });
    else if (d.candidate) await hostPc.addIceCandidate(d.candidate);
  } catch (err) { console.warn('signal', err); }
});

async function captureScreen() {
  const video = { frameRate: { ideal: hostFps, max: hostFps } };
  let s;
  // System audio comes along on Windows and macOS; Linux (or a refused permission) falls back to picture only.
  const withAudio = navigator.mediaDevices.getDisplayMedia({ video, audio: info.platform !== 'linux' });
  // a stuck audio capture must not hold up the picture
  try { s = await Promise.race([withAudio, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]); } catch {
    withAudio.then((x) => x.getTracks().forEach((tr) => tr.stop()), () => {});
    s = await navigator.mediaDevices.getDisplayMedia({ video, audio: false });
  }
  s.getVideoTracks()[0].contentHint = 'detail'; // keep text sharp
  return s;
}

function encodingFor(track) {
  const w = track.getSettings().width || 0;
  return { maxBitrate: 25_000_000, maxFramerate: hostFps, scaleResolutionDownBy: hostMaxWidth && w > hostMaxWidth ? w / hostMaxWidth : 1 };
}

// H.264 is hardware-encoded on most Windows and Mac machines, which cuts encode time a lot.
// If it turns out to be the software encoder, VP8 is faster, so we switch (see checkEncoder).
function preferCodecs(transceiver, h264 = true) {
  const caps = RTCRtpSender.getCapabilities('video');
  if (!caps || !transceiver.setCodecPreferences) return;
  const rank = (c) => (h264 && c.mimeType === 'video/H264' && /packetization-mode=1/.test(c.sdpFmtpLine || '') ? 0 : c.mimeType === 'video/VP8' ? 1 : c.mimeType === 'video/H264' ? 2 : 3);
  try { transceiver.setCodecPreferences([...caps.codecs].sort((a, b) => rank(a) - rank(b))); } catch { /* keep browser default */ }
}

async function startHostSession() {
  stopHostSession();
  hostMaxWidth = 2560;
  hostFps = 60;
  hostStream = await captureScreen();
  const track = hostStream.getVideoTracks()[0];
  const pc = (hostPc = new RTCPeerConnection());
  const tr = pc.addTransceiver(track, { direction: 'sendonly', streams: [hostStream], sendEncodings: [encodingFor(track)] });
  hostSender = tr.sender;
  const audio = hostStream.getAudioTracks()[0];
  if (audio) pc.addTransceiver(audio, { direction: 'sendonly', streams: [hostStream] });
  preferCodecs(tr);
  try {
    const p = hostSender.getParameters();
    p.degradationPreference = 'balanced'; // under load drop a little of both instead of stalling frames
    await hostSender.setParameters(p);
  } catch { /* parameters are a nice-to-have */ }

  hostCtl = pc.createDataChannel('ctl');
  const mv = pc.createDataChannel('mv', { ordered: false, maxRetransmits: 0 }); // mouse moves: a late one is useless
  const files = pc.createDataChannel('files');
  files.binaryType = 'arraybuffer';
  mv.onmessage = (e) => api.input(JSON.parse(e.data));

  const sendDisplays = async () => hostCtl.readyState === 'open' && hostCtl.send(JSON.stringify({ t: 'displays', ...(await api.host.displays()) }));
  hostCtl.onopen = sendDisplays;
  pc.onconnectionstatechange = () => api.host.clipWatch(pc.connectionState === 'connected');
  hostCtl.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'pause' || m.t === 'resume') { hostStream.getTracks().forEach((x) => { x.enabled = m.t === 'resume'; }); return; }
    if (m.t === 'quality') {
      hostMaxWidth = Math.max(0, Number(m.maxWidth) || 0);
      hostFps = Math.min(300, Math.max(15, Number(m.fps) || 60));
      // Capture can't go past the monitor's refresh rate; asking for more is harmless.
      try { await hostSender.track.applyConstraints({ frameRate: { ideal: hostFps, max: hostFps } }); } catch { /* keep current rate */ }
      try { const p = hostSender.getParameters(); Object.assign(p.encodings[0], encodingFor(hostSender.track)); await hostSender.setParameters(p); } catch { /* ignore */ }
      return;
    }
    if (m.t !== 'display') return api.input(m);
    await api.host.setDisplay(m.index);
    const s = await captureScreen();
    const nt = s.getVideoTracks()[0];
    await hostSender.replaceTrack(nt);
    try { const p = hostSender.getParameters(); Object.assign(p.encodings[0], encodingFor(nt)); await hostSender.setParameters(p); } catch { /* ignore */ }
    s.getAudioTracks().forEach((x) => x.stop());
    hostStream.getVideoTracks().forEach((x) => { x.stop(); hostStream.removeTrack(x); });
    hostStream.addTrack(nt);
    sendDisplays();
  };

  // Remote file-system calls: same method names as the local api.fs
  files.onmessage = async (e) => {
    const { header: h, payload } = L.decode(e.data);
    let reply;
    try {
      if (!api.fsMethods.includes(h.m)) throw new Error(t('unknownOp'));
      const args = Array.isArray(h.a) ? h.a : [];
      if (h.m === 'write') args.push(payload || new Uint8Array(0));
      const r = await api.fs[h.m](...args);
      reply = h.m === 'read' ? L.encode({ id: h.id }, r) : L.encode({ id: h.id, r });
    } catch (err) {
      reply = L.encode({ id: h.id, e: cleanErr(err) });
    }
    if (files.readyState === 'open') files.send(reply);
  };

  pc.onicecandidate = (e) => e.candidate && api.host.signal({ candidate: e.candidate.toJSON() });
  await pc.setLocalDescription(await pc.createOffer());
  api.host.signal({ sdp: pc.localDescription.toJSON() });
  setTimeout(() => checkEncoder(pc, tr), 4000);
}

async function checkEncoder(pc, tr) {
  if (pc !== hostPc) return;
  let impl = '';
  (await pc.getStats()).forEach((r) => { if (r.type === 'outbound-rtp' && r.kind === 'video') impl = r.encoderImplementation || ''; });
  if (!/OpenH264/i.test(impl)) return; // hardware H.264 (or already VP8): keep it
  preferCodecs(tr, false);
  await pc.setLocalDescription(await pc.createOffer());
  api.host.signal({ sdp: pc.localDescription.toJSON() });
}

function stopHostSession() {
  if (hostPc) hostPc.close();
  if (hostStream) hostStream.getTracks().forEach((x) => x.stop());
  hostPc = hostStream = hostSender = hostCtl = null;
}

// ================= VIEWER: any number of open sessions, one shown at a time
const sessionView = $('#session');
const sessions = new Map();
let activeId = null;
let sessionSeq = 0;
const deviceId = store.get('deviceId', null) || (() => { const id = crypto.randomUUID(); store.set('deviceId', id); return id; })();

// saved computers: { addr, name, platform, token, fav, label }; favourites first
const devices = {
  all: () => { const l = store.get('devices', []); return [...l.filter((d) => d.fav), ...l.filter((d) => !d.fav)]; },
  save(d) { store.set('devices', [{ ...this.find(d.addr), ...d }, ...this.all().filter((x) => x.addr !== d.addr)]); changed(); },
  find: (addr) => store.get('devices', []).find((x) => x.addr === addr),
  remove(addr) { store.set('devices', this.all().filter((x) => x.addr !== addr)); changed(); },
};

class Session {
  constructor(addr, name) {
    this.id = ++sessionSeq;
    this.addr = addr;
    this.name = name || addr;
    this.platform = '';
    this.state = 'connecting'; // connecting | live | reconnecting
    this.stats = '';
    this.rtt = null;
    this.rpcSeq = 0;
    this.rpcWait = new Map();
    this.closed = false;
    this.retries = 0;
    this.video = Object.assign(document.createElement('video'), { autoplay: true, playsInline: true, muted: false, tabIndex: 0, className: 'remote' });
    $('#stage').prepend(this.video);
    attachInput(this);
    this.fs = remoteFsFor(this);
    sessions.set(this.id, this);
  }

  // creds: { code } for a first connection, { token } for a saved computer
  connect(creds) {
    return new Promise((resolve, reject) => {
      const target = /^[^:]+:\d+$/.test(this.addr) ? this.addr : `${this.addr}:${info.port}`;
      let ws, opened = false, settled = false, welcomed = false;
      const fail = (msg) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error(msg)); } };
      const timer = setTimeout(() => { fail(t('noReply')); ws && ws.close(); }, creds.token ? 15000 : 100000);
      try { ws = this.ws = new WebSocket(`ws://${target}`); } catch { return fail(t('invalidAddr')); }
      ws.onopen = () => { opened = true; ws.send(JSON.stringify({ t: 'hello', ...creds, name: info.hostname, deviceId })); };
      ws.onerror = () => { if (!opened) fail(t('cannotReach', { addr: this.addr })); };
      ws.onclose = () => { fail(t('ended')); if (welcomed && this.ws === ws) this.dropped(); };
      ws.onmessage = async (e) => {
        const m = JSON.parse(e.data);
        if (m.t === 'error') { this.errorKey = m.key; return fail(t(m.key)); }
        if (m.t === 'welcome') {
          settled = welcomed = true;
          clearTimeout(timer);
          this.name = (devices.find(this.addr) || {}).label || m.name;
          this.platform = m.platform;
          this.retries = 0;
          devices.save({ addr: this.addr, name: m.name, platform: m.platform, ...(m.token ? { token: m.token } : {}) });
          this.startPeer();
          resolve(this);
          return;
        }
        if (m.t === 'signal' && this.pc) {
          const d = m.data;
          try {
            if (d.sdp) {
              await this.pc.setRemoteDescription(d.sdp);
              await this.pc.setLocalDescription(await this.pc.createAnswer());
              ws.send(JSON.stringify({ t: 'signal', data: { sdp: this.pc.localDescription.toJSON() } }));
            } else if (d.candidate) await this.pc.addIceCandidate(d.candidate);
            else if (d.status) { this.why = t(d.status, { msg: d.msg || '' }); showWhy(); }
          } catch (err) { console.warn('signal', err); }
        }
      };
    });
  }

  startPeer() {
    if (this.pc) this.pc.close();
    const pc = (this.pc = new RTCPeerConnection());
    this.why = '';
    // tell the user why the picture is missing instead of spinning forever
    pc.oniceconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.iceConnectionState === 'failed') this.why = t('iceFailed');
      showWhy();
    };
    clearTimeout(this.whyTimer);
    this.whyTimer = setTimeout(() => {
      if (pc !== this.pc || this.state === 'live' || this.why) return;
      this.why = pc.remoteDescription ? t('noVideo', { ice: pc.iceConnectionState }) : t('noOffer');
      showWhy();
    }, 12000);
    pc.ontrack = (e) => {
      // Play frames as soon as they arrive instead of buffering for smoothness.
      try { e.receiver.jitterBufferTarget = 0; } catch { /* older engines */ }
      try { e.receiver.playoutDelayHint = 0; } catch { /* older engines */ }
      this.video.srcObject = e.streams[0] || new MediaStream([e.track]);
      this.video.onloadedmetadata = () => { this.state = 'live'; changed(); };
    };
    pc.ondatachannel = (e) => {
      const ch = e.channel;
      if (ch.label === 'ctl') {
        this.ctl = ch;
        ch.onopen = () => {
          this.sendCtl({ t: this.id === activeId ? 'resume' : 'pause' });
          this.sendCtl({ t: 'quality', maxWidth: this.quality(), fps: this.fps() });
        };
        ch.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.t === 'displays') { this.displays = m; if (this.id === activeId) renderDisplays(); }
          if (m.t === 'clip' && typeof m.text === 'string') api.clip.write(m.text); // copied on the remote computer
        };
      } else if (ch.label === 'mv') {
        this.mv = ch;
      } else if (ch.label === 'files') {
        this.files = ch;
        ch.binaryType = 'arraybuffer';
        ch.onmessage = (ev) => this.onRpcReply(ev);
        ch.onclose = () => this.failRpc(t('lost'));
      }
    };
    pc.onicecandidate = (e) => e.candidate && this.ws && this.ws.readyState === 1 && this.ws.send(JSON.stringify({ t: 'signal', data: { candidate: e.candidate.toJSON() } }));
    pc.onconnectionstatechange = () => { if (pc === this.pc && pc.connectionState === 'failed') this.dropped(); };
  }

  // Connection lost: saved computers reconnect by themselves, others close.
  dropped() {
    if (this.closed || this.state === 'reconnecting') return;
    const dev = devices.find(this.addr);
    if (!dev || !dev.token) { toast(`${this.name}: ${t('ended')}`); return this.close(); }
    this.state = 'reconnecting';
    changed();
    this.reconnect(dev.token);
  }

  async reconnect(token) {
    while (!this.closed) {
      await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** this.retries++)));
      if (this.closed) return;
      if (this.ws) { this.ws.onclose = null; this.ws.close(); }
      try { await this.connect({ token }); return; } catch {
        if (this.errorKey === 'tokenInvalid') { toast(`${this.name}: ${t('tokenInvalid')}`, 'err'); devices.save({ addr: this.addr, token: null }); return this.close(); }
      }
    }
  }

  quality() { const d = devices.find(this.addr); return d && d.quality != null ? d.quality : 2560; }
  fps() { const d = devices.find(this.addr); return (d && d.fps) || 60; }

  sendCtl(m) { if (this.ctl && this.ctl.readyState === 'open') this.ctl.send(JSON.stringify(m)); }
  sendMove(m) { const ch = this.mv && this.mv.readyState === 'open' ? this.mv : null; if (ch) ch.send(JSON.stringify(m)); else this.sendCtl(m); }

  rpc(m, a = [], payload = null) {
    return new Promise((res, rej) => {
      if (!this.files || this.files.readyState !== 'open') return rej(new Error(t('filesNotReady')));
      const id = ++this.rpcSeq;
      this.rpcWait.set(id, { res, rej, m });
      this.files.send(L.encode({ id, m, a }, payload));
    });
  }
  onRpcReply(e) {
    const { header: h, payload } = L.decode(e.data);
    const p = this.rpcWait.get(h.id);
    if (!p) return;
    this.rpcWait.delete(h.id);
    if (h.e) p.rej(new Error(h.e));
    else p.res(p.m === 'read' ? payload || new Uint8Array(0) : h.r);
  }
  failRpc(msg) { for (const p of this.rpcWait.values()) p.rej(new Error(msg)); this.rpcWait.clear(); }

  async updateStats() {
    if (!this.pc) return;
    let rtt = null, fps = null;
    (await this.pc.getStats()).forEach((r) => {
      if (r.type === 'candidate-pair' && r.nominated && r.currentRoundTripTime != null) rtt = Math.round(r.currentRoundTripTime * 1000);
      if (r.type === 'inbound-rtp' && r.kind === 'video' && r.framesPerSecond != null) fps = Math.round(r.framesPerSecond);
    });
    this.rtt = rtt;
    const parts = [];
    if (rtt != null) parts.push(`${rtt} ms`);
    if (fps != null && this.id === activeId) parts.push(`${fps} fps`);
    if (this.id === activeId && this.video.videoWidth) parts.push(`${this.video.videoWidth}×${this.video.videoHeight}`);
    this.stats = parts.join(' · ');
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
    if (this.pc) this.pc.close();
    this.failRpc(t('ended'));
    this.video.srcObject = null;
    this.video.remove();
    sessions.delete(this.id);
    if (activeId === this.id) activate([...sessions.keys()].pop() ?? null);
    else changed();
  }
}

// Open (or show) a session. Returns the session or throws with a user-facing message.
async function openSession(addr, creds, { show = true } = {}) {
  const existing = [...sessions.values()].find((s) => s.addr === addr);
  if (existing) { if (show) activate(existing.id); return existing; }
  const dev = devices.find(addr);
  const s = new Session(addr, dev && dev.name);
  changed();
  try {
    await s.connect(creds);
  } catch (err) {
    if (s.errorKey === 'tokenInvalid') devices.save({ addr, token: null });
    s.close();
    throw err;
  }
  if (show) activate(s.id);
  else changed();
  return s;
}

function activate(id) {
  const s = id != null ? sessions.get(id) : null;
  activeId = s ? s.id : null;
  for (const x of sessions.values()) {
    x.video.classList.toggle('active', x === s);
    x.video.muted = x !== s;
    x.sendCtl({ t: x === s ? 'resume' : 'pause' }); // hidden sessions stop sending video, but stay connected
  }
  if (s) {
    document.body.dataset.view = 'session';
    if (sessionView.classList.contains('files-open')) setupFiles();
    renderDisplays();
    $('#r-quality').value = String(s.quality());
    $('#r-fps').value = String(s.fps());
    showWhy();
    showDock();
    s.video.focus();
  } else {
    document.body.dataset.view = 'home';
    sessionView.classList.remove('files-open');
  }
  changed();
}
api.sessions.onActivate((id) => {
  if (typeof id === 'string' && id.startsWith('dev:')) { const d = devices.find(id.slice(4)); return d && connectSaved(d); }
  activate(id);
});

function renderDisplays() {
  const s = sessions.get(activeId);
  const sel = $('#r-display');
  sel.innerHTML = '';
  const d = s && s.displays;
  if (!d) { sel.style.display = 'none'; return; }
  for (const x of d.list) sel.add(new Option(x.label, x.index, false, x.index === d.current));
  sel.style.display = d.list.length > 1 ? '' : 'none';
}

// Anything about sessions changed: redraw tabs, saved-computer list and the widget.
function changed() {
  const cur = sessions.get(activeId);
  sessionView.classList.toggle('live', !!cur && cur.state === 'live');
  const tabs = $('#tabs');
  tabs.innerHTML = '';
  for (const s of sessions.values()) {
    const b = document.createElement('button');
    b.className = 'tab' + (s.id === activeId ? ' active' : '') + (s.state !== 'live' ? ' busy' : '');
    b.innerHTML = '<span class="status-dot"></span><span><b></b><i></i></span>';
    b.querySelector('b').textContent = s.name;
    b.querySelector('i').textContent = s.state === 'reconnecting' ? t('reconnecting') : s.state === 'connecting' ? t('connecting') : (s.stats || PLATFORM[s.platform] || '');
    b.onclick = () => activate(s.id);
    tabs.append(b);
  }
  renderDevices();
  // widget: open sessions first, then saved computers as one-click shortcuts
  const open = [...sessions.values()];
  api.sessions.update([
    ...open.map((s) => ({ id: s.id, name: s.name, sub: s.state === 'live' ? PLATFORM[s.platform] || '' : t(s.state === 'reconnecting' ? 'reconnecting' : 'connecting'), state: s.state, active: s.id === activeId, rtt: s.rtt })),
    ...devices.all().filter((d) => !open.some((s) => s.addr === d.addr)).map((d) => ({ id: 'dev:' + d.addr, name: devName(d), sub: d.token ? t('connect') : t('needsCode'), state: 'saved' })),
  ]);
}

setInterval(async () => {
  await Promise.all([...sessions.values()].map((s) => s.updateStats().catch(() => {})));
  if (sessions.size) changed();
}, 1500);

$('#b-home').onclick = () => activate(null);
$('#b-leave').onclick = () => { const s = sessions.get(activeId); if (s) s.close(); };
$('#b-full').onclick = () => api.toggleFullscreen();
$('#b-widget').onclick = async () => {
  info.widget = await api.widget.set(!info.widget);
  $('#b-widget').classList.toggle('active', info.widget);
};
$('#r-quality').onchange = $('#r-fps').onchange = () => {
  const s = sessions.get(activeId);
  if (!s) return;
  devices.save({ addr: s.addr, quality: Number($('#r-quality').value), fps: Number($('#r-fps').value) });
  s.sendCtl({ t: 'quality', maxWidth: s.quality(), fps: s.fps() });
};
$('#r-display').onchange = (e) => { const s = sessions.get(activeId); if (s) s.sendCtl({ t: 'display', index: Number(e.target.value) }); };

// ---- connect form
function setMsg(m) { $('#c-msg').textContent = m || ''; }
function busy(on) {
  const b = $('#c-go');
  b.disabled = on;
  b.firstElementChild.textContent = on ? t('waitingApproval') : t('connect');
}
$('#c-code').addEventListener('input', (e) => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 6);
  e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
});
$('#connect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const addr = $('#c-addr').value.trim(), code = $('#c-code').value.replace(/\D/g, '');
  if (!addr || code.length !== 6) return setMsg(t('enterAddrCode'));
  setMsg('');
  busy(true);
  try { await openSession(addr, { code }); $('#c-code').value = ''; } catch (err) { setMsg(err.message); }
  busy(false);
});

// ---- saved computers
async function connectSaved(dev, show = true) {
  if (!dev.token) { $('#c-addr').value = dev.addr; $('#c-code').focus(); return; }
  try { await openSession(dev.addr, { token: dev.token }, { show }); } catch (err) {
    if (show) { toast(`${dev.name || dev.addr}: ${err.message}`, 'err'); if (!devices.find(dev.addr)?.token) { $('#c-addr').value = dev.addr; $('#c-code').focus(); } }
  }
}

const devName = (d) => d.label || d.name || d.addr;
function renameDevice(d, label) {
  devices.save({ addr: d.addr, label: label || null });
  for (const s of sessions.values()) if (s.addr === d.addr) s.name = label || d.name || d.addr;
  changed();
}

function renderDevices() {
  const list = devices.all();
  $('#devices-box').hidden = !list.length;
  const box = $('#devices');
  box.innerHTML = '';
  for (const d of list) {
    const s = [...sessions.values()].find((x) => x.addr === d.addr);
    const row = document.createElement('div');
    row.className = 'item dev' + (s ? (s.state === 'live' ? ' on' : ' busy') : '');
    row.innerHTML = `<span class="status-dot"></span><span class="nm"><span></span><small></small></span>
      <button class="icon-btn star${d.fav ? ' fav' : ''}" title="${t('favorite')}"><svg><use href="#i-star"/></svg></button>
      <button class="icon-btn edit" title="${t('rename')}"><svg><use href="#i-edit"/></svg></button>
      <button class="btn small"></button><button class="icon-btn forget" title="${t('forget')}"><svg><use href="#i-x"/></svg></button>`;
    row.querySelector('.nm span').textContent = devName(d);
    row.querySelector('.star').onclick = () => devices.save({ addr: d.addr, fav: !d.fav });
    row.querySelector('.edit').onclick = () => {
      const nm = row.querySelector('.nm span');
      const inp = Object.assign(document.createElement('input'), { value: devName(d), maxLength: 40 });
      nm.replaceWith(inp); inp.focus(); inp.select();
      let done = false;
      const finish = (save) => { if (done) return; done = true; if (save) renameDevice(d, inp.value.trim()); else renderDevices(); };
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
      inp.onblur = () => finish(true);
    };
    row.querySelector('.nm small').textContent = `${d.addr}${d.platform ? ' · ' + (PLATFORM[d.platform] || d.platform) : ''}`;
    const go = row.querySelector('.btn');
    go.textContent = s ? t('switchTo') : t('connect');
    go.onclick = () => (s ? activate(s.id) : connectSaved(d));
    row.querySelector('.forget').onclick = () => devices.remove(d.addr);
    box.append(row);
  }
}
$('#autoconnect').addEventListener('change', (e) => store.set('autoconnect', e.target.checked));

// ---- dock auto-hide
let dockTimer = null;
function showDock() {
  sessionView.classList.remove('dock-hidden');
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => {
    if (!sessionView.classList.contains('files-open') && !$('#dock').matches(':hover')) sessionView.classList.add('dock-hidden');
  }, 2500);
}
sessionView.addEventListener('mousemove', (e) => { if (e.clientY < 90) showDock(); });

// ---- input capture (per session video)
function norm(e, video) {
  const r = video.getBoundingClientRect();
  const c = L.contentRect(video.videoWidth, video.videoHeight, r.width, r.height);
  return { x: (e.clientX - r.left - c.x) / c.w, y: (e.clientY - r.top - c.y) / c.h };
}
const held = new Map(); // button -> session
function attachInput(s) {
  const v = s.video;
  v.addEventListener('mousemove', (e) => s.sendMove({ t: 'move', ...norm(e, v) }));
  v.addEventListener('mousedown', (e) => {
    e.preventDefault();
    v.focus();
    held.set(e.button, s);
    s.sendCtl({ t: 'button', down: true, button: e.button, ...norm(e, v) });
  });
  v.addEventListener('wheel', (e) => { e.preventDefault(); s.sendCtl({ t: 'wheel', dx: e.deltaX, dy: e.deltaY }); }, { passive: false });
  v.addEventListener('contextmenu', (e) => e.preventDefault());
}
window.addEventListener('mouseup', (e) => {
  const s = held.get(e.button);
  if (!s) return;
  held.delete(e.button);
  s.sendCtl({ t: 'button', down: false, button: e.button, ...norm(e, s.video) });
});

const capturing = () => (document.body.dataset.view === 'session' && !sessionView.classList.contains('files-open') && $('#modal').hidden ? sessions.get(activeId) : null);
let metaAlone = false;
function keyEvent(e) {
  return { code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, altGraph: e.getModifierState('AltGraph') };
}
window.addEventListener('keydown', (e) => {
  const s = capturing();
  if (!s) return;
  e.preventDefault();
  metaAlone = /^(Meta|OS)/.test(e.code);
  const ev = keyEvent(e);
  if (e.code === 'KeyV' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.repeat) {
    const c = L.classifyKey(ev);
    pasting = pasteTo(s).then((handled) => { if (!handled && c) s.sendCtl({ t: 'key', key: c.key, down: true, mods: L.modifiers(ev) }); return handled; });
    return;
  }
  const c = L.classifyKey(ev);
  if (!c) return;
  if (c.type === 'text') s.sendCtl({ t: 'text', text: c.text });
  else s.sendCtl({ t: 'key', key: c.key, down: true, mods: L.modifiers(ev) });
});
window.addEventListener('keyup', (e) => {
  const s = capturing();
  if (!s) return;
  e.preventDefault();
  if (/^(Meta|OS)/.test(e.code) && metaAlone) return s.sendCtl({ t: 'tap', key: 'command' });
  const ev = keyEvent(e);
  const c = L.classifyKey(ev);
  if (!c || c.type !== 'key') return;
  const up = () => s.sendCtl({ t: 'key', key: c.key, down: false, mods: L.modifiers(ev) });
  if (e.code === 'KeyV' && pasting) pasting.then((handled) => { if (!handled) up(); });
  else up();
});

// Local files on the clipboard are copied into the remote folder; text is put on the remote clipboard so its own Ctrl+V pastes it.
let pasting = null;
async function pasteTo(s) {
  const clip = await api.clip.read().catch(() => ({}));
  if (clip.files && clip.files.length) {
    const items = [];
    for (const p of clip.files) { try { items.push(await localFs.stat(p)); } catch { /* gone since copying */ } }
    if (items.length) {
      toggleFiles(true);
      if (!panes.r.path) await panes.r.goHome();
      transfer({ fs: localFs, selected: () => items }, panes.r, 'copy', items);
      return true;
    }
  }
  if (clip.text) s.sendCtl({ t: 'clip', text: clip.text });
  return false;
}
api.host.onClip((text) => { if (hostCtl && hostCtl.readyState === 'open') hostCtl.send(JSON.stringify({ t: 'clip', text })); });

function showWhy() { const s = sessions.get(activeId); $('#stage-why').textContent = (s && s.why) || ''; }

// ================= FILES
function remoteFsFor(s) {
  return {
    home: () => s.rpc('home'),
    list: (d) => s.rpc('list', [d]),
    stat: (p) => s.rpc('stat', [p]),
    read: (p, o, n) => s.rpc('read', [p, o, n]),
    writeOpen: (d, n) => s.rpc('writeOpen', [d, n]),
    write: (id, data) => s.rpc('write', [id], data),
    writeClose: (id) => s.rpc('writeClose', [id]),
    writeAbort: (id) => s.rpc('writeAbort', [id]),
    mkdir: (d, n) => s.rpc('mkdir', [d, n]),
    trash: (p) => s.rpc('trash', [p]),
  };
}
const localFs = new Proxy({}, { get: (_t, m) => async (...a) => { try { return await api.fs[m](...a); } catch (err) { throw new Error(cleanErr(err)); } } });

class Pane {
  constructor(el, fsys, title, sub) {
    this.el = el; this.fs = fsys; this.path = null; this.parent = null; this.entries = []; this.sel = new Set(); this.anchor = -1;
    el.append($('#pane-tpl').content.cloneNode(true));
    applyI18n(el);
    $('.pane-title', el).innerHTML = '';
    $('.pane-title', el).append(title, Object.assign(document.createElement('small'), { textContent: sub }));
    this.rows = $('.rows', el);
    this.pathInput = $('.pane-path', el);
    this.pathInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.open(this.pathInput.value.trim()); });
    $('.pane-tools', el).addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'up') { if (this.parent !== null) this.open(this.parent); }
      else if (a === 'home') this.goHome();
      else if (a === 'refresh') this.open(this.path);
      else if (a === 'mkdir') this.mkdir();
      else if (a === 'trash') this.trash();
    });
    this.rows.addEventListener('keydown', (e) => {
      if (e.key === 'Delete') this.trash();
      if (e.key === 'Backspace' && this.parent !== null) this.open(this.parent);
      if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.entries.forEach((x) => this.sel.add(x.path)); this.render(); }
      // Ctrl+C / Ctrl+X in one pane, Ctrl+V in the other
      if ((e.ctrlKey || e.metaKey) && /^[cx]$/i.test(e.key) && this.selected().length) { paneClip = { pane: this, items: this.selected(), mode: /x/i.test(e.key) ? 'move' : 'copy' }; toast(t('copied'), 'ok'); }
      if ((e.ctrlKey || e.metaKey) && /^v$/i.test(e.key) && paneClip && paneClip.pane !== this) { transfer(paneClip.pane, this, paneClip.mode, paneClip.items); if (paneClip.mode === 'move') paneClip = null; }
    });
    // drag & drop: rows between panes, files from the OS onto a pane
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop-target'); });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-target'); });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drop-target');
      const from = e.dataTransfer.getData('application/x-swapper-pane');
      if (from) {
        const src = panes[from];
        if (src !== this) transfer(src, this, e.ctrlKey || e.altKey ? 'move' : 'copy');
      } else dropOsFiles(e.dataTransfer.files, this);
    });
  }

  async goHome() { try { await this.open(await this.fs.home()); } catch (err) { toast(err.message, 'err'); } }

  async open(p) {
    try {
      const r = await this.fs.list(p);
      this.path = r.path; this.parent = r.parent; this.entries = r.entries;
      this.sel.clear(); this.anchor = -1;
      this.render();
    } catch (err) { toast(err.message, 'err'); }
  }

  render() {
    this.pathInput.value = this.path || t('drives');
    this.rows.innerHTML = '';
    if (!this.entries.length) {
      this.rows.innerHTML = `<div class="empty">${t('emptyFolder')}</div>`;
      return;
    }
    const frag = document.createDocumentFragment();
    this.entries.forEach((it, i) => {
      const r = document.createElement('div');
      r.className = 'row' + (it.dir ? ' dir' : '') + (this.sel.has(it.path) ? ' sel' : '');
      r.draggable = true;
      const icon = it.dir ? (this.path === '' ? 'i-drive' : 'i-folder') : 'i-file';
      r.innerHTML = `<span class="ic"><svg><use href="#${icon}"/></svg></span><span class="nm"></span><span class="sz">${it.dir ? '' : L.formatSize(it.size)}</span><span class="dt">${fmtDate(it.mtime)}</span>`;
      r.querySelector('.nm').textContent = it.name;
      r.title = it.name;
      r.onclick = (e) => this.select(i, e);
      r.ondblclick = () => it.dir && this.open(it.path);
      r.ondragstart = (e) => {
        if (!this.sel.has(it.path)) { this.sel = new Set([it.path]); this.render(); }
        e.dataTransfer.setData('application/x-swapper-pane', this === panes.l ? 'l' : 'r');
      };
      frag.append(r);
    });
    this.rows.append(frag);
  }

  select(i, e) {
    const p = this.entries[i].path;
    if (e.shiftKey && this.anchor >= 0) {
      const [a, b] = [Math.min(this.anchor, i), Math.max(this.anchor, i)];
      for (let k = a; k <= b; k++) this.sel.add(this.entries[k].path);
    } else if (e.ctrlKey || e.metaKey) {
      this.sel.has(p) ? this.sel.delete(p) : this.sel.add(p);
      this.anchor = i;
    } else {
      this.sel = new Set([p]);
      this.anchor = i;
    }
    this.render();
  }

  selected() { return this.entries.filter((x) => this.sel.has(x.path)); }

  async mkdir() {
    if (!this.path) return toast(t('openFolderFirst'));
    const name = await ask(t('newFolder'));
    if (!name) return;
    try { await this.fs.mkdir(this.path, name); this.open(this.path); } catch (err) { toast(err.message, 'err'); }
  }

  async trash() {
    const items = this.selected();
    if (!items.length) return;
    if (!confirm(t('confirmTrash', { what: items.length === 1 ? items[0].name : t('nItems', { n: items.length }) }))) return;
    for (const it of items) { try { await this.fs.trash(it.path); } catch (err) { toast(`${it.name}: ${err.message}`, 'err'); } }
    this.open(this.path);
  }
}

// The file manager always shows this computer (left) and the session currently shown (right).
const panes = {};
let filesFor = null;
function setupFiles() {
  const s = sessions.get(activeId);
  if (!s || filesFor === s.id) return;
  filesFor = s.id;
  for (const k of ['l', 'r']) $('#pane-' + k).innerHTML = '';
  panes.l = new Pane($('#pane-l'), localFs, t('localPane'), ` · ${info.hostname}`);
  panes.r = new Pane($('#pane-r'), s.fs, t('remotePane'), ` · ${s.name}`);
  panes.l.goHome();
  panes.r.goHome();
}

function toggleFiles(force) {
  const open = force ?? !sessionView.classList.contains('files-open');
  if (open) setupFiles();
  sessionView.classList.toggle('files-open', open);
  $('#b-files').classList.toggle('active', open);
  showDock();
}
$('#b-files').onclick = () => toggleFiles();
$('#files-close').onclick = () => toggleFiles(false);
$('#files').addEventListener('mousedown', (e) => { if (e.target.id === 'files') toggleFiles(false); });

document.querySelector('.files-actions').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const [src, dst] = b.dataset.dir === 'lr' ? [panes.l, panes.r] : [panes.r, panes.l];
  transfer(src, dst, b.dataset.xfer);
});

let paneClip = null;

// ---- transfer queue (one at a time keeps the channel simple and fast enough)
let queue = Promise.resolve();
function transfer(srcPane, dstPane, mode, items = srcPane.selected()) {
  if (!items.length) return toast(t('selectItems'));
  if (!dstPane.path) return toast(t('openTarget'));
  const dstDir = dstPane.path;
  for (const it of items) {
    const row = transferRow(it.name, mode, it.size);
    queue = queue.then(async () => {
      let bytes = 0;
      row.classList.add('active');
      try {
        await copyEntry(srcPane.fs, it, dstPane.fs, dstDir, (n) => {
          bytes += n;
          row.update(bytes);
        });
        if (mode === 'move') await srcPane.fs.trash(it.path);
        row.finish();
      } catch (err) {
        row.fail(err.message);
      }
      if (dstPane.path === dstDir) dstPane.open(dstDir);
      if (mode === 'move') srcPane.open(srcPane.path);
    });
  }
}

async function copyEntry(src, entry, dst, dstDir, onBytes) {
  if (entry.dir) {
    const made = await dst.mkdir(dstDir, entry.name);
    const r = await src.list(entry.path);
    for (const child of r.entries) await copyEntry(src, child, dst, made, onBytes);
    return;
  }
  const h = await dst.writeOpen(dstDir, entry.name);
  try {
    for (let off = 0; off < entry.size; off += CHUNK) {
      const buf = await src.read(entry.path, off, CHUNK);
      if (!buf.length) break;
      await dst.write(h.id, buf);
      onBytes(buf.length);
    }
    await dst.writeClose(h.id);
  } catch (err) {
    await dst.writeAbort(h.id).catch(() => {});
    throw err;
  }
}

function transferRow(name, mode, size) {
  const row = document.createElement('div');
  row.className = 'xfer';
  row.innerHTML = '<div><div class="nm"></div><div class="bar"><i></i></div></div><div class="meta"></div>';
  row.querySelector('.nm').textContent = (mode === 'move' ? t('movePrefix') : t('copyPrefix')) + name;
  row.querySelector('.meta').textContent = t('queued');
  const meta = row.querySelector('.meta'), bar = row.querySelector('.bar i');
  const started = Date.now();
  row.update = (b) => {
    if (size) bar.style.width = Math.min(100, (b / size) * 100) + '%';
    const speed = b / Math.max(0.2, (Date.now() - started) / 1000);
    meta.textContent = `${L.formatSize(b)} · ${L.formatSize(speed)}/s`;
  };
  row.finish = () => { row.classList.add('done'); meta.textContent = t('done'); setTimeout(() => row.remove(), 6000); };
  row.fail = (msg) => { row.classList.add('err'); meta.textContent = t('error'); row.title = msg; toast(`${name}: ${msg}`, 'err'); };
  $('#transfers').prepend(row);
  return row;
}

async function dropOsFiles(fileList, pane) {
  const items = [];
  for (const f of fileList) {
    const p = api.pathForFile(f);
    if (p) { try { items.push(await localFs.stat(p)); } catch (err) { toast(err.message, 'err'); } }
  }
  if (!items.length) return;
  if (pane === panes.l) return toast(t('dropRight'));
  transfer({ fs: localFs, selected: () => items }, pane, 'copy', items);
}

// files dropped straight onto the remote screen go to the remote pane's folder (home by default)
sessionView.addEventListener('dragover', (e) => {
  if (sessionView.classList.contains('files-open') || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  sessionView.classList.add('dropping');
});
sessionView.addEventListener('dragleave', (e) => { if (!e.relatedTarget) sessionView.classList.remove('dropping'); });
sessionView.addEventListener('drop', async (e) => {
  if (sessionView.classList.contains('files-open')) return;
  e.preventDefault();
  sessionView.classList.remove('dropping');
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  toggleFiles(true);
  if (!panes.r.path) await panes.r.goHome();
  dropOsFiles(files, panes.r);
});

// ================= computers on the local network
async function scanLan() {
  const btn = $('#lan-refresh');
  btn.classList.add('spin');
  let found = [];
  try { found = await api.discover(); } catch { /* no network */ }
  btn.classList.remove('spin');
  const box = $('#lan');
  box.innerHTML = '';
  if (!found.length) { box.append(Object.assign(document.createElement('div'), { className: 'empty', textContent: t('noneFound') })); return; }
  for (const f of found) {
    const saved = devices.find(f.addr);
    const s = [...sessions.values()].find((x) => x.addr === f.addr);
    const row = document.createElement('div');
    row.className = 'item dev' + (s && s.state === 'live' ? ' on' : '');
    row.innerHTML = `<span class="status-dot"></span><span class="nm"><span></span><small></small></span>
      <button class="icon-btn star${saved && saved.fav ? ' fav' : ''}" title="${t('favorite')}"><svg><use href="#i-star"/></svg></button><span></span>
      <button class="btn small"></button><span></span>`;
    row.querySelector('.nm span').textContent = saved ? devName(saved) : f.name;
    row.querySelector('.nm small').textContent = `${f.addr} · ${PLATFORM[f.platform] || f.platform}`;
    row.querySelector('.star').onclick = () => { const d = devices.find(f.addr); devices.save({ ...f, fav: !(d && d.fav) }); scanLan(); };
    const go = row.querySelector('.btn');
    go.textContent = s ? t('switchTo') : t('connect');
    go.onclick = () => (s ? activate(s.id) : saved && saved.token ? connectSaved(saved) : ($('#c-addr').value = f.addr, $('#c-code').focus()));
    box.append(row);
  }
}
$('#lan-refresh').onclick = scanLan;

// ================= updates
// Button shows the version; click checks, and when a newer one exists it installs it.
let updateState = null, updating = false;
function renderUpdate(st) {
  updateState = st;
  const b = $('#b-update');
  b.classList.toggle('available', !!st.update);
  b.textContent = st.update ? t('updateTo', { v: st.update.version }) : `v${st.current}`;
  b.title = st.update ? '' : t('checkUpdates');
}
api.update.onState(renderUpdate);
api.update.onProgress((p) => { $('#b-update').textContent = `${t('updating')} ${Math.round(p * 100)} %`; });
$('#b-update').onclick = async () => {
  if (updating) return;
  updating = true;
  try {
    if (!updateState || !updateState.update) {
      const st = await api.update.check();
      if (!st.update) toast(t('upToDate'), 'ok');
    } else await api.update.install();
  } catch (err) { toast(`${t('updateFailed')}: ${err.message.replace(/^.*Error: /, '')}`, 'err'); if (updateState) renderUpdate(updateState); }
  updating = false;
};

// ================= misc + start-up
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (b) { navigator.clipboard.writeText($('#' + b.dataset.copy).textContent); toast(t('copied'), 'ok'); }
});

(async () => {
  info = await api.info();
  setTimeout(scanLan, 1500);
  renderUpdate({ current: info.version, update: null });
  locale = info.lang;
  t = SwapperI18n.make(info.lang);
  document.documentElement.lang = info.lang;
  applyI18n();
  $('#my-name').textContent = `${info.hostname} · ${PLATFORM[info.platform] || info.platform}`;
  $('#b-widget').classList.toggle('active', !!info.widget);
  renderHost(await api.host.state());
  const auto = store.get('autoconnect', true);
  $('#autoconnect').checked = auto;
  changed();
  if (auto) for (const d of devices.all()) if (d.token) connectSaved(d, false);
})();
