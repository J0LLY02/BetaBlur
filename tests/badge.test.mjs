import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeBox } from '../js/badge.js';

test('the logo stays inside the picture, small, whatever its shape and place', () => {
  for (const [W, H] of [[1080, 1920], [1920, 1080], [480, 854], [720, 720], [200, 1000]]) {
    for (const logoX of [0, 0.5, 1]) for (const logoY of [0, 0.3, 1]) {
      const { x, y, w, h } = badgeBox(W, H, { logoX, logoY });
      assert.ok(x > 0 && y > 0 && x + w < W && y + h < H);
      assert.ok(w * h < 0.03 * W * H);
    }
  }
  const [left, right] = [0, 1].map((logoX) => badgeBox(1080, 1920, { logoX, logoY: 0 }));
  assert.equal(left.x, 1080 - right.x - right.w);
});
