const { app, BrowserWindow, ipcMain, desktopCapturer, session, screen, dialog, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const L = require('./lib/shared');
const I18n = require('./lib/i18n');

const PORT = Number(process.env.SWAPPER_PORT) || 47800;
const MAX_BAD_CODES = 5;

let win = null;
let wss = null;
let peer = null;        // the one authenticated viewer socket
let pending = false;    // an accept dialog is open
let code = null;
let badCodes = 0;
let displayIndex = 0;
let currentDisplay = null;
let lang = 'en';
let t = I18n.make(lang);

// ---------- window
function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 940, minHeight: 620,
    backgroundColor: '#0a0b0f', title: 'Swapper', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  lang = I18n.pick([...(app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : []), app.getLocale()]);
  t = I18n.make(lang);
  // getDisplayMedia() in the renderer is answered with the chosen screen, no picker.
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const src = sources[displayIndex] || sources[0];
    const displays = screen.getAllDisplays();
    currentDisplay = displays.find((d) => String(d.id) === src.display_id) || displays[displayIndex] || screen.getPrimaryDisplay();
    cb({ video: src });
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());

const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);

// ---------- hosting (this computer can be controlled)
function newCode() {
  code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  badCodes = 0;
  return code;
}

function addresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  const rank = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\./.test(ip) ? 2 : /^100\./.test(ip) ? 3 : 4);
  return out.sort((a, b) => rank(a) - rank(b));
}

function hostInfo() {
  return { code, port: PORT, addresses: addresses(), connected: !!peer };
}

ipcMain.handle('host:start', () => new Promise((resolve) => {
  if (wss) return resolve(hostInfo());
  newCode();
  const server = new WebSocketServer({ port: PORT, maxPayload: 1 << 20 });
  server.once('listening', () => { wss = server; resolve(hostInfo()); });
  server.once('error', (err) => {
    resolve({ error: err.code === 'EADDRINUSE' ? t('portInUse', { port: PORT }) : err.message });
  });
  server.on('connection', onConnection);
}));

ipcMain.handle('host:stop', () => {
  if (peer) peer.close();
  if (wss) wss.close();
  wss = null; peer = null; code = null;
  abortAllWrites();
});

ipcMain.handle('host:regen', () => { newCode(); return hostInfo(); });
ipcMain.handle('host:kick', () => { if (peer) peer.close(); });
ipcMain.on('host:signal', (_e, data) => { if (peer) peer.send(JSON.stringify({ t: 'signal', data })); });

ipcMain.handle('host:displays', () => ({
  current: displayIndex,
  list: screen.getAllDisplays().map((d, i) => ({ index: i, label: t('screenN', { n: i + 1, w: d.size.width, h: d.size.height }) })),
}));
ipcMain.handle('host:set-display', (_e, i) => { displayIndex = Number(i) || 0; });

function onConnection(ws, req) {
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  let authed = false;
  const fail = (key) => { ws.send(JSON.stringify({ t: 'error', key })); ws.close(); }; // viewer translates the key
  const timer = setTimeout(() => { if (!authed) ws.close(); }, 90000);

  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return ws.close(); }

    if (!authed) {
      if (m.t !== 'hello') return ws.close();
      if (peer || pending) return fail('alreadyControlled');
      if (String(m.code || '').replace(/\D/g, '') !== code) {
        if (++badCodes >= MAX_BAD_CODES) { newCode(); send('host:info', hostInfo()); }
        return fail('wrongCode');
      }
      pending = true;
      const name = String(m.name || t('unknownComputer')).slice(0, 64);
      win.show(); win.focus();
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', buttons: [t('allow'), t('deny')], defaultId: 0, cancelId: 1,
        title: 'Swapper', message: t('allowTitle', { name }),
        detail: t('allowDetail', { ip }),
      });
      pending = false;
      if (response !== 0 || ws.readyState !== ws.OPEN) return fail('rejected');
      authed = true;
      clearTimeout(timer);
      peer = ws;
      ws.send(JSON.stringify({ t: 'welcome', name: os.hostname(), platform: process.platform }));
      send('host:peer', { state: 'connected', ip, name });
      if (Notification.isSupported()) new Notification({ title: 'Swapper', body: t('notifyControl', { name }) }).show();
      return;
    }
    if (m.t === 'signal') send('host:signal-in', m.data);
  });

  ws.on('close', () => {
    clearTimeout(timer);
    if (peer === ws) {
      peer = null;
      abortAllWrites();
      send('host:peer', { state: 'disconnected' });
    }
  });
  ws.on('error', () => {});
}

// ---------- input injection (messages come from the viewer through the host renderer)
let nut = null;
function libnut() {
  if (!nut) {
    const p = { win32: 'win32', darwin: 'darwin' }[process.platform] || 'linux';
    nut = require(`@nut-tree-fork/libnut-${p}`);
    nut.setMouseDelay(0);
    nut.setKeyboardDelay(0);
  }
  return nut;
}

function toScreen(nx, ny) {
  const b = (currentDisplay || screen.getPrimaryDisplay()).bounds;
  const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));
  let pt = { x: Math.round(b.x + clamp(nx) * (b.width - 1)), y: Math.round(b.y + clamp(ny) * (b.height - 1)) };
  if (process.platform === 'win32') pt = screen.dipToScreenPoint(pt); // libnut works in physical pixels on Windows
  return pt;
}

// libnut's typeString on X11 drops shifted symbols (+, ?) and characters missing from the keymap (ě, š),
// so on Linux we prefer xdotool, which remaps keys on the fly. Windows and macOS type Unicode natively.
let xdotool = process.platform === 'linux' ? null : false;
let typing = Promise.resolve();
function typeText(n, text) {
  if (xdotool === null) {
    try { require('child_process').execFileSync('xdotool', ['version'], { stdio: 'ignore' }); xdotool = true; } catch { xdotool = false; }
  }
  if (!xdotool) return n.typeString(text);
  typing = typing.then(() => new Promise((res) => require('child_process').execFile('xdotool', ['type', '--delay', '0', '--', text], () => res())));
}

const BUTTONS = ['left', 'middle', 'right'];
ipcMain.on('input', (_e, m) => {
  if (!peer) return;
  try {
    const n = libnut();
    switch (m.t) {
      case 'move': { const p = toScreen(m.x, m.y); n.moveMouse(p.x, p.y); break; }
      case 'button': {
        const p = toScreen(m.x, m.y);
        n.moveMouse(p.x, p.y);
        n.mouseToggle(m.down ? 'down' : 'up', BUTTONS[m.button] || 'left');
        break;
      }
      case 'wheel': n.scrollMouse(L.scaleWheel(process.platform, m.dx), -L.scaleWheel(process.platform, m.dy)); break;
      case 'key': n.keyToggle(String(m.key), m.down ? 'down' : 'up', Array.isArray(m.mods) ? m.mods : []); break;
      case 'tap': n.keyTap(String(m.key)); break;
      case 'text': if (typeof m.text === 'string' && m.text.length <= 64) typeText(n, m.text); break;
    }
  } catch (err) {
    console.error('input failed', m && m.t, err.message);
  }
});

// ---------- file system (used for the local pane, and by the host for the remote pane)
const writes = new Map();
let writeSeq = 0;

async function abortAllWrites() {
  for (const id of [...writes.keys()]) await FS.writeAbort(id).catch(() => {});
}

const FS = {
  home: () => os.homedir(),

  async list(dir) {
    if (!dir && process.platform === 'win32') {
      const entries = [];
      for (let c = 65; c <= 90; c++) {
        const p = String.fromCharCode(c) + ':\\';
        if (fs.existsSync(p)) entries.push({ name: p, path: p, dir: true, size: null, mtime: null });
      }
      return { path: '', parent: null, entries };
    }
    dir = dir || '/';
    const ents = await fsp.readdir(dir, { withFileTypes: true });
    const entries = (await Promise.all(ents.map(async (e) => {
      const p = path.join(dir, e.name);
      try {
        const s = await fsp.stat(p);
        return { name: e.name, path: p, dir: s.isDirectory(), size: s.isDirectory() ? null : s.size, mtime: s.mtimeMs };
      } catch { return null; }
    }))).filter(Boolean);
    entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'cs', { sensitivity: 'base' }));
    const up = path.dirname(dir);
    return { path: dir, parent: up !== dir ? up : (process.platform === 'win32' ? '' : null), entries };
  },

  async stat(p) {
    const s = await fsp.stat(p);
    return { name: path.basename(p), path: p, dir: s.isDirectory(), size: s.isDirectory() ? null : s.size };
  },

  async read(p, offset, length) {
    const fh = await fsp.open(p, 'r');
    try {
      const buf = Buffer.alloc(Math.min(Number(length) || 0, 4 << 20));
      const { bytesRead } = await fh.read(buf, 0, buf.length, Number(offset) || 0);
      return buf.subarray(0, bytesRead);
    } finally { await fh.close(); }
  },

  async writeOpen(dir, name) {
    const finalName = L.uniqueName(path.basename(String(name)), (n) => fs.existsSync(path.join(dir, n)));
    const final = path.join(dir, finalName);
    const tmp = final + '.swapper-part';
    const fd = await fsp.open(tmp, 'w');
    const id = ++writeSeq;
    writes.set(id, { fd, tmp, final });
    return { id, path: final };
  },

  async write(id, data) {
    const w = writes.get(id);
    if (!w) throw new Error(t('transferCancelled'));
    await w.fd.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  },

  async writeClose(id) {
    const w = writes.get(id);
    if (!w) throw new Error(t('transferCancelled'));
    writes.delete(id);
    await w.fd.close();
    await fsp.rename(w.tmp, w.final);
    return w.final;
  },

  async writeAbort(id) {
    const w = writes.get(id);
    if (!w) return;
    writes.delete(id);
    await w.fd.close().catch(() => {});
    await fsp.unlink(w.tmp).catch(() => {});
  },

  async mkdir(dir, name) {
    const p = path.join(dir, path.basename(String(name)));
    await fsp.mkdir(p, { recursive: true });
    return p;
  },

  trash: (p) => shell.trashItem(p),
};

ipcMain.handle('fs', (_e, method, ...args) => {
  if (!Object.prototype.hasOwnProperty.call(FS, method)) throw new Error(t('unknownOp'));
  return FS[method](...args);
});

ipcMain.handle('app:info', () => ({ hostname: os.hostname(), platform: process.platform, port: PORT, lang, version: app.getVersion() }));
ipcMain.handle('app:fullscreen', () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
