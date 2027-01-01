import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, boxesAt } from '../js/covers.js';
import { STYLE_PRESETS, presetOn, withStyle } from '../js/presets.js';

const points = [0, 1].map((t) => ({ t, cx: 0.5, cy: 0.5, w: 0.2, h: 0.1 }));
const tracks = ['breasts', 'bum', 'bum-c'].map((part) => ({ part, points }));
const S = { ...structuredClone(DEFAULTS), style: 'black', cover: 150, barCover: 80, bar: { ...DEFAULTS.bar, bum: false } };
const widths = (s) => boxesAt(tracks, 0, s).map((b) => +(b.w / 0.2).toFixed(3));

test('bars go by their own size, and what is pixelated by the other', () => assert.deepEqual(widths(S), [0.8, 1.5, 1.5]));
test('other styles, and reverse, only have the one size', () => {
  for (const style of ['pixelate', 'blur', 'solid']) assert.deepEqual(widths({ ...S, style }), [1.5, 1.5, 1.5]);
  assert.deepEqual(widths({ ...S, reverse: true }), [1.5, 1.5, 1.5]);
});
test('settings from before, with one size, use it for both', () => {
  const { barCover, ...old } = S;
  assert.deepEqual(widths(old), [1.5, 1.5, 1.5]);
});
test('picking Block bar puts both at their best, other styles leave the bar size be', () => {
  const s = withStyle(S, 'black');
  assert.deepEqual([s.cover, s.barCover], [130, 130]);
  const black = STYLE_PRESETS.find((p) => p.set.style === 'black');
  assert.ok(presetOn(s, black) && !presetOn({ ...s, barCover: 90 }, black));
  assert.equal(withStyle(S, 'blur').barCover, 80);
});
