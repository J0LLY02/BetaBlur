// Shares links and videos into the app the way Android does. The downloader is a stand-in page unless REAL=1.
// node tests/share.mjs <chrome> <outDir> <short clip>
import { device } from './phone.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const ok = (name, pass, extra = '') => { console.log(pass ? 'PASS' : 'FAIL', name, extra); if (!pass) process.exitCode = 1; };
const root = path.resolve(import.meta.dirname, '..');
const [chrome, outDir, clip] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', webmanifest: 'application/manifest+json', png: 'image/png' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/clip-cover\//, '') || 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const base = `http://localhost:${server.address().port}/clip-cover/`;
const agent = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';
const browser = await chromium.launch({ executablePath: chrome, args: [`--user-agent=${agent}`, '--disable-features=WebGPU', '--disable-webgpu'] });
const context = await browser.newContext({ ...device, permissions: ['clipboard-read', 'clipboard-write'] });
if (!process.env.REAL) await context.route('https://www.ripredgifs.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="color:#fff">downloader</body>' }));
await context.addInitScript(() => { // as if opened from the home screen
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => (q.includes('standalone') ? { matches: !window.name.includes('tab') } : real(q));
});
const page = await context.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
const ready = () => page.waitForFunction(() => document.body.dataset.ready === '1');
const bytes = [...fs.readFileSync(clip)];
const share = (fields, video) => page.evaluate(([list, data]) => {
  const f = Object.assign(document.createElement('form'), { method: 'POST', enctype: 'multipart/form-data', action: './share' });
  for (const [name, value] of Object.entries(list)) f.append(Object.assign(document.createElement('textarea'), { name, value }));
  if (data) {
    const i = Object.assign(document.createElement('input'), { type: 'file', name: 'video' });
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'shared.mp4', { type: 'video/mp4' }));
    i.files = dt.files;
    f.append(i);
  }
  document.body.append(f);
  f.submit();
  setTimeout(() => f.remove(), 0);
}, [fields, video]);
const opened = () => page.evaluate(() => { const s = document.querySelector('#frames iframe')?.src; return s ? new URL(s).searchParams.get('urls') : null; });
const at = (name) => page.waitForFunction((n) => document.body.dataset.page === n, name);
const red = (n) => `https://www.redgifs.com/watch/zzztestnotreal${n}`;

await page.goto(base);
await ready();
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForFunction(() => navigator.serviceWorker.controller);

// Not open before: Chrome opens it afresh. A page left in a Chrome tab must not swallow the share.
await page.evaluate(() => { window.name = 'tab'; window.old = true; });
await page.evaluate(() => { const m = window.matchMedia; window.matchMedia = (q) => (q.includes('standalone') ? { matches: false } : m(q)); });
await share({ title: 'A clip', text: `Look ${red(1)}` });
await page.waitForFunction(() => !window.old && document.body.dataset.ready === '1' && document.body.dataset.page === 'download');
ok('a shared link opens the downloader, filled in', await opened() === red(1) && !page.url().includes('link='), page.url());

// Open already, with a clip in it
await page.evaluate(() => { window.name = ''; location.hash = ''; });
await page.reload();
await ready();
await page.setInputFiles('#files', clip);
await page.waitForFunction(() => window.__clips[0]?.info);
await page.evaluate(() => { window.same = true; });
await share({ url: red(2) });
await at('download');
await page.waitForTimeout(300);
ok('sharing keeps the clips that are open', await page.evaluate(() => window.same && window.__clips.length === 1));
ok('adding a clip clears the links before it', await opened() === red(2), await opened());
await share({ text: red(3) });
await page.waitForFunction((u) => document.querySelector('#frames iframe').src.includes(u), 'notreal3');
ok('links add up', await opened() === `${red(2)}\n${red(3)}` && /^2 links/.test(await page.textContent('#waiting')) && await page.isVisible('#waiting'));
await page.waitForTimeout(process.env.REAL ? 5000 : 300);
await page.screenshot({ path: path.join(outDir, 'downloader.png') });
await page.click('#waiting-last');
ok('or only the last one', await opened() === red(3) && !(await page.isVisible('#waiting-last')));
ok('add downloads fits on the screen', await page.evaluate(() => { const b = document.querySelector('#web-add').getBoundingClientRect(); return b.height >= 44 && b.bottom <= innerHeight; }));

// Videos, with the app open, and while it is working
await share({}, bytes);
await at('cover');
await page.waitForFunction(() => window.__clips.length === 2 && window.__clips[1].info);
ok('a shared video joins the ones there', await page.evaluate(() => window.same === true));
await page.click('#go');
await share({}, bytes);
await page.waitForFunction(() => /added when this is finished/.test(document.querySelector('#says').textContent));
ok('sharing does not stop the work', await page.evaluate(() => window.same && document.querySelector('#go').textContent === 'Stop' && window.__clips.length === 2));
await page.waitForFunction(() => window.__clips.length === 3 && window.__clips[2].info && window.__clips[1].state === 'done', null, { timeout: 60000 });
ok('and it is added after', true);

// Pasting
const paste = async (text) => { await page.evaluate((t) => navigator.clipboard.writeText(t), text); await page.evaluate(() => { location.hash = '#link'; }); await at('link'); await page.click('#link-get'); };
await paste(red(4));
await at('download');
ok('one tap pastes a RedGIFs link', await opened() === red(4));
await paste('no link here');
ok('nothing to paste is explained', await page.waitForFunction(() => /no link/.test(document.querySelector('#says').textContent), null, { timeout: 3000 }).then(() => true, () => false));
await page.screenshot({ path: path.join(outDir, 'paste.png') });
await page.fill('#link-url', '');
await share({ url: 'https://pmvhaven.com/video/x' });
await page.waitForSelector('.alert');
ok('other sites say what to do', /PMVHaven/.test(await page.textContent('.alert')) && await page.evaluate(() => window.same));
await browser.close();
server.close();
