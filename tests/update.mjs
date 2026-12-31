// Checks that a phone holding an old version gets the new one.
// node tests/update.mjs <chrome> <old folder> <new folder>
// The server allows files to be kept for 10 minutes, as GitHub Pages does.
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [chrome, before, after] = process.argv.slice(2);
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
let root = before;
const server = createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html');
  try {
    const body = await readFile(root + path);
    r.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
  } catch { r.writeHead(404).end(); }
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(await mkdtemp(`${tmpdir()}/update-`), { executablePath: chrome });
const page = await ctx.newPage();
const state = () => page.evaluate(async () => ({
  back: getComputedStyle(document.body).backgroundColor,
  eyes: /Eyes only/.test(document.body.textContent),
  version: (await import('./js/app.js')).VERSION,
}));
await page.goto(url);
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForTimeout(500);
await page.goto(url); // now looked after by the service worker
await page.waitForTimeout(500);
console.log('old      ', JSON.stringify(await state()));
root = after;
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // come back to the open page
await page.waitForTimeout(2500);
console.log('came back', JSON.stringify(await state()));
for (const n of [1, 2]) {
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitForTimeout(2500);
  console.log(`reopen ${n} `, JSON.stringify(await state()));
}
// The page was left open, and only its pages are moved between.
if (process.argv[5]) {
  root = process.argv[5];
  await page.click('#tabs a:text-is("Find")');
  await page.click('a.row[href="#button"]');
  await page.waitForTimeout(2500);
  console.log('moved page', JSON.stringify(await state()), await page.evaluate(() => document.body.dataset.page));
}
await ctx.close();
server.close();
