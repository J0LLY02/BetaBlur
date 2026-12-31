import test from 'node:test';
import assert from 'node:assert/strict';
import { between, greys } from '../js/motion.js';

const N = 256;
/** A patterned square of skin at x, y on a patterned wall. */
function scene(x0, y0, bright = 0) {
  const px = new Uint8ClampedArray(N * N * 4);
  const person = new Float32Array(N * N);
  const skin = new Uint8Array(N * N);
  const tone = (a, b) => ((Math.sin(a * 0.31) + Math.sin(b * 0.23 + a * 0.05)) * 25);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const her = x >= x0 && x < x0 + 70 && y >= y0 && y < y0 + 90;
      px.fill((her ? 180 + tone(x - x0, y - y0) : 70 + tone(x + 40, y)) + bright, i * 4, i * 4 + 3);
      if (her) { person[i] = 1; skin[i] = 0xf0; }
    }
  }
  return { px, person, head: new Float32Array(N * N), skin, greys: greys(px) };
}
const agree = (a, b) => {
  let both = 0;
  let either = 0;
  for (let i = 0; i < N * N; i++) {
    const p = a[i] >> 4 > 6;
    const q = b[i] >> 4 > 6;
    if (p && q) both++;
    if (p || q) either++;
  }
  return both / either;
};

test('follows her between two looks', () => {
  const now = scene(92, 86);
  const got = between(scene(80, 80), scene(104, 92), now.greys, 0.5);
  assert.ok(got.lost < 0.3, `lost ${got.lost}`);
  assert.ok(agree(got.skin, now.skin) > 0.93, `agree ${agree(got.skin, now.skin)}`);
});
test('goes by the look that fits', () => {
  const now = scene(80, 80);
  const got = between(scene(80, 80), scene(150, 120, 60), now.greys, 0.5);
  assert.ok(agree(got.skin, now.skin) > 0.9);
});
test('says so when it cannot follow', () => {
  const now = scene(80, 80);
  for (let i = 0; i < N * N; i++) now.px.fill((i * 7919) % 255, i * 4, i * 4 + 3);
  assert.ok(between(scene(80, 80), scene(82, 80), greys(now.px), 0.5).lost > 0.5);
});
