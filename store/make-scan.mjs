// Turn store/demo-pages/worksheet-src.html into worksheet-scan.png: the same worksheet as a
// photocopy-style scan (tilted, grey paper, grain), so the demo shows an image with no text in it.
//   node store/make-scan.mjs <chrome binary>
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.argv[2];
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'demo-pages');
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', '--allow-file-access-from-files', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'scan-'))}`],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0; const pending = new Map(); let buf = '';
chrome.stdio[4].on('data', (d) => {
  buf += d.toString('utf8'); let i;
  while ((i = buf.indexOf('\0')) !== -1) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } }
});
const send = (method, params = {}, sessionId) => { const n = ++id; chrome.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0'); return new Promise((res, rej) => pending.set(n, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The worksheet is framed in a page that adds the scan look around and on top of it.
const SCAN = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#d9d6cf}
.paper{position:relative;width:932px;margin:14px 0 0 12px;transform:rotate(-0.8deg);background:#f4f1ea;
  box-shadow:0 0 0 1px #c9c5bb, 0 4px 14px rgb(0 0 0/.25);filter:grayscale(1) contrast(1.15) blur(.35px)}
iframe{display:block;width:932px;height:800px;border:0;mix-blend-mode:multiply}
.grain{position:absolute;inset:0;pointer-events:none;opacity:.42;mix-blend-mode:multiply}
.edge{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,transparent 62%,rgb(0 0 0/.18) 100%)}
</style></head><body><div class="paper"><iframe src="worksheet-src.html"></iframe>
<svg class="grain" width="100%" height="100%"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>
<div class="edge"></div></div></body></html>`;

try {
  const file = join(DIR, '.scan-frame.html');
  writeFileSync(file, SCAN);
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const s = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 830, deviceScaleFactor: 1.5, mobile: false }, s);
  await send('Page.navigate', { url: `file://${file}` }, s);
  await sleep(1500);
  const shot = await send('Page.captureScreenshot', { format: 'png' }, s);
  writeFileSync(join(DIR, 'worksheet-scan.png'), Buffer.from(shot.data, 'base64'));
  console.log('worksheet-scan.png written');
} catch (e) { console.error('FAILED', e.message); process.exitCode = 1; } finally { chrome.kill(); }
