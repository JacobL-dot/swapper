const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/shared');

test('keys: printable text vs shortcuts', () => {
  const ev = (o) => ({ code: '', key: '', ctrl: false, alt: false, shift: false, meta: false, altGraph: false, ...o });
  assert.deepStrictEqual(L.classifyKey(ev({ code: 'Digit2', key: 'ě' })), { type: 'text', text: 'ě' });
  assert.deepStrictEqual(L.classifyKey(ev({ code: 'KeyC', key: 'c', ctrl: true })), { type: 'key', key: 'c' });
  assert.deepStrictEqual(L.classifyKey(ev({ code: 'KeyV', key: '@', ctrl: true, alt: true, altGraph: true })), { type: 'text', text: '@' });
  assert.deepStrictEqual(L.classifyKey(ev({ code: 'ArrowLeft', key: 'ArrowLeft' })), { type: 'key', key: 'left' });
  assert.deepStrictEqual(L.classifyKey(ev({ code: 'F5', key: 'F5' })), { type: 'key', key: 'f5' });
  assert.strictEqual(L.classifyKey(ev({ code: 'ShiftLeft', key: 'Shift', shift: true })), null);
  assert.strictEqual(L.classifyKey(ev({ code: 'Equal', key: 'Dead' })), null);
  assert.deepStrictEqual(L.modifiers(ev({ ctrl: true, shift: true })), ['control', 'shift']);
});

test('wheel scaling', () => {
  assert.strictEqual(L.scaleWheel('win32', 100), 120);
  assert.strictEqual(L.scaleWheel('linux', 3), 1);
  assert.strictEqual(L.scaleWheel('linux', -300), -3);
  assert.strictEqual(L.scaleWheel('darwin', 0), 0);
});

test('contentRect letterboxing', () => {
  const r = L.contentRect(1920, 1080, 1000, 1000);
  assert.deepStrictEqual(Object.values(r).map((v) => Math.round(v * 100) / 100 + 0), [0, 218.75, 1000, 562.5]);
});

test('uniqueName', () => {
  const taken = new Set(['a.txt', 'a (1).txt', 'dir']);
  assert.strictEqual(L.uniqueName('a.txt', (n) => taken.has(n)), 'a (2).txt');
  assert.strictEqual(L.uniqueName('dir', (n) => taken.has(n)), 'dir (1)');
  assert.strictEqual(L.uniqueName('.env', (n) => n === '.env'), '.env (1)');
  assert.strictEqual(L.uniqueName('b.txt', (n) => taken.has(n)), 'b.txt');
});

test('frame encode/decode roundtrip', () => {
  const data = new Uint8Array([1, 2, 3, 250]);
  const sub = new Uint8Array([9, 9, 1, 2, 3, 250]).subarray(2);
  for (const p of [data, sub, data.buffer]) {
    const { header, payload } = L.decode(L.encode({ id: 7, m: 'write', a: ['ž'] }, p));
    assert.deepStrictEqual(header, { id: 7, m: 'write', a: ['ž'] });
    assert.deepStrictEqual([...payload], [1, 2, 3, 250]);
  }
  assert.strictEqual(L.decode(L.encode({ id: 1 })).payload, null);
});

test('formatSize / formatCode', () => {
  assert.strictEqual(L.formatSize(512), '512 B');
  assert.strictEqual(L.formatSize(1536), '1.5 kB');
  assert.strictEqual(L.formatCode('482913'), '482 913');
});

test('i18n: every language has every key, system locale is picked', () => {
  const I = require('../lib/i18n');
  const keys = Object.keys(I.strings.en).sort();
  for (const [lang, d] of Object.entries(I.strings)) assert.deepStrictEqual(Object.keys(d).sort(), keys, lang);
  assert.strictEqual(I.pick(['cs-CZ', 'en-US']), 'cs');
  assert.strictEqual(I.pick(['fr-FR', 'de_AT']), 'de');
  assert.strictEqual(I.pick(['ja']), 'en');
  assert.strictEqual(I.make('cs')('connectedTo', { name: 'PC', ip: '1.2.3.4' }), 'Připojen: PC (1.2.3.4)');
});

test('tuneSdp adds start bitrate to video codecs only', () => {
  const sdp = ['v=0', 'm=video 9 UDP/TLS/RTP/SAVPF 96 97 102', 'a=rtpmap:96 VP8/90000', 'a=rtpmap:97 rtx/90000', 'a=fmtp:97 apt=96',
    'a=rtpmap:102 H264/90000', 'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1', ''].join('\r\n');
  const out = L.tuneSdp(sdp).split('\r\n');
  assert.ok(out.includes('a=fmtp:96 x-google-start-bitrate=8000;x-google-min-bitrate=1000;x-google-max-bitrate=25000'));
  assert.ok(out.includes('a=fmtp:97 apt=96'));
  assert.ok(out.some((l) => l.startsWith('a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;x-google-start-bitrate=8000')));
  assert.strictEqual(L.tuneSdp(L.tuneSdp(sdp)), L.tuneSdp(sdp));
});

test('updateAsset per system', () => {
  assert.strictEqual(L.updateAsset('o/r', 'win32', 'x64', '1.5.0'), 'https://github.com/o/r/raw/main/download/Swapper-Setup-1.5.0.exe');
  assert.strictEqual(L.updateAsset('o/r', 'darwin', 'arm64', '1.5.0'), 'https://github.com/o/r/releases/download/v1.5.0/Swapper-1.5.0-mac-arm64.zip');
  assert.strictEqual(L.updateAsset('o/r', 'darwin', 'x64', '1.5.0'), null);
  assert.strictEqual(L.updateAsset('o/r', 'linux', 'x64', '1.5.0'), null);
});

test('MAC_SWAP_SCRIPT swaps the bundle, or keeps the old one when the copy fails', { skip: process.platform !== 'darwin' }, () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swap-test-'));
  const failed = path.join(root, 'update-failed');
  const swap = (fresh) => spawnSync('/bin/sh', ['-c', L.MAC_SWAP_SCRIPT.replace('open "$2"', 'echo opened'), 'x', '999999', path.join(root, 'A.app'), fresh, failed], { encoding: 'utf8' });
  fs.mkdirSync(path.join(root, 'A.app')); fs.writeFileSync(path.join(root, 'A.app', 'v'), 'old');
  // a missing new bundle = failed copy: the old app stays, is reopened, and the failure is recorded
  let r = swap(path.join(root, 'nothing', 'Swapper.app'));
  assert.strictEqual(r.stdout.trim(), 'opened');
  assert.strictEqual(fs.readFileSync(path.join(root, 'A.app', 'v'), 'utf8'), 'old');
  assert.strictEqual(fs.readFileSync(failed, 'utf8').trim(), 'copy');
  fs.rmSync(failed);
  // success: new content in place, no leftover .old, the temp folder (swapper-update-*) is gone
  const tmp = path.join(root, 'swapper-update-1'), fresh = path.join(tmp, 'Swapper.app');
  fs.mkdirSync(fresh, { recursive: true }); fs.writeFileSync(path.join(fresh, 'v'), 'new');
  r = swap(fresh);
  assert.strictEqual(r.stdout.trim(), 'opened');
  assert.strictEqual(fs.readFileSync(path.join(root, 'A.app', 'v'), 'utf8'), 'new');
  assert.ok(!fs.existsSync(path.join(root, 'A.app.old')) && !fs.existsSync(tmp) && !fs.existsSync(failed));
  fs.rmSync(root, { recursive: true });
});

test('newerVersion', () => {
  assert.ok(L.newerVersion('1.10.0', '1.9.9'));
  assert.ok(L.newerVersion('2.0.0', '1.99.99'));
  assert.ok(!L.newerVersion('1.3.0', '1.3.0'));
  assert.ok(!L.newerVersion('1.2.9', '1.3.0'));
});
