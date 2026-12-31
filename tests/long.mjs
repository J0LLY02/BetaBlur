// Covers a whole video longer than 90 seconds, closing the page part way to see that it carries on.
// node tests/long.mjs <chrome> <outDir> <long video> [settings json]
import { COMPUTER } from './phone.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const [chrome, out, file, json = '{}'] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..');
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json' };
const server = http.createServer((q, r) => {
  const f = path.join(root, new URL(q.url, 'http://x').pathname.slice(1) || 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: chrome });
const page = await browser.newPage(COMPUTER);
page.on('pageerror', (e) => { console.log('FAIL pageerror', e.message); process.exitCode = 1; });
if (json !== '{}') await page.addInitScript((s) => { localStorage['clip-cover-settings'] ??= s; }, json);
const ok = (name, pass, note = '') => { console.log(pass ? 'PASS' : 'FAIL', name, note); if (!pass) process.exitCode = 1; };
const status = () => page.textContent('.status');
const parts = () => page.evaluate(async () => {
  const all = [];
  const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('parts', { create: true });
  for await (const [, d] of top.entries()) for await (const n of d.keys()) if (/^\d+-/.test(n)) all.push(n);
  return all.length;
});
const add = async () => {
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.setInputFiles('#files', file);
  await page.waitForFunction(() => /long\./.test(document.querySelector('.status')?.textContent));
};
const reach = async (n) => { while (await parts() < n) await page.waitForTimeout(200); };
const began = Date.now();
await add();
await page.click('text=Cover all of it');
ok('ready to go', await page.isEnabled('#go'), await status());
await page.click('#go');
await reach(1);
await page.click('#go');
await page.waitForFunction(() => /^Stopped at/.test(document.querySelector('.status').textContent), null, { timeout: 30000 });
ok('stopping says where it got to', true, await status());
await page.click('#go');
await reach(2);
await page.screenshot({ path: `${out}/long.png` });
await add(); // the page closes in the middle
ok('it knows what was done', /\d+% was done last time/.test(await status()) && await parts() >= 2, await status());
await page.click('text=Carry on');
await page.waitForFunction(() => document.querySelector('.clip-body a[download]') || document.querySelector('.clip-body .alert'), null, { timeout: 600000 });
ok('covered', /^Done/.test(await status()), `${await status()} after ${Math.round((Date.now() - began) / 1000)} s ${await page.locator('.clip-body .alert pre').allTextContents()}`);
ok('nothing is left behind', await parts() === 0);
console.log(JSON.stringify(await page.evaluate(() => { const { info, covered, count, soundLost, soundOdd } = window.__clips[0].result || {}; return { info, covered, count, soundLost, soundOdd }; })));
const [d] = await Promise.all([page.waitForEvent('download'), page.click('a[download]')]);
await d.saveAs(`${out}/long.mp4`);
await browser.close();
server.close();
