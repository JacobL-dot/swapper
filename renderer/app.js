/* global SwapperLib */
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
let info = { hostname: '', platform: '', port: 47800 };

// ================= small UI helpers
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3500);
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

// ================= HOST: this computer shares its screen
const hostCard = $('#host-card');
let hostPc = null, hostStream = null, hostSender = null, hostCtl = null;

function renderHost(h) {
  if (!h) { hostCard.dataset.state = 'off'; return; }
  $('#host-addr').textContent = h.addresses[0] || t('noNetwork');
  $('#host-other').textContent = h.addresses.length > 1 ? t('otherAddresses', { list: h.addresses.slice(1).join(', ') }) : '';
  $('#host-code').textContent = L.formatCode(h.code);
  if (hostCard.dataset.state === 'off') hostCard.dataset.state = h.connected ? 'connected' : 'waiting';
}

$('#host-toggle').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const r = await api.host.start();
    if (r.error) { e.target.checked = false; return toast(r.error, 'err'); }
    renderHost(r);
  } else {
    await api.host.stop();
    stopHostSession();
    renderHost(null);
  }
});
$('#host-regen').onclick = async () => renderHost(await api.host.regen());
$('#host-kick').onclick = () => api.host.kick();
api.host.onInfo(renderHost);

api.host.onPeer(async (p) => {
  if (p.state === 'connected') {
    hostCard.dataset.state = 'connected';
    $('#host-status').textContent = t('connectedTo', p);
    try { await startHostSession(); } catch (err) { toast(t('captureFailed', { msg: err.message }), 'err'); api.host.kick(); }
  } else {
    stopHostSession();
    if (hostCard.dataset.state !== 'off') hostCard.dataset.state = 'waiting';
    $('#host-status').textContent = t('waiting');
  }
});

api.host.onSignal(async (d) => {
  if (!hostPc) return;
  try {
    if (d.sdp) await hostPc.setRemoteDescription(d.sdp);
    else if (d.candidate) await hostPc.addIceCandidate(d.candidate);
  } catch (err) { console.warn('signal', err); }
});

async function captureScreen() {
  const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 } }, audio: false });
  s.getVideoTracks()[0].contentHint = 'detail'; // keep text sharp rather than smooth motion
  return s;
}

async function startHostSession() {
  stopHostSession();
  hostStream = await captureScreen();
  const pc = (hostPc = new RTCPeerConnection());
  hostSender = pc.addTrack(hostStream.getVideoTracks()[0], hostStream);
  try {
    const p = hostSender.getParameters();
    p.degradationPreference = 'maintain-resolution';
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = 10_000_000;
    await hostSender.setParameters(p);
  } catch { /* parameters are a nice-to-have */ }

  hostCtl = pc.createDataChannel('ctl');
  const files = pc.createDataChannel('files');
  files.binaryType = 'arraybuffer';

  const sendDisplays = async () => hostCtl.readyState === 'open' && hostCtl.send(JSON.stringify({ t: 'displays', ...(await api.host.displays()) }));
  hostCtl.onopen = sendDisplays;
  hostCtl.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.t !== 'display') return api.input(m);
    await api.host.setDisplay(m.index);
    const s = await captureScreen();
    await hostSender.replaceTrack(s.getVideoTracks()[0]);
    hostStream.getTracks().forEach((t) => t.stop());
    hostStream = s;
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
}

function stopHostSession() {
  if (hostPc) hostPc.close();
  if (hostStream) hostStream.getTracks().forEach((t) => t.stop());
  hostPc = hostStream = hostSender = hostCtl = null;
}

const cleanErr = (err) => String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// ================= VIEWER: control another computer
const session = $('#session');
const video = $('#remote');
let vws = null, vpc = null, vctl = null, vfiles = null, remote = null, statsTimer = null;
let rpcSeq = 0;
let filesReady = false;
const rpcWait = new Map();

function setMsg(t) { $('#c-msg').textContent = t || ''; }
function busy(on) {
  const b = $('#c-go');
  b.disabled = on;
  b.firstElementChild.textContent = on ? t('waitingApproval') : t('connect');
}

$('#c-code').addEventListener('input', (e) => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 6);
  e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
});

$('#connect-form').addEventListener('submit', (e) => {
  e.preventDefault();
  connect($('#c-addr').value.trim(), $('#c-code').value.replace(/\D/g, ''));
});

function connect(addr, code) {
  if (!addr || code.length !== 6) return setMsg(t('enterAddrCode'));
  if (vws) return;
  setMsg('');
  busy(true);
  const target = addr.includes(':') && !addr.includes(']') && addr.split(':').length === 2 ? addr : `${addr}:${info.port}`;
  let opened = false, done = false;
  const fail = (msg) => {
    if (done) return;
    done = true;
    busy(false);
    setMsg(msg);
    leave(true);
  };
  const timer = setTimeout(() => fail(t('noReply')), 100000);

  try { vws = new WebSocket(`ws://${target}`); } catch { clearTimeout(timer); return fail(t('invalidAddr')); }
  vws.onopen = () => { opened = true; vws.send(JSON.stringify({ t: 'hello', code, name: info.hostname })); };
  vws.onerror = () => { if (!opened) { clearTimeout(timer); fail(t('cannotReach', { addr })); } };
  vws.onclose = () => {
    clearTimeout(timer);
    if (document.body.dataset.view === 'session') { toast(t('ended')); leave(); }
    else fail($('#c-msg').textContent || t('ended'));
  };
  vws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'error') { clearTimeout(timer); return fail(t(m.key)); }
    if (m.t === 'welcome') {
      clearTimeout(timer);
      done = true;
      busy(false);
      remote = m;
      saveRecent(addr, m.name);
      startViewer();
      return;
    }
    if (m.t === 'signal' && vpc) {
      const d = m.data;
      try {
        if (d.sdp) {
          await vpc.setRemoteDescription(d.sdp);
          await vpc.setLocalDescription(await vpc.createAnswer());
          vws.send(JSON.stringify({ t: 'signal', data: { sdp: vpc.localDescription.toJSON() } }));
        } else if (d.candidate) await vpc.addIceCandidate(d.candidate);
      } catch (err) { console.warn('signal', err); }
    }
  };
}

function startViewer() {
  $('#r-name').textContent = `${remote.name} · ${PLATFORM[remote.platform] || remote.platform}`;
  $('#r-stats').textContent = t('connecting');
  session.classList.remove('live', 'files-open');
  filesReady = false;
  document.body.dataset.view = 'session';
  showDock();

  vpc = new RTCPeerConnection();
  vpc.ontrack = (e) => {
    video.srcObject = e.streams[0] || new MediaStream([e.track]);
    video.onloadedmetadata = () => session.classList.add('live');
  };
  vpc.ondatachannel = (e) => {
    const ch = e.channel;
    if (ch.label === 'ctl') {
      vctl = ch;
      ch.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.t === 'displays') {
          const sel = $('#r-display');
          sel.innerHTML = '';
          for (const d of m.list) sel.add(new Option(d.label, d.index, false, d.index === m.current));
          sel.style.display = m.list.length > 1 ? '' : 'none';
        }
      };
    } else if (ch.label === 'files') {
      vfiles = ch;
      ch.binaryType = 'arraybuffer';
      ch.onmessage = onRpcReply;
      ch.onclose = () => { for (const p of rpcWait.values()) p.rej(new Error(t('lost'))); rpcWait.clear(); };
    }
  };
  vpc.onicecandidate = (e) => e.candidate && vws && vws.readyState === 1 && vws.send(JSON.stringify({ t: 'signal', data: { candidate: e.candidate.toJSON() } }));
  vpc.onconnectionstatechange = () => {
    if (vpc && vpc.connectionState === 'failed') { toast(t('lost'), 'err'); leave(); }
  };
  statsTimer = setInterval(updateStats, 1500);
}

async function updateStats() {
  if (!vpc) return;
  let rtt = null, fps = null;
  (await vpc.getStats()).forEach((r) => {
    if (r.type === 'candidate-pair' && r.nominated && r.currentRoundTripTime != null) rtt = Math.round(r.currentRoundTripTime * 1000);
    if (r.type === 'inbound-rtp' && r.kind === 'video' && r.framesPerSecond != null) fps = Math.round(r.framesPerSecond);
  });
  const parts = [];
  if (rtt != null) parts.push(`${rtt} ms`);
  if (fps != null) parts.push(`${fps} fps`);
  if (video.videoWidth) parts.push(`${video.videoWidth}×${video.videoHeight}`);
  $('#r-stats').textContent = parts.join(' · ') || t('connecting');
}

function leave(silent) {
  clearInterval(statsTimer);
  if (vws) { vws.onclose = null; vws.close(); }
  if (vpc) vpc.close();
  vws = vpc = vctl = vfiles = remote = null;
  video.srcObject = null;
  for (const p of rpcWait.values()) p.rej(new Error(t('ended')));
  rpcWait.clear();
  session.classList.remove('live', 'files-open');
  document.body.dataset.view = 'home';
  if (!silent) busy(false);
}

$('#b-leave').onclick = () => leave();
$('#b-full').onclick = () => api.toggleFullscreen();
$('#r-display').onchange = (e) => sendCtl({ t: 'display', index: Number(e.target.value) });

// ---- dock auto-hide
let dockTimer = null;
function showDock() {
  session.classList.remove('dock-hidden');
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => {
    if (!session.classList.contains('files-open') && !$('#dock').matches(':hover')) session.classList.add('dock-hidden');
  }, 2500);
}
session.addEventListener('mousemove', (e) => { if (e.clientY < 90) showDock(); });

// ---- input capture
function sendCtl(m) { if (vctl && vctl.readyState === 'open') vctl.send(JSON.stringify(m)); }
function norm(e) {
  const r = video.getBoundingClientRect();
  const c = L.contentRect(video.videoWidth, video.videoHeight, r.width, r.height);
  return { x: (e.clientX - r.left - c.x) / c.w, y: (e.clientY - r.top - c.y) / c.h };
}
let moveQueued = null;
video.addEventListener('mousemove', (e) => {
  if (!moveQueued) setTimeout(() => { sendCtl({ t: 'move', ...moveQueued }); moveQueued = null; }, 12); // timer, not rAF: rAF pauses when the window is occluded
  moveQueued = norm(e);
});
const held = new Set();
video.addEventListener('mousedown', (e) => {
  e.preventDefault();
  video.focus();
  held.add(e.button);
  sendCtl({ t: 'button', down: true, button: e.button, ...norm(e) });
});
window.addEventListener('mouseup', (e) => {
  if (!held.delete(e.button)) return;
  sendCtl({ t: 'button', down: false, button: e.button, ...norm(e) });
});
video.addEventListener('wheel', (e) => { e.preventDefault(); sendCtl({ t: 'wheel', dx: e.deltaX, dy: e.deltaY }); }, { passive: false });
video.addEventListener('contextmenu', (e) => e.preventDefault());

const capturingKeys = () => document.body.dataset.view === 'session' && !session.classList.contains('files-open') && $('#modal').hidden;
let metaAlone = false;
function keyEvent(e) {
  return { code: e.code, key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, altGraph: e.getModifierState('AltGraph') };
}
window.addEventListener('keydown', (e) => {
  if (!capturingKeys()) return;
  e.preventDefault();
  metaAlone = /^(Meta|OS)/.test(e.code);
  const ev = keyEvent(e);
  const c = L.classifyKey(ev);
  if (!c) return;
  if (c.type === 'text') sendCtl({ t: 'text', text: c.text });
  else sendCtl({ t: 'key', key: c.key, down: true, mods: L.modifiers(ev) });
});
window.addEventListener('keyup', (e) => {
  if (!capturingKeys()) return;
  e.preventDefault();
  if (/^(Meta|OS)/.test(e.code) && metaAlone) return sendCtl({ t: 'tap', key: 'command' });
  const ev = keyEvent(e);
  const c = L.classifyKey(ev);
  if (c && c.type === 'key') sendCtl({ t: 'key', key: c.key, down: false, mods: L.modifiers(ev) });
});

// ================= FILES
function rpc(m, a = [], payload = null) {
  return new Promise((res, rej) => {
    if (!vfiles || vfiles.readyState !== 'open') return rej(new Error(t('filesNotReady')));
    const id = ++rpcSeq;
    rpcWait.set(id, { res, rej, m });
    vfiles.send(L.encode({ id, m, a }, payload));
  });
}
function onRpcReply(e) {
  const { header: h, payload } = L.decode(e.data);
  const p = rpcWait.get(h.id);
  if (!p) return;
  rpcWait.delete(h.id);
  if (h.e) p.rej(new Error(h.e));
  else p.res(p.m === 'read' ? payload || new Uint8Array(0) : h.r);
}

const remoteFs = {
  home: () => rpc('home'),
  list: (d) => rpc('list', [d]),
  stat: (p) => rpc('stat', [p]),
  read: (p, o, n) => rpc('read', [p, o, n]),
  writeOpen: (d, n) => rpc('writeOpen', [d, n]),
  write: (id, data) => rpc('write', [id], data),
  writeClose: (id) => rpc('writeClose', [id]),
  writeAbort: (id) => rpc('writeAbort', [id]),
  mkdir: (d, n) => rpc('mkdir', [d, n]),
  trash: (p) => rpc('trash', [p]),
};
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

const panes = {};
function setupFiles() {
  for (const k of ['l', 'r']) $('#pane-' + k).innerHTML = '';
  panes.l = new Pane($('#pane-l'), localFs, t('localPane'), ` · ${info.hostname}`);
  panes.r = new Pane($('#pane-r'), remoteFs, t('remotePane'), ` · ${remote.name}`);
  panes.l.goHome();
  panes.r.goHome();
}

async function toggleFiles(force) {
  const open = force ?? !session.classList.contains('files-open');
  if (open && !filesReady) { setupFiles(); filesReady = true; }
  session.classList.toggle('files-open', open);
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
session.addEventListener('dragover', (e) => {
  if (session.classList.contains('files-open') || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  session.classList.add('dropping');
});
session.addEventListener('dragleave', (e) => { if (!e.relatedTarget) session.classList.remove('dropping'); });
session.addEventListener('drop', async (e) => {
  if (session.classList.contains('files-open')) return;
  e.preventDefault();
  session.classList.remove('dropping');
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  if (!filesReady) { setupFiles(); filesReady = true; }
  if (!panes.r.path) await panes.r.goHome();
  toggleFiles(true);
  dropOsFiles(files, panes.r);
});

// ================= recent connections
function loadRecent() { try { return JSON.parse(localStorage.getItem('recent') || '[]'); } catch { return []; } }
function saveRecent(addr, name) {
  const list = [{ addr, name }, ...loadRecent().filter((r) => r.addr !== addr)].slice(0, 6);
  try { localStorage.setItem('recent', JSON.stringify(list)); } catch { /* ignore */ }
  renderRecent();
}
function renderRecent() {
  const box = $('#recent');
  box.innerHTML = '';
  for (const r of loadRecent()) {
    const c = document.createElement('div');
    c.className = 'chip';
    c.innerHTML = '<b></b><i></i><span class="x" title="Odebrat"><svg><use href="#i-x"/></svg></span>';
    c.querySelector('b').textContent = r.name || r.addr;
    c.querySelector('i').textContent = r.addr;
    c.onclick = (e) => {
      if (e.target.closest('.x')) {
        localStorage.setItem('recent', JSON.stringify(loadRecent().filter((x) => x.addr !== r.addr)));
        return renderRecent();
      }
      $('#c-addr').value = r.addr;
      $('#c-code').focus();
    };
    box.append(c);
  }
}

// ================= misc
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (b) { navigator.clipboard.writeText($('#' + b.dataset.copy).textContent); toast(t('copied'), 'ok'); }
});

(async () => {
  info = await api.info();
  locale = info.lang;
  t = SwapperI18n.make(info.lang);
  document.documentElement.lang = info.lang;
  applyI18n();
  $('#my-name').textContent = `${info.hostname} · ${PLATFORM[info.platform] || info.platform}`;
  renderRecent();
})();
