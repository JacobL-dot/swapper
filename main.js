const { app, BrowserWindow, ipcMain, desktopCapturer, session, screen, dialog, shell, Notification, Tray, Menu, nativeImage, clipboard, net } = require('electron');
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
const ICON = path.join(__dirname, 'build', 'icon.png');

let win = null;
let widget = null;
let tray = null;
let quitting = false;
let wss = null;
let peer = null;        // the one authenticated viewer socket
let peerDevice = null;  // its device id
let pending = false;    // an accept dialog is open
let code = null;
let badCodes = 0;
let displayIndex = 0;
let currentDisplay = null;
let lang = 'en';
let t = I18n.make(lang);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showMain());

// ---------- settings (userData/settings.json)
// trusted: viewers paired with this computer. Only a SHA-256 of their token is stored.
let settings = { sharing: false, autostart: false, widget: true, widgetPinned: true, widgetPos: null, trusted: [] };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* first run */ }
}
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (err) { console.error('settings', err.message); }
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- windows
function createWindow() {
  // Never open taller or wider than the screen's free area, or the bottom of the remote picture ends up under the taskbar.
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1200, wa.width), height: Math.min(800, wa.height), minWidth: 720, minHeight: 480,
    center: true, show: !process.argv.includes('--hidden'),
    backgroundColor: '#111113', title: 'Swapper', autoHideMenuBar: true, icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // While sharing, closing the window keeps Swapper running in the tray so the computer stays reachable.
  win.on('close', (e) => {
    if (!quitting && wss) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; if (widget) widget.destroy(); });
}

function showMain() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Swapper');
  tray.on('click', showMain);
  createTrayMenu();
}
function createTrayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('open'), click: showMain },
    ...(update ? [{ label: t('updateTo', { v: update.version }), click: () => installUpdate().catch((e) => console.error('update', e.message)) }] : []),
    { label: t('widget'), type: 'checkbox', checked: settings.widget, click: (i) => setWidget(i.checked) },
    { label: t('quit'), click: () => { quitting = true; app.quit(); } },
  ]));
}

// Floating switcher: open sessions and saved computers. Pinned = above every window, fullscreen ones included.
const WIDGET_W = 220;
function widgetCorner() { const wa = screen.getPrimaryDisplay().workArea; return { x: wa.x + wa.width - WIDGET_W - 12, y: wa.y + 12 }; }
function widgetPos() {
  const p = settings.widgetPos;
  // a saved spot on a monitor that is gone falls back to the top-right corner
  return p && screen.getAllDisplays().some((d) => p.x >= d.workArea.x && p.x < d.workArea.x + d.workArea.width && p.y >= d.workArea.y && p.y < d.workArea.y + d.workArea.height) ? p : widgetCorner();
}
function pinWidget() {
  if (!widget) return;
  widget.setAlwaysOnTop(settings.widgetPinned, 'screen-saver');
  widget.setVisibleOnAllWorkspaces(settings.widgetPinned, { visibleOnFullScreen: true });
}
function openWidget() {
  if (widget) return widget.showInactive();
  const pos = widgetPos();
  widget = new BrowserWindow({
    width: WIDGET_W, height: 120, x: pos.x, y: pos.y,
    frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, show: false,
    transparent: true, hasShadow: false, focusable: true, fullscreenable: false, minimizable: false, maximizable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  pinWidget();
  widget.on('moved', () => { const [x, y] = widget.getPosition(); settings.widgetPos = { x, y }; saveSettings(); });
  widget.loadFile(path.join(__dirname, 'renderer', 'widget.html'));
  widget.once('ready-to-show', () => widget && widget.showInactive());
  widget.on('closed', () => { widget = null; });
}
function closeWidget() { if (widget) widget.destroy(); }

let lastSessions = [];
ipcMain.on('sessions:update', (_e, list) => {
  lastSessions = list;
  if (list.length && settings.widget) openWidget();
  if (!list.length) closeWidget();
  if (widget) widget.webContents.send('sessions', list);
});
ipcMain.handle('widget:get', () => ({ list: lastSessions, pinned: settings.widgetPinned, labels: { pin: t('pinWidget'), corner: t('widgetCorner'), home: 'Swapper' } }));
ipcMain.on('widget:resize', (_e, h) => { if (widget) widget.setSize(WIDGET_W, Math.max(40, Math.min(600, Math.round(h)))); });
ipcMain.handle('widget:pin', () => { settings.widgetPinned = !settings.widgetPinned; saveSettings(); pinWidget(); return settings.widgetPinned; });
ipcMain.on('widget:corner', () => { settings.widgetPos = null; saveSettings(); if (widget) { const c = widgetCorner(); widget.setPosition(c.x, c.y); } });
ipcMain.on('widget:pick', (_e, id) => {
  showMain();
  send('session:activate', id);
});
ipcMain.on('widget:home', () => { showMain(); send('session:activate', null); });
function setWidget(on) {
  settings.widget = !!on;
  saveSettings();
  if (on && lastSessions.length) openWidget(); else if (!on) closeWidget();
  if (tray) createTrayMenu();
  return settings.widget;
}
ipcMain.handle('widget:set', (_e, on) => setWidget(on));

// ---------- updates from the public GitHub repo (see L.updateAsset for where the packages live)
const REPO = 'JacobL-dot/swapper';
// Test hook for the whole update loop: a local server with package.json and the packages.
const UPDATE_BASE = process.env.SWAPPER_UPDATE_BASE;
const assetUrl = (v) => {
  const url = L.updateAsset(REPO, process.platform, process.arch, v);
  return url && UPDATE_BASE ? `${UPDATE_BASE}/${path.basename(url)}` : url;
};
let update = null; // { version } when a newer one exists
async function checkUpdate() {
  const r = await net.fetch(UPDATE_BASE ? `${UPDATE_BASE}/package.json` : `https://raw.githubusercontent.com/${REPO}/main/package.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { version } = await r.json();
  update = /^\d+\.\d+\.\d+$/.test(version) && L.newerVersion(version, app.getVersion()) ? { version } : null;
  // A version is often pushed before every system's package is up (the Mac zip is built on a Mac): wait for ours.
  const url = update && assetUrl(update.version);
  if (url && !(await net.fetch(url, { method: 'HEAD', cache: 'no-store' })).ok) update = null;
  if (tray) createTrayMenu();
  send('update:state', { current: app.getVersion(), update });
  return { current: app.getVersion(), update };
}
let installing = false; // the button and the tray item must not start two installs
async function installUpdate() {
  if (!update || installing) return;
  const { version } = update; // a background check may change `update` while we download
  const url = assetUrl(version);
  if (!url) return shell.openExternal(`https://github.com/${REPO}`); // Linux, Intel Mac: download or build by hand
  if (process.platform === 'darwin') {
    // Ad-hoc signed: macOS drops the Screen Recording / Accessibility grants of the old build.
    const { response } = await dialog.showMessageBox(win, { type: 'warning', message: t('updateTo', { v: version }), detail: t('macUpdateWarn'), buttons: [t('updateTo', { v: version }), t('cancel')], defaultId: 0, cancelId: 1 });
    if (response !== 0) return;
  }
  installing = true;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'swapper-update-'));
  try {
    const file = path.join(dir, path.basename(url));
    const r = await net.fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const total = Number(r.headers.get('content-length')) || 0;
    const out = fs.createWriteStream(file);
    let got = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(value)) await new Promise((res) => out.once('drain', res));
      send('update:progress', total ? got / total : 0);
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    if (got < 1e6 || (total && got !== total)) throw new Error('download incomplete');
    // /S = silent; the installer closes this app, replaces files and starts the new version.
    if (process.platform === 'win32') require('child_process').spawn(file, ['/S'], { detached: true, stdio: 'ignore' }).unref();
    else await stageMacUpdate(file, dir, version);
  } catch (err) {
    installing = false;
    // original-fs: Electron's fs treats the unpacked app's app.asar as a folder and cannot delete it
    require('original-fs').promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  quitting = true;
  setTimeout(() => app.quit(), 300);
}
// The swap runs after we quit, so its failure is reported on the next start.
const updateFailedFile = () => path.join(app.getPath('userData'), 'update-failed');
// Unpacks and checks the new Mac app, then leaves a shell to swap the bundle after we quit.
async function stageMacUpdate(zip, dir, version) {
  if (!app.isPackaged) throw new Error('not a packaged app'); // `npm start` would swap node_modules' Electron.app
  const run = require('util').promisify(require('child_process').execFile);
  const bundle = path.resolve(app.getPath('exe'), '..', '..', '..');
  if (!bundle.endsWith('.app')) throw new Error('not running from an app bundle');
  await fsp.access(path.dirname(bundle), fs.constants.W_OK); // fails when run from the DMG or without admin rights
  await run('ditto', ['-x', '-k', zip, dir]);
  const fresh = path.join(dir, 'Swapper.app');
  await run('codesign', ['--verify', '--deep', '--strict', fresh]); // catches a cut or corrupted download (ad-hoc: not who signed it)
  const info = (key) => run('plutil', ['-extract', key, 'raw', path.join(fresh, 'Contents', 'Info.plist')]).then((r) => r.stdout.trim());
  if ((await info('CFBundleIdentifier')) !== 'cz.swapper.app' || (await info('CFBundleShortVersionString')) !== version) throw new Error('unexpected package');
  await run('xattr', ['-dr', 'com.apple.quarantine', fresh]).catch(() => { /* not quarantined */ });
  require('child_process').spawn('/bin/sh', ['-c', L.MAC_SWAP_SCRIPT, 'swapper-update', String(process.pid), bundle, fresh, updateFailedFile()], { detached: true, stdio: 'ignore' }).unref();
}
ipcMain.handle('update:check', () => checkUpdate());
ipcMain.handle('update:install', () => installUpdate());

// Chromium hides local IPs behind random .local names that the other computer must resolve over mDNS.
// Windows firewalls often block mDNS, so the picture never arrives. Swapper only talks to the address you typed, so real IPs are fine.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

// System-audio capture on macOS 13+ is behind these Chromium features.
if (process.platform === 'darwin') app.commandLine.appendSwitch('enable-features', 'MacLoopbackAudioForScreenShare,MacCatapSystemAudioLoopbackCapture');

app.whenReady().then(() => {
  loadSettings();
  lang = I18n.pick([...(app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : []), app.getLocale()]);
  t = I18n.make(lang);
  // getDisplayMedia() in the renderer is answered with the chosen screen, no picker.
  session.defaultSession.setDisplayMediaRequestHandler(async (req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const src = sources[displayIndex] || sources[0];
    const displays = screen.getAllDisplays();
    currentDisplay = displays.find((d) => String(d.id) === src.display_id) || displays[displayIndex] || screen.getPrimaryDisplay();
    if (req.audioRequested && process.platform !== 'linux') {
      try { return cb({ video: src, audio: 'loopback' }); } catch (err) { console.error('loopback audio', err.message); }
    }
    cb({ video: src });
  });
  createWindow();
  createTray();
  if (fs.existsSync(updateFailedFile())) {
    fs.rmSync(updateFailedFile(), { force: true });
    new Notification({ title: 'Swapper', body: t('updateFailed') }).show();
  }
  const autoCheck = () => checkUpdate().catch(() => { /* offline: try later */ });
  setTimeout(autoCheck, 8000);
  setInterval(autoCheck, 6 * 3600 * 1000);
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (!wss) app.quit(); });
app.on('activate', showMain);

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
  return {
    code, port: PORT, addresses: addresses(), connected: !!peer, running: !!wss,
    autostart: settings.autostart,
    trusted: settings.trusted.map(({ id, name, added, lastSeen }) => ({ id, name, added, lastSeen })),
  };
}

// Windows: the firewall prompt only allows "private" networks by default, and many home networks are "public",
// which blocks both the connection and the picture. One admin prompt adds an allow rule for every profile.
function ensureFirewall() {
  if (process.platform !== 'win32' || !app.isPackaged || settings.firewallOk) return;
  const cp = require('child_process');
  cp.execFile('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=SwapperAllNetworks'], { windowsHide: true }, (err) => {
    if (!err) { settings.firewallOk = true; saveSettings(); return; }
    const args = `advfirewall firewall add rule name=SwapperAllNetworks dir=in action=allow program="${process.execPath}" enable=yes profile=any`;
    cp.execFile('powershell.exe', ['-NoProfile', '-Command', `Start-Process netsh -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '${args.replace(/'/g, "''")}'`], { windowsHide: true }, (e2) => {
      if (!e2) { settings.firewallOk = true; saveSettings(); }
    });
  });
}

// ---------- finding Swappers on the local network: viewers broadcast a question on UDP, sharing computers answer
const DISCO_PORT = 47809;
const INSTANCE = crypto.randomBytes(8).toString('hex'); // so a computer does not list itself
const dgram = require('dgram');
let beacon = null;
function startBeacon() {
  if (beacon) return;
  beacon = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  beacon.on('error', (err) => { console.error('discovery', err.message); stopBeacon(); });
  beacon.on('message', (msg, r) => {
    if (msg.toString() !== 'SWAPPER?' || !wss) return;
    beacon.send(JSON.stringify({ t: 'swapper', id: INSTANCE, name: os.hostname(), platform: process.platform, port: PORT }), r.port, r.address);
  });
  beacon.bind(DISCO_PORT);
}
function stopBeacon() { if (beacon) { try { beacon.close(); } catch { /* closed */ } beacon = null; } }
function broadcastAddrs() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal) continue;
    const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
    out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.'));
  }
  if (process.env.SWAPPER_DISCOVER_LOOPBACK) out.add('127.255.255.255'); // tests on one machine
  return [...out];
}
ipcMain.handle('discover', () => new Promise((resolve) => {
  const found = new Map();
  const sock = dgram.createSocket('udp4');
  sock.on('error', () => {});
  sock.on('message', (msg, r) => {
    try {
      const m = JSON.parse(msg);
      if (m.t !== 'swapper' || m.id === INSTANCE) return;
      const addr = m.port === 47800 ? r.address : `${r.address}:${m.port}`;
      if (!found.has(m.id)) found.set(m.id, { addr, name: String(m.name).slice(0, 64), platform: m.platform });
    } catch { /* not ours */ }
  });
  sock.bind(0, () => {
    sock.setBroadcast(true);
    const ask = () => { for (const a of broadcastAddrs()) sock.send('SWAPPER?', DISCO_PORT, a, () => {}); };
    ask(); setTimeout(ask, 400);
  });
  setTimeout(() => { try { sock.close(); } catch { /* closed */ } resolve([...found.values()]); }, 1500);
}));

function startHost() {
  return new Promise((resolve) => {
    if (wss) return resolve(hostInfo());
    newCode();
    const server = new WebSocketServer({ port: PORT, maxPayload: 1 << 20, perMessageDeflate: false });
    server.once('listening', () => { wss = server; resolve(hostInfo()); ensureFirewall(); startBeacon(); });
    server.once('error', (err) => {
      resolve({ error: err.code === 'EADDRINUSE' ? t('portInUse', { port: PORT }) : err.message });
    });
    server.on('connection', onConnection);
  });
}

ipcMain.handle('host:state', () => ({ ...hostInfo(), wanted: settings.sharing }));
ipcMain.handle('host:start', async () => {
  const r = await startHost();
  if (!r.error) { settings.sharing = true; saveSettings(); }
  return r;
});
ipcMain.handle('host:stop', () => {
  if (peer) peer.close();
  if (wss) wss.close();
  wss = null; peer = null; code = null;
  stopBeacon();
  settings.sharing = false;
  saveSettings();
  abortAllWrites();
});
ipcMain.handle('host:regen', () => { newCode(); return hostInfo(); });
ipcMain.handle('host:kick', () => { if (peer) peer.close(); });
ipcMain.handle('host:forget', (_e, id) => {
  settings.trusted = settings.trusted.filter((d) => d.id !== id);
  saveSettings();
  return hostInfo();
});
ipcMain.handle('host:autostart', (_e, on) => {
  settings.autostart = !!on;
  saveSettings();
  try { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); } catch { /* unsupported on some Linux desktops */ }
  return hostInfo();
});
ipcMain.on('host:signal', (_e, data) => { if (peer) peer.send(JSON.stringify({ t: 'signal', data })); });

ipcMain.handle('host:displays', () => ({
  current: displayIndex,
  list: screen.getAllDisplays().map((d, i) => ({ index: i, label: t('screenN', { n: i + 1, w: d.size.width, h: d.size.height }) })),
}));
ipcMain.handle('host:set-display', (_e, i) => { displayIndex = Number(i) || 0; });

function onConnection(ws, req) {
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  ws._socket.setNoDelay(true);
  let authed = false;
  const fail = (key) => { ws.send(JSON.stringify({ t: 'error', key })); ws.close(); }; // viewer translates the key
  const timer = setTimeout(() => { if (!authed) ws.close(); }, 90000);

  const accept = (name, deviceId, token) => {
    authed = true;
    clearTimeout(timer);
    peer = ws;
    peerDevice = deviceId;
    const dev = settings.trusted.find((d) => d.id === deviceId);
    if (dev) { dev.lastSeen = Date.now(); dev.name = name; saveSettings(); }
    ws.send(JSON.stringify({ t: 'welcome', name: os.hostname(), platform: process.platform, token }));
    send('host:peer', { state: 'connected', ip, name });
    send('host:info', hostInfo());
    if (Notification.isSupported()) new Notification({ title: 'Swapper', body: t('notifyControl', { name }), silent: true }).show();
  };

  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return ws.close(); }

    if (!authed) {
      if (m.t !== 'hello') return ws.close();
      const name = String(m.name || t('unknownComputer')).slice(0, 64);
      const deviceId = String(m.deviceId || '').slice(0, 64);

      // Paired device: token proves it was approved before, no code and no dialog.
      if (m.token) {
        const dev = deviceId && settings.trusted.find((d) => d.id === deviceId);
        const ok = dev && crypto.timingSafeEqual(Buffer.from(dev.tokenHash, 'hex'), Buffer.from(sha(m.token), 'hex'));
        if (!ok) return fail('tokenInvalid');
        if (peer && peerDevice === deviceId) peer.close(); // the same viewer reconnecting replaces its stale socket
        else if (peer || pending) return fail('alreadyControlled');
        return accept(name, deviceId);
      }

      if (peer || pending) return fail('alreadyControlled');
      if (String(m.code || '').replace(/\D/g, '') !== code) {
        if (++badCodes >= MAX_BAD_CODES) { newCode(); send('host:info', hostInfo()); }
        return fail('wrongCode');
      }
      pending = true;
      if (win) { win.show(); win.focus(); }
      const { response, checkboxChecked } = await dialog.showMessageBox(win, {
        type: 'question', buttons: [t('allow'), t('deny')], defaultId: 0, cancelId: 1,
        title: 'Swapper', message: t('allowTitle', { name }), detail: t('allowDetail', { ip }),
        checkboxLabel: t('rememberDevice'), checkboxChecked: true,
      });
      pending = false;
      if (response !== 0 || ws.readyState !== ws.OPEN) return fail('rejected');
      let token;
      if (checkboxChecked && deviceId) {
        token = crypto.randomBytes(32).toString('hex');
        settings.trusted = settings.trusted.filter((d) => d.id !== deviceId);
        settings.trusted.push({ id: deviceId, name, tokenHash: sha(token), added: Date.now(), lastSeen: Date.now() });
        saveSettings();
      }
      return accept(name, deviceId, token);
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

// Sharing that was on last time comes back on by itself (e.g. after a restart with autostart).
app.whenReady().then(() => { if (settings.sharing) startHost().then((r) => send('host:info', r)); });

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
      case 'clip': if (typeof m.text === 'string' && m.text.length <= 1e6) { clipboard.writeText(m.text); lastClip = m.text; } break;
    }
  } catch (err) {
    console.error('input failed', m && m.t, err.message);
  }
});

// ---------- clipboard
// Host: while a viewer is connected, text copied here is sent over. Viewer: reads files/text for Ctrl+V.
let lastClip = null, clipTimer = null;
ipcMain.on('host:clip-watch', (_e, on) => {
  clearInterval(clipTimer); clipTimer = null;
  if (!on) return;
  lastClip = clipboard.readText();
  clipTimer = setInterval(() => {
    const text = clipboard.readText();
    if (text === lastClip || !peer) return;
    lastClip = text;
    if (text && text.length <= 1e6 && win) win.webContents.send('host:clip', text);
  }, 500);
});
ipcMain.on('clip:write', (_e, text) => { if (typeof text === 'string' && text.length <= 1e6) { clipboard.writeText(text); lastClip = text; } });
ipcMain.handle('clip:read', async () => ({ files: await clipFiles(), text: clipboard.readText() }));

async function clipFiles() {
  const fromUris = (s) => s.split(/\r?\n/).filter((l) => l.startsWith('file://')).map((l) => require('url').fileURLToPath(l.trim()));
  try {
    if (process.platform === 'linux') {
      const gnome = clipboard.readBuffer('x-special/gnome-copied-files').toString();
      return fromUris(gnome || clipboard.readBuffer('text/uri-list').toString());
    }
    if (process.platform === 'darwin') {
      // shortcut: Electron exposes only the first copied file on macOS; multi-file would need a native helper.
      const u = clipboard.read('public.file-url');
      return u ? fromUris(u) : [];
    }
    if (process.platform === 'win32') {
      if (!clipboard.readBuffer('FileNameW').length) return [];
      // FileNameW holds only the first file, so ask PowerShell for the whole list.
      const out = await new Promise((res) => require('child_process').execFile('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | % FullName'], { windowsHide: true }, (err, so) => res(err ? '' : so)));
      return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    }
  } catch { /* unreadable clipboard: treat as no files */ }
  return [];
}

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

ipcMain.handle('app:info', () => ({
  hostname: os.hostname(), platform: process.platform, port: PORT, lang, version: app.getVersion(), widget: settings.widget,
}));
ipcMain.handle('app:fullscreen', () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
