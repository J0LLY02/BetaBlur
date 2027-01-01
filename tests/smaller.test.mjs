import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, LABELS, blocksFor, boxesAt, leaveHim, makePlan, markMen } from '../js/covers.js';

const det = (label, s, x, y, w, h) => ({ c: LABELS.indexOf(label), s, x, y, w, h });
const clip = (dets) => Array.from({ length: 11 }, (_, i) => ({ t: i / 10, dets: markMen(dets.map((d) => ({ ...d }))) }));
const her = det('BUTTOCKS_EXPOSED', 0.7, 0.3, 0.3, 0.4, 0.3);
const top = (dets, more = {}) => boxesAt(makePlan(clip(dets), { ...structuredClone(DEFAULTS), cover: 100, ...more }).tracks, 0.5, { cover: 100 })[0].y;

test('a bum under his chest: the cover stops where he starts', () => {
  const him = [det('FACE_MALE', 0.8, 0.45, 0.1, 0.1, 0.1), det('MALE_BREAST_EXPOSED', 0.7, 0.35, 0.22, 0.3, 0.16)];
  assert.ok(Math.abs(top([her, ...him]) - 0.38) < 1e-6);
  assert.ok(Math.abs(top([her, ...him], { men: false }) - 0.3) < 1e-6);
});
test('if it is not surely him, all of it stays covered', () => {
  assert.ok(Math.abs(top([her, det('MALE_BREAST_EXPOSED', 0.3, 0.35, 0.22, 0.3, 0.16)]) - 0.3) < 1e-6);
  assert.ok(Math.abs(top([her, det('MALE_BREAST_EXPOSED', 0.7, 0.35, 0.22, 0.3, 0.16), det('FEMALE_BREAST_EXPOSED', 0.6, 0.35, 0.22, 0.3, 0.16)], { parts: { ...DEFAULTS.parts, breasts: false } }) - 0.3) < 1e-6);
});
test('never more than half, never for someone beside her, never across a cut', () => {
  assert.ok(Math.abs(top([her, det('MALE_BREAST_EXPOSED', 0.7, 0.3, 0.1, 0.4, 0.45)]) - 0.45) < 1e-6);
  assert.ok(Math.abs(top([her, det('MALE_BREAST_EXPOSED', 0.7, 0.65, 0.22, 0.3, 0.16)]) - 0.3) < 1e-6);
  const f = [{ t: 0, dets: markMen([det('MALE_BREAST_EXPOSED', 0.7, 0.35, 0.22, 0.3, 0.16)]) }, { t: 0.1, dets: [her] }];
  assert.ok(leaveHim(f)[1].dets[0].y > 0.37);
  assert.equal(leaveHim(f, (t) => (t > 0.05 ? 1 : 0))[1].dets[0].y, 0.3);
});
test('smaller covers: fewer blocks each step down, never none', () => {
  const count = (b) => blocksFor([b], 17, 30, 1080, 1920).reduce((n, v) => n + v, 0);
  const size = (k, more = {}) => ({ x: 0.5 - 0.1 * k, y: 0.5 - 0.06 * k, w: 0.2 * k, h: 0.12 * k, ...(k < 1 && { tight: { spill: Math.max(0, (k - 0.7) / 0.3) } }), ...more });
  const n = [1, 0.9, 0.7, 0.5].map((k) => count(size(k)));
  for (let i = 1; i < n.length; i++) assert.ok(n[i] < n[i - 1], n.join());
  for (let i = 0; i < 200; i++) {
    const [x, y] = [(i * 0.137) % 0.9, (i * 0.071) % 0.9];
    assert.ok(count({ x, y, w: 0.005, h: 0.003, tight: { spill: 0 } }));
    assert.ok(count({ x, y, w: 0.005, h: 0.003, tight: { spill: 0 }, long: 0.005, tall: 0.002, tilt: i }));
  }
});
