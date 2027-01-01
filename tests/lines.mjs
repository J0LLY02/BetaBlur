// The lines for the block bar: node tests/lines.mjs <chrome> <screenshot.png>
import { device } from './phone.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(import.meta.dirname, '..');
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css' };
const server = http.createServer((q, r) => {
  const f = path.join(root, new URL(q.url, 'http://x').pathname.slice(1) || 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const ok = (name, pass, note = '') => { console.log(pass ? 'PASS' : 'FAIL', name, note); if (!pass) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: process.argv[2] });
const page = await browser.newPage(device);
page.on('pageerror', (e) => ok('no page errors', false, e.message));
const open = async () => { await page.goto(`http://localhost:${server.address().port}/#style`); await page.reload(); await page.waitForFunction(() => document.body.dataset.ready === '1'); };
await open();
await page.click('text=Block bar');
await page.selectOption('#message', 'SHE HOLDS THE KEY');
const orders = [];
for (let i = 0; i < 12; i++) {
  await page.tap('#message');
  await page.waitForTimeout(80);
  orders.push(await page.evaluate(() => ({
    first: [...document.querySelector('#message').children].slice(0, 2).map((o) => o.textContent).join(),
    groups: [...document.querySelectorAll('#message optgroup')].map((g) => g.label).join(', '),
    lines: [...document.querySelectorAll('#message optgroup')].map((g) => g.label + [...g.children].map((o) => o.value).join('|')).sort().join(),
    value: document.querySelector('#message').value,
  })));
  await page.keyboard.press('Escape');
}
ok('your own comes first', orders.every((o) => o.first === 'Write my own,No words'));
ok('a different group on top every time', orders.every((o, i) => !i || o.groups.split(',')[0] !== orders[i - 1].groups.split(',')[0]), orders.slice(0, 4).map((o) => o.groups).join(' / '));
ok('each group keeps its lines', new Set(orders.map((o) => o.lines)).size === 1);
ok('seven full groups, no line twice, all short enough for a bar', await page.evaluate(() => {
  const g = [...document.querySelectorAll('#message optgroup')];
  const lines = g.flatMap((n) => [...n.children].map((o) => o.value));
  return g.length === 7 && g.every((n) => n.children.length >= 10) && new Set(lines).size === lines.length && lines.every((l) => l.length <= 30);
}));
ok('the chosen line stays chosen', orders.every((o) => o.value === 'SHE HOLDS THE KEY'));
await open();
ok('and after reopening', await page.inputValue('#message') === 'SHE HOLDS THE KEY');
await page.evaluate(() => { const s = JSON.parse(localStorage['clip-cover-settings']); s.message = 'KEEP DREAMING'; localStorage['clip-cover-settings'] = JSON.stringify(s); });
await open();
ok('a line that was taken out is kept as your own', await page.inputValue('#message') === 'own' && await page.inputValue('#own') === 'KEEP DREAMING');
await page.selectOption('#message', 'own');
await page.fill('#own', 'MY WORDS');
await page.tap('#message');
await page.keyboard.press('Escape');
await open();
ok('your own words are kept', await page.inputValue('#message') === 'own' && await page.inputValue('#own') === 'MY WORDS');
if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
await browser.close();
server.close();
