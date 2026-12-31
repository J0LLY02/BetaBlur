// A clip that was picked must reach the first page, whatever happens while the phone's own picker is on top.
// node tests/picking.mjs <chrome> <clip>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { device } from './phone.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const [chrome, clip] = process.argv.slice(2);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', mp4: 'video/mp4' };
let newer = false; // a new version is out
let slow = 0; // ms the version check takes
const server = http.createServer(async (q, r) => {
  const url = new URL(q.url, 'http://x');
  if (url.pathname === '/test-clip.mp4') { r.writeHead(200, { 'content-type': types.mp4 }); fs.createReadStream(clip).pipe(r); return; }
  const f = path.join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  if (url.search === '?check=1') {
    const out = newer;
    await new Promise((ok) => { setTimeout(ok, slow); });
    if (out) { r.writeHead(200, { 'content-type': types.js }).end("VERSION = '99.0.0'"); return; }
  }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: chrome, args: ['--disable-features=WebGPU', '--disable-webgpu'] });
const ok = (name, pass, note = '') => { console.log(pass ? 'PASS' : 'FAIL', name, note); if (!pass) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function open(how = () => {}) {
  newer = false; slow = 0;
  const page = await (await browser.newContext(device)).newPage();
  page.on('pageerror', (e) => ok('no errors', false, e.message));
  // Android's file list: `window.__pick(what)` answers it.
  await page.addInitScript(() => {
    window.showOpenFilePicker = () => new Promise((yes, no) => {
      window.__pick = (what, ms = 0) => {
        if (what !== 'clip') { no(new DOMException('The user aborted a request.', what)); return; }
        yes([{ getFile: async () => { const b = await (await fetch('/test-clip.mp4')).blob(); await new Promise((r) => { setTimeout(r, ms); }); return new File([b], 'picked.mp4', { type: 'video/mp4' }); } }]);
      };
    });
  });
  how();
  await page.goto(base);
  return page;
}
const hide = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const cards = (page) => page.locator('#clips li').count();
const said = async (page) => `${await page.textContent('#says')} ${(await page.locator('.alert p').allTextContents()).join(' ')}`.trim();

{ // the check that ran as the app opened answers while the picker is up
  const page = await open(() => { newer = true; slow = 1200; });
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pick')]);
  await hide(page, true);
  await wait(2000);
  await picker.setFiles(clip).catch(() => {});
  await hide(page, false).catch(() => {});
  await wait(1200);
  ok('a new version does not throw away the picker', await cards(page) === 1, `${await cards(page)} clips`);
  ok('and is offered instead', await page.locator('#update').isVisible());
}
{ // coming back runs the check too, and the clip can arrive just after
  const page = await open();
  await wait(300);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pick')]);
  await hide(page, true);
  newer = true;
  await hide(page, false);
  await wait(700);
  await picker.setFiles(clip).catch(() => {});
  await wait(1200);
  ok('Choose clips: a clip that arrives after a new version is found is kept', await cards(page) === 1, `${await cards(page)} clips`);
}
{
  const page = await open();
  await wait(300);
  await page.click('#recent');
  await hide(page, true);
  newer = true;
  await hide(page, false);
  await page.evaluate(() => window.__pick('clip', 700));
  await wait(2200);
  ok('Recent downloads: the same', await cards(page) === 1, `${await cards(page)} clips`);
}
{ // a big clip the phone is slow to hand over
  const page = await open();
  await page.click('#recent');
  await page.evaluate(() => window.__pick('clip', 2500));
  await wait(900);
  ok('says so while the phone hands a clip over', /Getting/.test(await said(page)), await said(page) || 'nothing on screen');
  await wait(2400);
  ok('and then it is there', await cards(page) === 1 && !/Getting/.test(await said(page)), await said(page));
}
{ // the phone answers before the page is back on screen, and the clip takes a long time
  const page = await open();
  await page.click('#recent');
  await hide(page, true);
  await page.evaluate(() => window.__pick('clip', 12000));
  await wait(100);
  await hide(page, false);
  await wait(10600);
  ok('a slow clip is never called missing', /Getting/.test(await said(page)), await said(page) || 'nothing on screen');
  await wait(2000);
  ok('and it arrives', await cards(page) === 1);
}
{ // Chrome gives the same answer for backing out and for some failures
  const page = await open();
  await page.click('#recent');
  await page.evaluate(() => window.__pick('AbortError'));
  await wait(200);
  ok('Recent downloads: says when no clip came back', /No clip/.test(await said(page)), await said(page) || 'nothing on screen');
  await page.evaluate(() => document.querySelector('#files').dispatchEvent(new Event('cancel', { bubbles: true })));
  ok('Choose clips: says when no clip came back', /No clip/.test(await said(page)), await said(page) || 'nothing on screen');
}
{ // Android closes the page to make room for the picker, and Chrome opens it again
  const page = await open();
  await Promise.all([page.waitForEvent('filechooser'), page.click('#pick')]);
  await hide(page, true);
  await page.reload();
  await wait(300);
  ok('says when the phone closed the app during picking', /closed/.test(await said(page)), await said(page) || 'nothing on screen');
  await page.reload();
  await wait(300);
  ok('but only once', !await said(page), await said(page));
}
await browser.close();
server.close();
