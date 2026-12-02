const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch, cb) => {
  const f = (_e, d) => cb(d);
  ipcRenderer.on(ch, f);
  return () => ipcRenderer.removeListener(ch, f);
};
const FS_METHODS = ['home', 'list', 'stat', 'read', 'writeOpen', 'write', 'writeClose', 'writeAbort', 'mkdir', 'trash'];

contextBridge.exposeInMainWorld('swapper', {
  info: () => ipcRenderer.invoke('app:info'),
  toggleFullscreen: () => ipcRenderer.invoke('app:fullscreen'),
  host: {
    state: () => ipcRenderer.invoke('host:state'),
    start: () => ipcRenderer.invoke('host:start'),
    stop: () => ipcRenderer.invoke('host:stop'),
    regen: () => ipcRenderer.invoke('host:regen'),
    kick: () => ipcRenderer.invoke('host:kick'),
    forget: (id) => ipcRenderer.invoke('host:forget', id),
    autostart: (on) => ipcRenderer.invoke('host:autostart', on),
    displays: () => ipcRenderer.invoke('host:displays'),
    setDisplay: (i) => ipcRenderer.invoke('host:set-display', i),
    signal: (d) => ipcRenderer.send('host:signal', d),
    onPeer: (cb) => on('host:peer', cb),
    onSignal: (cb) => on('host:signal-in', cb),
    onInfo: (cb) => on('host:info', cb),
    onClip: (cb) => on('host:clip', cb),
    clipWatch: (on) => ipcRenderer.send('host:clip-watch', on),
  },
  sessions: {
    update: (list) => ipcRenderer.send('sessions:update', list),
    onActivate: (cb) => on('session:activate', cb),
  },
  widget: {
    get: () => ipcRenderer.invoke('widget:get'),
    set: (on) => ipcRenderer.invoke('widget:set', on),
    pick: (id) => ipcRenderer.send('widget:pick', id),
    home: () => ipcRenderer.send('widget:home'),
    resize: (h) => ipcRenderer.send('widget:resize', h),
    pin: () => ipcRenderer.invoke('widget:pin'),
    corner: () => ipcRenderer.send('widget:corner'),
    onSessions: (cb) => on('sessions', cb),
  },
  clip: { read: () => ipcRenderer.invoke('clip:read'), write: (text) => ipcRenderer.send('clip:write', text) },
  update: { check: () => ipcRenderer.invoke('update:check'), install: () => ipcRenderer.invoke('update:install'), onState: (cb) => on('update:state', cb), onProgress: (cb) => on('update:progress', cb) },
  discover: () => ipcRenderer.invoke('discover'),
  input: (m) => ipcRenderer.send('input', m),
  fs: Object.fromEntries(FS_METHODS.map((m) => [m, (...a) => ipcRenderer.invoke('fs', m, ...a)])),
  fsMethods: FS_METHODS,
  pathForFile: (f) => webUtils.getPathForFile(f),
});
