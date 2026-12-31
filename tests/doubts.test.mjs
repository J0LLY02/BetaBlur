import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, LABELS, boxesAt, makePlan, markAt, needsEyes } from '../js/covers.js';
import { findDoubts, sameDoubt } from '../js/doubts.js';

const c = (l) => LABELS.indexOf(l);
const det = (label, s, x = 0.4, y = 0.4) => ({ c: c(label), s, x, y, w: 0.2, h: 0.2 });
const line = (n, make, tiny = () => undefined) => Array.from({ length: n }, (_, i) => ({ t: i / 10, dets: make(i / 10), tiny: tiny(i / 10) }));
const S = structuredClone(DEFAULTS);
const doubts = (frames, s = S, manual = []) => findDoubts(frames, makePlan(frames, s), s, manual);

test('asks about something half seen, and the answer covers it', () => {
  const frames = line(40, (t) => (t > 1 && t < 2 ? [det('BUTTOCKS_EXPOSED', 0.14, 0.2 + t * 0.2)] : []));
  const found = doubts(frames);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'seen');
  const mark = { mode: 'cover', ...found[0] };
  const at = markAt(mark, 1.5);
  assert.ok(at.x <= 0.5 && at.x + at.w >= 0.7);
  assert.equal(doubts(frames, S, [mark]).length, 0);
  assert.ok(sameDoubt(found[0], doubts(frames)[0]));
});
test('stays quiet about what is covered, dressed, unticked or clearly his', () => {
  assert.equal(doubts(line(20, () => [det('BUTTOCKS_EXPOSED', 0.8)])).length, 0);
  assert.equal(doubts(line(20, () => [det('BUTTOCKS_EXPOSED', 0.12), det('BUTTOCKS_COVERED', 0.7)])).length, 0);
  assert.equal(doubts(line(20, () => [det('FEET_EXPOSED', 0.15)])).length, 0);
  assert.equal(doubts(line(20, () => [det('FEMALE_BREAST_EXPOSED', 0.12), { ...det('MALE_BREAST_EXPOSED', 0.8), male: true, sure: true }])).length, 0);
});
test('asks when a cover stops while the shot goes on, but not when it leaves or the shot ends', () => {
  const seen = (x) => (t) => (t < 1 ? [det('BUTTOCKS_EXPOSED', 0.8, x)] : []);
  const [lost, ...more] = doubts(line(60, seen(0.4)));
  assert.equal(more.length, 0);
  assert.ok(lost.kind === 'lost' && lost.from < 1.6 && lost.to > 3);
  assert.equal(doubts(line(60, seen(0.88))).length, 0);
  const cut = (t) => new Uint8Array(64).fill(t < 1.05 ? 20 : 200);
  assert.equal(doubts(line(60, seen(0.4), cut)).length, 0);
});
test('never asks about more than twelve', () => {
  assert.equal(doubts(line(900, (t) => (t % 3 < 0.5 ? [det('BUTTOCKS_EXPOSED', 0.15)] : []))).length, 12);
});
test('reverse shows only clear looks at the parts picked, and never past a cut', () => {
  const R = { ...S, reverse: true };
  const cut = (t) => new Uint8Array(64).fill(t < 0.95 ? 20 : 200);
  const frames = line(20, (t) => (t < 0.95 ? [det('FACE_FEMALE', 0.8)] : [det('FACE_FEMALE', 0.25)]), cut);
  const plan = makePlan(frames, R);
  assert.equal(boxesAt(plan.show, 0.5, R, true).length, 1);
  assert.equal(boxesAt(plan.show, 0.95, R, true).length, 0);
  assert.equal(boxesAt(plan.show, 1.3, R, true).length, 0);
  assert.equal(findDoubts(frames, plan, R).length, 0);
});
test('reverse still covers a ticked part that is in the way, unless it is one to show', () => {
  const frames = line(5, () => [det('FACE_FEMALE', 0.8), det('FEMALE_BREAST_EXPOSED', 0.8)]);
  const R = { ...S, reverse: true };
  assert.deepEqual(makePlan(frames, R).tracks.map((t) => t.part), ['breasts']);
  const plan = makePlan(frames, { ...R, show: { breasts: true } });
  assert.equal(plan.tracks.length, 0);
  assert.deepEqual(plan.show.map((t) => t.part), ['breasts']);
  assert.ok(!needsEyes(R) && needsEyes({ ...R, show: { eyes: true } }));
});
