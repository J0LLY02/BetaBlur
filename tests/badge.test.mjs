import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeBox, hasMark, linesOf, nameOf } from '../js/badge.js';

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
test('a name can be typed or pasted any way', () => {
  for (const typed of ['some_one', '@some_one', ' some_one ', 'https://www.redgifs.com/users/some_one', 'https://x.com/some_one?s=21', 'x.com/@some_one#top']) assert.equal(nameOf(typed), 'some_one', typed);
  assert.equal(nameOf(''), '');
  assert.equal(nameOf('<b>a b'), 'bab');
  assert.ok(nameOf('a'.repeat(99)).length <= 30);
});
test('a clip has a mark with a logo, a name, or both', () => {
  assert.deepEqual(linesOf({ redgifs: 'one', xname: 'two' }), ['RedGIFs: one', 'X: @two']);
  assert.deepEqual(linesOf({ redgifs: '', xname: 'two' }), ['X: @two']);
  assert.ok(hasMark({ logo: false, redgifs: 'one', xname: '' }) && hasMark({ logo: true, redgifs: '', xname: '' }) && !hasMark({ logo: false, redgifs: '', xname: '' }));
});
