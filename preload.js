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
    start: () => ipcRenderer.invoke('host:start'),
    stop: () => ipcRenderer.invoke('host:stop'),
    regen: () => ipcRenderer.invoke('host:regen'),
    kick: () => ipcRenderer.invoke('host:kick'),
    displays: () => ipcRenderer.invoke('host:displays'),
    setDisplay: (i) => ipcRenderer.invoke('host:set-display', i),
    signal: (d) => ipcRenderer.send('host:signal', d),
    onPeer: (cb) => on('host:peer', cb),
    onSignal: (cb) => on('host:signal-in', cb),
    onInfo: (cb) => on('host:info', cb),
  },
  input: (m) => ipcRenderer.send('input', m),
  fs: Object.fromEntries(FS_METHODS.map((m) => [m, (...a) => ipcRenderer.invoke('fs', m, ...a)])),
  fsMethods: FS_METHODS,
  pathForFile: (f) => webUtils.getPathForFile(f),
});
