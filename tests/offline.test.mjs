import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const at = (f) => new URL(`../${f}`, import.meta.url);
test('everything the app needs to open is kept for when there is no internet', () => {
  const kept = [.../const SMALL = \[([\s\S]*?)\];/.exec(fs.readFileSync(at('sw.js'), 'utf8'))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of kept) assert.ok(f === './' || fs.existsSync(at(f)), `${f} is not there any more`);
  const needed = fs.readdirSync(at('js')).filter((f) => f !== 'phone-button.js').map((f) => `js/${f}`); // that one runs on RedGIFs
  for (const f of needed) assert.ok(kept.includes(f), `${f} is missing from SMALL in sw.js`);
});
test('every script the page loads first is really one it uses', () => {
  const page = fs.readFileSync(at('index.html'), 'utf8');
  for (const [, f] of page.matchAll(/modulepreload" href="([^"]+)"/g)) assert.ok(fs.existsSync(at(f)), f);
});
