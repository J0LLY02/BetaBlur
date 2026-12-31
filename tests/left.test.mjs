import test from 'node:test';
import assert from 'node:assert/strict';
import { createLeft, inWords } from '../js/left.js';

const past = [{ style: 'glass', length: 10, took: 40, steps: { finding: 4, outlines: 24, saving: 12 } }];
/** Runs clips that really take `real` s for each step, and says what was promised against what was true. */
const run = (list, real, before) => {
  let now = 0;
  const left = createLeft(() => before, () => now * 1000);
  const total = list.length * real.reduce((s, [, t]) => s + t, 0);
  const said = [];
  list.forEach((_, index) => {
    for (const [stage, t] of real) for (let i = 0; i <= t * 5; i++) { said.push([total - now, left(list, index, stage, i / (t * 5))]); if (i < t * 5) now += 0.2; }
  });
  return said;
};
const glass = [['find', 4], ['body', 24], ['export', 12]];

test('right from the start once it has seen clips like this', () => {
  for (const [truth, said] of run([{ length: 10, style: 'glass' }], glass, past)) assert.ok(Math.abs(said - truth) < 3, `${truth} ${said}`);
});
test('counts the clips still waiting too', () => {
  const said = run([{ length: 10, style: 'glass' }, { length: 10, style: 'glass' }, { length: 10, style: 'glass' }], glass, past);
  assert.ok(Math.abs(said[0][1] - 120) < 5, String(said[0][1]));
  for (const [truth, s] of said) assert.ok(Math.abs(s - truth) < 8, `${truth} ${s}`);
});
test('a slower phone than last time: it comes round to the truth', () => {
  const said = run([{ length: 10, style: 'glass' }], glass.map(([s, t]) => [s, t * 2]), past);
  for (const [truth, s] of said.filter(([t]) => t < 40)) assert.ok(Math.abs(s - truth) < 14, `${truth} ${s}`);
});
test('the first clip ever: says nothing until it can tell, then is about right', () => {
  const said = run([{ length: 10, style: 'pixelate' }], [['make', 30]], []);
  assert.equal(said[0][1], null);
  for (const [truth, s] of said.filter(([t]) => t < 20)) assert.ok(Math.abs(s - truth) < 3, `${truth} ${s}`);
});
test('work done beforehand does not make the rest look quick', () => {
  const said = run([{ length: 10, style: 'glass' }], glass.slice(1), past);
  for (const [truth, s] of said) assert.ok(Math.abs(s - truth) < 3, `${truth} ${s}`);
});
test('a long video carried on from halfway', () => {
  let now = 0;
  const left = createLeft(() => [], () => now * 1000);
  let s;
  for (; now < 60; now++) s = left([{ length: 600, style: 'pixelate' }], 0, 'long', 0.5 + now / 400);
  assert.ok(Math.abs(s - 145) < 20, String(s));
});
test('in words', () => {
  assert.deepEqual([null, 4, 31, 70, 170, 4000, 7300].map(inWords), ['Working out how long this takes', 'Nearly done', 'About 40 seconds left', 'About 1 minute left', 'About 3 minutes left', 'About 1 hour 7 minutes left', 'About 2 hours 2 minutes left']);
});
