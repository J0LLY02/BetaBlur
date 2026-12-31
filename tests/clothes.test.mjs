import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, LABELS, boxesAt, makePlan } from '../js/covers.js';

const id = (name) => LABELS.indexOf(name);
const TOP = id('FEMALE_BREAST_COVERED');
const BARE = id('FEMALE_BREAST_EXPOSED');
const top = (s = 0.7) => ({ c: TOP, s, x: 0.3, y: 0.3, w: 0.3, h: 0.2 });
const cleavage = (s = 0.3) => ({ c: BARE, s, x: 0.36, y: 0.3, w: 0.16, h: 0.1 }); // smaller than her top
const look = (what, n = 60) => Array.from({ length: n }, (_, i) => ({ t: i / 12, dets: what(i) }));
const covered = (frames, more = {}) => {
  const s = { ...structuredClone(DEFAULTS), ...more };
  const { tracks } = makePlan(frames, s);
  return frames.filter((f) => boxesAt(tracks, f.t, s).some((b) => b.part === 'breasts')).length;
};

for (const style of ['pixelate', 'blur', 'black']) {
  test(`${style}: cleavage in a top is left alone`, () => {
    assert.equal(covered(look((i) => (i % 3 ? [top()] : [top(), cleavage()])), { style }), 0);
  });
}

test('one odd look is not enough when she is clearly dressed around it', () => {
  assert.equal(covered(look((i) => (i === 30 ? [cleavage(0.35)] : [top()]))), 0);
});

test('a top coming off is covered, from the first faint look', () => {
  const frames = look((i) => (i < 30 ? [top()] : i < 34 ? [top(0.6), cleavage(0.3)] : [cleavage(0.7)]));
  assert.ok(covered(frames) >= 30);
});

test('faint looks stay covered while something clearly bare is near', () => {
  const frames = look((i) => (i === 30 || i === 31 ? [cleavage(0.7)] : [top(0.5), cleavage(0.3)]));
  assert.ok(covered(frames) >= 12);
});

test('one glitch, however sure, does not spoil it', () => {
  const frames = look((i) => (i === 30 ? [cleavage(0.75)] : i % 3 ? [top()] : [top(), cleavage(0.3)]));
  assert.equal(covered(frames), 0);
});

test('a real flash is covered throughout, with a little either side', () => {
  const frames = look((i) => (i >= 30 && i < 32 ? [cleavage(0.6)] : [top()]));
  assert.ok(covered(frames) >= 8);
});

test('a glitch next to anything less than clearly dressed is covered', () => {
  assert.ok(covered(look((i) => (i === 30 ? [cleavage(0.6)] : i === 31 ? [top(0.35)] : [top()]))) > 0);
});

test('a short faint flash stays covered', () => {
  assert.ok(covered(look((i) => (i >= 30 && i < 34 ? [cleavage(0.35)] : [top()]))) >= 4);
});

test('not sure either way: covered', () => {
  const frames = look(() => [top(0.3), cleavage(0.3)]);
  assert.equal(covered(frames), frames.length);
});

test('clothed breasts are still covered when that is asked for', () => {
  const frames = look((i) => (i % 3 ? [top()] : [top(), cleavage()]));
  const s = structuredClone(DEFAULTS);
  s.parts['breasts-c'] = true;
  const { tracks } = makePlan(frames, s);
  assert.ok(frames.every((f) => boxesAt(tracks, f.t, s).length));
});

test('a dressed woman says nothing about a bare one beside her', () => {
  const other = { c: BARE, s: 0.75, x: 0.7, y: 0.3, w: 0.2, h: 0.15 };
  assert.ok(covered(look((i) => (i === 30 ? [top(), other] : [top()]))) >= 8);
  assert.ok(covered(look((i) => (i % 6 ? [top()] : [top(), { ...other, s: 0.45 }]))) >= 50);
});

const face = { c: id('FACE_FEMALE'), s: 0.8, x: 0.4, y: 0.05, w: 0.15, h: 0.15 };
test('a faint blip on someone in a jumper, with nothing like it around, is left alone', () => {
  assert.equal(covered(look((i) => (i === 30 ? [face, cleavage(0.33)] : [face]))), 0);
});

test('a blip counts if there is a trace of it before or after, or she was not in view', () => {
  assert.ok(covered(look((i) => (i === 30 ? [face, cleavage(0.33)] : i === 32 ? [face, cleavage(0.07)] : [face]))) > 0);
  assert.ok(covered(look((i) => (i === 30 ? [face, cleavage(0.33)] : i < 30 ? [] : [face]))) > 0);
  assert.ok(covered(look((i) => (i === 30 ? [face, cleavage(0.5)] : [face]))) > 0);
});

// A tie: the same place looks as bare as it looks dressed.
const tie = (b = 0.5, t = 0.45) => [top(t), { ...top(), c: BARE, s: b }];
test('a tie goes by how she looks when it is clear', () => {
  assert.equal(covered(look((i) => (i < 28 ? tie(0.6) : [top()]))), 0);
  assert.equal(covered(look((i) => (i < 30 ? [top()] : tie(0.6)))), 0);
});

test('a tie is covered when nothing clearer is seen, or it is clearly bare elsewhere', () => {
  const all = look(() => tie());
  assert.equal(covered(all), all.length);
  assert.ok(covered(look((i) => (i < 20 ? [top()] : i < 40 ? tie() : [cleavage(0.7)]))) >= 40);
});

test('a tie in another shot, or on someone else, is covered', () => {
  const tiny = (k) => Float32Array.from({ length: 256 }, (_, i) => 40 + (k === 1 ? i % 16 : 15 - (i % 16)) * 12);
  const cut = look((i) => (i < 36 ? [top()] : tie())).map((f, i) => ({ ...f, tiny: tiny(i < 36 ? 1 : 7) }));
  assert.ok(covered(cut) >= 24);
  assert.equal(covered(cut.map(({ tiny: _, ...f }) => f)), 0); // the same without the cut
  const far = () => tie().map((d) => ({ ...d, x: 0.72, w: 0.2 }));
  const both = look((i) => [{ ...top(), x: 0.05, w: 0.2 }, ...(i % 2 ? far() : [])]);
  assert.equal(covered(both), both.length);
});

test('high sensitivity covers a tie whatever the rest looks like', () => {
  assert.ok(covered(look((i) => (i < 28 ? tie(0.6) : [top()])), { sensitivity: 80 }) >= 28);
});

test('one sure look covers its own moment, not the seconds around it', () => {
  const n = covered(look((i) => (i === 59 ? [{ ...cleavage(0.67) }] : i > 40 ? tie() : [top()])));
  assert.ok(n >= 1 && n <= 8, `${n}`);
});
