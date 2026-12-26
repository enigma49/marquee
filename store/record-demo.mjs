// Record a demo video of the real extension: type a question in the side panel, snip a
// scanned worksheet, watch the answer stream in. Needs the local backend (worker `npm run dev`
// with MOCK_PROVIDER:0) and the demo pages served on the given URL.
//   node store/record-demo.mjs <chrome> <built extension dir> <demo pages url> <out.mp4>
// Frames are captured first (page by screencast, panel by polling screenshots), then played
// back into a 1920x1080 layout in Chrome and recorded with MediaRecorder: no ffmpeg needed.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [CHROME, EXT, PAGES, OUT] = process.argv.slice(2);
const PAGE = { width: 880, height: 800 };
const PANEL = { width: 400, height: 800 };
const SCALE = 1.5;
const QUESTION = 'Explain this simply, then translate the directions into Spanish.';

const work = mkdtempSync(join(tmpdir(), 'marquee-demo-'));
mkdirSync(join(work, 'f'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--allow-file-access-from-files',
  `--user-data-dir=${join(work, 'profile')}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let id = 0;
const pending = new Map();
const listeners = [];
let buf = '';
chrome.stdio[4].on('data', (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) !== -1) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method) for (const l of listeners) l(m);
  }
});
const send = (method, params = {}, sessionId) => {
  const n = ++id;
  chrome.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  return new Promise((res, rej) => pending.set(n, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (s, e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }, s)).result.value;
const now = () => Date.now() / 1000;

async function open(url, size, newWindow) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow });
  const s = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable', {}, s);
  await send('Page.enable', {}, s);
  await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: SCALE, mobile: false }, s);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }, s);
  await send('Page.navigate', { url }, s);
  await sleep(1500);
  return { s, targetId };
}

// Timeline log, in wall-clock seconds: frames, cursor positions, captions.
const frames = { page: [], panel: [] };
const cursor = []; // { t, target, x, y, down }
const captions = []; // { t, text }
let frameNo = 0;
function saveFrame(kind, t, b64) {
  const file = `f/${kind}-${String(++frameNo).padStart(5, '0')}.jpg`;
  writeFileSync(join(work, file), Buffer.from(b64, 'base64'));
  frames[kind].push({ t, file });
}

const mouse = (s, type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }, s);
/** Glide the (drawn-in-later) cursor from one point to another, optionally dragging on the page. */
async function glide(target, s, from, to, ms, drag = false) {
  const steps = Math.max(8, Math.round(ms / 16));
  for (let k = 1; k <= steps; k++) {
    const p = k / steps;
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    const x = from[0] + (to[0] - from[0]) * e;
    const y = from[1] + (to[1] - from[1]) * e;
    cursor.push({ t: now(), target, x, y, down: drag });
    if (s) await mouse(s, 'mouseMoved', x, y, drag ? 1 : 0);
    await sleep(ms / steps);
  }
}

try {
  const { id: extId } = await send('Extensions.loadUnpacked', { path: EXT });
  const page = await open(`${PAGES}/worksheet.html`, PAGE, false);
  const panel = await open(`chrome-extension://${extId}/sidepanel.html`, PANEL, true);
  await sleep(3000); // the on-device check gives up first in headless
  await ev(panel.s, `[...document.querySelectorAll('#modes button')].find(b => b.textContent === 'Explain').click()`);

  // Page: screencast. Panel: it sits in a background window, so poll screenshots instead.
  listeners.push((m) => {
    if (m.method === 'Page.screencastFrame' && m.sessionId === page.s) {
      saveFrame('page', m.params.metadata.timestamp, m.params.data);
      send('Page.screencastFrameAck', { sessionId: m.params.sessionId }, page.s);
    }
  });
  await send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: PAGE.width * SCALE, maxHeight: PAGE.height * SCALE }, page.s);
  let polling = true;
  const poll = (async () => {
    while (polling) {
      const t = now();
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }, panel.s);
      saveFrame('panel', t, shot.data);
      await sleep(60);
    }
  })();

  const t0 = now();
  captions.push({ t: t0, text: 'A student opens a scanned worksheet: an image, with no text to select.' });
  cursor.push({ t: t0, target: 'page', x: 620, y: 520, down: false });
  await sleep(2600);

  // Type the question in the panel.
  captions.push({ t: now(), text: 'They ask Marquee in the side panel…' });
  const box = await ev(panel.s, `(() => { const r = document.getElementById('question').getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2]; })()`);
  await glide('panel', null, [300, 420], box, 700);
  await ev(panel.s, `document.getElementById('question').focus()`);
  for (const ch of QUESTION) {
    await send('Input.insertText', { text: ch }, panel.s);
    await sleep(ch === ' ' ? 45 : 32);
  }
  await sleep(500);

  // Click the snip button next to the box.
  const snipBtn = await ev(panel.s, `(() => { const b = document.getElementById('snip-inline'); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await glide('panel', null, box, snipBtn, 500);
  cursor.push({ t: now(), target: 'panel', x: snipBtn[0], y: snipBtn[1], down: true });
  await sleep(150);
  cursor.push({ t: now(), target: 'panel', x: snipBtn[0], y: snipBtn[1], down: false });
  const tabId = await ev(panel.s, `chrome.tabs.query({ url: ${JSON.stringify(`${PAGES}/worksheet.html`)} }).then(t => t[0].id)`);
  await ev(panel.s, `chrome.runtime.sendMessage({ type: 'snip:start', tabId: ${tabId} })`);
  await sleep(700);

  // Drag a box around the directions, passage and diagram.
  captions.push({ t: now(), text: '…and drag a box around the part of the page they need help with.' });
  const r = await ev(page.s, `(() => { const r = document.getElementById('target').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const a = [r.x + 0.055 * r.w, r.y + 0.18 * r.h];
  const b = [r.x + 0.94 * r.w, r.y + 0.6 * r.h];
  await glide('page', page.s, [620, 520], a, 800);
  await mouse(page.s, 'mousePressed', a[0], a[1], 1);
  cursor.push({ t: now(), target: 'page', x: a[0], y: a[1], down: true });
  await glide('page', page.s, a, b, 1500, true);
  await mouse(page.s, 'mouseReleased', b[0], b[1], 0);
  cursor.push({ t: now(), target: 'page', x: b[0], y: b[1], down: false });

  captions.push({ t: now() + 0.6, text: 'Marquee reads the image and answers right beside the page.' });
  const end = Date.now() + 60000;
  while (Date.now() < end && !(await ev(panel.s, `!!document.querySelector('.msg.assistant .src, .msg.error')`))) await sleep(300);
  const label = await ev(panel.s, `document.querySelector('.msg.assistant .src, .msg.error')?.textContent`);
  console.log('answer:', label);
  await sleep(1500);

  // Scroll the answer slowly so the whole of it is seen.
  const scroll = await ev(panel.s, `(() => { const v = document.getElementById('chat-view'); return v.scrollHeight - v.clientHeight - v.scrollTop; })()`);
  captions.push({ t: now(), text: "Explained in simple words, with the directions in Spanish." });
  if (scroll > 0) {
    const steps = Math.round(Math.min(7000, scroll * 14) / 40);
    const start = await ev(panel.s, `document.getElementById('chat-view').scrollTop`);
    for (let k = 1; k <= steps; k++) {
      await ev(panel.s, `document.getElementById('chat-view').scrollTop = ${start + (scroll * k) / steps}`);
      await sleep(40);
    }
  }
  await sleep(4000);
  const tEnd = now();
  polling = false;
  await poll;
  await send('Page.stopScreencast', {}, page.s);
  console.log(`captured ${frames.page.length} page and ${frames.panel.length} panel frames over ${(tEnd - t0).toFixed(1)} s`);

  // ---- Compose: play the timeline into a 1920x1080 canvas and record it. ----
  writeFileSync(join(work, 'timeline.js'), `window.TL = ${JSON.stringify({ t0, tEnd, frames, cursor, captions, page: PAGE, panel: PANEL })};`);
  writeFileSync(join(work, "compose.html"), composeHtml());
  const { targetId: ct } = await send('Target.createTarget', { url: 'about:blank' });
  const cs = (await send('Target.attachToTarget', { targetId: ct, flatten: true })).sessionId;
  await send('Runtime.enable', {}, cs);
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false }, cs);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }, cs);
  await send('Target.activateTarget', { targetId: ct });
  await send('Page.navigate', { url: `file://${join(work, 'compose.html')}` }, cs);
  await sleep(1500);
  const result = await ev(cs, 'window.record()');
  if (!result?.b64) throw new Error(`compose failed: ${JSON.stringify(result)}`);
  writeFileSync(OUT, Buffer.from(result.b64, 'base64'));
  console.log(`wrote ${OUT} (${result.type}, ${(result.b64.length * 0.75 / 1e6).toFixed(1)} MB)`);
} catch (e) {
  console.error('FAILED', e.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
}

function composeHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="timeline.js"></script></head>
<body style="margin:0;background:#000"><canvas id="c" width="1920" height="1080" style="width:960px;height:540px"></canvas>
<script>
const c = document.getElementById('c'), g = c.getContext('2d');
const W = 1920, H = 1080;
const sc = 850 / TL.page.height;                     // layout scale: 800 css px tall -> 860
const pw = TL.page.width * sc, qw = TL.panel.width * sc, ph = TL.page.height * sc;
const fx = (W - pw - qw) / 2, fy = 196;
const cache = new Map();
function bitmap(file) {
  if (!cache.has(file)) cache.set(file, fetch(file).then(r => r.blob()).then(createImageBitmap).then(b => (cache.set(file, b), b)));
  const v = cache.get(file);
  return v instanceof ImageBitmap ? v : null;
}
function frameAt(list, t) {
  let lo = 0, hi = list.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].t <= t) { best = m; lo = m + 1; } else hi = m - 1; }
  return best < 0 ? 0 : best;
}
const shown = { page: null, panel: null };
function drawSource(kind, t, x, w) {
  const list = TL.frames[kind];
  const i = frameAt(list, t);
  const b = bitmap(list[i].file);
  if (list[i + 1]) bitmap(list[i + 1].file); if (list[i + 2]) bitmap(list[i + 2].file); // decode ahead
  if (b) shown[kind] = b;
  if (shown[kind]) g.drawImage(shown[kind], x, fy, w, ph);
}
function cursorAt(t) {
  let cur = TL.cursor[0];
  for (const p of TL.cursor) { if (p.t > t) break; cur = p; }
  return cur;
}
function round(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function drawCursor(p, t) {
  const x = (p.target === 'page' ? fx : fx + pw) + p.x * sc, y = fy + p.y * sc;
  if (p.down) { g.fillStyle = 'rgba(47,91,255,.28)'; g.beginPath(); g.arc(x, y, 20, 0, 7); g.fill(); }
  g.save(); g.translate(x, y); g.scale(1.6, 1.6);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 17); g.lineTo(4.5, 13); g.lineTo(7.5, 20); g.lineTo(10.5, 18.8); g.lineTo(7.6, 12.2); g.lineTo(13, 12); g.closePath();
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.2; g.fill(); g.stroke(); g.restore();
}
function captionAt(t) { let c = null; for (const k of TL.captions) if (k.t <= t) c = k; return c; }
function draw(t) {
  g.fillStyle = '#0b0d14'; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, -200, 100, W / 2, -200, 1300); glow.addColorStop(0, 'rgba(47,91,255,.45)'); glow.addColorStop(1, 'rgba(47,91,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  // Title + caption
  g.fillStyle = '#fff'; g.font = '800 44px system-ui, -apple-system, sans-serif'; g.textBaseline = 'alphabetic';
  const cap = captionAt(t);
  if (cap) { const a = Math.min(1, (t - cap.t) / 0.35); g.globalAlpha = a; g.fillText(cap.text, fx, 82); g.globalAlpha = 1; }
  g.font = '600 24px system-ui, -apple-system, sans-serif'; g.fillStyle = '#9fb0ff'; g.fillText("Marquee · snip anything on the page and ask", fx, 122);
  // Browser frame
  g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 40; g.shadowOffsetY = 14;
  round(fx, fy - 34, pw + qw, ph + 34, 14); g.fillStyle = '#e7ebf7'; g.fill(); g.restore();
  ['#ff6b5f', '#ffc23f', '#2ccf63'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(fx + 22 + i * 20, fy - 17, 6, 0, 7); g.fill(); });
  g.save(); round(fx, fy, pw + qw, ph, [0, 0, 14, 14]); g.clip();
  drawSource('page', t, fx, pw); drawSource('panel', t, fx + pw, qw);
  g.restore();
  drawCursor(cursorAt(t), t);
}
window.record = async () => {
  // Decode the first frames before starting the clock.
  for (const k of ['page', 'panel']) for (const f of TL.frames[k].slice(0, 3)) await (bitmap(f.file) || cache.get(f.file));
  const types = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const type = types.find((x) => MediaRecorder.isTypeSupported(x));
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  draw(TL.t0);
  rec.start(1000);
  const start = performance.now(), len = TL.tEnd - TL.t0;
  await new Promise((resolve) => {
    const tick = () => {
      const el = (performance.now() - start) / 1000;
      draw(TL.t0 + Math.min(el, len));
      if (el >= len) resolve(); else setTimeout(tick, 1000 / 30);
    };
    tick();
  });
  rec.stop(); await done;
  const blob = new Blob(chunks, { type });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { type, b64: btoa(s) };
};
</script></body></html>`;
}
