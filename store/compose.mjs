// Frame the captured screens into Chrome Web Store images, rendered by Chrome:
// five 1280x800 screenshots, the 440x280 promo tile and the 1400x560 marquee tile.
//   node store/compose.mjs <chrome binary> <raw captures dir> <icon png> <out dir>
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [CHROME, RAW, ICON, OUT] = process.argv.slice(2);
const img = (f) => `file://${join(RAW, f)}`;

const BASE = `*{box-sizing:border-box}html,body{margin:0}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#2f5bff;color:#fff;overflow:hidden;position:relative}
h1{font-size:46px;line-height:1.08;font-weight:800;margin:0;letter-spacing:-.01em}p{font-size:21px;line-height:1.4;margin:10px 0 0;color:rgb(255 255 255/.88)}
.cap{position:absolute;left:96px;top:54px;right:96px}
.frame{position:absolute;left:96px;top:196px;width:1088px;border-radius:14px 14px 0 0;overflow:hidden;background:#fff;box-shadow:0 30px 60px rgb(6 10 40/.35);display:flex}
.frame img{display:block;height:680px}
.bar{position:absolute;left:96px;top:166px;width:1088px;height:30px;border-radius:14px 14px 0 0;background:#e7ebf7;display:flex;align-items:center;gap:7px;padding-left:14px}
.bar i{width:10px;height:10px;border-radius:50%;background:#ff6b5f}.bar i+i{background:#ffc23f}.bar i+i+i{background:#2ccf63}`;

function shot(caption, sub, imgs) {
  return `<style>${BASE}</style><div class="cap"><h1>${caption}</h1><p>${sub}</p></div>
  <div class="bar"><i></i><i></i><i></i></div><div class="frame" style="top:196px">${imgs.map((f) => `<img src="${img(f)}">`).join('')}</div>`;
}

const SCENES = [
  ['1-snip', shot('Snip anything. Ask anything.', 'Drag a box around a chart, a question or an error. The answer appears beside the page.', ['chart-page.png', 'chart-panel.png'])],
  ['2-highlight', shot('Highlight text, then ask', 'Select any text and click Ask Marquee for an explanation, a summary or a translation.', ['highlight-page.png'])],
  ['3-steps', shot('Learn it step by step', 'Maths and homework worked through, so you can follow the method.', ['algebra-page.png', 'algebra-panel.png'])],
  ['4-code', shot('Make sense of code errors', 'Snip a stack trace: what’s wrong, one fixed block, and why.', ['error-page.png', 'error-panel.png'])],
  ['5-free', `<style>${BASE}
    .l{position:absolute;left:96px;top:120px;width:560px}.l ul{list-style:none;padding:0;margin:34px 0 0;display:grid;gap:22px}
    .l li{font-size:22px;line-height:1.35;padding-left:46px;position:relative}.l li b{display:block;font-size:24px}
    .l li::before{content:"";position:absolute;left:0;top:4px;width:28px;height:28px;border-radius:8px;background:#ffd84a}
    .p{position:absolute;right:120px;top:60px;width:340px;border-radius:16px;overflow:hidden;box-shadow:0 30px 60px rgb(6 10 40/.35)}.p img{display:block;width:340px}</style>
    <div class="l"><h1>Free. No sign-up.</h1><ul>
      <li><b>On your computer first</b>Where Chrome’s built-in AI is available, answers never leave your machine.</li>
      <li><b>Marquee Free</b>Up to 40 answers a day with nothing to set up.</li>
      <li><b>Or your own key</b>Add a free Gemini or Groq key; it stays in your browser.</li></ul></div>
    <div class="p"><img src="${img('home-panel.png')}"></div>`],
];

const iconTile = (w, h, title, size) => `<style>${BASE}
  body{display:flex;align-items:center;justify-content:center;gap:${Math.round(size * 0.45)}px;width:${w}px;height:${h}px}
  .ic{width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.22)}px;box-shadow:0 0 0 ${Math.max(2, size / 40)}px rgb(255 255 255/.35)}
  h1{font-size:${Math.round(size * 0.5)}px}p{font-size:${Math.round(size * 0.2)}px;margin-top:${Math.round(size * 0.08)}px}</style>
  <img class="ic" src="file://${ICON}"><div><h1>Marquee</h1><p>${title}</p></div>`;

const TILES = [
  ['promo-440x280', 440, 280, iconTile(440, 280, 'Snip it. Ask AI.', 88)],
  ['marquee-1400x560', 1400, 560, iconTile(1400, 560, 'Snip anything on a page. Ask AI about it.', 190)],
];

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', '--allow-file-access-from-files', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'marquee-compose-'))}`],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0; const pending = new Map(); let buf = '';
chrome.stdio[4].on('data', (d) => {
  buf += d.toString('utf8'); let i;
  while ((i = buf.indexOf('\0')) !== -1) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } }
});
const send = (method, params = {}, sessionId) => { const n = ++id; chrome.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0'); return new Promise((res, rej) => pending.set(n, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const all = [...SCENES.map(([n, h]) => [n, 1280, 800, h]), ...TILES];
  for (const [name, width, height, html] of all) {
    const file = join(OUT, `${name}.html`);
    writeFileSync(file, `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`);
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const s = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, s);
    await send('Page.navigate', { url: `file://${file}` }, s);
    await sleep(900);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } }, s);
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
    console.log(`${name}.png ${width}x${height}`);
  }
} catch (e) { console.error('FAILED', e.message); process.exitCode = 1; } finally { chrome.kill(); }
