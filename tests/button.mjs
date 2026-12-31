// The RedGIFs button, as an add-on and as a phone bookmark, against a stand-in RedGIFs.
// node tests/button.mjs <chrome for testing> <outDir> <short clip>
import { PHONE } from './phone.mjs';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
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
// The add-on as it ships, but pointed at the test copy of the site.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'button-'));
const ext = path.join(temp, 'ext');
fs.cpSync(path.join(root, 'extension'), ext, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json')));
manifest.host_permissions = ['http://localhost/clip-cover/*'];
fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
fs.writeFileSync(path.join(ext, 'background.js'), fs.readFileSync(path.join(ext, 'background.js'), 'utf8').replace("APP.replace(/\\*$/, '')", `'${base}'`));
const context = await chromium.launchPersistentContext(path.join(temp, 'profile'), {
  executablePath: chrome, headless: false, viewport: null, args: ['--headless=new', '--window-size=1300,850', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});

let mode = 'whole';
const bytes = fs.readFileSync(clip);
const cors = { 'access-control-allow-origin': 'https://www.redgifs.com', 'access-control-allow-headers': 'authorization' };
const asked = [];
let passes = 0;
await context.route(/redgifs\.com/, (r) => {
  const u = new URL(r.request().url());
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  if (u.host === 'www.redgifs.com') {
    return r.fulfill({ contentType: 'text/html', body: `<body style="margin:0;background:#111"><div style="height:700px" data-feed-item-id="FirstClip" class="GifPreview"></div>
      <div style="height:700px" data-feed-item-id="SecondClip" class="GifPreview"></div><div style="height:700px" data-feed-item-id="ThirdClip" class="GifPreview"></div></body>` });
  }
  asked.push(u.pathname);
  if (u.pathname.endsWith('/auth/temporary')) return r.fulfill({ headers: cors, json: { token: `t${++passes}` } });
  if (u.host === 'api.redgifs.com' && r.request().headers().authorization === 'Bearer t1') return r.fulfill({ status: 401, headers: cors, json: {} }); // worn out
  if (/\/gifs\/[a-z]+$/.test(u.pathname)) {
    if (mode === 'pieces' || mode === 'broken') return r.fulfill({ status: 403, headers: cors, json: {} });
    return r.fulfill({ headers: cors, json: { gif: { type: mode === 'picture' ? 2 : 1, urls: { hd: 'https://media.redgifs.com/x.mp4', sd: 'https://media.redgifs.com/x-mobile.mp4' } } } });
  }
  if (u.pathname.endsWith('.m3u8') && mode === 'pieces') return r.fulfill({ headers: cors, body: '#EXTM3U\n#EXT-X-MAP:URI="https://media.redgifs.com/part0"\n#EXTINF:1,\nhttps://media.redgifs.com/part1\n#EXT-X-ENDLIST' });
  if (u.pathname === '/part0') return r.fulfill({ headers: cors, body: bytes.subarray(0, 5000) });
  if (u.pathname === '/part1') return r.fulfill({ headers: cors, body: bytes.subarray(5000) });
  if (u.pathname === '/x-mobile.mp4' || (u.pathname === '/x.mp4' && mode === 'whole')) return r.fulfill({ headers: cors, contentType: 'video/mp4', body: bytes });
  return r.fulfill({ status: 403, headers: cors });
});
const button = '#clip-cover-button';
const wait = (page, text) => page.waitForFunction(([b, t]) => new RegExp(t).test(document.querySelector(b).textContent), [button, text], { timeout: 25000 });

const red = await context.newPage();
red.on('pageerror', (e) => ok('no page errors', false, e.message));
await red.goto('https://www.redgifs.com/');
await red.waitForSelector(button);
await red.evaluate(() => scrollTo(0, 720));
await red.click(button);
await wait(red, 'In Betablur');
const app = context.pages().find((p) => p.url().startsWith(base));
ok('opens Betablur and sends the clip on the screen', !!app && await app.evaluate(() => window.__clips.length === 1 && window.__clips[0].file.name === 'secondclip.mp4'));
await app.waitForFunction(() => window.__clips[0].info);
ok('it is the whole file', await app.evaluate(() => window.__clips[0].file.size) === bytes.length);
ok('a worn-out pass is swapped', passes === 2);
mode = 'pieces';
await red.evaluate(() => scrollTo(0, 0));
await red.click(button);
await wait(red, 'Getting|Sending|Opening');
await wait(red, 'In Betablur');
await app.waitForFunction(() => window.__clips.length === 2 && window.__clips[1].info);
ok('works from pieces, in the same page', await app.evaluate(() => window.__clips[1].file.name === 'firstclip.mp4') && context.pages().filter((p) => p.url().startsWith(base)).length === 1);
mode = 'small';
await red.click(button);
await wait(red, 'Getting|Sending|Opening');
await wait(red, 'In Betablur');
ok('falls back to the smaller copy', asked.includes('/x-mobile.mp4'));
mode = 'picture';
await red.click(button);
await wait(red, 'picture');
await red.waitForFunction((b) => document.querySelector(b).textContent === 'Send to Betablur', button, { timeout: 8000 });
mode = 'broken';
await red.click(button);
await wait(red, 'did not work');
ok('failing is explained', true);
await red.waitForFunction((b) => document.querySelector(b).textContent === 'Send to Betablur', button, { timeout: 8000 });
// While it is working, a clip waits its turn.
mode = 'whole';
await app.click('#go');
await red.click(button);
await wait(red, 'In Betablur');
await app.waitForFunction(() => window.__clips.length === 4 && window.__clips[0].state === 'done', null, { timeout: 60000 });
ok('a clip sent while it is working is added', true);

// Dropping in, and Save all
await app.bringToFront();
await app.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 60000 });
await app.evaluate((b) => {
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array(b)], 'dropped.mp4', { type: 'video/mp4' }));
  dt.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
  for (const type of ['dragenter', 'dragover', 'drop']) dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [...bytes]);
await app.waitForFunction(() => window.__clips.length === 5 && window.__clips[4].info);
ok('dropped videos are added, other files are not', await app.evaluate(() => window.__clips[4].file.name === 'dropped.mp4' && !document.body.classList.contains('drop')));
let saves = 0;
app.on('download', () => { saves++; });
await app.click('#save-all');
await app.waitForTimeout(2500);
ok('save all', saves >= 2 && saves === await app.evaluate(() => window.__clips.filter((c) => c.out).length), `${saves}`);
for (const [name, hash] of [['cover', ''], ['find', '#find'], ['button', '#button'], ['settings', '#settings']]) {
  await app.evaluate((h) => { location.hash = h; }, hash);
  await app.waitForTimeout(300);
  await app.screenshot({ path: path.join(outDir, `pc-${name}.png`) });
}
await context.close();

// The bookmark, on a phone without the add-on
const phone = await chromium.launch({ executablePath: chrome });
const small = await phone.newContext({ ...PHONE, permissions: ['clipboard-read', 'clipboard-write'] });
await small.route(/^https:\/\/[^/]*redgifs\.com/, (r) => {
  const u = new URL(r.request().url());
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  if (u.host === 'www.redgifs.com') return r.fulfill({ contentType: 'text/html', body: '<body style="background:#111">' });
  if (u.pathname.endsWith('/auth/temporary')) return r.fulfill({ headers: cors, json: { token: 'p' } });
  if (u.host === 'api.redgifs.com') return r.fulfill({ headers: cors, json: { gif: { type: 1, urls: { hd: 'https://media.redgifs.com/x.mp4' } } } });
  return r.fulfill({ headers: { 'access-control-allow-origin': r.request().headers().origin || '*' }, body: bytes }); // the real one lets any page fetch videos
});
const p = await small.newPage();
await p.goto(`${base}#button`);
await p.waitForFunction(() => document.body.dataset.ready === '1');
await p.click('#copy-button');
await p.waitForFunction(() => /Copied/.test(document.querySelector('#says').textContent));
await p.screenshot({ path: path.join(outDir, 'phone-button.png'), fullPage: true });
const mark = await p.evaluate(() => navigator.clipboard.readText());
ok('the bookmark is copied, short and on one line', mark.startsWith('javascript:') && !/[\r\n%]/.test(mark) && mark.length < 300, `${mark.length} letters`);
// Everything it loads comes from the real address, which serves this copy here.
let away = false;
await small.route(/j0lly02\.github\.io/, (r) => (away ? r.abort() : r.fulfill({ path: path.join(root, new URL(r.request().url()).pathname.replace('/BetaBlur/', '')), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } })));
const real = mark.replace(base, 'https://j0lly02.github.io/BetaBlur/');
await p.goto('https://www.redgifs.com/watch/somePhoneClip');
await p.evaluate(() => {
  window.shared = [];
  navigator.canShare = () => true;
  let first = true; // Chrome wants a fresh tap if fetching took a while
  navigator.share = async ({ url }) => { if (first) { first = false; throw new DOMException('no', 'NotAllowedError'); } window.shared.push(url); };
});
for (let i = 0; i < 2; i++) await p.evaluate((m) => { location.href = m; }, real); // opening it twice does no harm
await p.waitForSelector(button);
ok('only one button', await p.locator(button).count() === 1);
await p.tap(button);
await wait(p, 'Ready');
await p.tap(button);
await wait(p, 'Done');
ok('the phone shares a link to the clip', JSON.stringify(await p.evaluate(() => window.shared)) === JSON.stringify(['https://media.redgifs.com/x.mp4']));
const lands = await small.newPage();
await lands.goto(`${base}?link=${encodeURIComponent('https://media.redgifs.com/x.mp4')}`);
ok('and the app fetches it from that link', await lands.waitForFunction((n) => window.__clips?.length === 1 && window.__clips[0].file.size === n && window.__clips[0].file.name === 'x.mp4', bytes.length, { timeout: 15000 }).then(() => true, () => false));
await lands.waitForTimeout(800);
ok('and shows it on the first page', await lands.evaluate(() => document.body.dataset.page === 'cover' && document.body.classList.contains('has-clips')));
await lands.close();
let told = '';
p.on('dialog', (d) => { told = d.message(); d.dismiss(); });
away = true;
await p.goto('https://www.redgifs.com/watch/other');
await p.evaluate((m) => { location.href = m; }, real);
await p.waitForTimeout(800);
ok('says so when it cannot load', /Betablur button/.test(told), told);
// Whatever a phone does to the letters, it still runs.
away = false;
for (const [how, m] of [['encoded', encodeURI(real)], ['decoded', decodeURIComponent(encodeURI(real))]]) {
  await p.goto('https://www.redgifs.com/watch/other');
  await p.evaluate((x) => { location.href = x; }, m);
  ok(`runs when ${how}`, await p.waitForSelector(button, { timeout: 5000 }).then(() => true, () => false));
}
await phone.close();
server.close();
fs.rmSync(temp, { recursive: true, force: true });
