// Runs the real site in Chrome on clips from your disk.
// node tests/browser.mjs <chrome> <outDir> <gpu|wasm> <settings json> <clip>...
import { device } from './phone.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const [chrome, outDir, mode, json, ...files] = process.argv.slice(2);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png' };
const server = http.createServer((q, r) => { // served from a sub-folder, like GitHub Pages
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/clip-cover\//, '');
  const f = path.join(root, p || 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream', 'content-length': fs.statSync(f).size });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const base = `http://localhost:${server.address().port}/clip-cover/`;
const browser = await chromium.launch({ executablePath: chrome, args: mode === 'gpu' ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'] : ['--disable-features=WebGPU', '--disable-webgpu'] });
const page = await browser.newPage(device);
const outside = [];
page.context().on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('blob:')) outside.push(r.url()); });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console:', m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
if (json !== '{}') await page.addInitScript((s) => { localStorage['clip-cover-settings'] ??= s; }, json);
await page.goto(base);
await page.setInputFiles('#files', files);
await page.waitForFunction(() => !document.querySelector('#go').disabled);
const start = Date.now();
await page.click('#go');
await page.waitForFunction(() => document.querySelector('#go').textContent !== 'Stop', null, { timeout: 900000 });
console.log(`took ${((Date.now() - start) / 1000).toFixed(1)}s`);
const alerts = await page.$$eval('.alert pre', (n) => n.map((x) => x.textContent));
alerts.forEach((a) => console.log(a));
fs.mkdirSync(outDir, { recursive: true });
const links = await page.$$('a[download]');
for (const a of links) {
  const [d] = await Promise.all([page.waitForEvent('download'), a.click()]);
  await d.saveAs(path.join(outDir, d.suggestedFilename()));
}
console.log(JSON.stringify(await page.evaluate(() => window.__clips.map((c) => ({ name: c.file.name, ...c.result, status: c.status.textContent })))));
console.log('requests to other sites:', outside.length, outside);
if (process.env.HOOK) await (await import(path.resolve(process.env.HOOK))).default({ page, outDir, base });
await browser.close();
server.close();
process.exitCode = alerts.length || outside.length || links.length !== files.length ? 1 : 0;
