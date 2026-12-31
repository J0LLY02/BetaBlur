import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { addSecond } from '../js/covers.js';

test('the add-on to download is the one in the folder', () => {
  const zip = new URL('../extension/betablur-button.zip', import.meta.url);
  const before = fs.readFileSync(zip);
  execFileSync('python3', [new URL('zip.py', import.meta.url).pathname]);
  assert.ok(before.equals(fs.readFileSync(zip)), 'run python3 tests/zip.py');
});
test('two looks are joined, and the surer one counts', () => {
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
  const dets = addSecond([{ c: 3, s: 0.3, ...box }, { c: 1, s: 0.9, ...box }], [{ c: 3, s: 0.6, ...box, x: 0.11 }, { c: 1, s: 0.5, ...box }, { c: 3, s: 0.4, ...box, x: 0.7 }]);
  assert.deepEqual(dets.map((d) => [d.c, d.s, d.x]), [[3, 0.6, 0.11], [1, 0.9, 0.1], [3, 0.4, 0.7]]);
});
