import test from 'node:test';
import assert from 'node:assert/strict';
import { rushed } from '../js/motion.js';

const N = 256;
const picture = (x0, side, light = 90) => {
  const g = new Uint8ClampedArray(N * N * 4).fill(light);
  for (let y = 100; y < 100 + side; y++) for (let x = x0; x < x0 + side; x++) g.fill(220, (y * N + x) * 4, (y * N + x) * 4 + 3);
  return g;
};

test('an arm that jumps to another place is fast', () => assert.equal(rushed(picture(40, 60), picture(120, 60)), true));
test('a slow hand is not', () => assert.equal(rushed(picture(40, 30), picture(43, 30)), false));
test('nor is a hand: looking twice is slow, so only for something as big as an arm', () => assert.equal(rushed(picture(40, 30), picture(90, 30)), false));
test('neither is a small thing, or a change of light', () => {
  assert.equal(rushed(picture(40, 6), picture(90, 6)), false);
  assert.equal(rushed(picture(40, 30, 90), picture(40, 30, 100)), false);
});
test('a hand that jumps is enough to look again instead of guessing, a slow one is not', () => {
  assert.equal(rushed(picture(40, 40), picture(90, 40), 30), true);
  assert.equal(rushed(picture(40, 40), picture(43, 40), 30), false);
});
