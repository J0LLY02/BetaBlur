import test from 'node:test';
import assert from 'node:assert/strict';
import { createStrays, findStrays } from '../js/strays.js';

const N = 256;
const SKIN = [200, 150, 130];
/** She stands on the left. `bits`: [x0, y0, x1, y1, colour] that the outline does not see. */
const look = (bits = []) => {
  const px = new Uint8ClampedArray(N * N * 4);
  const person = new Float32Array(N * N);
  const skin = new Uint8Array(N * N);
  const box = (x0, y0, x1, y1, colour, hers) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { px.set([...colour, 255], (y * N + x) * 4); person[y * N + x] = hers; skin[y * N + x] = hers * 15 << 4; } };
  box(0, 0, N, N, [150, 140, 125], 0);
  box(40, 40, 120, N, SKIN, 1);
  for (const b of bits) box(...b, 0);
  return { px, person, skin };
};
const HAND = [120, 100, 150, 112, SKIN];
const run = (looks, him = null) => {
  const strays = createStrays();
  const bodies = looks.map(({ px, person, skin }, n) => {
    const body = { w: N, h: N, p: Uint8Array.from(person, (v) => v * 15 << 4), him, skin: skin.slice() };
    strays.add(n / 10, body, px, person, skin);
    return body;
  });
  strays.end();
  return bodies;
};
const at = (x, y) => y * N + x;

test('a hand the outline misses is put back', () => {
  const bodies = run(Array.from({ length: 30 }, (_, i) => look(i === 15 ? [HAND] : [])));
  assert.ok(bodies[15].skin[at(135, 106)] >> 4 > 8 && bodies[15].p[at(135, 106)] >> 4 > 8);
  assert.equal(bodies[14].skin[at(135, 106)], 0);
});
test('a wall of her colour beside her is there without her too', () => {
  const bodies = run(Array.from({ length: 30 }, () => look([HAND])));
  assert.ok(bodies.every((b) => b.skin[at(135, 106)] === 0));
});
test('what does not touch her, or has another colour, is left', () => {
  assert.equal(findStrays(...Object.values(look([[160, 100, 190, 112, SKIN]]))).length, 0);
  assert.equal(findStrays(...Object.values(look([[120, 100, 150, 112, [160, 40, 20]]]))).length, 0);
  assert.equal(findStrays(...Object.values(look([HAND]))).length, 1);
});
test('a hand beside him is his', () => {
  const bodies = run(Array.from({ length: 30 }, (_, i) => look(i === 15 ? [HAND] : [])), new Uint8Array(N * N).fill(1));
  assert.equal(bodies[15].p[at(135, 106)], 0);
});
