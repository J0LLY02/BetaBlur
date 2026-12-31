import test from 'node:test';
import assert from 'node:assert/strict';
import { backdropAt, glassAt, sceneOf } from '../js/body.js';

const N = 256;
/** A look at time t: a `shade` grey room with someone (bright red) in the middle. */
const look = (t, shade, more = {}) => {
  const px = new Uint8ClampedArray(N * N * 4);
  const p = new Uint8Array(54 * 96);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) px.set(x > 100 && x < 156 && y > 60 ? [255, 0, 0, 255] : [shade, shade, shade, 255], (y * N + x) * 4);
  for (let y = 22; y < 96; y++) for (let x = 20; x < 34; x++) p[y * 54 + x] = 15 << 4;
  return { t, w: 54, h: 96, p, skin: new Uint8Array(N * N), scene: sceneOf(px, 1080, 1920), ...more };
};
const middle = ({ w, h, rgb }) => [...rgb.slice(((h >> 1) * w + (w >> 1)) * 3, ((h >> 1) * w + (w >> 1)) * 3 + 3)];

test('the room behind her is guessed from what is around her, without her in it', () => {
  const back = backdropAt([look(0, 80), look(0.1, 80)], 0.05);
  assert.deepEqual([back.w, back.h], [54, 96]);
  for (const v of middle(back)) assert.ok(Math.abs(v - 80) < 3, String(v));
});
test('it changes evenly from one look to the next, not in steps', () => {
  const bodies = [look(0, 80), look(0.1, 120)];
  const at = [0, 0.025, 0.05, 0.075, 0.1].map((t) => middle(backdropAt(bodies, t))[0]);
  [80, 90, 100, 110, 120].forEach((want, i) => assert.ok(Math.abs(at[i] - want) < 3, String(at)));
});
test('it never mixes two shots', () => {
  const bodies = [look(0, 80), look(0.1, 200, { cut: true })];
  assert.ok(Math.abs(middle(backdropAt(bodies, 0.05))[0] - 80) < 3);
  assert.ok(Math.abs(middle(backdropAt(bodies, 0.05, 1))[0] - 200) < 3);
});
test('nothing kept of the picture: the caller has to look for itself', () => assert.equal(backdropAt([look(0, 80, { scene: undefined })], 0), null));

test('glass is where the looks around a moment say, weighed by how near they are', () => {
  const bodies = [0, 0.1, 0.2, 0.3].map((t, n) => { const b = look(t, 80); b.skin.fill(((n * 5) << 4) | n); return b; });
  const out = glassAt(bodies, 0.12, { head: false, men: false, boxes: [] });
  const far = [0, 1, 2, 3].map((n) => Math.exp(-((((n * 0.1) - 0.12) / 0.1) ** 2) * 2.2));
  const want = far.reduce((s, f, n) => s + f * (n * 5 + n), 0) / far.reduce((s, f) => s + f) / 15 * 255;
  assert.ok(Math.abs(out[(100 * N + 128) * 4] - want) <= 1, `${out[(100 * N + 128) * 4]} ${want}`);
});
