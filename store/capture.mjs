// Capture real Marquee screens for the store listing: the built extension in Chrome, the
// demo pages, and real answers from the local guest backend (worker `npm run dev`).
//   node store/capture.mjs <chrome binary> <built extension dir> <demo pages url> <out dir>
// Writes <scene>-page.png and <scene>-panel.png for compose.mjs to frame.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [CHROME, EXT, PAGES, OUT] = process.argv.slice(2);
const PAGE = { width: 880, height: 800 };
const PANEL = { width: 400, height: 800 };

const SNIPS = [
  { name: 'chart', page: 'chart.html', mode: 'Explain', question: 'What does this chart show?' },
  { name: 'algebra', page: 'algebra.html', mode: 'Step by step', question: 'Solve this.' },
  { name: 'error', page: 'error.html', mode: 'Code', question: 'How do I fix this?' },
];

const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'marquee-capture-'))}`, '--no-first-run',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let id = 0;
const pending = new Map();
let buf = '';
chrome.stdio[4].on('data', (d) => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) !== -1) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  }
});
const send = (method, params = {}, sessionId) => {
  const n = ++id;
  chrome.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  return new Promise((res, rej) => pending.set(n, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch {}
    await sleep(300);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const ev = async (s, e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }, s)).result.value;
async function open(url, size, newWindow) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow });
  const s = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable', {}, s);
  await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: false }, s);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }, s);
  await send('Page.navigate', { url }, s);
  await sleep(1500);
  return { s, targetId };
}
const shoot = async (s, file) => writeFileSync(join(OUT, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, s)).data, 'base64'));
const mouse = (s, type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }, s);
async function drag(s, [x1, y1], [x2, y2]) {
  await mouse(s, 'mouseMoved', x1, y1, 0);
  await mouse(s, 'mousePressed', x1, y1, 1);
  for (let k = 1; k <= 10; k++) await mouse(s, 'mouseMoved', x1 + ((x2 - x1) * k) / 10, y1 + ((y2 - y1) * k) / 10, 1);
  await mouse(s, 'mouseReleased', x2, y2, 0);
}
const rectOf = (s, sel) => ev(s, `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
/** The real overlay is gone before capture; draw its box back so the shot shows what was snipped. */
const markSnip = (s, r) => ev(s, `(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;border:2.5px dashed #2f5bff;border-radius:4px;background:rgb(47 91 255/.05);z-index:9;pointer-events:none'; document.body.append(d); return true; })()`);
const answered = (s) => ev(s, `(() => { const a = document.querySelector('.msg.assistant .src, .msg.error'); return a ? a.textContent : null; })()`);

try {
  const { id: ext } = await send('Extensions.loadUnpacked', { path: EXT });
  const panelUrl = `chrome-extension://${ext}/sidepanel.html`;

  // Home screen: ready to answer, no setup.
  {
    const panel = await open(panelUrl, PANEL, true);
    await sleep(3500); // on-device check times out first in headless
    await shoot(panel.s, 'home-panel.png');
    await send('Target.closeTarget', { targetId: panel.targetId });
  }

  for (const scene of SNIPS) {
    const page = await open(`${PAGES}/${scene.page}`, PAGE, false);
    const panel = await open(panelUrl, PANEL, true);
    await ev(panel.s, `[...document.querySelectorAll('#modes button')].find(b => b.textContent === ${JSON.stringify(scene.mode)}).click()`);
    await ev(panel.s, `document.getElementById('question').value = ${JSON.stringify(scene.question)}`);
    const tabId = await ev(panel.s, `chrome.tabs.query({ url: ${JSON.stringify(`${PAGES}/${scene.page}`)} }).then(t => t[0].id)`);
    await ev(panel.s, `chrome.runtime.sendMessage({ type: 'snip:start', tabId: ${tabId} })`);
    await sleep(600);
    const r = await rectOf(page.s, '#target');
    const box = { x: r.x - 10, y: r.y - 10, w: r.w + 20, h: r.h + 20 };
    await drag(page.s, [box.x, box.y], [box.x + box.w, box.y + box.h]);
    const src = await waitFor(() => answered(panel.s), 60000, `${scene.name} answer`);
    await sleep(800);
    await ev(panel.s, `document.getElementById('chat-view').scrollTop = 0`);
    await markSnip(page.s, box);
    await shoot(page.s, `${scene.name}-page.png`);
    await shoot(panel.s, `${scene.name}-panel.png`);
    console.log(`${scene.name}: ${src}`);
    await send('Target.closeTarget', { targetId: panel.targetId });
    await send('Target.closeTarget', { targetId: page.targetId });
  }

  // Highlight with the panel closed: the floating button.
  {
    const page = await open(`${PAGES}/article.html`, { width: 1280, height: 800 }, false);
    const p = await rectOf(page.s, 'p');
    await drag(page.s, [p.x + 1, p.y + 14], [p.x + 560, p.y + 14]);
    await waitFor(() => ev(page.s, `[...document.documentElement.children].some(e => e.style.zIndex === '2147483647' && e.style.display === 'block')`), 5000, 'the floating button');
    await sleep(300);
    await shoot(page.s, 'highlight-page.png');
    console.log('highlight: button shown');
  }
} catch (e) {
  console.error('FAILED', e.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
}
