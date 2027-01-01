import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, EYES, LABELS, addTurned, boxesAt, buildTracks, hasBar, joinBoxes, stripsFor, makePlan, markAt, markMen, menAt, readOutput, threshold, turnPicture } from '../js/covers.js';

import { eyeBar } from '../js/eyes.js';
import { inUse } from '../js/covers.js';

test('Glass brings its own settings and leaves the picked ones as they were', () => {
  const mine = { ...structuredClone(DEFAULTS), style: 'glass', cover: 250, sensitivity: 10, men: false, reverse: true, parts: { ...DEFAULTS.parts, 'breasts-c': true, belly: true, breasts: false } };
  const before = structuredClone(mine);
  const used = inUse(mine);
  assert.deepEqual(used.parts, DEFAULTS.parts);
  assert.deepEqual([used.cover, used.sensitivity, used.men, used.reverse], [130, 60, true, false]);
  used.parts.face = true;
  assert.deepEqual(mine, before);
  assert.equal(inUse(mine).parts.face, false);
  assert.equal(DEFAULTS.parts.face, false);
  const other = { ...mine, style: 'blur' };
  assert.equal(inUse(other), other);
});

const id = LABELS.indexOf('FACE_FEMALE');
const S = { ...structuredClone(DEFAULTS), cover: 100, parts: { face: true } };
const det = (x, s = 0.8, c = id) => ({ c, s, x, y: 0.4, w: 0.2, h: 0.2 });
const line = (n, make) => Array.from({ length: n }, (_, i) => ({ t: i / 10, dets: make(i / 10, i) }));
const holds = (b, cx, cy) => b.some((q) => q.x <= cx && q.x + q.w >= cx && q.y <= cy && q.y + q.h >= cy);

test('fills the frames between detections', () => {
  const tr = buildTracks(line(11, (t) => [det(t * 0.5)]), S);
  assert.equal(tr.length, 1);
  for (let t = 0; t <= 1; t += 0.013) assert.ok(holds(boxesAt(tr, t, S), t * 0.5 + 0.1, 0.5), `t=${t}`);
});
test('keeps covering half a second after losing a part, then stops', () => {
  const tr = buildTracks(line(20, (t) => (t < 0.55 ? [det(0.3)] : [])), S);
  assert.equal(boxesAt(tr, 0.99, S).length, 1);
  assert.equal(boxesAt(tr, 1.05, S).length, 0);
});
test('starts covering a little before the first sighting', () => {
  const tr = buildTracks(line(20, (t) => (t > 0.95 ? [det(0.3)] : [])), S);
  assert.equal(boxesAt(tr, 0.8, S).length, 1);
  assert.equal(boxesAt(tr, 0.5, S).length, 0);
});
test('fills a gap of under a second', () => {
  const tr = buildTracks(line(25, (t) => (t < 0.55 || t > 1.35 ? [det(0.3)] : [])), S);
  for (let t = 0; t < 2.4; t += 0.05) assert.ok(boxesAt(tr, t, S).length, `t=${t}`);
});
test('weak sightings extend a clear one but do not start a cover', () => {
  const weak = threshold(S.sensitivity) * 0.7;
  assert.equal(buildTracks(line(5, () => [det(0.3, weak)]), S).length, 0);
  const tr = buildTracks(line(10, (t, i) => [det(0.3, i === 5 ? 0.8 : weak)]), S);
  assert.equal(tr.length, 1);
  assert.equal(tr[0].points.length, 10);
});
test('two parts stay separate and unticked parts are ignored', () => {
  assert.equal(buildTracks(line(5, () => [det(0.1), det(0.7)]), S).length, 2);
  assert.equal(buildTracks(line(5, () => [det(0.1)]), { ...S, parts: { bum: true } }).length, 0);
});
test('cover size and hand-drawn boxes', () => {
  const tr = buildTracks(line(5, () => [det(0.4)]), S);
  assert.ok(Math.abs(boxesAt(tr, 0.2, { ...S, cover: 150 })[0].w - 0.3) < 1e-6);
  const m = { x: 0, y: 0, w: 0.1, h: 0.1, from: 1, to: 2 };
  assert.ok(markAt(m, 1.5) && !markAt(m, 2.5));
});
test('a runner-up class above the floor is still reported', () => {
  const d = new Float32Array(22);
  d.set([160, 160, 64, 64]);
  d[4 + LABELS.indexOf('FEMALE_BREAST_COVERED')] = 0.6;
  d[4 + LABELS.indexOf('FEMALE_BREAST_EXPOSED')] = 0.3;
  assert.equal(readOutput(d, 1, 1 / 320, 1 / 320).length, 2);
});
test('defaults: female genitals, breasts, bum and anus only', () => {
  assert.deepEqual(Object.keys(DEFAULTS.parts).filter((k) => DEFAULTS.parts[k]), ['genitals', 'breasts', 'bum', 'anus']);
});
test('male nudity is ignored by default, and covered when ticked', () => {
  const D = structuredClone(DEFAULTS);
  const male = LABELS.indexOf('MALE_GENITALIA_EXPOSED');
  const chest = LABELS.indexOf('MALE_BREAST_EXPOSED');
  const clip = line(5, () => [det(0.1, 0.9, male), det(0.6, 0.9, chest)]);
  assert.equal(buildTracks(clip, D).length, 0);
  D.parts.malegenitals = true;
  assert.equal(buildTracks(clip, D).length, 0); // "never cover men" wins
  D.men = false;
  assert.equal(buildTracks(clip, D).length, 1);
});
test('if the model is torn between male and female, it is still covered', () => {
  const both = ['MALE_GENITALIA_EXPOSED', 'FEMALE_GENITALIA_EXPOSED'].map((l) => LABELS.indexOf(l));
  const clip = line(5, () => [det(0.3, 0.6, both[0]), det(0.3, 0.25, both[1])]);
  assert.equal(buildTracks(clip, DEFAULTS).length, 1);
});
test('eyes have their own tick box, off by default, and follow a tilted head', () => {
  assert.equal(DEFAULTS.parts.eyes, false);
  const flat = eyeBar([[100, 100], [140, 100]], 95);
  assert.ok(flat.long > 2 * flat.tall && flat.x < 95 && flat.x + flat.w > 145);
  const side = eyeBar([[100, 100], [100, 140]], 95);
  assert.ok(Math.abs(side.h - flat.w) < 1e-6 && Math.abs(side.tilt - Math.PI / 2) < 1e-6);
  const D = { ...structuredClone(DEFAULTS), parts: { eyes: true } };
  const tr = buildTracks(line(5, (t, i) => [{ ...det(0.3, 0.8, EYES), long: 0.2, tall: 0.05, tilt: i % 2 ? 3.1 : -3.1 }, det(0.3)]), D);
  assert.equal(tr.length, 1);
  // 3.1 and -3.1 are nearly the same tilt: the bar must not spin between them.
  assert.ok(Math.abs(Math.sin(boxesAt(tr, 0.25, D)[0].tilt)) < 0.05);
});
test('overlapping block bars become one, separate ones stay apart', () => {
  const b = (x) => ({ x, y: 0, w: 0.2, h: 0.2 });
  assert.equal(joinBoxes([b(0), b(0.15), b(0.3), b(0.7)]).length, 2);
});

const thing = (label, s, x, w = 0.2) => ({ c: LABELS.indexOf(label), s, x, y: 0.4, w, h: 0.2 });
const plan = (dets, extra = {}) => makePlan(line(5, () => markMen(dets())), { ...structuredClone(DEFAULTS), ...extra });
test('men are left alone: his parts are never covered, hers still are', () => {
  const both = () => [thing('MALE_GENITALIA_EXPOSED', 0.6, 0.3), thing('FEMALE_GENITALIA_EXPOSED', 0.7, 0.45), thing('MALE_BREAST_EXPOSED', 0.7, 0.7)];
  const all = { parts: { genitals: true, breasts: true, malegenitals: true, malechest: true } };
  const p = plan(both, all);
  assert.deepEqual(p.tracks.map((t) => t.part), ['genitals']);
  const [him] = menAt(p, 0.2);
  assert.ok(Math.abs(him.box.x - 0.3) < 1e-6 && him.holes.length === 1); // no outline: her part stays covered
  assert.equal(plan(both, { ...all, men: false }).men.length, 0);
  assert.equal(plan(both, { ...all, men: false }).tracks.length, 3);
});
test('him misread as her is not covered, her misread as him still is', () => {
  const pair = (his, hers) => () => [thing('MALE_GENITALIA_EXPOSED', his, 0.3), thing('FEMALE_GENITALIA_EXPOSED', hers, 0.31)];
  assert.equal(plan(pair(0.7, 0.3)).tracks.length, 0);
  const her = plan(pair(0.3, 0.7));
  assert.equal(her.tracks.length, 1);
  assert.equal(her.men.length, 0);
});
test('male faces are left alone, by the whole track and not one frame', () => {
  let n = 0;
  const p = plan(() => [thing('FACE_MALE', n++ === 2 ? 0.2 : 0.7, 0.3), thing('FACE_FEMALE', 0.4, 0.3), thing('FACE_FEMALE', 0.8, 0.7)], { parts: { face: true } });
  assert.ok(p.tracks.length && p.tracks.every((t) => t.points[0].cx > 0.6));
});
test('hand-made marks: covers linger when lost, uncovering stops at once', () => {
  const m = { mode: 'cover', mask: {}, at: 1, from: 0, to: 9, path: [{ t: 1, m: [1, 0, 0, 0] }, { t: 2, m: [1, 0, 0.2, 0] }] };
  assert.ok(Math.abs(markAt(m, 1.5).m[2] - 0.1) < 1e-9);
  assert.ok(markAt(m, 2.4) && !markAt({ ...m, mode: 'uncover' }, 2.4) && !markAt(m, 3));
});
test('glass leaves clothes alone when they are clearly clothes, and only then', () => {
  const look = (bare, clothed, extra) => plan(() => [thing('FEMALE_BREAST_EXPOSED', bare, 0.3), thing('FEMALE_BREAST_COVERED', clothed, 0.3)], extra).tracks.length;
  const ghost = { style: 'glass' };
  assert.equal(look(0.3, 0.75, ghost), 0);
  assert.equal(look(0.35, 0.45, ghost), 1); // too close to call
  assert.equal(look(0.45, 0.9, ghost), 1); // bare enough to hide whatever else it looks like
  assert.equal(look(0.3, 0.3, ghost), 1);
  assert.equal(look(0.3, 0.75), 0); // the other styles too
  const apart = plan(() => [thing('FEMALE_BREAST_EXPOSED', 0.3, 0.1), thing('FEMALE_BREAST_COVERED', 0.8, 0.7)], ghost);
  assert.equal(apart.tracks.length, 1);
});

const bumId = LABELS.indexOf('BUTTOCKS_EXPOSED');
const bumCovered = LABELS.indexOf('BUTTOCKS_COVERED');
const still = (tr, a, b) => { for (let t = a; t < b; t += 0.05) if (!boxesAt(tr, t, DEFAULTS).length) return false; return true; };
test('a bum that comes and goes stays covered within one shot', () => {
  const gap = (n, extra = () => ({})) => line(60, (t) => (t < 1 || t > 1 + n ? [det(0.3, 0.6, bumId)] : [])).map((f) => ({ ...f, ...extra(f.t) }));
  assert.ok(still(buildTracks(gap(2.5), DEFAULTS), 0, 5));
  assert.ok(!still(buildTracks(gap(3.5), DEFAULTS), 0, 5));
  const cut = (t) => ({ tiny: new Float32Array(256).fill(t < 2 ? 40 : 120) });
  assert.ok(!still(buildTracks(gap(2.5, cut), DEFAULTS), 0, 5)); // another shot
  const faces = line(60, (t) => (t < 1 || t > 3.5 ? [det(0.3)] : []));
  assert.ok(!still(buildTracks(faces, S), 0, 5)); // other parts as before
});
test('a bum long unseen stays covered, but is known to be a guess', () => {
  const at = (gap, t) => boxesAt(buildTracks(line(40, (q) => (Math.abs(q - 1) < 0.01 || Math.abs(q - 1 - gap) < 0.01 ? [det(0.1, 0.4, bumId)] : [])), DEFAULTS), t, DEFAULTS);
  assert.deepEqual(at(1, 1.5).map((b) => b.guess), [true]);
  assert.deepEqual(at(0.5, 1.2).map((b) => b.guess), [false]);
  assert.deepEqual(at(1, 2.1).map((b) => b.guess), [false]); // just seen
});
test('Glass knows where bottoms are clearly seen, and only there', () => {
  const G = inUse({ ...structuredClone(DEFAULTS), style: 'glass' });
  const front = LABELS.indexOf('FEMALE_GENITALIA_COVERED');
  const plan = (score, s = G) => makePlan(line(20, () => [det(0.3, 0.3, bumId), det(0.4, score, front)]), s);
  assert.ok(holds(boxesAt(plan(0.7).front, 1, G, true), 0.5, 0.5));
  assert.equal(plan(0.3).front.length, 0);
  assert.equal(plan(0.7).tracks.filter((t) => t.part === 'bum').length, 1); // the bum is still covered
  assert.equal(plan(0.7, DEFAULTS).front, undefined);
});
test('a bare bum misread as clothed is followed, but clothes alone are left', () => {
  const D = DEFAULTS;
  const moving = line(40, (t) => [det(0.1 + t * 0.15, 0.6, t < 1 || t > 3 ? bumId : bumCovered)]);
  const tr = buildTracks(moving, D);
  assert.equal(tr.length, 1);
  assert.ok(holds(boxesAt(tr, 2, D), 0.5, 0.5));
  assert.equal(buildTracks(line(20, () => [det(0.3, 0.9, bumCovered)]), D).length, 0);
  const dressed = buildTracks(line(40, (t) => [det(0.3, 0.6, t < 1 ? bumId : bumCovered)]), D);
  assert.equal(boxesAt(dressed, 2, D).length, 0);
});
test('the bar goes on every part until told otherwise, dressed or bare alike', () => {
  assert.ok(['eyes', 'breasts', 'breasts-c', undefined].every((p) => hasBar(DEFAULTS, p)));
  const s = { bar: { ...DEFAULTS.bar, breasts: false } };
  assert.deepEqual(['breasts', 'breasts-c', 'eyes', undefined].map((p) => hasBar(s, p)), [false, false, true, true]);
  assert.equal(hasBar({}, 'eyes'), true); // settings saved before this was there
});
test('a bar is a thin strip, only as tall as the part needs', () => {
  const [W, H] = [1080, 1920];
  const shape = (b) => (b.w * W) / (b.h * H);
  const [both, more] = stripsFor([{ part: 'breasts-c', x: 0.2, y: 0.3, w: 0.3, h: 0.17 }, { part: 'breasts-c', x: 0.45, y: 0.31, w: 0.3, h: 0.17 }], W, H);
  assert.equal(more, undefined); // one bar over both
  assert.ok(shape(both) >= 2.5 && both.x <= 0.2 && both.x + both.w >= 0.75 && both.y < 0.34 && both.y + both.h > 0.43);
  const [side] = stripsFor([{ part: 'breasts', x: 0.02, y: 0.3, w: 0.2, h: 0.25 }], W, H); // one, from the side, at the edge
  assert.ok(shape(side) >= 2.49 && side.x === 0 && side.x + side.w >= 0.22);
  const low = { part: 'genitals', x: 0.4, y: 0.5, w: 0.15, h: 0.1 };
  const [g] = stripsFor([low], W, H);
  assert.ok(shape(g) >= 1.99 && g.y === 0.5 && Math.abs(g.h - 0.1) < 1e-9 && g.x < 0.4);
  for (const part of ['bum', undefined]) { // all of it, and drawn by hand: as it is
    const [b] = stripsFor([{ part, x: 0.1, y: 0.1, w: 0.4, h: 0.4 }], W, H);
    assert.ok([b.x, b.y, b.w, b.h].every((v, i) => Math.abs(v - [0.1, 0.1, 0.4, 0.4][i]) < 1e-9));
  }
});
test('a turned picture gives the same places back', () => {
  const [w, h, N] = [6, 4, 8];
  const px = new Uint8ClampedArray(N * N * 4);
  px[(1 * N + 4) * 4] = 200; // one dot at x 4, y 1
  for (const way of [1, -1]) {
    const t = turnPicture(px, N, w, h, way);
    const at = [...t.keys()].filter((i) => i % 4 === 0 && t[i] === 200).map((i) => [(i / 4) % N, Math.floor(i / 4 / N)]);
    assert.equal(at.length, 1);
    const [d] = addTurned([], [{ c: bumId, s: 0.5, x: at[0][0] / h, y: at[0][1] / w, w: 1 / h, h: 1 / w }], way);
    assert.ok(Math.abs(d.x - 4 / w) < 1e-9 && Math.abs(d.y - 1 / h) < 1e-9 && Math.abs(d.w - 1 / w) < 1e-9);
  }
  const both = addTurned([det(0.3, 0.2, bumId)], [{ c: bumId, s: 0.6, x: 0.4, y: 0.3, w: 0.2, h: 0.2 }], 1);
  assert.equal(both.length, 1);
  assert.equal(both[0].s, 0.6);
});
