import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyAt, createSplitter, dropScraps, keepSkin, mendBodies, glassAt, sideOfCut } from '../js/body.js';
import { LABELS, markMen } from '../js/covers.js';

test('small scraps are dropped, people are kept', () => {
  const p = new Float32Array(400);
  for (let i = 0; i < 200; i++) p[i] = 1;
  p[390] = 1;
  dropScraps(p, 20, 20);
  assert.equal(p[390], 0);
  assert.equal(p[10], 1);
});

test('bare skin is kept where an arm leaves the picture, a chair or a wall is not', () => {
  const S = 256;
  const px = new Uint8ClampedArray(S * S * 4);
  const person = new Float32Array(S * S);
  const skin = new Uint8Array(S * S);
  const box = (x0, y0, x1, y1, colour, seen, bare) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { px.set([...colour, 255], (y * S + x) * 4); person[y * S + x] = seen; skin[y * S + x] = bare << 4; }
  };
  box(0, 0, S, S, [150, 150, 145], 0, 0);
  box(80, 40, 150, 256, [215, 165, 145], 1, 15); // her
  box(150, 130, 230, 155, [215, 165, 145], 1, 15); // her arm
  box(230, 130, 256, 155, [205, 155, 135], 0.34, 14); // where the second model lost it
  box(20, 200, 60, 256, [140, 35, 12], 0.34, 14); // a red chair, taken for skin
  box(60, 20, 80, 40, [215, 165, 145], 0.34, 6); // hardly skin
  box(0, 130, 80, 155, [215, 165, 145], 1, 15); // her other arm
  box(0, 50, 14, 130, [215, 165, 145], 0.34, 14); // a wall of her colour, which only meets her hand
  keepSkin(px, person, skin);
  const on = (x, y) => person[y * S + x] > 0.5;
  assert.ok(on(232, 132) && on(255, 142) && on(255, 153));
  assert.ok(!on(6, 60) && !on(6, 125) && !on(40, 230) && !on(70, 30) && !on(200, 60));
  assert.ok(on(100, 100));
});

// Two people side by side and touching: he is on the left.
const N = 64;
const scene = (his, hers) => {
  const px = new Uint8ClampedArray(N * N * 4);
  const person = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const x = i % N;
    const c = x < 32 ? his : hers;
    px.set([...c, 255], i * 4);
    person[i] = x > 6 && x < 58 ? 1 : 0;
  }
  return [px, person];
};
const det = (label, x, male) => ({ c: LABELS.indexOf(label), s: 0.7, x, y: 0.1, w: 0.2, h: 0.2, male, sure: male });
const share = (him, a, b) => { let n = 0; for (let i = 0; i < N * N; i++) if (i % N >= a && i % N < b) n += him[i]; return n / ((b - a) * N); };

test('he is told from her, whatever their colours', () => {
  for (const [a, b] of [[[90, 60, 45], [225, 180, 160]], [[225, 180, 160], [90, 60, 45]], [[200, 150, 130], [200, 150, 130]]]) {
    const him = createSplitter(N, N)(...scene(a, b), [det('FACE_MALE', 0.18, true), det('FACE_FEMALE', 0.62, false)]);
    assert.ok(share(him, 8, 26) > 0.9, 'he is left alone');
    assert.ok(share(him, 38, 57) < 0.05, 'she is not');
  }
});

test('with no man seen, nobody is left out', () => {
  assert.equal(createSplitter(N, N)(...scene([1, 1, 1], [9, 9, 9]), [det('FACE_FEMALE', 0.5, false)]), null);
});

test('a man is only left out when that is clear', () => {
  const people = scene([90, 60, 45], [225, 180, 160]);
  const look = (male, female) => {
    const dets = [{ ...det('FACE_MALE', 0.18), s: male }, { ...det('FACE_FEMALE', 0.18), s: female }, det('FACE_FEMALE', 0.62, false)];
    markMen(dets);
    return createSplitter(N, N)(...people, dets);
  };
  assert.ok(share(look(0.53, 0.16), 8, 26) > 0.9); // clearly him
  assert.equal(look(0.36, 0.27), null); // a close call: her, seen from the side
  assert.equal(look(0.28, 0), null); // a faint one
});

test('head and him are kept, the body is hidden', () => {
  const w = 30;
  const p = new Uint8Array(900);
  const him = new Uint8Array(900);
  for (let y = 0; y < 30; y++) for (let x = 5; x < 25; x++) { p[y * w + x] = 0xf0 | (y < 10 ? 15 : 0); if (x < 12) him[y * w + x] = 1; }
  const at = (o, x, y) => bodyAt([{ t: 0, w, h: 30, p, him }], 0, o).a[y * w + x];
  const o = { head: true, men: true };
  assert.equal(at(o, 18, 4), 0);
  assert.equal(at(o, 18, 22), 1);
  assert.equal(at(o, 8, 22), 0);
  assert.equal(at({ ...o, head: false }, 18, 4), 1);
  assert.equal(at({ ...o, men: false }, 8, 22), 1);
});

test('a body part lost for a moment stays covered', () => {
  const full = new Uint8Array(100).fill(0xf0);
  const half = Uint8Array.from(full, (v, i) => (i < 50 ? v : 0));
  const out = mendBodies([0, 0.1, 0.2, 0.3, 0.4].map((t, i) => ({ t, w: 10, h: 10, him: null, p: (i === 2 ? half : full).slice() })));
  assert.ok(out[2].p.every((v) => v === 0xf0));
});
test('glass keeps outlines from either side of a cut apart', () => {
  const S = 256;
  const skin = (from) => Uint8Array.from({ length: S * S }, (_, i) => ((i % S) >= from && (i % S) < from + 40 ? 0xf0 : 0));
  const look = (t, from, grey, cut) => ({ t, w: 4, h: 4, p: new Uint8Array(16), him: null, skin: skin(from), tiny: new Float32Array(256).fill(grey), cut });
  const bodies = [look(0, 20, 50), look(0.1, 20, 50), look(0.2, 180, 120, true), look(0.3, 180, 120)];
  const at = (t, x, grey) => glassAt(bodies, t, { head: true, men: false, boxes: [], side: sideOfCut(bodies, t, () => new Float32Array(256).fill(grey)) })[(100 * S + x) * 4];
  assert.deepEqual([at(0.1, 40), at(0.1, 200)], [255, 0]);
  assert.deepEqual([at(0.15, 40, 55), at(0.15, 200, 55)], [255, 0]); // still the first shot
  assert.deepEqual([at(0.15, 40, 110), at(0.15, 200, 110)], [0, 255]); // already the second
  assert.deepEqual([at(0.2, 40), at(0.2, 200)], [0, 255]);
});
test('glass never spreads onto a face that is kept, or onto him', () => {
  const S = 256;
  const him = new Uint8Array(16).fill(1, 8);
  const bodies = [{ t: 0, w: 4, h: 4, p: new Uint8Array(16), him, skin: new Uint8Array(S * S).fill(0x0f), tiny: new Float32Array(256), cut: false }];
  const face = glassAt(bodies, 0, { head: true, men: false, boxes: [] });
  assert.deepEqual([...face.slice(0, 3)], [0, 0, 255]);
  assert.deepEqual([...glassAt(bodies, 0, { head: false, men: false, boxes: [] }).slice(0, 3)], [255, 0, 40]);
  assert.deepEqual([...glassAt(bodies, 0, { head: false, men: true, boxes: [] }).slice(0, 3)], [0, 0, 255]);
});
