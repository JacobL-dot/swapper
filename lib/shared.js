// Pure helpers shared by the main process (require) and the renderer (<script>).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SwapperLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // ---- Keyboard: browser KeyboardEvent.code -> libnut key name
  const SPECIAL = {
    Backspace: 'backspace', Tab: 'tab', Enter: 'enter', NumpadEnter: 'enter', Escape: 'escape',
    Space: 'space', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end',
    PageUp: 'pageup', PageDown: 'pagedown', ArrowUp: 'up', ArrowDown: 'down',
    ArrowLeft: 'left', ArrowRight: 'right', CapsLock: 'caps_lock', PrintScreen: 'printscreen',
    ContextMenu: 'menu', NumpadAdd: 'add', NumpadSubtract: 'subtract',
    NumpadMultiply: 'multiply', NumpadDivide: 'divide', NumpadDecimal: 'numpad_decimal',
  };
  const US = {
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', IntlBackslash: '\\',
  };
  const MODIFIER_CODES = /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/;

  function codeToKey(code) {
    if (SPECIAL[code]) return SPECIAL[code];
    let m;
    if ((m = /^Key([A-Z])$/.exec(code))) return m[1].toLowerCase();
    if ((m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^Numpad(\d)$/.exec(code))) return 'numpad_' + m[1];
    if ((m = /^F(\d{1,2})$/.exec(code))) return 'f' + m[1];
    return US[code] || null;
  }

  // Printable characters are typed as text (works with any keyboard layout, incl. č ř ž),
  // everything else (shortcuts, arrows, F-keys) is sent as a physical key + modifiers.
  function classifyKey(ev) {
    if (MODIFIER_CODES.test(ev.code) || ev.key === 'Dead') return null;
    const shortcut = (ev.ctrl || ev.alt || ev.meta) && !ev.altGraph;
    if (!shortcut && [...ev.key].length === 1) return { type: 'text', text: ev.key };
    const key = codeToKey(ev.code);
    return key ? { type: 'key', key } : null;
  }

  function modifiers(ev) {
    const out = [];
    if (ev.altGraph) return out;
    if (ev.ctrl) out.push('control');
    if (ev.alt) out.push('alt');
    if (ev.shift) out.push('shift');
    if (ev.meta) out.push('command');
    return out;
  }

  // Browser wheel delta (pixels, ~100 per notch) -> libnut scroll units per OS.
  // shortcut: fixed per-OS factors, tune if scrolling feels too fast/slow on some machine.
  function scaleWheel(platform, d) {
    if (!d) return 0;
    if (platform === 'win32') return Math.round(d * 1.2); // WHEEL_DELTA = 120 per notch
    const per = platform === 'darwin' ? 40 : 100;          // X11 = button clicks
    return Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / per));
  }

  // Where the video content actually sits inside an object-fit: contain box.
  function contentRect(vw, vh, bw, bh) {
    if (!vw || !vh) return { x: 0, y: 0, w: bw, h: bh };
    const s = Math.min(bw / vw, bh / vh);
    const w = vw * s, h = vh * s;
    return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
  }

  // ---- Files
  function uniqueName(name, exists) {
    if (!exists(name)) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 1; ; i++) {
      const n = `${base} (${i})${ext}`;
      if (!exists(n)) return n;
    }
  }

  function formatSize(b) {
    if (b == null) return '';
    const u = ['B', 'kB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i === 0 ? b : b.toFixed(b < 10 ? 1 : 0)) + ' ' + u[i];
  }

  // ---- Data-channel framing: [u32 header length][JSON header][binary payload]
  function encode(header, payload) {
    const h = new TextEncoder().encode(JSON.stringify(header));
    const p = payload
      ? new Uint8Array(payload.buffer || payload, payload.byteOffset || 0, payload.byteLength)
      : new Uint8Array(0);
    const out = new Uint8Array(4 + h.length + p.length);
    new DataView(out.buffer).setUint32(0, h.length);
    out.set(h, 4);
    out.set(p, 4 + h.length);
    return out.buffer;
  }

  function decode(buf) {
    const n = new DataView(buf).getUint32(0);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    const payload = buf.byteLength > 4 + n ? new Uint8Array(buf, 4 + n) : null;
    return { header, payload };
  }

  // Ask the video encoder to start at a high bitrate instead of ramping up from ~300 kbps,
  // so the picture is sharp from the first second on a LAN. Applied to the answer on the sending side.
  function tuneSdp(sdp, kbps = { start: 8000, min: 1000, max: 25000 }) {
    const extra = `x-google-start-bitrate=${kbps.start};x-google-min-bitrate=${kbps.min};x-google-max-bitrate=${kbps.max}`;
    const video = new Set();
    for (const m of sdp.matchAll(/^a=rtpmap:(\d+) (H264|VP8|VP9|AV1)\/90000/gm)) video.add(m[1]);
    const lines = sdp.split('\r\n');
    const has = new Set();
    const out = lines.map((l) => {
      const m = /^a=fmtp:(\d+) (.*)$/.exec(l);
      if (!m || !video.has(m[1])) return l;
      has.add(m[1]);
      return l.includes('x-google-start-bitrate') ? l : `${l};${extra}`;
    });
    // codecs without an fmtp line get one right after their rtpmap
    for (let i = out.length - 1; i >= 0; i--) {
      const m = /^a=rtpmap:(\d+) /.exec(out[i]);
      if (m && video.has(m[1]) && !has.has(m[1])) out.splice(i + 1, 0, `a=fmtp:${m[1]} ${extra}`);
    }
    return out.join('\r\n');
  }

  // true when version a (x.y.z) is newer than b
  function newerVersion(a, b) {
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }

  // Where the update package for this system lives; null = no package, the user updates by hand.
  // Windows: installer in download/ on main. Mac: ad-hoc signed zip on the GitHub release (over git's 100 MB limit).
  function updateAsset(repo, platform, arch, v) {
    if (platform === 'win32') return `https://github.com/${repo}/raw/main/download/Swapper-Setup-${v}.exe`;
    if (platform === 'darwin' && arch === 'arm64') return `https://github.com/${repo}/releases/download/v${v}/Swapper-${v}-mac-arm64.zip`;
    return null;
  }

  // Swaps the Mac app bundle once the running app has quit. Args: $1 pid, $2 installed .app, $3 new .app,
  // $4 file written on failure (shown on the next start). The old bundle is kept until the copy succeeds
  // and is put back if it fails; gives up if the app never quits.
  const MAC_SWAP_SCRIPT = [
    'i=0; while kill -0 "$1" 2>/dev/null; do i=$((i+1)); [ "$i" -gt 300 ] && exit 1; sleep 0.2; done',
    'old="$2.old"; rm -rf "$old"',
    'if mv "$2" "$old"; then',
    '  if ditto "$3" "$2"; then rm -rf "$old"; else rm -rf "$2"; mv "$old" "$2"; echo copy > "$4"; fi',
    'else echo move > "$4"; fi',
    'tmp=$(dirname "$3"); case "$tmp" in */swapper-update-*) rm -rf "$tmp";; esac',
    'open "$2"',
  ].join('\n');

  function formatCode(c) { return c ? c.slice(0, 3) + ' ' + c.slice(3) : ''; }

  return { codeToKey, classifyKey, modifiers, scaleWheel, contentRect, uniqueName, formatSize, encode, decode, formatCode, tuneSdp, newerVersion, updateAsset, MAC_SWAP_SCRIPT };
});
