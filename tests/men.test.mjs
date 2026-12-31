import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, LABELS, boxesAt, makePlan, markMen, menAt } from '../js/covers.js';
import { cutsIn, shotAt } from '../js/shots.js';

const S = structuredClone(DEFAULTS);
const d = (label, s, x = 0.4, y = 0.4, more = {}) => ({ c: LABELS.indexOf(label), s, x, y, w: 0.2, h: 0.2, ...more });
const HIS = 'MALE_GENITALIA_EXPOSED';
const HERS = 'FEMALE_GENITALIA_EXPOSED';
const film = (n, make, look) => Array.from({ length: n }, (_, i) => ({ t: i / 10, dets: markMen(make(i)), ...(look && { tiny: look(i) }) }));
const covered = (frames, t, settings = S) => { const p = makePlan(frames, settings); return boxesAt(p.tracks, t, settings, false, shotAt(p.cuts, t)).length; };
// Two different pictures, and one of them brighter.
const A = Float32Array.from({ length: 256 }, (_, i) => 60 + 50 * Math.sin(i / 3));
const B = Float32Array.from({ length: 256 }, (_, i) => 120 + 60 * Math.cos(i / 17));

test('a cage is never covered, whatever it is taken for and whatever is ticked', () => {
  const caged = (i) => [d(HERS, 0.6, 0.4, 0.4, i % 3 ? {} : { cage: 0.8 })];
  assert.equal(covered(film(20, caged), 1), 0);
  const all = { ...S, men: false, parts: { ...S.parts, malegenitals: true } };
  assert.equal(covered(film(20, caged), 1, all), 0);
  assert.ok(menAt(makePlan(film(20, caged), S), 1).length); // and other covers go round it
});
test('one doubtful look at a cage, or none, is not enough', () => {
  assert.equal(covered(film(20, (i) => [d(HERS, 0.6, 0.4, 0.4, i === 9 ? { cage: 0.7 } : {})]), 1), 1);
  assert.equal(covered(film(20, (i) => [d(HERS, 0.6, 0.4, 0.4, i % 3 ? {} : { cage: i % 2 ? 0.8 : 0.2 })]), 1), 1);
  assert.equal(covered(film(20, () => [d(HERS, 0.6)]), 1), 1);
});
test('the bum behind a cage is left alone, anyone else\'s is covered', () => {
  const pair = () => [{ ...d('BUTTOCKS_EXPOSED', 0.7, 0.3, 0.2), w: 0.4, h: 0.3 }, d(HERS, 0.5, 0.4, 0.42, { cage: 0.9 })];
  assert.equal(covered(film(20, pair), 1), 0);
  assert.equal(covered(film(20, () => [...pair(), d('BUTTOCKS_EXPOSED', 0.7, 0, 0.8)]), 1), 1);
});
test('taken for hers in odd frames, his stays his', () => {
  assert.equal(covered(film(20, (i) => [d(i % 4 ? HIS : HERS, 0.6)]), 1), 0);
  assert.equal(covered(film(20, (i) => [d(i % 2 ? HIS : HERS, 0.6)]), 1), 1); // too close to call
});
test('hers beside his is still covered', () => {
  assert.equal(covered(film(20, (i) => [d(HIS, 0.8), ...(i % 4 ? [] : [d(HERS, 0.5, 0.48)])]), 1), 1);
});
test('covers stop at a cut, but not at a flash', () => {
  const seen = (i) => (i < 10 ? [d('FEMALE_BREAST_EXPOSED', 0.7)] : []);
  const cut = film(20, seen, (i) => (i < 10 ? A : B));
  assert.equal(cutsIn(cut).length, 1);
  assert.equal(covered(cut, 0.9), 1);
  assert.equal(covered(cut, 1.0), 0);
  const flash = film(20, seen, (i) => (i === 10 ? new Float32Array(256).fill(250) : i > 10 ? A.map((v) => v * 1.6) : A));
  assert.equal(cutsIn(flash).length, 0);
  assert.equal(covered(flash, 1.2), 1);
  // Between two looks, the frame itself says which side it is on.
  const [c] = [cutsIn(cut)];
  assert.equal(shotAt(c, 0.95), null);
  assert.equal(shotAt(c, 0.95, () => A), 0);
  assert.equal(shotAt(c, 0.95, () => B), 1);
});
test('something seen soon after a cut is covered from the cut on', () => {
  const late = film(30, (i) => (i > 13 ? [d('FEMALE_BREAST_EXPOSED', 0.7)] : []), (i) => (i < 10 ? A : B));
  assert.equal(covered(late, 0.9), 0);
  assert.equal(covered(late, 1.0), 1);
});
